import fs from 'node:fs';
import path from 'node:path';
import type { Step } from '../../shared/types.ts';
import type { ToolSpec } from '../llm/index.ts';
import { DATA_DIR, WORKSPACE } from '../store.ts';
import { openBridge } from './bridge.ts';
import { friendlyClaudeError, spawnClaude } from './cli.ts';

export class ResumeFailed extends Error {}

export interface ClaudeAgentOpts {
  model: string;
  system: string;
  task: string;
  mcpTools: ToolSpec[];
  builtins: string[]; // Claude Code built-in tools to allow, e.g. WebSearch
  pluginDir?: string; // a plugin folder holding the agent's chosen skills
  addDirs?: string[]; // extra folders the file tools may read (the skills' own files)
  maxTurns: number;
  sessionId: string;
  resume: boolean;
  signal: AbortSignal;
  port: number;
  callTool(name: string, args: Record<string, unknown>): Promise<string>;
  onStep(step: Omit<Step, 'ts'>): void;
  onUsage(inputTokens: number, outputTokens: number, turns: number): void;
}

const CONTINUE = 'The app restarted while you were working. Continue the same task from where you left off (do not redo finished actions), then give the final result.';

/** Run one agent with Claude Code as its brain, on the user's Claude subscription. */
export async function runClaudeAgent(o: ClaudeAgentOpts): Promise<string> {
  const bridge = openBridge({ tools: o.mcpTools, call: o.callTool });
  const tmpDir = path.join(DATA_DIR, 'tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const mcpFile = path.join(tmpDir, `mcp-${bridge.token}.json`);
  fs.writeFileSync(mcpFile, JSON.stringify({ mcpServers: { factory: { type: 'http', url: `http://127.0.0.1:${o.port}/mcp/${bridge.token}` } } }));

  const allowed = [...o.mcpTools.map((t) => `mcp__factory__${t.name}`), ...o.builtins];
  const args = [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    '--model', o.model,
    '--system-prompt', o.system,
    '--tools', o.builtins.join(','),
    '--setting-sources', '',
    '--strict-mcp-config',
    '--mcp-config', mcpFile,
    '--permission-mode', 'dontAsk',
    '--max-turns', String(Math.max(2, o.maxTurns)),
    ...(o.pluginDir ? ['--plugin-dir', o.pluginDir] : []),
    ...(o.addDirs?.length ? ['--add-dir', ...o.addDirs] : []),
    ...(allowed.length ? ['--allowedTools', allowed.join(',')] : []),
    ...(o.resume ? ['--resume', o.sessionId] : ['--session-id', o.sessionId]),
  ];

  try {
    return await new Promise<string>((resolve, reject) => {
      const child = spawnClaude(args, { cwd: WORKSPACE, signal: o.signal });
      let buf = '';
      let err = '';
      let final: { result?: string; is_error?: boolean; subtype?: string } | null = null;
      const toolNames = new Map<string, string>();
      child.stdout.on('data', (d: Buffer) => {
        buf += d.toString('utf8');
        let i: number;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          let ev: Record<string, unknown>;
          try {
            ev = JSON.parse(line);
          } catch {
            continue;
          }
          if (ev.type === 'assistant') {
            const content = ((ev.message as { content?: unknown[] })?.content ?? []) as Record<string, unknown>[];
            for (const b of content) {
              if (b.type === 'text' && String(b.text).trim()) o.onStep({ type: 'llm', text: String(b.text) });
              // Factory tools are logged by the factory itself; log Claude Code's own built-ins here.
              if (b.type === 'tool_use' && !String(b.name).startsWith('mcp__')) {
                toolNames.set(String(b.id), String(b.name));
                o.onStep({ type: 'tool', tool: String(b.name), args: b.input, result: '(running in Claude Code)' });
              }
            }
          } else if (ev.type === 'result') {
            final = ev as typeof final;
            const u = (ev.usage ?? {}) as Record<string, number>;
            o.onUsage((u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), u.output_tokens ?? 0, Number(ev.num_turns ?? 1));
          }
        }
      });
      child.stderr.on('data', (d: Buffer) => (err += d.toString('utf8')).length > 20000 && (err = err.slice(-10000)));
      child.on('error', (e) => reject(new Error(e.name === 'AbortError' ? 'Cancelled' : `Could not start Claude Code: ${e.message}`)));
      child.on('close', (code) => {
        const f = final as { result?: string; is_error?: boolean; subtype?: string } | null;
        if (f && !f.is_error && f.subtype !== 'error_during_execution') return resolve(String(f.result ?? ''));
        if (f?.subtype === 'error_max_turns') return resolve(String(f.result ?? '') || '(stopped: turn limit reached)');
        const msg = String(f?.result || err || `Claude Code exited with code ${code}`).trim();
        if (o.resume && /no conversation found|session.*not found|could not find/i.test(msg)) return reject(new ResumeFailed(msg));
        reject(new Error(friendlyClaudeError(msg)));
      });
      child.stdin.write(o.resume ? CONTINUE : o.task || '(no input — use your instructions)');
      child.stdin.end();
    });
  } finally {
    bridge.close();
    fs.rmSync(mcpFile, { force: true });
  }
}
