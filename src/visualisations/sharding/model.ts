import type { SimContext, SimulationModel } from '@/engine'
import { pushHistory } from '@/sim/requests'

/**
 * Sharding va consistent hashing (18-qadam). Kalitlar (user:id) shard'larga uch usulda taqsimlanadi:
 *  - modulo     — `hash(key) % N`: N o'zgarsa deyarli hamma kalit ko'chadi;
 *  - consistent — hash halqasi: kalit soat yo'nalishidagi birinchi (virtual) tugunga tegishli;
 *                 tugun qo'shilsa ~1/(N+1) kalit ko'chadi; virtual tugunlar yukni tekislaydi;
 *  - range      — ID diapazonlari: qo'shni kalitlar bir shard'da, lekin ketma-ket ID'lar oxirgi
 *                 diapazonni "qizdiradi" (hot shard).
 *
 * A'zolik o'zgarganda har kalitning yangi egasi (target) hisoblanadi; ma'lumot `migrationRate`
 * tezligida ko'chiriladi va ko'chguncha so'rovlarga eski ega (owner) javob beradi.
 */

export const TICK_MS = 50
export const TICKS_PER_SECOND = 1000 / TICK_MS
const SAMPLE_EVERY = 5 // 250 ms
const HISTORY_POINTS = 240
export const MAX_NODES = 8
export const MIN_NODES = 1
export const MAX_KEYS = 4000
export const NODE_NAMES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']

export type Strategy = 'modulo' | 'consistent' | 'range'
export const STRATEGIES: Strategy[] = ['modulo', 'consistent', 'range']
export const STRATEGY_LABEL: Record<Strategy, string> = { modulo: 'hash % N', consistent: 'Consistent hashing', range: 'Diapazon (range)' }

export type Pattern = 'uniform' | 'sequential' | 'hot'
export const PATTERNS: Pattern[] = ['uniform', 'sequential', 'hot']
export const PATTERN_LABEL: Record<Pattern, string> = { uniform: 'Tekis', sequential: 'Ketma-ket ID (insert)', hot: 'Issiq kalit' }

export interface ShardingConfig {
  strategy: Strategy
  nodes: number
  vnodes: number
  keys: number
  pattern: Pattern
  /** Issiq kalitga tushadigan so'rovlar ulushi. */
  hotShare: number
  rate: number
  /** Bitta tugun sig'imi, so'rov/s. */
  capacity: number
  /** Kalit/s — qayta muvozanatlash tezligi. */
  migrationRate: number
}

export type ShardingInput =
  | { type: 'setStrategy'; strategy: Strategy }
  | { type: 'addNode' }
  | { type: 'removeNode'; node: number }
  | { type: 'crash'; node: number }
  | { type: 'recover'; node: number }
  | { type: 'setVnodes'; vnodes: number }
  | { type: 'setTraffic'; rate?: number; pattern?: Pattern; hotShare?: number }
  | { type: 'setCapacity'; capacity: number }
  | { type: 'setMigrationRate'; rate: number }

export interface ShardNode {
  name: string
  /** A'zo (halqada / modulo ro'yxatida). Olib tashlangan tugun massivda qoladi — rangi saqlanadi. */
  member: boolean
  up: boolean
  /** Token budjet (sig'im). */
  budget: number
}

export interface RingPoint {
  pos: number
  node: number
}

export interface RangeShard {
  node: number
  lo: number
  /** Infinity o'rniga −1 (JSON uchun): oxirgi diapazon cheksiz. */
  hi: number
}

export interface Change {
  label: string
  t: number
  total: number
  moved: number
}

export interface HistoryPoint {
  t: number
  l0: number
  l1: number
  l2: number
  l3: number
  l4: number
  l5: number
  l6: number
  l7: number
  ok: number
  err: number
  moving: number
  imbalance: number
  cap: number
}

export interface ShardingState {
  config: ShardingConfig
  nodes: ShardNode[]
  ring: RingPoint[]
  ranges: RangeShard[]
  keys: number[]
  /** Kalitga hozir javob beradigan tugun (ma'lumot shu yerda). */
  owner: number[]
  /** Kalit tegishli bo'lishi kerak bo'lgan tugun. */
  target: number[]
  queue: number[]
  migrateBudget: number
  nextId: number
  changes: Change[]
  totals: { requests: number; served: number; unavailable: number; overloaded: number; moved: number }
  sample: { perNode: number[]; ok: number; err: number }
  /** Oxirgi sample bo'yicha har tugun yuki, so'rov/s. */
  load: number[]
  history: HistoryPoint[]
}

