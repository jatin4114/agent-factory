import { create } from 'zustand';
import type { AgentDef, Approval, Flow, OutboxItem, PlanLimits, PluginInfo, Run, ServerEvent, Settings, Template, ToolInfo } from '../../shared/types';
import { api } from './api';

export interface Toast {
  id: number;
  kind: 'ok' | 'err' | 'info';
  text: string;
}
interface McpStat {
  id: string;
  connected: boolean;
  tools: number;
  error?: string;
}

interface State {
  ready: boolean;
  connected: boolean;
  flows: Flow[];
  runs: Record<string, Run>;
  approvals: Approval[];
  outbox: OutboxItem[];
  agents: AgentDef[];
  templates: Template[];
  tools: ToolInfo[];
  plugins: PluginInfo[];
  mcp: McpStat[];
  schedules: Record<string, string | null>;
  settings: Settings | null;
  toasts: Toast[];
  planLimits: PlanLimits | null;
  init(): Promise<void>;
  loadFlows(): Promise<void>;
  loadMeta(): Promise<void>;
  loadAgents(): Promise<void>;
  loadSettings(): Promise<void>;
  saveSettings(s: Settings): Promise<void>;
  loadRun(id: string): Promise<Run>;
  toast(text: string, kind?: Toast['kind']): void;
}

let toastId = 1;

export const useStore = create<State>((set, get) => ({
  ready: false,
  connected: false,
  flows: [],
  runs: {},
  approvals: [],
  outbox: [],
  agents: [],
  templates: [],
  tools: [],
  plugins: [],
  mcp: [],
  schedules: {},
  settings: null,
  toasts: [],
  planLimits: null,

  async init() {
    const [flows, runs, approvals, outbox, agents, templates, settings] = await Promise.all([
      api<Flow[]>('/flows'),
      api<Run[]>('/runs?limit=100'),
      api<Approval[]>('/approvals'),
      api<OutboxItem[]>('/outbox'),
      api<AgentDef[]>('/agents'),
      api<Template[]>('/templates'),
      api<Settings>('/settings'),
    ]);
    set({ flows, runs: Object.fromEntries(runs.map((r) => [r.id, r])), approvals, outbox, agents, templates, settings, ready: true });
    void api<PlanLimits | null>('/claude/limits').then((planLimits) => set({ planLimits }));
    await get().loadMeta();
    connectEvents();
  },
  async loadFlows() {
    set({ flows: await api<Flow[]>('/flows') });
  },
  async loadMeta() {
    const m = await api<{ tools: ToolInfo[]; plugins: PluginInfo[]; mcp: McpStat[]; schedules: Record<string, string | null> }>('/meta');
    set({ tools: m.tools, plugins: m.plugins, mcp: m.mcp, schedules: m.schedules });
  },
  async loadAgents() {
    set({ agents: await api<AgentDef[]>('/agents') });
  },
  async loadSettings() {
    set({ settings: await api<Settings>('/settings') });
  },
  async saveSettings(s) {
    set({ settings: await api<Settings>('/settings', { method: 'PUT', body: s }) });
    await get().loadMeta();
  },
  async loadRun(id) {
    const r = await api<Run>(`/runs/${id}`);
    set((st) => ({ runs: { ...st.runs, [id]: r } }));
    return r;
  },
  toast(text, kind = 'info') {
    const id = toastId++;
    set((s) => ({ toasts: [...s.toasts, { id, kind, text }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'err' ? 7000 : 3500);
  },
}));

/** Text models are writing right now, keyed `${runId}:${nodeId}`. Kept apart so streaming only re-renders what shows it. */
export const useLive = create<{ live: Record<string, { agent?: string; text: string }> }>(() => ({ live: {} }));

let es: EventSource | null = null;
async function resync() {
  const [runs, approvals, outbox] = await Promise.all([api<Run[]>('/runs?limit=100'), api<Approval[]>('/approvals'), api<OutboxItem[]>('/outbox')]);
  useStore.setState({ runs: Object.fromEntries(runs.map((r) => [r.id, r])), approvals, outbox });
}
let flowsTimer: ReturnType<typeof setTimeout> | null = null;
function connectEvents() {
  es?.close();
  es = new EventSource('/api/events');
  let dropped = false;
  es.onopen = () => {
    useStore.setState({ connected: true });
    // Events sent while the connection was down (e.g. the server restarting) were missed, so catch up.
    if (dropped) void resync();
    dropped = false;
  };
  es.onerror = () => {
    dropped = true;
    useStore.setState({ connected: false });
  };
  es.onmessage = (m) => {
    const e = JSON.parse(m.data) as ServerEvent;
    const set = useStore.setState;
    switch (e.type) {
      case 'run':
        set((s) => ({ runs: { ...s.runs, [e.run.id]: e.run } }));
        if (e.run.status !== 'running' && e.run.status !== 'waiting') {
          const prefix = `${e.run.id}:`;
          const { live } = useLive.getState();
          if (Object.keys(live).some((k) => k.startsWith(prefix))) useLive.setState({ live: Object.fromEntries(Object.entries(live).filter(([k]) => !k.startsWith(prefix))) });
        }
        break;
      case 'delta':
        useLive.setState((s) => {
          const key = `${e.runId}:${e.nodeId}`;
          const live = { ...s.live };
          if (e.reset) delete live[key];
          else live[key] = { agent: e.agent, text: (live[key]?.text ?? '') + e.text };
          return { live };
        });
        break;
      case 'plan-limits':
        set({ planLimits: e.limits });
        break;
      case 'run-removed':
        set((s) => {
          const runs = { ...s.runs };
          delete runs[e.id];
          return { runs };
        });
        break;
      case 'approval':
        set((s) => ({ approvals: [e.approval, ...s.approvals.filter((a) => a.id !== e.approval.id)].sort((a, b) => b.createdAt - a.createdAt) }));
        if (e.approval.status === 'pending') {
          useStore.getState().toast(`Approval needed: ${e.approval.title}`, 'info');
          notify('Approval needed', e.approval.title);
        }
        break;
      case 'outbox':
        set((s) => ({ outbox: [e.item, ...s.outbox.filter((o) => o.id !== e.item.id)].sort((a, b) => b.createdAt - a.createdAt) }));
        break;
      case 'outbox-removed':
        set((s) => ({ outbox: s.outbox.filter((o) => o.id !== e.id) }));
        break;
      case 'flows':
        if (flowsTimer) clearTimeout(flowsTimer);
        flowsTimer = setTimeout(() => {
          void useStore.getState().loadFlows();
          void useStore.getState().loadMeta();
        }, 300);
        break;
    }
  };
}

function notify(title: string, body: string) {
  if (typeof Notification === 'undefined' || document.hasFocus()) return;
  if (Notification.permission === 'granted') new Notification(title, { body });
}
