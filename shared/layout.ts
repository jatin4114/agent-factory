import type { FlowEdge, FlowNode } from './types.ts';

/** Layered left-to-right layout. Team workers sit in a row under their supervisor. */
export function autoLayout(nodes: FlowNode[], edges: FlowEdge[], gapX = 330, gapY = 175): FlowNode[] {
  const workerOf = new Map<string, string>();
  for (const e of edges) if (e.sourceHandle === 'team') workerOf.set(e.target, e.source);
  const flowEdges = edges.filter((e) => e.sourceHandle !== 'team' && !workerOf.has(e.source) && !workerOf.has(e.target));
  const main = nodes.filter((n) => !workerOf.has(n.id) && n.type !== 'note');
  const depth = new Map<string, number>();
  const incoming = new Map<string, string[]>();
  for (const e of flowEdges) incoming.set(e.target, [...(incoming.get(e.target) ?? []), e.source]);
  const visit = (id: string, seen: Set<string>): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const d = Math.max(-1, ...(incoming.get(id) ?? []).map((s) => visit(s, seen))) + 1;
    depth.set(id, d);
    return d;
  };
  for (const n of main) visit(n.id, new Set());
  const cols = new Map<number, FlowNode[]>();
  for (const n of main) cols.set(depth.get(n.id) ?? 0, [...(cols.get(depth.get(n.id) ?? 0) ?? []), n]);
  const pos = new Map<string, { x: number; y: number }>();
  const maxRows = Math.max(1, ...[...cols.values()].map((c) => c.length));
  for (const [d, col] of cols) {
    const offset = ((maxRows - col.length) * gapY) / 2;
    col.forEach((n, i) => pos.set(n.id, { x: d * gapX, y: offset + i * gapY }));
  }
  const bottom = maxRows * gapY + 60;
  const bySup = new Map<string, FlowNode[]>();
  for (const n of nodes) {
    const s = workerOf.get(n.id);
    if (s) bySup.set(s, [...(bySup.get(s) ?? []), n]);
  }
  for (const [sup, ws] of bySup) {
    const p = pos.get(sup) ?? { x: 0, y: 0 };
    const w = 290; // agent cards are 256px wide
    ws.forEach((n, i) => pos.set(n.id, { x: p.x + (i - (ws.length - 1) / 2) * w, y: Math.max(bottom, p.y + 260) }));
  }
  return nodes.map((n) => (pos.has(n.id) ? { ...n, position: pos.get(n.id)! } : n));
}
