import { SimulationEngine } from '@/engine'
import { FiniteEngine } from '@/player/finiteEngine'
import { handshakeRtts, httpModel, isHttpConfig, nowOf, simulate, SYN_RTO, type HttpConfig, type HttpState } from './model'
import { BASE_CONFIG, HTTP_SCENARIOS } from './presets'

// RTT sanash uchun "toza" sharoit: tarmoq tez, server darhol javob beradi, yo'qotish yo'q
const CLEAN: HttpConfig = { ...BASE_CONFIG, rttMs: 100, bandwidthMbps: 200, serverMs: 0, htmlKb: 1, resourceKb: 1, resources: 0, lossPct: 0 }
const sim = (patch: Partial<HttpConfig>) => simulate({ ...CLEAN, ...patch })

describe('http: handshake round trips', () => {
  it('TCP alone costs 1 RTT before the request', () => {
    const t = sim({ tls: 'none' })
    expect(handshakeRtts('none')).toBe(1)
    expect(t.resources[0].reqSent).toBe(100)
    expect(t.total).toBeCloseTo(200, 0)
    expect(t.msgs.map((m) => m.label).slice(0, 3)).toEqual(['SYN', 'SYN-ACK', 'ACK'])
  })

  it('TLS 1.3 adds 1 RTT, TLS 1.2 adds 2 RTT', () => {
    const t13 = sim({ tls: 'tls13' })
    const t12 = sim({ tls: 'tls12' })
    expect(handshakeRtts('tls13')).toBe(2)
    expect(handshakeRtts('tls12')).toBe(3)
    expect(t13.resources[0].reqSent).toBe(200)
    expect(t12.resources[0].reqSent).toBe(300)
    expect(t13.total).toBeCloseTo(300, 0)
    expect(t12.total).toBeCloseTo(400, 0)
    expect(t13.msgs.filter((m) => m.kind === 'tls')).toHaveLength(2)
    expect(t12.msgs.filter((m) => m.kind === 'tls')).toHaveLength(4)
  })

  it('waterfall segments of the first request match the handshake', () => {
    const r = sim({ tls: 'tls12' }).resources[0]
    expect(r.segments.map((s) => [s.phase, Math.round(s.from), Math.round(s.to)])).toEqual([
      ['tcp', 0, 100],
      ['tls', 100, 300],
      ['wait', 300, 400],
      ['download', 400, 400],
    ])
  })
})

describe('http: connection reuse and parallelism', () => {
  it('keep-alive reuses one connection: each extra request costs 1 RTT', () => {
    const t = sim({ resources: 3, maxConns: 1 })
    expect(t.conns).toHaveLength(1)
    expect(t.conns[0].used).toBe(4)
    expect(t.total).toBeCloseTo(300 + 3 * 100, 0)
    expect(t.msgs.some((m) => m.kind === 'close')).toBe(false)
  })

  it('without keep-alive every request pays TCP + TLS and closes with FIN', () => {
    const t = sim({ resources: 3, maxConns: 1, keepAlive: false })
    expect(t.conns).toHaveLength(4)
    expect(t.total).toBeCloseTo(4 * 300, 0)
    expect(t.msgs.filter((m) => m.label.startsWith('FIN'))).toHaveLength(8)
  })

  it('HTTP/1.1 never opens more than maxConns and runs one request per connection', () => {
    const t = sim({ resources: 30, maxConns: 6 })
    expect(t.conns).toHaveLength(6)
    // har ulanishda so'rovlar ketma-ket: keyingisi oldingi javobdan keyin ketadi
    for (const c of t.conns) {
      const rs = t.resources.filter((r) => r.conn === c.id).sort((a, b) => a.reqSent - b.reqSent)
      for (let i = 1; i < rs.length; i++) expect(rs[i].reqSent).toBeGreaterThanOrEqual(rs[i - 1].done)
    }
  })

  it('HTTP/2 multiplexes all requests on one connection at once', () => {
    const t = sim({ resources: 30, http: 'h2' })
    expect(t.conns).toHaveLength(1)
    const sent = new Set(t.resources.slice(1).map((r) => r.reqSent))
    expect(sent.size).toBe(1)
  })

  it('scenario: HTTP/2 waterfall is shorter than HTTP/1.1', () => {
    const sc = HTTP_SCENARIOS.find((s) => s.id === 'h1-vs-h2')!
    expect(sc.config.http).toBe('h1')
    const h1 = simulate(sc.config)
    const h2 = simulate({ ...sc.config, http: 'h2' })
    expect(h2.total).toBeLessThan(h1.total * 0.7)
  })

  it('bandwidth is shared: bigger resources take longer', () => {
    const small = sim({ resources: 10, http: 'h2', bandwidthMbps: 10, resourceKb: 10 })
    const big = sim({ resources: 10, http: 'h2', bandwidthMbps: 10, resourceKb: 200 })
    // 10 × 200 KB × 8 / 10 Mbit/s = 1600 ms faqat uzatishga
    expect(big.total - small.total).toBeGreaterThan(1400)
  })
})

