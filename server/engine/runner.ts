import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentConfig, Flow, FlowEdge, FlowNode, Run, RunNodeState, Step } from '../../shared/types.ts';
import { DEFAULT_AGENT } from '../../shared/types.ts';
import { bus } from '../bus.ts';
import { chat, completeWithUsage, resolveModel, type ChatMessage, type ChatUsage, type ToolCall, type ToolSpec } from '../llm/index.ts';
import { ResumeFailed, runClaudeAgent } from '../claude/agent.ts';
import { skillPlugin } from '../skills.ts';
import { readAgentFile, type AgentFile } from '../teamfiles.ts';
import { checkpoints, getSettings, PORT, runs, uid, WORKSPACE, wsPath, wsRel } from '../store.ts';
import { getTool, makeToolContext } from '../tools/registry.ts';
import { expireRunApprovals, requestApproval } from './approvals.ts';

const TERMINAL = new Set(['done', 'skipped', 'failed', 'rejected']);
const controllers = new Map<string, AbortController>();
const MAX_RESULT = 12000;

interface RunCtx {
  run: Run;
  flow: Pick<Flow, 'name'>;
  signal: AbortSignal;
  byLabel: Map<string, string>; // lower label -> node id
  interrupted: Set<string>; // nodes that were mid-flight when the app stopped
}

// ---------- persistence + live updates ----------
const pendingEmit = new Map<string, NodeJS.Timeout>();
function touch(run: Run, immediate = false) {
  runs.put(run);
  const fire = () => {
    pendingEmit.delete(run.id);
    bus.emit({ type: 'run', run });
  };
  if (immediate) {
    clearTimeout(pendingEmit.get(run.id));
    return fire();
  }
  if (!pendingEmit.has(run.id)) pendingEmit.set(run.id, setTimeout(fire, 120));
}
function syncStatus(run: Run) {
  if (run.status === 'running' || run.status === 'waiting') run.status = Object.values(run.nodes).some((n) => n.status === 'waiting') ? 'waiting' : 'running';
}
function addStep(rc: RunCtx, nodeId: string, step: Omit<Step, 'ts'>) {
  const st = rc.run.nodes[nodeId];
  if (!st) return;
  st.steps.push({ ts: Date.now(), ...step, result: step.result && step.result.length > 4000 ? step.result.slice(0, 4000) + '…' : step.result });
  touch(rc.run);
}

// ---------- live text (streamed to the UI, not saved) ----------
const liveBuf = new Map<string, { text: string; agent?: string; timer: NodeJS.Timeout }>();
function liveDelta(rc: RunCtx, nodeId: string, agent: string | undefined, text: string, reset = false) {
  const runId = rc.run.id;
  const key = `${runId}:${nodeId}`;
  const pending = liveBuf.get(key);
  if (reset) {
    if (pending) clearTimeout(pending.timer);
    liveBuf.delete(key);
    bus.emit({ type: 'delta', runId, nodeId, agent, text: '', reset: true });
    return;
  }
  if (!text) return;
  if (pending) {
    pending.text += text;
    return;
  }
  // Batch tokens into ~12 updates a second.
  const b = { text, agent, timer: setTimeout(() => (liveBuf.delete(key), bus.emit({ type: 'delta', runId, nodeId, agent: b.agent, text: b.text })), 80) };
  liveBuf.set(key, b);
}

