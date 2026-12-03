import { Robot, Factory, FolderOpen, Tray, House, CircleNotch, PaperPlaneTilt, GearSix as Cog, Wrench, TreeStructure, ClockCounterClockwise, CheckCircle, Warning, Info } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from './store';
import { useRoute } from './router';
import { cx } from './ui';
import Dashboard from './pages/Dashboard';
import Flows from './pages/Flows';
import FlowEditor from './pages/FlowEditor';
import Agents from './pages/Agents';
import Tools from './pages/Tools';
import Runs from './pages/Runs';
import InboxPage from './pages/Inbox';
import Outbox from './pages/Outbox';
import Files from './pages/Files';
import Settings from './pages/Settings';

export default function App() {
  const init = useStore((s) => s.init);
  const ready = useStore((s) => s.ready);
  const [error, setError] = useState('');
  useEffect(() => {
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const attempt = () =>
      init().catch((e) => {
        // The API may still be booting (npm run dev starts both at once).
        if (++tries < 15) timer = setTimeout(attempt, 1000);
        else setError(String(e.message ?? e));
      });
    void attempt();
    return () => clearTimeout(timer);
  }, [init]);
  const { parts } = useRoute();
  const section = parts[0] ?? '';
  const inEditor = section === 'flow' && !!parts[1];

  if (error)
    return (
      <div className="grid h-full place-items-center p-8 text-center">
        <div>
          <div className="mb-2 text-lg font-semibold">Can't reach the Agent Factory server</div>
          <div className="text-ink-3">{error}</div>
          <div className="mt-3 text-ink-3">
            Start it with <code className="rounded bg-white/10 px-1.5">npm run dev</code> in the agent-factory folder.
          </div>
        </div>
      </div>
    );
  if (!ready)
    return (
      <div className="grid h-full place-items-center">
        <CircleNotch className="size-6 animate-spin text-ink-3" />
      </div>
    );

  let page: ReactNode;
  switch (section) {
    case '':
      page = <Dashboard />;
      break;
    case 'flows':
      page = <Flows />;
      break;
    case 'flow':
      page = <FlowEditor key={parts[1]} id={parts[1]} />;
      break;
    case 'agents':
      page = <Agents />;
      break;
    case 'tools':
      page = <Tools />;
      break;
    case 'runs':
      page = <Runs id={parts[1]} />;
      break;
    case 'inbox':
      page = <InboxPage />;
      break;
    case 'outbox':
      page = <Outbox />;
      break;
    case 'files':
      page = <Files />;
      break;
    case 'settings':
      page = <Settings />;
      break;
    default:
      page = <Dashboard />;
  }

  return (
    <div className="flex h-full">
      <Sidebar compact={inEditor} section={section} />
      <main className={cx('relative min-w-0 flex-1', inEditor ? 'overflow-hidden' : 'overflow-y-auto')}>
        {inEditor ? page : <div className="mx-auto max-w-[1240px] px-8 py-8 fade-up" key={section}>{page}</div>}
      </main>
      <Toasts />
    </div>
  );
}

