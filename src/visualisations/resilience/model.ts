import type { SimContext, SimulationModel } from '@/engine'
import { createWindow, mean, record, sample, summarize, type Distribution, type MetricsWindow } from '@/sim/requests'

/**
 * Circuit breaker, retry va backoff modeli (1 tick = 20 ms).
 *
 * Foydalanuvchilar → A (gateway) → B → C. Har xizmatda worker'lar va navbat bor; xizmat pastdagi
 * xizmatni **sinxron** chaqiradi: javob kelguncha (yoki timeout'gacha) worker band turadi.
 * Har bog'lanishda (A→B, B→C) o'z siyosati: timeout, retry, backoff + jitter, circuit breaker,
 * bulkhead, retry budget va fallback.
 *
 * Vaqt ichkarida ms'da; taymerlar tick ichida vaqt tartibida bajariladi.
 */

export const TICK_MS = 20
export const TICKS_PER_SECOND = 1000 / TICK_MS
/** Grafik nuqtasi har necha tick'da (0.5 s). */
export const SAMPLE_EVERY = 25
const HISTORY_POINTS = 120
const BREAKER_LOG = 40

export type ServiceId = 'A' | 'B' | 'C'
export type EdgeId = 'AB' | 'BC'
export const SERVICES: ServiceId[] = ['A', 'B', 'C']
export const EDGES: EdgeId[] = ['AB', 'BC']
export const EDGE_ENDS: Record<EdgeId, [ServiceId, ServiceId]> = { AB: ['A', 'B'], BC: ['B', 'C'] }
const DOWNSTREAM: Record<ServiceId, EdgeId | null> = { A: 'AB', B: 'BC', C: null }

export type BackoffKind = 'none' | 'constant' | 'exponential'
export type BreakerState = 'closed' | 'open' | 'half-open'

export interface BreakerConfig {
  enabled: boolean
  /** Xato ulushi (0..1) shu chegaradan oshsa — Open. */
  failureRate: number
  /** Oynada kamida shuncha natija bo'lishi kerak. */
  minCalls: number
  windowMs: number
  /** Open holatida turish vaqti. */
  openMs: number
  /** Half-open'da ruxsat etilgan sinov chaqiruvlari. */
  probes: number
}

export interface CallPolicy {
  timeoutMs: number
  /** Qo'shimcha urinishlar soni (0 — retry yo'q). */
  retries: number
  backoff: BackoffKind
  baseMs: number
  maxMs: number
  /** Full jitter: kutish [0, delay] oralig'ida tasodifiy. */
  jitter: boolean
  /** Retry'lar birinchi urinishlarning shu ulushidan oshmaydi (0 — cheklovsiz). */
  retryBudget: number
  /** Bulkhead: bir vaqtda ko'pi bilan shuncha chaqiruv (0 — o'chiq). */
  bulkhead: number
  /** Yakuniy xatoda zaxira javob (kesh, standart qiymat). */
  fallback: boolean
  breaker: BreakerConfig
}

export interface ServiceConfig {
  concurrency: number
  queueLimit: number
  serviceTime: Distribution
  errorRate: number
}

export interface ResilienceConfig {
  /** Foydalanuvchi so'rovlari / soniya. */
  requestRate: number
  /** Foydalanuvchi shuncha kutadi. */
  userTimeoutMs: number
  services: Record<ServiceId, ServiceConfig>
  policies: Record<EdgeId, CallPolicy>
}

export interface Service {
  cfg: ServiceConfig
  /** Sekinlashuv koeffitsienti (chaos). */
  slowdown: number
  /** Ishlamayapti: ulanish darhol rad etiladi. */
  down: boolean
  workers: number[]
  queue: number[]
  /** Oxirgi namunadan beri kelgan urinishlar (haqiqiy yuk). */
  arrivals: number
  rejected: number
  completed: number
}

export type JobPhase = 'queued' | 'local' | 'calling' | 'backoff'

export interface Job {
  id: number
  service: ServiceId
  /** Bu ishni yaratgan kiruvchi chaqiruv. */
  inbound: number
  phase: JobPhase
  /** Pastga qilingan urinishlar soni. */
  attempts: number
  /** Joriy chiquvchi chaqiruv. */
  outbound: number | null
}

