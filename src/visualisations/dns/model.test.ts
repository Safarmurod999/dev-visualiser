import { SimulationEngine } from '@/engine'
import { FiniteEngine } from '@/player/finiteEngine'
import { cached, cacheView, dnsModel, isDnsConfig, nowOf, remainingTtl, simulate, zoneOf, type DnsConfig, type DnsState } from './model'
import { BASE_CONFIG, DNS_SCENARIOS } from './presets'

const sim = (patch: Partial<DnsConfig>) => simulate({ ...BASE_CONFIG, ...patch })
const q = (...xs: [number, string][]) => xs.map(([at, name]) => ({ at, name }))

describe('dns: resolution chain', () => {
  it('cold cache walks root → TLD → authoritative', () => {
    const t = sim({})
    const ups = t.msgs.filter((m) => m.from === 'resolver' && m.kind === 'query').map((m) => m.to)
    expect(ups).toEqual(['root', 'tld', 'auth'])
    expect(t.lookups[0]).toMatchObject({ ips: ['203.0.113.10'], servedBy: 'auth', upstream: 3, stale: false })
    const L = BASE_CONFIG.latency
    expect(t.lookups[0].end).toBeCloseTo(L.os + L.resolver + L.root + L.tld + L.auth, 5)
  })

  it('caches the answer in browser, OS and resolver; NS referrals only in resolver', () => {
    const t = sim({})
    const at = t.lookups[0].end
    for (const layer of ['browser', 'os', 'resolver'] as const) expect(cached(t.cache, layer, 'www.example.uz', 'A', at)?.value).toBe('203.0.113.10')
    expect(cached(t.cache, 'resolver', 'uz', 'NS', at)).not.toBeNull()
    expect(cached(t.cache, 'resolver', 'example.uz', 'NS', at)).not.toBeNull()
    expect(cached(t.cache, 'os', 'example.uz', 'NS', at)).toBeNull()
  })

  it('cache hit order: browser, then OS, then resolver', () => {
    // brauzer keshi 60 s, OS 300 s
    const t = sim({ queries: q([0, 'www.example.uz'], [30, 'www.example.uz'], [100, 'www.example.uz']) })
    expect(t.lookups.map((l) => l.servedBy)).toEqual(['auth', 'browser', 'os'])
    expect(t.lookups[1].end - t.lookups[1].start).toBe(0)
    const noLocal = sim({ browserCache: false, osCache: false, queries: q([0, 'www.example.uz'], [30, 'www.example.uz']) })
    expect(noLocal.lookups.map((l) => l.servedBy)).toEqual(['auth', 'resolver'])
    expect(noLocal.lookups[1].upstream).toBe(0)
  })

  it('a warm resolver answers from cache; cached zone NS skips root and TLD', () => {
    const t = sim({ warm: ['www.example.uz'], queries: q([0, 'www.example.uz'], [5, 'api.example.uz']) })
    expect(t.lookups[0]).toMatchObject({ servedBy: 'resolver', upstream: 0 })
    expect(t.lookups[1]).toMatchObject({ servedBy: 'auth', upstream: 1 })
    const api = t.msgs.filter((m) => m.lookup === 1 && m.from === 'resolver' && m.kind === 'query')
    expect(api.map((m) => m.to)).toEqual(['auth'])
  })

  it('follows a CNAME into another zone', () => {
    const t = sim({ queries: q([0, 'static.example.uz']) })
    expect(t.lookups[0].chain).toEqual(['static.example.uz', 'example-uz.cdnet.net'])
    expect(t.lookups[0].ips).toEqual(['198.51.100.44'])
    expect(t.lookups[0].upstream).toBe(6)
    expect(cached(t.cache, 'resolver', 'net', 'NS', t.lookups[0].end)).not.toBeNull()
  })

  it('NXDOMAIN is negatively cached', () => {
    const t = sim({ queries: q([0, 'yoq.example.uz'], [30, 'yoq.example.uz']), browserCache: false, osCache: false })
    expect(t.lookups[0].ips).toBeNull()
    expect(t.lookups[1]).toMatchObject({ ips: null, servedBy: 'resolver', upstream: 0 })
    const unknownZone = sim({ queries: q([0, 'example.zz']) })
    expect(unknownZone.lookups[0].ips).toBeNull()
    expect(unknownZone.msgs.some((m) => m.from === 'tld' && m.kind === 'nx')).toBe(true)
  })
})

