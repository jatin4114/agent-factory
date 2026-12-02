import { Check, Search, Sparkles, AlertTriangle, ShieldAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AgentConfig, ModelRef } from '../../../shared/types';
import { api } from '../api';
import { useStore } from '../store';
import { SkillPicker } from './Skills';
import { Button, Field, Input, Select, Tabs, Textarea, cx } from '../ui';

const COLORS = ['#8b5cf6', '#d946ef', '#f472b6', '#fb7185', '#f59e0b', '#34d399', '#14b8a6', '#38bdf8', '#60a5fa', '#e5e7eb'];
const EMOJIS = ['🤖', '🔎', '✍️', '🧹', '🎬', '💬', '📣', '🧭', '🛠️', '🎯', '📡', '📸', '🧵', '👽', '📤', '🪄', '🧠', '📊', '🎨', '🗂️'];

export function ModelPicker({ value, onChange, allowDefault = true }: { value?: ModelRef; onChange: (v?: ModelRef) => void; allowDefault?: boolean }) {
  const settings = useStore((s) => s.settings);
  const providers = settings?.providers.filter((p) => p.enabled) ?? [];
  const def = settings?.defaultModel;
  const key = value?.provider && value.model ? `${value.provider}::${value.model}` : '';
  return (
    <Select
      value={key}
      onChange={(e) => {
        const v = e.target.value;
        if (!v) return onChange(undefined);
        const [provider, ...m] = v.split('::');
        onChange({ provider, model: m.join('::') });
      }}
    >
      {allowDefault && <option value="">Default · {def ? `${def.model}` : 'not set'}</option>}
      {providers.map((p) => (
        <optgroup key={p.id} label={p.name}>
          {p.models.map((m) => (
            <option key={m} value={`${p.id}::${m}`}>
              {m}
            </option>
          ))}
        </optgroup>
      ))}
      {key && !providers.some((p) => p.id === value!.provider && p.models.includes(value!.model)) && <option value={key}>{value!.model} (custom)</option>}
    </Select>
  );
}