export interface Call {
  id: number
  /** Kim chaqirdi: foydalanuvchi so'rovi yoki xizmat ishi (job id). */
  callerJob: number | null
  edge: EdgeId | 'user'
  sentAt: number
  /** Foydalanuvchi so'rovi yaratilgan vaqt (kechikish uchun). */
  originAt: number
  deadline: number
  /** Chaqirilgan xizmatdagi ish. */
  targetJob: number | null
  /** Half-open sinov chaqiruvi. */
  probe: boolean
}

export type Outcome = 'ok' | 'error' | 'timeout' | 'rejected' | 'open' | 'bulkhead'

export interface Breaker {
  state: BreakerState
  /** Oynadagi natijalar: [vaqt, muvaffaqiyatli]. */
  window: [number, boolean][]
  openedAt: number
  probesInFlight: number
  probeOk: number
  /** Holat o'tishlari tarixi (UI va testlar uchun). */
  transitions: { at: number; from: BreakerState; to: BreakerState }[]
}

export interface EdgeStats {
  /** Birinchi urinishlar va retry'lar (namuna davomida). */
  first: number
  retries: number
  shortCircuited: number
  failures: number
  /** Retry budget uchun: oxirgi 1 s dagi [vaqt, retrymi]. */
  recent: [number, boolean][]
  inFlight: number
}

export type TimerKind = 'local' | 'timeout' | 'retry'

export interface Timer {
  at: number
  seq: number
  kind: TimerKind
  /** local/retry — job id, timeout — call id. */
  ref: number
}

export interface ResiliencePoint {
  t: number
  p50: number
  p95: number
  p99: number
  /** Foydalanuvchi javoblari / s. */
  ok: number
  fallback: number
  errors: number
  /** C ga tushgan haqiqiy yuk va foydalanuvchi so'rovlari / s. */
  loadC: number
  /** C ga eng ko'p urinish bo'lgan 20 ms (so'rov/s ga aylantirilgan) — qisqa cho'qqilar uchun. */
  peakC: number
  loadB: number
  users: number
  /** C sig'imi (so'rov/s, joriy sekinlashuv bilan). */
  capacityC: number
  breakerAB: number
  breakerBC: number
}

export interface ResilienceState {
  config: ResilienceConfig
  services: Record<ServiceId, Service>
  jobs: Record<number, Job>
  calls: Record<number, Call>
  timers: Timer[]
  breakers: Record<EdgeId, Breaker>
  edges: Record<EdgeId, EdgeStats>
  nextId: number
  nextSeq: number
  window: MetricsWindow
  sample: { ok: number; fallback: number; errors: number; users: number }
  totals: { users: number; ok: number; fallback: number; errors: number; wasted: number }
  /** Joriy tick'dagi urinishlar (animatsiya uchun). */
  tickAttempts: Record<EdgeId | 'user', number>
  history: ResiliencePoint[]
  surge: { multiplier: number; until: number } | null
  /** Namuna davomidagi eng katta tick'dagi C urinishlari. */
  peakC: number
}

export type ResilienceInput =
  | { type: 'setRate'; value: number }
  | { type: 'setPolicy'; edge: EdgeId; patch: Partial<Omit<CallPolicy, 'breaker'>> }
  | { type: 'setBreaker'; edge: EdgeId; patch: Partial<BreakerConfig> }
  | { type: 'setService'; service: ServiceId; patch: Partial<Pick<ServiceConfig, 'concurrency' | 'errorRate'>> & { slowdown?: number; down?: boolean } }
  | { type: 'surge'; multiplier: number; seconds: number }

// --- Yordamchilar ---

function addTimer(s: ResilienceState, at: number, kind: TimerKind, ref: number) {
  const t: Timer = { at, seq: s.nextSeq++, kind, ref }
  // vaqt bo'yicha tartiblangan holda saqlaymiz
  let i = s.timers.length
  while (i > 0 && (s.timers[i - 1].at > at || (s.timers[i - 1].at === at && s.timers[i - 1].seq > t.seq))) i--
  s.timers.splice(i, 0, t)
}

export function backoffDelay(p: CallPolicy, attempt: number, rand: number): number {
  if (p.backoff === 'none') return 0
  const raw = p.backoff === 'constant' ? p.baseMs : p.baseMs * Math.pow(2, Math.max(0, attempt - 1))
  const d = Math.min(p.maxMs, raw)
  return p.jitter ? rand * d : d
}

