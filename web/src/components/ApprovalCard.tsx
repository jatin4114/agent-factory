import { Check, HandPalm, ShieldWarning, X } from '@phosphor-icons/react';
import { useState } from 'react';
import type { Approval } from '../../../shared/types';
import { api, timeAgo } from '../api';
import { useStore } from '../store';
import { Badge, Button, Input, Textarea } from '../ui';

export function ApprovalCard({ a, compact }: { a: Approval; compact?: boolean }) {
  const [content, setContent] = useState(a.content);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'' | 'approved' | 'rejected'>('');
  const toast = useStore((s) => s.toast);
  const isTool = a.kind === 'tool';
  let jsonOk = true;
  if (isTool)
    try {
      JSON.parse(content);
    } catch {
      jsonOk = false;
    }

  async function decide(decision: 'approved' | 'rejected') {
    setBusy(decision);
    try {
      await api(`/approvals/${a.id}`, { body: { decision, content, note: note || undefined } });
      toast(decision === 'approved' ? 'Approved — the team continues' : 'Rejected', decision === 'approved' ? 'ok' : 'info');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="fade-up overflow-hidden rounded-2xl border border-amber-500/30 bg-gradient-to-b from-amber-500/[0.07] to-transparent">
      <div className="flex flex-wrap items-center gap-2 border-b border-amber-500/15 px-4 py-3">
        <div className="grid size-7 place-items-center rounded-lg bg-amber-500/15 text-amber-300">{isTool ? <ShieldWarning className="size-4" /> : <HandPalm className="size-4" />}</div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{a.title}</div>
          <div className="text-[11.5px] text-ink-3">
            {a.flowName} · {a.nodeLabel} · {timeAgo(a.createdAt)}
          </div>
        </div>
        {isTool && a.tool && <Badge tone="amber">{a.tool}</Badge>}
      </div>
      <div className="space-y-3 p-4">
        <div className="text-[11.5px] text-ink-3">{isTool ? 'Arguments the agent wants to use — edit them if needed:' : 'Edit anything before approving. The edited version continues down the flow.'}</div>
        <Textarea autoGrow rows={compact ? 5 : 8} className={isTool ? 'font-mono text-[12px]' : 'text-[13px]'} value={content} onChange={(e) => setContent(e.target.value)} />
        {!jsonOk && <div className="text-[12px] text-rose-300">Not valid JSON — fix it or the original arguments are used.</div>}
        <div className="flex flex-wrap items-center gap-2">
          <Input className="min-w-[200px] flex-1" placeholder="Feedback for the agent (optional, sent on reject)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button variant="danger" loading={busy === 'rejected'} icon={<X className="size-4" />} onClick={() => decide('rejected')}>
            Reject
          </Button>
          <Button variant="primary" loading={busy === 'approved'} icon={<Check className="size-4" />} onClick={() => decide('approved')}>
            Approve
          </Button>
        </div>
      </div>
    </div>
  );
}
