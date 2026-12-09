import { SimulationEngine } from '@/engine'
import { backend, DEFAULT_LB_CONFIG, effectiveWeight, isAvailable, isLbConfig, isLbInput, lbModel, TICK_MS, type LbConfig, type LbInput } from './model'
import { LB_SCENARIOS } from './presets'

const make = (patch: Partial<LbConfig> = {}, seed = 'lb') => new SimulationEngine(lbModel, { ...structuredClone(DEFAULT_LB_CONFIG), ...patch }, { seed })
type E = ReturnType<typeof make>
const sec = (n: number) => n * (1000 / TICK_MS)
const routed = (e: E) => e.state.backends.map((b) => b.routed)
const share = (e: E) => {
  const r = routed(e)
  const total = r.reduce((a, b) => a + b, 0)
  return r.map((x) => x / total)
}
/** Oxirgi n tick'da har backend'ga yuborilganlar. */
function routedDuring(e: E, ticks: number) {
  const before = routed(e)
  e.step(ticks)
  return routed(e).map((x, i) => x - before[i])
}
const send = (e: E, i: LbInput) => e.dispatch(i)

describe('load balancer: algorithms', () => {
  it('is deterministic for the same seed', () => {
    const a = make({ algorithm: 'p2c' })
    const b = make({ algorithm: 'p2c' })
    a.step(sec(10))
    b.step(sec(10))
    expect(routed(a)).toEqual(routed(b))
    expect(a.state.history).toEqual(b.state.history)
  })

  it('round-robin spreads requests evenly', () => {
    const e = make()
    e.step(sec(20))
    for (const s of share(e)) expect(s).toBeCloseTo(0.25, 2)
    expect(e.state.totals[200]).toBeGreaterThan(5000)
  })

  it('weighted round-robin follows the weights (nginx smooth WRR)', () => {
    const e = make({ algorithm: 'weighted', requestRate: 100, maxFails: 0, backends: [backend('a', { weight: 5 }), backend('b'), backend('c')] })
    e.step(sec(20))
    const [a, b, c] = share(e)
    expect(a).toBeCloseTo(5 / 7, 2)
    expect(b).toBeCloseTo(1 / 7, 2)
    expect(c).toBeCloseTo(1 / 7, 2)
  })

  it('least_conn sends less traffic to a slow backend than round-robin', () => {
    const slow = (algorithm: LbConfig['algorithm']) => {
      const e = make({ algorithm, maxFails: 0 })
      send(e, { type: 'setBackend', index: 2, patch: { slowdown: 5 } })
      e.step(sec(20))
      return e
    }
    const rr = slow('round-robin')
    const lc = slow('least-conn')
    expect(share(rr)[2]).toBeCloseTo(0.25, 2)
    expect(share(lc)[2]).toBeLessThan(0.15)
    // va natijada p99 kechikish ancha past
    const p99 = (e: E) => e.state.history.slice(-10).reduce((a, p) => a + p.p99, 0) / 10
    expect(p99(lc)).toBeLessThan(p99(rr) / 2)
  })

  it('p2c also avoids the slow backend', () => {
    const e = make({ algorithm: 'p2c' })
    send(e, { type: 'setBackend', index: 0, patch: { slowdown: 5 } })
    e.step(sec(20))
    expect(share(e)[0]).toBeLessThan(0.2)
  })

  it('ip_hash pins a client to one backend; a hot client overloads it', () => {
    const e = make({ algorithm: 'ip-hash', hotClientShare: 0.5, maxFails: 0 })
    e.step(sec(20))
    const s = share(e)
    const max = Math.max(...s)
    expect(max).toBeGreaterThan(0.5)
    // issiq klientning serveri ko'proq ulanishga ega
    const hot = s.indexOf(max)
    expect(e.state.backends[hot].routed).toBeGreaterThan(2 * Math.min(...routed(e)))
  })

  it('ip_hash only moves the clients of a removed server', () => {
    const e = make({ algorithm: 'ip-hash', maxFails: 0 })
    e.step(sec(5))
    send(e, { type: 'setBackend', index: 1, patch: { weight: 0 } })
    const d = routedDuring(e, sec(5))
    expect(d[1]).toBe(0)
    // web-2 dagi klientlar keyingi serverga (web-3) o'tadi, boshqalar joyida qoladi
    expect(d[2]).toBeGreaterThan(d[0] * 1.5)
    expect(d[2]).toBeGreaterThan(d[3] * 1.5)
  })
})