describe('http: packet loss', () => {
  it('a lost packet is retransmitted after RTO and recorded', () => {
    const t = simulate({ ...CLEAN, resources: 20, lossPct: 10, http: 'h2', seed: 5 })
    expect(t.lost).toBeGreaterThan(0)
    expect(t.msgs.filter((m) => m.kind === 'lost')).toHaveLength(t.lost)
    expect(t.msgs.some((m) => m.retransmit)).toBe(true)
    expect(t.resources.every((r) => r.done > 0)).toBe(true)
    expect(t.total).toBeGreaterThan(simulate({ ...CLEAN, resources: 20, http: 'h2', seed: 5 }).total)
  })

  it('a lost SYN waits for the 1 s initial RTO', () => {
    for (let seed = 1; seed < 200; seed++) {
      const t = simulate({ ...CLEAN, lossPct: 20, seed })
      if (t.msgs[0].kind === 'lost' && t.msgs[0].label === 'SYN' && t.msgs[1].kind !== 'lost') {
        expect(t.msgs[1].label).toBe('SYN')
        expect(t.msgs[1].sent).toBe(SYN_RTO)
        return
      }
    }
    throw new Error('no seed with a single lost SYN')
  })

  it('HTTP/2: a lost segment blocks later streams on the same connection (head-of-line)', () => {
    const sc = HTTP_SCENARIOS.find((s) => s.id === 'packet-loss')!
    const t = simulate(sc.config)
    const retr = t.msgs.find((m) => m.kind === 'response' && m.retransmit)!
    expect(retr).toBeDefined()
    // boshqa oqimlarning javoblari aynan shu vaqtda (tartib bilan) yetkazildi
    const blocked = t.msgs.filter((m) => m.kind === 'response' && !m.retransmit && m.at === retr.at)
    expect(blocked.length).toBeGreaterThan(0)
  })

  it('is deterministic for the same seed', () => {
    const c = { ...BASE_CONFIG, resources: 10, lossPct: 8, seed: 42 }
    expect(simulate(c)).toEqual(simulate(c))
  })
})

describe('http: engine and scenarios', () => {
  it('steps through every message and ends', () => {
    const cfg = HTTP_SCENARIOS[0].config
    const runner = new FiniteEngine(new SimulationEngine(httpModel, cfg, { seed: 0 }), (s: Readonly<HttpState>) => s.done)
    const s = runner.state as HttpState
    expect(runner.maxTick).toBe(s.timeline.msgs.length)
    expect(nowOf(s)).toBe(0)
    runner.seek(runner.maxTick)
    const end = runner.state as HttpState
    expect(end.done).toBe(true)
    expect(nowOf(end)).toBe(end.timeline.total)
  })

  it('messages are ordered by arrival time', () => {
    for (const sc of HTTP_SCENARIOS) {
      const { msgs } = simulate(sc.config)
      for (let i = 1; i < msgs.length; i++) expect(msgs[i].at).toBeGreaterThanOrEqual(msgs[i - 1].at)
    }
  })

  it('has 5 valid scenarios with unique, in-range narrative ticks', () => {
    expect(HTTP_SCENARIOS).toHaveLength(5)
    for (const sc of HTTP_SCENARIOS) {
      expect(isHttpConfig(sc.config)).toBe(true)
      const max = simulate(sc.config).msgs.length
      const ticks = sc.narrative.map((n) => n.tick)
      expect(new Set(ticks).size).toBe(ticks.length)
      for (const t of ticks) expect(t).toBeLessThanOrEqual(max)
      expect(sc.narrative[0].tick).toBe(0)
    }
  })

  it('validates configs', () => {
    expect(isHttpConfig(BASE_CONFIG)).toBe(true)
    expect(isHttpConfig({ ...BASE_CONFIG, rttMs: 5000 })).toBe(false)
    expect(isHttpConfig({ ...BASE_CONFIG, tls: 'ssl3' })).toBe(false)
    expect(isHttpConfig({ ...BASE_CONFIG, seed: 1.5 })).toBe(false)
    expect(isHttpConfig(null)).toBe(false)
  })
})
