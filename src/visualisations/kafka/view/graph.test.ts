import { SimulationEngine } from '@/engine'
import { DEFAULT_KAFKA_CONFIG, groupDefaults, kafkaModel, producerDefaults } from '../model'
import { LAG_WARN } from '../model'
import { buildGraph } from './graph'

const make = (over = {}) => new SimulationEngine(kafkaModel, { ...DEFAULT_KAFKA_CONFIG, ...over }, { seed: 'g' })
const graphOf = (e: ReturnType<typeof make>, playing = true) =>
  buildGraph({ state: e.state, selection: null, onSelect: () => {}, playing })

describe('kafka graph', () => {
  it('creates nodes for producers, topics, groups and brokers', () => {
    const { nodes } = graphOf(make())
    expect(nodes.map((n) => n.id).sort()).toEqual(
      ['broker:0', 'broker:1', 'broker:2', 'group:billing', 'producer:producer-1', 'topic:orders'].sort(),
    )
  })

  it('connects the producer to every partition and partitions to their owners', () => {
    const e = make()
    e.step(30)
    const { edges } = graphOf(e)
    const produce = edges.filter((x) => x.id.startsWith('e:p:'))
    const consume = edges.filter((x) => x.id.startsWith('e:c:'))
    expect(produce).toHaveLength(6)
    expect(consume).toHaveLength(6)
    expect(produce.every((x) => (x.data?.rate ?? 0) > 0)).toBe(true)
    expect(consume[0].targetHandle).toMatch(/^m:billing-c\d$/)
  })

  it('drops consume edges while the group rebalances', () => {
    const e = make()
    e.step(10)
    e.dispatch({ type: 'addConsumer', groupId: 'billing' })
    expect(graphOf(e).edges.filter((x) => x.id.startsWith('e:c:'))).toHaveLength(0)
  })

  it('marks lagging partitions', () => {
    const e = make({
      producers: [producerDefaults('producer-1', 'orders', { rate: 400 })],
      groups: [groupDefaults('billing', 'orders', { processingRate: 5 })],
    })
    e.step(100)
    const consume = graphOf(e).edges.filter((x) => x.id.startsWith('e:c:'))
    expect(consume.some((x) => x.data?.tone === 'critical')).toBe(true)
    expect(consume.every((x) => x.data?.label?.startsWith('lag'))).toBe(true)
    expect(LAG_WARN).toBeGreaterThan(0)
  })

  it('stops animating when paused', () => {
    const e = make()
    e.step(20)
    expect(graphOf(e, false).edges.every((x) => x.data?.playing === false)).toBe(true)
  })
})
