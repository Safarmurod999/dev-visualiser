import { hashSeed, type SimContext, type SimulationModel } from '@/engine'
import {
  admit,
  advance,
  crash,
  createServer,
  createWindow,
  load,
  mean,
  record,
  recover,
  summarize,
  type Completion,
  type Distribution,
  type MetricsWindow,
  type Request,
  type ServerState,
} from '@/sim/requests'

/**
 * Nginx / load balancer modeli (1 tick = 100 ms).
 *
 * Klientlar → Nginx (limit_req, upstream tanlash, passive/active health check) → backend'lar.
 * Backend'lar umumiy so'rov oqimi to'plamidagi `ServerState` (docs/SIM_KIT.md).
 * Nginx backend yiqilganini oldindan bilmaydi: faqat xatolar (max_fails) yoki active health check orqali biladi.
 */

export const TICK_MS = 100
export const TICKS_PER_SECOND = 1000 / TICK_MS
/** Grafik nuqtasi har necha tick'da (0.5 s). */
export const SAMPLE_EVERY = 5
const HISTORY_POINTS = 120
const WINDOW_MS = 2000
/** Active health check so'rovi shu vaqtdan sekin javob bersa — muvaffaqiyatsiz. */
export const HEALTH_TIMEOUT_MS = 1000
export const MIN_BACKENDS = 1
export const MAX_BACKENDS = 8

export type Algorithm = 'round-robin' | 'weighted' | 'least-conn' | 'ip-hash' | 'p2c'

export const ALGORITHM_LABELS: Record<Algorithm, string> = {
  'round-robin': 'round-robin',
  weighted: 'weighted round-robin',
  'least-conn': 'least_conn',
  'ip-hash': 'ip_hash',
  p2c: 'random two choices',
}

export interface BackendConfig {
  name: string
  /** nginx `weight`; 0 — `down` (trafik yuborilmaydi). */
  weight: number
  /** Bir vaqtda bajariladigan so'rovlar (worker'lar). */
  concurrency: number
  /** Backend'ning accept navbati (backlog). */
  queueLimit: number
  serviceTime: Distribution
  /** Backend o'zi qaytaradigan xatolar ulushi (500). */
  errorRate: number
}

export interface RateLimitConfig {
  enabled: boolean
  /** Ruxsat etilgan tezlik (so'rov/s). */
  rate: number
  /** Navbatda kutishi mumkin bo'lgan ortiqcha so'rovlar. */
  burst: number
  /** true — burst ichidagilar darhol o'tadi (kechiktirilmaydi). */
  nodelay: boolean
  /** global — bitta umumiy paqir; client — har IP uchun alohida (`$binary_remote_addr`). */
  key: 'global' | 'client'
}

export interface LbConfig {
  algorithm: Algorithm
  backends: BackendConfig[]
  /** Kiruvchi so'rovlar / soniya. */
  requestRate: number
  /** Turli klient IP'lari soni. */
  clients: number
  /** Trafikning qancha qismi bitta "issiq" klientdan (0..1). */
  hotClientShare: number
  /** Klient/Nginx kutish vaqti (proxy_read_timeout), ms. */
  timeoutMs: number
  /** Passive health check: shuncha xatodan keyin server chiqariladi; 0 — o'chiq. */
  maxFails: number
  /** fail_timeout: xatolar oynasi va chiqarilish muddati, ms. */
  failTimeoutMs: number
  /** Xato bo'lsa keyingi backend'ga urinish (proxy_next_upstream error). */
  nextUpstream: boolean
  activeHealthCheck: boolean
  healthIntervalMs: number
  /** Qaytgan server og'irligi 0 dan to'liqgacha shuncha vaqtda oshadi; 0 — o'chiq. */
  slowStartMs: number
  rateLimit: RateLimitConfig
}

export type ClientStatus = 200 | 500 | 502 | 503 | 504

export interface LbBackend {
  cfg: BackendConfig
  server: ServerState
  /** Passive: fail_timeout oynasidagi xatolar vaqtlari. */
  fails: number[]
  /** Passive: shu vaqtgacha Nginx bu serverga so'rov yubormaydi. */
  downUntil: number | null
  /** Active health check natijasi. */
  healthy: boolean
  /** Nginx serverni qayta "tirik" deb bilgan vaqt (slow start uchun). */
  upSince: number
  /** Smooth weighted round-robin joriy og'irligi. */
  current: number
  routed: number
  served: number
  failed: number
  /** Joriy tick'da yuborilgan so'rovlar (animatsiya uchun). */
  tickRouted: number
  /** Oxirgi SAMPLE_EVERY tick ichida yuborilganlar. */
  sampleRouted: number
}

