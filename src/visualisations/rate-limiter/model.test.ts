import { SimulationEngine } from '@/engine'
import {
  bucketKey,
  decide,
  DEFAULT_RATE_LIMITER_CONFIG,
  effective,
  isRateLimiterConfig,
  isRateLimiterInput,
  lane,
  rateLimiterModel,
  traffic,
  TICKS_PER_SECOND,
  type Algo,
  type Bucket,
  type LaneConfig,
  type RateLimiterConfig,
} from './model'
import { RATE_LIMITER_SCENARIOS } from './presets'

const bucket = (capacity = 10): Bucket => ({
  key: 'k',
  instance: 0,
  client: 0,
  tokens: capacity,
  last: 0,
  queue: [],
  nextDrain: 0,
  windowStart: 0,
  count: 0,
  prevCount: 0,
  log: [],
})

/** Berilgan vaqtlardagi so'rovlar uchun qarorlar. */
function run(algo: Algo, times: number[], o: { limit?: number; windowMs?: number; capacity?: number } = {}) {
  const { limit = 10, windowMs = 1000, capacity = 10 } = o
  const b = bucket(capacity)
  return times.map((t) => {
    const d = decide(b, algo, limit, windowMs, capacity, t)
    if (d === 'queue') b.queue.push({ at: t, client: 0 })
    return d
  })
}
const count = (ds: string[], d: string) => ds.filter((x) => x === d).length
const burst = (start: number, n: number, gap = 1) => Array.from({ length: n }, (_, i) => start + i * gap)

const make = (tr: Parameters<typeof traffic>[0], lanes: Partial<LaneConfig>[], seed = 'rl') => {
  const cfg: RateLimiterConfig = { traffic: traffic(tr), lanes: lanes.map((l) => lane(l)) }
  return new SimulationEngine(rateLimiterModel, cfg, { seed })
}
const sec = (n: number) => n * TICKS_PER_SECOND

describe('rate limiter: algorithms (unit)', () => {
  it('token bucket allows a burst up to capacity, then refills at the rate', () => {
    const ds = run('token-bucket', burst(0, 15))
    expect(count(ds, 'allow')).toBe(10)
    // 500 ms -> 5 ta yangi token
    const b = bucket()
    for (const t of burst(0, 10)) decide(b, 'token-bucket', 10, 1000, 10, t)
    expect(decide(b, 'token-bucket', 10, 1000, 10, 50)).toBe('reject')
    const later = burst(510, 6).map((t) => decide(b, 'token-bucket', 10, 1000, 10, t))
    expect(count(later, 'allow')).toBe(5)
  })

  it('token bucket never exceeds capacity after a long idle', () => {
    const b = bucket(5)
    decide(b, 'token-bucket', 10, 1000, 5, 60_000)
    expect(b.tokens).toBeLessThanOrEqual(5)
  })

  it('leaky bucket allows one, queues up to capacity, rejects the rest', () => {
    const ds = run('leaky-bucket', burst(0, 15), { capacity: 10 })
    expect(ds[0]).toBe('allow')
    expect(count(ds, 'queue')).toBe(10)
    expect(count(ds, 'reject')).toBe(4)
  })

  it('leaky bucket with zero queue acts as a meter', () => {
    const ds = run('leaky-bucket', [0, 50, 100, 150, 200], { capacity: 0 })
    expect(ds).toEqual(['allow', 'reject', 'allow', 'reject', 'allow'])
  })

  it('fixed window resets exactly at the boundary (2x burst)', () => {
    const ds = run('fixed-window', [...burst(900, 10, 10), ...burst(1000, 10, 10)])
    expect(count(ds, 'allow')).toBe(20)
    const inside = run('fixed-window', burst(100, 20, 10))
    expect(count(inside, 'allow')).toBe(10)
  })

  it('sliding log never allows more than limit in any window', () => {
    const ds = run('sliding-log', [...burst(900, 10, 10), ...burst(1000, 10, 10)])
    expect(count(ds, 'allow')).toBe(10)
    // eski yozuvlar oynadan chiqqach yana ruxsat
    const b = bucket()
    for (const t of burst(0, 10)) decide(b, 'sliding-log', 10, 1000, 10, t)
    expect(decide(b, 'sliding-log', 10, 1000, 10, 999)).toBe('reject')
    expect(decide(b, 'sliding-log', 10, 1000, 10, 1001)).toBe('allow')
  })

  it('sliding counter weights the previous window', () => {
    const b = bucket()
    for (const t of burst(500, 10)) decide(b, 'sliding-counter', 10, 1000, 10, t)
    // 1250 ms: oldingi oyna 10 × 0.75 = 7.5 -> 2 ta joy bor (7.5, 8.5 < 10; 9.5 < 10 -> 3)
    const ds = burst(1250, 5, 0).map((t) => decide(b, 'sliding-counter', 10, 1000, 10, t))
    expect(count(ds, 'allow')).toBe(3)
    // bir oyna o'tkazib yuborilsa, oldingi hisob nolga tushadi
    const c = bucket()
    for (const t of burst(100, 10)) decide(c, 'sliding-counter', 10, 1000, 10, t)
    expect(decide(c, 'sliding-counter', 10, 1000, 10, 2100)).toBe('allow')
    expect(c.prevCount).toBe(0)
  })

  it('sliding counter allows less than fixed window at the boundary', () => {
    const times = [...burst(900, 10, 10), ...burst(1000, 10, 10)]
    const fixed = count(run('fixed-window', times), 'allow')
    const counter = count(run('sliding-counter', times), 'allow')
    expect(counter).toBeLessThan(fixed)
    expect(counter).toBeGreaterThanOrEqual(10)
  })

  it('builds keys and effective limits for distributed modes', () => {
    expect(bucketKey(lane({ counter: 'shared' }), 2, 1)).toBe('*|*')
    expect(bucketKey(lane({ counter: 'local', keyBy: 'client' }), 2, 1)).toBe('2|1')
    expect(effective(lane({ counter: 'split', limit: 12, capacity: 6 }), 3)).toEqual({ limit: 4, capacity: 2 })
    expect(effective(lane({ counter: 'local', limit: 12 }), 3).limit).toBe(12)
  })
})

