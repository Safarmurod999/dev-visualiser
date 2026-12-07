import { SimulationEngine } from '@/engine'
import { computeAlerts, DEFAULT_KAFKA_CONFIG, idleConsumers, kafkaModel, totalLag, type KafkaState } from '../model'
import { getKafkaScenario, KAFKA_SCENARIOS } from './presets'
import { parseKafkaScenario } from './validate'

function run(id: string) {
  const sc = getKafkaScenario(id)!
  const e = new SimulationEngine(kafkaModel, sc.config, { seed: sc.seed })
  e.load(sc.config, sc.seed, sc.script)
  return { e, sc, at: (sec: number) => (e.seek(sec * 10), e.state) }
}
const lag = (s: KafkaState) => totalLag(s, s.groups.billing)
const alertIds = (s: KafkaState) => computeAlerts(s).map((a) => a.id)

describe('kafka scenarios', () => {
  it('all presets are valid, unique and round-trip through JSON', () => {
    const ids = KAFKA_SCENARIOS.map((x) => x.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const sc of KAFKA_SCENARIOS) {
      const back = parseKafkaScenario(JSON.stringify(sc), DEFAULT_KAFKA_CONFIG)
      expect(back.script).toEqual(sc.script)
      expect(back.narrative.length).toBeGreaterThan(2)
      const last = Math.max(...sc.narrative.map((n) => n.tick), ...sc.script.map((x) => x.tick))
      expect(sc.durationTicks).toBeGreaterThan(last)
    }
  })

  it('healthy: no alerts', () => {
    const { at } = run('healthy')
    expect(alertIds(at(30))).toEqual([])
  })

  it('consumer-lag: lag grows, then stops growing after scaling out', () => {
    const { at } = run('consumer-lag')
    const l30 = lag(at(30))
    expect(l30).toBeGreaterThan(1000)
    const l45 = lag(at(45))
    const l65 = lag(at(65))
    expect(Math.abs(l65 - l45)).toBeLessThan(400)
  })

  it('retention-loss: unread messages are skipped', () => {
    const { at } = run('retention-loss')
    expect(at(25).groups.billing.skipped).toBeGreaterThan(0)
  })

  it('idle-consumers: two idle, none after adding partitions', () => {
    const { at } = run('idle-consumers')
    expect(idleConsumers(at(15).groups.billing)).toHaveLength(2)
    expect(idleConsumers(at(30).groups.billing)).toHaveLength(0)
  })

  it('rebalance-storm: many rebalances', () => {
    const { at } = run('rebalance-storm')
    expect(at(30).groups.billing.rebalances).toBe(6)
  })

  it('broker-failure: leadership moves and ISR recovers', () => {
    const { at } = run('broker-failure')
    const s = at(12)
    expect(Object.values(s.partitions).every((p) => p.leader !== 0)).toBe(true)
    expect(alertIds(s)).toContain('under-replicated')
    expect(alertIds(at(40))).not.toContain('under-replicated')
  })

  it('acks-durability: acks=1 loses acknowledged messages, acks=all reports errors', () => {
    const { at } = run('acks-durability')
    const s = at(15)
    expect(s.totals.lost).toBeGreaterThan(0)
    expect(s.producers['safe-acksall'].failed).toBeGreaterThan(0)
    expect(s.producers['fast-acks1'].failed).toBe(0)
  })

  it('min-isr: writes rejected while ISR < 2, then resume', () => {
    const { at } = run('min-isr')
    const s = at(25)
    expect(s.producers['producer-1'].lastError).toMatch(/NotEnoughReplicas/)
    const failedAt35 = at(36).producers['producer-1'].failed
    expect(at(44).producers['producer-1'].failed).toBe(failedAt35)
  })

  it('hot-partition: adding consumers does not fix the hot partition', () => {
    const { at } = run('hot-partition')
    expect(alertIds(at(15))).toContain('hot:orders')
    const l20 = lag(at(20))
    expect(lag(at(40))).toBeGreaterThan(l20)
  })

  it('slow-consumer: frozen member is kicked after max.poll.interval', () => {
    const { at } = run('slow-consumer')
    expect(at(30).groups.billing.members.map((m) => m.id)).toContain('billing-c2')
    expect(at(40).groups.billing.members.map((m) => m.id)).not.toContain('billing-c2')
  })

  it('crash-duplicates: duplicates after the crashed member is replaced', () => {
    const { at } = run('crash-duplicates')
    expect(at(30).groups.billing.duplicates).toBeGreaterThan(0)
  })

  it('poison-message: crash loop, then recovery with DLQ', () => {
    const { at } = run('poison-message')
    const s = at(38)
    expect(s.groups.billing.poisonCrashes).toBeGreaterThanOrEqual(2)
    const end = at(75)
    expect(end.groups.billing.deadLettered).toBe(1)
    expect(lag(end)).toBeLessThan(100)
  })

  it('slow-network: producer gets blocked, then recovers', () => {
    const { at } = run('slow-network')
    const s = at(15)
    expect(s.producers['producer-1'].throttled).toBeGreaterThan(0)
    expect(at(40).producers['producer-1'].blocked).toBe(false)
  })

  it('traffic-burst: lag spikes and drains', () => {
    const { at } = run('traffic-burst')
    expect(lag(at(18))).toBeGreaterThan(800)
    expect(lag(at(55))).toBeLessThan(60)
  })
})
