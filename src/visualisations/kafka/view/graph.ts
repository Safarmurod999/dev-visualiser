import type { Edge, Node } from '@xyflow/react'
import { groupLag, type KafkaState } from '../model'
import type { Selection, SelectFn } from './selection'

/** Diagramma o'lchamlari (px). */
export const LAYOUT = {
  producerX: 0,
  producerW: 210,
  producerH: 128,
  topicX: 300,
  topicW: 500,
  headerH: 44,
  rowH: 48,
  groupX: 920,
  groupW: 270,
  memberH: 52,
  brokerW: 200,
  brokerGap: 24,
  gap: 40,
} as const

export interface GraphContext {
  state: KafkaState
  selection: Selection
  onSelect: SelectFn
  playing: boolean
}

export interface FlowEdgeData extends Record<string, unknown> {
  /** Xabar/tick. */
  rate: number
  tone: 'produce' | 'consume' | 'lagging' | 'critical'
  playing: boolean
  label?: string
}

/** Lag shu qiymatdan oshsa qizil. */
export const LAG_CRITICAL = 500
export const LAG_WARN = 50

export function buildGraph(ctx: GraphContext): { nodes: Node[]; edges: Edge<FlowEdgeData>[] } {
  const { state: s } = ctx
  const nodes: Node[] = []
  const edges: Edge<FlowEdgeData>[] = []
  const common = { selection: ctx.selection, onSelect: ctx.onSelect, state: s }

  // Topic'lar ustma-ust
  let y = 0
  const topicY: Record<string, number> = {}
  for (const [name, topic] of Object.entries(s.topics)) {
    topicY[name] = y
    nodes.push({
      id: `topic:${name}`,
      type: 'topic',
      position: { x: LAYOUT.topicX, y },
      data: { ...common, topic: name },
      draggable: false,
      width: LAYOUT.topicW,
    })
    y += LAYOUT.headerH + topic.partitions.length * LAYOUT.rowH + LAYOUT.gap
  }
  const topicsBottom = y

  // Producer'lar chap ustunda
  Object.values(s.producers).forEach((p, i) => {
    nodes.push({
      id: `producer:${p.config.id}`,
      type: 'producer',
      position: { x: LAYOUT.producerX, y: i * (LAYOUT.producerH + 24) },
      data: { ...common, producerId: p.config.id },
      draggable: false,
    })
    const topic = s.topics[p.config.topic]
    if (!topic) return
    for (const pid of topic.partitions) {
      const rate = s.flows[`p:${p.config.id}>${pid}`] ?? 0
      edges.push({
        id: `e:p:${p.config.id}>${pid}`,
        source: `producer:${p.config.id}`,
        target: `topic:${p.config.topic}`,
        targetHandle: `in:${pid}`,
        type: 'flow',
        data: { rate, tone: 'produce', playing: ctx.playing },
      })
    }
  })

  // Consumer group'lar o'ng ustunda
  let gy = 0
  for (const g of Object.values(s.groups)) {
    nodes.push({
      id: `group:${g.config.id}`,
      type: 'consumerGroup',
      position: { x: LAYOUT.groupX, y: gy },
      data: { ...common, groupId: g.config.id },
      draggable: false,
    })
    gy += LAYOUT.headerH + Math.max(1, g.members.length) * LAYOUT.memberH + LAYOUT.gap

    const lag = groupLag(s, g)
    for (const m of g.members) {
      for (const pid of m.assigned) {
        const l = lag[pid] ?? 0
        edges.push({
          id: `e:c:${g.config.id}:${pid}`,
          source: `topic:${g.config.topic}`,
          sourceHandle: `out:${pid}`,
          target: `group:${g.config.id}`,
          targetHandle: `m:${m.id}`,
          type: 'flow',
          data: {
            rate: s.flows[`c:${g.config.id}:${pid}`] ?? 0,
            tone: l >= LAG_CRITICAL ? 'critical' : l >= LAG_WARN ? 'lagging' : 'consume',
            playing: ctx.playing && m.alive && !m.frozen,
            label: l >= LAG_WARN ? `lag ${l}` : undefined,
          },
        })
      }
    }
  }

  // Broker'lar pastda qatorda
  const by = Math.max(topicsBottom, gy) + 10
  s.brokers.forEach((b, i) => {
    nodes.push({
      id: `broker:${b.id}`,
      type: 'broker',
      position: { x: LAYOUT.topicX - 120 + i * (LAYOUT.brokerW + LAYOUT.brokerGap), y: by },
      data: { ...common, brokerId: b.id },
      draggable: false,
    })
  })

  return { nodes, edges }
}