// ---------- usage, cost and budget ----------
const budgetStops = new Map<string, string>();
const budgetCut = new Set<string>(); // runs where the budget actually kept work from happening
const budgetBase = new Map<string, number>(); // spend when this attempt started, so a retry gets a fresh budget
const estimates = new Map<string, number>(); // `${runId}:${nodeId}` -> spend so far of a Claude-plan agent still working
const spent = (r: Run) => (r.usage.costUsd ?? 0) + (r.usage.planUsd ?? 0);
const usd = (n: number) => `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;
/** Stop the run once it has used its budget. No new agent starts; one still writing gets `graceMs` to hand in its result. */
function checkBudget(rc: RunCtx, graceMs = 0) {
  const limit = rc.run.budgetUsd;
  if (!limit || budgetStops.has(rc.run.id)) return;
  let inFlight = 0;
  for (const [k, v] of estimates) if (k.startsWith(`${rc.run.id}:`)) inFlight += v;
  const used = spent(rc.run) - (budgetBase.get(rc.run.id) ?? 0) + inFlight;
  if (used < limit) return;
  budgetStops.set(rc.run.id, `Budget reached: this run used ${usd(used)} of its ${usd(limit)} limit, so it was stopped. Finished steps are kept — raise the budget and use "Retry from failure" to continue.`);
  const ac = controllers.get(rc.run.id); // this attempt's controller, so a late timer can't stop a retry
  if (graceMs) setTimeout(() => ac?.abort(), graceMs);
  else ac?.abort();
}
function addUsage(rc: RunCtx, nodeId: string, u: Omit<ChatUsage, 'costUsd'> & { costUsd?: number | null; calls?: number }) {
  const calls = u.calls ?? 1;
  const node = rc.run.nodes[nodeId];
  if (node) node.usage ??= { inputTokens: 0, outputTokens: 0, calls: 0 };
  for (const t of node ? [rc.run.usage, node.usage!] : [rc.run.usage]) {
    t.inputTokens += u.inputTokens;
    t.outputTokens += u.outputTokens;
    t.calls += calls;
    if (u.cacheReadTokens) t.cacheReadTokens = (t.cacheReadTokens ?? 0) + u.cacheReadTokens;
    if (u.costUsd === null) t.unpriced = (t.unpriced ?? 0) + calls;
    else if (u.costUsd) t.costUsd = (t.costUsd ?? 0) + u.costUsd;
    if (u.planUsd) t.planUsd = (t.planUsd ?? 0) + u.planUsd;
  }
  touch(rc.run);
  checkBudget(rc);
}

// ---------- templating ----------
export function render(tpl: string, rc: RunCtx, input: string, jsonEscape = false) {
  return tpl.replace(/\{\{\s*([\w.\- ]+?)\s*\}\}/g, (m, key: string) => {
    let v: string | undefined;
    const k = key.trim();
    if (k === 'input') v = input;
    else if (k === 'trigger') v = rc.run.input;
    else if (k === 'date') v = new Date().toDateString();
    else if (k === 'time') v = new Date().toLocaleTimeString();
    else if (k === 'workspace') v = WORKSPACE;
    else if (k === 'outputs') v = rc.run.outputs ? rc.run.outputs.join(', ') : 'everything';
    else if (k === 'kind') v = rc.run.kind ?? 'unknown';
    else if (k.startsWith('node.')) {
      const id = rc.byLabel.get(k.slice(5).toLowerCase());
      v = id ? rc.run.nodes[id]?.output ?? '' : undefined;
    }
    if (v === undefined) return m;
    return jsonEscape ? JSON.stringify(v).slice(1, -1) : v;
  });
}

function clip(s: string, n = MAX_RESULT) {
  return s.length > n ? s.slice(0, n) + `\n…(${s.length - n} more chars truncated)` : s;
}
const toText = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v, null, 2));
const safeName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'worker';

// ---------- agent loop ----------
interface Worker {
  id: string;
  label: string;
  cfg: AgentConfig;
}

function systemPrompt(cfg: AgentConfig, rc: RunCtx, label: string, workers: Worker[], hasTools: boolean) {
  const lines = [
    `You are ${cfg.name}, ${cfg.role}.`,
    '',
    cfg.instructions.trim(),
    '',
    '## Context',
    `- Today is ${new Date().toDateString()}.`,
    `- You are the "${label}" step of the "${rc.flow.name}" team, run by an orchestrator for one person (the owner).`,
    '- Files live in a workspace folder; always use workspace-relative paths such as inbox/, outputs/, media/, apps/.',
  ];
  if (hasTools) lines.push('- Use tools when they help. Do not invent tool results. If a tool fails, adapt or explain.');
  if (workers.length)
    lines.push(
      '',
      '## Your team',
      ...workers.map((w) => `- delegate_to_${safeName(w.label)}: ${w.cfg.name} — ${w.cfg.role}`),
      'You are the lead. Plan the work, delegate focused, self-contained tasks (workers cannot see your conversation), run independent delegations early, review results, ask for revisions when quality is low, then deliver the final result yourself.',
    );
  lines.push('', '## Output');
  if (cfg.outputFormat === 'json') lines.push('Return only valid JSON, no commentary.');
  else if (cfg.outputFormat === 'text') lines.push('Return plain text only (no markdown), ready to use as-is.');
  else lines.push('Return the deliverable in clean Markdown. No preamble like "Sure" or "Here is"; just the result.');
  return lines.join('\n');
}

// ---------- checkpoints ----------
function ckGet(runId: string, key: string): ChatMessage[] | undefined {
  const m = checkpoints.get(runId)?.agents[key];
  return m ? structuredClone(m) : undefined;
}
function ckSet(runId: string, key: string, messages: ChatMessage[], flushNow = false) {
  const c = checkpoints.get(runId) ?? { id: runId, updatedAt: 0, agents: {} };
  c.agents[key] = messages;
  c.updatedAt = Date.now();
  checkpoints.put(c);
  if (flushNow) {
    checkpoints.flush();
    runs.flush();
  }
}

async function runAgent(rc: RunCtx, nodeId: string, label: string, cfg: AgentConfig, task: string, workers: Worker[] = [], ckKey = nodeId, followUp?: string): Promise<string> {
  const run = rc.run;
  if (run.dryRun) {
    for (const w of workers) {
      const ws = run.nodes[w.id];
      ws.status = 'done';
      ws.input = `(task from ${label})`;
      ws.output = `🧪 Dry run: ${w.cfg.name} would work here.`;
      addStep(rc, nodeId, { type: 'delegate', agent: cfg.name, tool: `delegate_to_${safeName(w.label)}`, text: 'dry run' });
    }
    addStep(rc, nodeId, { type: 'llm', agent: cfg.name, text: '(dry run — no model call)' });
    return `🧪 Dry run — **${label}** (${cfg.name}) would receive:\n\n${task.slice(0, 600)}`;
  }

  const creds = getSettings().credentials;
  const all = cfg.tools.map((n) => ({ n, t: getTool(n) }));
  const tools = all.filter((x) => x.t && (x.t.needs ?? []).every((k) => creds[k] || process.env[k])).map((x) => x.t!);
  const unavailable = all.filter((x) => !tools.includes(x.t!)).map((x) => (x.t ? `${x.n} (needs ${(x.t.needs ?? []).join(', ')})` : `${x.n} (not installed)`));
  const specs: ToolSpec[] = tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
  for (const w of workers)
    specs.push({
      name: `delegate_to_${safeName(w.label)}`,
      description: `Delegate a task to ${w.cfg.name} (${w.cfg.role}). Returns their result.`,
      parameters: { type: 'object', properties: { task: { type: 'string', description: 'Complete, self-contained instructions including all context they need' } }, required: ['task'] },
    });

  const system = systemPrompt(cfg, rc, label, workers, specs.length > 0);
  const { provider, model } = resolveModel(cfg.model);
  if (provider.kind !== 'claude-cli' && (cfg.skills?.length || cfg.shell))
    addStep(rc, nodeId, { type: 'log', text: `Skills and shell access only work on the Claude plan engine; ${provider.name} runs without them` });
  if (provider.kind === 'claude-cli') return runAgentWithClaude(rc, nodeId, label, cfg, task, workers, ckKey, specs, system, model, unavailable, followUp);
  const saved = ckGet(run.id, ckKey);
  const messages: ChatMessage[] = saved ?? [{ role: 'user', content: task || '(no input — use your instructions)' }];
  if (saved) addStep(rc, nodeId, { type: 'log', text: `Resumed from checkpoint (${saved.filter((m) => m.role === 'assistant').length} model turns kept)` });
  else {
    if (unavailable.length) addStep(rc, nodeId, { type: 'log', text: `Tools not available, skipped: ${unavailable.join('; ')}` });
    ckSet(run.id, ckKey, messages);
  }
  const maxSteps = Math.max(1, cfg.maxSteps || 8);

  const runCalls = async (calls: ToolCall[], interrupted: boolean) => {
    const results = await Promise.all(
      calls.map(async (call) => {
        const t1 = Date.now();
        let out: string;
        try {
          out = await execToolCall(rc, nodeId, label, cfg, call, workers, ckKey, interrupted);
        } catch (e) {
          out = `ERROR: ${(e as Error).message}`;
          addStep(rc, nodeId, { type: 'error', agent: cfg.name, tool: call.name, args: call.args, result: out, ms: Date.now() - t1 });
          return { call, out };
        }
        if (!call.name.startsWith('delegate_to_')) addStep(rc, nodeId, { type: 'tool', agent: cfg.name, tool: call.name, args: call.args, result: out, ms: Date.now() - t1 });
        return { call, out };
      }),
    );
    for (const { call, out } of results) messages.push({ role: 'tool', toolCallId: call.id, toolName: call.name, content: clip(out) });
    ckSet(run.id, ckKey, messages);
  };

  // The app stopped while this agent's tools were running: finish those calls first.
  const last = messages[messages.length - 1];
  if (last.role === 'assistant' && last.toolCalls?.length) await runCalls(last.toolCalls, true);

  const LIMIT = 'Step limit reached. Stop using tools and give your best final answer now.';
  for (let step = messages.filter((m) => m.role === 'assistant').length; step <= maxSteps; step++) {
    if (rc.signal.aborted) throw new Error('Cancelled');
    const final = step >= maxSteps;
    if (final && messages[messages.length - 1].content !== LIMIT) messages.push({ role: 'user', content: LIMIT });
    const t0 = Date.now();
    const res = await chat({
      model: cfg.model,
      system,
      messages,
      tools: final ? undefined : specs,
      temperature: cfg.temperature,
      signal: rc.signal,
      json: cfg.outputFormat === 'json',
      onDelta: (t) => liveDelta(rc, nodeId, cfg.name, t),
    }).finally(() => liveDelta(rc, nodeId, cfg.name, '', true));
    addUsage(rc, nodeId, res.usage);
    if (res.text || !res.toolCalls.length) addStep(rc, nodeId, { type: 'llm', agent: cfg.name, text: res.text || '(empty reply)', ms: Date.now() - t0 });
    if (!res.toolCalls.length || final) return res.text;

    messages.push({ role: 'assistant', content: res.text, toolCalls: res.toolCalls });
    // Persist the intent before acting; write to disk right away when anything has side effects.
    ckSet(run.id, ckKey, messages, res.toolCalls.some((c) => getTool(c.name)?.sideEffect));
    await runCalls(res.toolCalls, false);
  }
  return '';
}

// ---------- agents on the Claude plan (Claude Code drives the loop, factory tools via MCP) ----------
const INFLIGHT = '\u0000inflight';
const stable = (v: unknown): string => (v && typeof v === 'object' ? (Array.isArray(v) ? `[${v.map(stable).join(',')}]` : `{${Object.keys(v as object).sort().map((k) => `${k}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`) : JSON.stringify(v));
const shortHash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 12);

