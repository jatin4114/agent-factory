import { ArrowLeft, ArrowSquareOut, Flask, ClockCounterClockwise, Trash } from '@phosphor-icons/react';
import { Glyph, GlyphTile } from '../components/Glyph';
import { useEffect, useState } from 'react';
import type { Run } from '../../../shared/types';
import { api, duration, money, timeAgo } from '../api';
import { NodeRunDetail, RunHeader, RunOutput } from '../components/RunView';
import { go } from '../router';
import { useStore } from '../store';
import { useShallow } from 'zustand/react/shallow';
import { Badge, Button, Card, Empty, PageHeader, STATUS_TONE, StatusDot, cx } from '../ui';

export default function Runs({ id }: { id?: string }) {
  return id ? <RunDetail id={id} /> : <RunList />;
}

function RunList() {
  const runs = useStore(useShallow((s) => Object.values(s.runs).sort((a, b) => b.startedAt - a.startedAt)));
  const [filter, setFilter] = useState<'all' | 'active' | 'failed'>('all');
  const list = runs.filter((r) => filter === 'all' || (filter === 'active' ? r.status === 'running' || r.status === 'waiting' : r.status === 'failed'));
  return (
    <div>
      <PageHeader
        title="Runs"
        subtitle="Every time a team worked: what it was asked, what each agent did, and what came out."
        actions={
          <div className="flex gap-1 rounded-lg bg-black/30 p-0.5">
            {(['all', 'active', 'failed'] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={cx('rounded-md px-3 py-1.5 text-[12.5px] capitalize', filter === f ? 'bg-white/10 text-ink' : 'text-ink-3')}>
                {f}
              </button>
            ))}
          </div>
        }
      />
      {list.length === 0 ? (
        <Empty icon={<ClockCounterClockwise />} title="No runs here yet">
          Run a team from its editor or the Teams page.
        </Empty>
      ) : (
        <Card className="divide-y divide-line">
          {list.map((r) => (
            <a key={r.id} href={`#/runs/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.02]">
              <GlyphTile name={r.flowEmoji} size="sm" fallback="Sparkle" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-medium">
                  {r.flowName}
                  {r.dryRun && <Flask className="size-3.5 text-sky-300" />}
                  {r.trigger === 'schedule' && <Badge tone="green">scheduled</Badge>}
                  {r.trigger === 'watch' && <Badge tone="green">new file</Badge>}
                </div>
                <div className="truncate text-[12px] text-ink-3">{r.input || '(no input)'}</div>
              </div>
              <div
                className="hidden w-20 text-right text-[12px] tabular-nums text-ink-3 md:block"
                title={r.usage.planUsd ? `Spent ${money(r.usage.costUsd)} · Claude-plan usage worth ≈${money(r.usage.planUsd)} at API prices (not charged)` : `Spent ${money(r.usage.costUsd)}`}
              >
                {r.usage.calls ? (r.usage.costUsd ? money(r.usage.costUsd) : r.usage.planUsd ? `≈${money(r.usage.planUsd)}` : '$0') : ''}
              </div>
              <div className="hidden w-24 text-right text-[12px] text-ink-3 md:block">{duration(r.startedAt, r.endedAt)}</div>
              <Badge tone={STATUS_TONE[r.status]}>
                <StatusDot status={r.status} /> {r.status}
              </Badge>
              <span className="w-16 text-right text-[12px] text-ink-3">{timeAgo(r.startedAt)}</span>
            </a>
          ))}
        </Card>
      )}
    </div>
  );
}

function RunDetail({ id }: { id: string }) {
  const run = useStore((s) => s.runs[id]);
  const loadRun = useStore((s) => s.loadRun);
  const [full, setFull] = useState<Run | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => {
    loadRun(id).then(setFull).catch(() => go('/runs'));
  }, [id, loadRun]);
  const r = run?.snapshot ? run : full;
  if (!r?.snapshot) return null;
  const nodes = r.snapshot.nodes.filter((n) => n.type !== 'note' && r.nodes[n.id]);
  const selNode = nodes.find((n) => n.id === sel) ?? nodes.find((n) => r.nodes[n.id].status === 'running' || r.nodes[n.id].status === 'waiting') ?? nodes.find((n) => n.data.agent);

  return (
    <div>
      <div className="mb-5 flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => go('/runs')}>
          <ArrowLeft className="size-4" />
        </Button>
        <span className="text-[24px]">{r.flowEmoji}</span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[20px] font-semibold">{r.flowName}</h1>
          <div className="truncate text-[12.5px] text-ink-3">{r.input || '(no input)'}</div>
        </div>
        <Button variant="ghost" icon={<ArrowSquareOut className="size-4" />} onClick={() => go(`/flow/${r.flowId}`)}>
          Open team
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title="Delete run"
          onClick={async () => {
            await api(`/runs/${r.id}`, { method: 'DELETE' });
            go('/runs');
          }}
        >
          <Trash className="size-4" />
        </Button>
      </div>
      <div className="mb-5">
        <RunHeader run={r} />
      </div>
      <div className="mb-6">
        <RunOutput run={r} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="h-fit p-1.5">
          {nodes.map((n) => {
            const st = r.nodes[n.id];
            return (
              <button key={n.id} onClick={() => setSel(n.id)} className={cx('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] hover:bg-white/[0.04]', selNode?.id === n.id && 'bg-white/[0.07]')}>
                <StatusDot status={st.status} />
                <span className="grid w-5 place-items-center text-ink-3">{n.data.agent ? <Glyph name={n.data.agent.emoji} className="size-3.5" /> : '·'}</span>
                <span className="flex-1 truncate">{n.data.label}</span>
                <span className="text-[11px] text-ink-3">{duration(st.startedAt, st.endedAt)}</span>
              </button>
            );
          })}
        </Card>
        {selNode && (
          <Card className="p-5">
            <div className="mb-4 flex items-center gap-2">
              {selNode.data.agent && <GlyphTile name={selNode.data.agent.emoji} color={selNode.data.agent.color} />}
              <span className="font-semibold">{selNode.data.label}</span>
              <span className="text-[12px] text-ink-3">{selNode.data.agent?.role ?? selNode.type}</span>
            </div>
            <NodeRunDetail st={r.nodes[selNode.id]} runId={r.id} nodeId={selNode.id} />
          </Card>
        )}
      </div>
    </div>
  );
}
