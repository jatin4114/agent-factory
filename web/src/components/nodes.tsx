import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import { Check, Clock, Flag, FolderInput, GitBranch, Hand, Loader2, Play, ShieldCheck, StickyNote, Wrench, X, Crown, Users, SkipForward } from 'lucide-react';
import { createContext, memo, useContext, type ReactNode } from 'react';
import type { NodeData, NodeType, Run, RunNodeState, ToolInfo } from '../../../shared/types';
import { cx } from '../ui';
import { duration } from '../api';

export interface EditorCtxValue {
  run?: Run;
  tools: Map<string, ToolInfo>;
  defaultModel: string;
}
export const EditorCtx = createContext<EditorCtxValue>({ tools: new Map(), defaultModel: '' });

export type FNode = Node<NodeData, NodeType>;

export const NODE_META: Record<NodeType, { label: string; color: string; icon: ReactNode; blurb: string }> = {
  trigger: { label: 'Trigger', color: '#22c55e', icon: <Play />, blurb: 'Start manually or on a schedule' },
  agent: { label: 'Agent', color: '#8b5cf6', icon: <span>🤖</span>, blurb: 'A specialist with instructions + tools' },
  supervisor: { label: 'Team lead', color: '#d946ef', icon: <Crown />, blurb: 'Orchestrates workers wired to its team handle' },
  router: { label: 'Router', color: '#38bdf8', icon: <GitBranch />, blurb: 'Sends work down one branch' },
  approval: { label: 'Approval', color: '#f59e0b', icon: <Hand />, blurb: 'Pauses for your review and edits' },
  tool: { label: 'Action', color: '#14b8a6', icon: <Wrench />, blurb: 'Calls one tool directly' },
  output: { label: 'Output', color: '#f472b6', icon: <Flag />, blurb: 'Final result, optionally saved to a file' },
  note: { label: 'Note', color: '#eab308', icon: <StickyNote />, blurb: 'Sticky note for yourself' },
};

function useRunState(id: string): RunNodeState | undefined {
  return useContext(EditorCtx).run?.nodes[id];
}

function StatusPill({ st }: { st?: RunNodeState }) {
  if (!st || st.status === 'pending') return null;
  const map: Record<string, { cls: string; icon: ReactNode; text: string }> = {
    running: { cls: 'bg-violet-500/20 text-violet-200', icon: <Loader2 className="size-3 animate-spin" />, text: duration(st.startedAt) },
    waiting: { cls: 'bg-amber-500/20 text-amber-200', icon: <Hand className="size-3" />, text: 'needs you' },
    done: { cls: 'bg-emerald-500/15 text-emerald-300', icon: <Check className="size-3" />, text: duration(st.startedAt, st.endedAt) },
    failed: { cls: 'bg-rose-500/20 text-rose-300', icon: <X className="size-3" />, text: 'failed' },
    rejected: { cls: 'bg-rose-500/20 text-rose-300', icon: <X className="size-3" />, text: 'rejected' },
    skipped: { cls: 'bg-white/5 text-ink-3', icon: <SkipForward className="size-3" />, text: 'skipped' },
  };
  const m = map[st.status];
  if (!m) return null;
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium', m.cls)}>{m.icon}{m.text}</span>;
}

function Shell({ id, selected, accent, width = 256, children, className }: { id: string; selected?: boolean; accent: string; width?: number; children: ReactNode; className?: string }) {
  const st = useRunState(id);
  return (
    <div
      style={{ width, ['--accent' as string]: accent }}
      className={cx(
        'group relative rounded-2xl border bg-panel-2/95 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.8)] transition-[border-color,opacity] backdrop-blur',
        selected ? 'border-[color:var(--accent)] ring-2 ring-[color:var(--accent)]/25' : 'border-line-2 hover:border-white/20',
        st?.status === 'running' && 'node-running border-violet-400/70',
        st?.status === 'waiting' && 'node-waiting border-amber-400/70',
        st?.status === 'failed' && 'border-rose-500/60',
        st?.status === 'skipped' && 'opacity-45',
        className,
      )}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[3px] rounded-t-2xl" style={{ background: `linear-gradient(90deg, ${accent}, transparent)` }} />
      {children}
    </div>
  );
}

function Header({ icon, title, kind, accent, id }: { icon: ReactNode; title: string; kind: string; accent: string; id: string }) {
  const st = useRunState(id);
  return (
    <div className="flex items-center gap-2.5 px-3 pt-3">
      <div className="grid size-8 shrink-0 place-items-center rounded-xl text-[16px] [&_svg]:size-4" style={{ background: `${accent}22`, color: accent }}>
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-semibold leading-tight">{title}</div>
        <div className="text-[10.5px] font-medium uppercase tracking-wider text-ink-3">{kind}</div>
      </div>
      <StatusPill st={st} />
    </div>
  );
}