export function ToolPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const tools = useStore((s) => s.tools);
  const plugins = useStore((s) => s.plugins);
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const ql = q.toLowerCase();
    const filtered = tools.filter((t) => !ql || t.name.includes(ql) || t.description.toLowerCase().includes(ql));
    return plugins.map((p) => ({ plugin: p, tools: filtered.filter((t) => t.plugin === p.id) })).filter((g) => g.tools.length);
  }, [tools, plugins, q]);
  const toggle = (n: string) => onChange(value.includes(n) ? value.filter((x) => x !== n) : [...value, n]);
  const missing = value.filter((v) => !tools.some((t) => t.name === v));
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-2.5 top-2.5 size-4 text-ink-3" />
        <Input className="pl-8" placeholder={`Search ${tools.length} tools…`} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {missing.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg bg-rose-500/10 p-2 text-[12px] text-rose-300">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <div>
            Not installed: {missing.join(', ')}{' '}
            <button className="underline" onClick={() => onChange(value.filter((v) => !missing.includes(v)))}>
              remove
            </button>
          </div>
        </div>
      )}
      {groups.map((g) => (
        <div key={g.plugin.id}>
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-3">
            {g.plugin.name}
            <span className="font-normal normal-case tracking-normal">
              {g.tools.filter((t) => value.includes(t.name)).length}/{g.tools.length}
            </span>
          </div>
          <div className="space-y-1">
            {g.tools.map((t) => {
              const on = value.includes(t.name);
              return (
                <button
                  key={t.name}
                  onClick={() => toggle(t.name)}
                  className={cx('flex w-full items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors', on ? 'border-accent/50 bg-accent/10' : 'border-line hover:border-line-2 hover:bg-white/[0.03]')}
                >
                  <span className={cx('mt-0.5 grid size-4 shrink-0 place-items-center rounded border', on ? 'border-accent bg-accent text-white' : 'border-line-2')}>{on && <Check className="size-3" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <code className="text-[12px] text-ink">{t.name.replace(/^mcp__/, '')}</code>
                      {t.sideEffect && (
                        <span title="Has side effects — asks for approval by default">
                          <ShieldAlert className="size-3 text-amber-400" />
                        </span>
                      )}
                      {!t.ready && <span className="text-[10.5px] text-amber-300">needs keys</span>}
                    </span>
                    <span className="line-clamp-2 text-[11.5px] leading-snug text-ink-3">{t.description}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export function AgentForm({ value, onChange, showTask, task, onTask }: { value: AgentConfig; onChange: (v: AgentConfig) => void; showTask?: boolean; task?: string; onTask?: (t: string) => void }) {
  const [tab, setTab] = useState<'profile' | 'tools' | 'model' | 'task'>('profile');
  const [assisting, setAssisting] = useState(false);
  const [goal, setGoal] = useState('');
  const toast = useStore((s) => s.toast);
  const settings = useStore((s) => s.settings);
  const onClaude = settings?.providers.find((p) => p.id === (value.model?.provider || settings.defaultModel.provider))?.kind === 'claude-cli';
  const set = <K extends keyof AgentConfig>(k: K, v: AgentConfig[K]) => onChange({ ...value, [k]: v });

  async function assist() {
    setAssisting(true);
    try {
      const r = await api<Partial<AgentConfig>>('/assist/agent', { body: { goal: goal || `${value.name}: ${value.role}`, current: value } });
      onChange({ ...value, ...Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined && v !== '')), tools: Array.from(new Set([...(value.tools ?? []), ...(r.tools ?? [])])) });
      toast('Instructions written', 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setAssisting(false);
    }
  }

  const tabs: { id: typeof tab; label: string }[] = [
    { id: 'profile', label: 'Profile' },
    { id: 'tools', label: `Tools${value.tools.length + (value.skills?.length ?? 0) ? ` · ${value.tools.length + (value.skills?.length ?? 0)}` : ''}` },
    { id: 'model', label: 'Model' },
  ];
  if (showTask) tabs.push({ id: 'task', label: 'Task' });

  return (
    <div className="space-y-4">
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'profile' && (
        <div className="space-y-4">
          <div className="flex gap-3">
            <Field label="Icon">
              <EmojiPicker value={value.emoji} color={value.color} onChange={(emoji) => set('emoji', emoji)} />
            </Field>
            <div className="flex-1">
              <Field label="Name">
                <Input value={value.name} onChange={(e) => set('name', e.target.value)} />
              </Field>
            </div>
          </div>
          <Field label="Role" hint="One line: what this agent is.">
            <Input value={value.role} onChange={(e) => set('role', e.target.value)} placeholder="e.g. short-form video editor" />
          </Field>
          <Field label="Color">
            <div className="flex flex-wrap gap-1.5">
              {COLORS.map((c) => (
                <button key={c} onClick={() => set('color', c)} className={cx('size-6 rounded-full border-2 transition-transform hover:scale-110', value.color === c ? 'border-white' : 'border-transparent')} style={{ background: c }} />
              ))}
            </div>
          </Field>
          <Field
            label="Instructions"
            hint="What it does, step by step, quality bar and output format. Agents can't see each other's instructions."
          >
            <Textarea autoGrow rows={8} className="font-mono text-[12px]" value={value.instructions} onChange={(e) => set('instructions', e.target.value)} />
          </Field>
          <div className="rounded-xl border border-accent/25 bg-accent/[0.06] p-3">
            <div className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-violet-200">
              <Sparkles className="size-3.5" /> Write it for me
            </div>
            <div className="flex gap-2">
              <Input placeholder="Describe the goal, e.g. 'turns podcasts into 5 viral clips'" value={goal} onChange={(e) => setGoal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && assist()} />
              <Button variant="primary" loading={assisting} onClick={assist}>
                Generate
              </Button>
            </div>
          </div>
        </div>
      )}
      {tab === 'tools' && (
        <div className="space-y-5">
          <SkillPicker value={value.skills ?? []} onChange={(v) => set('skills', v)} shell={!!value.shell} onShell={(v) => set('shell', v)} onClaude={onClaude} />
          <ToolPicker value={value.tools} onChange={(t) => set('tools', t)} />
        </div>
      )}
      {tab === 'model' && (
        <div className="space-y-4">
          <Field label="Model" hint="Leave on Default to follow Settings. Mix models: cheap/local for drafts, strong for leads.">
            <ModelPicker value={value.model} onChange={(m) => set('model', m)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`Creativity · ${value.temperature.toFixed(1)}`}>
              <input type="range" min={0} max={1.2} step={0.1} value={value.temperature} onChange={(e) => set('temperature', +e.target.value)} className="w-full accent-violet-500" />
            </Field>
            <Field label="Max tool steps">
              <Input type="number" min={1} max={50} value={value.maxSteps} onChange={(e) => set('maxSteps', Math.max(1, +e.target.value || 1))} />
            </Field>
          </div>
          <Field label="Ask me before…" hint="Side-effect tools post, send, or spend. 'Never' lets the agent act alone.">
            <Select value={value.approval} onChange={(e) => set('approval', e.target.value as AgentConfig['approval'])}>
              <option value="side-effects">…any side-effect tool (recommended)</option>
              <option value="always">…every tool call</option>
              <option value="never">Never ask</option>
            </Select>
          </Field>
          <Field label="Output format">
            <Select value={value.outputFormat} onChange={(e) => set('outputFormat', e.target.value as AgentConfig['outputFormat'])}>
              <option value="markdown">Markdown</option>
              <option value="text">Plain text</option>
              <option value="json">JSON</option>
            </Select>
          </Field>
        </div>
      )}
      {tab === 'task' && (
        <Field
          label="Task template"
          hint={
            <>
              What this agent receives. Variables: <code>{'{{input}}'}</code> (upstream output), <code>{'{{trigger}}'}</code> (run input), <code>{'{{node.Label}}'}</code>, <code>{'{{date}}'}</code>. Empty = just <code>{'{{input}}'}</code>.
            </>
          }
        >
          <Textarea autoGrow rows={6} className="font-mono text-[12px]" value={task ?? ''} placeholder="{{input}}" onChange={(e) => onTask?.(e.target.value)} />
        </Field>
      )}
    </div>
  );
}

function EmojiPicker({ value, color, onChange }: { value: string; color: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className="grid size-9 place-items-center rounded-lg border border-line text-[18px] hover:border-line-2" style={{ background: `${color}22` }}>
        {value || '🤖'}
      </button>
      {open && (
        <div className="absolute left-0 top-11 z-20 grid w-[220px] grid-cols-6 gap-1 rounded-xl border border-line-2 bg-panel-3 p-2 shadow-2xl">
          {EMOJIS.map((e) => (
            <button
              key={e}
              onClick={() => {
                onChange(e);
                setOpen(false);
              }}
              className="grid size-8 place-items-center rounded-md text-[17px] hover:bg-white/10"
            >
              {e}
            </button>
          ))}
          <input className="col-span-6 mt-1 rounded-md bg-black/30 px-2 py-1 text-[12px]" placeholder="or type/paste one" onChange={(e) => e.target.value && onChange(e.target.value)} />
        </div>
      )}
    </div>
  );
}
