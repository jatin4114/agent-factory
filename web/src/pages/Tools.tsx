import { Brain, CheckCircle2, ChevronDown, Code2, FlaskConical, Plug, Plus, RefreshCw, ShieldAlert, Trash2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CustomTool, McpServer, PluginInfo, ToolInfo } from '../../../shared/types';
import { api } from '../api';
import { useStore } from '../store';
import { SkillsManager } from '../components/Skills';
import { useRoute } from '../router';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Tabs, Textarea, Toggle, cx } from '../ui';

export default function Tools() {
  type T = 'plugins' | 'skills' | 'custom' | 'mcp' | 'memory';
  const { query } = useRoute();
  const [tab, setTab] = useState<T>((query.get('tab') as T) || 'plugins');
  return (
    <div>
      <PageHeader title="Tools & plugins" subtitle="Everything your agents can do. Built-in plugins, Claude Code skills, your own JavaScript tools, and any MCP server." />
      <Tabs
        className="mb-6 max-w-2xl"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'plugins', label: 'Plugins' },
          { id: 'skills', label: 'Skills' },
          { id: 'custom', label: 'Custom tools' },
          { id: 'mcp', label: 'MCP servers' },
          { id: 'memory', label: 'Memory' },
        ]}
      />
      {tab === 'plugins' && <Plugins />}
      {tab === 'skills' && <SkillsManager />}
      {tab === 'custom' && <CustomTools />}
      {tab === 'mcp' && <McpServers />}
      {tab === 'memory' && <Memory />}
    </div>
  );
}

function Plugins() {
  const { plugins, tools, settings, saveSettings, toast } = useStore();
  const [open, setOpen] = useState<string | null>('web');
  const [creds, setCreds] = useState<Record<string, string>>(settings?.credentials ?? {});
  const [testing, setTesting] = useState<ToolInfo | null>(null);
  const builtin = plugins.filter((p) => !p.id.startsWith('mcp:') && p.id !== 'custom');

  async function saveCreds(p: PluginInfo) {
    if (!settings) return;
    await saveSettings({ ...settings, credentials: { ...settings.credentials, ...Object.fromEntries(p.credentials.map((c) => [c.key, creds[c.key] ?? ''])) } });
    toast(`${p.name} credentials saved locally`, 'ok');
  }

  return (
    <div className="space-y-3">
      {builtin.map((p) => {
        const pt = tools.filter((t) => t.plugin === p.id);
        const ready = pt.filter((t) => t.ready).length;
        const isOpen = open === p.id;
        return (
          <Card key={p.id}>
            <button className="flex w-full items-center gap-3 p-4 text-left" onClick={() => setOpen(isOpen ? null : p.id)}>
              <div className="flex-1">
                <div className="flex items-center gap-2 font-semibold">
                  {p.name}
                  <Badge tone={ready === pt.length ? 'green' : 'amber'}>
                    {ready}/{pt.length} ready
                  </Badge>
                </div>
                <div className="text-[12.5px] text-ink-3">{p.description}</div>
              </div>
              <ChevronDown className={cx('size-4 text-ink-3 transition-transform', isOpen && 'rotate-180')} />
            </button>
            {isOpen && (
              <div className="grid gap-6 border-t border-line p-4 lg:grid-cols-[1.2fr_1fr]">
                <div className="space-y-1.5">
                  {p.docs && <div className="mb-3 rounded-lg bg-white/[0.03] p-3 text-[12px] leading-relaxed text-ink-3">{p.docs}</div>}
                  {pt.map((t) => (
                    <div key={t.name} className="flex items-start gap-2.5 rounded-lg border border-line px-3 py-2">
                      {t.ready ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-400" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-amber-400" />}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <code className="text-[12.5px]">{t.name}</code>
                          {t.sideEffect && (
                            <span title="Side effect: asks for approval by default">
                              <ShieldAlert className="size-3.5 text-amber-400" />
                            </span>
                          )}
                        </div>
                        <div className="text-[12px] text-ink-3">{t.description}</div>
                        {!t.ready && <div className="mt-0.5 text-[11.5px] text-amber-300">Needs {t.missing.join(', ')}</div>}
                      </div>
                      {!t.sideEffect && (
                        <Button size="sm" variant="ghost" icon={<FlaskConical className="size-3.5" />} onClick={() => setTesting(t)}>
                          Test
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
                {p.credentials.length > 0 && (
                  <div className="space-y-3">
                    <div className="text-[12px] font-semibold uppercase tracking-wider text-ink-3">Credentials · stored only on this PC</div>
                    {p.credentials.map((c) => (
                      <Field key={c.key} label={c.label} hint={c.help}>
                        <Input type={c.secret ? 'password' : 'text'} autoComplete="off" value={creds[c.key] ?? ''} placeholder={c.key} onChange={(e) => setCreds({ ...creds, [c.key]: e.target.value })} />
                      </Field>
                    ))}
                    <Button variant="primary" onClick={() => saveCreds(p)}>
                      Save
                    </Button>
                  </div>
                )}
              </div>
            )}
          </Card>
        );
      })}
      <ToolTester tool={testing} onClose={() => setTesting(null)} />
    </div>
  );
}

function ToolTester({ tool, onClose }: { tool: ToolInfo | null; onClose: () => void }) {
  const [args, setArgs] = useState('{}');
  const [out, setOut] = useState<{ ok: boolean; ms: number; result: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!tool) return;
    const props = (tool.parameters as { properties?: Record<string, { type: string }> }).properties ?? {};
    setArgs(JSON.stringify(Object.fromEntries(Object.entries(props).map(([k, v]) => [k, v.type === 'number' ? 3 : v.type === 'array' ? [] : ''])), null, 2));
    setOut(null);
  }, [tool]);
  return (
    <Modal open={!!tool} onClose={onClose} title={<>Test <code>{tool?.name}</code></>} wide>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Textarea rows={10} className="font-mono text-[12px]" value={args} onChange={(e) => setArgs(e.target.value)} />
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                setOut(await api('/tools/test', { body: { name: tool!.name, args: JSON.parse(args) } }));
              } catch (e) {
                setOut({ ok: false, ms: 0, result: (e as Error).message });
              } finally {
                setBusy(false);
              }
            }}
          >
            Run tool
          </Button>
        </div>
        <pre className={cx('max-h-[420px] overflow-auto whitespace-pre-wrap rounded-lg border p-3 font-mono text-[11.5px]', out?.ok === false ? 'border-rose-500/30 text-rose-300' : 'border-line text-ink-2')}>
          {out ? `${out.ok ? '✓' : '✗'} ${out.ms}ms\n\n${out.result}` : 'Result appears here'}
        </pre>
      </div>
    </Modal>
  );
}

