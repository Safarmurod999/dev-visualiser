import { SimulationEngine } from '@/engine'
import {
  backoffDelay,
  breaker,
  DEFAULT_RESILIENCE_CONFIG,
  isResilienceConfig,
  isResilienceInput,
  policy,
  resilienceModel,
  TICKS_PER_SECOND,
  type ResilienceConfig,
  type ResilienceInput,
} from './model'
import { RESILIENCE_SCENARIOS } from './presets'

const make = (tweak: (c: ResilienceConfig) => void = () => {}, seed = 'r') => {
  const cfg = structuredClone(DEFAULT_RESILIENCE_CONFIG)
  tweak(cfg)
  return new SimulationEngine(resilienceModel, cfg, { seed })
}
type E = ReturnType<typeof make>
const sec = (n: number) => n * TICKS_PER_SECOND
const send = (e: E, i: ResilienceInput) => e.dispatch(i)
/** Oxirgi `n` grafik nuqtasidagi o'rtacha qiymat. */
const avg = (e: E, key: 'ok' | 'errors' | 'fallback' | 'loadC' | 'users' | 'p99', n = 10) => {
  const h = e.state.history.slice(-n)
  return h.reduce((a, p) => a + p[key], 0) / h.length
}

describe('resilience: basics', () => {
  it('serves everything when healthy', () => {
    const e = make()
    e.step(sec(10))
    const t = e.state.totals
    expect(t.errors).toBe(0)
    expect(t.ok / t.users).toBeGreaterThan(0.97)
    expect(avg(e, 'loadC')).toBeCloseTo(avg(e, 'users'), -1)
  })

  it('is deterministic', () => {
    const run = () => {
      const e = make((c) => (c.policies.BC = policy({ retries: 2, jitter: true })))
      send(e, { type: 'setService', service: 'C', patch: { errorRate: 0.3 } })
      e.step(sec(8))
      return e.state
    }
    expect(run().history).toEqual(run().history)
  })

  it('computes backoff delays', () => {
    const p = policy({ backoff: 'exponential', baseMs: 100, maxMs: 1000 })
    expect([1, 2, 3, 4, 5].map((a) => backoffDelay(p, a, 1))).toEqual([100, 200, 400, 800, 1000])
    expect(backoffDelay({ ...p, jitter: true }, 3, 0.25)).toBe(100)
    expect(backoffDelay({ ...p, backoff: 'constant' }, 4, 1)).toBe(100)
    expect(backoffDelay({ ...p, backoff: 'none' }, 4, 1)).toBe(0)
  })
})