export interface Delayed {
  req: Request
  releaseAt: number
}

export interface StatusCounts {
  200: number
  500: number
  502: number
  503: number
  504: number
}

export interface LbPoint {
  /** Soniya. */
  t: number
  p50: number
  p95: number
  p99: number
  /** So'rov/s statuslar bo'yicha. */
  ok: number
  errors: number
  limited: number
  /** Backend bo'yicha so'rov/s (nom → qiymat). */
  perBackend: Record<string, number>
}

export interface LbState {
  config: LbConfig
  backends: LbBackend[]
  rr: number
  limiter: Record<string, { excess: number; last: number }>
  delayed: Delayed[]
  window: MetricsWindow
  nextId: number
  nextHealthAt: number
  burst: { multiplier: number; until: number } | null
  totals: StatusCounts & { requests: number; retries: number; delayed: number }
  sample: StatusCounts
  history: LbPoint[]
  /** Joriy tick'da kirgan so'rovlar (animatsiya uchun). */
  tickIn: number
  /** Ketma-ket "no live upstreams" xabarini takrorlamaslik uchun. */
  noLiveLogged: boolean
}

export type LbInput =
  | { type: 'setConfig'; patch: Partial<Omit<LbConfig, 'backends' | 'rateLimit'>> }
  | { type: 'setRateLimit'; patch: Partial<RateLimitConfig> }
  | { type: 'setBackend'; index: number; patch: Partial<Pick<BackendConfig, 'weight' | 'concurrency' | 'errorRate'>> & { slowdown?: number } }
  | { type: 'crash'; index: number }
  | { type: 'recover'; index: number }
  | { type: 'addBackend' }
  | { type: 'removeBackend' }
  | { type: 'burst'; multiplier: number; seconds: number }

const emptyCounts = (): StatusCounts => ({ 200: 0, 500: 0, 502: 0, 503: 0, 504: 0 })

function makeBackend(cfg: BackendConfig, now: number): LbBackend {
  return {
    cfg: { ...cfg },
    server: createServer({ id: cfg.name, concurrency: cfg.concurrency, queueLimit: cfg.queueLimit, serviceTime: cfg.serviceTime, errorRate: cfg.errorRate }),
    fails: [],
    downUntil: null,
    healthy: true,
    upSince: now,
    current: 0,
    routed: 0,
    served: 0,
    failed: 0,
    tickRouted: 0,
    sampleRouted: 0,
  }
}

// --- Nginx nuqtai nazaridan holat ---

/** Nginx bu serverga hozir so'rov yuboradimi (u server haqiqatan ishlayotganini bilmaydi). */
export function isAvailable(s: LbState, b: LbBackend, now: number): boolean {
  if (b.cfg.weight <= 0) return false
  if (b.downUntil !== null && b.downUntil > now) return false
  if (s.config.activeHealthCheck && !b.healthy) return false
  return true
}

/** Slow start hisobga olingan og'irlik. */
export function effectiveWeight(s: LbState, b: LbBackend, now: number): number {
  const w = Math.max(0, b.cfg.weight)
  const ss = s.config.slowStartMs
  if (ss <= 0) return w
  const k = Math.min(1, Math.max(0, (now - b.upSince) / ss))
  return w * Math.max(0.05, k)
}

/** Nginx'ning backend haqidagi "ko'rinishi" (UI uchun). */
export type BackendView = 'ok' | 'excluded' | 'unhealthy' | 'disabled'
export function backendView(s: LbState, b: LbBackend, now: number): BackendView {
  if (b.cfg.weight <= 0) return 'disabled'
  if (s.config.activeHealthCheck && !b.healthy) return 'unhealthy'
  if (b.downUntil !== null && b.downUntil > now) return 'excluded'
  return 'ok'
}

// --- Upstream tanlash algoritmlari ---

