import { Bot, Boxes, FolderOpen, Inbox, LayoutDashboard, Loader2, Send, Settings as Cog, Wrench, Workflow, History, CheckCircle2, AlertTriangle, Info } from 'lucide-react';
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
        <Loader2 className="size-6 animate-spin text-ink-3" />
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
  const items: { id: string; href: string; label: string; icon: ReactNode; badge?: number; tone?: string }[] = [
    { id: '', href: '#/', label: 'Home', icon: <LayoutDashboard /> },
    { id: 'flows', href: '#/flows', label: 'Teams', icon: <Workflow /> },
    { id: 'agents', href: '#/agents', label: 'Agents', icon: <Bot /> },
    { id: 'tools', href: '#/tools', label: 'Tools & plugins', icon: <Wrench /> },
    { id: 'runs', href: '#/runs', label: 'Runs', icon: <History />, badge: active, tone: 'bg-violet-500' },
    { id: 'inbox', href: '#/inbox', label: 'Approvals', icon: <Inbox />, badge: pending, tone: 'bg-amber-500' },
    { id: 'outbox', href: '#/outbox', label: 'Outbox', icon: <Send />, badge: drafts, tone: 'bg-fuchsia-500' },
    { id: 'files', href: '#/files', label: 'Files', icon: <FolderOpen /> },
  ];
  const sel = section === 'flow' ? 'flows' : section;
  const link = (it: (typeof items)[number]) => (
    <a
      key={it.id}
      href={it.href}
      title={it.label}
      className={cx(
        'group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors [&_svg]:size-[17px]',
        sel === it.id ? 'bg-white/[0.08] text-ink' : 'text-ink-3 hover:bg-white/[0.04] hover:text-ink-2',
        compact && 'justify-center px-0',
      )}
    >
      {it.icon}
      {!compact && <span className="flex-1 font-medium">{it.label}</span>}
      {!!it.badge && <span className={cx('grid min-w-[18px] place-items-center rounded-full px-1 text-[10.5px] font-semibold text-white', it.tone, compact && 'absolute -right-0.5 -top-0.5 min-w-[16px] h-4')}>{it.badge}</span>}
    </a>
  );
  return (
    <aside className={cx('flex shrink-0 flex-col border-r border-line bg-panel/60 transition-[width]', compact ? 'w-[60px] px-2' : 'w-[228px] px-3')}>
      <a href="#/" className={cx('flex items-center gap-2.5 py-4', compact ? 'justify-center' : 'px-1.5')}>
        <div className="grad-bg grid size-8 place-items-center rounded-xl shadow-lg shadow-fuchsia-900/30">
          <Boxes className="size-[18px] text-white" />
        </div>
        {!compact && (
          <div className="leading-tight">
            <div className="font-semibold tracking-tight">Agent Factory</div>
            <div className="text-[11px] text-ink-3">your AI team, local</div>
          </div>
        )}
      </a>
      <nav className="mt-2 flex flex-col gap-0.5">{items.map(link)}</nav>
      <div className="mt-auto flex flex-col gap-0.5 pb-3">
        {link({ id: 'settings', href: '#/settings', label: 'Settings', icon: <Cog /> })}
        <div className={cx('flex items-center gap-2 px-2.5 pt-2 text-[11px] text-ink-3', compact && 'justify-center px-0')} title={connected ? 'Live connection to the local server' : 'Reconnecting…'}>
          <span className={cx('size-1.5 rounded-full', connected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse')} />
          {!compact && (connected ? 'Live · localhost' : 'Reconnecting…')}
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
        <div key={t.id} className="fade-up pointer-events-auto flex items-start gap-2.5 rounded-xl border border-line-2 bg-panel-2/95 px-3.5 py-3 shadow-2xl backdrop-blur">
          {t.kind === 'ok' ? <CheckCircle2 className="mt-px size-4 shrink-0 text-emerald-400" /> : t.kind === 'err' ? <AlertTriangle className="mt-px size-4 shrink-0 text-rose-400" /> : <Info className="mt-px size-4 shrink-0 text-violet-300" />}
          <div className="min-w-0 break-words text-[13px] leading-snug">{t.text}</div>
        </div>
      ))}
    </div>
  );
}