// --- Hash ---

/** FNV-1a + murmur3 fmix: 32-bitli, yaxshi tarqaladigan deterministik hash. */
export function hash32(str: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

/** Halqadagi joy, [0, 1). */
export const ringPos = (str: string) => hash32(str) / 2 ** 32
export const keyName = (id: number) => `user:${id}`
export const keyPos = (id: number) => ringPos(keyName(id))

export function members(nodes: readonly ShardNode[]): number[] {
  return nodes.map((n, i) => (n.member ? i : -1)).filter((i) => i >= 0)
}

export function buildRing(nodes: readonly ShardNode[], vnodes: number): RingPoint[] {
  const ring: RingPoint[] = []
  for (const i of members(nodes)) for (let v = 0; v < vnodes; v++) ring.push({ pos: ringPos(`${nodes[i].name}#${v}`), node: i })
  return ring.sort((a, b) => a.pos - b.pos || a.node - b.node)
}

export function ringOwner(ring: readonly RingPoint[], pos: number): number {
  if (ring.length === 0) return -1
  let lo = 0
  let hi = ring.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (ring[mid].pos < pos) lo = mid + 1
    else hi = mid
  }
  return ring[lo === ring.length ? 0 : lo].node
}

export function rangeOwner(ranges: readonly RangeShard[], id: number): number {
  for (const r of ranges) if (id >= r.lo && (r.hi < 0 || id < r.hi)) return r.node
  return ranges.length > 0 ? ranges[ranges.length - 1].node : -1
}

/** Diapazonlarni kalitlar soni bo'yicha teng bo'ladi (sozlash paytida). */
export function evenRanges(nodeIdx: readonly number[], keys: readonly number[]): RangeShard[] {
  const sorted = [...keys].sort((a, b) => a - b)
  const n = nodeIdx.length
  return nodeIdx.map((node, i) => ({
    node,
    lo: i === 0 ? 0 : (sorted[Math.floor((i * sorted.length) / n)] ?? i * 1000),
    hi: i === n - 1 ? -1 : (sorted[Math.floor(((i + 1) * sorted.length) / n)] ?? (i + 1) * 1000),
  }))
}

export function ownerFor(s: Pick<ShardingState, 'config' | 'nodes' | 'ring' | 'ranges'>, id: number): number {
  switch (s.config.strategy) {
    case 'modulo': {
      const m = members(s.nodes)
      return m.length === 0 ? -1 : m[hash32(keyName(id)) % m.length]
    }
    case 'consistent':
      return ringOwner(s.ring, keyPos(id))
    case 'range':
      return rangeOwner(s.ranges, id)
  }
}

/** Sof funksiya: a'zolik `before` dan `after` ga o'zgarganda kalitlarning qancha ulushi ko'chadi. */
export function movedFraction(strategy: 'modulo' | 'consistent', keys: readonly number[], before: number, after: number, vnodes = 1): number {
  const mk = (n: number): ShardNode[] => Array.from({ length: n }, (_, i) => ({ name: NODE_NAMES[i], member: true, up: true, budget: 0 }))
  const cfg = { strategy, vnodes } as ShardingConfig
  const a = { config: cfg, nodes: mk(before), ring: buildRing(mk(before), vnodes), ranges: [] }
  const b = { config: cfg, nodes: mk(after), ring: buildRing(mk(after), vnodes), ranges: [] }
  let moved = 0
  for (const id of keys) if (ownerFor(a, id) !== ownerFor(b, id)) moved++
  return moved / keys.length
}

/** Tugunlar bo'yicha kalitlar soni. */
export function keyCounts(s: Pick<ShardingState, 'nodes' | 'owner'>, which: readonly number[] = s.owner): number[] {
  const c = s.nodes.map(() => 0)
  for (const o of which) if (o >= 0) c[o]++
  return c
}

/** Variatsiya koeffitsiyenti (std/mean) — a'zo tugunlar bo'yicha. */
export function imbalanceCv(counts: readonly number[], idx: readonly number[]): number {
  const xs = idx.map((i) => counts[i])
  if (xs.length === 0) return 0
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length
  if (mean === 0) return 0
  const v = xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length
  return Math.sqrt(v) / mean
}

