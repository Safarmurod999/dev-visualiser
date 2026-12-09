import type { SimContext, SimulationModel } from '@/engine'
import { pushHistory } from '@/sim/requests'

/**
 * CDN (22-qadam). Foydalanuvchilar to'rt mintaqada, har mintaqada edge PoP (kesh), origin Frankfurtda.
 * So'rov eng yaqin edge'ga tushadi:
 *  - hit   — obyekt keshda va TTL tugamagan: javob mahalliy (~15 ms);
 *  - miss  — obyekt yo'q yoki eskirgan: edge origin'dan (yoki origin shield'dan) oladi;
 *  - kutish — xuddi shu obyekt allaqachon olinmoqda (request collapsing): origin'ga yangi so'rov ketmaydi.
 * `Cache-Control: no-store` bo'lsa hech narsa keshlanmaydi. Kesh sig'imi obyektlar sonida, LRU.
 * Origin shield — origin oldidagi umumiy kesh qatlami: edge'lar origin o'rniga shield'dan so'raydi.
 * Vaqt siqilgan: TTL'lar soniyalarda (haqiqatda daqiqa yoki soat).
 */

export const TICK_MS = 50
export const TICKS_PER_SECOND = 1000 / TICK_MS
const SAMPLE_EVERY = 10 // 0.5 s
const HISTORY_POINTS = 240
const USER_RTT = 15
const SHIELD_ORIGIN_RTT = 2
const ORIGIN_BASE_MS = 30

export interface Region {
  id: string
  name: string
  /** Trafik ulushi. */
  share: number
  /** Edge → origin (Frankfurt) RTT, ms. */
  originRtt: number
}

export const REGIONS: Region[] = [
  { id: 'tas', name: 'Toshkent', share: 0.4, originRtt: 95 },
  { id: 'fra', name: 'Frankfurt', share: 0.25, originRtt: 8 },
  { id: 'sin', name: 'Singapur', share: 0.2, originRtt: 160 },
  { id: 'iad', name: 'Virjiniya', share: 0.15, originRtt: 90 },
]

export type CacheControl = 'max-age' | 'no-store'

export interface CdnConfig {
  /** Jami so'rov/s. */
  rate: number
  /** Obyektlar soni (Zipf mashhurligi bilan). */
  catalog: number
  zipf: number
  /** `Cache-Control: max-age`, soniya. */
  ttl: number
  cacheControl: CacheControl
  /** Har edge keshiga sig'adigan obyektlar. */
  capacity: number
  shield: boolean
  /** Origin sig'imi, so'rov/s (shundan oshsa javob vaqti keskin o'sadi). */
  originCapacity: number
}

export type CdnInput =
  | { type: 'purge' }
  | { type: 'setShield'; on: boolean }
  | { type: 'setCache'; ttl?: number; cacheControl?: CacheControl; capacity?: number }
  | { type: 'setTraffic'; rate?: number; catalog?: number }
  | { type: 'setOrigin'; capacity: number }
  | { type: 'viral'; share: number }
  | { type: 'stopViral' }

export interface CacheItem {
  obj: number
  expiresAt: number
  lastUsed: number
}

export interface Fetch {
  obj: number
  readyAt: number
}

export interface Edge {
  cache: CacheItem[]
  inflight: Fetch[]
  /** Tarix uchun 0.5 s lik namuna. */
  sample: { req: number; hit: number; latSum: number; toUpstream: number }
  /** Silliqlangan ko'rsatkichlar (ko'rinish uchun). */
  hitRatio: number
  latency: number
  upstreamRate: number
  totals: { req: number; hit: number; miss: number; collapsed: number }
}

export interface HistoryPoint {
  t: number
  origin: number
  cap: number
  hit: number
  originMs: number
  r0: number
  r1: number
  r2: number
  r3: number
}

export interface CdnState {
  config: CdnConfig
  edges: Edge[]
  shield: Edge
  /** Zipf taqsimotining jamlangan ehtimollari. */
  cdf: number[]
  viral: { obj: number; share: number } | null
  /** Origin'ga kelgan so'rovlar: jami va virusli obyekt uchun. */
  origin: { total: number; viral: number; sample: number; rate: number }
  totals: { req: number; hit: number }
  history: HistoryPoint[]
}