/** Xizmat sig'imi (so'rov/s): worker'lar / o'rtacha ish vaqti. Pastdagi kutish hisobga olinmaydi. */
export function capacity(s: Service): number {
  const m = mean(s.cfg.serviceTime) * s.slowdown
  return m > 0 ? (s.cfg.concurrency * 1000) / m : Infinity
}

// --- Circuit breaker ---

function transition(s: ResilienceState, edge: EdgeId, to: BreakerState, now: number, ctx: SimContext) {
  const b = s.breakers[edge]
  if (b.state === to) return
  b.transitions.push({ at: now, from: b.state, to })
  if (b.transitions.length > BREAKER_LOG) b.transitions.shift()
  const [from, target] = EDGE_ENDS[edge]
  const msg: Record<BreakerState, string> = {
    open: `${from}→${target}: circuit breaker OCHILDI — chaqiruvlar ${s.config.policies[edge].breaker.openMs / 1000}s davomida darhol rad etiladi`,
    'half-open': `${from}→${target}: breaker HALF-OPEN — ${s.config.policies[edge].breaker.probes} ta sinov chaqiruvi`,
    closed: `${from}→${target}: breaker YOPILDI — ${target} tiklandi`,
  }
  ctx.log(msg[to], to === 'open' ? 'warn' : 'info')
  b.state = to
  if (to === 'open') {
    b.openedAt = now
    b.window = []
  }
  if (to === 'half-open' || to === 'closed') {
    b.probesInFlight = 0
    b.probeOk = 0
  }
  if (to === 'closed') b.window = []
}

/** Chaqiruv yuborish mumkinmi; half-open bo'lsa sinov chaqiruvi sifatida belgilanadi. */
function breakerAllows(s: ResilienceState, edge: EdgeId, now: number, ctx: SimContext): { ok: boolean; probe: boolean } {
  const cfg = s.config.policies[edge].breaker
  const b = s.breakers[edge]
  if (!cfg.enabled) return { ok: true, probe: false }
  if (b.state === 'open' && now - b.openedAt >= cfg.openMs) transition(s, edge, 'half-open', now, ctx)
  if (b.state === 'closed') return { ok: true, probe: false }
  if (b.state === 'open') return { ok: false, probe: false }
  if (b.probesInFlight + b.probeOk < cfg.probes) {
    b.probesInFlight++
    return { ok: true, probe: true }
  }
  return { ok: false, probe: false }
}

function breakerRecord(s: ResilienceState, edge: EdgeId, call: Call, ok: boolean, now: number, ctx: SimContext) {
  const cfg = s.config.policies[edge].breaker
  const b = s.breakers[edge]
  if (!cfg.enabled) return
  if (call.probe) {
    b.probesInFlight = Math.max(0, b.probesInFlight - 1)
    if (b.state !== 'half-open') return
    if (!ok) transition(s, edge, 'open', now, ctx)
    else if (++b.probeOk >= cfg.probes) transition(s, edge, 'closed', now, ctx)
    return
  }
  if (b.state !== 'closed') return
  b.window.push([now, ok])
  const from = now - cfg.windowMs
  while (b.window.length > 0 && b.window[0][0] <= from) b.window.shift()
  if (b.window.length >= cfg.minCalls) {
    const fails = b.window.reduce((a, [, x]) => a + (x ? 0 : 1), 0)
    if (fails / b.window.length >= cfg.failureRate) transition(s, edge, 'open', now, ctx)
  }
}

/** Oynadagi xato ulushi (UI uchun). */
export function breakerFailureRate(b: Breaker): number {
  if (b.window.length === 0) return 0
  return b.window.reduce((a, [, x]) => a + (x ? 0 : 1), 0) / b.window.length
}

// --- Xizmatlar ---

function startJob(s: ResilienceState, job: Job, now: number, ctx: SimContext) {
  const svc = s.services[job.service]
  job.phase = 'local'
  svc.workers.push(job.id)
  addTimer(s, now + sample(svc.cfg.serviceTime, ctx.rng) * svc.slowdown, 'local', job.id)
}

/** Kiruvchi chaqiruvni xizmatga qabul qilish. null — darhol rad etildi. */
function accept(s: ResilienceState, target: ServiceId, call: Call, now: number, ctx: SimContext): Job | null {
  const svc = s.services[target]
  svc.arrivals++
  if (svc.down) {
    svc.rejected++
    return null
  }
  const job: Job = { id: s.nextId++, service: target, inbound: call.id, phase: 'queued', attempts: 0, outbound: null }
  if (svc.workers.length < svc.cfg.concurrency) {
    s.jobs[job.id] = job
    startJob(s, job, now, ctx)
    return job
  }
  if (svc.queue.length < svc.cfg.queueLimit) {
    s.jobs[job.id] = job
    svc.queue.push(job.id)
    return job
  }
  svc.rejected++
  return null
}

