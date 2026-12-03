import { CheckCircle, CircleNotch, Sparkle, XCircle } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import { Button, Card, Select, cx } from '../ui';

interface Status {
  path: string | null;
  version: string;
}

/** One-click: run every agent on the user's Claude Pro/Max subscription through Claude Code. */
export function ClaudePlanCard({ compact }: { compact?: boolean }) {
  const { settings, loadSettings, loadMeta, toast } = useStore();
  const [status, setStatus] = useState<Status | null>(null);
  const [model, setModel] = useState('sonnet');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = settings?.defaultModel.provider === 'claude-cli';

  useEffect(() => {
    void api<Status>('/claude/status').then(setStatus);
  }, []);
  useEffect(() => {
    if (active && settings) setModel(settings.defaultModel.model);
  }, [active, settings]);

  async function setup() {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ ok: boolean; error?: string; path?: string; version?: string }>('/claude/setup', { body: { model } });
      if (!r.ok) {
        setError(r.error ?? 'Setup failed');
        return;
      }
      await loadSettings();
      await loadMeta();
      setStatus({ path: r.path ?? null, version: r.version ?? '' });
      toast('Your team now runs on your Claude plan', 'ok');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className={cx('relative overflow-hidden p-5', active ? 'border-line-2' : 'border-accent/35')}>
      
      <div className="relative flex flex-wrap items-start gap-4">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-[#d97757]/30 bg-[#d97757]/12 text-[#e8957a]">
          <Sparkle weight="fill" className="size-5" />
        </div>
        <div className="min-w-[260px] flex-1">
          <div className="flex items-center gap-2 text-[15px] font-semibold">
            Use my Claude plan
            {active && (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300">
                <CheckCircle className="size-3" /> active · {settings?.defaultModel.model}
              </span>
            )}
          </div>
          <div className="mt-1 text-[12.5px] leading-relaxed text-ink-3">
            Runs every agent through Claude Code on your Claude Pro or Max subscription. No API key needed, and agents still get all factory tools, team leads and approvals. Usage counts toward your plan's limits.
            {!compact && ' If you hit the limit, the run stops cleanly; press Retry from failure after it resets.'}
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[11.5px]">
            {!status ? (
              <span className="flex items-center gap-1 text-ink-3">
                <CircleNotch className="size-3 animate-spin" /> Looking for Claude Code…
              </span>
            ) : status.path ? (
              <span className="flex min-w-0 items-center gap-1 text-ink-3" title={status.path}>
                <CheckCircle className="size-3 shrink-0 text-emerald-400" /> Found Claude Code {status.version.replace(' (Claude Code)', '')}
              </span>
            ) : (
              <span className="flex items-center gap-1 text-rose-300">
                <XCircle className="size-3" /> Claude Code not found: install the Claude desktop app or Claude Code and sign in
              </span>
            )}
          </div>
          {error && <div className="mt-2 rounded-lg bg-rose-500/10 p-2.5 text-[12px] text-rose-300">{error}</div>}
        </div>
        <div className="flex items-center gap-2">
          <Select className="w-[150px]" value={model} onChange={(e) => setModel(e.target.value)} title="Default model for agents">
            <option value="sonnet">Sonnet (best default)</option>
            <option value="opus">Opus (smartest, uses more)</option>
            <option value="haiku">Haiku (fastest, lightest)</option>
            <option value="fable">Fable</option>
          </Select>
          <Button variant="primary" loading={busy} onClick={setup} disabled={!status?.path}>
            {active ? 'Re-check' : 'Use my plan'}
          </Button>
        </div>
      </div>
    </Card>
  );
}
