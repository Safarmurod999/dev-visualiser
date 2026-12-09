import { Graph, layout } from '@dagrejs/dagre'

export interface LayoutNodeIn {
  id: string
  width: number
  height: number
}
export interface LayoutEdgeIn {
  id: string
  from: string
  to: string
  /** Yorliq uchun joy (px). */
  labelWidth?: number
  /** Kichikroq og'irlik — qaytish (back) qirralari joylashuvga kam ta'sir qiladi. */
  weight?: number
}
export interface Point {
  x: number
  y: number
}
export interface LayoutResult {
  /** Tugunning chap-yuqori burchagi. */
  nodes: Map<string, Point>
  edges: Map<string, { points: Point[]; label: Point | null }>
  width: number
  height: number
}

/** dagre bilan yuqoridan pastga (yoki chapdan o'ngga) avtomatik joylashtirish. */
export function layoutGraph(
  nodes: LayoutNodeIn[],
  edges: LayoutEdgeIn[],
  rankdir: 'TB' | 'LR' = 'TB',
  /** Shu tugun eng pastda bo'lishi kerak (flowchart'dagi "Tugash"). */
  sinkId?: string,
): LayoutResult {
  const first = runDagre(nodes, edges, rankdir)
  if (!sinkId || !first.nodes.has(sinkId)) return first
  // Agar "Tugash" eng pastda bo'lmasa, eng pastki tugundan unga ko'rinmas qirra qo'shib qayta joylashtiramiz
  const sinkY = first.nodes.get(sinkId)!.y
  let lowest: string | null = null
  for (const [id, p] of first.nodes) if (id !== sinkId && p.y >= sinkY && (!lowest || p.y > first.nodes.get(lowest)!.y)) lowest = id
  if (!lowest) return first
  const extra: LayoutEdgeIn = { id: '__sink', from: lowest, to: sinkId, weight: 0 }
  const second = runDagre(nodes, [...edges, extra], rankdir)
  second.edges.delete('__sink')
  return second
}

function runDagre(nodes: LayoutNodeIn[], edges: LayoutEdgeIn[], rankdir: 'TB' | 'LR'): LayoutResult {
  const g = new Graph({ multigraph: true })
  g.setGraph({ rankdir, nodesep: 36, ranksep: 46, edgesep: 14, marginx: 16, marginy: 16 })
  g.setDefaultEdgeLabel(() => ({}))
  for (const n of nodes) g.setNode(n.id, { width: n.width, height: n.height })
  for (const e of edges) {
    g.setEdge(
      e.from,
      e.to,
      { width: e.labelWidth ?? 0, height: e.labelWidth ? 16 : 0, labelpos: 'c', weight: e.weight ?? 1 },
      e.id,
    )
  }
  layout(g)
  const out: LayoutResult = { nodes: new Map(), edges: new Map(), width: 0, height: 0 }
  for (const n of nodes) {
    const p = g.node(n.id) as { x: number; y: number }
    out.nodes.set(n.id, { x: p.x - n.width / 2, y: p.y - n.height / 2 })
  }
  for (const e of edges) {
    const l = g.edge({ v: e.from, w: e.to, name: e.id }) as { points?: Point[]; x?: number; y?: number }
    out.edges.set(e.id, {
      points: l.points ?? [],
      label: e.labelWidth && l.x !== undefined && l.y !== undefined ? { x: l.x, y: l.y } : null,
    })
  }
  const gl = g.graph() as { width?: number; height?: number }
  out.width = gl.width ?? 0
  out.height = gl.height ?? 0
  return out
}
