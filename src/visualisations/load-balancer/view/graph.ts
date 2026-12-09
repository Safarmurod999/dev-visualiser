import type { Edge, Node } from '@xyflow/react'
import type { FlowEdgeData } from '@/visualisations/kafka/view/graph'
import { backendView, currentRate, TICK_MS, type LbState } from '../model'

export type LbSelection = { kind: 'backend'; index: number } | null

export interface LbNodeCtx extends Record<string, unknown> {
  state: LbState
  tick: number
  selection: LbSelection
  onSelect: (s: LbSelection) => void
}

const COL = { clients: 0, nginx: 290, backend: 640 }
const ROW = 132

/** Klientlar → Nginx → backend'lar (ustun bo'lib). */
export function buildLbGraph(state: LbState, ctx: { tick: number; selection: LbSelection; onSelect: (s: LbSelection) => void }, playing: boolean) {
  const nodes: Node[] = []
  const edges: Edge<FlowEdgeData>[] = []
  const data: LbNodeCtx = { state, ...ctx }
  const n = state.backends.length
  const total = n * ROW
  const mid = total / 2
  const now = ctx.tick * TICK_MS

  nodes.push({ id: 'clients', type: 'clients', position: { x: COL.clients, y: mid - 70 }, data })
  nodes.push({ id: 'nginx', type: 'nginx', position: { x: COL.nginx, y: mid - 105 }, data })
  const rate = currentRate(state, ctx.tick)
  edges.push({
    id: 'e:clients',
    source: 'clients',
    target: 'nginx',
    type: 'flow',
    data: { rate: state.tickIn, tone: 'produce', playing, label: `${Math.round(rate)} r/s` },
  })

  state.backends.forEach((b, i) => {
    nodes.push({ id: `b:${i}`, type: 'backend', position: { x: COL.backend, y: i * ROW + 6 }, data: { ...data, index: i } })
    const view = backendView(state, b, now)
    const busy = b.server.queue.length > b.server.concurrency
    const tone: FlowEdgeData['tone'] = !b.server.up || view !== 'ok' ? 'critical' : busy || b.server.slowdown > 1.5 ? 'lagging' : 'consume'
    edges.push({
      id: `e:b:${i}`,
      source: 'nginx',
      target: `b:${i}`,
      type: 'flow',
      data: { rate: b.tickRouted, tone: view === 'ok' || b.tickRouted > 0 ? tone : 'critical', playing },
    })
  })
  return { nodes, edges }
}
