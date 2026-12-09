import type { SimContext, SimulationModel } from '@/engine'

/**
 * Redis kesh modeli (1 tick = 100 ms), "cache-aside" naqshi: ilova avval Redis'dan
 * so'raydi, topilmasa (miss) ma'lumotlar bazasidan o'qib, Redis'ga TTL bilan yozadi.
 * maxmemory (kalitlar soni) to'lganda eviction siyosati ishlaydi: Redis kabi
 * tasodifiy 5 ta kalitni tanlab (maxmemory-samples), ulardan eng "yaroqsizini" o'chiradi.
 */

export const TICK_MS = 100
export const TICKS_PER_SECOND = 1000 / TICK_MS
const HISTORY = 600
const SAMPLES = 5
const LFU_DECAY_TICKS = 100

export type EvictionPolicy = 'noeviction' | 'allkeys-lru' | 'allkeys-lfu' | 'allkeys-random' | 'volatile-ttl'

export interface RedisConfig {
  /** Turli kalitlar soni (masalan, 200 ta mahsulot). */
  keyspace: number
  /** maxmemory — keshda sig'adigan kalitlar soni. */
  maxKeys: number
  policy: EvictionPolicy
  /** Yangi yozilgan kalit TTL'i (ms), null — muddatsiz. */
  ttlMs: number | null
  /** TTL'ga qo'shiladigan tasodifiy farq (0..1): 0.2 = ±20%. */
  ttlJitter: number
  /** Ilova so'rovlari / soniya. */
  requestRate: number
  /** Zipf parametri: 0 — hamma kalit teng, 1+ — bir nechta "issiq" kalit. */
  skew: number
  /** DB'dan o'qish vaqti (ms) — yuklama bo'lmaganda. */
  dbLatencyMs: number
  /** DB bir soniyada bajara oladigan so'rovlar. */
  dbCapacity: number
}

export interface CacheEntry {
  key: number
  setAt: number
  expiresAt: number | null
  lastAccess: number
  /** LFU hisoblagichi (vaqt o'tishi bilan kamayadi). */
  freq: number
}

export interface Loading {
  key: number
  /** DB javobi qachon keladi. */
  readyAt: number
  /** Shu kalit uchun DB'ga ketgan parallel so'rovlar (stampede). */
  waiters: number
}

export interface TickStats {
  requests: number
  hits: number
  misses: number
  dbQueries: number
  evictions: number
  expirations: number
  oomErrors: number
  latencySum: number
}

export interface HistoryPoint extends TickStats {
  tick: number
  used: number
}

export interface RedisState {
  config: RedisConfig
  cache: Record<number, CacheEntry>
  used: number
  loading: Record<number, Loading>
  /** Zipf taqsimoti uchun yig'ma og'irliklar. */
  cdf: number[]
  /** DB navbatidagi so'rovlar (sig'imdan oshgani). */
  dbBacklog: number
  /** Oxirgi tick'da o'chirilgan kalitlar (UI'da qizil chaqnash uchun). */
  evictedNow: number[]
  expiredNow: number[]
  totals: TickStats
  tickStats: TickStats
  history: HistoryPoint[]
  hotBurst: { key: number; remaining: number } | null
}

export type RedisInput =
  | { type: 'setConfig'; patch: Partial<Omit<RedisConfig, 'keyspace'>> }
  | { type: 'flushAll' }
  | { type: 'hotKey'; key: number; seconds: number }
  | { type: 'warmup' }

const emptyStats = (): TickStats => ({ requests: 0, hits: 0, misses: 0, dbQueries: 0, evictions: 0, expirations: 0, oomErrors: 0, latencySum: 0 })

function buildCdf(n: number, skew: number): number[] {
  const out: number[] = []
  let acc = 0
  for (let i = 1; i <= n; i++) {
    acc += 1 / Math.pow(i, skew)
    out.push(acc)
  }
  return out
}

function pickKey(s: RedisState, ctx: SimContext): number {
  const total = s.cdf[s.cdf.length - 1]
  const r = ctx.rng.next() * total
  let lo = 0
  let hi = s.cdf.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (s.cdf[mid] < r) lo = mid + 1
    else hi = mid
  }
  return lo
}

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

