import { ArrowCounterClockwise, Check, CheckSquare, HandPalm, ListChecks, MagnifyingGlass, ShieldWarning, Square, X } from '@phosphor-icons/react';
import { useState } from 'react';
import type { Approval } from '../../../shared/types';
import { api, timeAgo } from '../api';
import { useStore } from '../store';
import { Badge, Button, Input, Textarea } from '../ui';

export function ApprovalCard({ a, compact }: { a: Approval; compact?: boolean }) {
  const [content, setContent] = useState(a.content);
  const [note, setNote] = useState('');
  const [chosen, setChosen] = useState<string[]>(() => (a.choices ?? []).filter((c) => c.checked).map((c) => c.id));
  const [busy, setBusy] = useState<'' | 'approved' | 'rejected'>('');
  const [showText, setShowText] = useState(a.kind !== 'choose');
  const toast = useStore((s) => s.toast);
  const isTool = a.kind === 'tool';
  const isReview = a.kind === 'review';
  const isChoose = a.kind === 'choose';
  let jsonOk = true;
  if (isTool)
    try {
      JSON.parse(content);
    } catch {
      jsonOk = false;
    }

  async function decide(decision: 'approved' | 'rejected') {
    if (decision === 'approved' && isChoose && !chosen.length) return toast('Tick at least one thing to make', 'err');
    setBusy(decision);
    try {
      await api(`/approvals/${a.id}`, { body: { decision, content, note: note || undefined, chosen: isChoose ? chosen : undefined } });
      const sentBack = decision === 'rejected' && isReview && note.trim();
      toast(decision === 'approved' ? 'Approved — the team continues' : sentBack ? 'Sent back — the agent is redoing it' : isReview || isChoose ? 'Run stopped' : 'Rejected', decision === 'approved' ? 'ok' : 'info');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy('');
    }
  }

  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const Icon = isTool ? ShieldWarning : isReview ? MagnifyingGlass : isChoose ? ListChecks : HandPalm;

  return (
    <div className="fade-up overflow-hidden rounded-2xl border border-amber-500/30 bg-gradient-to-b from-amber-500/[0.07] to-transparent">
      <div className="flex flex-wrap items-center gap-2 border-b border-amber-500/15 px-4 py-3">
        <div className="grid size-7 place-items-center rounded-lg bg-amber-500/15 text-amber-300">
          <Icon className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{a.title}</div>
          <div className="text-[11.5px] text-ink-3">
            {a.flowName} · {a.nodeLabel} · {timeAgo(a.createdAt)}
          </div>
        </div>
        {isTool && a.tool && <Badge tone="amber">{a.tool}</Badge>}
        {isReview && <Badge tone="violet">Pilot review</Badge>}
      </div>
      <div className="space-y-3 p-4">
        {isChoose && (
          <div className="space-y-1.5">
            <div className="text-[11.5px] text-ink-3">Tick what the team should make. The suggested ones are already ticked. Unticked outputs are skipped and cost nothing.</div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {(a.choices ?? []).map((c) => {
                const on = chosen.includes(c.id);
                return (
                  <button
                    key={c.id}
                    onClick={() => toggle(c.id)}
                    className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${on ? 'border-amber-400/50 bg-amber-400/10' : 'border-line bg-black/20 hover:bg-white/[0.04]'}`}
                  >
                    {on ? <CheckSquare weight="fill" className="mt-0.5 size-4 shrink-0 text-amber-300" /> : <Square className="mt-0.5 size-4 shrink-0 text-ink-3" />}
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium">{c.label}</span>
                      {c.hint && <span className="block text-[11.5px] text-ink-3">{c.hint}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex gap-3 text-[11.5px]">
              <button className="text-accent-2 hover:underline" onClick={() => setChosen((a.choices ?? []).map((c) => c.id))}>
                Tick all
              </button>
              <button className="text-accent-2 hover:underline" onClick={() => setChosen([])}>
                Clear
              </button>
              <button className="ml-auto text-accent-2 hover:underline" onClick={() => setShowText((v) => !v)}>
                {showText ? 'Hide the plan' : "Show the Planner's notes"}
              </button>
            </div>
          </div>
        )}
        {showText && (
          <>
            <div className="text-[11.5px] text-ink-3">
              {isTool
                ? 'Arguments the agent wants to use — edit them if needed:'
                : isReview
                  ? 'This is what the agent made. Edit it and approve, or write what to change and send it back to be redone.'
                  : 'Edit anything before approving. The edited version continues down the flow.'}
            </div>
            <Textarea autoGrow rows={compact ? 5 : 8} className={isTool ? 'font-mono text-[12px]' : 'text-[13px]'} value={content} onChange={(e) => setContent(e.target.value)} />
          </>
        )}
        {!jsonOk && <div className="text-[12px] text-rose-300">Not valid JSON — fix it or the original arguments are used.</div>}
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="min-w-[200px] flex-1"
            placeholder={isReview ? 'What to change (sends it back to be redone)' : 'Feedback for the agent (optional, sent on reject)'}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          {isReview && note.trim() ? (
            <Button variant="outline" loading={busy === 'rejected'} icon={<ArrowCounterClockwise className="size-4" />} onClick={() => decide('rejected')}>
              Send back
            </Button>
          ) : (
            <Button variant="danger" loading={busy === 'rejected'} icon={<X className="size-4" />} onClick={() => decide('rejected')}>
              {isReview || isChoose ? 'Stop run' : 'Reject'}
            </Button>
          )}
          <Button variant="primary" loading={busy === 'approved'} icon={<Check className="size-4" />} onClick={() => decide('approved')}>
            {isChoose ? `Make ${chosen.length}` : 'Approve'}
          </Button>
        </div>
      </div>
    </div>
  );
}
