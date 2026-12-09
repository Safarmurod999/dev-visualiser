import type { SimContext, SimulationModel } from '@/engine'
import { pushHistory } from '@/sim/requests'

/**
 * Rate limiter algoritmlari (14-qadam). Bitta kirish oqimi 1–3 ta "yo'lak"ka (lane) bir vaqtda
 * beriladi: har yo'lak o'z algoritmi va sozlamalari bilan qaror qiladi, shuning uchun taqqoslash adolatli.
 *
 * Algoritmlar: token bucket, leaky bucket (navbat sifatida), fixed window, sliding window log,
 * sliding window counter. Kalit: umumiy yoki har klient uchun. Taqsimlangan rejim: bir nechta API
 * instance va umumiy (Redis kabi) yoki lokal hisoblagich.
 */

export const TICK_MS = 50
export const TICKS_PER_SECOND = 1000 / TICK_MS
const SAMPLE_EVERY = 5 // 250 ms
const HISTORY_POINTS = 240 // 60 s
export const TIMELINE_TICKS = 200 // 10 s
export const MAX_LANES = 3
const LOG_CAP = 2000

export type Algo = 'token-bucket' | 'leaky-bucket' | 'fixed-window' | 'sliding-log' | 'sliding-counter'
export const ALGOS: Algo[] = ['token-bucket', 'leaky-bucket', 'fixed-window', 'sliding-log', 'sliding-counter']
export const ALGO_LABEL: Record<Algo, string> = {
  'token-bucket': 'Token bucket',
  'leaky-bucket': 'Leaky bucket',
  'fixed-window': 'Fixed window',
  'sliding-log': 'Sliding window log',
  'sliding-counter': 'Sliding window counter',
}

export type KeyBy = 'global' | 'client'
/** shared — bitta umumiy hisoblagich; local — har instance o'z hisoblagichi, to'liq limit bilan; split — limit instance'lar soniga bo'lingan. */
export type CounterMode = 'shared' | 'local' | 'split'

export interface LaneConfig {
  algo: Algo
  /** Oynadagi ruxsat etilgan so'rovlar (token bucket / leaky: shu tezlikda to'ladi / oqadi). */
  limit: number
  windowMs: number
  /** Token bucket sig'imi yoki leaky bucket navbati hajmi. */
  capacity: number
  keyBy: KeyBy
  counter: CounterMode
}

export interface TrafficConfig {
  /** So'rov/s (on-off rejimida "on" paytidagi tezlik). */
  rate: number
  pattern: 'steady' | 'onoff'
  onMs: number
  offMs: number
  clients: number
  /** 0-klient ulushi (0 = hammaga teng). */
  hotShare: number
  instances: number
}

export interface RateLimiterConfig {
  traffic: TrafficConfig
  lanes: LaneConfig[]
}

export type RateLimiterInput =
  | { type: 'setTraffic'; patch: Partial<TrafficConfig> }
  | { type: 'setLane'; lane: number; patch: Partial<LaneConfig> }
  | { type: 'setLaneCount'; count: number }
  | { type: 'burst'; count: number; spreadMs: number; client?: number }

/** Bitta hisoblagich holati (hamma algoritmlar maydonlari; ishlatilmaganlari 0). */
export interface Bucket {
  key: string
  instance: number
  client: number
  tokens: number
  last: number
  queue: { at: number; client: number }[]
  nextDrain: number
  windowStart: number
  count: number
  prevCount: number
  log: number[]
}

export interface TimelineCell {
  allowed: number
  rejected: number
}

export interface LaneState {
  buckets: Record<string, Bucket>
  totals: { arrivals: number; allowed: number; rejected: number; queued: number }
  perClient: { allowed: number; rejected: number }[]
  /** Oxirgi oyna ichidagi o'tgan so'rovlar vaqtlari (istalgan oynadagi maksimum uchun). */
  recent: number[]
  peakWindow: number
  sample: { allowed: number; rejected: number; peak: number; delaySum: number; delayed: number }
  tick: TimelineCell
  timeline: TimelineCell[]
}

export interface HistoryPoint {
  t: number
  arrivals: number
  limit: number
  a0: number
  a1: number
  a2: number
  r0: number
  r1: number
  r2: number
  w0: number
  w1: number
  w2: number
  d0: number
  d1: number
  d2: number
}

export interface RateLimiterState {
  config: RateLimiterConfig
  lanes: LaneState[]
  pending: { at: number; client: number }[]
  arrivalsTick: number
  sampleArrivals: number
  arrivalTimeline: number[]
  history: HistoryPoint[]
}

