import { SimulationEngine } from '@/engine'
import { DEFAULT_KAFKA_CONFIG, kafkaModel } from '@/visualisations/kafka/model'
import { isKafkaConfig, isKafkaInput, KAFKA_SCENARIOS } from '@/visualisations/kafka/scenarios'
import { applyEngine, captureEngine, MAX_SHARED_TICK, mergeConfig } from './engineShare'

const base = { config: DEFAULT_KAFKA_CONFIG, seed: 'kafka' }
const validate = { config: isKafkaConfig, input: isKafkaInput }

function fresh() {
  return new SimulationEngine(kafkaModel, DEFAULT_KAFKA_CONFIG, { seed: 'kafka' })
}

describe('engine share', () => {
  it('captures and restores an engine with user inputs exactly', () => {
    const a = fresh()
    const sc = KAFKA_SCENARIOS.find((s) => s.id === 'consumer-lag')!
    a.load(sc.config, sc.seed, sc.script)
    a.step(50)
    a.dispatch({ type: 'killBroker', brokerId: 2 })
    a.step(40)

    // JSON orqali o'tkazamiz — havolada shunday bo'ladi
    const shared = JSON.parse(JSON.stringify(captureEngine(a, sc.id)))
    const b = fresh()
    const restored = applyEngine(b, shared, KAFKA_SCENARIOS, base, validate)

    expect(restored?.id).toBe('consumer-lag')
    expect(b.tick).toBe(90)
    expect(JSON.stringify(b.state)).toBe(JSON.stringify(a.state))
  })

  it('loads a preset scenario from just its id (lesson format)', () => {
    const e = fresh()
    const sc = applyEngine(e, { sc: 'broker-failure' }, KAFKA_SCENARIOS, base, validate)
    expect(sc?.id).toBe('broker-failure')
    expect(e.tick).toBe(0)
    expect(e.recordedInputs.length).toBe(sc!.script.length)
  })

  it('falls back to the base config when the shared config is invalid', () => {
    const e = fresh()
    applyEngine(e, { sc: null, cfg: { topics: 'nope' }, in: [{ tick: 1, input: { type: 'bogus' } }] }, KAFKA_SCENARIOS, base, validate)
    expect(e.currentConfig).toEqual(DEFAULT_KAFKA_CONFIG)
    expect(e.recordedInputs).toHaveLength(0)
  })

  it('clamps ticks from untrusted links', () => {
    const e = new SimulationEngine(kafkaModel, DEFAULT_KAFKA_CONFIG, { seed: 'kafka' })
    const seek = vi.spyOn(e, 'seek').mockImplementation(() => {})
    applyEngine(e, { sc: 'healthy', t: 1e12 }, KAFKA_SCENARIOS, base, validate)
    expect(seek).toHaveBeenCalledWith(MAX_SHARED_TICK)
  })

  it('mergeConfig keeps only known keys with matching types', () => {
    const merged = mergeConfig({ a: 1, b: 'x', c: [1], d: null as number | null }, { a: 'str', b: 'y', c: [2, 3], d: 5, evil: true })
    expect(merged).toEqual({ a: 1, b: 'y', c: [2, 3], d: 5 })
  })
})
