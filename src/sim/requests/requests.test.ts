import { createRng } from '@/engine'
import { describe as describeDist, mean, sample, type Distribution } from './dist'
import { createWindow, percentile, prune, pushHistory, record, recordCompletion, summarize } from './metrics'
import { admit, advance, crash, createServer, load, recover, utilisation, type Request } from './server'

let nextId = 1
const req = (createdAt: number, deadline: number | null = null): Request => ({
  id: nextId++,
  createdAt,
  deadline,
  source: 'c1',
  attempt: 1,
})

describe('distributions', () => {
  it('constant and uniform stay in range', () => {
    const rng = createRng(1)
    expect(sample({ kind: 'constant', value: 40 }, rng)).toBe(40)
    for (let i = 0; i < 200; i++) {
      const v = sample({ kind: 'uniform', min: 10, max: 20 }, rng)
      expect(v).toBeGreaterThanOrEqual(10)
      expect(v).toBeLessThanOrEqual(20)
    }
  })

  it('exponential and long-tail have the configured shape', () => {
    const rng = createRng('shape')
    const n = 20000
    const exp = Array.from({ length: n }, () => sample({ kind: 'exponential', mean: 50 }, rng))
    expect(exp.reduce((a, b) => a + b, 0) / n).toBeCloseTo(50, -1)

    const d: Distribution = { kind: 'long-tail', median: 20, p99: 400 }
    const lt = Array.from({ length: n }, () => sample(d, rng)).sort((a, b) => a - b)
    expect(percentile(lt, 50)).toBeGreaterThan(17)
    expect(percentile(lt, 50)).toBeLessThan(23)
    expect(percentile(lt, 99)).toBeGreaterThan(300)
    expect(percentile(lt, 99)).toBeLessThan(530)
    expect(mean(d)).toBeGreaterThan(20)
  })

  it('is deterministic for the same seed', () => {
    const d: Distribution = { kind: 'long-tail', median: 10, p99: 100 }
    const a = createRng(7)
    const b = createRng(7)
    for (let i = 0; i < 50; i++) expect(sample(d, a)).toBe(sample(d, b))
  })

  it('describes distributions', () => {
    expect(describeDist({ kind: 'constant', value: 40 })).toBe('40 ms')
    expect(describeDist({ kind: 'long-tail', median: 20, p99: 400 })).toBe('20 ms, p99 400 ms')
  })
})