describe('dns: TTL', () => {
  it('remaining TTL decreases with time and expires', () => {
    const t = sim({})
    const e = cached(t.cache, 'resolver', 'www.example.uz', 'A', 1000)!
    expect(remainingTtl(e, 1000)).toBe(300)
    expect(remainingTtl(e, 101_000)).toBe(200)
    expect(cached(t.cache, 'resolver', 'www.example.uz', 'A', e.storedAt + 299_000)).not.toBeNull()
    expect(cached(t.cache, 'resolver', 'www.example.uz', 'A', e.storedAt + 300_000)).toBeNull()
    const view = cacheView(t.cache, 400_000).find((x) => x.layer === 'resolver' && x.name === 'www.example.uz')!
    expect(remainingTtl(view, 400_000)).toBe(0)
  })

  it('downstream caches get the remaining TTL, browser is capped', () => {
    const t = sim({ warm: ['www.example.uz'], browserMaxTtl: 60 })
    const at = t.lookups[0].end
    const os = cached(t.cache, 'os', 'www.example.uz', 'A', at)!
    expect(os.ttl).toBeLessThan(300)
    expect(os.ttl).toBeGreaterThan(260)
    expect(cached(t.cache, 'browser', 'www.example.uz', 'A', at)!.ttl).toBe(60)
  })

  it('after expiry the resolver asks only the authoritative server (NS still cached)', () => {
    const sc = DNS_SCENARIOS.find((s) => s.id === 'ttl-expiry')!
    const t = simulate(sc.config)
    expect(t.lookups.map((l) => l.servedBy)).toEqual(['auth', 'browser', 'auth'])
    expect(t.lookups[2].upstream).toBe(1)
  })

  it('a record change is hidden by caches until the old TTL runs out', () => {
    const sc = DNS_SCENARIOS.find((s) => s.id === 'change')!
    const t = simulate(sc.config)
    expect(t.lookups.map((l) => l.ips?.[0])).toEqual(['203.0.113.10', '203.0.113.10', '192.0.2.77'])
    expect(t.lookups.map((l) => l.stale)).toEqual([false, true, false])
  })
})

describe('dns: engine and scenarios', () => {
  it('steps through every message', () => {
    const runner = new FiniteEngine(new SimulationEngine(dnsModel, DNS_SCENARIOS[0].config, { seed: 0 }), (s: Readonly<DnsState>) => s.done)
    const s = runner.state as DnsState
    expect(runner.maxTick).toBe(s.timeline.msgs.length)
    runner.seek(runner.maxTick)
    expect(nowOf(runner.state as DnsState)).toBe(s.timeline.lookups[0].end)
  })

  it('has valid scenarios with unique, in-range narrative ticks and time-ordered messages', () => {
    expect(DNS_SCENARIOS.length).toBeGreaterThanOrEqual(5)
    for (const sc of DNS_SCENARIOS) {
      expect(isDnsConfig(sc.config)).toBe(true)
      const { msgs } = simulate(sc.config)
      const ticks = sc.narrative.map((n) => n.tick)
      expect(new Set(ticks).size).toBe(ticks.length)
      for (const t of ticks) expect(t).toBeLessThanOrEqual(msgs.length)
      for (let i = 1; i < msgs.length; i++) expect(msgs[i].at).toBeGreaterThanOrEqual(msgs[i - 1].at)
    }
  })

  it('validates configs and zones', () => {
    expect(zoneOf('a.b.example.uz')).toBe('example.uz')
    expect(isDnsConfig(BASE_CONFIG)).toBe(true)
    expect(isDnsConfig({ ...BASE_CONFIG, queries: [{ at: 0, name: 'bad name' }] })).toBe(false)
    expect(isDnsConfig({ ...BASE_CONFIG, latency: { ...BASE_CONFIG.latency, root: -1 } })).toBe(false)
    expect(isDnsConfig(null)).toBe(false)
  })
})