function pick(s: LbState, req: Request, now: number, tried: Set<number>, ctx: SimContext): number | null {
  const cand: number[] = []
  s.backends.forEach((b, i) => {
    if (!tried.has(i) && isAvailable(s, b, now)) cand.push(i)
  })
  if (cand.length === 0) return null
  const n = s.backends.length

  switch (s.config.algorithm) {
    case 'round-robin': {
      for (let k = 0; k < n; k++) {
        const i = (s.rr + k) % n
        if (cand.includes(i)) {
          s.rr = (i + 1) % n
          return i
        }
      }
      return null
    }
    case 'weighted': {
      // nginx smooth weighted round-robin: current += w; eng kattasini tanla; undan jami og'irlikni ayir
      let best = -1
      let total = 0
      for (const i of cand) {
        const b = s.backends[i]
        const w = effectiveWeight(s, b, now)
        b.current += w
        total += w
        if (best < 0 || b.current > s.backends[best].current) best = i
      }
      s.backends[best].current -= total
      return best
    }
    case 'least-conn': {
      // ulanishlar / og'irlik eng kami; teng bo'lsa round-robin tartibida
      let best = -1
      let bestScore = Infinity
      for (let k = 0; k < n; k++) {
        const i = (s.rr + k) % n
        if (!cand.includes(i)) continue
        const b = s.backends[i]
        const score = load(b.server) / Math.max(1e-6, effectiveWeight(s, b, now))
        if (score < bestScore) {
          bestScore = score
          best = i
        }
      }
      s.rr = (best + 1) % n
      return best
    }
    case 'ip-hash': {
      // IP xeshi bo'yicha doim bir xil server; u yo'q bo'lsa keyingisi (boshqa klientlar ko'chmaydi)
      const h = hashSeed(req.source) % n
      for (let k = 0; k < n; k++) {
        const i = (h + k) % n
        if (cand.includes(i)) return i
      }
      return null
    }
    case 'p2c': {
      if (cand.length === 1) return cand[0]
      // ikkita turli tasodifiy server, ulardan yuki kamrog'i
      const ia = ctx.rng.int(0, cand.length - 1)
      let ib = ctx.rng.int(0, cand.length - 2)
      if (ib >= ia) ib++
      const a = cand[ia]
      const b = cand[ib]
      const la = load(s.backends[a].server) / Math.max(1e-6, effectiveWeight(s, s.backends[a], now))
      const lb = load(s.backends[b].server) / Math.max(1e-6, effectiveWeight(s, s.backends[b], now))
      return lb < la ? b : a
    }
  }
}

// --- Natijalar ---

function respond(s: LbState, req: Request, status: ClientStatus, at: number) {
  const latency = status === 504 ? s.config.timeoutMs : Math.max(0, at - req.createdAt)
  record(s.window, req.createdAt + latency, latency, status === 200)
  s.totals[status]++
  s.sample[status]++
}

function fail(s: LbState, b: LbBackend, at: number, ctx: SimContext) {
  b.failed++
  const c = s.config
  if (c.maxFails <= 0) return
  b.fails = b.fails.filter((t) => t > at - c.failTimeoutMs)
  b.fails.push(at)
  if (b.fails.length >= c.maxFails && (b.downUntil === null || b.downUntil <= at)) {
    b.downUntil = at + c.failTimeoutMs
    b.fails = []
    ctx.log(`nginx: ${b.cfg.name} ${c.failTimeoutMs / 1000}s ga chiqarildi (max_fails=${c.maxFails})`, 'warn')
  }
}

function route(s: LbState, req: Request, at: number, ctx: SimContext, tried = new Set<number>()) {
  for (;;) {
    const i = pick(s, req, at, tried, ctx)
    if (i === null) {
      if (tried.size === 0 && !s.noLiveLogged) {
        ctx.log('nginx: no live upstreams — hamma server chiqarilgan, 502', 'error')
        s.noLiveLogged = true
      }
      respond(s, req, 502, at)
      return
    }
    s.noLiveLogged = false
    const b = s.backends[i]
    if (tried.size > 0) s.totals.retries++
    b.routed++
    b.tickRouted++
    b.sampleRouted++
    const r = admit(b.server, req, at, ctx.rng)
    if (r === 'started' || r === 'queued') return
    // 'down' — connection refused, 'rejected' — backlog to'la: ikkalasi ham nginx uchun "error"
    fail(s, b, at, ctx)
    tried.add(i)
    if (!s.config.nextUpstream) {
      respond(s, req, 502, at)
      return
    }
  }
}