export const VIRAL_OBJ = -1

function zipfCdf(n: number, s: number): number[] {
  const w = Array.from({ length: n }, (_, i) => 1 / Math.pow(i + 1, s))
  const sum = w.reduce((a, b) => a + b, 0)
  let acc = 0
  return w.map((x) => (acc += x / sum))
}

function pickObj(cdf: readonly number[], u: number): number {
  let lo = 0
  let hi = cdf.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cdf[mid] < u) lo = mid + 1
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

const newEdge = (): Edge => ({
  cache: [],
  inflight: [],
  sample: { req: 0, hit: 0, latSum: 0, toUpstream: 0 },
  hitRatio: 0,
  latency: 0,
  upstreamRate: 0,
  totals: { req: 0, hit: 0, miss: 0, collapsed: 0 },
})

/** Origin javob vaqti yukka bog'liq (navbat nazariyasi: 1 / (1 − ρ)). */
export function originMs(s: Pick<CdnState, 'origin' | 'config'>): number {
  const util = Math.min(s.origin.rate / s.config.originCapacity, 0.95)
  return ORIGIN_BASE_MS / (1 - util)
}

export function fresh(edge: Edge, obj: number, now: number): CacheItem | undefined {
  return edge.cache.find((c) => c.obj === obj && c.expiresAt > now)
}

function store(edge: Edge, obj: number, now: number, ttlMs: number, capacity: number) {
  const i = edge.cache.findIndex((c) => c.obj === obj)
  if (i >= 0) edge.cache.splice(i, 1)
  // avval eskirganlar, keyin eng uzoq ishlatilmagani (LRU)
  while (edge.cache.length >= capacity) {
    let victim = edge.cache.findIndex((c) => c.expiresAt <= now)
    if (victim < 0) {
      victim = 0
      for (let k = 1; k < edge.cache.length; k++) if (edge.cache[k].lastUsed < edge.cache[victim].lastUsed) victim = k
    }
    edge.cache.splice(victim, 1)
  }
  edge.cache.push({ obj, expiresAt: now + ttlMs, lastUsed: now })
}

/** Origin'ga so'rov: hisoblaydi va javob kelishigacha ketadigan vaqtni (ms) qaytaradi. */
function hitOrigin(s: CdnState, obj: number): number {
  s.origin.total++
  s.origin.sample++
  if (obj === VIRAL_OBJ) s.origin.viral++
  return originMs(s)
}

/**
 * Edge'dan yuqoriga (shield yoki origin) so'rov. `rtt` — edge → origin/shield masofasi.
 * Qaytaradi: obyekt edge'ga yetib keladigan vaqtgacha ms.
 */
function upstream(s: CdnState, obj: number, rtt: number, now: number): number {
  const c = s.config
  if (c.cacheControl === 'no-store' || !c.shield) return rtt + hitOrigin(s, obj)
  const sh = s.shield
  sh.totals.req++
  sh.sample.req++
  const item = fresh(sh, obj, now)
  if (item) {
    item.lastUsed = now
    sh.totals.hit++
    sh.sample.hit++
    return rtt
  }
  const pending = sh.inflight.find((f) => f.obj === obj)
  if (pending) {
    sh.totals.collapsed++
    return rtt + Math.max(0, pending.readyAt - now)
  }
  sh.totals.miss++
  sh.sample.toUpstream++
  const wait = SHIELD_ORIGIN_RTT + hitOrigin(s, obj)
  sh.inflight.push({ obj, readyAt: now + rtt / 2 + wait })
  return rtt + wait
}

function serve(s: CdnState, region: number, obj: number, now: number) {
  const c = s.config
  const e = s.edges[region]
  e.totals.req++
  e.sample.req++
  s.totals.req++
  let lat: number
  if (c.cacheControl === 'no-store') {
    e.totals.miss++
    e.sample.toUpstream++
    lat = USER_RTT + upstream(s, obj, REGIONS[region].originRtt, now)
  } else {
    const item = fresh(e, obj, now)
    const pending = item ? undefined : e.inflight.find((f) => f.obj === obj)
    if (item) {
      item.lastUsed = now
      e.totals.hit++
      e.sample.hit++
      s.totals.hit++
      lat = USER_RTT
    } else if (pending) {
      e.totals.collapsed++
      e.totals.miss++
      lat = USER_RTT + Math.max(0, pending.readyAt - now)
    } else {
      e.totals.miss++
      e.sample.toUpstream++
      const wait = upstream(s, obj, REGIONS[region].originRtt, now)
      e.inflight.push({ obj, readyAt: now + wait })
      lat = USER_RTT + wait
    }
  }
  e.sample.latSum += lat
}