// --- Algoritmlar ---

/** Instance'lar soniga qarab bitta hisoblagichning haqiqiy limiti. */
export function effective(lane: LaneConfig, instances: number): { limit: number; capacity: number } {
  if (lane.counter !== 'split' || instances <= 1) return { limit: lane.limit, capacity: lane.capacity }
  return { limit: lane.limit / instances, capacity: Math.max(lane.algo === 'leaky-bucket' ? 0 : 1, lane.capacity / instances) }
}

/** Yo'lakning jami limiti (har klientga kalit bo'lsa — klientlar soniga ko'paytiriladi). */
export function totalLimit(lane: LaneConfig, clients: number): number {
  return lane.keyBy === 'client' ? lane.limit * clients : lane.limit
}

export function bucketKey(lane: LaneConfig, instance: number, client: number): string {
  const inst = lane.counter === 'shared' ? '*' : String(instance)
  const cl = lane.keyBy === 'client' ? String(client) : '*'
  return `${inst}|${cl}`
}

function newBucket(key: string, instance: number, client: number, capacity: number, now: number): Bucket {
  return { key, instance, client, tokens: capacity, last: now, queue: [], nextDrain: 0, windowStart: 0, count: 0, prevCount: 0, log: [] }
}

export type Decision = 'allow' | 'reject' | 'queue'

/**
 * Bitta so'rov uchun qaror. `now` — ms. Leaky bucket navbatga qo'yganda 'queue' qaytaradi:
 * u keyinroq `drain` bilan chiqadi.
 */
export function decide(b: Bucket, algo: Algo, limit: number, windowMs: number, capacity: number, now: number): Decision {
  switch (algo) {
    case 'token-bucket': {
      b.tokens = Math.min(capacity, b.tokens + ((now - b.last) * limit) / windowMs)
      b.last = now
      if (b.tokens >= 1 - 1e-9) {
        b.tokens -= 1
        return 'allow'
      }
      return 'reject'
    }
    case 'leaky-bucket': {
      const interval = windowMs / limit
      if (b.queue.length === 0 && b.nextDrain <= now) {
        b.nextDrain = now + interval
        return 'allow'
      }
      if (b.queue.length < Math.floor(capacity)) return 'queue'
      return 'reject'
    }
    case 'fixed-window': {
      const ws = Math.floor(now / windowMs) * windowMs
      if (ws !== b.windowStart) {
        b.windowStart = ws
        b.count = 0
      }
      if (b.count < limit - 1e-9) {
        b.count++
        return 'allow'
      }
      return 'reject'
    }
    case 'sliding-log': {
      while (b.log.length > 0 && b.log[0] <= now - windowMs) b.log.shift()
      if (b.log.length < limit - 1e-9) {
        b.log.push(now)
        return 'allow'
      }
      return 'reject'
    }
    case 'sliding-counter': {
      rollCounter(b, windowMs, now)
      if (slidingEstimate(b, windowMs, now) < limit - 1e-9) {
        b.count++
        return 'allow'
      }
      return 'reject'
    }
  }
}

function rollCounter(b: Bucket, windowMs: number, now: number) {
  const ws = Math.floor(now / windowMs) * windowMs
  if (ws !== b.windowStart) {
    b.prevCount = ws - b.windowStart === windowMs ? b.count : 0
    b.count = 0
    b.windowStart = ws
  }
}

/** Sliding window counter bahosi: oldingi oyna × qolgan ulush + joriy oyna. */
export function slidingEstimate(b: Bucket, windowMs: number, now: number): number {
  const into = (now - b.windowStart) / windowMs
  return b.prevCount * Math.max(0, 1 - into) + b.count
}

/** Token bucket'ning `now` paytidagi tokenlari (holatni o'zgartirmaydi). */
export function tokensAt(b: Bucket, limit: number, windowMs: number, capacity: number, now: number): number {
  return Math.min(capacity, b.tokens + ((now - b.last) * limit) / windowMs)
}

// --- Trafik ---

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

export function currentRate(t: TrafficConfig, now: number): number {
  if (t.pattern === 'steady') return t.rate
  const period = t.onMs + t.offMs
  return now % period < t.onMs ? t.rate : 0
}

