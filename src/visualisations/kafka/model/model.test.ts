import { SimulationEngine } from '@/engine'
import { DEFAULT_KAFKA_CONFIG, groupDefaults, producerDefaults } from './defaults'
import { kafkaModel } from './model'
import { idleConsumers, offlinePartitions, totalLag, underReplicatedPartitions } from './selectors'
import type { KafkaConfig, KafkaState } from './types'

function make(over: Partial<KafkaConfig> = {}, seed = 'kafka') {
  return new SimulationEngine(kafkaModel, { ...DEFAULT_KAFKA_CONFIG, ...over }, { seed })
}

const group = (s: KafkaState, id = 'billing') => s.groups[id]
const producer = (s: KafkaState, id = 'producer-1') => s.producers[id]

describe('kafka model: steady state', () => {
  it('keeps up when consumers are faster than producers', () => {
    const e = make()
    e.step(300)
    const s = e.state
    expect(s.totals.failed).toBe(0)
    expect(s.totals.produced).toBeGreaterThan(1400)
    expect(totalLag(s, group(s))).toBeLessThan(60)
    expect(group(s).duplicates).toBe(0)
    expect(underReplicatedPartitions(s)).toEqual([])
  })

  it('assigns all partitions with the range assignor', () => {
    const e = make()
    const g = group(e.state)
    expect(g.phase).toBe('Stable')
    expect(g.members.map((m) => m.assigned.length)).toEqual([2, 2, 2])
  })

  it('never lets consumers read past the high watermark', () => {
    const e = make()
    for (let i = 0; i < 100; i++) {
      e.step()
      for (const [pid, pos] of Object.entries(group(e.state).position)) {
        expect(pos).toBeLessThanOrEqual(e.state.partitions[pid].highWatermark)
      }
    }
  })

  it('is deterministic for the same seed', () => {
    const a = make()
    const b = make()
    a.step(200)
    b.step(200)
    expect(a.state).toEqual(b.state)
  })
})

describe('kafka model: scenarios', () => {
  it('lag grows when producers outpace consumers', () => {
    const e = make({ producers: [producerDefaults('producer-1', 'orders', { rate: 200 })] })
    e.step(100)
    const lag1 = totalLag(e.state, group(e.state))
    e.step(100)
    const lag2 = totalLag(e.state, group(e.state))
    expect(lag2).toBeGreaterThan(lag1 + 500)
  })

  it('retention deletes unread messages when lag exceeds it', () => {
    const e = make({
      topics: [{ name: 'orders', partitions: 3, replicationFactor: 3, retentionMessages: 100 }],
      producers: [producerDefaults('producer-1', 'orders', { rate: 300 })],
      groups: [groupDefaults('billing', 'orders', { consumers: 1, processingRate: 20 })],
    })
    e.step(200)
    expect(group(e.state).skipped).toBeGreaterThan(0)
    expect(e.state.totals.expired).toBeGreaterThan(0)
    expect(e.log.some((l) => l.message.includes('retention'))).toBe(true)
  })

  it('extra consumers sit idle', () => {
    const e = make({ groups: [groupDefaults('billing', 'orders', { consumers: 8 })] })
    expect(idleConsumers(group(e.state))).toHaveLength(2)
  })

  it('adding a consumer pauses the group for a rebalance', () => {
    const e = make()
    e.step(50)
    const gen = group(e.state).generation
    e.dispatch({ type: 'addConsumer', groupId: 'billing' })
    expect(group(e.state).phase).toBe('Rebalancing')
    const consumedBefore = group(e.state).consumed
    e.step(DEFAULT_KAFKA_CONFIG.rebalanceTicks - 1)
    expect(group(e.state).consumed).toBe(consumedBefore)
    e.step(2)
    const g = group(e.state)
    expect(g.phase).toBe('Stable')
    expect(g.generation).toBe(gen + 1)
    expect(g.members.every((m) => m.assigned.length > 0)).toBe(true)
  })

  it('a crashed consumer is removed after session timeout and its work is reprocessed', () => {
    const e = make({ groups: [groupDefaults('billing', 'orders', { commitIntervalTicks: 50 })] })
    e.step(70)
    e.dispatch({ type: 'killConsumer', groupId: 'billing', memberId: 'billing-c1' })
    e.step(DEFAULT_KAFKA_CONFIG.sessionTimeoutTicks - 5)
    expect(group(e.state).members).toHaveLength(3)
    e.step(10)
    expect(group(e.state).members).toHaveLength(2)
    e.step(DEFAULT_KAFKA_CONFIG.rebalanceTicks + 50)
    expect(group(e.state).duplicates).toBeGreaterThan(0)
  })

  it('a frozen consumer is kicked after max.poll.interval', () => {
    const e = make()
    e.step(10)
    e.dispatch({ type: 'freezeConsumer', groupId: 'billing', memberId: 'billing-c2', frozen: true })
    e.step(DEFAULT_KAFKA_CONFIG.maxPollIntervalTicks + 1)
    expect(group(e.state).members.map((m) => m.id)).not.toContain('billing-c2')
    expect(group(e.state).rebalances).toBe(1)
  })

  it('hot key overloads a single partition', () => {
    const e = make({
      producers: [producerDefaults('producer-1', 'orders', { keyMode: 'hot', hotKeyRatio: 0.9, rate: 100 })],
      groups: [],
    })
    e.step(200)
    const sizes = e.state.topics.orders.partitions.map((pid) => e.state.partitions[pid].messages.length)
    const max = Math.max(...sizes)
    const total = sizes.reduce((a, b) => a + b, 0)
    expect(max / total).toBeGreaterThan(0.85)
  })
})