function freeWorker(s: ResilienceState, job: Job, now: number, ctx: SimContext) {
  const svc = s.services[job.service]
  svc.workers = svc.workers.filter((id) => id !== job.id)
  delete s.jobs[job.id]
  while (svc.queue.length > 0 && svc.workers.length < svc.cfg.concurrency) {
    const next = s.jobs[svc.queue.shift()!]
    if (next) startJob(s, next, now, ctx)
  }
}

/** Ish tugadi: worker bo'shaydi va natija chaqiruvchiga qaytadi. */
function finishJob(s: ResilienceState, job: Job, outcome: 'ok' | 'error' | 'fallback', now: number, ctx: SimContext) {
  const svc = s.services[job.service]
  svc.completed++
  freeWorker(s, job, now, ctx)
  const call = s.calls[job.inbound]
  if (!call) {
    // chaqiruvchi allaqachon timeout bilan ketgan: ish behuda bajarildi
    s.totals.wasted++
    return
  }
  deliver(s, call, outcome === 'error' ? 'error' : 'ok', now, ctx, outcome === 'fallback')
}

// --- Chaqiruvlar ---

/** Ish `job` pastdagi xizmatga navbatdagi urinishni qiladi. */
function attempt(s: ResilienceState, job: Job, now: number, ctx: SimContext) {
  const edge = DOWNSTREAM[job.service]!
  const p = s.config.policies[edge]
  const st = s.edges[edge]
  job.attempts++
  const isRetry = job.attempts > 1
  if (isRetry) st.retries++
  else st.first++
  st.recent.push([now, isRetry])
  while (st.recent.length > 0 && st.recent[0][0] <= now - 1000) st.recent.shift()

  const gate = breakerAllows(s, edge, now, ctx)
  if (!gate.ok) {
    st.shortCircuited++
    // breaker ochiq: retry qilinmaydi, darhol yakuniy natija
    return finalFailure(s, job, 'open', now, ctx)
  }
  if (p.bulkhead > 0 && st.inFlight >= p.bulkhead) {
    st.shortCircuited++
    if (gate.probe) s.breakers[edge].probesInFlight--
    return finalFailure(s, job, 'bulkhead', now, ctx)
  }

  const call: Call = {
    id: s.nextId++,
    callerJob: job.id,
    edge,
    sentAt: now,
    originAt: now,
    deadline: now + p.timeoutMs,
    targetJob: null,
    probe: gate.probe,
  }
  s.calls[call.id] = call
  job.phase = 'calling'
  job.outbound = call.id
  st.inFlight++
  s.tickAttempts[edge]++
  const target = EDGE_ENDS[edge][1]
  const tj = accept(s, target, call, now, ctx)
  if (!tj) {
    deliver(s, call, 'rejected', now, ctx)
    return
  }
  call.targetJob = tj.id
  addTimer(s, call.deadline, 'timeout', call.id)
}

/** Retry budget: oxirgi 1 s da retry'lar birinchi urinishlarning `retryBudget` qismidan oshmasin. */
function budgetAllows(s: ResilienceState, edge: EdgeId, now: number): boolean {
  const p = s.config.policies[edge]
  if (p.retryBudget <= 0) return true
  const st = s.edges[edge]
  while (st.recent.length > 0 && st.recent[0][0] <= now - 1000) st.recent.shift()
  let first = 0
  let retries = 0
  for (const [, r] of st.recent) {
    if (r) retries++
    else first++
  }
  return retries < Math.max(1, first * p.retryBudget)
}

function finalFailure(s: ResilienceState, job: Job, _why: Outcome, now: number, ctx: SimContext) {
  const edge = DOWNSTREAM[job.service]!
  s.edges[edge].failures++
  const p = s.config.policies[edge]
  finishJob(s, job, p.fallback ? 'fallback' : 'error', now, ctx)
}

/**
 * Chaqiruv natijasi chaqiruvchiga yetib keldi. Foydalanuvchi so'rovi bo'lsa — metrikaga yoziladi;
 * xizmat ishi bo'lsa — muvaffaqiyatda ish tugaydi, xatoda retry yoki yakuniy xato.
 */
