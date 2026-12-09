import type { Rng } from '@/engine'
import { sample, type Distribution } from './dist'

/**
 * Umumiy "server" (backend, xizmat, pod): bir vaqtda `concurrency` ta so'rovni bajaradi,
 * qolganlari navbatda (`queueLimit` gacha) kutadi. Vaqt ms'da, modelning tick'iga bog'liq emas.
 * Funksiyalar holatni joyida o'zgartiradi (dvigatel qoidasi, docs/ENGINE.md).
 */

export interface Request {
  id: number
  /** Klient so'rovni yaratgan vaqt (ms). */
  createdAt: number
  /** Klient shu vaqtgacha javob kutadi (ms); null — cheksiz. */
  deadline: number | null
  /** Kim yubordi (klient id, IP va h.k.). */
  source: string
  /** Nechanchi urinish (retry uchun), 1 dan boshlanadi. */
  attempt: number
}

export interface Queued {
  req: Request
  enqueuedAt: number
}

export interface InFlight {
  req: Request
  startedAt: number
  doneAt: number
}

export interface ServerState {
  id: string
  /** Bir vaqtda bajariladigan so'rovlar (worker/thread soni). */
  concurrency: number
  /** Navbat sig'imi; 0 — navbat yo'q (band bo'lsa darhol rad). */
  queueLimit: number
  serviceTime: Distribution
  /** Sekinlashuv koeffitsienti: 1 — oddiy, 5 — besh baravar sekin (GC pauza, chaos). */
  slowdown: number
  /** Ishlamayotgan server so'rov qabul qilmaydi. */
  up: boolean
  /** Ishlamay qolgan server ham "javob qaytaradi", lekin xato bilan (fail-fast). */
  errorRate: number
  queue: Queued[]
  inFlight: InFlight[]
}

export type CompletionStatus =
  /** Muvaffaqiyatli va deadline ichida. */
  | 'ok'
  /** Server xato qaytardi (errorRate). */
  | 'error'
  /** Javob deadline'dan keyin keldi (klient allaqachon voz kechgan). */
  | 'late'
  /** Navbatda kutib, deadline o'tib ketdi — bajarilmadi. */
  | 'timeout'
  /** Server yiqilganda yo'qoldi. */
  | 'dropped'

export interface Completion {
  req: Request
  server: string
  status: CompletionStatus
  finishedAt: number
  /** Klient nuqtai nazaridan kechikish: finishedAt - createdAt. */
  latency: number
}

export type AdmitResult = 'started' | 'queued' | 'rejected' | 'down'

export interface ServerOptions {
  id: string
  concurrency?: number
  queueLimit?: number
  serviceTime: Distribution
  errorRate?: number
}

export function createServer(o: ServerOptions): ServerState {
  return {
    id: o.id,
    concurrency: Math.max(1, o.concurrency ?? 1),
    queueLimit: Math.max(0, o.queueLimit ?? 0),
    serviceTime: o.serviceTime,
    slowdown: 1,
    up: true,
    errorRate: o.errorRate ?? 0,
    queue: [],
    inFlight: [],
  }
}

function start(s: ServerState, req: Request, at: number, rng: Rng) {
  const duration = sample(s.serviceTime, rng) * s.slowdown
  s.inFlight.push({ req, startedAt: at, doneAt: at + duration })
}

/** So'rovni qabul qilish: bo'sh joy bo'lsa boshlaydi, aks holda navbatga qo'yadi yoki rad etadi. */
export function admit(s: ServerState, req: Request, now: number, rng: Rng): AdmitResult {
  if (!s.up) return 'down'
  if (s.inFlight.length < s.concurrency) {
    start(s, req, now, rng)
    return 'started'
  }
  if (s.queue.length < s.queueLimit) {
    s.queue.push({ req, enqueuedAt: now })
    return 'queued'
  }
  return 'rejected'
}

function done(s: ServerState, req: Request, status: CompletionStatus, at: number): Completion {
  return { req, server: s.id, status, finishedAt: at, latency: at - req.createdAt }
}

/** Navbatdan keyingi (muddati o'tmagan) so'rovni `at` vaqtida boshlaydi; muddati o'tganlarni `out` ga yozadi. */
function pull(s: ServerState, at: number, rng: Rng, out: Completion[]) {
  while (s.queue.length > 0 && s.inFlight.length < s.concurrency) {
    const { req } = s.queue.shift()!
    if (req.deadline !== null && req.deadline <= at) {
      out.push(done(s, req, 'timeout', req.deadline))
      continue
    }
    start(s, req, at, rng)
  }
}

/**
 * Serverni `now` gacha olib boradi: tugagan so'rovlar vaqt tartibida yakunlanadi, bo'shagan
 * joyga navbatdan keyingisi aynan bo'shagan paytda olinadi. Navbatda deadline'i o'tganlar
 * 'timeout' bo'ladi. Natija `finishedAt` bo'yicha tartiblangan.
 */
export function advance(s: ServerState, now: number, rng: Rng): Completion[] {
  const out: Completion[] = []
  if (!s.up) return out
  for (;;) {
    let idx = -1
    for (let i = 0; i < s.inFlight.length; i++) {
      if (s.inFlight[i].doneAt <= now && (idx < 0 || s.inFlight[i].doneAt < s.inFlight[idx].doneAt)) idx = i
    }
    if (idx < 0) break
    const f = s.inFlight.splice(idx, 1)[0]
    let status: CompletionStatus = 'ok'
    if (s.errorRate > 0 && rng.chance(s.errorRate)) status = 'error'
    else if (f.req.deadline !== null && f.doneAt > f.req.deadline) status = 'late'
    out.push(done(s, f.req, status, f.doneAt))
    pull(s, f.doneAt, rng, out)
  }
  // navbatda kutib qolganlarning muddati
  const keep: Queued[] = []
  for (const q of s.queue) {
    if (q.req.deadline !== null && q.req.deadline <= now) out.push(done(s, q.req, 'timeout', q.req.deadline))
    else keep.push(q)
  }
  s.queue = keep
  out.sort((a, b) => a.finishedAt - b.finishedAt || a.req.id - b.req.id)
  return out
}

/** Server yiqiladi: bajarilayotgan va navbatdagi hamma so'rovlar yo'qoladi. */
export function crash(s: ServerState, now: number): Completion[] {
  const lost = [...s.inFlight.map((f) => f.req), ...s.queue.map((q) => q.req)]
  s.inFlight = []
  s.queue = []
  s.up = false
  return lost.map((req) => done(s, req, 'dropped', now))
}

export function recover(s: ServerState) {
  s.up = true
}

/** Bandlik: 0..1 (bajarilayotgan / concurrency). */
export function utilisation(s: ServerState): number {
  return s.inFlight.length / s.concurrency
}

/** Server ustidagi barcha so'rovlar (bajarilayotgan + navbatdagi) — least-conn uchun. */
export function load(s: ServerState): number {
  return s.inFlight.length + s.queue.length
}
