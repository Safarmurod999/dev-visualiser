/**
 * Seq scan va index scan narxi (PostgreSQL planner formulalarining soddalashtirilgan ko'rinishi).
 * Narx birliklari: seq_page_cost = 1, random_page_cost = 4, cpu_tuple_cost = 0.01.
 */

export const SEQ_PAGE_COST = 1
export const RANDOM_PAGE_COST = 4
export const CPU_TUPLE_COST = 0.01
export const ROWS_PER_PAGE = 100
export const INDEX_ENTRIES_PER_PAGE = 300

export interface PlannerInput {
  rows: number
  /** 0..1 — so'rov qaytaradigan qatorlar ulushi. */
  selectivity: number
  /** 0..1 — jadvalda qatorlar indeks tartibida joylashganmi (pg_stats.correlation). */
  correlation: number
}

export interface PlanCost {
  cost: number
  pages: number
}

export interface PlanEstimate {
  tablePages: number
  indexHeight: number
  indexLeafPages: number
  matching: number
  seq: PlanCost
  index: PlanCost & { indexPages: number; heapPages: number }
  winner: 'seq' | 'index'
}

/** k ta tasodifiy qatorni o'qish uchun kerak bo'ladigan sahifalar (Mackert–Lohman taqribiy). */
export function randomPages(totalPages: number, k: number): number {
  if (totalPages <= 0) return 0
  return totalPages * (1 - Math.pow(1 - 1 / totalPages, k))
}

export function estimate({ rows, selectivity, correlation }: PlannerInput): PlanEstimate {
  const tablePages = Math.max(1, Math.ceil(rows / ROWS_PER_PAGE))
  const indexLeafPages = Math.max(1, Math.ceil(rows / INDEX_ENTRIES_PER_PAGE))
  const indexHeight = 1 + Math.max(0, Math.ceil(Math.log(indexLeafPages) / Math.log(INDEX_ENTRIES_PER_PAGE)))
  const s = Math.max(0, Math.min(1, selectivity))
  const matching = Math.round(rows * s)

  const seq = { pages: tablePages, cost: tablePages * SEQ_PAGE_COST + rows * CPU_TUPLE_COST }

  const indexPages = indexHeight + Math.max(0, Math.ceil(indexLeafPages * s) - 1)
  const c2 = Math.max(0, Math.min(1, correlation)) ** 2
  const correlatedPages = Math.ceil(tablePages * s)
  const scatteredPages = randomPages(tablePages, matching)
  const heapPages = Math.round(c2 * correlatedPages + (1 - c2) * scatteredPages)
  const heapCost = c2 * correlatedPages * SEQ_PAGE_COST + (1 - c2) * scatteredPages * RANDOM_PAGE_COST
  const indexCost = indexPages * RANDOM_PAGE_COST + heapCost + matching * CPU_TUPLE_COST * 1.5
  const index = { pages: indexPages + heapPages, cost: indexCost, indexPages, heapPages }

  return { tablePages, indexHeight, indexLeafPages, matching, seq, index, winner: index.cost < seq.cost ? 'index' : 'seq' }
}

/** Selektivlik bo'yicha narx egri chiziqlari (grafik uchun). */
export function costCurve(rows: number, correlation: number, maxSelectivity = 0.3, points = 61) {
  return Array.from({ length: points }, (_, i) => {
    const s = (maxSelectivity * i) / (points - 1)
    const e = estimate({ rows, selectivity: s, correlation })
    return { t: s * 100, seq: Math.round(e.seq.cost), index: Math.round(e.index.cost) }
  })
}

/** Index scan seq scan'dan arzonroq bo'lgan eng katta selektivlik (taqriban). */
export function breakEven(rows: number, correlation: number): number {
  let lo = 0
  let hi = 1
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (estimate({ rows, selectivity: mid, correlation }).winner === 'index') lo = mid
    else hi = mid
  }
  return lo
}

// --- Composite indeks (shahar, yosh) ---

export interface Person {
  city: string
  age: number
}

export const COMPOSITE_ROWS: Person[] = [
  { city: 'Andijon', age: 22 },
  { city: 'Andijon', age: 35 },
  { city: 'Andijon', age: 41 },
  { city: 'Buxoro', age: 19 },
  { city: 'Buxoro', age: 30 },
  { city: 'Buxoro', age: 52 },
  { city: 'Samarqand', age: 25 },
  { city: 'Samarqand', age: 30 },
  { city: 'Samarqand', age: 44 },
  { city: 'Toshkent', age: 18 },
  { city: 'Toshkent', age: 27 },
  { city: 'Toshkent', age: 30 },
  { city: 'Toshkent', age: 30 },
  { city: 'Toshkent', age: 38 },
  { city: 'Toshkent', age: 61 },
  { city: 'Xiva', age: 33 },
]

export interface CompositeQuery {
  id: string
  sql: string
  match: (p: Person) => boolean
  /** Indeks qaysi ketma-ket diapazonni o'qiydi (null — butun indeks). */
  scan: ((p: Person) => boolean) | null
  explain: string
}

export const COMPOSITE_QUERIES: CompositeQuery[] = [
  {
    id: 'both',
    sql: "WHERE city = 'Toshkent' AND age = 30",
    match: (p) => p.city === 'Toshkent' && p.age === 30,
    scan: (p) => p.city === 'Toshkent' && p.age === 30,
    explain: 'Ikkala ustun ham indeks tartibida: B-tree aynan (Toshkent, 30) ga tushadi va faqat mos yozuvlarni o‘qiydi.',
  },
  {
    id: 'prefix',
    sql: "WHERE city = 'Toshkent'",
    match: (p) => p.city === 'Toshkent',
    scan: (p) => p.city === 'Toshkent',
    explain: 'Birinchi ustun (prefiks) bo‘yicha: Toshkent yozuvlari indeksda yonma-yon turadi — bitta ketma-ket diapazon.',
  },
  {
    id: 'range',
    sql: "WHERE city = 'Toshkent' AND age > 30",
    match: (p) => p.city === 'Toshkent' && p.age > 30,
    scan: (p) => p.city === 'Toshkent' && p.age > 30,
    explain: 'Tenglik birinchi ustunda, diapazon ikkinchisida — yaxshi: (Toshkent, 30) dan keyin ketma-ket o‘qiladi.',
  },
  {
    id: 'second',
    sql: 'WHERE age = 30',
    match: (p) => p.age === 30,
    scan: null,
    explain: 'Faqat ikkinchi ustun: yosh=30 yozuvlari har shaharda tarqalgan. Indeks yordam bermaydi — butun indeks yoki jadval skanerlanadi. (age, city) tartibli indeks kerak.',
  },
]
