import { ArrowRight, Robot, CaretDown, CaretRight, HandPalm, Info, Wrench, XCircle } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import type { Run, RunNodeState, Step, Usage } from '../../../shared/types';
import { api, duration, kTokens, money, timeAgo } from '../api';
import { useLive, useStore } from '../store';
import { Badge, Button, CopyButton, STATUS_TONE, StatusDot, cx } from '../ui';
import { Markdown } from './Markdown';

function Collapsible({ title, children, defaultOpen = false, right }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean; right?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-lg border border-line bg-black/20">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-1.5 px-2.5 py-2 text-left text-[12px] font-medium text-ink-2 hover:text-ink">
        {open ? <CaretDown className="size-3.5" /> : <CaretRight className="size-3.5" />}
        <span className="flex-1">{title}</span>
        {right}
      </button>
      {open && <div className="border-t border-line px-3 py-2.5">{children}</div>}
    </div>
  );
}

const stepIcon: Record<Step['type'], ReactNode> = {
  llm: <Robot className="size-3.5 text-accent-2" />,
  tool: <Wrench className="size-3.5 text-teal-300" />,
  delegate: <ArrowRight className="size-3.5 text-accent-2" />,
  log: <Info className="size-3.5 text-ink-3" />,
  error: <XCircle className="size-3.5 text-rose-400" />,
  approval: <HandPalm className="size-3.5 text-amber-300" />,
};

export function StepList({ steps }: { steps: Step[] }) {
  if (!steps.length) return <div className="text-[12px] text-ink-3">No steps yet.</div>;
  return (
    <ol className="relative space-y-2 border-l border-line pl-4">
      {steps.map((s, i) => (
        <li key={i} className="relative">
          <span className="absolute -left-[23px] top-0.5 grid size-[14px] place-items-center rounded-full bg-panel">{stepIcon[s.type]}</span>
          <StepRow s={s} />
        </li>
      ))}
    </ol>
  );
}

