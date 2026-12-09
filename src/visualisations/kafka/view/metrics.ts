import { brokerDiskBytes, groupLag, TICK_MS, type KafkaState } from '../model'

export interface SeriesPoint {
  t: number
  [series: string]: number | null
}

const SERIES_SLOTS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)'] as const

/** Kategoriya rangi: tartib bo'yicha, aylantirilmaydi (4 dan ortig'i "boshqa"). */
export const seriesColor = (i: number) => SERIES_SLOTS[Math.min(i, SERIES_SLOTS.length - 1)]

/** Ketma-ket `window` nuqta bo'yicha o'rtacha (null'lar hisobga olinmaydi). */
function rolling(values: (number | null)[], window: number): (number | null)[] {
  return values.map((_, i) => {
    let sum = 0
    let n = 0
    for (let j = Math.max(0, i - window + 1); j <= i; j++) {
      const v = values[j]
      if (v !== null) {
        sum += v
        n++
      }
    }
    return n ? sum / n : null
  })
}

const STEP = 2
const toSeconds = (tick: number) => Math.round(tick * TICK_MS) / 1000
const round1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10)

export function throughputSeries(s: KafkaState): SeriesPoint[] {
  const h = s.history
  const perSec = 1000 / TICK_MS
  const prod = rolling(h.map((p) => p.produced * perSec), 10)
  const cons = rolling(h.map((p) => p.consumed * perSec), 10)
  const out: SeriesPoint[] = []
  for (let i = 0; i < h.length; i += STEP) out.push({ t: toSeconds(h[i].tick), produced: round1(prod[i]), consumed: round1(cons[i]) })
  return out
}

export function latencySeries(s: KafkaState): SeriesPoint[] {
  const h = s.history
  const ack = rolling(h.map((p) => (p.ackLatency === null ? null : p.ackLatency * TICK_MS)), 10)
  const e2e = rolling(h.map((p) => (p.e2eLatency === null ? null : p.e2eLatency * TICK_MS)), 10)
  const out: SeriesPoint[] = []
  for (let i = 0; i < h.length; i += STEP) out.push({ t: toSeconds(h[i].tick), ack: round1(ack[i]), e2e: round1(e2e[i]) })
  return out
}

export function lagSeries(s: KafkaState): SeriesPoint[] {
  const groups = Object.keys(s.groups)
  const out: SeriesPoint[] = []
  for (let i = 0; i < s.history.length; i += STEP) {
    const p = s.history[i]
    const pt: SeriesPoint = { t: toSeconds(p.tick) }
    for (const g of groups) pt[g] = p.lag[g] ?? null
    out.push(pt)
  }
  return out
}

export function partitionLagBars(s: KafkaState): { name: string; lag: number }[] {
  const out: Record<string, number> = {}
  for (const g of Object.values(s.groups)) {
    for (const [pid, l] of Object.entries(groupLag(s, g))) out[pid] = Math.max(out[pid] ?? 0, l)
  }
  return Object.entries(out).map(([pid, lag]) => ({ name: `P${s.partitions[pid].index}`, lag }))
}

export function brokerDiskBars(s: KafkaState): { name: string; mb: number; alive: boolean }[] {
  return s.brokers.map((b) => ({
    name: `B${b.id}`,
    mb: Math.round((brokerDiskBytes(s, b.id) / 1024 / 1024) * 100) / 100,
    alive: b.alive,
  }))
}
