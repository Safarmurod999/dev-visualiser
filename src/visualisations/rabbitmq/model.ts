import type { SimContext, SimulationModel } from '@/engine'

/**
 * RabbitMQ modeli (1 tick = 100 ms): producer -> exchange -> binding -> queue -> consumer.
 * Exchange turlari (direct/fanout/topic), prefetch, manual/auto ack, nack + requeue,
 * dead-letter (rad etilgan, TTL o'tgan, navbat to'lganda tushib qolgan xabarlar).
 */

export const TICK_MS = 100
export const TICKS_PER_SECOND = 1000 / TICK_MS
const HISTORY = 600
const MAX_READY = 5000

export type ExchangeType = 'direct' | 'fanout' | 'topic'
export type AckMode = 'manual' | 'auto'

export interface QueueSetting {
  name: string
  /** direct: aniq routing key; topic: naqsh (`*.error`, `app.#`); fanout: e'tiborsiz. */
  bindings: string[]
  consumers: number
  /** Bitta consumer'ga bir vaqtda beriladigan ack'lanmagan xabarlar soni. */
  prefetch: number
  /** O'rtacha qayta ishlash vaqti (ms). */
  processingMs: number
  /** Qayta ishlash xato bilan tugash ehtimoli (0..1). */
  failRate: number
  /** Xatoda nack(requeue=true) — navbatga qaytadi; aks holda reject -> DLQ. */
  requeueOnFail: boolean
  /** x-message-ttl (ms), null — cheksiz. */
  ttlMs: number | null
  /** x-max-length, null — cheksiz. To'lganda eng eski xabar tushadi (drop-head). */
  maxLength: number | null
  /** Dead-letter exchange ulanganmi. */
  deadLetter: boolean
}

export interface ProducerSetting {
  name: string
  /** Xabar/soniya. */
  rate: number
  /** Har xabar uchun shu kalitlardan biri tasodifan tanlanadi. */
  routingKeys: string[]
}

export interface RabbitConfig {
  exchangeType: ExchangeType
  ackMode: AckMode
  producers: ProducerSetting[]
  queues: QueueSetting[]
}

export interface Message {
  id: number
  key: string
  publishedAt: number
  enqueuedAt: number
  deliveries: number
  poison: boolean
}

export interface InFlight {
  msg: Message
  doneAt: number
}

export interface Consumer {
  id: number
  queue: string
  alive: boolean
  inFlight: InFlight[]
  processed: number
}

export interface QueueState {
  setting: QueueSetting
  ready: Message[]
  /** Round-robin uchun keyingi consumer indeksi. */
  rr: number
  stats: { enqueued: number; acked: number; requeued: number; deadLettered: number; dropped: number; expired: number; lost: number }
}

export interface DeadLetter {
  msg: Message
  queue: string
  reason: 'rejected' | 'expired' | 'maxlen'
  at: number
}

export interface Flows {
  /** EMA, xabar/tick. */
  produce: Record<string, number>
  route: Record<string, number>
  deliver: Record<string, number>
  dead: number
}

export interface HistoryPoint {
  tick: number
  depth: Record<string, number>
  unacked: Record<string, number>
  published: number
  acked: number
}

export interface RabbitState {
  config: RabbitConfig
  queues: Record<string, QueueState>
  consumers: Consumer[]
  dlq: DeadLetter[]
  dlqTotal: number
  nextMsgId: number
  nextConsumerId: number
  published: number
  unroutable: number
  acked: number
  burst: { key: string | null; remaining: number } | null
  poisonQueued: string[]
  flows: Flows
  /** Joriy tick'da sanalgan oqimlar (EMA uchun). */
  tickCounts: { produce: Record<string, number>; route: Record<string, number>; deliver: Record<string, number>; dead: number; acked: number; published: number }
  history: HistoryPoint[]
}

export type RabbitInput =
  | { type: 'setExchangeType'; value: ExchangeType }
  | { type: 'setAckMode'; value: AckMode }
  | { type: 'setProducer'; name: string; patch: Partial<Omit<ProducerSetting, 'name'>> }
  | { type: 'setQueue'; name: string; patch: Partial<Omit<QueueSetting, 'name' | 'consumers'>> }
  | { type: 'addConsumer'; queue: string }
  | { type: 'removeConsumer'; queue: string }
  | { type: 'killConsumer'; id: number }
  | { type: 'burst'; count: number; key: string | null }
  | { type: 'poison'; key: string }
  | { type: 'purgeDlq' }

// ------------------------------------------------------------------ routing

