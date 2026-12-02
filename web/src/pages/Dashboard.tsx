import { ArrowRight, Hand, Send, Sparkles, Workflow, Zap } from 'lucide-react';
import { useState } from 'react';
import type { Flow } from '../../../shared/types';
import { api, timeAgo } from '../api';
import { go } from '../router';
import { useStore } from '../store';
import { Badge, Button, Card, STATUS_TONE, StatusDot, Textarea, cx } from '../ui';
import { ClaudePlanCard } from '../components/ClaudePlanCard';

const SUGGESTIONS = [
  { emoji: '🎬', text: 'Turn my long videos into 3 captioned vertical shorts with captions for Reels and Shorts' },
  { emoji: '📅', text: 'Every morning, scout trends in AI tools and draft posts for X, Threads and Instagram for my approval' },
  { emoji: '🚀', text: 'Validate my app idea on Reddit, write a PRD, build it with Claude Code, and write the launch posts' },
  { emoji: '👂', text: 'Find Reddit threads where people need what I build and draft helpful replies' },
];

export default function Dashboard() {
  const { flows, runs, approvals, outbox, templates, settings, toast } = useStore();
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = approvals.filter((a) => a.status === 'pending');
  const drafts = outbox.filter((o) => o.status === 'draft');
  const recent = Object.values(runs).sort((a, b) => b.startedAt - a.startedAt).slice(0, 6);
  const today = Object.values(runs).filter((r) => r.startedAt > Date.now() - 86400000).length;
  const def = settings?.providers.find((p) => p.id === settings.defaultModel.provider);
  const defReady = def && def.enabled && (def.kind === 'claude-cli' || !!def.apiKey);
  const hour = new Date().getHours();

  async function build() {
    if (!prompt.trim()) return;
    setBusy(true);
    try {
      const f = await api<Flow>('/architect', { body: { prompt } });
      toast(`Built "${f.name}"`, 'ok');
      go(`/flow/${f.id}`);
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  }
  async function useTemplate(id: string) {
    const f = await api<Flow>(`/templates/${id}/use`, { body: {} });
    go(`/flow/${f.id}`);
  }

  return (
    <div className="space-y-8">
      <div>
        <div className="text-ink-3">{hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}</div>
        <h1 className="mt-1 text-[30px] font-semibold tracking-tight">
          What should your <span className="grad-text">team</span> do?
        </h1>
      </div>

      {(!defReady || !settings?.setupDone) && <ClaudePlanCard compact />}

      <div className="relative overflow-hidden rounded-2xl border border-line-2 bg-panel p-1">
        <div className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-fuchsia-600/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-10 size-72 rounded-full bg-violet-600/20 blur-3xl" />
        <div className="relative rounded-xl bg-panel/80 p-4">
          <Textarea
            autoGrow
            rows={3}
            className="border-none bg-transparent text-[15px] focus:ring-0"
            placeholder="Describe a team in plain words — the Architect designs the agents, tools and approvals for you…"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === 'Enter' && build()}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {SUGGESTIONS.map((s) => (
              <button key={s.text} onClick={() => setPrompt(s.text)} className="rounded-full border border-line bg-white/[0.03] px-3 py-1 text-[12px] text-ink-2 hover:border-line-2 hover:text-ink">
                {s.emoji} {s.text.split(' ').slice(0, 6).join(' ')}…
              </button>
            ))}
            <Button className="ml-auto" variant="primary" loading={busy} icon={<Sparkles className="size-4" />} onClick={build}>
              {busy ? 'Designing…' : 'Build my team'}
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={<Workflow />} label="Teams" value={flows.length} href="#/flows" />
        <Stat icon={<Zap />} label="Runs today" value={today} href="#/runs" />
        <Stat icon={<Hand />} label="Waiting for you" value={pending.length} href="#/inbox" hot={pending.length > 0} />
        <Stat icon={<Send />} label="Drafts to post" value={drafts.length} href="#/outbox" />
      </div>

      {pending.length > 0 && (
        <Card className="flex items-center gap-3 border-amber-500/30 p-4" onClick={() => go('/inbox')}>
          <Hand className="size-5 text-amber-300" />
          <div className="flex-1">
            <div className="font-medium">{pending.length} approval{pending.length > 1 ? 's' : ''} waiting</div>
            <div className="text-[12.5px] text-ink-3">{pending[0].title}</div>
          </div>
          <ArrowRight className="size-4 text-ink-3" />
        </Card>
      )}

      <section>
        <div className="mb-3 flex items-end justify-between">
          <h2 className="text-[15px] font-semibold">Start from a template</h2>
          <span className="text-[12px] text-ink-3">Fully editable after you open them</span>
        </div>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {templates.map((t) => (
            <Card key={t.id} className="group p-4" onClick={() => useTemplate(t.id)}>
              <div className="flex items-start gap-3">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/[0.05] text-[20px]">{t.emoji}</div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{t.name}</span>
                    <Badge>{t.category}</Badge>
                  </div>
                  <div className="mt-1 line-clamp-2 text-[12.5px] leading-snug text-ink-3">{t.description}</div>
                  <div className="mt-2 flex -space-x-1">
                    {t.flow.nodes
                      .filter((n) => n.data.agent)
                      .slice(0, 6)
                      .map((n) => (
                        <span key={n.id} className="grid size-6 place-items-center rounded-full border-2 border-panel text-[11px]" style={{ background: `${n.data.agent!.color}33` }} title={n.data.agent!.name}>
                          {n.data.agent!.emoji}
                        </span>
                      ))}
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {recent.length > 0 && (
        <section>
          <h2 className="mb-3 text-[15px] font-semibold">Recent activity</h2>
          <Card className="divide-y divide-line">
            {recent.map((r) => (
              <a key={r.id} href={`#/runs/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.02]">
                <span className="text-[18px]">{r.flowEmoji}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{r.flowName}</div>
                  <div className="truncate text-[12px] text-ink-3">{r.input || '(no input)'}</div>
                </div>
                <Badge tone={STATUS_TONE[r.status]}>
                  <StatusDot status={r.status} /> {r.status}
                </Badge>
                <span className="w-16 text-right text-[12px] text-ink-3">{timeAgo(r.startedAt)}</span>
              </a>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}

function Stat({ icon, label, value, href, hot }: { icon: React.ReactNode; label: string; value: number; href: string; hot?: boolean }) {
  return (
    <a href={href} className={cx('rounded-xl border bg-panel p-4 transition-colors hover:bg-panel-2', hot ? 'border-amber-500/40' : 'border-line')}>
      <div className={cx('mb-3 [&_svg]:size-4', hot ? 'text-amber-300' : 'text-ink-3')}>{icon}</div>
      <div className="text-[24px] font-semibold tabular-nums">{value}</div>
      <div className="text-[12px] text-ink-3">{label}</div>
    </a>
  );
}