function ckPatch(runId: string, fn: (c: NonNullable<ReturnType<typeof checkpoints.get>>) => void, flushNow = false) {
  const c = checkpoints.get(runId) ?? { id: runId, updatedAt: 0, agents: {} };
  fn(c);
  c.updatedAt = Date.now();
  checkpoints.put(c);
  if (flushNow) checkpoints.flush();
}

async function runAgentWithClaude(
  rc: RunCtx,
  nodeId: string,
  label: string,
  cfg: AgentConfig,
  task: string,
  workers: Worker[],
  ckKey: string,
  specs: ToolSpec[],
  system: string,
  model: string,
  unavailable: string[],
  followUp?: string,
): Promise<string> {
  const run = rc.run;
  // Claude Code's own web tools are better than the keyless fallbacks and run on the same plan.
  const builtins: string[] = [];
  if (cfg.tools.includes('web_search')) builtins.push('WebSearch');
  if (cfg.tools.includes('fetch_url')) builtins.push('WebFetch');
  const mcpTools = specs.filter((s) => !(s.name === 'web_search' && builtins.includes('WebSearch')) && !(s.name === 'fetch_url' && builtins.includes('WebFetch')));

  // Claude Code skills: a throwaway plugin folder that links to exactly the chosen skills.
  const plugin = cfg.skills?.length ? skillPlugin(cfg.skills, randomUUID().slice(0, 8)) : null;
  if (plugin?.missing.length) addStep(rc, nodeId, { type: 'log', text: `Skills not found, skipped: ${plugin.missing.join(', ')}` });
  if (plugin?.dirs.length) builtins.push('Skill');
  // Shell + file tools in workspace/ (what most skills need). Ask once per agent run unless approvals are off.
  if (cfg.shell && (await shellAllowed(rc, nodeId, label, cfg, task, ckKey, plugin?.dirs ?? []))) builtins.push(...SHELL_TOOLS);

  let sid = checkpoints.get(run.id)?.sessions?.[ckKey];
  const resume = !!sid;
  if (resume) addStep(rc, nodeId, { type: 'log', text: followUp ? 'Back to the same Claude Code session with your feedback' : 'Resuming the Claude Code session' });
  else {
    if (followUp) task = `${task}\n\n${followUp}`;
    if (unavailable.length) addStep(rc, nodeId, { type: 'log', text: `Tools not available, skipped: ${unavailable.join('; ')}` });
    sid = randomUUID();
    ckPatch(run.id, (c) => (c.sessions = { ...(c.sessions ?? {}), [ckKey]: sid! }), true);
  }

  const callTool = async (name: string, args: Record<string, unknown>) => {
    const tool = getTool(name);
    const se = !!tool?.sideEffect;
    const sig = `${ckKey}|${name}|${stable(args)}`;
    const prev = se ? checkpoints.get(run.id)?.done?.[sig] : undefined;
    if (prev !== undefined && prev !== INFLIGHT) return `${prev}\n(This exact action already ran before the app restarted, so it was not repeated.)`;
    if (se) ckPatch(run.id, (c) => (c.done = { ...(c.done ?? {}), [sig]: INFLIGHT }), true);
    const t1 = Date.now();
    try {
      const out = await execToolCall(rc, nodeId, label, cfg, { id: `h${shortHash(sig)}`, name, args }, workers, ckKey, prev === INFLIGHT);
      if (!name.startsWith('delegate_to_')) addStep(rc, nodeId, { type: 'tool', agent: cfg.name, tool: name, args, result: out, ms: Date.now() - t1 });
      if (se) ckPatch(run.id, (c) => (c.done![sig] = out));
      return clip(out);
    } catch (e) {
      addStep(rc, nodeId, { type: 'error', agent: cfg.name, tool: name, args, result: (e as Error).message, ms: Date.now() - t1 });
      if (se) ckPatch(run.id, (c) => delete c.done![sig]);
      throw e;
    }
  };

  const estKey = `${run.id}:${nodeId}`;
  const opts = {
    model,
    system,
    task,
    mcpTools,
    builtins,
    pluginDir: plugin?.dirs.length ? plugin.pluginDir : undefined,
    addDirs: plugin?.dirs,
    maxTurns: Math.max(1, cfg.maxSteps || 8) * 2 + 2 + (cfg.shell ? 20 : 0),
    sessionId: sid!,
    resume,
    followUp,
    signal: rc.signal,
    port: PORT,
    callTool,
    onStep: (s: Omit<Step, 'ts'>) => addStep(rc, nodeId, { ...s, agent: cfg.name }),
    onDelta: (t: string, reset: boolean) => liveDelta(rc, nodeId, cfg.name, t, reset),
    onEstimate: (usd: number, final: boolean) => {
      estimates.set(estKey, usd);
      // Over budget: an agent whose last turn was its answer may finish handing it in (fallback 60 s);
      // one that wants to call more tools is stopped now.
      checkBudget(rc, final ? 60_000 : 0);
      if (!final && budgetStops.has(run.id)) controllers.get(run.id)?.abort();
    },
    onUsage: (u: { inputTokens: number; outputTokens: number; cacheReadTokens: number; planUsd: number; turns: number }) => {
      estimates.delete(estKey);
      addUsage(rc, nodeId, { ...u, costUsd: 0, calls: u.turns }); // on the Claude plan: no money spent
    },
  };
  try {
    return await runClaudeAgent(opts).finally(() => {
      liveDelta(rc, nodeId, cfg.name, '', true);
      // Stopped before Claude Code reported its usage (cancel, budget, crash): keep what was estimated.
      const est = estimates.get(estKey);
      estimates.delete(estKey);
      if (est) addUsage(rc, nodeId, { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0, planUsd: est, calls: 0 });
    });
  } catch (e) {
    if (!(e instanceof ResumeFailed)) throw e;
    addStep(rc, nodeId, { type: 'log', text: 'The earlier Claude Code session was not found; starting this agent again' });
    const fresh = randomUUID();
    ckPatch(run.id, (c) => (c.sessions![ckKey] = fresh), true);
    return runClaudeAgent({ ...opts, task: followUp ? `${task}\n\n${followUp}` : task, sessionId: fresh, resume: false });
  } finally {
    plugin?.cleanup();
  }
}

