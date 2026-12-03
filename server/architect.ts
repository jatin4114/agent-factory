import type { AgentConfig, Flow, FlowEdge, FlowNode, NodeType, RouteDef } from '../shared/types.ts';
import { DEFAULT_AGENT } from '../shared/types.ts';
import { autoLayout } from '../shared/layout.ts';
import { ICON_KEYS, iconKey } from '../shared/icons.ts';
import { complete, extractJson } from './llm/index.ts';
import { getTool, toolInfos } from './tools/registry.ts';

const COLORS = ['#ff6b2c', '#38bdf8', '#34d399', '#f59e0b', '#a78bfa', '#f472b6', '#14b8a6', '#60a5fa', '#a3e635'];

interface Draft {
  name: string;
  emoji?: string;
  description?: string;
  trigger?: { label?: string; mode?: 'manual' | 'schedule'; cron?: string; defaultInput?: string; inputHint?: string };
  nodes: {
    key: string;
    type: NodeType;
    label: string;
    agent?: Partial<AgentConfig>;
    prompt?: string;
    message?: string;
    routes?: RouteDef[];
    routerMode?: 'llm' | 'keyword';
    tool?: string;
    args?: unknown;
    saveTo?: string;
  }[];
  edges: { from: string; to: string; kind?: 'flow' | 'team'; route?: string }[];
}

function catalog() {
  return toolInfos()
    .map((t) => `- ${t.name}${t.sideEffect ? ' [side effect]' : ''}: ${t.description.slice(0, 160)}`)
    .join('\n');
}

const SYSTEM = `You are the Architect of an "agent factory". You design teams of AI agents as a graph for a single owner who wants max productivity.

Node types:
- agent: one specialist LLM with instructions and tools. Its input is the output of upstream nodes.
- supervisor: a lead agent. Agents connected to it with kind "team" become its workers (it delegates via tools, they are NOT in the main flow). Use when work needs planning + several specialists + review.
- router: picks ONE outgoing branch by meaning. Needs routes [{id,label,match}] and each outgoing edge sets "route" to a route id.
- approval: pauses so the owner can review/edit text. ALWAYS put one before anything is published or anything costly/irreversible.
- tool: calls one tool directly with JSON args (string), can use {{input}}.
- output: final result; set saveTo like "outputs/<slug>-{stamp}.md".
A trigger node with key "trigger" is created for you (manual or schedule with 5-field cron).

Design rules:
- 2-7 nodes in the main path. Prefer clear sequential pipelines; use parallel branches when independent; supervisor+team when coordination is needed.
- Give each agent a crisp role, detailed actionable instructions (steps, quality bar, output format), and only the tools it needs from the catalog (exact names).
- Social publishing: prefer save_to_outbox; only use post_* tools after an approval node.
- prompt (optional) is the task template for an agent; can use {{input}}, {{trigger}}, {{node.<Label>}}.
- "emoji" is an icon name for the team and each agent. Pick the closest from: ${ICON_KEYS.join(', ')}.

Reply with ONLY JSON:
{"name":"","emoji":"","description":"","trigger":{"label":"","mode":"manual","cron":"","defaultInput":"","inputHint":""},
 "nodes":[{"key":"","type":"agent","label":"","agent":{"name":"","role":"","emoji":"","instructions":"","tools":[],"maxSteps":8,"temperature":0.6,"outputFormat":"markdown"},"prompt":""}],
 "edges":[{"from":"trigger","to":"","kind":"flow"}]}`;

export async function architect(request: string): Promise<Omit<Flow, 'id' | 'createdAt' | 'updatedAt'>> {
  const reply = await complete(SYSTEM, `Tool catalog:\n${catalog()}\n\nWhat the owner wants:\n${request}`, { json: true, temperature: 0.3 });
  const d = extractJson<Draft>(reply);
  return draftToFlow(d);
}