function ttlTicks(c: RedisConfig, ctx: SimContext): number | null {
  if (c.ttlMs === null) return null
  const jitter = c.ttlJitter > 0 ? 1 + (ctx.rng.next() * 2 - 1) * c.ttlJitter : 1
  return Math.max(1, Math.round((c.ttlMs * jitter) / TICK_MS))
}

/** Redis kabi: tasodifiy SAMPLES ta kalitdan siyosat bo'yicha eng yomonini tanlaydi. */
function chooseVictim(s: RedisState, ctx: SimContext): number | null {
  const keys = Object.keys(s.cache)
  if (keys.length === 0) return null
  const policy = s.config.policy
  if (policy === 'noeviction') return null
  const sample: CacheEntry[] = []
  for (let i = 0; i < Math.min(SAMPLES, keys.length); i++) sample.push(s.cache[Number(keys[ctx.rng.int(0, keys.length - 1)])])
  switch (policy) {
    case 'allkeys-random':
      return sample[0].key
    case 'allkeys-lru':
      return sample.reduce((a, b) => (b.lastAccess < a.lastAccess ? b : a)).key
    case 'allkeys-lfu':
      return sample.reduce((a, b) => (b.freq < a.freq || (b.freq === a.freq && b.lastAccess < a.lastAccess) ? b : a)).key
    case 'volatile-ttl': {
      const withTtl = sample.filter((e) => e.expiresAt !== null)
      if (withTtl.length === 0) return null
      return withTtl.reduce((a, b) => (b.expiresAt! < a.expiresAt! ? b : a)).key
    }
  }
}

function set(s: RedisState, key: number, ctx: SimContext): boolean {
  if (!s.cache[key] && s.used >= s.config.maxKeys) {
    const victim = chooseVictim(s, ctx)
    if (victim === null) {
      s.tickStats.oomErrors++
      return false
    }
    delete s.cache[victim]
    s.used--
    s.tickStats.evictions++
    s.evictedNow.push(victim)
  }
  const ttl = ttlTicks(s.config, ctx)
  if (!s.cache[key]) s.used++
  s.cache[key] = { key, setAt: ctx.tick, expiresAt: ttl === null ? null : ctx.tick + ttl, lastAccess: ctx.tick, freq: 1 }
  return true
}

/** Joriy DB kechikishi (tick): sig'imdan oshgan navbat kutish vaqtini qo'shadi. */
export function dbLatencyTicks(s: RedisState) {
  const perTick = Math.max(1, s.config.dbCapacity / TICKS_PER_SECOND)
  return Math.max(1, Math.round(s.config.dbLatencyMs / TICK_MS + s.dbBacklog / perTick))
}