function deliver(s: ResilienceState, call: Call, outcome: Outcome, now: number, ctx: SimContext, degraded = false) {
  delete s.calls[call.id]
  const ok = outcome === 'ok'

  if (call.edge === 'user') {
    const latency = outcome === 'timeout' ? s.config.userTimeoutMs : now - call.originAt
    record(s.window, now, latency, ok)
    if (ok && degraded) {
      s.totals.fallback++
      s.sample.fallback++
    } else if (ok) {
      s.totals.ok++
      s.sample.ok++
    } else {
      s.totals.errors++
      s.sample.errors++
    }
    return
  }

  const edge = call.edge
  s.edges[edge].inFlight = Math.max(0, s.edges[edge].inFlight - 1)
  breakerRecord(s, edge, call, ok, now, ctx)
  const job = call.callerJob !== null ? s.jobs[call.callerJob] : undefined
  if (!job || job.outbound !== call.id) return
  job.outbound = null

  if (ok) {
    // pastdan javob keldi (fallback bo'lsa ham) — ish muvaffaqiyatli tugaydi
    finishJob(s, job, degraded ? 'fallback' : 'ok', now, ctx)
    return
  }
  const p = s.config.policies[edge]
  if (job.attempts <= p.retries && budgetAllows(s, edge, now)) {
    job.phase = 'backoff'
    const wait = backoffDelay(p, job.attempts, ctx.rng.next())
    if (wait <= 0) attempt(s, job, now, ctx)
    else addTimer(s, now + wait, 'retry', job.id)
    return
  }
  finalFailure(s, job, outcome, now, ctx)
}

function onLocalDone(s: ResilienceState, job: Job, now: number, ctx: SimContext) {
  const svc = s.services[job.service]
  if (DOWNSTREAM[job.service] === null) {
    finishJob(s, job, svc.cfg.errorRate > 0 && ctx.rng.chance(svc.cfg.errorRate) ? 'error' : 'ok', now, ctx)
    return
  }
  if (svc.cfg.errorRate > 0 && ctx.rng.chance(svc.cfg.errorRate)) {
    finishJob(s, job, 'error', now, ctx)
    return
  }
  attempt(s, job, now, ctx)
}

function onTimeout(s: ResilienceState, call: Call, now: number, ctx: SimContext) {
  if (call.edge === 'user') {
    deliver(s, call, 'timeout', now, ctx)
    return
  }
  // pastdagi ish davom etadi (u endi "yetim"): javobi hech kimga kerak emas
  deliver(s, call, 'timeout', now, ctx)
}