function pickClient(t: TrafficConfig, ctx: SimContext): number {
  if (t.clients <= 1) return 0
  const r = ctx.rng.next()
  if (t.hotShare > 0) {
    if (r < t.hotShare) return 0
    return 1 + Math.min(t.clients - 2, Math.floor(((r - t.hotShare) / (1 - t.hotShare)) * (t.clients - 1)))
  }
  return Math.min(t.clients - 1, Math.floor(r * t.clients))
}

// --- Yo'lak ---

function newLane(clients: number): LaneState {
  return {
    buckets: {},
    totals: { arrivals: 0, allowed: 0, rejected: 0, queued: 0 },
    perClient: Array.from({ length: clients }, () => ({ allowed: 0, rejected: 0 })),
    recent: [],
    peakWindow: 0,
    sample: { allowed: 0, rejected: 0, peak: 0, delaySum: 0, delayed: 0 },
    tick: { allowed: 0, rejected: 0 },
    timeline: [],
  }
}

function resetLane(s: RateLimiterState, i: number) {
  const old = s.lanes[i]
  const fresh = newLane(s.config.traffic.clients)
  if (old) fresh.timeline = old.timeline
  s.lanes[i] = fresh
}

function onAllowed(lane: LaneState, cfg: LaneConfig, client: number, at: number, delay: number) {
  lane.totals.allowed++
  lane.tick.allowed++
  lane.sample.allowed++
  if (lane.perClient[client]) lane.perClient[client].allowed++
  lane.recent.push(at)
  while (lane.recent.length > 0 && lane.recent[0] <= at - cfg.windowMs) lane.recent.shift()
  if (lane.recent.length > LOG_CAP) lane.recent.splice(0, lane.recent.length - LOG_CAP)
  lane.peakWindow = Math.max(lane.peakWindow, lane.recent.length)
  lane.sample.peak = Math.max(lane.sample.peak, lane.recent.length)
  lane.sample.delaySum += delay
  lane.sample.delayed++
}

function onRejected(lane: LaneState, client: number) {
  lane.totals.rejected++
  lane.tick.rejected++
  lane.sample.rejected++
  if (lane.perClient[client]) lane.perClient[client].rejected++
}

/** Leaky bucket navbatini `until` gacha bo'shatadi (bir xil oraliqda, tartib bilan). */
function drain(lane: LaneState, cfg: LaneConfig, instances: number, until: number) {
  if (cfg.algo !== 'leaky-bucket') return
  const { limit } = effective(cfg, instances)
  const interval = cfg.windowMs / limit
  for (const b of Object.values(lane.buckets)) {
    while (b.queue.length > 0 && b.nextDrain <= until) {
      const item = b.queue.shift()!
      onAllowed(lane, cfg, item.client, b.nextDrain, b.nextDrain - item.at)
      b.nextDrain += interval
    }
  }
}

function offer(s: RateLimiterState, laneIdx: number, client: number, instance: number, at: number) {
  const cfg = s.config.lanes[laneIdx]
  const lane = s.lanes[laneIdx]
  const instances = s.config.traffic.instances
  const { limit, capacity } = effective(cfg, instances)
  const key = bucketKey(cfg, instance, client)
  let b = lane.buckets[key]
  if (!b) {
    b = newBucket(key, cfg.counter === 'shared' ? -1 : instance, cfg.keyBy === 'client' ? client : -1, capacity, at)
    lane.buckets[key] = b
  }
  lane.totals.arrivals++
  // navbatdagilar shu so'rovdan oldin chiqib ketsin
  drain(lane, cfg, instances, at)
  const d = decide(b, cfg.algo, limit, cfg.windowMs, capacity, at)
  if (d === 'allow') onAllowed(lane, cfg, client, at, 0)
  else if (d === 'queue') {
    b.queue.push({ at, client })
    lane.totals.queued++
  } else onRejected(lane, client)
}

// --- Model ---

