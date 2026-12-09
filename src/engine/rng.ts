/**
 * Seed'li, deterministik tasodifiy sonlar generatori (mulberry32).
 * Holati bitta 32-bit son, shuning uchun snapshot'ga oson saqlanadi.
 */
export interface Rng {
  /** [0, 1) oralig'idagi son. */
  next(): number
  /** [min, max] oralig'idagi butun son (ikkala chegara ham kiradi). */
  int(min: number, max: number): number
  /** p ehtimollik bilan true. */
  chance(p: number): boolean
  pick<T>(items: readonly T[]): T
  /** O'rtacha qiymati `mean` bo'lgan eksponensial taqsimot. */
  exponential(mean: number): number
  getState(): number
  setState(state: number): void
}

/** Matnli seed'ni 32-bit songa aylantiradi (FNV-1a). */
export function hashSeed(seed: string | number): number {
  if (typeof seed === 'number') return seed >>> 0
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export function createRng(seed: string | number): Rng {
  let state = hashSeed(seed)

  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (p) => next() < p,
    pick: (items) => {
      if (items.length === 0) throw new Error('pick() bo‘sh massivdan tanlay olmaydi')
      return items[Math.floor(next() * items.length)]
    },
    exponential: (mean) => -mean * Math.log(1 - next()),
    getState: () => state,
    setState: (s) => {
      state = s >>> 0
    },
  }
}
