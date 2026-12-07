import fs from 'node:fs';
import path from 'node:path';
import type { PlanLimits, Step } from '../../shared/types.ts';
import type { ToolSpec } from '../llm/index.ts';
import { DATA_DIR, WORKSPACE } from '../store.ts';
import { openBridge } from './bridge.ts';
import { friendlyClaudeError, spawnClaude } from './cli.ts';
import { apiValue } from '../llm/pricing.ts';

export class ResumeFailed extends Error {}

export interface ClaudeAgentOpts {
  followUp?: string; // with resume: send this message (e.g. the owner's feedback) instead of "continue"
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
  onDelta?(text: string, reset: boolean): void; // live text while the model writes; reset when a message is complete
  onEstimate?(usd: number, final: boolean): void; // API value used so far, after every model turn; final when the turn ended without asking for tools
  onUsage(u: { inputTokens: number; outputTokens: number; cacheReadTokens: number; planUsd: number; turns: number }): void;
}

/** Latest Claude plan usage windows seen in any Claude Code run. */
const limitsFile = () => path.join(DATA_DIR, 'plan-limits.json');
let lastLimits: PlanLimits | null = (() => {
  try {
    return JSON.parse(fs.readFileSync(limitsFile(), 'utf8')) as PlanLimits;
  } catch {
    return null;
  }
})();
const limitListeners = new Set<(l: PlanLimits) => void>();
export const planLimits = () => lastLimits;
export function onPlanLimits(fn: (l: PlanLimits) => void) {
  limitListeners.add(fn);
  return () => limitListeners.delete(fn);
}
export function notePlanLimits(info: Record<string, unknown> | undefined) {
  if (!info) return;
  const wins = (info.unifiedWindows ?? {}) as Record<string, { utilization?: number; resetsAt?: number; status?: string }>;
  const windows = Object.entries(wins).map(([id, w]) => ({ id, utilization: Number(w.utilization ?? 0), resetsAt: w.resetsAt, status: w.status }));
  if (!windows.length && typeof info.rateLimitType === 'string') windows.push({ id: info.rateLimitType, utilization: Number(info.utilization ?? 0), resetsAt: info.resetsAt as number | undefined, status: info.status as string | undefined });
  lastLimits = { at: Date.now(), status: String(info.status ?? 'allowed'), windows };
  try {
    fs.writeFileSync(limitsFile(), JSON.stringify(lastLimits));
  } catch {
    /* not critical */
  }
  for (const fn of limitListeners) fn(lastLimits);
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
    ...(o.onDelta ? ['--include-partial-messages'] : []),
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
      let estimate = 0;
      let msg: { model: string; usage: Record<string, number>; stop?: string } | null = null;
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
          if (ev.type === 'stream_event') {
            const se = ev.event as { type?: string; delta?: { type?: string; text?: string; stop_reason?: string }; message?: { model?: string; usage?: Record<string, number> }; usage?: Record<string, number> };
            if (se?.type === 'content_block_delta' && se.delta?.type === 'text_delta' && se.delta.text) o.onDelta?.(se.delta.text, false);
            else if (se?.type === 'message_start') msg = { model: String(se.message?.model ?? o.model), usage: { ...(se.message?.usage ?? {}) } };
            else if (se?.type === 'message_delta' && msg) {
              if (se.usage) msg.usage = { ...msg.usage, ...se.usage };
              if (se.delta?.stop_reason) msg.stop = se.delta.stop_reason;
            }
            else if (se?.type === 'message_stop' && msg) {
              estimate += apiValue(msg.model, msg.usage) ?? 0;
              const final = msg.stop !== 'tool_use';
              msg = null;
              o.onEstimate?.(estimate, final);
            }
          } else if (ev.type === 'rate_limit_event') notePlanLimits(ev.rate_limit_info as Record<string, unknown>);
          else if (ev.type === 'assistant') {
            const content = ((ev.message as { content?: unknown[] })?.content ?? []) as Record<string, unknown>[];
            if (content.some((b) => b.type === 'text')) o.onDelta?.('', true);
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
            o.onUsage({
              inputTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
              outputTokens: u.output_tokens ?? 0,
              cacheReadTokens: u.cache_read_input_tokens ?? 0,
              planUsd: Number(ev.total_cost_usd ?? 0),
              turns: Number(ev.num_turns ?? 1),
            });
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
      child.stdin.write(o.resume ? (o.followUp ?? CONTINUE) : o.task || '(no input — use your instructions)');
      child.stdin.end();
    });
  } finally {
    bridge.close();
    fs.rmSync(mcpFile, { force: true });
  }
}