export const redisModel: SimulationModel<RedisState, RedisConfig, RedisInput> = {
  id: 'redis',

  init: (config) => ({
    config: { ...config },
    cache: {},
    used: 0,
    loading: {},
    cdf: buildCdf(config.keyspace, config.skew),
    dbBacklog: 0,
    evictedNow: [],
    expiredNow: [],
    totals: emptyStats(),
    tickStats: emptyStats(),
    history: [],
    hotBurst: null,
  }),

  onTick: (s, ctx) => {
    s.tickStats = emptyStats()
    s.evictedNow = []
    s.expiredNow = []
    const t = ctx.tick

    // 1) TTL muddati o'tgan kalitlar (Redis: lazy + aktiv tekshiruv)
    for (const e of Object.values(s.cache)) {
      if (e.expiresAt !== null && e.expiresAt <= t) {
        delete s.cache[e.key]
        s.used--
        s.tickStats.expirations++
        s.expiredNow.push(e.key)
      }
    }
    // LFU hisoblagichlari asta-sekin kamayadi
    if (t % LFU_DECAY_TICKS === 0) for (const e of Object.values(s.cache)) e.freq = Math.floor(e.freq / 2)

    // 2) DB javoblari keldi -> keshga yozish
    for (const l of Object.values(s.loading)) {
      if (l.readyAt > t) continue
      delete s.loading[l.key]
      set(s, l.key, ctx)
    }

    // 3) DB sig'imi: navbat kamayadi
    const perTick = s.config.dbCapacity / TICKS_PER_SECOND
    s.dbBacklog = Math.max(0, s.dbBacklog - perTick)

    // 4) Ilova so'rovlari
    let n = poisson(ctx, s.config.requestRate / TICKS_PER_SECOND)
    let hotExtra = 0
    let hotKey = 0
    if (s.hotBurst) {
      hotExtra = Math.round(s.config.requestRate / TICKS_PER_SECOND)
      hotKey = s.hotBurst.key
      n += hotExtra
      if (--s.hotBurst.remaining <= 0) s.hotBurst = null
    }
    for (let i = 0; i < n; i++) {
      const key = i < hotExtra ? hotKey : pickKey(s, ctx)
      s.tickStats.requests++
      const e = s.cache[key]
      if (e) {
        e.lastAccess = t
        e.freq++
        s.tickStats.hits++
        s.tickStats.latencySum += 1
        continue
      }
      s.tickStats.misses++
      s.tickStats.dbQueries++
      s.dbBacklog++
      const lat = dbLatencyTicks(s)
      s.tickStats.latencySum += lat * TICK_MS
      const l = s.loading[key]
      if (l) {
        // Kalit allaqachon yuklanmoqda, lekin cache-aside'da har bir miss DB'ga boradi (stampede)
        l.waiters++
      } else {
        s.loading[key] = { key, readyAt: t + lat, waiters: 1 }
      }
    }

    // 5) Yig'ma va tarix
    for (const k of Object.keys(s.totals) as (keyof TickStats)[]) s.totals[k] += s.tickStats[k]
    s.history.push({ tick: t, used: s.used, ...s.tickStats })
    if (s.history.length > HISTORY) s.history.shift()
    if (s.tickStats.oomErrors > 0 && s.totals.oomErrors === s.tickStats.oomErrors) {
      ctx.log('OOM: maxmemory to‘ldi va siyosat “noeviction” — yangi kalitlar yozilmayapti (barcha so‘rovlar DB’ga)', 'error')
    }
  },

  handleInput: (s, input, ctx) => {
    switch (input.type) {
      case 'setConfig': {
        const before = s.config.skew
        Object.assign(s.config, input.patch)
        if (input.patch.skew !== undefined && input.patch.skew !== before) s.cdf = buildCdf(s.config.keyspace, s.config.skew)
        if (input.patch.maxKeys !== undefined) {
          // maxmemory kamaytirilsa, ortiqcha kalitlar darhol evict qilinadi
          while (s.used > s.config.maxKeys) {
            const v = chooseVictim(s, ctx)
            if (v === null) break
            delete s.cache[v]
            s.used--
            s.tickStats.evictions++
            s.totals.evictions++
          }
        }
        return
      }
      case 'flushAll':
        s.cache = {}
        s.used = 0
        ctx.log('FLUSHALL — kesh bo‘shatildi. Endi barcha so‘rovlar DB’ga boradi (cache stampede)', 'warn')
        return
      case 'hotKey':
        s.hotBurst = { key: input.key, remaining: input.seconds * TICKS_PER_SECOND }
        ctx.log(`Hot key: kalit #${input.key} ga ${input.seconds}s davomida qo‘shimcha trafik`, 'warn')
        return
      case 'warmup': {
        // Eng ommabop kalitlarni bir vaqtda yozish (masalan, deploy'dan keyin)
        const n = Math.min(s.config.maxKeys, s.config.keyspace)
        for (let k = 0; k < n; k++) set(s, k, ctx)
        ctx.log(`Kesh isitildi: ${n} ta kalit bir vaqtda yozildi`)
        return
      }
    }
  },
}

export const DEFAULT_REDIS_CONFIG: RedisConfig = {
  keyspace: 200,
  maxKeys: 80,
  policy: 'allkeys-lru',
  ttlMs: 30_000,
  ttlJitter: 0.2,
  requestRate: 200,
  skew: 1,
  dbLatencyMs: 200,
  dbCapacity: 120,
}

export function hitRatio(points: readonly TickStats[]): number | null {
  const req = points.reduce((a, p) => a + p.requests, 0)
  if (req === 0) return null
  return points.reduce((a, p) => a + p.hits, 0) / req
}