describe('resilience: retries', () => {
  it('retries hide transient errors but multiply load, bounded by 1 + retries', () => {
    const none = make()
    const three = make((c) => (c.policies.BC = policy({ timeoutMs: 500, retries: 3, baseMs: 20 })))
    for (const e of [none, three]) {
      send(e, { type: 'setService', service: 'C', patch: { errorRate: 0.5 } })
      e.step(sec(20))
    }
    expect(none.state.totals.errors / none.state.totals.users).toBeGreaterThan(0.4)
    expect(three.state.totals.errors / three.state.totals.users).toBeLessThan(0.12)
    const amp = avg(three, 'loadC', 30) / avg(three, 'users', 30)
    expect(amp).toBeGreaterThan(1.6) // ~1 + 0.5 + 0.25 + 0.125
    expect(amp).toBeLessThanOrEqual(4)
    // butunlay ishlamayotgan C da yuk aynan 1 + retries baravar
    const dead = make((c) => {
      c.requestRate = 50
      c.services.A.concurrency = 200
      c.services.B.concurrency = 200
      c.policies.BC = policy({ retries: 3, baseMs: 20 })
    })
    send(dead, { type: 'setService', service: 'C', patch: { errorRate: 1 } })
    dead.step(sec(20))
    expect(avg(dead, 'loadC', 30) / avg(dead, 'users', 30)).toBeCloseTo(4, 0)
  })

  it('retry budget caps the extra load', () => {
    const e = make((c) => (c.policies.BC = policy({ retries: 3, baseMs: 20, retryBudget: 0.2 })))
    send(e, { type: 'setService', service: 'C', patch: { errorRate: 1 } })
    e.step(sec(20))
    expect(avg(e, 'loadC', 30) / avg(e, 'users', 30)).toBeLessThan(1.3)
  })

  it('a slow dependency with retries on two layers cascades into a full outage', () => {
    const e = make((c) => {
      c.policies.AB = policy({ timeoutMs: 2000, retries: 3 })
      c.policies.BC = policy({ timeoutMs: 500, retries: 3 })
    })
    e.step(sec(3))
    send(e, { type: 'setService', service: 'C', patch: { slowdown: 4 } })
    e.step(sec(12))
    expect(avg(e, 'ok')).toBeLessThan(5)
    // B va A worker'lari kutib qotgan
    expect(e.state.services.B.workers.length).toBe(e.state.services.B.cfg.concurrency)
    expect(e.state.services.A.workers.length).toBe(e.state.services.A.cfg.concurrency)
    expect(e.state.totals.wasted).toBeGreaterThan(100)
  })

  it('jitter lowers the recovery spike after a synchronised failure (thundering herd)', () => {
    const peak = (jitter: boolean) => {
      const sc = RESILIENCE_SCENARIOS.find((s) => s.id === 'thundering-herd')!
      const cfg = structuredClone(sc.config)
      cfg.policies.BC.jitter = jitter
      const e = new SimulationEngine(resilienceModel, cfg, { seed: 'herd' })
      e.load(cfg, 'herd', sc.script.filter((r) => r.tick < sec(15)))
      let max = 0
      for (let i = 0; i < sec(15); i++) {
        e.step(1)
        if (e.tick > sec(5)) max = Math.max(max, e.state.tickAttempts.BC)
      }
      return max
    }
    const without = peak(false)
    const withJitter = peak(true)
    expect(without).toBeGreaterThan(60)
    expect(withJitter * 3).toBeLessThan(without)
  })
})

describe('resilience: circuit breaker', () => {
  const withBreaker = (o = {}) =>
    make((c) => (c.policies.BC = policy({ timeoutMs: 500, breaker: breaker({ enabled: true, minCalls: 20, failureRate: 0.5, openMs: 2000, probes: 3, ...o }) })))

  it('goes closed → open → half-open → open while C is broken, then closes', () => {
    const e = withBreaker()
    e.step(sec(3))
    send(e, { type: 'setService', service: 'C', patch: { errorRate: 1 } })
    e.step(sec(8))
    const seq = () => e.state.breakers.BC.transitions.map((t) => `${t.from}>${t.to}`)
    expect(seq().slice(0, 3)).toEqual(['closed>open', 'open>half-open', 'half-open>open'])
    send(e, { type: 'setService', service: 'C', patch: { errorRate: 0 } })
    e.step(sec(5))
    expect(seq().slice(-2)).toEqual(['open>half-open', 'half-open>closed'])
    expect(e.state.breakers.BC.state).toBe('closed')
  })

  it('stays closed below the minimum number of calls', () => {
    const e = withBreaker({ minCalls: 10_000 })
    send(e, { type: 'setService', service: 'C', patch: { errorRate: 1 } })
    e.step(sec(5))
    expect(e.state.breakers.BC.transitions).toHaveLength(0)
  })

  it('open breaker short-circuits: C gets (almost) no traffic and B answers fast', () => {
    const e = withBreaker({ openMs: 10_000 })
    e.step(sec(2))
    send(e, { type: 'setService', service: 'C', patch: { slowdown: 20 } })
    e.step(sec(6))
    expect(e.state.breakers.BC.state).toBe('open')
    e.step(sec(3))
    expect(avg(e, 'loadC', 4)).toBe(0)
    expect(avg(e, 'p99', 4)).toBeLessThan(100)
    expect(e.state.edges.BC.shortCircuited).toBeGreaterThan(100)
  })

  it('only `probes` calls pass in half-open', () => {
    const e = withBreaker({ probes: 2, openMs: 1000 })
    send(e, { type: 'setService', service: 'C', patch: { slowdown: 1000 } })
    e.step(sec(3))
    // half-open paytida C ga 2 tadan ko'p yangi chaqiruv bormaydi
    let maxProbes = 0
    for (let i = 0; i < sec(5); i++) {
      e.step(1)
      const b = e.state.breakers.BC
      if (b.state === 'half-open') maxProbes = Math.max(maxProbes, b.probesInFlight)
    }
    expect(maxProbes).toBeLessThanOrEqual(2)
    expect(maxProbes).toBeGreaterThan(0)
  })

  it('fallback turns failures into degraded answers', () => {
    const e = make((c) => (c.policies.BC = policy({ timeoutMs: 500, fallback: true, breaker: breaker({ enabled: true }) })))
    send(e, { type: 'setService', service: 'C', patch: { down: true } })
    e.step(sec(10))
    expect(e.state.totals.errors).toBe(0)
    expect(avg(e, 'fallback')).toBeGreaterThan(80)
  })
})