const SAMPLE_CODE = `// args: the arguments the agent passed (matches your schema)
// ctx: fetch, readFile(path), writeFile(path, text), cred(KEY), log(msg)
const res = await ctx.fetch('https://api.github.com/repos/' + args.repo);
const j = await res.json();
return { stars: j.stargazers_count, forks: j.forks_count, description: j.description };`;
const SAMPLE_PARAMS = `{
  "type": "object",
  "properties": {
    "repo": { "type": "string", "description": "owner/name" }
  },
  "required": ["repo"]
}`;

function CustomTools() {
  const { toast, loadMeta } = useStore();
  const [list, setList] = useState<CustomTool[]>([]);
  const [edit, setEdit] = useState<Partial<CustomTool> | null>(null);
  const load = () => api<CustomTool[]>('/custom-tools').then(setList);
  useEffect(() => {
    void load();
  }, []);
  async function save() {
    try {
      await api('/custom-tools', { body: edit });
      await load();
      await loadMeta();
      setEdit(null);
      toast('Tool saved — add it to any agent', 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-ink-3">Write a JavaScript function once; every agent can use it.</div>
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit({ name: 'github_repo_stats', description: 'Get stars and forks of a GitHub repo', parameters: SAMPLE_PARAMS, code: SAMPLE_CODE, sideEffect: false })}>
          New tool
        </Button>
      </div>
      {list.map((t) => (
        <Card key={t.id} className="flex items-center gap-3 p-4" onClick={() => setEdit(t)}>
          <Code2 className="size-4 text-ink-3" />
          <div className="flex-1">
            <code className="font-semibold">{t.name}</code>
            <div className="text-[12.5px] text-ink-3">{t.description}</div>
          </div>
          {t.sideEffect && <Badge tone="amber">side effect</Badge>}
          <button
            className="rounded p-1 text-ink-3 hover:text-rose-300"
            onClick={async (e) => {
              e.stopPropagation();
              await api(`/custom-tools/${t.id}`, { method: 'DELETE' });
              await load();
              await loadMeta();
            }}
          >
            <Trash2 className="size-4" />
          </button>
        </Card>
      ))}
      {!list.length && <div className="rounded-xl border border-dashed border-line-2 p-8 text-center text-ink-3">No custom tools yet.</div>}
      <Modal open={!!edit} onClose={() => setEdit(null)} title="Custom tool" wide footer={<Button variant="primary" onClick={save}>Save tool</Button>}>
        {edit && (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-3">
              <Field label="Name" hint="snake_case, what the agent calls">
                <Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
              </Field>
              <Field label="Description" hint="Tell the model when to use it">
                <Textarea rows={3} value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
              </Field>
              <Field label="Parameters (JSON schema)">
                <Textarea rows={9} className="font-mono text-[12px]" value={edit.parameters ?? ''} onChange={(e) => setEdit({ ...edit, parameters: e.target.value })} />
              </Field>
              <Toggle checked={!!edit.sideEffect} onChange={(v) => setEdit({ ...edit, sideEffect: v })} label="Has side effects (ask before running)" />
            </div>
            <Field label="Code — body of async (args, ctx) => { … }">
              <Textarea rows={22} spellCheck={false} className="font-mono text-[12px]" value={edit.code ?? ''} onChange={(e) => setEdit({ ...edit, code: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}

const MCP_EXAMPLES: { name: string; server: Partial<McpServer> }[] = [
  { name: 'Filesystem', server: { name: 'filesystem', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:/Users'] } },
  { name: 'Playwright browser', server: { name: 'playwright', transport: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest'] } },
  { name: 'Remote (HTTP)', server: { name: 'remote', transport: 'http', url: 'https://example.com/mcp' } },
];

function McpServers() {
  const { settings, saveSettings, mcp, toast, loadMeta } = useStore();
  const [edit, setEdit] = useState<McpServer | null>(null);
  const [busy, setBusy] = useState(false);
  if (!settings) return null;
  const servers = settings.mcpServers;
  async function save(list: McpServer[]) {
    setBusy(true);
    try {
      await saveSettings({ ...settings!, mcpServers: list });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 text-ink-3">Plug in any MCP server (Postiz, Ayrshare, Notion, GitHub, browsers…). Its tools appear in every agent's tool picker.</div>
        <Button
          variant="ghost"
          icon={<RefreshCw className={cx('size-4', busy && 'animate-spin')} />}
          onClick={async () => {
            setBusy(true);
            await api('/mcp/refresh', { body: {} });
            await loadMeta();
            setBusy(false);
          }}
        >
          Reconnect
        </Button>
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit({ id: Math.random().toString(36).slice(2, 8), name: '', enabled: true, transport: 'stdio', command: 'npx', args: [] })}>
          Add server
        </Button>
      </div>
      {servers.map((s) => {
        const st = mcp.find((m) => m.id === s.id);
        return (
          <Card key={s.id} className="flex items-center gap-3 p-4" onClick={() => setEdit(s)}>
            <Plug className="size-4 text-ink-3" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{s.name}</div>
              <div className="truncate font-mono text-[11.5px] text-ink-3">{s.transport === 'http' ? s.url : `${s.command} ${(s.args ?? []).join(' ')}`}</div>
              {st?.error && <div className="mt-1 text-[12px] text-rose-300">{st.error}</div>}
            </div>
            {!s.enabled ? <Badge>off</Badge> : st?.connected ? <Badge tone="green">{st.tools} tools</Badge> : <Badge tone="red">not connected</Badge>}
          </Card>
        );
      })}
      {!servers.length && <div className="rounded-xl border border-dashed border-line-2 p-8 text-center text-ink-3">No MCP servers yet.</div>}
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title="MCP server"
        footer={
          <>
            {edit && servers.some((s) => s.id === edit.id) && (
              <Button variant="danger" className="mr-auto" onClick={() => (save(servers.filter((s) => s.id !== edit.id)), setEdit(null))}>
                Remove
              </Button>
            )}
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                if (!edit?.name) return toast('Give it a name', 'err');
                await save(servers.some((s) => s.id === edit.id) ? servers.map((s) => (s.id === edit.id ? edit : s)) : [...servers, edit]);
                setEdit(null);
                toast('Saved — connecting…', 'ok');
              }}
            >
              Save & connect
            </Button>
          </>
        }
      >
        {edit && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {MCP_EXAMPLES.map((ex) => (
                <button key={ex.name} className="rounded-md bg-white/[0.06] px-2 py-1 text-[11.5px] hover:bg-white/10" onClick={() => setEdit({ ...edit, ...ex.server } as McpServer)}>
                  {ex.name}
                </button>
              ))}
            </div>
            <Field label="Name">
              <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Field label="Transport">
              <Select value={edit.transport} onChange={(e) => setEdit({ ...edit, transport: e.target.value as McpServer['transport'] })}>
                <option value="stdio">Local command (stdio)</option>
                <option value="http">Remote URL (streamable HTTP)</option>
              </Select>
            </Field>
            {edit.transport === 'stdio' ? (
              <>
                <Field label="Command">
                  <Input className="font-mono" value={edit.command ?? ''} onChange={(e) => setEdit({ ...edit, command: e.target.value })} />
                </Field>
                <Field label="Arguments" hint="One per line">
                  <Textarea rows={3} className="font-mono text-[12px]" value={(edit.args ?? []).join('\n')} onChange={(e) => setEdit({ ...edit, args: e.target.value.split('\n').filter(Boolean) })} />
                </Field>
                <Field label="Environment" hint="KEY=value per line (API keys for the server)">
                  <Textarea rows={3} className="font-mono text-[12px]" value={Object.entries(edit.env ?? {}).map(([k, v]) => `${k}=${v}`).join('\n')} onChange={(e) => setEdit({ ...edit, env: Object.fromEntries(e.target.value.split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])) })} />
                </Field>
              </>
            ) : (
              <>
                <Field label="URL">
                  <Input className="font-mono" value={edit.url ?? ''} onChange={(e) => setEdit({ ...edit, url: e.target.value })} />
                </Field>
                <Field label="Headers" hint="Header: value per line (e.g. Authorization: Bearer …)">
                  <Textarea rows={3} className="font-mono text-[12px]" value={Object.entries(edit.headers ?? {}).map(([k, v]) => `${k}: ${v}`).join('\n')} onChange={(e) => setEdit({ ...edit, headers: Object.fromEntries(e.target.value.split('\n').filter((l) => l.includes(':')).map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()])) })} />
                </Field>
              </>
            )}
            <Toggle checked={edit.enabled} onChange={(v) => setEdit({ ...edit, enabled: v })} label="Enabled" />
          </div>
        )}
      </Modal>
    </div>
  );
}

function Memory() {
  const toast = useStore((s) => s.toast);
  const [mem, setMem] = useState<Record<string, { value: string; at: number }>>({});
  const [key, setKey] = useState('');
  useEffect(() => {
    void api<Record<string, { value: string; at: number }>>('/memory').then(setMem);
  }, []);
  const save = async (m: typeof mem) => {
    setMem(m);
    await api('/memory', { method: 'PUT', body: m });
  };
  return (
    <div className="space-y-3">
      <Card className="flex items-start gap-3 border-violet-500/25 bg-violet-500/[0.05] p-4">
        <Brain className="mt-0.5 size-5 text-violet-300" />
        <div className="text-[12.5px] text-ink-2">
          Shared long-term memory. Writers read <code>brand_voice</code> and <code>audience</code> before writing — fill those in to make every post sound like you. Agents with the <code>remember</code> tool add notes here.
        </div>
      </Card>
      <div className="flex gap-2">
        <Input placeholder="New key, e.g. brand_voice" value={key} onChange={(e) => setKey(e.target.value)} />
        <Button
          onClick={() => {
            const k = key.trim().toLowerCase().replace(/\s+/g, '_');
            if (!k) return;
            void save({ [k]: { value: '', at: Date.now() }, ...mem });
            setKey('');
          }}
        >
          Add
        </Button>
        {!mem.brand_voice && (
          <Button variant="outline" onClick={() => save({ brand_voice: { value: 'Practical, friendly, no hype. Short sentences. Show real examples and numbers. I build in public and share what works.', at: Date.now() }, audience: { value: 'Indie hackers, creators and developers who want to automate their work with AI.', at: Date.now() }, ...mem })}>
            Add voice + audience
          </Button>
        )}
      </div>
      {Object.entries(mem).map(([k, v]) => (
        <Card key={k} className="p-4">
          <div className="mb-2 flex items-center justify-between">
            <code className="font-semibold">{k}</code>
            <button
              className="text-ink-3 hover:text-rose-300"
              onClick={() => {
                const m = { ...mem };
                delete m[k];
                void save(m);
              }}
            >
              <Trash2 className="size-4" />
            </button>
          </div>
          <Textarea autoGrow rows={2} value={v.value} onChange={(e) => setMem({ ...mem, [k]: { value: e.target.value, at: Date.now() } })} onBlur={() => save(mem).then(() => toast('Memory saved', 'ok'))} />
        </Card>
      ))}
    </div>
  );
}
