import { SimulationEngine } from '@/engine'
import { DEFAULT_QUEUE, DEFAULT_RABBIT_CONFIG, queueUnacked, rabbitModel, routeTargets, topicMatches, type RabbitConfig } from './model'

const make = (config: RabbitConfig = DEFAULT_RABBIT_CONFIG, seed = 'r') => new SimulationEngine(rabbitModel, config, { seed })

const one = (patch: Partial<typeof DEFAULT_QUEUE> = {}, rate = 10): RabbitConfig => ({
  exchangeType: 'direct',
  ackMode: 'manual',
  producers: [{ name: 'p', rate, routingKeys: ['k'] }],
  queues: [{ name: 'q', bindings: ['k'], ...DEFAULT_QUEUE, ...patch }],
})

describe('routing', () => {
  it('matches topic patterns', () => {
    expect(topicMatches('*.error', 'app.error')).toBe(true)
    expect(topicMatches('*.error', 'app.db.error')).toBe(false)
    expect(topicMatches('app.#', 'app')).toBe(true)
    expect(topicMatches('app.#', 'app.db.error')).toBe(true)
    expect(topicMatches('#.error', 'error')).toBe(true)
    expect(topicMatches('a.*.c', 'a.b.c')).toBe(true)
    expect(topicMatches('a.*.c', 'a.c')).toBe(false)
  })

  it('routes by exchange type', () => {
    const cfg: RabbitConfig = {
      ...DEFAULT_RABBIT_CONFIG,
      queues: [
        { name: 'a', bindings: ['x.error'], ...DEFAULT_QUEUE },
        { name: 'b', bindings: ['*.error', 'y.#'], ...DEFAULT_QUEUE },
      ],
    }
    expect(routeTargets({ ...cfg, exchangeType: 'direct' }, 'x.error')).toEqual(['a'])
    expect(routeTargets({ ...cfg, exchangeType: 'topic' }, 'x.error')).toEqual(['a', 'b'])
    expect(routeTargets({ ...cfg, exchangeType: 'topic' }, 'y.info')).toEqual(['b'])
    expect(routeTargets({ ...cfg, exchangeType: 'fanout' }, 'whatever')).toEqual(['a', 'b'])
  })
})

describe('rabbit model', () => {
  it('delivers and acks messages at a sustainable rate', () => {
    const e = make(one({ consumers: 2, processingMs: 200, prefetch: 5 }, 5))
    e.step(300)
    const q = e.state.queues.q
    expect(e.state.published).toBeGreaterThan(100)
    expect(q.stats.acked).toBeGreaterThan(e.state.published * 0.9)
    expect(q.ready.length).toBeLessThan(10)
  })

  it('grows the queue when consumers are too slow, and prefetch caps unacked', () => {
    const e = make(one({ consumers: 1, processingMs: 1000, prefetch: 3 }, 10))
    e.step(200)
    expect(e.state.queues.q.ready.length).toBeGreaterThan(100)
    expect(queueUnacked(e.state, 'q')).toBeLessThanOrEqual(3)
  })

  it('counts unroutable messages', () => {
    const cfg = one()
    cfg.producers[0].routingKeys = ['nope']
    const e = make(cfg)
    e.step(50)
    expect(e.state.unroutable).toBe(e.state.published)
  })

  it('rejects to the DLQ when requeue is off, and loops when it is on', () => {
    const dlq = make(one({ failRate: 1, requeueOnFail: false }, 5))
    dlq.step(100)
    expect(dlq.state.dlqTotal).toBeGreaterThan(20)
    expect(dlq.state.dlq[0].reason).toBe('rejected')

    const loop = make(one({ failRate: 0, requeueOnFail: true }, 0))
    loop.step(5)
    loop.dispatch({ type: 'poison', key: 'k' })
    loop.step(100)
    expect(loop.state.queues.q.stats.requeued).toBeGreaterThan(10)
    expect(loop.state.dlqTotal).toBe(0)
  })

  it('expires messages by TTL and drops head on max-length', () => {
    const ttl = make(one({ consumers: 0, ttlMs: 1000 }, 10))
    ttl.step(100)
    expect(ttl.state.queues.q.stats.expired).toBeGreaterThan(50)
    expect(ttl.state.queues.q.ready.length).toBeLessThan(25)

    const max = make(one({ consumers: 0, maxLength: 20 }, 10))
    max.step(100)
    expect(max.state.queues.q.ready.length).toBe(20)
    expect(max.state.dlq.some((d) => d.reason === 'maxlen')).toBe(true)
  })

  it('requeues unacked messages when a consumer dies (manual) but loses them (auto)', () => {
    const manual = make(one({ consumers: 1, processingMs: 5000, prefetch: 10 }, 10))
    manual.step(30)
    const id = manual.state.consumers[0].id
    const inflight = manual.state.consumers[0].inFlight.length
    expect(inflight).toBeGreaterThan(0)
    manual.dispatch({ type: 'killConsumer', id })
    manual.step(1)
    expect(manual.state.queues.q.stats.requeued).toBe(inflight)
    expect(manual.state.queues.q.stats.lost).toBe(0)

    const auto = make({ ...one({ consumers: 1, processingMs: 5000 }, 10), ackMode: 'auto' })
    auto.step(30)
    const n = auto.state.consumers[0].inFlight.length
    expect(n).toBeGreaterThan(10) // prefetch e'tiborsiz — consumer'ga to'kib yuboriladi
    auto.dispatch({ type: 'killConsumer', id: auto.state.consumers[0].id })
    auto.step(1)
    expect(auto.state.queues.q.stats.lost).toBe(n)
  })

  it('is deterministic and rewinds', () => {
    const a = make(DEFAULT_RABBIT_CONFIG, 's')
    const b = make(DEFAULT_RABBIT_CONFIG, 's')
    a.step(200)
    b.step(200)
    expect(a.state.acked).toBe(b.state.acked)
    const snap = JSON.stringify(a.state.queues)
    a.seek(37)
    a.seek(200)
    expect(JSON.stringify(a.state.queues)).toBe(snap)
  })
})