/** AMQP topic naqshi: `*` — bitta so'z, `#` — nol yoki ko'p so'z. */
export function topicMatches(pattern: string, key: string): boolean {
  const p = pattern.split('.')
  const k = key.split('.')
  const match = (i: number, j: number): boolean => {
    if (i === p.length) return j === k.length
    if (p[i] === '#') {
      for (let n = j; n <= k.length; n++) if (match(i + 1, n)) return true
      return false
    }
    if (j === k.length) return false
    return (p[i] === '*' || p[i] === k[j]) && match(i + 1, j + 1)
  }
  return match(0, 0)
}

export function routeTargets(config: RabbitConfig, key: string): string[] {
  return config.queues
    .filter((q) => {
      if (config.exchangeType === 'fanout') return true
      if (config.exchangeType === 'direct') return q.bindings.includes(key)
      return q.bindings.some((b) => topicMatches(b, key))
    })
    .map((q) => q.name)
}

// ------------------------------------------------------------------ model

const emaUpdate = (prev: number, value: number) => prev * 0.8 + value * 0.2

/** Puasson taqsimoti (Knuth): o'rtacha `lambda` ta hodisa. */
function poisson(ctx: SimContext, lambda: number): number {
  if (lambda <= 0) return 0
  if (lambda > 30) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * (ctx.rng.next() + ctx.rng.next() + ctx.rng.next() - 1.5) * 2))
  const L = Math.exp(-lambda)
  let k = 0
  let p = 1
  do {
    k++
    p *= ctx.rng.next()
  } while (p > L)
  return k - 1
}

function makeConsumers(s: RabbitState, queue: string, n: number) {
  for (let i = 0; i < n; i++) s.consumers.push({ id: s.nextConsumerId++, queue, alive: true, inFlight: [], processed: 0 })
}

function deadLetter(s: RabbitState, q: QueueState, msg: Message, reason: DeadLetter['reason'], ctx: SimContext) {
  if (q.setting.deadLetter) {
    s.dlq.push({ msg, queue: q.setting.name, reason, at: ctx.tick })
    if (s.dlq.length > 200) s.dlq.shift()
    s.dlqTotal++
    s.tickCounts.dead++
    q.stats.deadLettered++
  } else {
    q.stats.dropped++
  }
}

function enqueue(s: RabbitState, q: QueueState, msg: Message, ctx: SimContext) {
  const max = q.setting.maxLength
  if (max !== null && q.ready.length >= max) {
    const head = q.ready.shift()!
    deadLetter(s, q, head, 'maxlen', ctx)
    if (q.stats.dropped + q.stats.deadLettered === 1) ctx.log(`${q.setting.name}: navbat to‘ldi (max-length ${max}) — eng eski xabarlar tushib qolmoqda`, 'warn')
  }
  if (q.ready.length >= MAX_READY) {
    q.stats.dropped++
    return
  }
  q.ready.push({ ...msg, enqueuedAt: ctx.tick })
  q.stats.enqueued++
}

function publish(s: RabbitState, key: string, poison: boolean, ctx: SimContext, producer: string) {
  const msg: Message = { id: s.nextMsgId++, key, publishedAt: ctx.tick, enqueuedAt: ctx.tick, deliveries: 0, poison }
  s.published++
  s.tickCounts.published++
  s.tickCounts.produce[producer] = (s.tickCounts.produce[producer] ?? 0) + 1
  const targets = routeTargets(s.config, key)
  if (targets.length === 0) {
    s.unroutable++
    if (s.unroutable === 1) ctx.log(`“${key}” kaliti hech qaysi binding'ga mos kelmadi — xabar yo‘qoldi (unroutable)`, 'warn')
    return
  }
  for (const t of targets) {
    s.tickCounts.route[t] = (s.tickCounts.route[t] ?? 0) + 1
    enqueue(s, s.queues[t], msg, ctx)
  }
}

function processingTicks(q: QueueSetting, ctx: SimContext) {
  return Math.max(1, Math.round(ctx.rng.exponential(q.processingMs / TICK_MS)))
}