function handleCompletions(s: LbState, b: LbBackend, done: Completion[], ctx: SimContext) {
  for (const c of done) {
    switch (c.status) {
      case 'ok':
        b.served++
        respond(s, c.req, 200, c.finishedAt)
        break
      case 'error':
        // backend 500 qaytardi: nginx uni klientga uzatadi va max_fails'ga hisoblamaydi
        respond(s, c.req, 500, c.finishedAt)
        break
      case 'late':
      case 'timeout':
        respond(s, c.req, 504, c.req.deadline ?? c.finishedAt)
        fail(s, b, c.req.deadline ?? c.finishedAt, ctx)
        break
      case 'dropped':
        respond(s, c.req, 502, c.finishedAt)
        fail(s, b, c.finishedAt, ctx)
        break
    }
  }
}

/**
 * Javobi kechikkan (`late`) so'rovlar uchun nginx 504 ni aynan deadline'da qaytaradi, backend esa
 * ishlashda davom etadi. Shuning uchun deadline o'tgan in-flight so'rovlar uchun 504 shu yerda yoziladi
 * va so'rov "klientsiz" qoladi (deadline = null → keyin hech narsa yozilmaydi).
 */
function expireInFlight(s: LbState, b: LbBackend, now: number, ctx: SimContext) {
  for (const f of b.server.inFlight) {
    const d = f.req.deadline
    if (d !== null && d <= now && f.doneAt > d) {
      respond(s, f.req, 504, d)
      fail(s, b, d, ctx)
      f.req = { ...f.req, deadline: null, source: '' }
    }
  }
}

function advanceAll(s: LbState, at: number, ctx: SimContext) {
  for (const b of s.backends) {
    const done = advance(b.server, at, ctx.rng).filter((c) => c.req.source !== '')
    handleCompletions(s, b, done, ctx)
    expireInFlight(s, b, at, ctx)
  }
}

// --- limit_req (leaky bucket) ---

/** 'pass' — darhol, 'delay' — kechiktirib, 'reject' — 503. nginx algoritmi: excess = max(excess - rate·Δt + 1, 0). */
function limit(s: LbState, req: Request, at: number): { verdict: 'pass' | 'reject' } | { verdict: 'delay'; until: number } {
  const rl = s.config.rateLimit
  if (!rl.enabled || rl.rate <= 0) return { verdict: 'pass' }
  const key = rl.key === 'client' ? req.source : '*'
  const st = s.limiter[key] ?? { excess: 0, last: at }
  const excess = Math.max(0, st.excess - (rl.rate * (at - st.last)) / 1000 + 1)
  // birinchi so'rov "bo'sh" paqirga tushadi: 1 ta so'rov ortiqcha emas
  if (excess - 1 > rl.burst) return { verdict: 'reject' }
  s.limiter[key] = { excess, last: at }
  const queued = excess - 1
  if (queued <= 0 || rl.nodelay) return { verdict: 'pass' }
  return { verdict: 'delay', until: at + (queued * 1000) / rl.rate }
}

// --- Kiruvchi trafik ---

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

export const clientIp = (i: number) => `10.0.${Math.floor(i / 250)}.${(i % 250) + 1}`

function pickClient(s: LbState, ctx: SimContext): string {
  const c = s.config
  if (c.clients <= 1) return clientIp(0)
  if (c.hotClientShare > 0 && ctx.rng.chance(c.hotClientShare)) return clientIp(0)
  return clientIp(ctx.rng.int(1, c.clients - 1))
}

export function currentRate(s: LbState, tick: number): number {
  const now = tick * TICK_MS
  return s.config.requestRate * (s.burst && s.burst.until > now ? s.burst.multiplier : 1)
}

// --- Active health check ---

function healthCheck(s: LbState, now: number, ctx: SimContext) {
  for (const b of s.backends) {
    const responseMs = mean(b.server.serviceTime) * b.server.slowdown
    const ok = b.server.up && responseMs < HEALTH_TIMEOUT_MS
    if (ok && !b.healthy) {
      b.healthy = true
      b.upSince = now
      b.downUntil = null
      ctx.log(`health check: ${b.cfg.name} sog‘ — trafik qaytdi${s.config.slowStartMs > 0 ? ' (slow start)' : ''}`)
    } else if (!ok && b.healthy) {
      b.healthy = false
      ctx.log(`health check: ${b.cfg.name} javob bermadi — trafikdan chiqarildi`, 'warn')
    }
  }
}

