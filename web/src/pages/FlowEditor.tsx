import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type IsValidConnection,
} from '@xyflow/react';
import { ArrowLeft, Check, CaretDown, CaretUp, Coins, Flask, ClockCounterClockwise, SquaresFour, CircleNotch, Play, ArrowUUpRight, Sparkle, ArrowUUpLeft, MagicWand } from '@phosphor-icons/react';
import { Glyph, GlyphPicker } from '../components/Glyph';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { Flow, FlowEdge, FlowNode, NodeData, Run } from '../../../shared/types';
import { DEFAULT_AGENT } from '../../../shared/types';
import { autoLayout } from '../../../shared/layout';
import { api, timeAgo } from '../api';
import { ApprovalCard } from '../components/ApprovalCard';
import { Inspector } from '../components/Inspector';
import { EditorCtx, NODE_META, nodeTypes, type FNode } from '../components/nodes';
import { Palette, type PaletteItem } from '../components/Palette';
import { LiveFeed, RunHeader, RunOutput } from '../components/RunView';
import { go } from '../router';
import { useStore } from '../store';
import { useShallow } from 'zustand/react/shallow';
import { Button, Kbd, Modal, Select, StatusDot, Textarea, cx } from '../ui';

const nid = (t: string) => `${t}_${Math.random().toString(36).slice(2, 8)}`;
const serialize = (nodes: FNode[], edges: Edge[]) =>
  JSON.stringify({
    n: nodes.map((n) => ({ id: n.id, type: n.type, position: { x: Math.round(n.position.x), y: Math.round(n.position.y) }, data: n.data })),
    e: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null, targetHandle: e.targetHandle ?? null })),
  });

export default function FlowEditor({ id }: { id: string }) {
  return (
    <ReactFlowProvider>
      <Editor id={id} />
    </ReactFlowProvider>
  );
}

