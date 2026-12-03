import { Bell, Tray as InboxIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { timeAgo } from '../api';
import { ApprovalCard } from '../components/ApprovalCard';
import { useStore } from '../store';
import { Badge, Button, Card, Empty, PageHeader } from '../ui';

export default function Inbox() {
  const approvals = useStore((s) => s.approvals);
  const pending = approvals.filter((a) => a.status === 'pending');
  const done = approvals.filter((a) => a.status !== 'pending').slice(0, 40);
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'denied');
  return (
    <div>
      <PageHeader
        title="Approvals"
        subtitle="Your team pauses here before publishing, spending or anything you marked for review."
        actions={
          perm === 'default' && (
            <Button variant="outline" icon={<Bell className="size-4" />} onClick={() => Notification.requestPermission().then(setPerm)}>
              Desktop alerts
            </Button>
          )
        }
      />
      {pending.length === 0 ? (
        <Empty icon={<InboxIcon />} title="All clear">
          Nothing is waiting for you.
        </Empty>
      ) : (
        <div className="space-y-4">
          {pending.map((a) => (
            <ApprovalCard key={a.id} a={a} />
          ))}
        </div>
      )}
      {done.length > 0 && (
        <>
          <h2 className="mb-3 mt-10 text-[15px] font-semibold">History</h2>
          <Card className="divide-y divide-line">
            {done.map((a) => (
              <a key={a.id} href={`#/runs/${a.runId}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.02]">
                <Badge tone={a.status === 'approved' ? 'green' : a.status === 'rejected' ? 'red' : 'gray'}>{a.status}</Badge>
                <div className="min-w-0 flex-1 truncate">
                  {a.title} <span className="text-ink-3">· {a.flowName}</span>
                </div>
                {a.note && <span className="max-w-[260px] truncate text-[12px] text-ink-3">“{a.note}”</span>}
                <span className="text-[12px] text-ink-3">{timeAgo(a.resolvedAt ?? a.createdAt)}</span>
              </a>
            ))}
          </Card>
        </>
      )}
    </div>
  );
}