const SHELL_TOOLS = ['Bash', 'Read', 'Write', 'Edit', 'Glob', 'Grep'];

/** One approval per agent run before it may run commands; remembered across restarts. */
async function shellAllowed(rc: RunCtx, nodeId: string, label: string, cfg: AgentConfig, task: string, ckKey: string, skillDirs: string[]): Promise<boolean> {
  if (cfg.approval === 'never') return true;
  const key = `shell:${ckKey}`;
  const prev = checkpoints.get(rc.run.id)?.done?.[key];
  if (prev !== undefined) return prev === 'approved';
  rc.run.nodes[nodeId].status = 'waiting';
  rc.run.status = 'waiting';
  touch(rc.run, true);
  const a = await requestApproval(
    {
      runId: rc.run.id,
      flowName: rc.flow.name,
      nodeId,
      nodeLabel: label,
      kind: 'tool',
      tool: 'shell',
      key,
      title: `${cfg.name} wants to run commands and edit files on this PC`,
      content: [
        `Working folder: ${WORKSPACE}`,
        cfg.skills?.length ? `Skills: ${cfg.skills.join(', ')}` : '',
        ...skillDirs.map((d) => `Can read: ${d}`),
        '',
        'Approving lets this agent run any command (ffmpeg, python, npm…) for this task without asking again. Rejecting runs it without shell access.',
        '',
        `Task:\n${task.slice(0, 1500)}`,
      ]
        .filter((l, i) => l || i > 0)
        .join('\n'),
    },
    rc.signal,
  );
  rc.run.nodes[nodeId].status = 'running';
  syncStatus(rc.run);
  touch(rc.run, true);
  addStep(rc, nodeId, { type: 'approval', tool: 'shell', text: a.status });
  if (a.status === 'expired') throw new Error('Cancelled');
  ckPatch(rc.run.id, (c) => (c.done = { ...(c.done ?? {}), [key]: a.status }), true);
  return a.status === 'approved';
}

async function execToolCall(rc: RunCtx, nodeId: string, label: string, cfg: AgentConfig, call: ToolCall, workers: Worker[], ckKey: string, interrupted: boolean): Promise<string> {
  const { name } = call;
  let args = call.args;
  if (name.startsWith('delegate_to_')) {
    const w = workers.find((x) => `delegate_to_${safeName(x.label)}` === name);
    if (!w) throw new Error(`Unknown worker ${name}`);
    const ws = rc.run.nodes[w.id];
    const taskText = String(args.task ?? '');
    if (!interrupted) addStep(rc, nodeId, { type: 'delegate', agent: cfg.name, tool: name, text: taskText });
    ws.status = 'running';
    ws.startedAt ??= Date.now();
    if (!ws.input?.includes(taskText)) ws.input = (ws.input ? ws.input + '\n\n---\n\n' : '') + taskText;
    touch(rc.run);
    try {
      const out = await runAgent(rc, w.id, w.label, w.cfg, taskText, [], `${w.id}:${call.id}`);
      ws.output = (ws.output ? ws.output + '\n\n---\n\n' : '') + out;
      ws.status = 'done';
      ws.endedAt = Date.now();
      touch(rc.run);
      return out;
    } catch (e) {
      ws.status = 'failed';
      ws.error = (e as Error).message;
      touch(rc.run);
      throw e;
    }
  }
  const tool = getTool(name);
  if (!tool) throw new Error(`Tool "${name}" is not available`);
  // A side-effect call cut off by a restart may already have happened: always ask before repeating it.
  const repeatRisk = interrupted && !!tool.sideEffect;
  const needs = repeatRisk || cfg.approval === 'always' || (cfg.approval === 'side-effects' && tool.sideEffect);
  if (needs) {
    rc.run.nodes[nodeId].status = 'waiting';
    rc.run.status = 'waiting';
    touch(rc.run, true);
    const a = await requestApproval(
      {
        runId: rc.run.id,
        flowName: rc.flow.name,
        nodeId,
        nodeLabel: label,
        kind: 'tool',
        tool: name,
        key: `tool:${ckKey}:${call.id}`,
        title: repeatRisk ? `Run ${name} again? The app closed while ${cfg.name} was running it, so it may already have happened.` : `${cfg.name} wants to run ${name}`,
        content: JSON.stringify(args, null, 2),
      },
      rc.signal,
    );
    rc.run.nodes[nodeId].status = 'running';
    syncStatus(rc.run);
    touch(rc.run, true);
    addStep(rc, nodeId, { type: 'approval', tool: name, text: `${a.status}${a.note ? `: ${a.note}` : ''}` });
    if (a.status !== 'approved')
      return repeatRisk
        ? 'The owner chose NOT to repeat this action (it was probably already done before the app restarted). Treat it as completed and continue.'
        : `The owner REJECTED this action${a.note ? ` with feedback: ${a.note}` : ''}. Do not retry the same action; adapt or finish without it.`;
    try {
      args = JSON.parse(a.content);
    } catch {
      /* keep original args */
    }
  }
  const ctx = makeToolContext({ runId: rc.run.id, flowName: rc.flow.name, agent: cfg.name, signal: rc.signal, log: (m) => addStep(rc, nodeId, { type: 'log', text: m }), onUsage: (u) => addUsage(rc, nodeId, u) });
  return toText(await tool.run(args, ctx));
}

