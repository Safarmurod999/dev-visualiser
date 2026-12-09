import type { Edge, Node } from '@xyflow/react'
import type { FlowEdgeData } from '@/visualisations/kafka/view/graph'
import type { RabbitState } from '../model'

export type RabbitSelection = { kind: 'queue'; name: string } | { kind: 'consumer'; id: number } | null

export interface NodeCtx extends Record<string, unknown> {
  state: RabbitState
  selection: RabbitSelection
  onSelect: (s: RabbitSelection) => void
}

const COL = { producer: 0, exchange: 250, queue: 520, consumer: 840 }
const QUEUE_H = 128
const CONS_H = 56

/** Tugunlar ustunlarda joylashadi: producer → exchange → navbatlar → consumer'lar; DLQ pastda. */
export function buildRabbitGraph(state: RabbitState, ctx: Omit<NodeCtx, 'state'>, playing: boolean) {
  const nodes: Node[] = []
  const edges: Edge<FlowEdgeData>[] = []
  const data = { state, ...ctx }
  const queues = state.config.queues
  const rowsFor = (q: string) => Math.max(1, state.consumers.filter((c) => c.queue === q).length)
  // Har navbat bloki balandligi: navbat tuguni yoki uning consumer'lari (qaysi biri katta bo'lsa)
  const blockH = (q: string) => Math.max(QUEUE_H, rowsFor(q) * CONS_H) + 24
  const totalH = queues.reduce((a, q) => a + blockH(q.name), 0)

  state.config.producers.forEach((p, i) => {
    nodes.push({ id: `p:${p.name}`, type: 'producer', position: { x: COL.producer, y: totalH / 2 - 40 + i * 110 - ((state.config.producers.length - 1) * 110) / 2 }, data: { ...data, name: p.name } })
    edges.push({
      id: `e:p:${p.name}`,
      source: `p:${p.name}`,
      target: 'exchange',
      type: 'flow',
      data: { rate: state.flows.produce[p.name] ?? 0, tone: 'produce', playing, label: `${p.rate}/s` },
    })
  })
  nodes.push({ id: 'exchange', type: 'exchange', position: { x: COL.exchange, y: totalH / 2 - 50 }, data })

  let y = 0
  for (const q of queues) {
    const h = blockH(q.name)
    const qs = state.queues[q.name]
    nodes.push({ id: `q:${q.name}`, type: 'queue', position: { x: COL.queue, y: y + (h - QUEUE_H) / 2 }, data: { ...data, name: q.name } })
    const bindLabel = state.config.exchangeType === 'fanout' ? undefined : q.bindings.join(', ') || '—'
    edges.push({
      id: `e:x:${q.name}`,
      source: 'exchange',
      target: `q:${q.name}`,
      type: 'flow',
      data: { rate: state.flows.route[q.name] ?? 0, tone: 'produce', playing, label: bindLabel },
    })
    const cons = state.consumers.filter((c) => c.queue === q.name)
    const consTop = y + (h - cons.length * CONS_H) / 2
    const backlog = qs.ready.length > 50 ? 'critical' : qs.ready.length > 15 ? 'lagging' : 'consume'
    cons.forEach((c, i) => {
      nodes.push({ id: `c:${c.id}`, type: 'consumer', position: { x: COL.consumer, y: consTop + i * CONS_H }, data: { ...data, id: c.id } })
      const share = cons.filter((x) => x.alive).length
      edges.push({
        id: `e:c:${c.id}`,
        source: `q:${q.name}`,
        target: `c:${c.id}`,
        type: 'flow',
        data: { rate: c.alive && share ? (state.flows.deliver[q.name] ?? 0) / share : 0, tone: c.alive ? backlog : 'critical', playing },
      })
    })
    y += h
  }

  if (queues.some((q) => q.deadLetter)) {
    // DLQ alohida: chiziqlar navbatlar ustidan o'tmasligi uchun har navbatda "→ DLQ" hisoblagichi bor
    nodes.push({ id: 'dlq', type: 'dlq', position: { x: COL.queue, y: y + 10 }, data })
  }
  return { nodes, edges }
}
