import { Archive, Check, ArrowSquareOut, Paperclip, PencilSimple, PaperPlaneTilt, Trash, XLogo, ThreadsLogo, InstagramLogo, RedditLogo, LinkedinLogo, Butterfly, YoutubeLogo, TiktokLogo, Note } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { OutboxItem } from '../../../shared/types';
import { api, fileUrl, timeAgo } from '../api';
import { useStore } from '../store';
import { Badge, Button, Card, CopyButton, Empty, PageHeader, Textarea, cx } from '../ui';

const PLATFORM: Record<string, { name: string; color: string; icon: ReactNode; intent?: (it: OutboxItem) => string; limit?: number }> = {
  x: { name: 'X', color: '#e5e7eb', icon: <XLogo weight="fill" />, limit: 280, intent: (it) => `https://x.com/intent/post?text=${encodeURIComponent(firstPart(it.content))}` },
  threads: { name: 'Threads', color: '#c084fc', icon: <ThreadsLogo weight="fill" />, limit: 500, intent: (it) => `https://www.threads.net/intent/post?text=${encodeURIComponent(firstPart(it.content))}` },
  instagram: { name: 'Instagram', color: '#fb7185', icon: <InstagramLogo weight="fill" />, limit: 2200 },
  reddit: { name: 'Reddit', color: '#fb923c', icon: <RedditLogo weight="fill" />, intent: (it) => `https://www.reddit.com/submit?selftext=true&title=${encodeURIComponent(it.title ?? '')}&text=${encodeURIComponent(it.content)}` },
  linkedin: { name: 'LinkedIn', color: '#60a5fa', icon: <LinkedinLogo weight="fill" />, limit: 3000, intent: (it) => `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(it.content)}` },
  bluesky: { name: 'Bluesky', color: '#38bdf8', icon: <Butterfly weight="fill" />, limit: 300, intent: (it) => `https://bsky.app/intent/compose?text=${encodeURIComponent(firstPart(it.content))}` },
  youtube: { name: 'YouTube', color: '#f87171', icon: <YoutubeLogo weight="fill" /> },
  tiktok: { name: 'TikTok', color: '#2dd4bf', icon: <TiktokLogo weight="fill" /> },
};
const firstPart = (s: string) => s.split(/\n-{3,}\n/)[0].trim();
const meta = (p: string) => PLATFORM[p] ?? { name: p, color: '#a3a3b5', icon: <Note weight="duotone" /> };

