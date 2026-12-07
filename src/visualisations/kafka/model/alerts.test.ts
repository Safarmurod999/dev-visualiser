import { SimulationEngine } from '@/engine'
import { computeAlerts } from './alerts'
import { DEFAULT_KAFKA_CONFIG, groupDefaults, producerDefaults } from './defaults'
import { kafkaModel } from './model'
import type { KafkaConfig } from './types'

const make = (over: Partial<KafkaConfig> = {}) =>
  new SimulationEngine(kafkaModel, { ...DEFAULT_KAFKA_CONFIG, ...over }, { seed: 'alerts' })
const ids = (e: ReturnType<typeof make>) => computeAlerts(e.state).map((a) => a.id)

describe('kafka alerts', () => {
  it('is quiet for a healthy cluster', () => {
    const e = make()
    e.step(200)
    expect(computeAlerts(e.state)).toEqual([])
  })

  it('warns about growing lag, then critical lag', () => {
    const e = make({ producers: [producerDefaults('producer-1', 'orders', { rate: 120 })] })
    e.step(80)
    expect(ids(e)).toContain('lag:billing')
    e.step(300)
    const lag = computeAlerts(e.state).find((a) => a.id === 'lag:billing')
    expect(lag?.severity).toBe('critical')
  })

  it('reports idle consumers', () => {
    const e = make({ groups: [groupDefaults('billing', 'orders', { consumers: 8 })] })
    e.step(5)
    expect(ids(e)).toContain('idle:billing')
  })

  it('reports under-replication and offline partitions, critical first', () => {
    const e = make({ producers: [producerDefaults('producer-1', 'orders', { acks: 1 })] })
    e.step(10)
    e.dispatch({ type: 'killBroker', brokerId: 0 })
    expect(ids(e)).toContain('under-replicated')
    e.dispatch({ type: 'killBroker', brokerId: 1 })
    e.dispatch({ type: 'killBroker', brokerId: 2 })
    const alerts = computeAlerts(e.state)
    expect(alerts[0].severity).toBe('critical')
    expect(alerts.map((a) => a.id)).toContain('offline')
  })

  it('detects a hot partition', () => {
    const e = make({ producers: [producerDefaults('producer-1', 'orders', { keyMode: 'hot', hotKeyRatio: 0.9 })] })
    e.step(60)
    expect(ids(e)).toContain('hot:orders')
  })

  it('applies topic and cluster settings', () => {
    const e = make()
    e.dispatch({ type: 'setTopic', topic: 'orders', patch: { retentionMessages: 10 } })
    e.dispatch({ type: 'setCluster', patch: { minInsyncReplicas: 3 } })
    expect(e.state.topics.orders.config.retentionMessages).toBe(10)
    expect(e.state.config.minInsyncReplicas).toBe(3)
    e.step(50)
    expect(e.state.totals.expired).toBeGreaterThan(0)
  })
})
