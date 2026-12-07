import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentDef, CustomTool, FileEntry, Flow, Settings } from '../shared/types.ts';
import { architect, assistAgent } from './architect.ts';
import { bus } from './bus.ts';
import { expireOrphanedApprovals, resolveApproval } from './engine/approvals.ts';
import { cancelRun, resumeInterruptedRuns, resumeRun, startRun } from './engine/runner.ts';
import { complete, listModels } from './llm/index.ts';
import { isValidCron, nextRuns, syncSchedules } from './scheduler.ts';
import { agents, approvals, customTools, flows, flushAll, getSettings, outbox, PORT, ROOT, runs, saveSettings, uid, WORKSPACE, wsPath, wsRel } from './store.ts';
import { mountBridge } from './claude/bridge.ts';
import { onPlanLimits, planLimits } from './claude/agent.ts';
import { claudeCandidates, claudeVersion, findClaude } from './claude/cli.ts';
import { installSkills, listSkills } from './skills.ts';
import { parseAgentFile, teamPath } from './teamfiles.ts';
import { templates } from './templates.ts';
import { readMemory, writeMemory } from './tools/files.ts';
import { getTool, makeToolContext, mcpStatus, pluginInfos, refreshMcp, toolInfos } from './tools/registry.ts';

const app = express();
app.use(express.json({ limit: '20mb' }));

type H = (req: Request, res: Response) => unknown;
const h = (fn: H) => (req: Request, res: Response, next: NextFunction) => Promise.resolve(fn(req, res)).catch(next);
const now = () => Date.now();
const p = (req: Request, k: string) => String(req.params[k]);

mountBridge(app);
onPlanLimits((limits) => bus.emit({ type: 'plan-limits', limits }));

// ---------- Claude plan ----------
app.get('/api/claude/status', (_q, res) => {
  const bin = findClaude();
  res.json({ path: bin, version: bin ? claudeVersion(bin) : '', candidates: claudeCandidates() });
});
app.get('/api/claude/limits', (_q, res) => res.json(planLimits()));

// ---------- spend ----------
app.get('/api/usage/summary', (_q, res) => {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  const month = new Date(day.getFullYear(), day.getMonth(), 1).getTime();
  const empty = () => ({ costUsd: 0, planUsd: 0, inputTokens: 0, outputTokens: 0, runs: 0, unpriced: 0 });
  const out = { today: empty(), month: empty(), all: empty() };
  for (const r of runs.all()) {
    for (const [k, since] of [['today', day.getTime()], ['month', month], ['all', 0]] as const) {
      if (r.startedAt < since) continue;
      const t = out[k];
      t.costUsd += r.usage.costUsd ?? 0;
      t.planUsd += r.usage.planUsd ?? 0;
      t.inputTokens += r.usage.inputTokens;
      t.outputTokens += r.usage.outputTokens;
      t.unpriced += r.usage.unpriced ?? 0;
      t.runs++;
    }
  }
  res.json(out);
});
app.post(
  '/api/claude/setup',
  h(async (req, res) => {
    const bin = findClaude();
    if (!bin) return res.json({ ok: false, error: 'Claude Code was not found. Install the Claude desktop app or Claude Code (claude.com/claude-code), sign in, then try again.' });
    let reply = '';
    try {
      reply = await complete('Reply with exactly: READY', 'Are you there?', { model: { provider: 'claude-cli', model: 'haiku' }, temperature: 0 });
    } catch (e) {
      return res.json({ ok: false, path: bin, version: claudeVersion(bin), error: (e as Error).message });
    }
    if (req.body?.makeDefault !== false) {
      const s = getSettings();
      saveSettings({ ...s, providers: s.providers.map((x) => (x.kind === 'claude-cli' ? { ...x, enabled: true } : x)), defaultModel: { provider: 'claude-cli', model: String(req.body?.model ?? 'sonnet') }, setupDone: true });
    }
    res.json({ ok: true, path: bin, version: claudeVersion(bin), reply });
  }),
);

// ---------- meta ----------
app.get('/api/health', (_q, r) => r.json({ ok: true }));
app.get('/api/meta', (_q, r) => r.json({ tools: toolInfos(), plugins: pluginInfos(), mcp: mcpStatus(), schedules: nextRuns(), workspace: WORKSPACE }));