function Editor({ id }: { id: string }) {
  const rf = useReactFlow<FNode, Edge>();
  const toast = useStore((s) => s.toast);
  const tools = useStore((s) => s.tools);
  const settings = useStore((s) => s.settings);
  const loadRun = useStore((s) => s.loadRun);
  const [flow, setFlow] = useState<Flow | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<FNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty'>('saved');
  const [runOpen, setRunOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);

  const run = useStore((s) => (runId ? s.runs[runId] : undefined));
  const flowRuns = useStore(useShallow((s) => Object.values(s.runs).filter((r) => r.flowId === id).sort((a, b) => b.startedAt - a.startedAt)));
  const pendingForRun = useStore(useShallow((s) => s.approvals.filter((a) => a.status === 'pending' && a.runId === runId)));

  const lastSaved = useRef('');
  const history = useRef<string[]>([]);
  const future = useRef<string[]>([]);
  const restoring = useRef(false);
  const clipboard = useRef<{ nodes: FNode[]; edges: Edge[] } | null>(null);

  // ---------- load ----------
  useEffect(() => {
    api<Flow>(`/flows/${id}`)
      .then((f) => {
        setFlow(f);
        setNodes(f.nodes as FNode[]);
        setEdges(f.edges as Edge[]);
        lastSaved.current = serialize(f.nodes as FNode[], f.edges as Edge[]);
        history.current = [lastSaved.current];
        const latest = Object.values(useStore.getState().runs)
          .filter((r) => r.flowId === id)
          .sort((a, b) => b.startedAt - a.startedAt)[0];
        if (latest) void loadRun(latest.id).then(() => setRunId(latest.id));
        setTimeout(() => rf.fitView({ padding: 0.2, maxZoom: 1 }), 50);
      })
      .catch(() => {
        toast('Team not found', 'err');
        go('/flows');
      });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- autosave + history ----------
  const current = useMemo(() => serialize(nodes, edges), [nodes, edges]);
  useEffect(() => {
    if (!flow || current === lastSaved.current) return;
    setSaveState('dirty');
    const t = setTimeout(async () => {
      setSaveState('saving');
      const parsed = JSON.parse(current);
      try {
        await api(`/flows/${id}`, { method: 'PUT', body: { nodes: parsed.n, edges: parsed.e } });
        lastSaved.current = current;
        setSaveState('saved');
      } catch (e) {
        toast((e as Error).message, 'err');
        setSaveState('dirty');
      }
    }, 600);
    return () => clearTimeout(t);
  }, [current, flow, id, toast]);
  useEffect(() => {
    if (!flow) return;
    if (restoring.current) {
      restoring.current = false;
      return;
    }
    const t = setTimeout(() => {
      if (history.current[history.current.length - 1] !== current) {
        history.current.push(current);
        if (history.current.length > 80) history.current.shift();
        future.current = [];
      }
    }, 350);
    return () => clearTimeout(t);
  }, [current, flow]);

  const restore = (snap: string) => {
    const p = JSON.parse(snap);
    restoring.current = true;
    setNodes(p.n);
    setEdges(p.e);
  };
  const undo = () => {
    if (history.current.length < 2) return;
    future.current.push(history.current.pop()!);
    restore(history.current[history.current.length - 1]);
  };
  const redo = () => {
    const s = future.current.pop();
    if (!s) return;
    history.current.push(s);
    restore(s);
  };

  const saveMeta = async (patch: Partial<Flow>) => {
    if (!flow) return;
    setFlow({ ...flow, ...patch });
    await api(`/flows/${id}`, { method: 'PUT', body: patch });
  };

  // ---------- editing ----------
  const selected = nodes.find((n) => n.id === selectedId);
  const updateData = useCallback((nodeId: string, data: NodeData) => setNodes((ns) => ns.map((n) => (n.id === nodeId ? { ...n, data } : n))), [setNodes]);

  const addNode = useCallback(
    (item: PaletteItem, position?: { x: number; y: number }) => {
      const type = item.type;
      const pos = position ?? rf.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
      const data: NodeData = { label: item.label ?? NODE_META[type].label };
      if (type === 'agent' || type === 'supervisor') {
        data.agent = { ...DEFAULT_AGENT, ...(item.agent ?? {}), ...(type === 'supervisor' && !item.agent ? { name: 'Team lead', role: 'orchestrator', emoji: 'Crown', color: '#ff6b2c', instructions: 'Break the goal into tasks, delegate each to the best worker with full context, review their results, request fixes if needed, and deliver the final combined result.' } : {}) };
        data.label = item.label ?? data.agent.name;
        if (item.agentId) data.agentId = item.agentId;
      }
      if (type === 'trigger') Object.assign(data, { label: 'Start', mode: 'manual', defaultInput: '' });
      if (type === 'router') Object.assign(data, { label: 'Router', routerMode: 'llm', routes: [{ id: 'a', label: 'Option A', match: '' }, { id: 'b', label: 'Option B', match: '' }] });
      if (type === 'approval') Object.assign(data, { label: 'Approve', message: 'Review before continuing.' });
      if (type === 'output') Object.assign(data, { label: 'Result', saveTo: 'outputs/result-{stamp}.md' });
      if (type === 'tool') Object.assign(data, { label: 'Action', args: '{}', confirm: true });
      if (type === 'note') Object.assign(data, { label: 'Note', text: '' });
      const node: FNode = { id: nid(type), type, position: { x: pos.x - 120, y: pos.y - 40 }, data, selected: true };
      setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), node]);
      setSelectedId(node.id);
    },
    [rf, setNodes],
  );

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData('application/af-node');
    if (!raw) return;
    addNode(JSON.parse(raw), rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
  };

  const onConnect = useCallback(
    (c: Connection) => setEdges((es) => addEdge({ ...c, id: `e_${c.source}_${c.target}_${c.sourceHandle ?? ''}_${Date.now().toString(36)}` }, es)),
    [setEdges],
  );
  const isValidConnection: IsValidConnection<Edge> = useCallback(
    (c) => {
      if (c.source === c.target) return false;
      const src = rf.getNode(c.source);
      const tgt = rf.getNode(c.target);
      if (!src || !tgt || tgt.type === 'trigger' || tgt.type === 'note' || src.type === 'note') return false;
      if (c.sourceHandle === 'team') return tgt.type === 'agent' || tgt.type === 'supervisor';
      return true;
    },
    [rf],
  );

  const duplicate = useCallback(
    (ids: string[]) => {
      const src = rf.getNodes().filter((n) => ids.includes(n.id));
      if (!src.length) return;
      const map = new Map(src.map((n) => [n.id, nid(n.type ?? 'n')]));
      const copies = src.map((n) => ({ ...structuredClone(n), id: map.get(n.id)!, position: { x: n.position.x + 40, y: n.position.y + 60 }, selected: true }));
      const es = rf.getEdges().filter((e) => map.has(e.source) && map.has(e.target)).map((e) => ({ ...e, id: nid('e'), source: map.get(e.source)!, target: map.get(e.target)!, selected: false }));
      setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), ...copies]);
      setEdges((x) => [...x, ...es]);
      setSelectedId(copies[0].id);
    },
    [rf, setNodes, setEdges],
  );

  const deleteNode = (nodeId: string) => {
    setNodes((ns) => ns.filter((n) => n.id !== nodeId));
    setEdges((es) => es.filter((e) => e.source !== nodeId && e.target !== nodeId));
    setSelectedId(null);
  };

  const tidy = () => {
    const laid = autoLayout(rf.getNodes() as unknown as FlowNode[], rf.getEdges() as unknown as FlowEdge[]);
    setNodes(laid as unknown as FNode[]);
    setTimeout(() => rf.fitView({ padding: 0.2, duration: 400, maxZoom: 1 }), 30);
  };

  // ---------- keyboard ----------
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === 'Enter') {
        e.preventDefault();
        setRunOpen(true);
        return;
      }
      if (typing || !mod) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) (e.preventDefault(), undo());
      else if ((k === 'z' && e.shiftKey) || k === 'y') (e.preventDefault(), redo());
      else if (k === 'c') {
        const sel = rf.getNodes().filter((n) => n.selected);
        if (sel.length) clipboard.current = { nodes: structuredClone(sel), edges: rf.getEdges().filter((x) => sel.some((n) => n.id === x.source) && sel.some((n) => n.id === x.target)) };
      } else if (k === 'v' && clipboard.current) {
        e.preventDefault();
        const { nodes: cn, edges: ce } = clipboard.current;
        const map = new Map(cn.map((n) => [n.id, nid(n.type ?? 'n')]));
        setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), ...cn.map((n) => ({ ...structuredClone(n), id: map.get(n.id)!, position: { x: n.position.x + 60, y: n.position.y + 80 }, selected: true }))]);
        setEdges((x) => [...x, ...ce.map((ed) => ({ ...ed, id: nid('e'), source: map.get(ed.source)!, target: map.get(ed.target)! }))]);
      } else if (k === 'd') {
        e.preventDefault();
        duplicate(rf.getNodes().filter((n) => n.selected).map((n) => n.id));
      } else if (k === 's') {
        e.preventDefault();
        toast('Changes save automatically', 'ok');
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  // ---------- run ----------
  async function startRun(input: string, dryRun: boolean, preset?: string) {
    // flush pending edits first
    const parsed = JSON.parse(current);
    if (current !== lastSaved.current) {
      await api(`/flows/${id}`, { method: 'PUT', body: { nodes: parsed.n, edges: parsed.e } });
      lastSaved.current = current;
      setSaveState('saved');
    }
    const r = await api<Run>(`/flows/${id}/run`, { body: { input, dryRun, preset } });
    useStore.setState((s) => ({ runs: { ...s.runs, [r.id]: s.runs[r.id] ?? r } }));
    setRunId(r.id);
    setPanelOpen(true);
    setRunOpen(false);
    toast(dryRun ? 'Dry run started — no models or tools are called' : 'Team is working…', 'info');
  }

  const selectRun = async (rid: string) => {
    await loadRun(rid);
    setRunId(rid);
  };

  // ---------- derived ----------
  const ctx = useMemo(
    () => ({ run, tools: new Map(tools.map((t) => [t.name, t])), defaultModel: settings?.defaultModel.model ?? '' }),
    [run, tools, settings],
  );
  const viewEdges = useMemo(
    () =>
      edges.map((e) => {
        const s = run?.nodes[e.source]?.status;
        const t = run?.nodes[e.target]?.status;
        const team = e.sourceHandle === 'team';
        const routeLabel = e.sourceHandle?.startsWith('route-') ? nodes.find((n) => n.id === e.source)?.data.routes?.find((r) => `route-${r.id}` === e.sourceHandle)?.label : undefined;
        return {
          ...e,
          label: routeLabel,
          animated: (s === 'done' && (t === 'running' || t === 'waiting')) || (team && (t === 'running' || run?.nodes[e.source]?.status === 'running')),
          className: cx(team && 'team-edge', s === 'done' && (t === 'running' || t === 'waiting') && 'active-edge', s === 'done' && t === 'done' && 'done-edge'),
        };
      }),
    [edges, run, nodes],
  );
  const workers = useMemo(() => (selected ? edges.filter((e) => e.source === selected.id && e.sourceHandle === 'team').map((e) => nodes.find((n) => n.id === e.target)!).filter(Boolean) : []), [selected, edges, nodes]);
  const trigger = nodes.find((n) => n.type === 'trigger');

  if (!flow)
    return (
      <div className="grid h-full place-items-center">
        <CircleNotch className="size-6 animate-spin text-ink-3" />
      </div>
    );

  return (
    <EditorCtx.Provider value={ctx}>
      <div className="flex h-full flex-col">
        {/* top bar */}
        <div className="relative z-40 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
          <Button variant="ghost" size="icon" onClick={() => go('/flows')} title="All teams">
            <ArrowLeft className="size-4" />
          </Button>
          <GlyphPicker
            value={flow.emoji}
            fallback="Sparkle"
            color={flow.nodes.find((n) => n.data.agent)?.data.agent?.color}
            onChange={(k) => {
              setFlow({ ...flow, emoji: k });
              void saveMeta({ emoji: k });
            }}
          />
          <div className="min-w-0">
            <input
              className="w-[320px] max-w-full rounded-md bg-transparent px-1 text-[15px] font-semibold hover:bg-white/5 focus:bg-white/5 focus:outline-none"
              value={flow.name}
              onChange={(e) => setFlow({ ...flow, name: e.target.value })}
              onBlur={() => saveMeta({ name: flow.name })}
            />
            <input
              className="block w-[420px] max-w-full rounded-md bg-transparent px-1 text-[11.5px] text-ink-3 hover:bg-white/5 focus:bg-white/5 focus:outline-none"
              value={flow.description}
              placeholder="Add a description…"
              onChange={(e) => setFlow({ ...flow, description: e.target.value })}
              onBlur={() => saveMeta({ description: flow.description })}
            />
          </div>
          <label
            className="ml-2 flex shrink-0 items-center gap-1 rounded-md border border-line px-1.5 py-1 text-[11.5px] text-ink-3 focus-within:border-line-2"
            title="Stop a run once it has used this much. Money spent on API keys and Claude-plan usage (valued at API prices) both count. Leave empty for no limit."
          >
            <Coins className="size-3.5" />
            Budget $
            <input
              type="number"
              min="0"
              step="0.05"
              className="w-12 bg-transparent text-ink [appearance:textfield] focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
              placeholder="none"
              value={flow.budgetUsd || ''}
              onChange={(e) => setFlow({ ...flow, budgetUsd: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })}
              onBlur={() => saveMeta({ budgetUsd: flow.budgetUsd ?? 0 })}
            />
            / run
          </label>
          <div
            className="ml-2 flex shrink-0 items-center rounded-md border border-line p-0.5 text-[11.5px]"
            title="Pilot: you review every agent's result before the next one starts. Ready: you review once, where the team has an approval step."
          >
            {(['pilot', 'ready'] as const).map((m) => (
              <button
                key={m}
                onClick={() => void saveMeta({ mode: m })}
                className={cx('rounded px-2 py-0.5 capitalize', (flow.mode ?? 'ready') === m ? (m === 'pilot' ? 'bg-violet-500/25 text-violet-200' : 'bg-emerald-500/20 text-emerald-200') : 'text-ink-3 hover:text-ink')}
              >
                {m === 'pilot' ? 'Pilot · review each step' : 'Ready · review at the end'}
              </button>
            ))}
          </div>
          <div className="ml-2 flex items-center gap-1 text-[11.5px] text-ink-3">
            {saveState === 'saved' ? (
              <>
                <Check className="size-3.5 text-emerald-400" /> Saved
              </>
            ) : saveState === 'saving' ? (
              <>
                <CircleNotch className="size-3.5 animate-spin" /> Saving
              </>
            ) : (
              'Editing…'
            )}
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <Button variant="ghost" size="icon" title="Undo (Ctrl+Z)" onClick={undo}>
              <ArrowUUpLeft className="size-4" />
            </Button>
            <Button variant="ghost" size="icon" title="Redo (Ctrl+Shift+Z)" onClick={redo}>
              <ArrowUUpRight className="size-4" />
            </Button>
            <Button variant="ghost" icon={<SquaresFour className="size-4" />} onClick={tidy} title="Auto-arrange">
              Tidy
            </Button>
            <Button variant="outline" icon={<MagicWand className="size-4" />} onClick={() => setAiOpen(true)}>
              AI build
            </Button>
            <RunHistory runs={flowRuns} current={runId} onSelect={selectRun} />
            <Button variant="primary" icon={<Play className="size-4 fill-current" />} onClick={() => setRunOpen(true)}>
              Run <kbd className="rounded border border-black/15 bg-black/10 px-1 py-px font-mono text-[10px] text-on-accent/70">Ctrl ↵</kbd>
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          <div className="w-[248px] shrink-0 border-r border-line bg-panel/40">
            <Palette onAdd={(item) => addNode(item)} />
          </div>

          <div className="relative flex min-w-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-1" onDragOver={(e) => (e.preventDefault(), (e.dataTransfer.dropEffect = 'move'))} onDrop={onDrop}>
              <ReactFlow<FNode, Edge>
                nodes={nodes}
                edges={viewEdges}
                nodeTypes={nodeTypes}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                isValidConnection={isValidConnection}
                onSelectionChange={({ nodes: sel }) => setSelectedId(sel.length === 1 ? sel[0].id : sel.length ? selectedId : null)}
                onPaneClick={() => setSelectedId(null)}
                deleteKeyCode={['Delete', 'Backspace']}
                defaultEdgeOptions={{ type: 'default' }}
                snapToGrid
                snapGrid={[10, 10]}
                minZoom={0.2}
                maxZoom={1.8}
                proOptions={{ hideAttribution: true }}
                colorMode="dark"
              >
                <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="rgba(255,255,255,0.08)" />
                <Controls position="bottom-left" showInteractive={false} />
                <MiniMap position="bottom-right" pannable zoomable nodeColor={(n) => (n.data as NodeData).agent?.color ?? NODE_META[(n.type ?? 'agent') as keyof typeof NODE_META].color} nodeStrokeWidth={0} style={{ width: 170, height: 110 }} />
                {nodes.length <= 1 && (
                  <Panel position="top-center">
                    <div className="fade-up mt-16 max-w-md rounded-2xl border border-line-2 bg-panel/90 p-5 text-center backdrop-blur">
                      <Sparkle className="mx-auto mb-2 size-6 text-accent-2" />
                      <div className="font-semibold">Build your team</div>
                      <div className="mt-1 text-ink-3">Drag agents and blocks from the left, connect them from the right edge, or let AI draft the whole team.</div>
                      <Button className="mt-4" variant="primary" icon={<MagicWand className="size-4" />} onClick={() => setAiOpen(true)}>
                        Describe it to AI
                      </Button>
                    </div>
                  </Panel>
                )}
              </ReactFlow>
            </div>

            {/* run panel */}
            {run && (
              <div className={cx('shrink-0 border-t border-line bg-panel/90 backdrop-blur transition-[height]', panelOpen ? 'h-[300px]' : 'h-11')}>
                <div className="flex h-11 items-center gap-3 border-b border-line px-4">
                  <button className="flex items-center gap-2 font-medium" onClick={() => setPanelOpen(!panelOpen)}>
                    {panelOpen ? <CaretDown className="size-4" /> : <CaretUp className="size-4" />}
                    Run
                  </button>
                  <div className="min-w-0 flex-1">
                    <RunHeader run={run} />
                  </div>
                </div>
                {panelOpen && (
                  <div className="grid h-[calc(100%-44px)] grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-4 overflow-hidden p-4">
                    <div className="space-y-1 overflow-y-auto pr-1">
                      {pendingForRun.map((a) => (
                        <ApprovalCard key={a.id} a={a} compact />
                      ))}
                      {nodes
                        .filter((n) => n.type !== 'note' && run.nodes[n.id])
                        .map((n) => {
                          const st = run.nodes[n.id];
                          return (
                            <button key={n.id} onClick={() => (setSelectedId(n.id), setNodes((ns) => ns.map((x) => ({ ...x, selected: x.id === n.id }))))} className={cx('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] hover:bg-white/[0.04]', selectedId === n.id && 'bg-white/[0.06]')}>
                              <StatusDot status={st.status} />
                              <span className="grid w-5 place-items-center">{n.data.agent && <Glyph name={n.data.agent.emoji} className="size-3.5" />}</span>
                              <span className="flex-1 truncate">{n.data.label}</span>
                              <span className="text-[11px] text-ink-3">{st.status}</span>
                            </button>
                          );
                        })}
                    </div>
                    <div className="overflow-y-auto">
                      {run.output || run.error ? (
                        <RunOutput run={run} />
                      ) : (
                        <LiveFeed
                          run={run}
                          labels={Object.fromEntries(nodes.map((n) => [n.id, n.data.label]))}
                          empty={<div className="grid h-full place-items-center text-ink-3">{run.status === 'waiting' ? 'Waiting for your approval ←' : 'Working… replies appear here as they are written.'}</div>}
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {selected && (
            <div className="fade-up w-[400px] shrink-0 border-l border-line bg-panel/70">
              <Inspector
                key={selected.id}
                node={selected}
                workers={workers}
                run={run}
                onChange={(d) => updateData(selected.id, d)}
                onDelete={() => deleteNode(selected.id)}
                onDuplicate={() => duplicate([selected.id])}
                onClose={() => setSelectedId(null)}
              />
            </div>
          )}
        </div>
      </div>

      <RunDialog open={runOpen} onClose={() => setRunOpen(false)} hint={trigger?.data.inputHint} defaultInput={trigger?.data.defaultInput ?? ''} onRun={startRun} presets={flow.presets} mode={flow.mode} />
      <AiBuildDialog
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        onBuilt={(f) => {
          setNodes(f.nodes as FNode[]);
          setEdges(f.edges as Edge[]);
          if (flow.name.startsWith('Untitled')) void saveMeta({ name: f.name, emoji: f.emoji, description: f.description });
          setTimeout(() => rf.fitView({ padding: 0.2, duration: 500, maxZoom: 1 }), 60);
        }}
      />
    </EditorCtx.Provider>
  );
}

function RunHistory({ runs, current, onSelect }: { runs: Run[]; current: string | null; onSelect: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  if (!runs.length) return null;
  return (
    <div className="relative">
      <Button variant="ghost" icon={<ClockCounterClockwise className="size-4" />} onClick={() => setOpen(!open)}>
        Runs
      </Button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="fade-up absolute right-0 top-11 z-40 w-[300px] overflow-hidden rounded-xl border border-line-2 bg-panel-3 shadow-pop">
            <div className="max-h-[360px] overflow-y-auto p-1">
              {runs.slice(0, 30).map((r) => (
                <button
                  key={r.id}
                  onClick={() => {
                    onSelect(r.id);
                    setOpen(false);
                  }}
                  className={cx('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] hover:bg-white/[0.06]', r.id === current && 'bg-white/[0.06]')}
                >
                  <StatusDot status={r.status} />
                  <span className="flex-1 truncate">{r.input || '(no input)'}</span>
                  {r.dryRun && <Flask className="size-3 text-sky-300" />}
                  <span className="text-[11px] text-ink-3">{timeAgo(r.startedAt)}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function RunDialog({
  open,
  onClose,
  defaultInput,
  hint,
  onRun,
  presets,
  mode,
}: {
  open: boolean;
  onClose: () => void;
  defaultInput: string;
  hint?: string;
  onRun: (input: string, dry: boolean, preset?: string) => Promise<void>;
  presets?: Flow['presets'];
  mode?: Flow['mode'];
}) {
  const [input, setInput] = useState(defaultInput);
  const [preset, setPreset] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setInput(defaultInput);
  }, [open, defaultInput]);
  const go_ = async (dry: boolean) => {
    setBusy(true);
    try {
      await onRun(input, dry, preset || undefined);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Run this team"
      footer={
        <>
          <Button variant="ghost" icon={<Flask className="size-4" />} onClick={() => go_(true)} disabled={busy} title="Walk the graph without calling models or tools">
            Dry run
          </Button>
          <Button variant="primary" loading={busy} icon={<Play className="size-4 fill-current" />} onClick={() => go_(false)}>
            Run now
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <div className="text-[12.5px] text-ink-3">{hint || 'Input for the first agents. They receive it as {{input}}.'}</div>
        <Textarea
          autoFocus
          autoGrow
          rows={5}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              void go_(false);
            }
          }}
        />
        {!!presets?.length && (
          <div className="space-y-1">
            <div className="text-[12px] text-ink-2">What to make</div>
            <Select value={preset} onChange={(e) => setPreset(e.target.value)}>
              <option value="">Let the Planner suggest, then I tick</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
            <div className="text-[11.5px] text-ink-3">
              {(mode ?? 'ready') === 'pilot' ? 'Pilot mode: you still see the tick-list (pre-ticked) and review every step.' : 'Ready mode: with a preset the tick-list is skipped; you review once at the end.'}
            </div>
          </div>
        )}
        <div className="text-[11.5px] text-ink-3">
          <Kbd>Ctrl ↵</Kbd> to run. You'll be asked before anything is posted or sent.
        </div>
      </div>
    </Modal>
  );
}

const IDEAS = [
  'Every weekday, find 3 trending AI tools on Hacker News and Reddit, write an X thread and a LinkedIn post about the best one, and queue them for my approval.',
  'Take a podcast video from inbox/, cut the 5 best moments into captioned vertical shorts, and write Reels + YouTube Shorts captions.',
  'Research a niche I give you, find 10 app ideas people are asking for on Reddit, score them, and write a PRD for the best one.',
  'Turn a blog URL into a newsletter issue, an Instagram carousel and a Threads post.',
];

export function AiBuildDialog({ open, onClose, onBuilt }: { open: boolean; onClose: () => void; onBuilt: (f: Flow) => void }) {
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useStore((s) => s.toast);
  async function build() {
    if (!prompt.trim()) return;
    setBusy(true);
    try {
      const f = await api<Flow>('/architect', { body: { prompt, preview: true } });
      onBuilt(f);
      onClose();
      toast(`Drafted "${f.name}" — review each agent, then Run`, 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <MagicWand className="size-4 text-accent-2" /> AI build — replaces the canvas
        </span>
      }
      footer={
        <Button variant="primary" loading={busy} icon={<Sparkle className="size-4" />} onClick={build}>
          {busy ? 'Designing your team…' : 'Build team'}
        </Button>
      }
    >
      <div className="space-y-3">
        <Textarea autoFocus autoGrow rows={4} placeholder="Describe the outcome you want, the steps, and when it should run…" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <div className="space-y-1.5">
          {IDEAS.map((i) => (
            <button key={i} onClick={() => setPrompt(i)} className="block w-full rounded-lg border border-line px-3 py-2 text-left text-[12px] text-ink-3 hover:border-line-2 hover:text-ink-2">
              {i}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}