describe('kafka model: brokers and replication', () => {
  it('elects a new leader from the ISR when a leader broker dies', () => {
    const e = make()
    e.step(50)
    const led = Object.values(e.state.partitions).filter((p) => p.leader === 0).map((p) => p.id)
    expect(led.length).toBeGreaterThan(0)
    e.dispatch({ type: 'killBroker', brokerId: 0 })
    for (const pid of led) {
      const p = e.state.partitions[pid]
      expect(p.leader).not.toBe(0)
      expect(p.leader).not.toBeNull()
      expect(p.isr).not.toContain(0)
    }
    e.step(100)
    // RF=3, min.insync=2: bitta broker yiqilsa ham acks=all ishlayveradi.
    // Faqat failover paytida tasdiqlanmagan xabarlar xato oladi (producer ularni qayta yuboradi).
    expect(producer(e.state).failed).toBe(e.state.totals.lost)
    expect(producer(e.state).lastError ?? '').not.toMatch(/NotEnoughReplicas/)
  })

  it('acks=all fails with NotEnoughReplicas when ISR drops below min.insync', () => {
    const e = make()
    e.step(20)
    e.dispatch({ type: 'killBroker', brokerId: 1 })
    e.dispatch({ type: 'killBroker', brokerId: 2 })
    e.step(20)
    expect(producer(e.state).failed).toBeGreaterThan(0)
    expect(producer(e.state).lastError).toMatch(/NotEnoughReplicas/)
  })

  it('acks=1 keeps writing with a single replica', () => {
    const e = make({ producers: [producerDefaults('producer-1', 'orders', { acks: 1 })] })
    e.step(20)
    e.dispatch({ type: 'killBroker', brokerId: 1 })
    e.dispatch({ type: 'killBroker', brokerId: 2 })
    const before = producer(e.state).failed
    e.step(20)
    expect(producer(e.state).failed).toBe(before)
  })

  it('acks=1 can lose acknowledged messages on leader failover', () => {
    const e = make({ producers: [producerDefaults('producer-1', 'orders', { acks: 1, rate: 300 })] })
    e.step(50)
    e.dispatch({ type: 'killBroker', brokerId: 0 })
    expect(e.state.totals.lost).toBeGreaterThan(0)
  })

  it('acks=all never acks a message that is later lost', () => {
    const e = make({ producers: [producerDefaults('producer-1', 'orders', { acks: 'all', rate: 300 })] })
    e.step(50)
    const ackedBefore = producer(e.state).acked
    e.dispatch({ type: 'killBroker', brokerId: 0 })
    const lost = e.state.totals.lost
    expect(lost).toBeGreaterThan(0)
    // yo'qolganlar producer'da xato sifatida ko'rinadi, ack qilinganlar soni o'zgarmaydi
    expect(producer(e.state).failed).toBe(lost)
    expect(producer(e.state).acked).toBe(ackedBefore)
  })

  it('a partition goes offline when all ISR replicas die and returns on restart', () => {
    const e = make({ producers: [producerDefaults('producer-1', 'orders', { acks: 1 })] })
    e.step(20)
    e.dispatch({ type: 'killBroker', brokerId: 0 })
    e.dispatch({ type: 'killBroker', brokerId: 1 })
    e.dispatch({ type: 'killBroker', brokerId: 2 })
    expect(offlinePartitions(e.state)).toHaveLength(6)
    e.step(10)
    expect(producer(e.state).lastError).toMatch(/offline/)
    e.dispatch({ type: 'restartBroker', brokerId: 2 })
    expect(offlinePartitions(e.state)).toHaveLength(0)
  })

  it('a slow follower drops out of the ISR and rejoins after recovery', () => {
    const e = make({ producers: [producerDefaults('producer-1', 'orders', { rate: 400, acks: 1 })] })
    e.step(10)
    e.dispatch({ type: 'setBrokerSlow', brokerId: 2, slow: true })
    e.step(DEFAULT_KAFKA_CONFIG.replicaLagMaxTicks + 20)
    expect(underReplicatedPartitions(e.state).length).toBeGreaterThan(0)
    e.dispatch({ type: 'setBrokerSlow', brokerId: 2, slow: false })
    e.dispatch({ type: 'setProducer', id: 'producer-1', patch: { rate: 50 } })
    e.step(200)
    expect(underReplicatedPartitions(e.state)).toEqual([])
  })

  it('a restarted broker catches up and rejoins the ISR', () => {
    const e = make()
    e.step(20)
    e.dispatch({ type: 'killBroker', brokerId: 1 })
    e.step(50)
    e.dispatch({ type: 'restartBroker', brokerId: 1 })
    e.step(50)
    expect(underReplicatedPartitions(e.state)).toEqual([])
  })
})

