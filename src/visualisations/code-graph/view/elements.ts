import { MarkerType, type Edge, type Node } from '@xyflow/react'
import type { CallGraph, CallNode, FlowEdgeKind, FlowGraph, FlowNode } from '../analysis/types'
import { layoutGraph, type Point } from './layout'

const CHAR_W = 7.3
const LINE_H = 17

export interface FlowNodeData extends Record<string, unknown> {
  node: FlowNode
  width: number
  height: number
  selected: boolean
  cursor: boolean
}
export interface CallNodeData extends Record<string, unknown> {
  node: CallNode
  width: number
  height: number
  selected: boolean
  hasFlow: boolean
}
export interface PathEdgeData extends Record<string, unknown> {
  points: Point[]
  labelPos: Point | null
  label?: string
  tone: EdgeTone
  dashed: boolean
}
export type EdgeTone = 'normal' | 'yes' | 'no' | 'back' | 'exception' | 'case' | 'callback'

export const EDGE_COLORS: Record<EdgeTone, string> = {
  normal: '#64748b',
  yes: '#059669',
  no: '#e11d48',
  back: '#7c3aed',
  exception: '#e11d48',
  case: '#0284c7',
  callback: '#d97706',
}

function textSize(label: string) {
  const lines = label.split('\n')
  return { chars: Math.max(...lines.map((l) => l.length)), lines: lines.length }
}

function flowNodeSize(n: FlowNode) {
  const { chars, lines } = textSize(n.label)
  switch (n.kind) {
    case 'decision':
      return { width: Math.max(130, chars * CHAR_W + 90), height: 62 }
    case 'loop':
      return { width: Math.max(140, chars * CHAR_W + 76), height: 44 }
    case 'start':
    case 'end':
      return { width: Math.max(110, chars * CHAR_W + 40), height: 36 }
    default:
      return { width: Math.max(110, chars * CHAR_W + 28), height: lines * LINE_H + 18 }
  }
}

const edgeTone = (k: FlowEdgeKind): EdgeTone => k

function edge(id: string, from: string, to: string, data: PathEdgeData): Edge<PathEdgeData> {
  return {
    id,
    source: from,
    target: to,
    type: 'path',
    data,
    markerEnd: { type: MarkerType.ArrowClosed, color: EDGE_COLORS[data.tone], width: 16, height: 16 },
    selectable: false,
  }
}

/** Sikl qaytish qirralarini o'ng tomondagi "yo'lak" orqali chizamiz (dagre'dan tashqarida). */
function routeBackEdges(g: FlowGraph, pos: Map<string, Point>, sizes: Map<string, { width: number; height: number }>) {
  const rect = (id: string) => {
    const p = pos.get(id)!
    const s = sizes.get(id)!
    return { x: p.x, y: p.y, r: p.x + s.width, cy: p.y + s.height / 2, b: p.y + s.height }
  }
  const back = g.edges.filter((e) => e.back)
  const spans = back
    .map((e) => {
      const s = rect(e.from)
      const t = rect(e.to)
      return { e, s, t, top: Math.min(s.y, t.y), bottom: Math.max(s.b, t.b) }
    })
    .sort((a, b) => a.bottom - a.top - (b.bottom - b.top))
  const lanes: { x: number; top: number; bottom: number }[] = []
  const out = new Map<string, { points: Point[]; label: Point | null }>()
  for (const sp of spans) {
    let x = 0
    for (const n of g.nodes) {
      const r = rect(n.id)
      if (r.b >= sp.top && r.y <= sp.bottom) x = Math.max(x, r.r)
    }
    for (const l of lanes) if (l.top <= sp.bottom && l.bottom >= sp.top) x = Math.max(x, l.x)
    x += 22
    lanes.push({ x, top: sp.top, bottom: sp.bottom })
    // O'ng tomonda shu qatorda boshqa tugun bo'lsa, pastdan aylanib chiqamiz
    const blocked = g.nodes.some((n) => {
      if (n.id === sp.e.from) return false
      const r = rect(n.id)
      return r.x >= sp.s.r && r.x < x && r.y <= sp.s.cy && r.b >= sp.s.cy
    })
    const start: Point[] = blocked
      ? [
          { x: (sp.s.x + sp.s.r) / 2, y: sp.s.b },
          { x: (sp.s.x + sp.s.r) / 2, y: sp.s.b + 14 },
          { x, y: sp.s.b + 14 },
        ]
      : [
          { x: sp.s.r, y: sp.s.cy },
          { x, y: sp.s.cy },
        ]
    out.set(sp.e.id, {
      points: [
        ...start,
        { x, y: sp.t.cy },
        { x: sp.t.r + 2, y: sp.t.cy },
      ],
      label: sp.e.label ? { x, y: (sp.s.cy + sp.t.cy) / 2 } : null,
    })
  }
  return out
}

