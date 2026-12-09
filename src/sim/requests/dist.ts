import type { Rng } from '@/engine'

/**
 * Xizmat vaqti yoki tarmoq kechikishi taqsimoti (ms). Holatda saqlanadi, shuning uchun
 * oddiy obyekt (structuredClone qilinadi).
 */
export type Distribution =
  | { kind: 'constant'; value: number }
  | { kind: 'uniform'; min: number; max: number }
  | { kind: 'exponential'; mean: number }
  /** Uzun dumli taqsimot: median va p99 beriladi (lognormal). */
  | { kind: 'long-tail'; median: number; p99: number }

/** Standart normal taqsimotning 99-foizligi (z). */
const Z99 = 2.3263478740408408

function normal(rng: Rng): number {
  // Box-Muller: 1 - next() nolga teng bo'lmaydi
  const u = 1 - rng.next()
  const v = rng.next()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

/** Taqsimotdan bitta qiymat (har doim >= 0). */
export function sample(d: Distribution, rng: Rng): number {
  switch (d.kind) {
    case 'constant':
      return Math.max(0, d.value)
    case 'uniform':
      return Math.max(0, d.min + rng.next() * (d.max - d.min))
    case 'exponential':
      return rng.exponential(d.mean)
    case 'long-tail': {
      if (d.median <= 0) return 0
      const sigma = Math.log(Math.max(d.p99, d.median) / d.median) / Z99
      return d.median * Math.exp(sigma * normal(rng))
    }
  }
}

/** Taqsimotning o'rtacha qiymati (sig'imni hisoblash va UI uchun). */
export function mean(d: Distribution): number {
  switch (d.kind) {
    case 'constant':
      return Math.max(0, d.value)
    case 'uniform':
      return Math.max(0, (d.min + d.max) / 2)
    case 'exponential':
      return d.mean
    case 'long-tail': {
      if (d.median <= 0) return 0
      const sigma = Math.log(Math.max(d.p99, d.median) / d.median) / Z99
      return d.median * Math.exp((sigma * sigma) / 2)
    }
  }
}

/** Qisqa matn: "40 ms", "~40 ms (eksp.)", "40 ms, p99 400 ms". */
export function describe(d: Distribution): string {
  const ms = (n: number) => `${Math.round(n)} ms`
  switch (d.kind) {
    case 'constant':
      return ms(d.value)
    case 'uniform':
      return `${ms(d.min)}–${ms(d.max)}`
    case 'exponential':
      return `~${ms(d.mean)} (eksp.)`
    case 'long-tail':
      return `${ms(d.median)}, p99 ${ms(d.p99)}`
  }
}