/** Xizmat yiqilganda: bajarilayotgan va navbatdagi ishlar uziladi (chaqiruvchilarga darhol xato). */
function dropService(s: ResilienceState, id: ServiceId, now: number, ctx: SimContext) {
  const svc = s.services[id]
  const ids = [...svc.workers, ...svc.queue]
  svc.workers = []
  svc.queue = []
  for (const jid of ids) {
    const job = s.jobs[jid]
    if (!job) continue
    delete s.jobs[jid]
    if (job.outbound !== null) {
      const out = s.calls[job.outbound]
      if (out && out.edge !== 'user') s.edges[out.edge].inFlight = Math.max(0, s.edges[out.edge].inFlight - 1)
      delete s.calls[job.outbound]
    }
    const call = s.calls[job.inbound]
    if (call) deliver(s, call, 'error', now, ctx)
  }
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

export function currentRate(s: ResilienceState, tick: number): number {
  return s.config.requestRate * (s.surge && s.surge.until > tick * TICK_MS ? s.surge.multiplier : 1)
}

const BREAKER_LEVEL: Record<BreakerState, number> = { closed: 0, 'half-open': 1, open: 2 }

// --- Model ---

const makeService = (cfg: ServiceConfig): Service => ({ cfg: { ...cfg }, slowdown: 1, down: false, workers: [], queue: [], arrivals: 0, rejected: 0, completed: 0 })
const makeBreaker = (): Breaker => ({ state: 'closed', window: [], openedAt: 0, probesInFlight: 0, probeOk: 0, transitions: [] })
const makeEdge = (): EdgeStats => ({ first: 0, retries: 0, shortCircuited: 0, failures: 0, recent: [], inFlight: 0 })

function edgeLabel(edge: EdgeId): string {
  return edge === 'AB' ? 'A→B' : 'B→C'
}

function describePatch(patch: Partial<CallPolicy>): string {
  const parts: string[] = []
  if (patch.timeoutMs !== undefined) parts.push(`timeout ${patch.timeoutMs} ms`)
  if (patch.retries !== undefined) parts.push(`retry ${patch.retries}`)
  if (patch.backoff !== undefined) parts.push(`backoff ${patch.backoff}`)
  if (patch.jitter !== undefined) parts.push(patch.jitter ? 'jitter yoqildi' : 'jitter o‘chirildi')
  if (patch.retryBudget !== undefined) parts.push(`retry budjet ${patch.retryBudget <= 0 ? 'yo‘q' : `${Math.round(patch.retryBudget * 100)}%`}`)
  if (patch.bulkhead !== undefined) parts.push(`bulkhead ${patch.bulkhead <= 0 ? 'yo‘q' : patch.bulkhead}`)
  if (patch.fallback !== undefined) parts.push(patch.fallback ? 'fallback yoqildi' : 'fallback o‘chirildi')
  if (patch.baseMs !== undefined) parts.push(`asos ${patch.baseMs} ms`)
  if (patch.maxMs !== undefined) parts.push(`max ${patch.maxMs} ms`)
  return parts.join(', ') || 'o‘zgardi'
}

export const resilienceModel: SimulationModel<ResilienceState, ResilienceConfig, ResilienceInput> = {
  id: 'resilience',

  init: (config) => ({
    config: structuredClone(config),
    services: { A: makeService(config.services.A), B: makeService(config.services.B), C: makeService(config.services.C) },
    jobs: {},
    calls: {},
    timers: [],
    breakers: { AB: makeBreaker(), BC: makeBreaker() },
    edges: { AB: makeEdge(), BC: makeEdge() },
    nextId: 1,
    nextSeq: 1,
    window: createWindow(2000),
    sample: { ok: 0, fallback: 0, errors: 0, users: 0 },
    totals: { users: 0, ok: 0, fallback: 0, errors: 0, wasted: 0 },
    tickAttempts: { user: 0, AB: 0, BC: 0 },
    history: [],
    surge: null,
    peakC: 0,
  }),

  onTick: (s, ctx) => {
    const now = ctx.tick * TICK_MS
    const from = now - TICK_MS
    s.tickAttempts = { user: 0, AB: 0, BC: 0 }

    // 1) Foydalanuvchi so'rovlari shu tick ichida tasodifiy vaqtlarda keladi
    const n = poisson(ctx, currentRate(s, ctx.tick) / TICKS_PER_SECOND)
    const arrivals = Array.from({ length: n }, () => from + ctx.rng.next() * TICK_MS).sort((a, b) => a - b)
    let ai = 0

    // 2) Taymerlar va kelishlar vaqt tartibida
    for (;;) {
      const t = s.timers[0]
      const nextArrival = ai < arrivals.length ? arrivals[ai] : Infinity
      if ((!t || t.at > now) && nextArrival === Infinity) break
      if (t && t.at <= now && t.at <= nextArrival) {
        s.timers.shift()
        if (t.kind === 'local') {
          const job = s.jobs[t.ref]
          if (job && job.phase === 'local') onLocalDone(s, job, t.at, ctx)
        } else if (t.kind === 'retry') {
          const job = s.jobs[t.ref]
          if (job && job.phase === 'backoff') attempt(s, job, t.at, ctx)
        } else {
          const call = s.calls[t.ref]
          if (call) onTimeout(s, call, t.at, ctx)
        }
        continue
      }
      const at = nextArrival
      ai++
      s.totals.users++
      s.sample.users++
      s.tickAttempts.user++
      const call: Call = { id: s.nextId++, callerJob: null, edge: 'user', sentAt: at, originAt: at, deadline: at + s.config.userTimeoutMs, targetJob: null, probe: false }
      s.calls[call.id] = call
      const job = accept(s, 'A', call, at, ctx)
      if (!job) {
        deliver(s, call, 'rejected', at, ctx)
        continue
      }
      call.targetJob = job.id
      addTimer(s, call.deadline, 'timeout', call.id)
    }

    // Open → half-open o'tishi chaqiruv bo'lmasa ham ko'rinsin
    for (const e of EDGES) {
      const b = s.breakers[e]
      const cfg = s.config.policies[e].breaker
      if (cfg.enabled && b.state === 'open' && now - b.openedAt >= cfg.openMs) transition(s, e, 'half-open', now, ctx)
    }
    if (s.surge && s.surge.until <= now) s.surge = null
    s.peakC = Math.max(s.peakC, s.tickAttempts.BC)

    // 3) Grafik nuqtasi
    if (ctx.tick % SAMPLE_EVERY === 0) {
      const k = TICKS_PER_SECOND / SAMPLE_EVERY
      const m = summarize(s.window, now)
      s.history.push({
        t: now / 1000,
        p50: m.p50,
        p95: m.p95,
        p99: m.p99,
        ok: s.sample.ok * k,
        fallback: s.sample.fallback * k,
        errors: s.sample.errors * k,
        users: s.sample.users * k,
        loadB: s.services.B.arrivals * k,
        loadC: s.services.C.arrivals * k,
        peakC: s.peakC * TICKS_PER_SECOND,
        capacityC: s.services.C.down ? 0 : capacity(s.services.C),
        breakerAB: BREAKER_LEVEL[s.breakers.AB.state],
        breakerBC: BREAKER_LEVEL[s.breakers.BC.state],
      })
      if (s.history.length > HISTORY_POINTS) s.history.shift()
      s.sample = { ok: 0, fallback: 0, errors: 0, users: 0 }
      s.peakC = 0
      for (const id of SERVICES) s.services[id].arrivals = 0
    }
  },

  handleInput: (s, input, ctx) => {
    const now = ctx.tick * TICK_MS
    switch (input.type) {
      case 'setRate':
        s.config.requestRate = Math.max(0, input.value)
        return
      case 'setPolicy':
        Object.assign(s.config.policies[input.edge], input.patch)
        ctx.log(`${edgeLabel(input.edge)} siyosati: ${describePatch(input.patch)}`)
        return
      case 'setBreaker': {
        const cfg = s.config.policies[input.edge].breaker
        Object.assign(cfg, input.patch)
        if (input.patch.enabled === false) transition(s, input.edge, 'closed', now, ctx)
        if (input.patch.enabled !== undefined) ctx.log(`${edgeLabel(input.edge)} circuit breaker ${input.patch.enabled ? 'yoqildi' : 'o‘chirildi'}`)
        return
      }
      case 'setService': {
        const svc = s.services[input.service]
        const { slowdown, down, ...patch } = input.patch
        Object.assign(svc.cfg, patch)
        Object.assign(s.config.services[input.service], patch)
        if (patch.errorRate !== undefined) ctx.log(`${input.service} xato ulushi: ${Math.round(patch.errorRate * 100)}%`, patch.errorRate > 0 ? 'warn' : 'info')
        if (patch.concurrency !== undefined) {
          // bo'shagan worker'larga navbatdagilar o'tadi
          while (svc.queue.length > 0 && svc.workers.length < svc.cfg.concurrency) {
            const next = s.jobs[svc.queue.shift()!]
            if (next) startJob(s, next, now, ctx)
          }
        }
        if (slowdown !== undefined) {
          svc.slowdown = Math.max(0.1, slowdown)
          ctx.log(slowdown > 1 ? `${input.service} sekinlashdi: ×${slowdown}` : `${input.service} tezligi tiklandi`, slowdown > 1 ? 'warn' : 'info')
        }
        if (down === true && !svc.down) {
          svc.down = true
          dropService(s, input.service, now, ctx)
          ctx.log(`${input.service} yiqildi — ulanishlar rad etilmoqda`, 'error')
        } else if (down === false && svc.down) {
          svc.down = false
          ctx.log(`${input.service} qayta ishga tushdi`)
        }
        return
      }
      case 'surge':
        s.surge = { multiplier: Math.max(1, input.multiplier), until: now + input.seconds * 1000 }
        ctx.log(`Trafik ×${input.multiplier}, ${input.seconds}s`, 'warn')
        return
    }
  },
}

// --- Standart sozlamalar ---

export const breaker = (o: Partial<BreakerConfig> = {}): BreakerConfig => ({
  enabled: false,
  failureRate: 0.5,
  minCalls: 20,
  windowMs: 5000,
  openMs: 5000,
  probes: 3,
  ...o,
})

export const policy = (o: Partial<CallPolicy> = {}): CallPolicy => ({
  timeoutMs: 1000,
  retries: 0,
  backoff: 'exponential',
  baseMs: 100,
  maxMs: 2000,
  jitter: false,
  retryBudget: 0,
  bulkhead: 0,
  fallback: false,
  breaker: breaker(),
  ...o,
})

export const DEFAULT_RESILIENCE_CONFIG: ResilienceConfig = {
  requestRate: 100,
  userTimeoutMs: 3000,
  services: {
    A: { concurrency: 64, queueLimit: 200, serviceTime: { kind: 'constant', value: 5 }, errorRate: 0 },
    B: { concurrency: 32, queueLimit: 200, serviceTime: { kind: 'long-tail', median: 10, p99: 40 }, errorRate: 0 },
    C: { concurrency: 16, queueLimit: 100, serviceTime: { kind: 'long-tail', median: 50, p99: 200 }, errorRate: 0 },
  },
  policies: { AB: policy({ timeoutMs: 2000 }), BC: policy({ timeoutMs: 500 }) },
}

// --- Ishonchsiz ma'lumotni tekshirish ---

const num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function isBreaker(b: unknown): b is BreakerConfig {
  return (
    isObj(b) &&
    typeof b.enabled === 'boolean' &&
    num(b.failureRate, 0, 1) &&
    num(b.minCalls, 1, 10_000) &&
    num(b.windowMs, 100, 600_000) &&
    num(b.openMs, 100, 600_000) &&
    num(b.probes, 1, 100)
  )
}

function isPolicy(p: unknown): p is CallPolicy {
  return (
    isObj(p) &&
    num(p.timeoutMs, 10, 120_000) &&
    num(p.retries, 0, 10) &&
    (p.backoff === 'none' || p.backoff === 'constant' || p.backoff === 'exponential') &&
    num(p.baseMs, 0, 60_000) &&
    num(p.maxMs, 0, 600_000) &&
    typeof p.jitter === 'boolean' &&
    num(p.retryBudget, 0, 10) &&
    num(p.bulkhead, 0, 10_000) &&
    typeof p.fallback === 'boolean' &&
    isBreaker(p.breaker)
  )
}

function isService(c: unknown): c is ServiceConfig {
  if (!isObj(c) || !num(c.concurrency, 1, 1024) || !num(c.queueLimit, 0, 100_000) || !num(c.errorRate, 0, 1)) return false
  const d = c.serviceTime
  if (!isObj(d)) return false
  switch (d.kind) {
    case 'constant':
      return num(d.value, 0, 60_000)
    case 'uniform':
      return num(d.min, 0, 60_000) && num(d.max, 0, 60_000)
    case 'exponential':
      return num(d.mean, 0, 60_000)
    case 'long-tail':
      return num(d.median, 0, 60_000) && num(d.p99, 0, 600_000)
    default:
      return false
  }
}

export function isResilienceConfig(c: unknown): c is ResilienceConfig {
  return (
    isObj(c) &&
    num(c.requestRate, 0, 5000) &&
    num(c.userTimeoutMs, 10, 120_000) &&
    isObj(c.services) &&
    SERVICES.every((id) => isService((c.services as Record<string, unknown>)[id])) &&
    isObj(c.policies) &&
    EDGES.every((e) => isPolicy((c.policies as Record<string, unknown>)[e]))
  )
}

export function isResilienceInput(i: unknown): i is ResilienceInput {
  if (!isObj(i)) return false
  const edgeOk = i.edge === 'AB' || i.edge === 'BC'
  switch (i.type) {
    case 'setRate':
      return num(i.value, 0, 5000)
    case 'setPolicy':
      return edgeOk && isObj(i.patch) && !('breaker' in i.patch) && isPolicy({ ...policy(), ...i.patch })
    case 'setBreaker':
      return edgeOk && isObj(i.patch) && isBreaker({ ...breaker(), ...i.patch })
    case 'setService': {
      if (!(i.service === 'A' || i.service === 'B' || i.service === 'C') || !isObj(i.patch)) return false
      const p = i.patch
      const allowed: Record<string, (v: unknown) => boolean> = {
        concurrency: (v) => num(v, 1, 1024),
        errorRate: (v) => num(v, 0, 1),
        slowdown: (v) => num(v, 0.1, 10_000),
        down: (v) => typeof v === 'boolean',
      }
      return Object.entries(p).every(([k, v]) => k in allowed && allowed[k](v))
    }
    case 'surge':
      return num(i.multiplier, 1, 20) && num(i.seconds, 0, 600)
    default:
      return false
  }
}