export const rateLimiterModel: SimulationModel<RateLimiterState, RateLimiterConfig, RateLimiterInput> = {
  id: 'rate-limiter',
  init: (config) => {
    const cfg = structuredClone(config)
    return {
      config: cfg,
      lanes: cfg.lanes.map(() => newLane(cfg.traffic.clients)),
      pending: [],
      arrivalsTick: 0,
      sampleArrivals: 0,
      arrivalTimeline: [],
      history: [],
    }
  },

  onTick: (s, ctx) => {
    const from = ctx.tick * TICK_MS
    const to = from + TICK_MS
    const t = s.config.traffic
    // Kirish oqimi bir marta yaratiladi va hamma yo'laklarga bir xil beriladi.
    const n = poisson(ctx, (currentRate(t, from) * TICK_MS) / 1000)
    const arrivals: { at: number; client: number }[] = []
    for (let i = 0; i < n; i++) arrivals.push({ at: from + ctx.rng.next() * TICK_MS, client: pickClient(t, ctx) })
    while (s.pending.length > 0 && s.pending[0].at < to) arrivals.push(s.pending.shift()!)
    arrivals.sort((a, b) => a.at - b.at)
    const instances = arrivals.map(() => (t.instances > 1 ? ctx.rng.int(0, t.instances - 1) : 0))

    for (const lane of s.lanes) lane.tick = { allowed: 0, rejected: 0 }
    arrivals.forEach((a, i) => {
      for (let l = 0; l < s.lanes.length; l++) offer(s, l, a.client, instances[i], a.at)
    })
    s.lanes.forEach((lane, l) => drain(lane, s.config.lanes[l], t.instances, to))

    s.arrivalsTick = arrivals.length
    s.sampleArrivals += arrivals.length
    s.arrivalTimeline.push(arrivals.length)
    if (s.arrivalTimeline.length > TIMELINE_TICKS) s.arrivalTimeline.shift()
    for (const lane of s.lanes) {
      lane.timeline.push(lane.tick)
      if (lane.timeline.length > TIMELINE_TICKS) lane.timeline.shift()
    }

    if ((ctx.tick + 1) % SAMPLE_EVERY === 0) {
      const k = 1000 / (SAMPLE_EVERY * TICK_MS)
      const lane0 = s.config.lanes[0]
      const p: HistoryPoint = {
        t: to / 1000,
        arrivals: s.sampleArrivals * k,
        limit: lane0 ? (lane0.limit * 1000) / lane0.windowMs : 0,
        a0: 0,
        a1: 0,
        a2: 0,
        r0: 0,
        r1: 0,
        r2: 0,
        w0: 0,
        w1: 0,
        w2: 0,
        d0: 0,
        d1: 0,
        d2: 0,
      }
      s.lanes.forEach((lane, l) => {
        const idx = l as 0 | 1 | 2
        p[`a${idx}`] = lane.sample.allowed * k
        p[`r${idx}`] = lane.sample.rejected * k
        // sample ichidagi eng katta qiymat yoki hozirgi oynadagi son
        const win = s.config.lanes[l].windowMs
        while (lane.recent.length > 0 && lane.recent[0] <= to - win) lane.recent.shift()
        p[`w${idx}`] = Math.max(lane.sample.peak, lane.recent.length)
        p[`d${idx}`] = lane.sample.delayed > 0 ? lane.sample.delaySum / lane.sample.delayed : 0
        lane.sample = { allowed: 0, rejected: 0, peak: 0, delaySum: 0, delayed: 0 }
      })
      s.sampleArrivals = 0
      pushHistory(s.history, p, HISTORY_POINTS)
    }
  },

  handleInput: (s, input, ctx) => {
    const now = ctx.tick * TICK_MS
    switch (input.type) {
      case 'setTraffic': {
        const prevClients = s.config.traffic.clients
        Object.assign(s.config.traffic, input.patch)
        if (input.patch.clients !== undefined && input.patch.clients !== prevClients) {
          for (const lane of s.lanes) {
            while (lane.perClient.length < s.config.traffic.clients) lane.perClient.push({ allowed: 0, rejected: 0 })
            lane.perClient.length = s.config.traffic.clients
          }
        }
        if (input.patch.instances !== undefined) s.lanes.forEach((_, i) => resetLane(s, i))
        ctx.log(`Trafik: ${describeTraffic(input.patch)}`)
        return
      }
      case 'setLane': {
        const cfg = s.config.lanes[input.lane]
        if (!cfg) return
        Object.assign(cfg, input.patch)
        resetLane(s, input.lane)
        ctx.log(`${input.lane + 1}-yo‘lak: ${ALGO_LABEL[cfg.algo]}, ${cfg.limit} / ${cfg.windowMs / 1000} s${cfg.keyBy === 'client' ? ', har klientga' : ''}`)
        return
      }
      case 'setLaneCount': {
        const count = Math.max(1, Math.min(MAX_LANES, Math.round(input.count)))
        while (s.config.lanes.length < count) {
          const used = new Set(s.config.lanes.map((l) => l.algo))
          const algo = ALGOS.find((a) => !used.has(a)) ?? 'token-bucket'
          s.config.lanes.push(lane({ ...(s.config.lanes[0] ?? {}), algo }))
          s.lanes.push(newLane(s.config.traffic.clients))
        }
        s.config.lanes.length = count
        s.lanes.length = count
        return
      }
      case 'burst': {
        const count = Math.max(0, Math.min(500, Math.round(input.count)))
        for (let i = 0; i < count; i++) {
          const at = now + (count > 1 ? (input.spreadMs * i) / (count - 1) : 0)
          s.pending.push({ at, client: input.client ?? 0 })
        }
        s.pending.sort((a, b) => a.at - b.at)
        ctx.log(`Portlash: ${count} ta so‘rov ${input.spreadMs} ms ichida`, 'warn')
        return
      }
    }
  },
}

