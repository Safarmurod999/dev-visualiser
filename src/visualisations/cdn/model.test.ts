import { SimulationEngine } from '@/engine'
import { cdnConfig, cdnModel, fresh, hitRatio, isCdnConfig, isCdnInput, REGIONS, TICKS_PER_SECOND, VIRAL_OBJ, type CdnConfig, type CdnInput } from './model'
import { CDN_SCENARIOS } from './presets'

const sec = (s: number) => Math.round(s * TICKS_PER_SECOND)

function run(config: Partial<CdnConfig>, seconds: number, script: [number, CdnInput][] = [], seed = 'cdn') {
  const cfg = cdnConfig(config)
  const e = new SimulationEngine(cdnModel, cfg, { seed })
  e.load(
    cfg,
    seed,
    script.map(([s, input]) => ({ tick: sec(s), input, scripted: true })),
  )
  e.step(sec(seconds))
  return e
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
const window = (e: ReturnType<typeof run>, from: number, to: number) => e.state.history.filter((p) => p.t > from && p.t <= to)

describe('cdn: caching', () => {
  it('warms up: hit ratio rises and origin load falls', () => {
    const e = run({}, 20)
    const early = window(e, 0, 2)
    const late = window(e, 14, 20)
    expect(avg(late.map((p) => p.hit))).toBeGreaterThan(75)
    expect(avg(early.map((p) => p.hit))).toBeLessThan(60)
    expect(avg(late.map((p) => p.origin))).toBeLessThan(avg(early.map((p) => p.origin)) / 2)
    for (const edge of e.state.edges) expect(hitRatio(edge)).toBeGreaterThan(0.5)
  })

  it('hits are fast, misses pay the distance to origin', () => {
    const e = run({}, 15)
    const lat = e.state.edges.map((x) => x.latency)
    // Singapur origin'dan eng uzoq, Frankfurt eng yaqin
    expect(lat[2]).toBeGreaterThan(lat[1])
    const cold = run({ cacheControl: 'no-store' }, 3)
    expect(cold.state.edges[2].latency).toBeGreaterThan(REGIONS[2].originRtt)
  })

  it('no-store sends everything to origin', () => {
    const e = run({ cacheControl: 'no-store' }, 8)
    expect(e.state.totals.hit).toBe(0)
    expect(e.state.edges.every((x) => x.cache.length === 0)).toBe(true)
    expect(e.state.origin.total).toBe(e.state.totals.req)
  })

  it('respects capacity with LRU eviction and expires by TTL', () => {
    const e = run({ capacity: 20, ttl: 2 }, 10)
    for (const edge of e.state.edges) expect(edge.cache.length).toBeLessThanOrEqual(20)
    const now = e.tick * 50
    const edge = e.state.edges[0]
    for (const item of edge.cache) if (item.expiresAt <= now) expect(fresh(edge, item.obj, now)).toBeUndefined()
    // qisqa TTL — doimiy miss'lar: hit ratio uzun TTL'dagidan past
    const long = run({ capacity: 20, ttl: 600 }, 10)
    expect(hitRatio(e.state.edges[0])).toBeLessThan(hitRatio(long.state.edges[0]))
  })

  it('purge empties caches and causes an origin wave', () => {
    const e = run({}, 20, [[12, { type: 'purge' }]])
    const before = avg(window(e, 9, 12).map((p) => p.origin))
    const after = Math.max(...window(e, 12, 14).map((p) => p.origin))
    expect(after).toBeGreaterThan(before * 2)
  })
})

describe('cdn: origin shield and collapsing', () => {
  // virusli obyekt: TTL uzun, shuning uchun har mintaqa uni bir marta oladi
  const viral = (shield: boolean) => run({ shield, ttl: 600, rate: 300 }, 12, [[4, { type: 'viral', share: 0.5 }]])

  it('without shield the hot object reaches origin once per region (request collapsing)', () => {
    const e = viral(false)
    expect(e.state.origin.viral).toBe(REGIONS.length)
    for (const edge of e.state.edges) expect(edge.cache.some((c) => c.obj === VIRAL_OBJ)).toBe(true)
    expect(e.state.edges.reduce((a, x) => a + x.totals.collapsed, 0)).toBeGreaterThan(0)
  })

  it('with shield the hot object reaches origin exactly once', () => {
    const e = viral(true)
    expect(e.state.origin.viral).toBe(1)
    expect(e.state.shield.totals.hit + e.state.shield.totals.collapsed).toBeGreaterThanOrEqual(REGIONS.length - 1)
  })

  it('shield cuts the cold-start origin load', () => {
    const off = run({ shield: false }, 20, [[10, { type: 'purge' }]])
    const on = run({ shield: false }, 20, [
      [0, { type: 'setShield', on: true }],
      [10, { type: 'purge' }],
    ])
    // purge'dan keyin shield o'z keshini ham tozalaydi, lekin edge'lar orasida takrorlanish yo'q
    const sum = (e: ReturnType<typeof run>) => window(e, 0, 20).reduce((a, p) => a + p.origin, 0)
    expect(sum(on)).toBeLessThan(sum(off) * 0.75)
  })
})

describe('cdn: scenarios and validation', () => {
  it('scenarios are valid and deterministic', () => {
    expect(CDN_SCENARIOS).toHaveLength(5)
    for (const sc of CDN_SCENARIOS) {
      expect(isCdnConfig(sc.config)).toBe(true)
      for (const s of sc.script) expect(isCdnInput(s.input)).toBe(true)
      const ticks = sc.narrative.map((n) => n.tick)
      expect(new Set(ticks).size).toBe(ticks.length)
    }
    const a = run({}, 5)
    const b = run({}, 5)
    expect(a.state.history).toEqual(b.state.history)
  })

  it('the shield scenario has a lower second peak', () => {
    const sc = CDN_SCENARIOS.find((s) => s.id === 'shield')!
    const e = new SimulationEngine(cdnModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    e.step(sec(25))
    const peak1 = Math.max(...window(e, 0, 3).map((p) => p.origin))
    const peak2 = Math.max(...window(e, 15, 18).map((p) => p.origin))
    const tail = avg(window(e, 21, 25).map((p) => p.origin))
    expect(peak2).toBeLessThan(peak1)
    expect(tail).toBeLessThan(20)
  })

  it('validates configs and inputs', () => {
    expect(isCdnConfig(cdnConfig())).toBe(true)
    expect(isCdnConfig({ ...cdnConfig(), cacheControl: 'private' })).toBe(false)
    expect(isCdnConfig({ ...cdnConfig(), capacity: 0 })).toBe(false)
    expect(isCdnInput({ type: 'viral', share: 0.5 })).toBe(true)
    expect(isCdnInput({ type: 'viral', share: 2 })).toBe(false)
    expect(isCdnInput({ type: 'nope' })).toBe(false)
  })
})