describe('load balancer: failures and health checks', () => {
  it('a crashed backend is excluded for fail_timeout (passive check)', () => {
    const e = make({ maxFails: 1, failTimeoutMs: 10_000 })
    e.step(sec(5))
    send(e, { type: 'crash', index: 1 })
    e.step(2)
    expect(e.log.some((l) => l.message.includes('chiqarildi'))).toBe(true)
    expect(isAvailable(e.state as never, e.state.backends[1] as never, e.tick * TICK_MS)).toBe(false)
    // chiqarilgan paytda unga birorta ham so'rov yuborilmaydi
    expect(routedDuring(e, sec(5))[1]).toBe(0)
    // fail_timeout tugagach nginx yana sinab ko'radi va yana chiqaradi
    const before = e.state.backends[1].failed
    e.step(sec(6))
    expect(e.state.backends[1].failed).toBeGreaterThan(before)
  })

  it('proxy_next_upstream hides a refused connection from clients', () => {
    const e = make({ maxFails: 0 })
    send(e, { type: 'crash', index: 0 })
    e.step(sec(10))
    expect(e.state.totals[502]).toBe(0)
    expect(e.state.totals.retries).toBeGreaterThan(500)

    const noRetry = make({ maxFails: 0, nextUpstream: false })
    send(noRetry, { type: 'crash', index: 0 })
    noRetry.step(sec(10))
    expect(noRetry.state.totals[502] / noRetry.state.totals.requests).toBeCloseTo(0.25, 1)
  })

  it('a hung backend causes 504s; active health check removes it', () => {
    const passive = make({ maxFails: 3, failTimeoutMs: 5000 })
    const active = make({ maxFails: 3, failTimeoutMs: 5000, activeHealthCheck: true })
    for (const e of [passive, active]) {
      e.step(sec(2))
      send(e, { type: 'setBackend', index: 2, patch: { slowdown: 1000 } })
      e.step(sec(30))
    }
    expect(passive.state.totals[504]).toBeGreaterThan(0)
    expect(active.state.totals[504]).toBeLessThan(passive.state.totals[504])
    expect(active.state.backends[2].healthy).toBe(false)
    expect(routedDuring(active, sec(10))[2]).toBe(0)
  })

  it('a recovered backend comes back through health check with slow start', () => {
    const e = make({ algorithm: 'weighted', activeHealthCheck: true, slowStartMs: 10_000, maxFails: 0 })
    send(e, { type: 'crash', index: 0 })
    e.step(sec(5))
    expect(e.state.backends[0].healthy).toBe(false)
    send(e, { type: 'recover', index: 0 })
    e.step(sec(3))
    expect(e.state.backends[0].healthy).toBe(true)
    const now = e.tick * TICK_MS
    const w = effectiveWeight(e.state as never, e.state.backends[0] as never, now)
    expect(w).toBeGreaterThan(0)
    expect(w).toBeLessThan(0.5)
    const early = routedDuring(e, sec(2))
    e.step(sec(10))
    const late = routedDuring(e, sec(2))
    expect(early[0]).toBeLessThan(late[0] / 2)
  })

  it('crashing drops in-flight requests as 502', () => {
    const e = make({ requestRate: 400, maxFails: 0 })
    e.step(sec(2))
    const inflight = e.state.backends[0].server.inFlight.length + e.state.backends[0].server.queue.length
    expect(inflight).toBeGreaterThan(0)
    send(e, { type: 'crash', index: 0 })
    e.step(1)
    expect(e.state.totals[502]).toBeGreaterThanOrEqual(inflight)
  })

  it('backend 500s pass through and do not exclude the server', () => {
    const e = make({ backends: [backend('a', { errorRate: 0.5 }), backend('b')] })
    e.step(sec(10))
    expect(e.state.totals[500]).toBeGreaterThan(500)
    expect(e.state.backends[0].downUntil).toBeNull()
  })

  it('overload: requests time out (504) and adding a backend helps', () => {
    const cfg = { requestRate: 300, backends: [backend('a', { concurrency: 4, queueLimit: 150 }), backend('b', { concurrency: 4, queueLimit: 150 })], maxFails: 0 }
    const a = make(cfg)
    const b = make(cfg)
    send(b, { type: 'addBackend' })
    send(b, { type: 'addBackend' })
    send(b, { type: 'addBackend' })
    a.step(sec(20))
    b.step(sec(20))
    expect(b.state.backends).toHaveLength(5)
    expect(a.state.totals[504]).toBeGreaterThan(1000)
    expect(b.state.totals[504]).toBeLessThan(a.state.totals[504] / 10)
  })

  it('removeBackend keeps at least one server', () => {
    const e = make({ backends: [backend('a'), backend('b')] })
    send(e, { type: 'removeBackend' })
    send(e, { type: 'removeBackend' })
    e.step(sec(2))
    expect(e.state.backends).toHaveLength(1)
    expect(share(e)[0]).toBe(1)
  })
})

