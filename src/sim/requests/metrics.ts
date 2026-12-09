import type { Completion } from './server'

/**
 * Sirpanuvchi oyna metrikalari: oxirgi `windowMs` ichidagi yakunlangan so'rovlar bo'yicha
 * p50/p95/p99 kechikish, throughput va xato ulushi.
 */

export interface Sample {
  /** Yakunlangan vaqt (ms). */
  t: number
  latency: number
  ok: boolean
}

export interface MetricsWindow {
  windowMs: number
  /** `t` bo'yicha o'sib boradi. */
  samples: Sample[]
}

export interface MetricsSummary {
  count: number
  /** So'rov / soniya. */
  throughput: number
  /** 0..1 */
  errorRate: number
  mean: number
  p50: number
  p95: number
  p99: number
  max: number
}

export function createWindow(windowMs: number): MetricsWindow {
  return { windowMs, samples: [] }
}

export function record(w: MetricsWindow, t: number, latency: number, ok: boolean) {
  const s = w.samples
  // odatda oxiriga qo'shiladi; tartib buzilsa joyiga qo'yamiz
  let i = s.length
  while (i > 0 && s[i - 1].t > t) i--
  s.splice(i, 0, { t, latency, ok })
}

/** Yakunlangan so'rovni yozadi: 'ok' — muvaffaqiyat, qolgani — xato. */
export function recordCompletion(w: MetricsWindow, c: Completion) {
  record(w, c.finishedAt, c.latency, c.status === 'ok')
}

/** `now - windowMs` dan eski namunalarni o'chiradi. */
export function prune(w: MetricsWindow, now: number) {
  const from = now - w.windowMs
  let i = 0
  while (i < w.samples.length && w.samples[i].t <= from) i++
  if (i > 0) w.samples.splice(0, i)
}

/** Nearest-rank foizlik: tartiblangan massivdan p (0..100) foizlik qiymat. Bo'sh — 0. */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0
  const rank = Math.ceil((Math.min(100, Math.max(0, p)) / 100) * sorted.length)
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))]
}

export function summarize(w: MetricsWindow, now: number): MetricsSummary {
  prune(w, now)
  const n = w.samples.length
  if (n === 0) return { count: 0, throughput: 0, errorRate: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0 }
  const lat = w.samples.map((s) => s.latency).sort((a, b) => a - b)
  const errors = w.samples.reduce((acc, s) => acc + (s.ok ? 0 : 1), 0)
  return {
    count: n,
    throughput: n / (w.windowMs / 1000),
    errorRate: errors / n,
    mean: lat.reduce((a, b) => a + b, 0) / n,
    p50: percentile(lat, 50),
    p95: percentile(lat, 95),
    p99: percentile(lat, 99),
    max: lat[n - 1],
  }
}

/** Grafik tarixiga nuqta qo'shadi va eng eskilarini `limit` gacha qisqartiradi. */
export function pushHistory<T>(history: T[], point: T, limit: number) {
  history.push(point)
  if (history.length > limit) history.splice(0, history.length - limit)
}