// ---------- graph execution ----------
function agentFileOf(n: FlowNode): AgentFile | null {
  if (!n.data.agentFile) return null;
  try {
    return readAgentFile(n.data.agentFile);
  } catch (e) {
    throw new Error(`Agent file ${n.data.agentFile}: ${(e as Error).message}`);
  }
}

function agentCfg(n: FlowNode): AgentConfig {
  const f = agentFileOf(n);
  return { ...DEFAULT_AGENT, ...(n.data.agent ?? {}), ...(f?.cfg ?? {}), name: f?.cfg.name || n.data.agent?.name || n.data.label };
}

/** Outputs a node works for (from its agent file, else the node). Empty = it always runs. */
function runsForOf(n: FlowNode): string[] {
  try {
    const f = agentFileOf(n);
    if (f?.runsFor.length) return f.runsFor;
  } catch {
    /* a broken file fails when the node runs, with a clear message */
  }
  return n.data.runsFor ?? [];
}

/** False when the run has a tick-list and none of this node's outputs are ticked. */
function wanted(run: Run, n: FlowNode): boolean {
  const tags = runsForOf(n);
  return !tags.length || !run.outputs || tags.some((t) => run.outputs!.includes(t));
}

const outputLabels = (run: Run, ids: string[]) => ids.map((id) => run.catalog?.find((c) => c.id === id)?.label ?? id).join(', ') || 'nothing';

