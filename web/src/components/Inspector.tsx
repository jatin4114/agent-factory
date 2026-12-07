import { BookmarkSimple, Copy, Crown, Books, FileText, Plus, Trash, LinkBreak, X } from '@phosphor-icons/react';
import { Glyph } from './Glyph';
import { useEffect, useMemo, useState } from 'react';
import type { AgentConfig, AgentDef, NodeData, RouteDef, Run } from '../../../shared/types';
import { DEFAULT_AGENT } from '../../../shared/types';
import { api } from '../api';
import { useStore } from '../store';
import { Badge, Button, Field, Input, Select, Tabs, Textarea, Toggle } from '../ui';
import { AgentForm, ModelPicker } from './AgentForm';
import { NODE_META, type FNode } from './nodes';
import { NodeRunDetail } from './RunView';

const CRON_PRESETS = [
  { label: 'Every day 9:00', cron: '0 9 * * *' },
  { label: 'Weekdays 9:00', cron: '0 9 * * 1-5' },
  { label: 'Twice a day', cron: '0 9,18 * * *' },
  { label: 'Every hour', cron: '0 * * * *' },
  { label: 'Mondays 8:00', cron: '0 8 * * 1' },
];

export function Inspector({
  node,
  workers,
  run,
  onChange,
  onDelete,
  onDuplicate,
  onClose,
}: {
  node: FNode;
  workers: FNode[];
  run?: Run;
  onChange: (data: NodeData) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onClose: () => void;
}) {
  const st = run?.nodes[node.id];
  const [tab, setTab] = useState<'config' | 'run'>(st && st.status !== 'pending' ? 'run' : 'config');
  const meta = NODE_META[node.type!];
  const d = node.data;
  const set = (patch: Partial<NodeData>) => onChange({ ...d, ...patch });

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
        <div className="grid size-8 place-items-center rounded-lg ring-1 ring-inset [&_svg]:size-[18px]" style={{ background: `${d.agent?.color ?? meta.color}1f`, color: d.agent?.color ?? meta.color, ['--tw-ring-color' as string]: `${d.agent?.color ?? meta.color}33` }}>
          {d.agent ? <Glyph name={d.agent.emoji} fallback={node.type === 'supervisor' ? 'Crown' : 'Robot'} /> : meta.icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{d.label}</div>
          <div className="text-[11px] text-ink-3">{meta.label}</div>
        </div>
        <Button variant="ghost" size="icon" title="Duplicate (Ctrl+D)" onClick={onDuplicate}>
          <Copy className="size-4" />
        </Button>
        <Button variant="ghost" size="icon" title="Delete (Del)" onClick={onDelete}>
          <Trash className="size-4" />
        </Button>
        <Button variant="ghost" size="icon" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>
      {st && (
        <div className="px-4 pt-3">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'config', label: 'Configure' },
              { id: 'run', label: `Last run · ${st.status}` },
            ]}
          />
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {tab === 'run' && st ? (
          <NodeRunDetail st={st} runId={run?.id} nodeId={node.id} />
        ) : (
          <div className="space-y-4">
            {node.type !== 'agent' && node.type !== 'supervisor' && (
              <Field label="Label">
                <Input value={d.label} onChange={(e) => set({ label: e.target.value })} />
              </Field>
            )}
            {node.type === 'trigger' && <TriggerForm d={d} set={set} />}
            {(node.type === 'agent' || node.type === 'supervisor') &&
              (d.agentFile ? <AgentFileForm d={d} set={set} /> : <AgentNodeForm d={d} set={set} isLead={node.type === 'supervisor'} workers={workers} />)}
            {node.type === 'approval' && d.pickOutputs && (
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3 text-[12px] text-amber-100/90">
                This step shows you a tick-list of what to make (posts, slides, clips…). Agents whose outputs are not ticked are skipped.
              </div>
            )}
            {node.type === 'router' && <RouterForm d={d} set={set} />}
            {node.type === 'approval' && (
              <Field label="Message to you" hint="Shown in Approvals. You can edit the content before approving; the edited text flows on.">
                <Textarea rows={3} value={d.message ?? ''} onChange={(e) => set({ message: e.target.value })} />
              </Field>
            )}
            {node.type === 'tool' && <ToolForm d={d} set={set} />}
            {node.type === 'output' && (
              <Field label="Save to file (optional)" hint={<>Workspace path. <code>{'{stamp}'}</code> = date-time. Leave empty to keep it only in run history.</>}>
                <Input value={d.saveTo ?? ''} placeholder="outputs/result-{stamp}.md" onChange={(e) => set({ saveTo: e.target.value })} />
              </Field>
            )}
            {node.type === 'note' && (
              <Field label="Note">
                <Textarea autoGrow rows={6} value={d.text ?? ''} onChange={(e) => set({ text: e.target.value })} />
              </Field>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function TriggerForm({ d, set }: { d: NodeData; set: (p: Partial<NodeData>) => void }) {
  return (
    <>
      <Field label="Starts">
        <Tabs
          value={d.mode ?? 'manual'}
          onChange={(m) => set({ mode: m })}
          tabs={[
            { id: 'manual', label: 'When I click Run' },
            { id: 'schedule', label: 'On a schedule' },
            { id: 'watch', label: 'When a file arrives' },
          ]}
        />
      </Field>
      {d.mode === 'watch' && (
        <div className="space-y-3 rounded-xl border border-line bg-black/20 p-3">
          <Field label="Folder to watch" hint="Inside workspace/. Point your screen recorder's or phone sync's export folder here.">
            <Input className="font-mono" value={d.watchFolder ?? 'inbox'} onChange={(e) => set({ watchFolder: e.target.value })} />
          </Field>
          <Field label="File types" hint="Comma-separated. Empty = any file.">
            <Input className="font-mono" placeholder="mp4, mov" value={d.watchTypes ?? ''} onChange={(e) => set({ watchTypes: e.target.value })} />
          </Field>
          <div className="text-[11.5px] text-ink-3">
            Each new file starts one run once it has finished copying. Write <code>{'{{file}}'}</code> in the input below to place its path; otherwise it's added at the end. Runs while the app is open.
          </div>
          <Toggle checked={!!d.watchEnabled} onChange={(v) => set({ watchEnabled: v })} label={d.watchEnabled ? 'Watching' : 'Not watching'} />
        </div>
      )}
      {d.mode === 'schedule' && (
        <div className="space-y-3 rounded-xl border border-line bg-black/20 p-3">
          <Field label="Cron" hint="min hour day month weekday · runs while the app is open on this PC">
            <Input className="font-mono" value={d.cron ?? ''} onChange={(e) => set({ cron: e.target.value })} />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {CRON_PRESETS.map((p) => (
              <button key={p.cron} onClick={() => set({ cron: p.cron })} className="rounded-md bg-white/[0.06] px-2 py-1 text-[11.5px] text-ink-2 hover:bg-white/10">
                {p.label}
              </button>
            ))}
          </div>
          <Toggle checked={!!d.scheduleEnabled} onChange={(v) => set({ scheduleEnabled: v })} label={d.scheduleEnabled ? 'Schedule is ON' : 'Schedule is off'} />
        </div>
      )}
      <Field label={d.mode === 'schedule' ? 'Input for scheduled runs' : d.mode === 'watch' ? 'Input for each new file' : 'Default input'} hint="Pre-filled when you click Run. Agents get it as {{input}} / {{trigger}}.">
        <Textarea autoGrow rows={4} value={d.defaultInput ?? ''} onChange={(e) => set({ defaultInput: e.target.value })} />
      </Field>
      <Field label="Input hint">
        <Input value={d.inputHint ?? ''} placeholder="What should you type when running?" onChange={(e) => set({ inputHint: e.target.value })} />
      </Field>
    </>
  );
}

function AgentNodeForm({ d, set, isLead, workers }: { d: NodeData; set: (p: Partial<NodeData>) => void; isLead: boolean; workers: FNode[] }) {
  const agents = useStore((s) => s.agents);
  const loadAgents = useStore((s) => s.loadAgents);
  const toast = useStore((s) => s.toast);
  const cfg: AgentConfig = { ...DEFAULT_AGENT, ...(d.agent ?? {}) };
  const linked = agents.find((a) => a.id === d.agentId);

  async function saveToLibrary() {
    const body: Partial<AgentDef> = { ...cfg, id: d.agentId };
    const saved = await api<AgentDef>('/agents', { body });
    await loadAgents();
    set({ agentId: saved.id });
    toast(linked ? `Updated "${saved.name}" in your library` : `Saved "${saved.name}" to your library`, 'ok');
  }

  return (
    <>
      <div className="flex items-center gap-2">
        {linked ? (
          <Badge tone="violet">
            <Books className="size-3" /> Library: {linked.name}
          </Badge>
        ) : (
          <Badge>Local to this team</Badge>
        )}
        <div className="ml-auto flex gap-1">
          {linked && (
            <Button size="sm" variant="ghost" title="Unlink from library" onClick={() => set({ agentId: undefined })}>
              <LinkBreak className="size-3.5" />
            </Button>
          )}
          <Button size="sm" variant="ghost" icon={<BookmarkSimple className="size-3.5" />} onClick={saveToLibrary}>
            {linked ? 'Update library' : 'Save to library'}
          </Button>
        </div>
      </div>
      {isLead && (
        <div className="rounded-xl border border-accent/25 bg-accent/[0.06] p-3 text-[12px] text-accent-2/90">
          <div className="mb-1 flex items-center gap-1.5 font-medium">
            <Crown className="size-3.5" /> Team lead
          </div>
          Drag from the <b>team</b> handle (bottom) to agents to make them workers. The lead plans, delegates, reviews and delivers.
          <div className="mt-2 flex flex-wrap gap-1">
            {workers.length ? workers.map((w) => <Badge key={w.id} tone="accent"><Glyph name={w.data.agent?.emoji} className="size-3" /> {w.data.label}</Badge>) : <span className="text-accent-2/60">No workers connected yet.</span>}
          </div>
        </div>
      )}
      <Field label="Node label">
        <Input value={d.label} onChange={(e) => set({ label: e.target.value })} />
      </Field>
      {agents.length > 0 && !linked && (
        <Field label="Load from library">
          <Select
            value=""
            onChange={(e) => {
              const a = agents.find((x) => x.id === e.target.value);
              if (a) {
                const { id, createdAt: _c, updatedAt: _u, description: _d, ...rest } = a;
                set({ agent: rest, agentId: id, label: a.name });
              }
            }}
          >
            <option value="">Choose an agent…</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} — {a.role}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <AgentForm
        value={cfg}
        onChange={(agent) => set({ agent, label: d.label === cfg.name ? agent.name : d.label })}
        showTask
        task={d.prompt}
        onTask={(prompt) => set({ prompt })}
      />
    </>
  );
}

interface TeamFile {
  path: string;
  abs: string;
  text: string;
  parsed: { label: string; cfg: Partial<AgentConfig>; runsFor: string[]; summary: string };
}

/** An agent written as a plain-English file: show the file and save edits straight to it. */
function AgentFileForm({ d, set }: { d: NodeData; set: (p: Partial<NodeData>) => void }) {
  const toast = useStore((s) => s.toast);
  const [file, setFile] = useState<TeamFile | null>(null);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setErr('');
    api<TeamFile>(`/team-file?path=${encodeURIComponent(d.agentFile!)}`)
      .then((f) => live && (setFile(f), setText(f.text)))
      .catch((e) => live && setErr((e as Error).message));
    return () => {
      live = false;
    };
  }, [d.agentFile]);

  async function save() {
    setBusy(true);
    try {
      const f = await api<TeamFile>('/team-file', { method: 'PUT', body: { path: d.agentFile, text } });
      setFile(f);
      // Mirror the file on the canvas card; the run itself always reads the file.
      set({ agent: { ...DEFAULT_AGENT, ...(d.agent ?? {}), ...f.parsed.cfg, name: f.parsed.cfg.name ?? d.label }, runsFor: f.parsed.runsFor });
      toast('Saved. The next run uses it.', 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  }

  const cfg = file?.parsed.cfg;
  const dirty = file && text !== file.text;
  return (
    <>
      <div className="rounded-xl border border-violet-400/25 bg-violet-500/[0.06] p-3 text-[12px] text-violet-100/90">
        <div className="mb-1 flex items-center gap-1.5 font-medium">
          <FileText className="size-3.5" /> Defined in a file
        </div>
        Edit it here or in any editor. The top lines are settings; <b>## Instructions</b> is what the agent is told; <b>## Task</b> is the message it gets each run. Saved changes apply to the next run.
        <div className="mt-1.5 break-all font-mono text-[11px] text-violet-200/70">{file?.abs ?? d.agentFile}</div>
      </div>
      {err && <div className="text-[12px] text-rose-300">{err}</div>}
      {cfg && (
        <div className="flex flex-wrap gap-1">
          <Badge tone="violet">model: {cfg.model?.model ?? 'default'}</Badge>
          {(cfg.tools ?? []).map((t) => (
            <Badge key={t}>{t}</Badge>
          ))}
          {(cfg.skills ?? []).map((s) => (
            <Badge key={s} tone="accent">
              skill: {s}
            </Badge>
          ))}
          {file!.parsed.runsFor.length ? (
            <Badge tone="amber">runs for: {file!.parsed.runsFor.join(', ')}</Badge>
          ) : (
            <Badge tone="amber">always runs</Badge>
          )}
        </div>
      )}
      <Textarea autoGrow rows={18} className="font-mono text-[12px] leading-relaxed" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex items-center gap-2">
        <Button variant="primary" size="sm" loading={busy} disabled={!dirty} onClick={save}>
          Save file
        </Button>
        {dirty && (
          <Button variant="ghost" size="sm" onClick={() => setText(file!.text)}>
            Undo changes
          </Button>
        )}
      </div>
    </>
  );
}

function RouterForm({ d, set }: { d: NodeData; set: (p: Partial<NodeData>) => void }) {
  const routes = d.routes ?? [];
  const upd = (i: number, p: Partial<RouteDef>) => set({ routes: routes.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  return (
    <>
      <Field label="How it decides">
        <Tabs
          value={d.routerMode ?? 'llm'}
          onChange={(m) => set({ routerMode: m })}
          tabs={[
            { id: 'llm', label: 'AI judgment' },
            { id: 'keyword', label: 'Keywords' },
          ]}
        />
      </Field>
      {d.routerMode !== 'keyword' && (
        <Field label="Router model">
          <ModelPicker value={d.routerModel} onChange={(m) => set({ routerModel: m })} />
        </Field>
      )}
      <Field label="Routes" hint={d.routerMode === 'keyword' ? 'Comma-separated keywords; first match wins, last route is the fallback.' : 'Describe when each route applies. Each route gets its own output handle.'}>
        <div className="space-y-2">
          {routes.map((r, i) => (
            <div key={r.id} className="space-y-1.5 rounded-lg border border-line bg-black/20 p-2">
              <div className="flex gap-1.5">
                <Input value={r.label} placeholder="Route name" onChange={(e) => upd(i, { label: e.target.value })} />
                <Button variant="ghost" size="icon" onClick={() => set({ routes: routes.filter((_, j) => j !== i) })}>
                  <X className="size-4" />
                </Button>
              </div>
              <Input value={r.match} placeholder={d.routerMode === 'keyword' ? 'video, clip, reel' : 'When the input is about…'} onChange={(e) => upd(i, { match: e.target.value })} />
            </div>
          ))}
          <Button size="sm" variant="outline" icon={<Plus className="size-3.5" />} onClick={() => set({ routes: [...routes, { id: Math.random().toString(36).slice(2, 7), label: `Route ${routes.length + 1}`, match: '' }] })}>
            Add route
          </Button>
        </div>
      </Field>
    </>
  );
}

function ToolForm({ d, set }: { d: NodeData; set: (p: Partial<NodeData>) => void }) {
  const tools = useStore((s) => s.tools);
  const info = tools.find((t) => t.name === d.tool);
  const skeleton = useMemo(() => {
    if (!info) return '{}';
    const props = (info.parameters as { properties?: Record<string, { type?: string }> }).properties ?? {};
    const obj: Record<string, unknown> = {};
    let first = true;
    for (const [k, v] of Object.entries(props)) {
      obj[k] = v.type === 'string' && first ? '{{input}}' : v.type === 'number' ? 0 : v.type === 'boolean' ? false : v.type === 'array' ? [] : '';
      if (v.type === 'string') first = false;
    }
    return JSON.stringify(obj, null, 2);
  }, [info]);
  let jsonOk = true;
  try {
    JSON.parse((d.args ?? '{}').replace(/\{\{[^}]+\}\}/g, 'x'));
  } catch {
    jsonOk = false;
  }
  return (
    <>
      <Field label="Tool">
        <Select value={d.tool ?? ''} onChange={(e) => set({ tool: e.target.value, args: d.args && d.args !== '{}' ? d.args : undefined })}>
          <option value="">Choose a tool…</option>
          {tools.map((t) => (
            <option key={t.name} value={t.name}>
              {t.name} {t.sideEffect ? '⚠' : ''}
            </option>
          ))}
        </Select>
      </Field>
      {info && <div className="rounded-lg bg-white/[0.03] p-2.5 text-[12px] text-ink-3">{info.description}</div>}
      <Field
        label="Arguments (JSON)"
        right={
          info && (
            <button className="text-[11.5px] text-accent-2 hover:underline" onClick={() => set({ args: skeleton })}>
              Fill from schema
            </button>
          )
        }
        hint={<>Use <code>{'{{input}}'}</code> for the upstream output (safely escaped).{!jsonOk && <span className="text-rose-300"> Not valid JSON yet.</span>}</>}
      >
        <Textarea autoGrow rows={6} className="font-mono text-[12px]" value={d.args ?? ''} placeholder={skeleton} onChange={(e) => set({ args: e.target.value })} />
      </Field>
      {info?.sideEffect && <Toggle checked={d.confirm !== false} onChange={(v) => set({ confirm: v })} label="Ask me before running" />}
    </>
  );
}
