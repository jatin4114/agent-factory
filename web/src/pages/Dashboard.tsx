import { ArrowRight, Coins, HandPalm, PaperPlaneTilt, Sparkle, TreeStructure, Lightning } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import type { Flow } from '../../../shared/types';
import { api, money, timeAgo } from '../api';
import { go } from '../router';
import { useStore } from '../store';
import { Badge, Button, Card, Kbd, STATUS_TONE, StatusDot, Textarea, cx } from '../ui';
import { Glyph, GlyphTile } from '../components/Glyph';
import { ClaudePlanCard } from '../components/ClaudePlanCard';

const SUGGESTIONS = [
  { emoji: 'FilmSlate', text: 'Turn my long videos into 3 captioned vertical shorts with captions for Reels and Shorts' },
  { emoji: 'CalendarDots', text: 'Every morning, scout trends in AI tools and draft posts for X, Threads and Instagram for my approval' },
  { emoji: 'Rocket', text: 'Validate my app idea on Reddit, write a PRD, build it with Claude Code, and write the launch posts' },
  { emoji: 'Ear', text: 'Find Reddit threads where people need what I build and draft helpful replies' },
];

export default function Dashboard() {
  const { flows, runs, approvals, outbox, templates, settings, toast } = useStore();
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = approvals.filter((a) => a.status === 'pending');
  const drafts = outbox.filter((o) => o.status === 'draft');
  const recent = Object.values(runs).sort((a, b) => b.startedAt - a.startedAt).slice(0, 6);
  const today = Object.values(runs).filter((r) => r.startedAt > Date.now() - 86400000).length;
  type Spend = { costUsd: number; planUsd: number; runs: number };
  const [spend, setSpend] = useState<{ today: Spend; month: Spend } | null>(null);
  const finished = Object.values(runs).filter((r) => r.endedAt).length;
  useEffect(() => {
    void api<{ today: Spend; month: Spend }>('/usage/summary').then(setSpend);
  }, [finished]);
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
    <div className="space-y-10">
      <div>
        <div className="text-[12.5px] text-ink-3">
          {hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'} · {new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
        </div>
        <h1 className="mt-1.5 text-[28px] font-semibold tracking-[-0.025em]">What should your team do?</h1>
      </div>

      {(!defReady || !settings?.setupDone) && <ClaudePlanCard compact />}

      <div className="rounded-2xl border border-line-2 bg-panel shadow-[inset_0_1px_0_rgb(255_255_255/0.03)] focus-within:border-accent/40 transition-colors">
        <Textarea
          autoGrow
          rows={3}
          className="border-none bg-transparent px-4 pt-4 text-[15px] hover:bg-transparent focus:bg-transparent focus:ring-0"
          placeholder="Describe a team in plain words. The Architect designs the agents, tools and approvals for you."
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === 'Enter' && build()}
        />
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-3 py-2.5">
          {SUGGESTIONS.map((s) => (
            <button
              key={s.text}
              onClick={() => setPrompt(s.text)}
              className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-[12px] text-ink-2 transition-colors hover:border-line-2 hover:bg-white/[0.03] hover:text-ink"
            >
              <Glyph name={s.emoji} className="size-3.5 text-ink-3" />
              {s.text.split(' ').slice(0, 5).join(' ')}…
            </button>
          ))}
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-[11px] text-ink-3 md:inline">
              <Kbd>Ctrl</Kbd> <Kbd>Enter</Kbd>
            </span>
            <Button variant="primary" loading={busy} icon={<Sparkle weight="fill" className="size-4" />} onClick={build}>
              {busy ? 'Designing…' : 'Build my team'}
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-line bg-panel md:grid-cols-5 [&>*]:border-line max-md:[&>*:nth-child(odd)]:border-r max-md:[&>*:nth-child(-n+2)]:border-b md:[&>*:not(:last-child)]:border-r">
        <Stat icon={<TreeStructure />} label="Teams" value={flows.length} href="#/flows" />
        <Stat icon={<Lightning />} label="Runs today" value={today} href="#/runs" />
        <Stat icon={<HandPalm />} label="Waiting for you" value={pending.length} href="#/inbox" hot={pending.length > 0} />
        <Stat icon={<PaperPlaneTilt />} label="Drafts to post" value={drafts.length} href="#/outbox" />
        <Stat
          icon={<Coins />}
          label={spend?.month.planUsd ? `This month · ≈${money(spend.month.planUsd)} of plan` : 'Spent this month'}
          value={money(spend?.month.costUsd)}
          href="#/runs"
          title={spend ? `Money spent on API keys this month: ${money(spend.month.costUsd)}. Claude-plan usage this month is worth ≈${money(spend.month.planUsd)} at API prices; it is not charged, it counts toward your plan's limits.` : undefined}
        />
      </div>

      {pending.length > 0 && (
        <Card className="flex items-center gap-3 border-amber-400/30 bg-amber-400/[0.04] p-4" onClick={() => go('/inbox')}>
          <HandPalm weight="duotone" className="size-5 text-amber-300" />
          <div className="flex-1">
            <div className="font-medium">
              {pending.length} approval{pending.length > 1 ? 's' : ''} waiting
            </div>
            <div className="text-[12.5px] text-ink-3">{pending[0].title}</div>
          </div>
          <ArrowRight className="size-4 text-ink-3" />
        </Card>
      )}

      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-[14px] font-semibold">Start from a template</h2>
          <span className="text-[12px] text-ink-3">Every one is editable once opened</span>
        </div>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {templates.map((t) => {
            const agents = t.flow.nodes.filter((n) => n.data.agent);
            return (
              <Card key={t.id} className="group flex flex-col p-4" onClick={() => useTemplate(t.id)}>
                <div className="flex items-center gap-3">
                  <GlyphTile name={t.emoji} color={agents[0]?.data.agent?.color} fallback="Sparkle" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold tracking-[-0.01em]">{t.name}</div>
                    <div className="text-[11.5px] text-ink-3">{t.category}</div>
                  </div>
                  <ArrowRight className="size-4 -translate-x-1 text-ink-3 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" />
                </div>
                <div className="mt-3 line-clamp-2 flex-1 text-[12.5px] leading-snug text-ink-2/90">{t.description}</div>
                <div className="mt-3.5 flex items-center gap-1">
                  {agents.slice(0, 6).map((n) => (
                    <span key={n.id} title={n.data.agent!.name}>
                      <GlyphTile name={n.data.agent!.emoji} color={n.data.agent!.color} size="sm" />
                    </span>
                  ))}
                  <span className="ml-1 text-[11.5px] text-ink-3">
                    {agents.length} agent{agents.length === 1 ? '' : 's'}
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      {recent.length > 0 && (
        <section>
          <h2 className="mb-3 text-[14px] font-semibold">Recent activity</h2>
          <Card className="divide-y divide-line">
            {recent.map((r) => (
              <a key={r.id} href={`#/runs/${r.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.02]">
                <GlyphTile name={r.flowEmoji} size="sm" fallback="Sparkle" />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{r.flowName}</div>
                  <div className="truncate text-[12px] text-ink-3">{r.input || '(no input)'}</div>
                </div>
                <Badge tone={STATUS_TONE[r.status]}>
                  <StatusDot status={r.status} /> {r.status}
                </Badge>
                <span className="w-16 text-right text-[12px] tabular-nums text-ink-3">{timeAgo(r.startedAt)}</span>
              </a>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}

function Stat({ icon, label, value, href, hot, title }: { icon: React.ReactNode; label: string; value: number | string; href: string; hot?: boolean; title?: string }) {
  return (
    <a href={href} title={title} className="group flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-white/[0.02]">
      <div className={cx('grid size-8 place-items-center rounded-lg border border-line bg-white/[0.02] [&_svg]:size-4', hot ? 'text-amber-300 border-amber-400/30' : 'text-ink-3 group-hover:text-ink-2')}>{icon}</div>
      <div>
        <div className={cx('text-[19px] font-semibold leading-none tabular-nums tracking-tight', hot && 'text-amber-300')}>{value}</div>
        <div className="mt-1 text-[11.5px] text-ink-3">{label}</div>
      </div>
    </a>
  );
}