function OutputPreview({ id }: { id: string }) {
  const st = useRunState(id);
  if (!st) return null;
  if (st.status === 'failed' && st.error) return <div className="mx-3 mb-3 line-clamp-3 rounded-lg bg-rose-500/10 px-2 py-1.5 text-[11px] text-rose-300">{st.error}</div>;
  if (st.status === 'running') {
    const last = [...st.steps].reverse().find((s) => s.type === 'tool' || s.type === 'delegate' || s.type === 'log');
    return <div className="mx-3 mb-3 truncate rounded-lg bg-white/[0.03] px-2 py-1.5 text-[11px] text-ink-3 shimmer">{last ? `${last.type === 'delegate' ? '→ ' : ''}${last.tool ?? last.text ?? ''}` : 'thinking…'}</div>;
  }
  if (st.status === 'done' && st.output) return <div className="mx-3 mb-3 line-clamp-2 rounded-lg bg-white/[0.03] px-2 py-1.5 text-[11px] leading-snug text-ink-2">{st.output.replace(/[#*`>]/g, '').slice(0, 200)}</div>;
  return null;
}

const inHandle = <Handle type="target" position={Position.Left} id="in" />;
const outHandle = <Handle type="source" position={Position.Right} id="out" />;

export const TriggerNode = memo(function TriggerNode({ id, data, selected }: NodeProps<FNode>) {
  const sched = data.mode === 'schedule';
  const watch = data.mode === 'watch';
  return (
    <Shell id={id} selected={selected} accent="#22c55e" width={220}>
      <Header id={id} icon={sched ? <Clock /> : watch ? <FolderInput /> : <Play />} title={data.label} kind={sched ? 'Schedule' : watch ? 'Watch folder' : 'Manual trigger'} accent="#22c55e" />
      <div className="px-3 pb-3 pt-2 text-[11.5px] text-ink-3">
        {watch ? (
          <span className="flex items-center gap-1.5">
            <code className="truncate rounded bg-white/5 px-1.5 py-0.5 text-ink-2">{data.watchFolder || 'inbox'}</code>
            {data.watchEnabled ? <span className="shrink-0 text-emerald-400">● on</span> : <span className="shrink-0">○ off</span>}
          </span>
        ) : sched ? (
          <span className="flex items-center gap-1.5">
            <code className="rounded bg-white/5 px-1.5 py-0.5 text-ink-2">{data.cron}</code>
            {data.scheduleEnabled ? <span className="text-emerald-400">● on</span> : <span>○ off</span>}
          </span>
        ) : (
          <span className="line-clamp-2">{data.defaultInput || data.inputHint || 'You type the input when you run it'}</span>
        )}
      </div>
      {outHandle}
    </Shell>
  );
});

export const AgentNode = memo(function AgentNode({ id, data, selected, type }: NodeProps<FNode>) {
  const { tools, defaultModel } = useContext(EditorCtx);
  const a = data.agent;
  const accent = a?.color || '#8b5cf6';
  const isLead = type === 'supervisor';
  const toolNames = a?.tools ?? [];
  return (
    <Shell id={id} selected={selected} accent={accent}>
      {inHandle}
      <Header id={id} icon={a?.emoji || '🤖'} title={data.label} kind={isLead ? 'Team lead' : a?.role || 'Agent'} accent={accent} />
      <div className="space-y-2 px-3 pb-3 pt-2">
        {isLead && a?.role && <div className="truncate text-[11.5px] text-ink-3">{a.role}</div>}
        {toolNames.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {toolNames.slice(0, 4).map((t) => {
              const info = tools.get(t);
              return (
                <span key={t} className={cx('rounded-md px-1.5 py-0.5 font-mono text-[10px]', !info ? 'bg-rose-500/15 text-rose-300' : info.ready ? 'bg-white/[0.06] text-ink-2' : 'bg-amber-500/10 text-amber-300')} title={!info ? 'Tool not installed' : info.ready ? info.description : `Needs: ${info.missing.join(', ')}`}>
                  {t.replace(/^mcp__/, '')}
                </span>
              );
            })}
            {toolNames.length > 4 && <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-ink-3">+{toolNames.length - 4}</span>}
          </div>
        )}
        {(a?.skills?.length || a?.shell) && (
          <div className="flex flex-wrap gap-1">
            {a?.skills?.map((s) => (
              <span key={s} className="rounded-md bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] text-violet-200" title="Claude Code skill">
                ✦ {s}
              </span>
            ))}
            {a?.shell && (
              <span className="rounded-md bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300" title="Can run commands in workspace/">
                shell
              </span>
            )}
          </div>
        )}
        <div className="flex items-center gap-2 text-[10.5px] text-ink-3">
          <span className="truncate">{a?.model?.model || defaultModel}</span>
          {a?.approval === 'always' && <ShieldCheck className="size-3 text-amber-400" />}
        </div>
      </div>
      <OutputPreview id={id} />
      {outHandle}
      {isLead && (
        <>
          <Handle type="source" position={Position.Bottom} id="team" className="team-handle" />
          <div className="pointer-events-none absolute -bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-1 text-[10px] font-medium text-violet-300/80">
            <Users className="size-3" /> team
          </div>
        </>
      )}
    </Shell>
  );
});

export const RouterNode = memo(function RouterNode({ id, data, selected }: NodeProps<FNode>) {
  const st = useRunState(id);
  return (
    <Shell id={id} selected={selected} accent="#38bdf8" width={230}>
      {inHandle}
      <Header id={id} icon={<GitBranch />} title={data.label} kind={data.routerMode === 'keyword' ? 'Keyword router' : 'AI router'} accent="#38bdf8" />
      <div className="space-y-1 px-3 pb-3 pt-2">
        {(data.routes ?? []).map((r) => (
          <div key={r.id} className={cx('relative rounded-lg border px-2 py-1.5 text-[11.5px]', st?.route === `route-${r.id}` ? 'border-sky-400/60 bg-sky-500/10 text-sky-200' : 'border-line bg-white/[0.03] text-ink-2')}>
            {r.label}
            <Handle type="source" position={Position.Right} id={`route-${r.id}`} style={{ right: -13 }} />
          </div>
        ))}
        {!data.routes?.length && <div className="text-[11.5px] text-ink-3">Add routes in the inspector</div>}
      </div>
    </Shell>
  );
});

export const ApprovalNode = memo(function ApprovalNode({ id, data, selected }: NodeProps<FNode>) {
  return (
    <Shell id={id} selected={selected} accent="#f59e0b" width={220}>
      {inHandle}
      <Header id={id} icon={<Hand />} title={data.label} kind="Your approval" accent="#f59e0b" />
      <div className="line-clamp-2 px-3 pb-3 pt-2 text-[11.5px] text-ink-3">{data.message || 'Pauses until you approve. You can edit the content.'}</div>
      {outHandle}
    </Shell>
  );
});

export const ToolNode = memo(function ToolNode({ id, data, selected }: NodeProps<FNode>) {
  const info = useContext(EditorCtx).tools.get(data.tool ?? '');
  return (
    <Shell id={id} selected={selected} accent="#14b8a6" width={230}>
      {inHandle}
      <Header id={id} icon={<Wrench />} title={data.label} kind="Action" accent="#14b8a6" />
      <div className="flex items-center gap-1.5 px-3 pb-3 pt-2">
        <code className={cx('truncate rounded-md px-1.5 py-0.5 text-[10.5px]', info ? 'bg-white/[0.06] text-ink-2' : 'bg-rose-500/15 text-rose-300')}>{data.tool || 'choose a tool'}</code>
        {info?.sideEffect && <span className="text-[10px] text-amber-300">side effect</span>}
      </div>
      <OutputPreview id={id} />
      {outHandle}
    </Shell>
  );
});

export const OutputNode = memo(function OutputNode({ id, data, selected }: NodeProps<FNode>) {
  return (
    <Shell id={id} selected={selected} accent="#f472b6" width={220}>
      {inHandle}
      <Header id={id} icon={<Flag />} title={data.label} kind="Output" accent="#f472b6" />
      <div className="truncate px-3 pb-3 pt-2 text-[11px] text-ink-3">{data.saveTo ? <code className="text-ink-2">{data.saveTo}</code> : 'Shown in run results'}</div>
      <OutputPreview id={id} />
    </Shell>
  );
});

export const NoteNode = memo(function NoteNode({ data, selected }: NodeProps<FNode>) {
  return (
    <div className={cx('w-[230px] rounded-xl border bg-yellow-300/[0.08] p-3 text-[12px] leading-relaxed text-yellow-100/90 whitespace-pre-wrap', selected ? 'border-yellow-300/60' : 'border-yellow-300/20')}>
      <div className="mb-1 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-yellow-300/70">
        <StickyNote className="size-3" /> {data.label || 'Note'}
      </div>
      {data.text || 'Double-click to edit in the inspector'}
    </div>
  );
});

export const nodeTypes = {
  trigger: TriggerNode,
  agent: AgentNode,
  supervisor: AgentNode,
  router: RouterNode,
  approval: ApprovalNode,
  tool: ToolNode,
  output: OutputNode,
  note: NoteNode,
};