export const rabbitModel: SimulationModel<RabbitState, RabbitConfig, RabbitInput> = {
  id: 'rabbitmq',

  init: (config) => {
    const s: RabbitState = {
      config: structuredClone(config),
      queues: {},
      consumers: [],
      dlq: [],
      dlqTotal: 0,
      nextMsgId: 1,
      nextConsumerId: 1,
      published: 0,
      unroutable: 0,
      acked: 0,
      burst: null,
      poisonQueued: [],
      flows: { produce: {}, route: {}, deliver: {}, dead: 0 },
      tickCounts: { produce: {}, route: {}, deliver: {}, dead: 0, acked: 0, published: 0 },
      history: [],
    }
    for (const q of s.config.queues) {
      s.queues[q.name] = {
        setting: q,
        ready: [],
        rr: 0,
        stats: { enqueued: 0, acked: 0, requeued: 0, deadLettered: 0, dropped: 0, expired: 0, lost: 0 },
      }
      makeConsumers(s, q.name, q.consumers)
    }
    return s
  },

  onTick: (s, ctx) => {
    s.tickCounts = { produce: {}, route: {}, deliver: {}, dead: 0, acked: 0, published: 0 }

    // 1) Producer'lar
    for (const p of s.config.producers) {
      const n = poisson(ctx, p.rate / TICKS_PER_SECOND)
      for (let i = 0; i < n; i++) publish(s, p.routingKeys[ctx.rng.int(0, p.routingKeys.length - 1)] ?? '', false, ctx, p.name)
    }
    if (s.burst && s.burst.remaining > 0) {
      const p = s.config.producers[0]
      const n = Math.min(s.burst.remaining, 20)
      for (let i = 0; i < n; i++) {
        const key = s.burst.key ?? p?.routingKeys[ctx.rng.int(0, p.routingKeys.length - 1)] ?? ''
        publish(s, key, false, ctx, p?.name ?? 'producer')
      }
      s.burst.remaining -= n
      if (s.burst.remaining <= 0) s.burst = null
    }
    for (const key of s.poisonQueued.splice(0)) publish(s, key, true, ctx, s.config.producers[0]?.name ?? 'producer')

    // 2) TTL
    for (const q of Object.values(s.queues)) {
      const ttl = q.setting.ttlMs
      if (ttl === null) continue
      const ttlTicks = Math.max(1, Math.round(ttl / TICK_MS))
      while (q.ready.length > 0 && ctx.tick - q.ready[0].enqueuedAt >= ttlTicks) {
        const m = q.ready.shift()!
        q.stats.expired++
        deadLetter(s, q, m, 'expired', ctx)
      }
    }

    // 3) Tugagan ishlar: ack / nack
    for (const c of s.consumers) {
      if (!c.alive) continue
      const q = s.queues[c.queue]
      const keep: InFlight[] = []
      for (const f of c.inFlight) {
        if (f.doneAt > ctx.tick) {
          keep.push(f)
          continue
        }
        const failed = f.msg.poison || ctx.rng.chance(q.setting.failRate)
        if (!failed) {
          c.processed++
          q.stats.acked++
          s.acked++
          s.tickCounts.acked++
          continue
        }
        if (s.config.ackMode === 'auto') {
          // auto-ack: xabar allaqachon o'chirilgan — xato bo'lsa yo'qoladi
          q.stats.lost++
          continue
        }
        if (q.setting.requeueOnFail) {
          q.ready.unshift(f.msg)
          q.stats.requeued++
          if (f.msg.poison && f.msg.deliveries === 3) ctx.log(`${q.setting.name}: poison xabar #${f.msg.id} qayta-qayta navbatga qaytmoqda (requeue loop)`, 'error')
        } else {
          deadLetter(s, q, f.msg, 'rejected', ctx)
        }
      }
      c.inFlight = keep
    }

    // 4) Yetkazish (prefetch, round-robin)
    for (const q of Object.values(s.queues)) {
      const cons = s.consumers.filter((c) => c.queue === q.setting.name && c.alive)
      if (cons.length === 0) continue
      let idle = 0
      while (q.ready.length > 0 && idle < cons.length) {
        const c = cons[q.rr % cons.length]
        q.rr++
        // auto-ack'da prefetch amalda ishlamaydi: broker xabarlarni consumer xotirasiga to'kib yuboradi
        const limit = s.config.ackMode === 'auto' ? 1000 : Math.max(1, q.setting.prefetch)
        if (c.inFlight.length >= limit) {
          idle++
          continue
        }
        idle = 0
        const msg = q.ready.shift()!
        msg.deliveries++
        c.inFlight.push({ msg, doneAt: ctx.tick + processingTicks(q.setting, ctx) })
        s.tickCounts.deliver[q.setting.name] = (s.tickCounts.deliver[q.setting.name] ?? 0) + 1
      }
    }

    // 5) Oqimlar va tarix
    const f = s.flows
    for (const p of s.config.producers) f.produce[p.name] = emaUpdate(f.produce[p.name] ?? 0, s.tickCounts.produce[p.name] ?? 0)
    for (const q of s.config.queues) {
      f.route[q.name] = emaUpdate(f.route[q.name] ?? 0, s.tickCounts.route[q.name] ?? 0)
      f.deliver[q.name] = emaUpdate(f.deliver[q.name] ?? 0, s.tickCounts.deliver[q.name] ?? 0)
    }
    f.dead = emaUpdate(f.dead, s.tickCounts.dead)
    const depth: Record<string, number> = {}
    const unacked: Record<string, number> = {}
    for (const q of s.config.queues) {
      depth[q.name] = s.queues[q.name].ready.length
      unacked[q.name] = s.consumers.filter((c) => c.queue === q.name).reduce((a, c) => a + c.inFlight.length, 0)
    }
    s.history.push({ tick: ctx.tick, depth, unacked, published: s.tickCounts.published, acked: s.tickCounts.acked })
    if (s.history.length > HISTORY) s.history.shift()
  },

  handleInput: (s, input, ctx) => {
    switch (input.type) {
      case 'setExchangeType':
        s.config.exchangeType = input.value
        ctx.log(`Exchange turi: ${input.value}`)
        return
      case 'setAckMode':
        s.config.ackMode = input.value
        ctx.log(`Ack rejimi: ${input.value === 'auto' ? 'auto (yetkazilganda darhol)' : 'manual (qayta ishlangandan keyin)'}`)
        return
      case 'setProducer': {
        const p = s.config.producers.find((x) => x.name === input.name)
        if (p) Object.assign(p, input.patch)
        return
      }
      case 'setQueue': {
        const q = s.queues[input.name]
        if (!q) return
        Object.assign(q.setting, input.patch)
        const cfg = s.config.queues.find((x) => x.name === input.name)
        if (cfg && cfg !== q.setting) Object.assign(cfg, input.patch)
        return
      }
      case 'addConsumer': {
        if (!s.queues[input.queue]) return
        makeConsumers(s, input.queue, 1)
        s.queues[input.queue].setting.consumers++
        ctx.log(`${input.queue}: consumer qo‘shildi`)
        return
      }
      case 'removeConsumer': {
        const idx = s.consumers.findLastIndex((c) => c.queue === input.queue && c.alive)
        if (idx < 0) return
        const c = s.consumers[idx]
        requeueUnacked(s, c, ctx, 'to‘xtatildi')
        s.consumers.splice(idx, 1)
        s.queues[input.queue].setting.consumers = Math.max(0, s.queues[input.queue].setting.consumers - 1)
        return
      }
      case 'killConsumer': {
        const c = s.consumers.find((x) => x.id === input.id)
        if (!c || !c.alive) return
        c.alive = false
        requeueUnacked(s, c, ctx, 'yiqildi')
        return
      }
      case 'burst':
        s.burst = { key: input.key, remaining: input.count }
        ctx.log(`Trafik portlashi: ${input.count} ta xabar`, 'warn')
        return
      case 'poison':
        s.poisonQueued.push(input.key)
        ctx.log(`Poison xabar yuborildi (kalit “${input.key}”) — uni qayta ishlash har doim xato bilan tugaydi`, 'warn')
        return
      case 'purgeDlq':
        s.dlq = []
        return
    }
  },
}

