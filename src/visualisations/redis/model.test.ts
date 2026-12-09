import { SimulationEngine } from '@/engine'
import { DEFAULT_REDIS_CONFIG, hitRatio, redisModel, type RedisConfig } from './model'

const make = (patch: Partial<RedisConfig> = {}, seed = 'r') => new SimulationEngine(redisModel, { ...DEFAULT_REDIS_CONFIG, ...patch }, { seed })
const ratio = (e: ReturnType<typeof make>, last = 100) => hitRatio(e.state.history.slice(-last))!

describe('redis model', () => {
  it('warms up and reaches a high hit ratio with skewed traffic', () => {
    const e = make()
    e.step(300)
    expect(ratio(e)).toBeGreaterThan(0.7)
    expect(e.state.used).toBeLessThanOrEqual(DEFAULT_REDIS_CONFIG.maxKeys)
  })

  it('has a lower hit ratio with uniform traffic and a small cache', () => {
    const e = make({ skew: 0, maxKeys: 40 })
    e.step(300)
    expect(ratio(e)).toBeLessThan(0.35)
    expect(e.state.totals.evictions).toBeGreaterThan(100)
  })

  it('LFU keeps hot keys better than random eviction', () => {
    const lfu = make({ policy: 'allkeys-lfu', maxKeys: 30, ttlMs: null })
    const rnd = make({ policy: 'allkeys-random', maxKeys: 30, ttlMs: null })
    lfu.step(400)
    rnd.step(400)
    expect(ratio(lfu, 200)).toBeGreaterThan(ratio(rnd, 200))
  })

  it('noeviction reports OOM errors once full', () => {
    const e = make({ policy: 'noeviction', maxKeys: 20, ttlMs: null })
    e.step(200)
    expect(e.state.used).toBe(20)
    expect(e.state.totals.oomErrors).toBeGreaterThan(0)
    expect(e.log.some((l) => l.message.includes('OOM'))).toBe(true)
  })

  it('FLUSHALL causes a DB spike (stampede) and latency grows', () => {
    const e = make()
    e.step(200)
    const before = e.state.history.slice(-10).reduce((a, p) => a + p.dbQueries, 0)
    e.dispatch({ type: 'flushAll' })
    e.step(3)
    const after = e.state.history.slice(-3).reduce((a, p) => a + p.dbQueries, 0)
    expect(after).toBeGreaterThan(before)
    expect(e.state.dbBacklog).toBeGreaterThan(0)
  })

  it('synchronized TTL expires many keys at once, jitter spreads them', () => {
    const sync = make({ ttlMs: 10_000, ttlJitter: 0, requestRate: 50 })
    sync.dispatch({ type: 'warmup' })
    sync.step(120)
    const peakSync = Math.max(...sync.state.history.map((p) => p.expirations))
    const spread = make({ ttlMs: 10_000, ttlJitter: 0.5, requestRate: 50 })
    spread.dispatch({ type: 'warmup' })
    spread.step(120)
    const peakSpread = Math.max(...spread.state.history.map((p) => p.expirations))
    expect(peakSync).toBeGreaterThan(peakSpread * 2)
  })

  it('shrinking maxmemory evicts immediately; deterministic replay', () => {
    const e = make({}, 'x')
    e.step(150)
    e.dispatch({ type: 'setConfig', patch: { maxKeys: 10 } })
    e.step(1)
    expect(e.state.used).toBeLessThanOrEqual(10)
    const snap = JSON.stringify(e.state.cache)
    e.seek(20)
    e.seek(151)
    expect(JSON.stringify(e.state.cache)).toBe(snap)
  })
})