export function draftToFlow(d: Draft): Omit<Flow, 'id' | 'createdAt' | 'updatedAt'> {
  const nodes: FlowNode[] = [];
  const keyToId = new Map<string, string>();
  const t = d.trigger ?? {};
  nodes.push({
    id: 'trigger',
    type: 'trigger',
    position: { x: 0, y: 0 },
    data: { label: t.label || 'Start', mode: t.mode === 'schedule' ? 'schedule' : 'manual', cron: t.cron || '0 9 * * *', scheduleEnabled: false, defaultInput: t.defaultInput ?? '', inputHint: t.inputHint ?? '' },
  });
  keyToId.set('trigger', 'trigger');
  (d.nodes ?? []).forEach((n, i) => {
    if (!n?.key || n.key === 'trigger') return;
    const id = `n${i + 1}_${n.key.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)}`;
    keyToId.set(n.key, id);
    const type: NodeType = ['agent', 'supervisor', 'router', 'approval', 'tool', 'output'].includes(n.type) ? n.type : 'agent';
    const node: FlowNode = { id, type, position: { x: 0, y: 0 }, data: { label: n.label || n.key } };
    if (type === 'agent' || type === 'supervisor') {
      const a = n.agent ?? {};
      node.data.agent = {
        ...DEFAULT_AGENT,
        ...a,
        name: a.name || n.label,
        tools: (a.tools ?? []).filter((x) => !!getTool(x)),
        color: COLORS[i % COLORS.length],
        emoji: iconKey(a.emoji),
        approval: 'side-effects',
      };
      if (n.prompt) node.data.prompt = n.prompt;
    } else if (type === 'router') {
      node.data.routerMode = n.routerMode ?? 'llm';
      node.data.routes = (n.routes ?? []).map((r, j) => ({ id: String(r.id || `r${j}`).replace(/[^a-zA-Z0-9_-]/g, ''), label: r.label, match: r.match ?? '' }));
    } else if (type === 'approval') node.data.message = n.message ?? 'Review before continuing.';
    else if (type === 'tool') {
      node.data.tool = n.tool;
      node.data.args = typeof n.args === 'string' ? n.args : JSON.stringify(n.args ?? {}, null, 2);
      node.data.confirm = true;
    } else if (type === 'output') node.data.saveTo = n.saveTo ?? `outputs/${(d.name || 'result').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-{stamp}.md`;
    nodes.push(node);
  });
  const edges: FlowEdge[] = [];
  for (const e of d.edges ?? []) {
    const s = keyToId.get(e.from);
    const tg = keyToId.get(e.to);
    if (!s || !tg || s === tg) continue;
    const src = nodes.find((n) => n.id === s)!;
    const sourceHandle = e.kind === 'team' && src.type === 'supervisor' ? 'team' : src.type === 'router' && e.route ? `route-${e.route}` : null;
    edges.push({ id: `e_${s}_${tg}_${sourceHandle ?? ''}`, source: s, target: tg, sourceHandle });
  }
  // Connect orphans so the flow always runs end to end.
  const hasIn = new Set(edges.map((e) => e.target));
  for (const n of nodes) if (n.id !== 'trigger' && !hasIn.has(n.id) && !edges.some((e) => e.target === n.id)) edges.push({ id: `e_trigger_${n.id}`, source: 'trigger', target: n.id, sourceHandle: null });
  return { name: d.name || 'New team', emoji: iconKey(d.emoji, 'Sparkle'), description: d.description || '', nodes: autoLayout(nodes, edges), edges };
}

export async function assistAgent(goal: string, current?: Partial<AgentConfig>) {
  const reply = await complete(
    `You write excellent system instructions for AI agents. Given the agent's goal, return ONLY JSON {"name":"","role":"","emoji":"","instructions":"","tools":[]}. emoji is an icon name, one of: ${ICON_KEYS.join(', ')}. Instructions: second person, numbered steps, quality bar, exact output format, what to avoid. Tools: only exact names from the catalog that the agent truly needs.`,
    `Tool catalog:\n${catalog()}\n\nCurrent agent: ${JSON.stringify(current ?? {})}\n\nGoal: ${goal}`,
    { json: true, temperature: 0.4 },
  );
  const j = extractJson<Partial<AgentConfig>>(reply);
  if (j.emoji) j.emoji = iconKey(j.emoji);
  j.tools = (j.tools ?? []).filter((x) => !!getTool(x));
  return j;
}