export default function Outbox() {
  const items = useStore((s) => s.outbox);
  const [platform, setPlatform] = useState('all');
  const [status, setStatus] = useState<'draft' | 'posted' | 'archived'>('draft');
  const platforms = Array.from(new Set(items.map((i) => i.platform)));
  const list = items.filter((i) => i.status === status && (platform === 'all' || i.platform === platform));
  return (
    <div>
      <PageHeader title="Outbox" subtitle="Ready-to-post content from your team. Copy, open the composer in one click, then mark it posted." />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-lg bg-black/30 p-0.5">
          {(['draft', 'posted', 'archived'] as const).map((s) => (
            <button key={s} onClick={() => setStatus(s)} className={cx('rounded-md px-3 py-1.5 text-[12.5px] capitalize', status === s ? 'bg-white/10 text-ink' : 'text-ink-3')}>
              {s} <span className="text-ink-3">{items.filter((i) => i.status === s).length}</span>
            </button>
          ))}
        </div>
        <div className="mx-2 h-5 w-px bg-line" />
        {['all', ...platforms].map((p) => (
          <button key={p} onClick={() => setPlatform(p)} className={cx('rounded-full border px-3 py-1 text-[12px]', platform === p ? 'border-accent/60 bg-accent/10 text-ink' : 'border-line text-ink-3 hover:text-ink-2')}>
            {p === 'all' ? 'All platforms' : `${meta(p).icon} ${meta(p).name}`}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <Empty icon={<PaperPlaneTilt />} title={status === 'draft' ? 'No drafts' : `Nothing ${status}`}>
          Agents with the save_to_outbox tool put posts here.
        </Empty>
      ) : (
        <div className="columns-1 gap-4 md:columns-2 xl:columns-3">
          {list.map((it) => (
            <OutboxCard key={it.id} it={it} />
          ))}
        </div>
      )}
    </div>
  );
}

function OutboxCard({ it }: { it: OutboxItem }) {
  const m = meta(it.platform);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(it.content);
  const parts = it.content.split(/\n-{3,}\n/);
  const update = (patch: Partial<OutboxItem>) => api(`/outbox/${it.id}`, { method: 'PUT', body: patch });
  const over = m.limit && parts.some((p) => p.length > m.limit!);
  return (
    <Card className="mb-4 break-inside-avoid overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5" >
        <span className="grid size-6 place-items-center rounded-md [&_svg]:size-4" style={{ background: `${m.color}1f`, color: m.color }}>{m.icon}</span>
        <span className="font-semibold">{m.name}</span>
        {parts.length > 1 && <Badge>{parts.length}-part thread</Badge>}
        {over && <Badge tone="amber">over {m.limit} chars</Badge>}
        <span className="ml-auto text-[11.5px] text-ink-3">{timeAgo(it.createdAt)}</span>
      </div>
      <div className="p-4">
        {it.title && <div className="mb-2 font-semibold">{it.title}</div>}
        {editing ? (
          <Textarea autoGrow rows={8} value={text} onChange={(e) => setText(e.target.value)} />
        ) : (
          <div className="space-y-2">
            {parts.map((p, i) => (
              <div key={i} className={cx('whitespace-pre-wrap text-[13px] leading-relaxed', parts.length > 1 && 'rounded-lg border border-line bg-black/20 p-2.5')}>
                {p.trim()}
                {parts.length > 1 && <div className="mt-1 text-right text-[10.5px] text-ink-3">{i + 1}/{parts.length} · {p.trim().length} chars</div>}
              </div>
            ))}
          </div>
        )}
        {!!it.media?.length && (
          <div className="mt-3 space-y-2">
            {it.media.map((p) =>
              /\.(mp4|webm|mov)$/i.test(p) ? (
                <video key={p} src={fileUrl(p)} controls className="max-h-72 w-full rounded-lg bg-black" />
              ) : /\.(png|jpe?g|webp|gif)$/i.test(p) ? (
                <img key={p} src={fileUrl(p)} className="w-full rounded-lg" />
              ) : (
                <a key={p} href={fileUrl(p)} target="_blank" className="flex items-center gap-1.5 text-[12px] text-accent-2" rel="noreferrer">
                  <Paperclip className="size-3.5" /> {p}
                </a>
              ),
            )}
          </div>
        )}
        {it.flowName && <div className="mt-3 text-[11px] text-ink-3">from {it.flowName}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-3 py-2.5">
        {editing ? (
          <>
            <Button size="sm" variant="primary" onClick={() => update({ content: text }).then(() => setEditing(false))}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => (setText(it.content), setEditing(false))}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            <CopyButton text={parts.length > 1 ? parts[0].trim() : it.content} label={parts.length > 1 ? 'Copy 1st' : 'Copy'} />
            {parts.length > 1 && <CopyButton text={it.content} label="Copy all" />}
            {m.intent && (
              <Button size="sm" variant="subtle" icon={<ArrowSquareOut className="size-3.5" />} onClick={() => window.open(m.intent!(it), '_blank')}>
                Open composer
              </Button>
            )}
            <Button size="sm" variant="ghost" title="Edit" onClick={() => setEditing(true)}>
              <PencilSimple className="size-3.5" />
            </Button>
            <div className="ml-auto flex gap-1">
              {it.status === 'draft' ? (
                <>
                  <Button size="sm" variant="ghost" title="Archive" onClick={() => update({ status: 'archived' })}>
                    <Archive className="size-3.5" />
                  </Button>
                  <Button size="sm" variant="primary" icon={<Check className="size-3.5" />} onClick={() => update({ status: 'posted' })}>
                    Posted
                  </Button>
                </>
              ) : (
                <>
                  <Button size="sm" variant="ghost" onClick={() => update({ status: 'draft' })}>
                    Back to drafts
                  </Button>
                  <Button size="sm" variant="ghost" title="Delete" onClick={() => api(`/outbox/${it.id}`, { method: 'DELETE' })}>
                    <Trash className="size-3.5" />
                  </Button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
