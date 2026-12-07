/**
 * Create or update a team in the running Agent Factory from teams/<name>/team.json and its agent files.
 *   npm run team:content          (or: npx tsx teams/build-team.ts content)
 * Node positions you changed on the canvas are kept. Agent settings always come from the .md files at run
 * time; the copy written here only shows them on the canvas.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Flow, FlowEdge, FlowNode, NodeData } from '../shared/types.ts';
import { DEFAULT_AGENT } from '../shared/types.ts';
import { parseAgentFile } from '../server/teamfiles.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const team = process.argv[2] ?? 'content';
const API = `http://127.0.0.1:${process.env.AF_PORT ?? 4317}/api`;

interface Step {
  id: string;
  type: FlowNode['type'];
  label?: string;
  agentFile?: string;
  col: number;
  row: number;
  [k: string]: unknown;
}

const spec = JSON.parse(fs.readFileSync(path.join(HERE, team, 'team.json'), 'utf8'));

async function api<T>(p: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(API + p, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${await r.text()}`);
  return r.json() as Promise<T>;
}

const flows = await api<Flow[]>('/flows').catch(() => {
  console.error('Agent Factory is not running. Start it (Start Agent Factory.cmd or npm run dev) and try again.');
  process.exit(1);
});
const existing = flows.find((f) => f.name === spec.name);
const oldPos = new Map((existing?.nodes ?? []).map((n) => [n.id, n.position]));

const nodes: FlowNode[] = (spec.steps as Step[]).map((s) => {
  const { id, type, col, row, label, agentFile, ...rest } = s;
  const data: NodeData = { label: label ?? id, ...(rest as Partial<NodeData>) };
  if (agentFile) {
    const f = parseAgentFile(fs.readFileSync(path.join(HERE, agentFile), 'utf8'));
    data.agentFile = agentFile;
    data.label = label ?? f.cfg.name ?? id;
    data.agent = { ...DEFAULT_AGENT, ...f.cfg, name: f.cfg.name ?? data.label };
    data.runsFor = f.runsFor;
  }
  if (type === 'trigger') data.mode ??= 'manual';
  return { id, type, position: oldPos.get(id) ?? { x: col * 330, y: 260 + row * 190 }, data };
});
const edges: FlowEdge[] = (spec.edges as [string, string][]).map(([a, b]) => ({ id: `e-${a}-${b}`, source: a, target: b }));

const body = { name: spec.name, emoji: spec.emoji, description: spec.description, budgetUsd: spec.budgetUsd, catalog: spec.catalog, presets: spec.presets, nodes, edges };
if (existing) {
  // Keep the mode you picked in the app; the file only sets it for a new team.
  await api(`/flows/${existing.id}`, 'PUT', body);
  console.log(`Updated "${spec.name}" (${existing.id}): ${nodes.length} steps. Mode stays ${existing.mode ?? 'ready'}.`);
} else {
  const created = await api<Flow>('/flows', 'POST', { name: spec.name });
  await api(`/flows/${created.id}`, 'PUT', { ...body, mode: spec.mode });
  console.log(`Created "${spec.name}" (${created.id}): ${nodes.length} steps, mode ${spec.mode}.`);
}