describe('server', () => {
  const rng = createRng(1)
  const fixed = (value: number) => ({ kind: 'constant', value }) as const

  it('starts up to concurrency, queues up to the limit, then rejects', () => {
    const s = createServer({ id: 'a', concurrency: 2, queueLimit: 1, serviceTime: fixed(100) })
    expect(admit(s, req(0), 0, rng)).toBe('started')
    expect(admit(s, req(0), 0, rng)).toBe('started')
    expect(admit(s, req(0), 0, rng)).toBe('queued')
    expect(admit(s, req(0), 0, rng)).toBe('rejected')
    expect(utilisation(s)).toBe(1)
    expect(load(s)).toBe(3)
  })

  it('pulls from the queue exactly when a slot frees up', () => {
    const s = createServer({ id: 'a', concurrency: 1, queueLimit: 5, serviceTime: fixed(100) })
    admit(s, req(0), 0, rng)
    admit(s, req(10), 10, rng)
    admit(s, req(20), 20, rng)
    const out = advance(s, 1000, rng)
    expect(out.map((c) => c.finishedAt)).toEqual([100, 200, 300])
    expect(out.map((c) => c.latency)).toEqual([100, 190, 280])
    expect(out.every((c) => c.status === 'ok')).toBe(true)
    expect(load(s)).toBe(0)
  })

  it('does not finish work before its time', () => {
    const s = createServer({ id: 'a', concurrency: 1, serviceTime: fixed(100) })
    admit(s, req(0), 0, rng)
    expect(advance(s, 99, rng)).toEqual([])
    expect(advance(s, 100, rng)).toHaveLength(1)
  })

  it('times out queued requests and marks slow answers late', () => {
    const s = createServer({ id: 'a', concurrency: 1, queueLimit: 5, serviceTime: fixed(100) })
    admit(s, req(0, 50), 0, rng) // bajariladi, lekin 100 > 50 → late
    admit(s, req(0, 80), 0, rng) // navbatda, 100 da olinishi kerak edi → timeout
    admit(s, req(0, 500), 0, rng) // 100 da boshlanadi, 200 da tugaydi → ok
    const out = advance(s, 1000, rng)
    const byStatus = Object.fromEntries(out.map((c) => [c.status, c.finishedAt]))
    expect(byStatus).toEqual({ timeout: 80, late: 100, ok: 200 })
  })

  it('expires queued requests while the server is still busy', () => {
    const s = createServer({ id: 'a', concurrency: 1, queueLimit: 5, serviceTime: fixed(1000) })
    admit(s, req(0), 0, rng)
    admit(s, req(0, 300), 0, rng)
    const out = advance(s, 500, rng)
    expect(out).toHaveLength(1)
    expect(out[0].status).toBe('timeout')
    expect(s.queue).toHaveLength(0)
  })

  it('slowdown multiplies service time', () => {
    const s = createServer({ id: 'a', concurrency: 1, serviceTime: fixed(100) })
    s.slowdown = 3
    admit(s, req(0), 0, rng)
    expect(advance(s, 1000, rng)[0].latency).toBe(300)
  })

  it('crash drops everything and refuses new work until recovery', () => {
    const s = createServer({ id: 'a', concurrency: 1, queueLimit: 2, serviceTime: fixed(100) })
    admit(s, req(0), 0, rng)
    admit(s, req(0), 0, rng)
    const lost = crash(s, 50)
    expect(lost.map((c) => c.status)).toEqual(['dropped', 'dropped'])
    expect(admit(s, req(60), 60, rng)).toBe('down')
    recover(s)
    expect(admit(s, req(70), 70, rng)).toBe('started')
  })

  it('error rate turns answers into errors', () => {
    const s = createServer({ id: 'a', concurrency: 100, serviceTime: fixed(1), errorRate: 1 })
    for (let i = 0; i < 10; i++) admit(s, req(0), 0, rng)
    expect(advance(s, 10, rng).every((c) => c.status === 'error')).toBe(true)
  })

  it('state survives structuredClone', () => {
    const s = createServer({ id: 'a', concurrency: 1, queueLimit: 1, serviceTime: fixed(100) })
    admit(s, req(0), 0, rng)
    expect(structuredClone(s)).toEqual(s)
  })
})

describe('metrics', () => {
  it('nearest-rank percentile', () => {
    const xs = Array.from({ length: 100 }, (_, i) => i + 1)
    expect(percentile(xs, 50)).toBe(50)
    expect(percentile(xs, 95)).toBe(95)
    expect(percentile(xs, 99)).toBe(99)
    expect(percentile(xs, 100)).toBe(100)
    expect(percentile([7], 99)).toBe(7)
    expect(percentile([], 50)).toBe(0)
  })

  it('summarises a sliding window', () => {
    const w = createWindow(1000)
    for (let i = 0; i < 100; i++) record(w, 1000 + i * 10, i + 1, i % 10 !== 0)
    const s = summarize(w, 1990)
    expect(s.count).toBe(100)
    expect(s.throughput).toBe(100)
    expect(s.errorRate).toBeCloseTo(0.1)
    expect(s.p50).toBe(50)
    expect(s.p99).toBe(99)
    expect(s.max).toBe(100)
  })

  it('drops samples older than the window', () => {
    const w = createWindow(1000)
    record(w, 0, 5, true)
    record(w, 500, 5, true)
    record(w, 1200, 5, true)
    prune(w, 1500)
    expect(w.samples.map((s) => s.t)).toEqual([1200])
    expect(summarize(w, 5000).count).toBe(0)
  })

  it('keeps samples sorted even when recorded out of order', () => {
    const w = createWindow(1000)
    record(w, 30, 1, true)
    record(w, 10, 1, true)
    record(w, 20, 1, true)
    expect(w.samples.map((s) => s.t)).toEqual([10, 20, 30])
  })

  it('records completions: only ok counts as success', () => {
    const w = createWindow(1000)
    const base = { req: req(0), server: 'a', finishedAt: 10, latency: 10 }
    recordCompletion(w, { ...base, status: 'ok' })
    recordCompletion(w, { ...base, status: 'late' })
    expect(summarize(w, 10).errorRate).toBe(0.5)
  })

  it('caps history length', () => {
    const h: number[] = []
    for (let i = 0; i < 10; i++) pushHistory(h, i, 4)
    expect(h).toEqual([6, 7, 8, 9])
  })
})