// --- Holat o'zgarishlari ---

function newNode(i: number): ShardNode {
  return { name: NODE_NAMES[i], member: true, up: true, budget: 0 }
}

/** Har kalitning yangi egasini hisoblaydi va ko'chirish navbatini quradi. */
function retarget(s: ShardingState, label: string, now: number, ctx?: SimContext) {
  if (s.config.strategy === 'consistent') s.ring = buildRing(s.nodes, s.config.vnodes)
  let moved = 0
  for (let k = 0; k < s.keys.length; k++) {
    const t = ownerFor(s, s.keys[k])
    if (t !== s.target[k]) moved++
    s.target[k] = t
  }
  s.queue = []
  for (let k = 0; k < s.keys.length; k++) if (s.owner[k] !== s.target[k]) s.queue.push(k)
  const ch: Change = { label, t: now, total: s.keys.length, moved }
  s.changes.push(ch)
  if (s.changes.length > 20) s.changes.shift()
  const pct = s.keys.length > 0 ? Math.round((moved / s.keys.length) * 100) : 0
  ctx?.log(`${label}: ${moved} / ${s.keys.length} kalit (${pct}%) boshqa shard’ga ko‘chadi`, pct >= 50 ? 'warn' : 'info')
}

function addKey(s: ShardingState, id: number) {
  s.keys.push(id)
  const t = ownerFor(s, id)
  s.owner.push(t)
  s.target.push(t)
}