// ---------- settings ----------
app.get('/api/settings', (_q, r) => r.json(getSettings()));
app.put(
  '/api/settings',
  h(async (req, res) => {
    const next = { ...getSettings(), ...(req.body as Partial<Settings>) };
    saveSettings(next);
    await refreshMcp();
    res.json(next);
  }),
);
app.get(
  '/api/providers/:id/models',
  h(async (req, res) => {
    const prov = getSettings().providers.find((x) => x.id === p(req, 'id'));
    if (!prov) return res.status(404).json({ error: 'Unknown provider' });
    res.json({ models: await listModels(prov) });
  }),
);
app.post(
  '/api/mcp/refresh',
  h(async (_q, res) => {
    await refreshMcp();
    res.json({ mcp: mcpStatus(), tools: toolInfos() });
  }),
);

// ---------- flows ----------
app.get('/api/flows', (_q, r) => r.json(flows.all()));
app.get('/api/flows/:id', (req, res) => {
  const f = flows.get(p(req, 'id'));
  return f ? res.json(f) : res.status(404).json({ error: 'Not found' });
});
app.post('/api/flows', (req, res) => {
  const body = req.body as Partial<Flow>;
  const f: Flow = { id: uid('flow_'), name: body.name || 'Untitled team', description: body.description ?? '', emoji: body.emoji || 'Sparkle', nodes: body.nodes ?? [], edges: body.edges ?? [], createdAt: now(), updatedAt: now(), template: body.template, budgetUsd: body.budgetUsd };
  if (!f.nodes.length) f.nodes.push({ id: 'trigger', type: 'trigger', position: { x: 0, y: 120 }, data: { label: 'Start', mode: 'manual', defaultInput: '' } });
  flows.put(f);
  syncSchedules();
  bus.emit({ type: 'flows' });
  res.json(f);
});
app.put('/api/flows/:id', (req, res) => {
  const prev = flows.get(p(req, 'id'));
  if (!prev) return res.status(404).json({ error: 'Not found' });
  const f: Flow = { ...prev, ...(req.body as Partial<Flow>), id: prev.id, createdAt: prev.createdAt, updatedAt: now() };
  for (const n of f.nodes) if (n.type === 'trigger' && n.data.mode === 'schedule' && n.data.scheduleEnabled && !isValidCron(n.data.cron ?? '')) return res.status(400).json({ error: `Invalid cron "${n.data.cron}"` });
  flows.put(f);
  syncSchedules();
  bus.emit({ type: 'flows' });
  res.json(f);
});
app.delete('/api/flows/:id', (req, res) => {
  flows.remove(p(req, 'id'));
  syncSchedules();
  bus.emit({ type: 'flows' });
  res.json({ ok: true });
});
app.post('/api/flows/:id/duplicate', (req, res) => {
  const prev = flows.get(p(req, 'id'));
  if (!prev) return res.status(404).json({ error: 'Not found' });
  const f: Flow = { ...structuredClone(prev), id: uid('flow_'), name: prev.name + ' (copy)', createdAt: now(), updatedAt: now() };
  for (const n of f.nodes) if (n.type === 'trigger') n.data.scheduleEnabled = false;
  flows.put(f);
  bus.emit({ type: 'flows' });
  res.json(f);
});
app.post('/api/flows/:id/run', (req, res) => {
  const f = flows.get(p(req, 'id'));
  if (!f) return res.status(404).json({ error: 'Not found' });
  const trig = f.nodes.find((n) => n.type === 'trigger');
  const input = typeof req.body?.input === 'string' ? req.body.input : (trig?.data.defaultInput ?? '');
  const b = req.body ?? {};
  try {
    const opts = { mode: b.mode === 'pilot' || b.mode === 'ready' ? b.mode : undefined, preset: typeof b.preset === 'string' && b.preset ? b.preset : undefined, outputs: Array.isArray(b.outputs) ? b.outputs.map(String) : undefined };
    res.json(startRun(f, input, b.trigger === 'api' ? 'api' : 'manual', !!b.dryRun, opts));
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

// ---------- templates + architect ----------
app.get('/api/templates', (_q, r) => r.json(templates));
app.post('/api/templates/:id/use', (req, res) => {
  const t = templates.find((x) => x.id === p(req, 'id'));
  if (!t) return res.status(404).json({ error: 'Not found' });
  const f: Flow = { ...structuredClone(t.flow), id: uid('flow_'), createdAt: now(), updatedAt: now(), template: t.id };
  flows.put(f);
  bus.emit({ type: 'flows' });
  res.json(f);
});
app.post(
  '/api/architect',
  h(async (req, res) => {
    const draft = await architect(String(req.body?.prompt ?? ''));
    if (req.body?.preview) return res.json(draft);
    const f: Flow = { ...draft, id: uid('flow_'), createdAt: now(), updatedAt: now() };
    flows.put(f);
    bus.emit({ type: 'flows' });
    res.json(f);
  }),
);
app.post(
  '/api/assist/agent',
  h(async (req, res) => res.json(await assistAgent(String(req.body?.goal ?? ''), req.body?.current))),
);

// ---------- agents library ----------
app.get('/api/agents', (_q, r) => r.json(agents.all()));
app.post('/api/agents', (req, res) => {
  const body = req.body as Partial<AgentDef>;
  const a = { ...body, id: body.id && agents.get(body.id) ? body.id : uid('ag_'), createdAt: body.createdAt ?? now(), updatedAt: now() } as AgentDef;
  agents.put(a);
  res.json(a);
});
app.delete('/api/agents/:id', (req, res) => res.json({ ok: agents.remove(p(req, 'id')) }));

// ---------- tools ----------
// ---------- Claude Code skills ----------
app.get('/api/skills', (_q, r) => r.json(listSkills()));
app.post(
  '/api/skills/install',
  h(async (req, res) => {
    try {
      res.json(await installSkills(String(req.body?.url ?? '')));
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  }),
);

app.get('/api/custom-tools', (_q, r) => r.json(customTools.all()));
app.post('/api/custom-tools', (req, res) => {
  const body = req.body as Partial<CustomTool>;
  const name = String(body.name ?? '').trim();
  if (!/^[a-zA-Z][a-zA-Z0-9_]{1,50}$/.test(name)) return res.status(400).json({ error: 'Tool name: letters, numbers, underscore; start with a letter' });
  try {
    JSON.parse(body.parameters || '{}');
  } catch {
    return res.status(400).json({ error: 'Parameters must be valid JSON schema' });
  }
  const t: CustomTool = { id: body.id && customTools.get(body.id) ? body.id : uid('ct_'), name, description: body.description ?? '', parameters: body.parameters || '{"type":"object","properties":{}}', code: body.code ?? 'return "ok";', sideEffect: !!body.sideEffect, createdAt: body.createdAt ?? now(), updatedAt: now() };
  customTools.put(t);
  res.json(t);
});
app.delete('/api/custom-tools/:id', (req, res) => res.json({ ok: customTools.remove(p(req, 'id')) }));
app.post(
  '/api/tools/test',
  h(async (req, res) => {
    const t = getTool(String(req.body?.name));
    if (!t) return res.status(404).json({ error: 'Unknown tool' });
    const t0 = now();
    try {
      const out = await t.run(req.body?.args ?? {}, makeToolContext());
      res.json({ ok: true, ms: now() - t0, result: typeof out === 'string' ? out : JSON.stringify(out, null, 2) });
    } catch (e) {
      res.json({ ok: false, ms: now() - t0, result: (e as Error).message });
    }
  }),
);
app.get('/api/memory', (_q, r) => r.json(readMemory()));
app.put('/api/memory', (req, res) => {
  writeMemory(req.body ?? {});
  res.json({ ok: true });
});

// ---------- runs + approvals ----------
app.get('/api/runs', (req, res) => {
  const flowId = req.query.flowId ? String(req.query.flowId) : null;
  const list = runs.all().filter((r) => !flowId || r.flowId === flowId);
  // Light list: drop heavy per-node step logs.
  res.json(list.slice(0, Number(req.query.limit ?? 100)).map((r) => ({ ...r, snapshot: undefined, nodes: Object.fromEntries(Object.entries(r.nodes).map(([k, v]) => [k, { status: v.status }])) })));
});
app.get('/api/runs/:id', (req, res) => {
  const r = runs.get(p(req, 'id'));
  return r ? res.json(r) : res.status(404).json({ error: 'Not found' });
});
app.post('/api/runs/:id/cancel', (req, res) => res.json({ ok: cancelRun(p(req, 'id')) }));
app.post('/api/runs/:id/retry', (req, res) => {
  const r = resumeRun(p(req, 'id'), 'retry');
  return r ? res.json(r) : res.status(400).json({ error: 'Only failed or cancelled runs can be retried' });
});
app.delete('/api/runs/:id', (req, res) => {
  cancelRun(p(req, 'id'));
  runs.remove(p(req, 'id'));
  bus.emit({ type: 'run-removed', id: p(req, 'id') });
  res.json({ ok: true });
});
app.get('/api/approvals', (_q, r) => r.json(approvals.all().slice(0, 200)));
app.post('/api/approvals/:id', (req, res) => {
  const { decision, content, note, chosen } = req.body ?? {};
  const a = resolveApproval(p(req, 'id'), decision === 'approved' ? 'approved' : 'rejected', content, note, Array.isArray(chosen) ? chosen : undefined);
  return a ? res.json(a) : res.status(404).json({ error: 'Not found' });
});

// ---------- team files (agents written as plain-English .md files) ----------
app.get('/api/team-file', (req, res) => {
  try {
    const abs = teamPath(String(req.query.path ?? ''));
    if (!fs.existsSync(abs)) return res.status(404).json({ error: 'File not found' });
    const text = fs.readFileSync(abs, 'utf8');
    res.json({ path: String(req.query.path), abs, text, parsed: parseAgentFile(text) });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});
app.put('/api/team-file', (req, res) => {
  try {
    const abs = teamPath(String(req.body?.path ?? ''));
    const text = String(req.body?.text ?? '');
    const parsed = parseAgentFile(text); // check it reads before saving
    fs.writeFileSync(abs, text);
    res.json({ path: req.body.path, abs, text, parsed });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

// ---------- outbox ----------
app.get('/api/outbox', (_q, r) => r.json(outbox.all()));
app.put('/api/outbox/:id', (req, res) => {
  const it = outbox.get(p(req, 'id'));
  if (!it) return res.status(404).json({ error: 'Not found' });
  Object.assign(it, req.body, { id: it.id });
  if (req.body?.status === 'posted') it.postedAt = now();
  outbox.put(it);
  bus.emit({ type: 'outbox', item: it });
  res.json(it);
});
app.delete('/api/outbox/:id', (req, res) => {
  outbox.remove(p(req, 'id'));
  bus.emit({ type: 'outbox-removed', id: p(req, 'id') });
  res.json({ ok: true });
});

// ---------- files ----------
app.get('/api/files', (req, res) => {
  const dir = wsPath(String(req.query.dir ?? '.'));
  if (!fs.existsSync(dir)) return res.json([]);
  const entries: FileEntry[] = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => !e.name.startsWith('.') && !e.name.endsWith('.tmp'))
    .map((e) => {
      const abs = path.join(dir, e.name);
      const st = fs.statSync(abs);
      return { name: e.name, path: wsRel(abs), dir: e.isDirectory(), size: st.size, mtime: st.mtimeMs };
    })
    .sort((a, b) => Number(b.dir) - Number(a.dir) || b.mtime - a.mtime);
  res.json(entries);
});
app.get('/api/files/raw', (req, res) => {
  const abs = wsPath(String(req.query.path ?? ''));
  if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) return res.status(404).end();
  res.sendFile(abs, { dotfiles: 'allow' });
});
app.post('/api/files/upload', (req, res) => {
  const name = path.basename(String(req.query.name ?? 'upload.bin')).replace(/[<>:"|?*]/g, '_');
  const abs = wsPath(path.posix.join(String(req.query.dir ?? 'inbox'), name));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const ws = fs.createWriteStream(abs);
  req.pipe(ws);
  ws.on('finish', () => res.json({ path: wsRel(abs) }));
  ws.on('error', (e) => res.status(500).json({ error: e.message }));
});
app.put('/api/files/text', (req, res) => {
  const abs = wsPath(String(req.body?.path ?? ''));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, String(req.body?.content ?? ''));
  res.json({ ok: true });
});
app.delete('/api/files', (req, res) => {
  const abs = wsPath(String(req.query.path ?? ''));
  if (abs === WORKSPACE) return res.status(400).json({ error: 'Refusing to delete the workspace' });
  fs.rmSync(abs, { recursive: true, force: true });
  res.json({ ok: true });
});

// ---------- live events ----------
app.get('/api/events', (req, res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
  res.write(`data: ${JSON.stringify({ type: 'hello', at: now() })}\n\n`);
  const off = bus.on((e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => {
    off();
    clearInterval(ping);
  });
});

// ---------- UI ----------
const dist = path.join(ROOT, 'web', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_q, r) => r.sendFile(path.join(dist, 'index.html')));
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[api]', err.message);
  res.status(500).json({ error: err.message });
});

// ---------- boot ----------
resumeInterruptedRuns();
expireOrphanedApprovals();
syncSchedules();
void refreshMcp();

app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  🏭 Agent Factory running → http://localhost:${PORT}\n  data: ${path.relative(process.cwd(), path.join(ROOT, 'data')) || 'data'} · workspace: ${WORKSPACE}\n`);
});
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const)
  process.on(sig, () => {
    flushAll();
    process.exit(0);
  });
process.on('exit', () => flushAll());