describe('kafka model: inputs', () => {
  it('adding partitions triggers a rebalance that covers them', () => {
    const e = make()
    e.step(10)
    e.dispatch({ type: 'addPartitions', topic: 'orders', count: 3 })
    expect(e.state.topics.orders.partitions).toHaveLength(9)
    e.step(DEFAULT_KAFKA_CONFIG.rebalanceTicks + 1)
    const assigned = group(e.state).members.flatMap((m) => m.assigned)
    expect(assigned.sort()).toEqual([...e.state.topics.orders.partitions].sort())
  })

  it('maxInFlight blocks a producer when acks never arrive', () => {
    const e = make({
      minInsyncReplicas: 1,
      producers: [producerDefaults('producer-1', 'orders', { rate: 500, maxInFlight: 50 })],
    })
    e.step(5)
    e.dispatch({ type: 'setBrokerSlow', brokerId: 0, slow: true })
    e.dispatch({ type: 'setBrokerSlow', brokerId: 1, slow: true })
    e.dispatch({ type: 'setBrokerSlow', brokerId: 2, slow: true })
    e.step(30)
    expect(producer(e.state).throttled).toBeGreaterThan(0)
  })

  it('replays recorded chaos identically after rewind', () => {
    const e = make()
    e.step(30)
    e.dispatch({ type: 'killBroker', brokerId: 0 })
    e.dispatch({ type: 'addConsumer', groupId: 'billing' })
    e.step(40)
    e.dispatch({ type: 'restartBroker', brokerId: 0 })
    e.step(80)
    const final = structuredClone(e.state)
    e.seek(10)
    e.seek(150)
    expect(e.state).toEqual(final)
  })
})
