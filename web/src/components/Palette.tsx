import { DotsSixVertical, MagnifyingGlass } from '@phosphor-icons/react';
import { useMemo, useState, type DragEvent } from 'react';
import type { AgentConfig, NodeType } from '../../../shared/types';
import { useStore } from '../store';
import { Input } from '../ui';
import { NODE_META } from './nodes';
import { Glyph } from './Glyph';

export interface PaletteItem {
  type: NodeType;
  label?: string;
  agent?: AgentConfig;
  agentId?: string;
}

const BLOCKS: NodeType[] = ['agent', 'supervisor', 'approval', 'router', 'tool', 'output', 'trigger', 'note'];

export function Palette({ onAdd }: { onAdd: (item: PaletteItem) => void }) {
  const agents = useStore((s) => s.agents);
  const templates = useStore((s) => s.templates);
  const [q, setQ] = useState('');

  const starters = useMemo(() => {
    const seen = new Set<string>();
    const out: AgentConfig[] = [];
    for (const t of templates)
      for (const n of t.flow.nodes)
        if (n.data.agent && !seen.has(n.data.agent.name)) {
          seen.add(n.data.agent.name);
          out.push(n.data.agent);
        }
    return out;
  }, [templates]);

  const ql = q.toLowerCase();
  const match = (s: string) => !ql || s.toLowerCase().includes(ql);

  const drag = (item: PaletteItem) => (e: DragEvent) => {
    e.dataTransfer.setData('application/af-node', JSON.stringify(item));
    e.dataTransfer.effectAllowed = 'move';
  };

  const Row = ({ item, icon, title, sub, color }: { item: PaletteItem; icon: React.ReactNode; title: string; sub: string; color: string }) => (
    <div
      draggable
      onDragStart={drag(item)}
      onDoubleClick={() => onAdd(item)}
      title="Drag onto the canvas (or double-click)"
      className="group flex cursor-grab items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 transition-colors hover:border-line hover:bg-white/[0.035] active:cursor-grabbing"
    >
      <div className="grid size-8 shrink-0 place-items-center rounded-lg ring-1 ring-inset [&_svg]:size-[17px]" style={{ background: `${color}1a`, color, ['--tw-ring-color' as string]: `${color}30` }}>
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12.5px] font-medium">{title}</div>
        <div className="truncate text-[11px] text-ink-3">{sub}</div>
      </div>
      <DotsSixVertical className="size-3.5 text-ink-3 opacity-0 group-hover:opacity-100" />
    </div>
  );

  return (
    <div className="flex h-full flex-col">
      <div className="p-3">
        <div className="relative">
          <MagnifyingGlass className="absolute left-2.5 top-2.5 size-4 text-ink-3" />
          <Input className="pl-8" placeholder="Search blocks & agents" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto px-2 pb-4">
        <Section title="Building blocks">
          {BLOCKS.filter((b) => match(NODE_META[b].label)).map((b) => (
            <Row key={b} item={{ type: b }} icon={NODE_META[b].icon} title={NODE_META[b].label} sub={NODE_META[b].blurb} color={NODE_META[b].color} />
          ))}
        </Section>
        {agents.length > 0 && (
          <Section title="My agents">
            {agents
              .filter((a) => match(a.name + a.role))
              .map((a) => {
                const { id, createdAt: _c, updatedAt: _u, description: _d, ...cfg } = a;
                return <Row key={id} item={{ type: 'agent', agent: cfg, agentId: id, label: a.name }} icon={<Glyph name={a.emoji} />} title={a.name} sub={a.role} color={a.color} />;
              })}
          </Section>
        )}
        <Section title="Starter agents">
          {starters
            .filter((a) => match(a.name + a.role))
            .map((a) => (
              <Row key={a.name} item={{ type: 'agent', agent: a, label: a.name }} icon={<Glyph name={a.emoji} />} title={a.name} sub={a.role} color={a.color} />
            ))}
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="px-2 pb-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-ink-3/80">{title}</div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}