function requeueUnacked(s: RabbitState, c: Consumer, ctx: SimContext, why: string) {
  const q = s.queues[c.queue]
  const n = c.inFlight.length
  if (s.config.ackMode === 'manual') {
    // Ack'lanmagan xabarlar navbat boshiga qaytadi (redelivered)
    for (const f of [...c.inFlight].reverse()) q.ready.unshift(f.msg)
    q.stats.requeued += n
    ctx.log(`Consumer #${c.id} ${why}: ${n} ta ack'lanmagan xabar navbatga qaytdi (redelivered)`, n > 0 ? 'warn' : 'info')
  } else {
    q.stats.lost += n
    ctx.log(`Consumer #${c.id} ${why}: auto-ack sabab ${n} ta xabar YO‘QOLDI`, n > 0 ? 'error' : 'info')
  }
  c.inFlight = []
}

// ------------------------------------------------------------------ selectors

export function queueUnacked(s: RabbitState, queue: string) {
  return s.consumers.filter((c) => c.queue === queue).reduce((a, c) => a + c.inFlight.length, 0)
}

export const DEFAULT_QUEUE: Omit<QueueSetting, 'name' | 'bindings'> = {
  consumers: 2,
  prefetch: 5,
  processingMs: 300,
  failRate: 0,
  requeueOnFail: true,
  ttlMs: null,
  maxLength: null,
  deadLetter: true,
}

export const DEFAULT_RABBIT_CONFIG: RabbitConfig = {
  exchangeType: 'direct',
  ackMode: 'manual',
  producers: [{ name: 'orders-api', rate: 8, routingKeys: ['order.created', 'order.paid'] }],
  queues: [
    { name: 'emails', bindings: ['order.created'], ...DEFAULT_QUEUE },
    { name: 'billing', bindings: ['order.paid'], ...DEFAULT_QUEUE },
  ],
}