/** The tick-list step: what should the team make from this video? */
async function chooseOutputs(rc: RunCtx, n: FlowNode, input: string): Promise<string> {
  const run = rc.run;
  const d = n.data;
  if (!run.kind)
    for (const st of Object.values(run.nodes)) {
      const m = /^Kind:\s*([a-z-]+)\s*$/im.exec(st.output ?? '');
      if (m) {
        run.kind = m[1].toLowerCase();
        break;
      }
    }
  const kind = run.kind;
  // "Main video: ready" from the first step = the owner brought a finished edit, so nobody re-edits it.
  const ownEdit = Object.values(run.nodes).some((st) => /^Main video:\s*ready/im.test(st.output ?? ''));
  const catalog = (run.catalog ?? []).filter((c) => (!c.kinds?.length || !kind || c.kinds.includes(kind)) && !(ownEdit && c.id === 'main-video'));
  if (!catalog.length) return input;
  const ids = new Set(catalog.map((c) => c.id));
  let suggested: string[] = [];
  if (run.outputsGiven && run.outputs) suggested = run.outputs.filter((id) => ids.has(id));
  else {
    const line = /suggested outputs?\s*[:=]\s*(.+)$/im.exec(input)?.[1] ?? '';
    suggested = line.split(/[\s,]+/).map((s) => s.replace(/[`*_.]/g, '').trim()).filter((id) => ids.has(id));
    if (!suggested.length) suggested = (run.presets?.find((p) => p.defaultFor === kind)?.outputs ?? [...ids]).filter((id) => ids.has(id));
  }
  if (run.dryRun || (run.mode !== 'pilot' && run.outputsGiven)) {
    run.outputs = suggested;
    addStep(rc, n.id, { type: 'log', text: `Making: ${outputLabels(run, suggested)}` });
    return input;
  }
  run.nodes[n.id].status = 'waiting';
  run.status = 'waiting';
  touch(run, true);
  const a = await requestApproval(
    {
      runId: run.id,
      flowName: rc.flow.name,
      nodeId: n.id,
      nodeLabel: d.label,
      kind: 'choose',
      key: `choose:${n.id}`,
      title: d.message || `What should the team make from this ${kind ? `${kind} ` : ''}video?`,
      content: input,
      choices: catalog.map((c) => ({ id: c.id, label: c.label, hint: c.hint, checked: suggested.includes(c.id) })),
    },
    rc.signal,
  );
  run.nodes[n.id].status = 'running';
  syncStatus(run);
  if (a.status === 'expired') throw new Error('Cancelled');
  if (a.status !== 'approved') {
    run.nodes[n.id].status = 'rejected';
    run.nodes[n.id].output = a.note ?? '';
    touch(run, true);
    throw new Error('Rejected');
  }
  run.outputs = (a.chosen ?? suggested).filter((id) => ids.has(id));
  addStep(rc, n.id, { type: 'approval', text: `Making: ${outputLabels(run, run.outputs)}` });
  touch(run, true);
  return a.content;
}

/**
 * Pilot mode: show the owner each step's result before the team moves on. They approve it (edits flow on),
 * send it back with a note (the agent redoes it, in the same session when it can), or stop the run.
 * The result is checkpointed first, so a restart goes straight back to the review instead of redoing the work.
 */
async function pilotReview(rc: RunCtx, n: FlowNode, first: { out: string; round: number }, redo?: (note: string, prev: string) => Promise<string>): Promise<string> {
  const run = rc.run;
  let { out, round } = first;
  for (;;) {
    ckPatch(run.id, (c) => (c.done = { ...(c.done ?? {}), [`out:${n.id}`]: JSON.stringify({ out, round }) }), true);
    if (run.mode !== 'pilot' || run.dryRun) return out;
    run.nodes[n.id].status = 'waiting';
    run.nodes[n.id].output = out;
    run.status = 'waiting';
    touch(run, true);
    const a = await requestApproval(
      {
        runId: run.id,
        flowName: rc.flow.name,
        nodeId: n.id,
        nodeLabel: n.data.label,
        kind: 'review',
        key: `review:${n.id}:${round}`,
        round,
        title: round > 1 ? `Check ${n.data.label}'s redo (try ${round})` : `Check ${n.data.label}'s work`,
        content: out,
      },
      rc.signal,
    );
    run.nodes[n.id].status = 'running';
    syncStatus(run);
    touch(run, true);
    addStep(rc, n.id, { type: 'approval', text: `${a.status === 'rejected' && a.note && redo ? 'sent back' : a.status}${a.note ? `: ${a.note}` : ''}` });
    if (a.status === 'approved') return a.content;
    if (a.status === 'expired') throw new Error('Cancelled');
    if (a.note && redo && round < 5) {
      out = await redo(a.note, a.content);
      round++;
      continue;
    }
    run.nodes[n.id].status = 'rejected';
    run.nodes[n.id].output = a.note ?? '';
    touch(run, true);
    throw new Error('Rejected');
  }
}

/** A result saved before a restart, still waiting for its pilot review. */
function savedResult(rc: RunCtx, nodeId: string): { out: string; round: number } | null {
  if (!rc.interrupted.has(nodeId)) return null;
  const raw = checkpoints.get(rc.run.id)?.done?.[`out:${nodeId}`];
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

type FlowLike = Pick<Flow, 'name' | 'nodes' | 'edges'>;

function launch(run: Run, flow: FlowLike, interrupted = new Set<string>()) {
  const ac = new AbortController();
  controllers.set(run.id, ac);
  budgetBase.set(run.id, spent(run));
  execute(run, flow, ac.signal, interrupted)
    .catch((e) => {
      run.status = 'failed';
      run.error = (e as Error).message;
    })
    .finally(() => {
      const stop = budgetStops.get(run.id);
      // Only call it a failure when the budget cut work short; a run that finished just over budget stays done.
      if (stop && (budgetCut.has(run.id) || Object.values(run.nodes).some((st) => st.status === 'failed' || !TERMINAL.has(st.status)))) {
        run.status = 'failed';
        run.error = stop;
        for (const st of Object.values(run.nodes))
          if (!TERMINAL.has(st.status)) {
            st.status = st.status === 'pending' ? 'skipped' : 'failed';
            if (st.status === 'failed') st.error = 'Stopped: budget reached';
          }
      }
      budgetStops.delete(run.id);
      budgetCut.delete(run.id);
      budgetBase.delete(run.id);
      controllers.delete(run.id);
      run.endedAt = Date.now();
      touch(run, true);
      checkpoints.remove(run.id);
      expireRunApprovals(run.id);
    });
}

export interface RunOptions {
  mode?: Run['mode'];
  preset?: string; // a preset id from the flow
  outputs?: string[]; // or an explicit tick-list
}

export function startRun(flow: Flow, input: string, trigger: Run['trigger'], dryRun = false, opts: RunOptions = {}): Run {
  const nodes = flow.nodes.filter((n) => n.type !== 'note');
  const preset = opts.preset ? flow.presets?.find((p) => p.id === opts.preset) : undefined;
  if (opts.preset && !preset) throw new Error(`Unknown preset "${opts.preset}". Presets: ${(flow.presets ?? []).map((p) => p.id).join(', ') || 'none'}`);
  const outputs = opts.outputs?.length ? opts.outputs : preset?.outputs;
  const run: Run = {
    id: uid('run_'),
    flowId: flow.id,
    flowName: flow.name,
    flowEmoji: flow.emoji,
    status: 'running',
    input,
    trigger,
    dryRun,
    startedAt: Date.now(),
    nodes: Object.fromEntries(nodes.map((n) => [n.id, { status: 'pending', steps: [] } as RunNodeState])),
    snapshot: { nodes: flow.nodes, edges: flow.edges },
    usage: { inputTokens: 0, outputTokens: 0, calls: 0 },
    budgetUsd: flow.budgetUsd && flow.budgetUsd > 0 ? flow.budgetUsd : undefined,
    mode: opts.mode ?? flow.mode ?? 'ready',
    catalog: flow.catalog,
    presets: flow.presets,
    outputs,
    outputsGiven: !!outputs,
  };
  touch(run, true);
  launch(run, flow);
  return run;
}

/**
 * Continue a run from where it stopped, using the graph it started with.
 * - 'restart': the app closed mid-run. Finished nodes are kept; in-flight nodes continue from their
 *   agent checkpoints and waiting approvals are re-attached.
 * - 'retry': a failed, rejected or cancelled run. Finished nodes are kept; everything else runs again.
 */
export function resumeRun(id: string, mode: 'restart' | 'retry'): Run | null {
  const run = runs.get(id);
  if (!run || controllers.has(id)) return null;
  if (mode === 'retry' && !['failed', 'cancelled'].includes(run.status)) return null;
  const again = mode === 'restart' ? ['running', 'waiting'] : ['running', 'waiting', 'failed', 'skipped', 'rejected', 'pending'];
  const interrupted = new Set<string>();
  if (mode === 'retry') checkpoints.remove(run.id);
  for (const [nodeId, st] of Object.entries(run.nodes)) {
    if (!again.includes(st.status)) continue;
    if (st.status === 'running' || st.status === 'waiting') interrupted.add(nodeId);
    st.status = 'pending';
    st.error = undefined;
    if (mode === 'retry') {
      st.output = undefined;
      st.route = undefined;
    }
    st.steps.push({ ts: Date.now(), type: 'log', text: mode === 'restart' ? '↻ Resuming after the app restarted' : '↻ Retrying' });
  }
  run.status = 'running';
  run.error = undefined;
  run.output = undefined;
  run.endedAt = undefined;
  run.resumes = (run.resumes ?? 0) + 1;
  touch(run, true);
  launch(run, { name: run.flowName, nodes: run.snapshot.nodes, edges: run.snapshot.edges }, interrupted);
  return run;
}

/** On startup: pick up runs the app was in the middle of (up to a week old). */
export function resumeInterruptedRuns() {
  const week = 7 * 86400000;
  for (const r of runs.all()) {
    if (r.status !== 'running' && r.status !== 'waiting') continue;
    if (Date.now() - r.startedAt > week) {
      r.status = 'failed';
      r.error = 'Interrupted: the app was closed while this run was active (too old to resume automatically; use Retry).';
      for (const st of Object.values(r.nodes)) if (!TERMINAL.has(st.status)) st.status = 'failed';
      runs.put(r);
      continue;
    }
    console.log(`  ↻ resuming run ${r.id} (${r.flowName})`);
    resumeRun(r.id, 'restart');
  }
}

export function cancelRun(id: string) {
  const c = controllers.get(id);
  const run = runs.get(id);
  if (!run) return false;
  c?.abort();
  run.status = 'cancelled';
  for (const st of Object.values(run.nodes)) if (!TERMINAL.has(st.status)) st.status = st.status === 'pending' ? 'skipped' : 'failed';
  run.endedAt = Date.now();
  touch(run, true);
  return true;
}

async function execute(run: Run, flow: FlowLike, signal: AbortSignal, interrupted: Set<string>) {
  const nodes = flow.nodes.filter((n) => n.type !== 'note');
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const teamEdges = flow.edges.filter((e) => e.sourceHandle === 'team' && byId.has(e.source) && byId.has(e.target));
  const workerIds = new Set(teamEdges.map((e) => e.target));
  const edges = flow.edges.filter((e) => e.sourceHandle !== 'team' && byId.has(e.source) && byId.has(e.target) && !workerIds.has(e.source) && !workerIds.has(e.target));
  const incoming = new Map<string, FlowEdge[]>();
  for (const e of edges) incoming.set(e.target, [...(incoming.get(e.target) ?? []), e]);

  const rc: RunCtx = { run, flow, signal, interrupted, byLabel: new Map(nodes.map((n) => [n.data.label.toLowerCase(), n.id])) };
  const st = (id: string) => run.nodes[id];
  const edgeActive = (e: FlowEdge) => {
    const s = st(e.source);
    if (s.status !== 'done') return false;
    const src = byId.get(e.source)!;
    if (src.type === 'router') return e.sourceHandle === s.route;
    return true;
  };

  const runningSet = new Map<string, Promise<void>>();
  for (;;) {
    if (signal.aborted) break;
    let progressed = false;
    for (const n of nodes) {
      if (budgetStops.has(run.id)) {
        // Budget used up: start nothing new.
        if (nodes.some((x) => !workerIds.has(x.id) && st(x.id).status === 'pending')) budgetCut.add(run.id);
        break;
      }
      if (workerIds.has(n.id) || st(n.id).status !== 'pending' || runningSet.has(n.id)) continue;
      const inc = incoming.get(n.id) ?? [];
      if (inc.some((e) => !TERMINAL.has(st(e.source).status))) continue;
      const active = inc.filter(edgeActive);
      if (inc.length && !active.length) {
        st(n.id).status = 'skipped';
        progressed = true;
        continue;
      }
      if (!wanted(run, n)) {
        st(n.id).status = 'skipped';
        st(n.id).steps.push({ ts: Date.now(), type: 'log', text: `Skipped: only runs for ${outputLabels(run, runsForOf(n))}, and none of those were ticked` });
        touch(run);
        progressed = true;
        continue;
      }
      const input =
        active.length === 0
          ? run.input
          : active.length === 1
            ? st(active[0].source).output ?? ''
            : active.map((e) => `## From ${byId.get(e.source)!.data.label}\n\n${st(e.source).output ?? ''}`).join('\n\n');
      const s = st(n.id);
      s.status = 'running';
      s.input = input;
      s.startedAt = Date.now();
      touch(run);
      runningSet.set(
        n.id,
        execNode(rc, n, input, teamEdges.filter((e) => e.source === n.id).map((e) => byId.get(e.target)!))
          .then((out) => {
            if (s.status === 'running' || s.status === 'waiting') {
              s.status = 'done';
              s.output = out;
            }
          })
          .catch((e) => {
            if (s.status !== 'rejected') {
              s.status = 'failed';
              s.error = (e as Error).message;
            }
          })
          .finally(() => {
            s.endedAt = Date.now();
            liveDelta(rc, n.id, undefined, '', true);
            runningSet.delete(n.id);
            touch(run);
          }),
      );
      progressed = true;
    }
    if (progressed) continue;
    if (!runningSet.size) break;
    await Promise.race(runningSet.values());
  }

  if (run.status === 'cancelled') return;
  for (const n of nodes) {
    const ns = st(n.id);
    // Workers are driven by their lead; one resumed from a checkpoint may still read 'pending'/'running'.
    if (workerIds.has(n.id) && !TERMINAL.has(ns.status)) ns.status = ns.output ? 'done' : 'skipped';
    else if (ns.status === 'pending') ns.status = 'skipped';
  }
  const outputs = nodes.filter((n) => n.type === 'output' && st(n.id).status === 'done');
  const sinks = outputs.length ? outputs : nodes.filter((n) => !workerIds.has(n.id) && !edges.some((e) => e.source === n.id) && st(n.id).status === 'done' && n.type !== 'trigger');
  run.output = sinks.map((n) => (sinks.length > 1 ? `## ${n.data.label}\n\n` : '') + (st(n.id).output ?? '')).join('\n\n');
  const failed = nodes.filter((n) => st(n.id).status === 'failed');
  run.status = failed.length ? 'failed' : 'done';
  if (failed.length) run.error = failed.map((n) => `${n.data.label}: ${st(n.id).error}`).join('\n');
}

async function execNode(rc: RunCtx, n: FlowNode, input: string, workers: FlowNode[]): Promise<string> {
  const d = n.data;
  const run = rc.run;
  switch (n.type) {
    case 'trigger':
      return run.input || d.defaultInput || '';

    case 'agent':
    case 'supervisor': {
      const cfg = agentCfg(n);
      const tpl = agentFileOf(n)?.prompt?.trim() || d.prompt?.trim() || '{{input}}';
      const task = render(tpl, rc, input);
      const ws: Worker[] = n.type === 'supervisor' ? workers.filter((w) => w.type === 'agent' || w.type === 'supervisor').map((w) => ({ id: w.id, label: w.data.label, cfg: agentCfg(w) })) : [];
      const redo = async (note: string, prev: string) => {
        const followUp = `The owner reviewed your result and sent it back.\n\nTheir note: ${note}\n\nFix it. Redo any files that need it, then return the full corrected result (not only the changes).`;
        const { provider } = resolveModel(cfg.model);
        // On the Claude plan the agent continues its own session, so it remembers what it did.
        if (provider.kind === 'claude-cli') return runAgent(rc, n.id, d.label, cfg, task, ws, n.id, followUp);
        return runAgent(rc, n.id, d.label, cfg, `${task}\n\n## Your previous result\n${prev}\n\n${followUp}`, ws, `${n.id}#redo${Date.now()}`);
      };
      const saved = savedResult(rc, n.id);
      if (saved) addStep(rc, n.id, { type: 'log', text: 'Result was ready before the restart; back to your review' });
      return pilotReview(rc, n, saved ?? { out: await runAgent(rc, n.id, d.label, cfg, task, ws), round: 1 }, redo);
    }

    case 'router': {
      const routes = d.routes ?? [];
      if (!routes.length) throw new Error('Router has no routes');
      let chosen = routes[routes.length - 1];
      if (run.dryRun) chosen = routes[0];
      else if (d.routerMode === 'keyword') {
        const low = input.toLowerCase();
        chosen = routes.find((r) => r.match.split(',').map((k) => k.trim().toLowerCase()).filter(Boolean).some((k) => low.includes(k))) ?? chosen;
      } else {
        const menu = routes.map((r, i) => `${i + 1}. ${r.label}${r.match ? ` — ${r.match}` : ''}`).join('\n');
        const res = await completeWithUsage(
          'You are a router. Read the input and choose the single best route. Reply with only the route number.',
          `Routes:\n${menu}\n\nInput:\n${input.slice(0, 8000)}`,
          { model: d.routerModel, temperature: 0, signal: rc.signal },
        );
        addUsage(rc, n.id, res.usage);
        const idx = parseInt(res.text.match(/\d+/)?.[0] ?? '', 10) - 1;
        if (routes[idx]) chosen = routes[idx];
      }
      run.nodes[n.id].route = `route-${chosen.id}`;
      addStep(rc, n.id, { type: 'log', text: `Routed to "${chosen.label}"` });
      return input;
    }

    case 'approval': {
      if (d.pickOutputs) return chooseOutputs(rc, n, input);
      if (run.dryRun) {
        addStep(rc, n.id, { type: 'approval', text: 'auto-approved (dry run)' });
        return input;
      }
      run.nodes[n.id].status = 'waiting';
      run.status = 'waiting';
      touch(run, true);
      const a = await requestApproval(
        { runId: run.id, flowName: rc.flow.name, nodeId: n.id, nodeLabel: d.label, kind: 'node', key: `node:${n.id}`, title: d.message || `Review "${d.label}"`, content: input },
        rc.signal,
      );
      run.nodes[n.id].status = 'running';
      syncStatus(run);
      addStep(rc, n.id, { type: 'approval', text: `${a.status}${a.note ? `: ${a.note}` : ''}` });
      if (a.status !== 'approved') {
        run.nodes[n.id].status = 'rejected';
        run.nodes[n.id].output = a.note ?? '';
        touch(run, true);
        throw new Error('Rejected');
      }
      run.nodes[n.id].status = 'running';
      touch(run, true);
      return a.content;
    }

    case 'tool': {
      const saved = savedResult(rc, n.id);
      if (saved) return pilotReview(rc, n, saved);
      return pilotReview(rc, n, { out: await runToolNode(rc, n, input), round: 1 });
    }

    case 'output': {
      if (d.saveTo?.trim()) {
        const rel = render(d.saveTo, rc, input).replace(/\{\{.*?\}\}/g, '').replace(/[<>:"|?*]/g, '-');
        const stampDate = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
        const abs = wsPath(rel.replace('{stamp}', stampDate));
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, input);
        addStep(rc, n.id, { type: 'log', text: `Saved workspace/${wsRel(abs)}` });
      }
      return input;
    }
    default:
      return input;
  }
}

/** An Action node: call one tool with JSON arguments (templates filled in). */
async function runToolNode(rc: RunCtx, n: FlowNode, input: string): Promise<string> {
  const d = n.data;
  const run = rc.run;
  const tool = getTool(d.tool ?? '');
  if (!tool) throw new Error(`Tool "${d.tool}" is not available`);
  let args: Record<string, unknown> = {};
  const rendered = render(d.args?.trim() || '{}', rc, input, true);
  try {
    args = JSON.parse(rendered);
  } catch {
    throw new Error(`Arguments are not valid JSON after filling templates:\n${rendered.slice(0, 500)}`);
  }
  if (run.dryRun) {
    addStep(rc, n.id, { type: 'tool', tool: tool.name, args, result: '(dry run — not executed)' });
    return `🧪 Dry run — would call ${tool.name}`;
  }
  const repeatRisk = !!tool.sideEffect && rc.interrupted.has(n.id);
  if (tool.sideEffect && (d.confirm !== false || repeatRisk)) {
    run.nodes[n.id].status = 'waiting';
    run.status = 'waiting';
    touch(run, true);
    const a = await requestApproval(
      {
        runId: run.id,
        flowName: rc.flow.name,
        nodeId: n.id,
        nodeLabel: d.label,
        kind: 'tool',
        tool: tool.name,
        key: `toolnode:${n.id}`,
        title: repeatRisk ? `Run ${tool.name} again? The app closed while it was running, so it may already have happened.` : `Run ${tool.name}?`,
        content: JSON.stringify(args, null, 2),
      },
      rc.signal,
    );
    run.nodes[n.id].status = 'running';
    syncStatus(run);
    if (a.status !== 'approved') {
      run.nodes[n.id].status = 'rejected';
      touch(run, true);
      throw new Error('Rejected');
    }
    try {
      args = JSON.parse(a.content);
    } catch {
      /* keep */
    }
  }
  const t0 = Date.now();
  const out = toText(await tool.run(args, makeToolContext({ runId: run.id, flowName: rc.flow.name, signal: rc.signal, log: (m) => addStep(rc, n.id, { type: 'log', text: m }), onUsage: (u) => addUsage(rc, n.id, u) })));
  addStep(rc, n.id, { type: 'tool', tool: tool.name, args, result: out, ms: Date.now() - t0 });
  return out;
}