describe('resilience: timeouts and bulkheads', () => {
  it('a long timeout on a hung dependency exhausts the caller’s workers; a short one does not', () => {
    const run = (timeoutMs: number) => {
      const e = make((c) => (c.policies.BC = policy({ timeoutMs })))
      send(e, { type: 'setService', service: 'C', patch: { slowdown: 1000 } })
      e.step(sec(8))
      return e
    }
    const long = run(10_000)
    const short = run(300)
    expect(long.state.services.B.workers.length).toBe(32)
    expect(long.state.services.B.queue.length).toBeGreaterThan(100)
    expect(short.state.services.B.workers.length).toBeLessThan(32)
    expect(short.state.services.B.queue.length).toBe(0)
  })

  it('bulkhead limits concurrent calls to the dependency', () => {
    const e = make((c) => (c.policies.BC = policy({ timeoutMs: 5000, bulkhead: 5 })))
    send(e, { type: 'setService', service: 'C', patch: { slowdown: 1000 } })
    e.step(sec(5))
    expect(e.state.edges.BC.inFlight).toBeLessThanOrEqual(5)
    expect(e.state.edges.BC.shortCircuited).toBeGreaterThan(100)
    // B o'zi tirik qoladi: worker'lari C ni kutib qotmagan
    expect(e.state.services.B.workers.length).toBeLessThan(32)
  })

  it('a crash drops in-flight work and callers see errors at once', () => {
    const e = make()
    e.step(sec(3))
    send(e, { type: 'setService', service: 'C', patch: { down: true } })
    e.step(1)
    expect(e.state.services.C.workers).toHaveLength(0)
    e.step(sec(2))
    expect(avg(e, 'errors', 2)).toBeGreaterThan(80)
    send(e, { type: 'setService', service: 'C', patch: { down: false } })
    e.step(sec(3))
    expect(avg(e, 'ok', 2)).toBeGreaterThan(80)
  })
})

describe('resilience: validation and scenarios', () => {
  it('accepts the default and every scenario', () => {
    expect(isResilienceConfig(DEFAULT_RESILIENCE_CONFIG)).toBe(true)
    for (const sc of RESILIENCE_SCENARIOS) {
      expect(isResilienceConfig(sc.config), sc.id).toBe(true)
      for (const r of sc.script) expect(isResilienceInput(r.input), `${sc.id}: ${JSON.stringify(r.input)}`).toBe(true)
    }
  })

  it('rejects malformed configs and inputs', () => {
    const bad = structuredClone(DEFAULT_RESILIENCE_CONFIG) as unknown as Record<string, unknown>
    bad.requestRate = -1
    expect(isResilienceConfig(bad)).toBe(false)
    expect(isResilienceInput({ type: 'setPolicy', edge: 'AB', patch: { retries: 99 } })).toBe(false)
    expect(isResilienceInput({ type: 'setPolicy', edge: 'XY', patch: {} })).toBe(false)
    expect(isResilienceInput({ type: 'setService', service: 'C', patch: { name: 'x' } })).toBe(false)
    expect(isResilienceInput({ type: 'setBreaker', edge: 'BC', patch: { failureRate: 2 } })).toBe(false)
    expect(isResilienceInput({ type: 'setService', service: 'C', patch: { down: true } })).toBe(true)
  })

  it('every scenario runs for 40 seconds', () => {
    for (const sc of RESILIENCE_SCENARIOS) {
      const e = new SimulationEngine(resilienceModel, sc.config, { seed: sc.seed })
      e.load(sc.config, sc.seed, sc.script)
      e.step(sec(40))
      expect(e.state.totals.users, sc.id).toBeGreaterThan(1000)
    }
  })
})