function completeFetches(s: CdnState, edge: Edge, now: number) {
  const c = s.config
  if (edge.inflight.length === 0) return
  const done = edge.inflight.filter((f) => f.readyAt <= now)
  if (done.length === 0) return
  edge.inflight = edge.inflight.filter((f) => f.readyAt > now)
  if (c.cacheControl === 'no-store') return
  for (const f of done) store(edge, f.obj, f.readyAt, c.ttl * 1000, c.capacity)
}

export const cdnModel: SimulationModel<CdnState, CdnConfig, CdnInput> = {
  id: 'cdn',
  init: (config) => {
    const cfg = structuredClone(config)
    return {
      config: cfg,
      edges: REGIONS.map(newEdge),
      shield: newEdge(),
      cdf: zipfCdf(cfg.catalog, cfg.zipf),
      viral: null,
      origin: { total: 0, viral: 0, sample: 0, rate: 0 },
      totals: { req: 0, hit: 0 },
      history: [],
    }
  },

  onTick: (s, ctx) => {
    const c = s.config
    const now = ctx.tick * TICK_MS
    for (const e of s.edges) completeFetches(s, e, now)
    // shield keshi ham o'z vaqtida to'ladi (sig'imi 4 barobar katta)
    if (s.shield.inflight.length > 0) {
      const done = s.shield.inflight.filter((f) => f.readyAt <= now)
      s.shield.inflight = s.shield.inflight.filter((f) => f.readyAt > now)
      if (c.cacheControl !== 'no-store') for (const f of done) store(s.shield, f.obj, f.readyAt, c.ttl * 1000, c.capacity * 4)
    }

    const n = poisson(ctx, (c.rate * TICK_MS) / 1000)
    for (let i = 0; i < n; i++) {
      // mintaqa
      let u = ctx.rng.next()
      let region = 0
      while (region < REGIONS.length - 1 && u > REGIONS[region].share) {
        u -= REGIONS[region].share
        region++
      }
      const obj = s.viral && ctx.rng.next() < s.viral.share ? s.viral.obj : pickObj(s.cdf, ctx.rng.next())
      serve(s, region, obj, now + (i / n) * TICK_MS)
    }

    if ((ctx.tick + 1) % SAMPLE_EVERY === 0) {
      const k = 1000 / (SAMPLE_EVERY * TICK_MS)
      const ema = (prev: number, v: number) => 0.5 * prev + 0.5 * v
      for (const e of [...s.edges, s.shield]) {
        if (e.sample.req > 0) {
          e.hitRatio = ema(e.hitRatio, e.sample.hit / e.sample.req)
          e.latency = ema(e.latency || e.sample.latSum / e.sample.req, e.sample.latSum / e.sample.req)
        }
        e.upstreamRate = ema(e.upstreamRate, e.sample.toUpstream * k)
      }
      s.origin.rate = ema(s.origin.rate, s.origin.sample * k)
      const req = s.edges.reduce((a, e) => a + e.sample.req, 0)
      const hit = s.edges.reduce((a, e) => a + e.sample.hit, 0)
      const lat = (i: number) => Math.round(s.edges[i].latency)
      pushHistory(
        s.history,
        {
          t: ((ctx.tick + 1) * TICK_MS) / 1000,
          origin: s.origin.sample * k,
          cap: c.originCapacity,
          hit: req > 0 ? (hit / req) * 100 : 0,
          originMs: Math.round(originMs(s)),
          r0: lat(0),
          r1: lat(1),
          r2: lat(2),
          r3: lat(3),
        },
        HISTORY_POINTS,
      )
      for (const e of [...s.edges, s.shield]) e.sample = { req: 0, hit: 0, latSum: 0, toUpstream: 0 }
      s.origin.sample = 0
    }
  },

  handleInput: (s, input, ctx) => {
    const c = s.config
    switch (input.type) {
      case 'purge':
        for (const e of [...s.edges, s.shield]) e.cache = []
        ctx.log('Purge: barcha edge va shield keshlari tozalandi — keyingi so‘rovlar origin’ga ketadi', 'warn')
        return
      case 'setShield':
        if (c.shield === input.on) return
        c.shield = input.on
        if (!input.on) s.shield.cache = []
        ctx.log(input.on ? 'Origin shield yoqildi: edge’lar origin o‘rniga shield’dan so‘raydi' : 'Origin shield o‘chirildi')
        return
      case 'setCache':
        if (input.ttl !== undefined) c.ttl = input.ttl
        if (input.capacity !== undefined) c.capacity = input.capacity
        if (input.cacheControl !== undefined && input.cacheControl !== c.cacheControl) {
          c.cacheControl = input.cacheControl
          if (input.cacheControl === 'no-store') for (const e of [...s.edges, s.shield]) e.cache = []
        }
        ctx.log(`Kesh: ${c.cacheControl === 'no-store' ? 'Cache-Control: no-store' : `max-age=${c.ttl}`}, sig‘im ${c.capacity} obyekt`, c.cacheControl === 'no-store' ? 'warn' : 'info')
        return
      case 'setTraffic':
        if (input.rate !== undefined) c.rate = input.rate
        if (input.catalog !== undefined && input.catalog !== c.catalog) {
          c.catalog = input.catalog
          s.cdf = zipfCdf(c.catalog, c.zipf)
        }
        ctx.log(`Trafik: ${c.rate} so‘rov/s, ${c.catalog} obyekt`)
        return
      case 'setOrigin':
        c.originCapacity = input.capacity
        ctx.log(`Origin sig‘imi: ${c.originCapacity} so‘rov/s`)
        return
      case 'viral':
        s.viral = { obj: VIRAL_OBJ, share: input.share }
        ctx.log(`Yangi video tarqaldi: so‘rovlarning ${Math.round(input.share * 100)}% bitta obyektga`, 'warn')
        return
      case 'stopViral':
        s.viral = null
        ctx.log('Virusli obyektga qiziqish so‘ndi')
        return
    }
  },
}