function describeTraffic(p: Partial<TrafficConfig>): string {
  const parts: string[] = []
  if (p.rate !== undefined) parts.push(`${p.rate} r/s`)
  if (p.pattern !== undefined) parts.push(p.pattern === 'onoff' ? 'to‘lqinli' : 'tekis')
  if (p.clients !== undefined) parts.push(`${p.clients} klient`)
  if (p.hotShare !== undefined) parts.push(`issiq klient ${Math.round(p.hotShare * 100)}%`)
  if (p.instances !== undefined) parts.push(`${p.instances} instance`)
  return parts.join(', ') || 'o‘zgardi'
}

// --- Standart sozlamalar ---

export const lane = (o: Partial<LaneConfig> = {}): LaneConfig => ({
  algo: 'token-bucket',
  limit: 10,
  windowMs: 1000,
  capacity: 10,
  keyBy: 'global',
  counter: 'shared',
  ...o,
})

export const traffic = (o: Partial<TrafficConfig> = {}): TrafficConfig => ({
  rate: 8,
  pattern: 'steady',
  onMs: 1000,
  offMs: 2000,
  clients: 1,
  hotShare: 0,
  instances: 1,
  ...o,
})

export const DEFAULT_RATE_LIMITER_CONFIG: RateLimiterConfig = {
  traffic: traffic(),
  lanes: [lane({ algo: 'fixed-window' }), lane({ algo: 'sliding-log' }), lane({ algo: 'sliding-counter' })],
}

// --- Ishonchsiz ma'lumotni tekshirish ---

const num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function isLane(l: unknown): l is LaneConfig {
  return (
    isObj(l) &&
    ALGOS.includes(l.algo as Algo) &&
    num(l.limit, 1, 1000) &&
    num(l.windowMs, 100, 60_000) &&
    num(l.capacity, 0, 1000) &&
    (l.keyBy === 'global' || l.keyBy === 'client') &&
    (l.counter === 'shared' || l.counter === 'local' || l.counter === 'split')
  )
}

function isTraffic(t: unknown): t is TrafficConfig {
  return (
    isObj(t) &&
    num(t.rate, 0, 1000) &&
    (t.pattern === 'steady' || t.pattern === 'onoff') &&
    num(t.onMs, 50, 60_000) &&
    num(t.offMs, 0, 60_000) &&
    num(t.clients, 1, 8) &&
    Number.isInteger(t.clients) &&
    num(t.hotShare, 0, 0.95) &&
    num(t.instances, 1, 8) &&
    Number.isInteger(t.instances)
  )
}

export function isRateLimiterConfig(c: unknown): c is RateLimiterConfig {
  return isObj(c) && isTraffic(c.traffic) && Array.isArray(c.lanes) && c.lanes.length >= 1 && c.lanes.length <= MAX_LANES && c.lanes.every(isLane)
}

export function isRateLimiterInput(i: unknown): i is RateLimiterInput {
  if (!isObj(i)) return false
  switch (i.type) {
    case 'setTraffic':
      return isObj(i.patch) && Object.keys(i.patch).every((k) => k in traffic()) && isTraffic({ ...traffic(), ...i.patch })
    case 'setLane':
      return num(i.lane, 0, MAX_LANES - 1) && Number.isInteger(i.lane) && isObj(i.patch) && Object.keys(i.patch).every((k) => k in lane()) && isLane({ ...lane(), ...i.patch })
    case 'setLaneCount':
      return num(i.count, 1, MAX_LANES)
    case 'burst':
      return num(i.count, 0, 500) && num(i.spreadMs, 0, 60_000) && (i.client === undefined || num(i.client, 0, 7))
    default:
      return false
  }
}