// --- Model ---

export const lbModel: SimulationModel<LbState, LbConfig, LbInput> = {
  id: 'load-balancer',

  init: (config) => ({
    config: structuredClone(config),
    backends: config.backends.map((b) => makeBackend(b, 0)),
    rr: 0,
    limiter: {},
    delayed: [],
    window: createWindow(WINDOW_MS),
    nextId: 1,
    nextHealthAt: config.healthIntervalMs,
    burst: null,
    totals: { ...emptyCounts(), requests: 0, retries: 0, delayed: 0 },
    sample: emptyCounts(),
    history: [],
    tickIn: 0,
    noLiveLogged: false,
  }),

  onTick: (s, ctx) => {
    const now = ctx.tick * TICK_MS
    const from = now - TICK_MS
    for (const b of s.backends) b.tickRouted = 0

    // Qayta "tirik" bo'lgan (passive muddati tugagan) serverlar uchun slow start
    for (const b of s.backends) {
      if (b.downUntil !== null && b.downUntil <= now) {
        b.downUntil = null
        b.upSince = now
      }
    }

    // 1) Shu tick'dagi hodisalar: yangi so'rovlar va kechiktirilganlar (limit_req)
    type Ev = { at: number; req: Request; fresh: boolean }
    const events: Ev[] = []
    const n = poisson(ctx, currentRate(s, ctx.tick) / TICKS_PER_SECOND)
    s.tickIn = n
    for (let i = 0; i < n; i++) {
      const at = from + ctx.rng.next() * TICK_MS
      events.push({ at, fresh: true, req: { id: s.nextId++, createdAt: at, deadline: at + s.config.timeoutMs, source: pickClient(s, ctx), attempt: 1 } })
    }
    const still: Delayed[] = []
    for (const d of s.delayed) {
      if (d.releaseAt < now) events.push({ at: Math.max(from, d.releaseAt), req: d.req, fresh: false })
      else still.push(d)
    }
    s.delayed = still
    events.sort((a, b) => a.at - b.at || a.req.id - b.req.id)

    for (const ev of events) {
      advanceAll(s, ev.at, ctx)
      if (ev.fresh) {
        s.totals.requests++
        const v = limit(s, ev.req, ev.at)
        if (v.verdict === 'reject') {
          respond(s, ev.req, 503, ev.at)
          continue
        }
        if (v.verdict === 'delay') {
          s.totals.delayed++
          if (v.until >= ev.req.deadline!) {
            // kutish vaqti timeout'dan uzun: klient baribir 504 oladi
            s.delayed.push({ req: ev.req, releaseAt: ev.req.deadline! })
          } else {
            s.delayed.push({ req: ev.req, releaseAt: v.until })
          }
          continue
        }
      } else if (ev.req.deadline !== null && ev.at >= ev.req.deadline) {
        respond(s, ev.req, 504, ev.req.deadline)
        continue
      }
      route(s, ev.req, ev.at, ctx)
    }
    advanceAll(s, now, ctx)

    // 2) Active health check
    if (s.config.activeHealthCheck && now >= s.nextHealthAt) {
      healthCheck(s, now, ctx)
      s.nextHealthAt = now + s.config.healthIntervalMs
    }
    if (s.burst && s.burst.until <= now) s.burst = null

    // 3) Grafik nuqtasi
    if (ctx.tick % SAMPLE_EVERY === 0) {
      const m = summarize(s.window, now)
      const k = TICKS_PER_SECOND / SAMPLE_EVERY
      const perBackend: Record<string, number> = {}
      for (const b of s.backends) {
        perBackend[b.cfg.name] = b.sampleRouted * k
        b.sampleRouted = 0
      }
      s.history.push({
        t: now / 1000,
        p50: m.p50,
        p95: m.p95,
        p99: m.p99,
        ok: s.sample[200] * k,
        errors: (s.sample[500] + s.sample[502] + s.sample[504]) * k,
        limited: s.sample[503] * k,
        perBackend,
      })
      if (s.history.length > HISTORY_POINTS) s.history.shift()
      s.sample = emptyCounts()
    }
  },

  handleInput: (s, input, ctx) => {
    const now = ctx.tick * TICK_MS
    const b = 'index' in input ? s.backends[input.index] : undefined
    switch (input.type) {
      case 'setConfig': {
        const before = s.config.algorithm
        Object.assign(s.config, input.patch)
        if (input.patch.algorithm && input.patch.algorithm !== before) {
          for (const x of s.backends) x.current = 0
          ctx.log(`Algoritm: ${ALGORITHM_LABELS[s.config.algorithm]}`)
        }
        if (input.patch.activeHealthCheck === true) s.nextHealthAt = now
        if (input.patch.activeHealthCheck === false) for (const x of s.backends) x.healthy = true
        return
      }
      case 'setRateLimit':
        Object.assign(s.config.rateLimit, input.patch)
        if (input.patch.enabled === false) s.limiter = {}
        return
      case 'setBackend': {
        if (!b) return
        const { slowdown, ...patch } = input.patch
        const wasDisabled = b.cfg.weight <= 0
        Object.assign(b.cfg, patch)
        if (patch.concurrency !== undefined) b.server.concurrency = Math.max(1, patch.concurrency)
        if (patch.errorRate !== undefined) b.server.errorRate = patch.errorRate
        if (slowdown !== undefined) b.server.slowdown = Math.max(0.1, slowdown)
        if (wasDisabled && b.cfg.weight > 0) b.upSince = now
        const si = s.config.backends.findIndex((x) => x.name === b.cfg.name)
        if (si >= 0) Object.assign(s.config.backends[si], patch)
        return
      }
      case 'crash': {
        if (!b || !b.server.up) return
        const lost = crash(b.server, now)
        handleCompletions(s, b, lost, ctx)
        ctx.log(`${b.cfg.name} yiqildi: ${lost.length} ta so‘rov yo‘qoldi (502)`, 'error')
        return
      }
      case 'recover':
        if (!b || b.server.up) return
        recover(b.server)
        b.server.slowdown = 1
        ctx.log(`${b.cfg.name} qayta ishga tushdi`)
        return
      case 'addBackend': {
        if (s.backends.length >= MAX_BACKENDS) return
        const last = s.config.backends[s.config.backends.length - 1]
        const used = new Set(s.backends.map((x) => x.cfg.name))
        let k = s.backends.length + 1
        while (used.has(`web-${k}`)) k++
        const cfg: BackendConfig = { ...structuredClone(last), name: `web-${k}`, weight: Math.max(1, last.weight), errorRate: 0 }
        s.config.backends.push(cfg)
        s.backends.push(makeBackend(cfg, now))
        ctx.log(`${cfg.name} upstream’ga qo‘shildi`)
        return
      }
      case 'removeBackend': {
        if (s.backends.length <= MIN_BACKENDS) return
        const gone = s.backends.pop()!
        s.config.backends.pop()
        const lost = crash(gone.server, now)
        for (const c of lost) respond(s, c.req, 502, now)
        s.rr = s.rr % s.backends.length
        ctx.log(`${gone.cfg.name} upstream’dan olib tashlandi${lost.length ? `: ${lost.length} ta so‘rov uzildi` : ''}`, lost.length ? 'warn' : 'info')
        return
      }
      case 'burst':
        s.burst = { multiplier: Math.max(1, input.multiplier), until: now + input.seconds * 1000 }
        ctx.log(`Trafik portlashi: ×${input.multiplier}, ${input.seconds}s`, 'warn')
        return
    }
  },
}