function pickKey(s: ShardingState, ctx: SimContext): number {
  const c = s.config
  const n = s.keys.length
  if (c.pattern === 'hot' && ctx.rng.next() < c.hotShare) return 0
  if (c.pattern === 'sequential') {
    // yarmi — yangi yozuvlar (ID ortib boradi), qolgani — eng yangi 5% kalitlarni o'qish
    if (n < MAX_KEYS && ctx.rng.next() < 0.5) {
      addKey(s, s.nextId++)
      return s.keys.length - 1
    }
    const recent = Math.max(1, Math.floor(n * 0.05))
    return n - 1 - Math.min(n - 1, Math.floor(ctx.rng.next() * recent))
  }
  return Math.min(n - 1, Math.floor(ctx.rng.next() * n))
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

/** Diapazon rejimida yangi tugun eng ko'p yuklangan (yoki eng katta) diapazonni o'rtasidan bo'ladi. */
function splitRange(s: ShardingState, node: number) {
  if (s.ranges.length === 0) return
  const counts = keyCounts(s, s.target)
  let best = 0
  let bestScore = -1
  s.ranges.forEach((r, i) => {
    const score = (s.load[r.node] ?? 0) * 1e6 + counts[r.node]
    if (score > bestScore) {
      bestScore = score
      best = i
    }
  })
  const r = s.ranges[best]
  const inside = s.keys.filter((id) => id >= r.lo && (r.hi < 0 || id < r.hi)).sort((a, b) => a - b)
  const mid = inside.length >= 2 ? inside[Math.floor(inside.length / 2)] : r.hi < 0 ? r.lo + 1000 : Math.floor((r.lo + r.hi) / 2)
  s.ranges.splice(best + 1, 0, { node, lo: mid, hi: r.hi })
  r.hi = mid
}

function mergeRange(s: ShardingState, node: number) {
  const i = s.ranges.findIndex((r) => r.node === node)
  if (i < 0) return
  const r = s.ranges[i]
  if (i > 0) s.ranges[i - 1].hi = r.hi
  else if (s.ranges[1]) s.ranges[1].lo = r.lo
  s.ranges.splice(i, 1)
}

// --- Model ---

export const shardingModel: SimulationModel<ShardingState, ShardingConfig, ShardingInput> = {
  id: 'sharding',
  init: (config) => {
    const cfg = structuredClone(config)
    const nodes = Array.from({ length: cfg.nodes }, (_, i) => newNode(i))
    const keys = Array.from({ length: cfg.keys }, (_, i) => i)
    const s: ShardingState = {
      config: cfg,
      nodes,
      ring: buildRing(nodes, cfg.vnodes),
      ranges: evenRanges(members(nodes), keys),
      keys: [],
      owner: [],
      target: [],
      queue: [],
      migrateBudget: 0,
      nextId: cfg.keys,
      changes: [],
      totals: { requests: 0, served: 0, unavailable: 0, overloaded: 0, moved: 0 },
      sample: { perNode: nodes.map(() => 0), ok: 0, err: 0 },
      load: nodes.map(() => 0),
      history: [],
    }
    for (const id of keys) addKey(s, id)
    return s
  },

  onTick: (s, ctx) => {
    const c = s.config
    const dt = TICK_MS / 1000
    // sig'im budjeti (250 ms gacha to'planadi)
    for (const n of s.nodes) n.budget = Math.min(n.budget + c.capacity * dt, c.capacity * 0.25)

    // 1. So'rovlar
    const count = s.keys.length > 0 ? poisson(ctx, c.rate * dt) : 0
    for (let r = 0; r < count; r++) {
      const k = pickKey(s, ctx)
      const o = s.owner[k]
      s.totals.requests++
      const node = s.nodes[o]
      if (!node || !node.up) {
        s.totals.unavailable++
        s.sample.err++
        continue
      }
      s.sample.perNode[o] = (s.sample.perNode[o] ?? 0) + 1
      if (node.budget >= 1) {
        node.budget--
        s.totals.served++
        s.sample.ok++
      } else {
        s.totals.overloaded++
        s.sample.err++
      }
    }

    // 2. Qayta muvozanatlash (ko'chirish)
    if (s.queue.length > 0) {
      s.migrateBudget += c.migrationRate * dt
      while (s.queue.length > 0 && s.migrateBudget >= 1) {
        const k = s.queue.shift()!
        if (s.owner[k] === s.target[k]) continue
        const dst = s.nodes[s.target[k]]
        if (!dst || !dst.up) {
          s.queue.push(k)
          break
        }
        s.owner[k] = s.target[k]
        s.totals.moved++
        s.migrateBudget--
      }
      if (s.queue.length === 0) {
        s.migrateBudget = 0
        ctx.log('Qayta muvozanatlash tugadi')
      }
    } else s.migrateBudget = 0

    // 3. Metrikalar
    if ((ctx.tick + 1) % SAMPLE_EVERY === 0) {
      const k = 1000 / (SAMPLE_EVERY * TICK_MS)
      // 1 s ga yaqin silliqlash (EMA), aks holda 250 ms dagi Puasson shovqini ko'rinadi
      s.load = s.nodes.map((_, i) => 0.6 * (s.load[i] ?? 0) + 0.4 * (s.sample.perNode[i] ?? 0) * k)
      const live = members(s.nodes).filter((i) => s.nodes[i].up)
      const avg = live.length > 0 ? live.reduce((a, i) => a + s.load[i], 0) / live.length : 0
      const max = live.reduce((a, i) => Math.max(a, s.load[i]), 0)
      const l = (i: number) => s.load[i] ?? 0
      pushHistory(
        s.history,
        {
          t: ((ctx.tick + 1) * TICK_MS) / 1000,
          l0: l(0),
          l1: l(1),
          l2: l(2),
          l3: l(3),
          l4: l(4),
          l5: l(5),
          l6: l(6),
          l7: l(7),
          ok: s.sample.ok * k,
          err: s.sample.err * k,
          moving: s.queue.length,
          imbalance: avg > 0 ? max / avg : 1,
          cap: c.capacity,
        },
        HISTORY_POINTS,
      )
      s.sample = { perNode: s.nodes.map(() => 0), ok: 0, err: 0 }
    }
  },

  handleInput: (s, input, ctx) => {
    const now = ctx.tick * TICK_MS
    const c = s.config
    const node = 'node' in input ? s.nodes[input.node] : undefined
    switch (input.type) {
      case 'setStrategy': {
        if (c.strategy === input.strategy) return
        c.strategy = input.strategy
        if (input.strategy === 'range') s.ranges = evenRanges(members(s.nodes), s.keys)
        retarget(s, `Strategiya → ${STRATEGY_LABEL[input.strategy]}`, now, ctx)
        return
      }
      case 'addNode': {
        let i = s.nodes.findIndex((n) => !n.member)
        if (i < 0) {
          if (s.nodes.length >= MAX_NODES) return
          i = s.nodes.length
          s.nodes.push(newNode(i))
          s.sample.perNode.push(0)
          s.load.push(0)
        } else s.nodes[i] = newNode(i)
        if (c.strategy === 'range') splitRange(s, i)
        retarget(s, `${s.nodes[i].name} qo‘shildi`, now, ctx)
        return
      }
      case 'removeNode': {
        if (!node || !node.member || members(s.nodes).length <= MIN_NODES) return
        node.member = false
        if (c.strategy === 'range') mergeRange(s, input.node)
        retarget(s, `${node.name} olib tashlandi`, now, ctx)
        return
      }
      case 'crash':
        if (!node || !node.up || !node.member) return
        node.up = false
        ctx.log(`${node.name} ishdan chiqdi — uning kalitlariga so‘rovlar xato qaytaradi`, 'error')
        return
      case 'recover':
        if (!node || node.up) return
        node.up = true
        ctx.log(`${node.name} qayta ishga tushdi`)
        return
      case 'setVnodes': {
        const v = Math.max(1, Math.min(256, Math.round(input.vnodes)))
        if (v === c.vnodes) return
        c.vnodes = v
        if (c.strategy === 'consistent') retarget(s, `Virtual tugunlar → ${v}`, now, ctx)
        else ctx.log(`Virtual tugunlar → ${v} (consistent hashing’da ishlaydi)`)
        return
      }
      case 'setTraffic':
        if (input.rate !== undefined) c.rate = input.rate
        if (input.pattern !== undefined) c.pattern = input.pattern
        if (input.hotShare !== undefined) c.hotShare = input.hotShare
        ctx.log(`Trafik: ${c.rate} so‘rov/s, ${PATTERN_LABEL[c.pattern]}${c.pattern === 'hot' ? ` (${Math.round(c.hotShare * 100)}%)` : ''}`)
        return
      case 'setCapacity':
        c.capacity = input.capacity
        ctx.log(`Tugun sig‘imi: ${c.capacity} so‘rov/s`)
        return
      case 'setMigrationRate':
        c.migrationRate = input.rate
        ctx.log(`Ko‘chirish tezligi: ${c.migrationRate} kalit/s`)
        return
    }
  },
}

// --- Standart sozlamalar ---

export const shardingConfig = (o: Partial<ShardingConfig> = {}): ShardingConfig => ({
  strategy: 'consistent',
  nodes: 4,
  vnodes: 32,
  keys: 600,
  pattern: 'uniform',
  hotShare: 0.4,
  rate: 160,
  capacity: 70,
  migrationRate: 150,
  ...o,
})

export const DEFAULT_SHARDING_CONFIG = shardingConfig()

// --- Ishonchsiz ma'lumotni tekshirish ---

const num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const int = (v: unknown, min: number, max: number) => num(v, min, max) && Number.isInteger(v)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export function isShardingConfig(c: unknown): c is ShardingConfig {
  return (
    isObj(c) &&
    STRATEGIES.includes(c.strategy as Strategy) &&
    int(c.nodes, MIN_NODES, MAX_NODES) &&
    int(c.vnodes, 1, 256) &&
    int(c.keys, 1, MAX_KEYS) &&
    PATTERNS.includes(c.pattern as Pattern) &&
    num(c.hotShare, 0, 0.95) &&
    num(c.rate, 0, 1000) &&
    num(c.capacity, 1, 1000) &&
    num(c.migrationRate, 1, 5000)
  )
}

export function isShardingInput(i: unknown): i is ShardingInput {
  if (!isObj(i)) return false
  const nodeOk = int(i.node, 0, MAX_NODES - 1)
  switch (i.type) {
    case 'setStrategy':
      return STRATEGIES.includes(i.strategy as Strategy)
    case 'addNode':
      return true
    case 'removeNode':
    case 'crash':
    case 'recover':
      return nodeOk
    case 'setVnodes':
      return int(i.vnodes, 1, 256)
    case 'setTraffic':
      return (
        (i.rate === undefined || num(i.rate, 0, 1000)) &&
        (i.pattern === undefined || PATTERNS.includes(i.pattern as Pattern)) &&
        (i.hotShare === undefined || num(i.hotShare, 0, 0.95))
      )
    case 'setCapacity':
      return num(i.capacity, 1, 1000)
    case 'setMigrationRate':
      return num(i.rate, 1, 5000)
    default:
      return false
  }
}