describe('rate limiter: simulation', () => {
  it('feeds the same input stream to every lane', () => {
    const e = make({ rate: 30 }, [{ algo: 'token-bucket' }, { algo: 'sliding-log' }, { algo: 'fixed-window' }])
    e.step(sec(10))
    const arrivals = e.state.lanes.map((l) => l.totals.arrivals)
    expect(new Set(arrivals).size).toBe(1)
    expect(arrivals[0]).toBeGreaterThan(200)
    // har yo'lakda o'tgan + rad etilgan + navbatdagi = kelgan
    for (const l of e.state.lanes) expect(l.totals.allowed + l.totals.rejected).toBe(l.totals.arrivals)
  })

  it('lane results do not depend on the other lanes', () => {
    const a = make({ rate: 25 }, [{ algo: 'sliding-log' }])
    const b = make({ rate: 25 }, [{ algo: 'fixed-window' }, { algo: 'sliding-log' }])
    a.step(sec(8))
    b.step(sec(8))
    expect(b.state.lanes[1].totals).toEqual(a.state.lanes[0].totals)
  })

  it('is deterministic', () => {
    const go = () => {
      const e = make({ rate: 20, pattern: 'onoff', clients: 3, instances: 2 }, [{ algo: 'leaky-bucket' }, { algo: 'sliding-counter', counter: 'local' }])
      e.step(sec(6))
      return e.state.history
    }
    expect(go()).toEqual(go())
  })

  it('every algorithm holds the long-run rate near the limit under overload', () => {
    const algos: Algo[] = ['token-bucket', 'leaky-bucket', 'fixed-window', 'sliding-log', 'sliding-counter']
    const e = make({ rate: 30 }, algos.slice(0, 3).map((algo) => ({ algo })))
    const f = make({ rate: 30 }, algos.slice(3).map((algo) => ({ algo })))
    e.step(sec(20))
    f.step(sec(20))
    for (const l of [...e.state.lanes, ...f.state.lanes]) {
      const rate = l.totals.allowed / 20
      expect(rate).toBeGreaterThan(9)
      expect(rate).toBeLessThan(11.5)
    }
  })

  it('leaky bucket smooths output and adds delay', () => {
    const e = make({ rate: 25, pattern: 'onoff' }, [{ algo: 'leaky-bucket', capacity: 20 }, { algo: 'token-bucket' }])
    e.step(sec(15))
    const [leaky, token] = e.state.lanes
    const maxPerTick = (l: typeof leaky) => Math.max(...l.timeline.map((c) => c.allowed))
    expect(maxPerTick(leaky)).toBeLessThanOrEqual(1)
    expect(maxPerTick(token)).toBeGreaterThan(1)
    expect(leaky.totals.rejected).toBeLessThan(token.totals.rejected)
    expect(Math.max(...e.state.history.map((p) => p.d0))).toBeGreaterThan(300)
  })

  it('per-client keys protect light clients from a noisy one', () => {
    const e = make({ rate: 20, clients: 4, hotShare: 0.7 }, [
      { algo: 'token-bucket', keyBy: 'global' },
      { algo: 'token-bucket', limit: 4, capacity: 4, keyBy: 'client' },
    ])
    e.step(sec(20))
    const share = (c: { allowed: number; rejected: number }) => c.allowed / Math.max(1, c.allowed + c.rejected)
    const [global, perClient] = e.state.lanes
    expect(share(global.perClient[1])).toBeLessThan(0.75)
    expect(share(perClient.perClient[1])).toBeGreaterThan(0.95)
    expect(share(perClient.perClient[0])).toBeLessThan(0.4)
  })

  it('local counters let N instances pass N times the limit', () => {
    const e = make({ rate: 30, instances: 3 }, [
      { algo: 'sliding-counter', counter: 'shared' },
      { algo: 'sliding-counter', counter: 'local' },
      { algo: 'sliding-counter', counter: 'split' },
    ])
    e.step(sec(20))
    const [shared, local, split] = e.state.lanes.map((l) => l.totals.allowed / 20)
    expect(shared).toBeLessThan(11)
    expect(local).toBeGreaterThan(25)
    expect(split).toBeLessThan(11)
    expect(split).toBeGreaterThan(7)
  })

  it('fixed window peaks at ~2x the limit in the boundary scenario', () => {
    const sc = RATE_LIMITER_SCENARIOS.find((s) => s.id === 'window-boundary')!
    const e = new SimulationEngine(rateLimiterModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    e.step(sec(10))
    const [fixed, log, counter] = e.state.lanes.map((l) => l.peakWindow)
    expect(fixed).toBeGreaterThanOrEqual(17)
    expect(log).toBe(10)
    expect(counter).toBeGreaterThan(10)
    expect(counter).toBeLessThan(fixed)
  })

  it('handles inputs: lane changes, lane count, bursts', () => {
    const e = make({ rate: 0 }, [{ algo: 'token-bucket' }])
    e.dispatch({ type: 'setLaneCount', count: 3 })
    e.step(1)
    expect(e.state.lanes).toHaveLength(3)
    expect(new Set(e.state.config.lanes.map((l) => l.algo)).size).toBe(3)
    e.dispatch({ type: 'burst', count: 12, spreadMs: 50 })
    e.step(5)
    expect(e.state.lanes[0].totals.arrivals).toBe(12)
    e.dispatch({ type: 'setLane', lane: 0, patch: { algo: 'fixed-window' } })
    e.step(1)
    expect(e.state.lanes[0].totals.arrivals).toBe(0)
    e.dispatch({ type: 'setLaneCount', count: 1 })
    e.step(1)
    expect(e.state.lanes).toHaveLength(1)
  })
})

describe('rate limiter: validation and scenarios', () => {
  it('validates config and inputs', () => {
    expect(isRateLimiterConfig(DEFAULT_RATE_LIMITER_CONFIG)).toBe(true)
    expect(isRateLimiterConfig({ ...DEFAULT_RATE_LIMITER_CONFIG, lanes: [] })).toBe(false)
    expect(isRateLimiterConfig({ ...DEFAULT_RATE_LIMITER_CONFIG, lanes: [lane({ algo: 'magic' as Algo })] })).toBe(false)
    expect(isRateLimiterInput({ type: 'setTraffic', patch: { rate: 20 } })).toBe(true)
    expect(isRateLimiterInput({ type: 'setTraffic', patch: { evil: 1 } })).toBe(false)
    expect(isRateLimiterInput({ type: 'setLane', lane: 1, patch: { algo: 'sliding-log' } })).toBe(true)
    expect(isRateLimiterInput({ type: 'setLane', lane: 5, patch: {} })).toBe(false)
    expect(isRateLimiterInput({ type: 'burst', count: 10, spreadMs: 100 })).toBe(true)
    expect(isRateLimiterInput({ type: 'nope' })).toBe(false)
  })

  it.each(RATE_LIMITER_SCENARIOS.map((s) => [s.id, s] as const))('scenario %s runs and is valid', (_, sc) => {
    expect(isRateLimiterConfig(sc.config)).toBe(true)
    for (const r of sc.script) expect(isRateLimiterInput(r.input)).toBe(true)
    const e = new SimulationEngine(rateLimiterModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    e.step(sec(25))
    expect(e.state.history.length).toBeGreaterThan(50)
    expect(() => structuredClone(e.state)).not.toThrow()
  })
})