describe('load balancer: limit_req', () => {
  const limited = (patch: Partial<LbConfig['rateLimit']>, rate = 400) =>
    make({ requestRate: rate, rateLimit: { ...DEFAULT_LB_CONFIG.rateLimit, enabled: true, rate: 100, burst: 0, ...patch } })

  it('caps the accepted rate and rejects the rest with 503', () => {
    const e = limited({})
    e.step(sec(20))
    const passed = e.state.totals.requests - e.state.totals[503]
    expect(passed / 20).toBeGreaterThan(90)
    expect(passed / 20).toBeLessThan(110)
    expect(e.state.totals[503]).toBeGreaterThan(5000)
  })

  it('burst absorbs a spike by delaying; nodelay lets it through at once', () => {
    const delay = limited({ burst: 50 }, 100)
    const nodelay = limited({ burst: 50, nodelay: true }, 100)
    for (const e of [delay, nodelay]) {
      e.step(sec(5))
      send(e, { type: 'burst', multiplier: 3, seconds: 1 })
      e.step(sec(10))
    }
    expect(delay.state.totals.delayed).toBeGreaterThan(0)
    // kechiktirilganlar kechikishni oshiradi
    const maxP99 = (e: E) => Math.max(...e.state.history.map((p) => p.p99))
    expect(maxP99(delay)).toBeGreaterThan(maxP99(nodelay) + 100)
  })

  it('per-client key limits only the noisy client', () => {
    const e = make({
      requestRate: 300,
      hotClientShare: 0.5,
      rateLimit: { enabled: true, rate: 20, burst: 5, nodelay: true, key: 'client' },
    })
    e.step(sec(20))
    // issiq klient ~150 r/s yuboradi, 20 r/s o'tadi; qolganlar (~4 r/s har biri) cheklanmaydi
    const rejected = e.state.totals[503] / 20
    expect(rejected).toBeGreaterThan(110)
    expect(rejected).toBeLessThan(140)
  })
})

describe('load balancer: validation and scenarios', () => {
  it('accepts the default and every scenario config', () => {
    expect(isLbConfig(DEFAULT_LB_CONFIG)).toBe(true)
    for (const sc of LB_SCENARIOS) {
      expect(isLbConfig(sc.config), sc.id).toBe(true)
      for (const r of sc.script) expect(isLbInput(r.input), `${sc.id}: ${JSON.stringify(r.input)}`).toBe(true)
    }
  })

  it('rejects malformed configs and inputs', () => {
    expect(isLbConfig({ ...DEFAULT_LB_CONFIG, algorithm: 'magic' })).toBe(false)
    expect(isLbConfig({ ...DEFAULT_LB_CONFIG, backends: [] })).toBe(false)
    expect(isLbConfig({ ...DEFAULT_LB_CONFIG, requestRate: 1e9 })).toBe(false)
    expect(isLbConfig({ ...DEFAULT_LB_CONFIG, backends: [backend('a'), backend('a')] })).toBe(false)
    expect(isLbInput({ type: 'setConfig', patch: { requestRate: 'lots' } })).toBe(false)
    expect(isLbInput({ type: 'setConfig', patch: { backends: [] } })).toBe(false)
    expect(isLbInput({ type: 'setBackend', index: 0, patch: { name: 'x' } })).toBe(false)
    expect(isLbInput({ type: 'crash', index: 99 })).toBe(false)
    expect(isLbInput({ type: 'setConfig', patch: { algorithm: 'least-conn' } })).toBe(true)
  })

  it('every scenario runs for a minute without errors', () => {
    for (const sc of LB_SCENARIOS) {
      const e = new SimulationEngine(lbModel, sc.config, { seed: sc.seed })
      e.load(sc.config, sc.seed, sc.script)
      e.step(sec(60))
      expect(e.state.totals.requests, sc.id).toBeGreaterThan(0)
    }
  })
})