function StepRow({ s }: { s: Step }) {
  const [open, setOpen] = useState(false);
  const head =
    s.type === 'tool' ? (
      <>
        <code className="text-teal-200">{s.tool}</code>
        <span className="text-ink-3">{s.ms ? `${(s.ms / 1000).toFixed(1)}s` : ''}</span>
      </>
    ) : s.type === 'delegate' ? (
      <>
        <span className="text-ink-3">delegated to</span> <code className="text-accent-2">{s.tool?.replace('delegate_to_', '')}</code>
      </>
    ) : s.type === 'error' ? (
      <>
        <code className="text-rose-300">{s.tool}</code> <span className="text-rose-300">failed</span>
      </>
    ) : s.type === 'approval' ? (
      <span className="text-amber-200">
        Approval {s.tool ? `for ${s.tool}` : ''}: {s.text}
      </span>
    ) : s.type === 'llm' ? (
      <>
        <span className="text-ink-2">{s.agent ?? 'Model'}</span>
        <span className="text-ink-3">{s.ms ? `${(s.ms / 1000).toFixed(1)}s` : ''}</span>
      </>
    ) : (
      <span className="text-ink-3">{s.text}</span>
    );
  const hasBody = s.type === 'llm' || s.type === 'tool' || s.type === 'error' || s.type === 'delegate';
  return (
    <div className="text-[12px]">
      <button disabled={!hasBody} onClick={() => setOpen(!open)} className="flex w-full items-center gap-1.5 text-left disabled:cursor-default">
        {head}
        {hasBody && <CaretRight className={cx('ml-auto size-3 text-ink-3 transition-transform', open && 'rotate-90')} />}
      </button>
      {!open && s.type === 'llm' && s.text && <div className="mt-0.5 line-clamp-2 text-[11.5px] text-ink-3">{s.text}</div>}
      {open && (
        <div className="mt-1.5 space-y-1.5">
          {s.type === 'delegate' && <pre className="whitespace-pre-wrap rounded-md bg-black/30 p-2 font-mono text-[11px] text-ink-2">{s.text}</pre>}
          {s.args !== undefined && <pre className="max-h-52 overflow-auto rounded-md bg-black/30 p-2 font-mono text-[11px] text-ink-2">{JSON.stringify(s.args, null, 2)}</pre>}
          {s.result && <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 font-mono text-[11px] text-ink-2">{s.result}</pre>}
          {s.type === 'llm' && s.text && (
            <div className="rounded-md bg-black/20 p-2">
              <Markdown text={s.text} className="text-[12px]" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Tokens and what they cost. Money spent on API keys and Claude-plan usage (valued at API prices) are shown apart. */
export function UsageText({ u, className }: { u?: Usage; className?: string }) {
  if (!u || !u.calls) return null;
  const parts = [`${u.calls} model call${u.calls === 1 ? '' : 's'}`, `${kTokens(u.inputTokens + u.outputTokens)} tokens`];
  if (u.costUsd) parts.push(`${money(u.costUsd)} spent`);
  if (u.planUsd) parts.push(`≈${money(u.planUsd)} of plan`);
  if (!u.costUsd && !u.planUsd && !u.unpriced) parts.push('free');
  if (u.unpriced) parts.push(`${u.unpriced} unpriced`);
  return (
    <span
      className={className}
      title={[
        `Input ${u.inputTokens.toLocaleString()}${u.cacheReadTokens ? ` (${u.cacheReadTokens.toLocaleString()} from cache)` : ''} · output ${u.outputTokens.toLocaleString()} tokens`,
        u.planUsd ? `"Of plan" is what this Claude-plan usage would cost at API prices. It is not charged; it counts toward your plan's limits.` : '',
        u.unpriced ? 'Some calls used a model with no known price: add it under Settings → prices.' : '',
      ]
        .filter(Boolean)
        .join('\n')}
    >
      {parts.join(' · ')}
    </span>
  );
}

/** What the model is writing right now, streamed token by token. */
export function LiveText({ runId, nodeId, label }: { runId: string; nodeId: string; label?: string }) {
  const live = useLive((s) => s.live[`${runId}:${nodeId}`]);
  if (!live?.text) return null;
  return (
    <div className="rounded-lg border border-accent/25 bg-accent/[0.04]">
      <div className="flex items-center gap-1.5 border-b border-accent/15 px-3 py-1.5 text-[11.5px] font-medium text-accent-2">
        <span className="size-1.5 animate-pulse rounded-full bg-accent" />
        {label ?? live.agent ?? 'Model'} is writing…
      </div>
      <div className="max-h-[320px] overflow-auto p-3">
        <Markdown text={live.text} className="text-[12.5px]" />
      </div>
    </div>
  );
}

/** Every agent in a run that is writing right now. */
export function LiveFeed({ run, labels, empty }: { run: Run; labels: Record<string, string>; empty?: ReactNode }) {
  const prefix = `${run.id}:`;
  const keys = useLive((s) => Object.keys(s.live).filter((k) => k.startsWith(prefix)).join('|'));
  if (!keys) return <>{empty ?? null}</>;
  return (
    <div className="space-y-2">
      {keys.split('|').map((k) => {
        const nodeId = k.slice(prefix.length);
        return <LiveText key={k} runId={run.id} nodeId={nodeId} label={labels[nodeId]} />;
      })}
    </div>
  );
}

export function NodeRunDetail({ st, runId, nodeId }: { st: RunNodeState; runId?: string; nodeId?: string }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <Badge tone={STATUS_TONE[st.status]}>{st.status}</Badge>
        {st.startedAt && <span className="text-ink-3">{duration(st.startedAt, st.endedAt)}</span>}
        <UsageText u={st.usage} className="text-ink-3" />
      </div>
      {runId && nodeId && <LiveText runId={runId} nodeId={nodeId} />}
      {st.error && <div className="rounded-lg bg-rose-500/10 p-2.5 text-[12px] text-rose-300 whitespace-pre-wrap">{st.error}</div>}
      {st.input !== undefined && (
        <Collapsible title="Input">
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap font-mono text-[11.5px] text-ink-2">{st.input || '(empty)'}</pre>
        </Collapsible>
      )}
      {st.steps.length > 0 && (
        <Collapsible title={`Steps · ${st.steps.length}`} defaultOpen>
          <StepList steps={st.steps} />
        </Collapsible>
      )}
      {st.output && (
        <div className="rounded-lg border border-line bg-black/20">
          <div className="flex items-center justify-between border-b border-line px-3 py-2 text-[12px] font-medium text-ink-2">
            Output <CopyButton text={st.output} />
          </div>
          <div className="max-h-[480px] overflow-auto p-3">
            <Markdown text={st.output} className="text-[12.5px]" />
          </div>
        </div>
      )}
    </div>
  );
}

export function RunHeader({ run }: { run: Run }) {
  const toast = useStore((s) => s.toast);
  const active = run.status === 'running' || run.status === 'waiting';
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <Badge tone={STATUS_TONE[run.status]}>
        <StatusDot status={run.status} />
        {run.status}
      </Badge>
      {run.dryRun && <Badge tone="blue">dry run</Badge>}
      {!!run.resumes && <Badge tone="violet">resumed{run.resumes > 1 ? ` ×${run.resumes}` : ''}</Badge>}
      <span className="text-[12px] text-ink-3">
        {timeAgo(run.startedAt)} · {duration(run.startedAt, run.endedAt)} · {run.trigger}
        {run.usage.calls > 0 && ' · '}
        <UsageText u={run.usage} />
      </span>
      {!!run.budgetUsd && (
        <Badge tone={(run.usage.costUsd ?? 0) + (run.usage.planUsd ?? 0) >= run.budgetUsd ? 'red' : 'gray'}>
          budget {money(run.budgetUsd)}
        </Badge>
      )}
      {active && (
        <Button
          size="sm"
          variant="danger"
          className="ml-auto"
          onClick={() => api(`/runs/${run.id}/cancel`, { body: {} }).then(() => toast('Run stopped'))}
        >
          Stop
        </Button>
      )}
      {(run.status === 'failed' || run.status === 'cancelled') && (
        <Button
          size="sm"
          variant="outline"
          className="ml-auto"
          title="Keep finished steps and run the rest again"
          onClick={() =>
            api(`/runs/${run.id}/retry`, { body: {} })
              .then(() => toast('Retrying from where it stopped', 'info'))
              .catch((e: Error) => toast(e.message, 'err'))
          }
        >
          ↻ Retry from failure
        </Button>
      )}
    </div>
  );
}

export function RunOutput({ run }: { run: Run }) {
  if (run.status === 'failed' && run.error) return <div className="whitespace-pre-wrap rounded-xl bg-rose-500/10 p-3 text-[12.5px] text-rose-300">{run.error}</div>;
  if (!run.output) return null;
  return (
    <div className="rounded-xl border border-line bg-panel">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <span className="font-medium">Result</span>
        <CopyButton text={run.output} />
      </div>
      <div className="max-h-[70vh] overflow-auto p-4">
        <Markdown text={run.output} />
      </div>
    </div>
  );
}
