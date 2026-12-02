import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getSettings } from '../store.ts';

/**
 * Locate the Claude Code CLI. It ships with the Claude desktop app (path changes on every update),
 * the VS Code / Cursor extension, the native installer and npm. We pick the newest one found.
 */
let cached: string | null = null;

const verOf = (p: string) => (p.match(/(\d+)\.(\d+)\.(\d+)/) ?? []).slice(1).map(Number);
const newer = (a: string, b: string) => {
  const [x, y] = [verOf(a), verOf(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  return 0;
};
const subdirs = (d: string) => {
  try {
    return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(d, e.name));
  } catch {
    return [];
  }
};

export function claudeCandidates(): string[] {
  const win = process.platform === 'win32';
  const exe = win ? 'claude.exe' : 'claude';
  const home = os.homedir();
  const local = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
  const out: string[] = [];
  try {
    const found = execFileSync(win ? 'where' : 'which', ['claude'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    out.push(...found.split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
  } catch {
    /* not on PATH */
  }
  out.push(path.join(home, '.local', 'bin', exe), path.join(home, '.claude', 'local', exe));
  // Claude desktop app: <LOCALAPPDATA>/Claude-Data/<pkg>/claude-code/<version>/<hash>/claude.exe
  for (const base of [path.join(local, 'Claude-Data'), path.join(local, 'AnthropicClaude')])
    for (const pkg of subdirs(base)) for (const ver of subdirs(path.join(pkg, 'claude-code'))) for (const h of [ver, ...subdirs(ver)]) out.push(path.join(h, exe));
  // Editor extensions
  for (const ext of [path.join(home, '.vscode', 'extensions'), path.join(home, '.cursor', 'extensions'), path.join(home, '.windsurf', 'extensions')])
    for (const d of subdirs(ext)) if (path.basename(d).startsWith('anthropic.claude-code')) out.push(path.join(d, 'resources', 'native-binary', exe));
  const existing = [...new Set(out)].filter((p) => fs.existsSync(p) && fs.statSync(p).isFile());
  // Prefer real executables over npm .cmd shims, then the newest version.
  return existing.sort((a, b) => Number(a.endsWith('.cmd')) - Number(b.endsWith('.cmd')) || newer(a, b));
}

export function findClaude(): string | null {
  const configured = getSettings().claudePath?.trim();
  if (configured && configured !== 'claude' && fs.existsSync(configured)) return configured;
  if (cached && fs.existsSync(cached)) return cached;
  cached = claudeCandidates()[0] ?? null;
  return cached;
}

export function claudeVersion(bin: string): string {
  try {
    return execFileSync(bin, ['--version'], { encoding: 'utf8', timeout: 15000, windowsHide: true, shell: bin.endsWith('.cmd') }).trim();
  } catch {
    return '';
  }
}

/** Spawn Claude Code with a clean environment (it refuses to nest inside another session). */
export function spawnClaude(args: string[], opts: { cwd?: string; signal?: AbortSignal } = {}): ChildProcessWithoutNullStreams {
  const bin = findClaude();
  if (!bin) throw new Error('Claude Code CLI not found. Install the Claude desktop app or Claude Code, or set its path in Settings → Claude plan.');
  const env: NodeJS.ProcessEnv = { ...process.env, MCP_TOOL_TIMEOUT: String(24 * 3600 * 1000), MCP_TIMEOUT: '30000', DISABLE_AUTOUPDATER: '1' };
  for (const k of Object.keys(env)) if (k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_') || k === 'ANTHROPIC_API_KEY') delete env[k];
  return spawn(bin, args, { cwd: opts.cwd, env, signal: opts.signal, windowsHide: true, shell: bin.endsWith('.cmd') }) as ChildProcessWithoutNullStreams;
}

/** Make Claude Code's error results readable, especially plan usage limits. */
export function friendlyClaudeError(msg: string): string {
  const limit = msg.match(/usage limit|rate limit|limit reached|out of extra usage/i);
  if (limit) {
    const epoch = msg.match(/\|(\d{9,})/)?.[1];
    const when = epoch ? ` It resets around ${new Date(Number(epoch) * 1000).toLocaleString()}.` : '';
    return `Your Claude plan's usage limit is reached.${when} Use "Retry from failure" after it resets — finished steps are kept.`;
  }
  if (/not logged in|login|authenticat|\/login/i.test(msg)) return `Claude Code isn't logged in. Open the Claude app (or run "claude" once) and sign in with your Claude account. (${msg.slice(0, 160)})`;
  return msg;
}