export const backend = (name: string, o: Partial<BackendConfig> = {}): BackendConfig => ({
  name,
  weight: 1,
  concurrency: 8,
  queueLimit: 40,
  serviceTime: { kind: 'long-tail', median: 40, p99: 160 },
  errorRate: 0,
  ...o,
})

export const DEFAULT_LB_CONFIG: LbConfig = {
  algorithm: 'round-robin',
  backends: [backend('web-1'), backend('web-2'), backend('web-3'), backend('web-4')],
  requestRate: 300,
  clients: 40,
  hotClientShare: 0,
  timeoutMs: 1000,
  maxFails: 1,
  failTimeoutMs: 10_000,
  nextUpstream: true,
  activeHealthCheck: false,
  healthIntervalMs: 2000,
  slowStartMs: 0,
  rateLimit: { enabled: false, rate: 200, burst: 20, nodelay: false, key: 'global' },
}

// --- Ishonchsiz ma'lumotni tekshirish (ulashilgan havolalar, import) ---

const num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const ALGOS: readonly string[] = ['round-robin', 'weighted', 'least-conn', 'ip-hash', 'p2c']

function isDistribution(d: unknown): d is Distribution {
  if (typeof d !== 'object' || d === null) return false
  const x = d as Record<string, unknown>
  switch (x.kind) {
    case 'constant':
      return num(x.value, 0, 60_000)
    case 'uniform':
      return num(x.min, 0, 60_000) && num(x.max, 0, 60_000)
    case 'exponential':
      return num(x.mean, 0, 60_000)
    case 'long-tail':
      return num(x.median, 0, 60_000) && num(x.p99, 0, 600_000)
    default:
      return false
  }
}

