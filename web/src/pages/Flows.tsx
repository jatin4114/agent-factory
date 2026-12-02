import { Clock, Copy, MoreHorizontal, Play, Plus, Trash2, Workflow, FolderInput } from 'lucide-react';
import { useState } from 'react';
import type { Flow, Run } from '../../../shared/types';
import { api, timeAgo } from '../api';
import { go } from '../router';
import { useStore } from '../store';
import { Badge, Button, Card, Empty, PageHeader, STATUS_TONE, StatusDot } from '../ui';

export default function Flows() {
  const { flows, runs, schedules, toast, loadFlows } = useStore();
  const [menu, setMenu] = useState<string | null>(null);

  async function create() {
    const f = await api<Flow>('/flows', { body: { name: 'Untitled team' } });
    go(`/flow/${f.id}`);
  }
  async function runNow(f: Flow) {
    const r = await api<Run>(`/flows/${f.id}/run`, { body: {} });
    useStore.setState((s) => ({ runs: { ...s.runs, [r.id]: s.runs[r.id] ?? r } }));
    toast(`${f.name} started`, 'info');
  }
  async function remove(f: Flow) {
    if (!confirm(`Delete "${f.name}"? Its run history stays.`)) return;
    await api(`/flows/${f.id}`, { method: 'DELETE' });
    await loadFlows();
  }
  async function dup(f: Flow) {
    await api(`/flows/${f.id}/duplicate`, { body: {} });
    await loadFlows();
  }

  return (
    <div>
      <PageHeader
        title="Teams"
        subtitle="Each team is a flow of agents, approvals and actions. Open one to edit it on the canvas."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={create}>
            New team
          </Button>
        }
      />
      {flows.length === 0 ? (
        <Empty icon={<Workflow />} title="No teams yet" action={<Button variant="primary" onClick={() => go('/')}>Start from a template or describe one</Button>}>
          Teams are groups of agents that work together on a goal.
        </Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {flows.map((f) => {
            const last = Object.values(runs)
              .filter((r) => r.flowId === f.id)
              .sort((a, b) => b.startedAt - a.startedAt)[0];
            const trig = f.nodes.find((n) => n.type === 'trigger');
            const agents = f.nodes.filter((n) => n.data.agent);
            const sched = trig?.data.mode === 'schedule' && trig.data.scheduleEnabled;
            return (
              <Card key={f.id} className="group relative flex flex-col p-4" onClick={() => go(`/flow/${f.id}`)}>
                <div className="flex items-start gap-3">
                  <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/[0.05] text-[20px]">{f.emoji}</div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{f.name}</div>
                    <div className="line-clamp-2 text-[12.5px] text-ink-3">{f.description || `${f.nodes.length} blocks`}</div>
                  </div>
                  <button
                    className="rounded-md p-1 text-ink-3 opacity-0 hover:bg-white/10 group-hover:opacity-100"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenu(menu === f.id ? null : f.id);
                    }}
                  >
                    <MoreHorizontal className="size-4" />
                  </button>
                  {menu === f.id && (
                    <div className="absolute right-3 top-11 z-20 w-40 rounded-xl border border-line-2 bg-panel-3 p-1 shadow-2xl" onClick={(e) => e.stopPropagation()}>
                      <MenuItem icon={<Copy />} onClick={() => (setMenu(null), dup(f))}>
                        Duplicate
                      </MenuItem>
                      <MenuItem icon={<Trash2 />} danger onClick={() => (setMenu(null), remove(f))}>
                        Delete
                      </MenuItem>
                    </div>
                  )}
                </div>
                <div className="mt-3 flex -space-x-1">
                  {agents.slice(0, 8).map((n) => (
                    <span key={n.id} className="grid size-6 place-items-center rounded-full border-2 border-panel text-[11px]" style={{ background: `${n.data.agent!.color}33` }} title={n.data.label}>
                      {n.data.agent!.emoji}
                    </span>
                  ))}
                  {agents.length > 8 && <span className="grid size-6 place-items-center rounded-full border-2 border-panel bg-white/10 text-[10px]">+{agents.length - 8}</span>}
                </div>
                <div className="mt-4 flex items-center gap-2 border-t border-line pt-3 text-[12px] text-ink-3">
                  {last ? (
                    <Badge tone={STATUS_TONE[last.status]}>
                      <StatusDot status={last.status} /> {last.status} · {timeAgo(last.startedAt)}
                    </Badge>
                  ) : (
                    <span>Never run</span>
                  )}
                  {trig?.data.mode === 'watch' && trig.data.watchEnabled && (
                    <Badge tone="green">
                      <FolderInput className="size-3" /> {trig.data.watchFolder || 'inbox'}
                    </Badge>
                  )}
                  {sched && (
                    <Badge tone="green">
                      <Clock className="size-3" /> {schedules[f.id] ? new Date(schedules[f.id]!).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : trig.data.cron}
                    </Badge>
                  )}
                  <Button
                    size="sm"
                    className="ml-auto"
                    icon={<Play className="size-3 fill-current" />}
                    onClick={(e) => {
                      e.stopPropagation();
                      void runNow(f);
                    }}
                  >
                    Run
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon, children, onClick, danger }: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] hover:bg-white/[0.06] [&_svg]:size-3.5 ${danger ? 'text-rose-300' : ''}`}>
      {icon}
      {children}
    </button>
  );
}