/** Flowchart → React Flow tugun va qirralari (dagre joylashuvi bilan). */
export function flowElements(g: FlowGraph, selectedId: string | null, cursorLine: number | null) {
  const sizes = new Map(g.nodes.map((n) => [n.id, flowNodeSize(n)]))
  const layout = layoutGraph(
    g.nodes.map((n) => ({ id: n.id, ...sizes.get(n.id)! })),
    g.edges
      .filter((e) => !e.back)
      .map((e) => ({
        id: e.id,
        from: e.from,
        to: e.to,
        labelWidth: e.label ? e.label.length * 6.5 + 12 : 0,
        weight: e.kind === 'exception' ? 0.5 : 1,
      })),
    'TB',
    'end',
  )
  const backRoutes = routeBackEdges(g, layout.nodes, sizes)
  // Kursor bir nechta tugunga to'g'ri kelsa, eng tor oraliqdagisini belgilaymiz
  let cursorId: string | null = null
  if (cursorLine) {
    let best = Infinity
    for (const n of g.nodes) {
      if (n.kind === 'end' || cursorLine < n.line || cursorLine > n.endLine) continue
      const span = n.endLine - n.line
      if (span < best) {
        best = span
        cursorId = n.id
      }
    }
  }
  const nodes: Node<FlowNodeData>[] = g.nodes.map((n) => ({
    id: n.id,
    type: 'flow',
    position: layout.nodes.get(n.id)!,
    ...sizes.get(n.id)!,
    data: { node: n, ...sizes.get(n.id)!, selected: n.id === selectedId, cursor: n.id === cursorId },
    draggable: false,
    connectable: false,
  }))
  const edges = g.edges.map((e) => {
    const l = backRoutes.get(e.id) ?? layout.edges.get(e.id)!
    return edge(e.id, e.from, e.to, {
      points: l.points,
      labelPos: l.label,
      label: e.label,
      tone: edgeTone(e.kind),
      dashed: Boolean(e.back) || e.kind === 'exception',
    })
  })
  return { nodes, edges }
}

function callNodeSize(n: CallNode) {
  const extra = n.kind === 'function' ? 70 : 28
  return { width: Math.max(n.kind === 'external' ? 90 : 120, n.name.length * CHAR_W + extra), height: n.kind === 'external' ? 30 : 46 }
}

/** Call graph → React Flow (chapdan o'ngga). */
export function callElements(cg: CallGraph, selectedId: string | null, showExternal: boolean, flowIds: Set<string>) {
  const visible = cg.nodes.filter((n) => showExternal || n.kind !== 'external')
  const ids = new Set(visible.map((n) => n.id))
  const edgesIn = cg.edges.filter((e) => ids.has(e.from) && ids.has(e.to))
  const label = (count: number, kind: string) => (kind === 'callback' ? 'callback' : count > 1 ? `×${count}` : undefined)
  const sizes = new Map(visible.map((n) => [n.id, callNodeSize(n)]))
  const layout = layoutGraph(
    visible.map((n) => ({ id: n.id, ...sizes.get(n.id)! })),
    edgesIn.map((e) => {
      const l = label(e.count, e.kind)
      return { id: e.id, from: e.from, to: e.to, labelWidth: l ? l.length * 6.5 + 12 : 0 }
    }),
    'LR',
  )
  const nodes: Node<CallNodeData>[] = visible.map((n) => ({
    id: n.id,
    type: 'call',
    position: layout.nodes.get(n.id)!,
    ...sizes.get(n.id)!,
    data: { node: n, ...sizes.get(n.id)!, selected: n.id === selectedId, hasFlow: flowIds.has(n.id) },
    draggable: false,
    connectable: false,
  }))
  const edges = edgesIn.map((e) => {
    const l = layout.edges.get(e.id)!
    return edge(e.id, e.from, e.to, {
      points: l.points,
      labelPos: l.label,
      label: label(e.count, e.kind),
      tone: e.kind === 'callback' ? 'callback' : 'normal',
      dashed: e.kind === 'callback' || cg.nodes.find((n) => n.id === e.to)?.kind === 'external',
    })
  })
  return { nodes, edges }
}