export function hitRatio(e: Pick<Edge, 'totals'>): number {
  return e.totals.req > 0 ? e.totals.hit / e.totals.req : 0
}

// --- Standart sozlamalar ---

export const cdnConfig = (o: Partial<CdnConfig> = {}): CdnConfig => ({
  rate: 200,
  catalog: 300,
  zipf: 1,
  ttl: 60,
  cacheControl: 'max-age',
  capacity: 150,
  shield: false,
  originCapacity: 120,
  ...o,
})

export const DEFAULT_CDN_CONFIG = cdnConfig()

// --- Tekshiruv ---

const num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const int = (v: unknown, min: number, max: number) => num(v, min, max) && Number.isInteger(v)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isCc = (v: unknown) => v === 'max-age' || v === 'no-store'

export function isCdnConfig(c: unknown): c is CdnConfig {
  return (
    isObj(c) &&
    num(c.rate, 0, 1000) &&
    int(c.catalog, 1, 2000) &&
    num(c.zipf, 0, 2) &&
    num(c.ttl, 1, 3600) &&
    isCc(c.cacheControl) &&
    int(c.capacity, 1, 2000) &&
    typeof c.shield === 'boolean' &&
    num(c.originCapacity, 1, 2000)
  )
}

export function isCdnInput(i: unknown): i is CdnInput {
  if (!isObj(i)) return false
  switch (i.type) {
    case 'purge':
    case 'stopViral':
      return true
    case 'setShield':
      return typeof i.on === 'boolean'
    case 'setCache':
      return (i.ttl === undefined || num(i.ttl, 1, 3600)) && (i.cacheControl === undefined || isCc(i.cacheControl)) && (i.capacity === undefined || int(i.capacity, 1, 2000))
    case 'setTraffic':
      return (i.rate === undefined || num(i.rate, 0, 1000)) && (i.catalog === undefined || int(i.catalog, 1, 2000))
    case 'setOrigin':
      return num(i.capacity, 1, 2000)
    case 'viral':
      return num(i.share, 0, 0.95)
    default:
      return false
  }
}