function isBackendConfig(b: unknown): b is BackendConfig {
  if (typeof b !== 'object' || b === null) return false
  const x = b as Record<string, unknown>
  return (
    typeof x.name === 'string' &&
    /^[\w.-]{1,24}$/.test(x.name) &&
    num(x.weight, 0, 100) &&
    num(x.concurrency, 1, 256) &&
    num(x.queueLimit, 0, 10_000) &&
    num(x.errorRate, 0, 1) &&
    isDistribution(x.serviceTime)
  )
}

export function isLbConfig(c: unknown): c is LbConfig {
  if (typeof c !== 'object' || c === null) return false
  const x = c as Record<string, unknown>
  const rl = x.rateLimit as Record<string, unknown> | undefined
  return (
    ALGOS.includes(x.algorithm as string) &&
    Array.isArray(x.backends) &&
    x.backends.length >= MIN_BACKENDS &&
    x.backends.length <= MAX_BACKENDS &&
    x.backends.every(isBackendConfig) &&
    new Set(x.backends.map((b) => (b as BackendConfig).name)).size === x.backends.length &&
    num(x.requestRate, 0, 5000) &&
    num(x.clients, 1, 10_000) &&
    num(x.hotClientShare, 0, 1) &&
    num(x.timeoutMs, 10, 120_000) &&
    num(x.maxFails, 0, 100) &&
    num(x.failTimeoutMs, 100, 600_000) &&
    typeof x.nextUpstream === 'boolean' &&
    typeof x.activeHealthCheck === 'boolean' &&
    num(x.healthIntervalMs, 100, 600_000) &&
    num(x.slowStartMs, 0, 600_000) &&
    typeof rl === 'object' &&
    rl !== null &&
    typeof rl.enabled === 'boolean' &&
    num(rl.rate, 0, 100_000) &&
    num(rl.burst, 0, 100_000) &&
    typeof rl.nodelay === 'boolean' &&
    (rl.key === 'global' || rl.key === 'client')
  )
}

export function isLbInput(i: unknown): i is LbInput {
  if (typeof i !== 'object' || i === null) return false
  const x = i as Record<string, unknown>
  const isObj = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v)
  switch (x.type) {
    case 'setConfig':
      return isObj(x.patch) && !('backends' in (x.patch as object)) && !('rateLimit' in (x.patch as object)) && isLbConfig({ ...DEFAULT_LB_CONFIG, ...(x.patch as object) })
    case 'setRateLimit':
      return isObj(x.patch) && isLbConfig({ ...DEFAULT_LB_CONFIG, rateLimit: { ...DEFAULT_LB_CONFIG.rateLimit, ...(x.patch as object) } })
    case 'setBackend': {
      if (!isObj(x.patch) || !num(x.index, 0, MAX_BACKENDS - 1)) return false
      const p = x.patch as Record<string, unknown>
      const allowed: Record<string, [number, number]> = { weight: [0, 100], concurrency: [1, 256], errorRate: [0, 1], slowdown: [0.1, 10_000] }
      return Object.entries(p).every(([k, v]) => k in allowed && num(v, allowed[k][0], allowed[k][1]))
    }
    case 'crash':
    case 'recover':
      return num(x.index, 0, MAX_BACKENDS - 1)
    case 'addBackend':
    case 'removeBackend':
      return true
    case 'burst':
      return num(x.multiplier, 1, 20) && num(x.seconds, 0, 600)
    default:
      return false
  }
}