function Sidebar({ compact, section }: { compact: boolean; section: string }) {
  const pending = useStore((s) => s.approvals.filter((a) => a.status === 'pending').length);
  const drafts = useStore((s) => s.outbox.filter((o) => o.status === 'draft').length);
  const active = useStore((s) => Object.values(s.runs).filter((r) => r.status === 'running' || r.status === 'waiting').length);
  const connected = useStore((s) => s.connected);
  type Item = { id: string; href: string; label: string; icon: ReactNode; badge?: number; tone?: string };
  const groups: { title: string; items: Item[] }[] = [
    {
      title: 'Build',
      items: [
        { id: '', href: '#/', label: 'Home', icon: <House /> },
        { id: 'flows', href: '#/flows', label: 'Teams', icon: <TreeStructure /> },
        { id: 'agents', href: '#/agents', label: 'Agents', icon: <Robot /> },
        { id: 'tools', href: '#/tools', label: 'Tools & skills', icon: <Wrench /> },
      ],
    },
    {
      title: 'Operate',
      items: [
        { id: 'runs', href: '#/runs', label: 'Runs', icon: <ClockCounterClockwise />, badge: active, tone: 'bg-sky-500/20 text-sky-300' },
        { id: 'inbox', href: '#/inbox', label: 'Approvals', icon: <Tray />, badge: pending, tone: 'bg-amber-400 text-black' },
        { id: 'outbox', href: '#/outbox', label: 'Outbox', icon: <PaperPlaneTilt />, badge: drafts, tone: 'bg-white/10 text-ink-2' },
        { id: 'files', href: '#/files', label: 'Files', icon: <FolderOpen /> },
      ],
    },
  ];
  const sel = section === 'flow' ? 'flows' : section;
  const link = (it: Item) => {
    const on = sel === it.id;
    return (
      <a
        key={it.id}
        href={it.href}
        title={it.label}
        className={cx(
          'group relative flex h-8 items-center gap-2.5 rounded-md px-2 transition-colors [&_svg]:size-[17px] [&_svg]:shrink-0',
          on ? 'bg-white/[0.07] text-ink' : 'text-ink-3 hover:bg-white/[0.035] hover:text-ink-2',
          compact && 'justify-center px-0',
        )}
      >
        {on && <span className="absolute -left-3 top-1.5 bottom-1.5 w-[2px] rounded-r bg-accent" />}
        <span className={cx(on && 'text-accent')}>{it.icon}</span>
        {!compact && <span className="flex-1 truncate font-medium">{it.label}</span>}
        {!!it.badge && (
          <span className={cx('grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10.5px] font-semibold tabular-nums', it.tone, compact && 'absolute -right-1 -top-1 h-4 min-w-4')}>
            {it.badge}
          </span>
        )}
      </a>
    );
  };
  return (
    <aside className={cx('flex shrink-0 flex-col border-r border-line bg-panel/50 transition-[width]', compact ? 'w-[56px] px-2' : 'w-[216px] px-3')}>
      <a href="#/" className={cx('flex h-14 items-center gap-2.5', compact ? 'justify-center' : 'px-1')}>
        <span className="grid size-7 place-items-center rounded-md bg-accent text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.3)]">
          <Factory weight="fill" className="size-[17px]" />
        </span>
        {!compact && <span className="text-[14px] font-semibold tracking-[-0.01em]">Agent Factory</span>}
      </a>
      <nav className="mt-1 flex flex-col gap-4">
        {groups.map((g) => (
          <div key={g.title} className="flex flex-col gap-px">
            {!compact && <div className="px-2 pb-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-ink-3/70">{g.title}</div>}
            {g.items.map(link)}
          </div>
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-px pb-3">
        {link({ id: 'settings', href: '#/settings', label: 'Settings', icon: <Cog /> })}
        <div className={cx('mt-2 flex items-center gap-2 border-t border-line px-2 pt-3 text-[11.5px] text-ink-3', compact && 'justify-center px-0')} title={connected ? 'Live connection to the local server' : 'Reconnecting…'}>
          <span className="relative flex size-2">
            {connected && <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/40" />}
            <span className={cx('relative size-2 rounded-full', connected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse')} />
          </span>
          {!compact && (connected ? 'Running on this PC' : 'Reconnecting…')}
        </div>
      </div>
    </aside>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[360px] flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} className="fade-up pointer-events-auto flex items-start gap-2.5 rounded-xl border border-line-2 bg-panel-2 px-3.5 py-3 shadow-pop">
          {t.kind === 'ok' ? <CheckCircle className="mt-px size-4 shrink-0 text-emerald-400" /> : t.kind === 'err' ? <Warning className="mt-px size-4 shrink-0 text-rose-400" /> : <Info className="mt-px size-4 shrink-0 text-accent" />}
          <div className="min-w-0 break-words text-[13px] leading-snug">{t.text}</div>
        </div>
      ))}
    </div>
  );
}
