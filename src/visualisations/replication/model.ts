import type { LogLevel, SimContext, SimulationModel } from '@/engine'
import { percentile, pushHistory } from '@/sim/requests'

/**
 * Replikatsiya va failover (17-qadam). Bitta lider va 2–4 follower. Lider har yozuvni WAL'ga
 * qo'shadi (LSN = yozuv tartib raqami), WAL oqimi followerlarga tarmoq kechikishi bilan yetib boradi
 * (received), keyin follower uni o'z tezligida qo'llaydi (applied — o'qishlar shu holatni ko'radi).
 *
 * Tasdiqlash rejimlari (PostgreSQL synchronous_commit / synchronous_standby_names kabi):
 *  - async  — lider yozuvni o'zida saqlagach darhol tasdiqlaydi;
 *  - sync   — nomlangan bitta standby WAL'ni diskka yozib, javob qaytargach tasdiqlaydi;
 *  - quorum — ANY k: istalgan k ta follower tasdiqlagach.
 *
 * Failover: monitor liderni ko'rmay qolsa, eng ko'p WAL olgan followerni ko'taradi (term++).
 * Yangi liderda yo'q, lekin klientga tasdiqlangan yozuvlar — yo'qolgan yozuvlar. Eski lider qaytsa:
 * fencing yoqilgan bo'lsa o'chiriladi (STONITH) yoki follower sifatida qayta ulanadi (rewind);
 * fencing bo'lmasa u o'zini lider deb hisoblashda davom etadi — split-brain.
 */

export const TICK_MS = 50
export const TICKS_PER_SECOND = 1000 / TICK_MS
const SAMPLE_EVERY = 5 // 250 ms
const HISTORY_POINTS = 240 // 60 s
const LAT_WINDOW_MS = 2000
/** Lokal commit (fsync) vaqti, ms. */
export const LOCAL_COMMIT_MS = 2
/** Lider WAL'da shuncha yozuvni eng sekin follower uchun ushlab turadi (wal_keep_size). */
const WAL_KEEP = 800
const WAL_COMPACT_AT = 1600
export const MIN_FOLLOWERS = 2
export const MAX_FOLLOWERS = 4

export type Mode = 'async' | 'sync' | 'quorum'
export const MODES: Mode[] = ['async', 'sync', 'quorum']
export const MODE_LABEL: Record<Mode, string> = { async: 'Async', sync: 'Sync', quorum: 'Kvorum' }

export type ReadPolicy = 'leader' | 'follower' | 'ryw'
export const READ_POLICIES: ReadPolicy[] = ['leader', 'follower', 'ryw']
export const READ_POLICY_LABEL: Record<ReadPolicy, string> = { leader: 'Liderdan', follower: 'Followerdan', ryw: 'Read-your-writes' }

export interface NodeConfig {
  /** Lider → shu tugun tarmoq kechikishi (bir tomonga), ms. */
  delayMs: number
  /** WAL qo'llash tezligi, yozuv/s. */
  applyRate: number
}

export interface ReplicationConfig {
  mode: Mode
  /** Kvorum rejimida ANY k. */
  quorum: number
  /** Sync rejimidagi standby (tugun indeksi). Agar u lider bo'lsa — birinchi follower. */
  syncStandby: number
  writeRate: number
  clients: number
  readPolicy: ReadPolicy
  /** Klient yozuvdan keyin shuncha vaqtda o'z yozuvini o'qiydi. */
  readDelayMs: number
  writeTimeoutMs: number
  autoFailover: boolean
  failoverAfterMs: number
  fencing: boolean
  /** Eski lider manzilini keshlagan klientlar soni (split-brain'da eski liderga yozishda davom etadi). */
  staleClients: number
  nodes: NodeConfig[]
}

export type ReplicationInput =
  | { type: 'setMode'; mode: Mode; quorum?: number; syncStandby?: number }
  | { type: 'setReadPolicy'; policy: ReadPolicy }
  | { type: 'setTraffic'; writeRate?: number; readDelayMs?: number }
  | { type: 'setNode'; node: number; patch: Partial<NodeConfig> }
  | { type: 'setFailover'; autoFailover?: boolean; fencing?: boolean; failoverAfterMs?: number }
  | { type: 'setFollowers'; count: number }
  | { type: 'crash'; node: number }
  | { type: 'recover'; node: number }
  | { type: 'partition'; node: number }
  | { type: 'heal'; node: number }
  | { type: 'analytics'; node: number; ms: number }
  | { type: 'promote'; node: number }

export interface WalEntry {
  lsn: number
  term: number
  client: number
  value: number
  /** Liderda yozilgan vaqt, ms. */
  t: number
  /** Klientga tasdiqlanganmi. */
  acked: boolean
}

export interface Batch {
  from: number
  term: number
  upTo: number
  at: number
}

export interface ReplicaNode {
  id: string
  role: 'leader' | 'follower'
  up: boolean
  partitioned: boolean
  /** Tugun o'zi biladigan term. */
  term: number
  /** log[0] ning LSN'i − 1 (eski yozuvlar o'chirilgan). */
  base: number
  log: WalEntry[]
  /** Diskka yozilgan oxirgi LSN (lider uchun — oxirgi yozuv). */
  received: number
  /** Qo'llangan oxirgi LSN — o'qishlar shu holatni ko'radi. */
  applied: number
  /** Klient → qiymat (qo'llangan holat). */
  store: number[]
  applyBudget: number
  /** Analitik so'rov WAL qo'llashni shu vaqtgacha to'xtatib turadi. */
  pausedUntil: number
  // Lider tomonidan:
  sentUpTo: number
  /** Lider bilgan: shu follower diskka yozgan LSN va tasdiq kelgan vaqt. */
  confirmed: number
  confirmedAt: number
  inflight: Batch[]
  acksBack: Batch[]
}

export interface PendingWrite {
  lsn: number
  node: number
  term: number
  client: number
  value: number
  at: number
}

export interface PendingRead {
  at: number
  client: number
  /** Klient kutayotgan qiymat va uning LSN'i. */
  value: number
  lsn: number
  writtenTo: number
}

export interface ClientState {
  /** Klientga oxirgi tasdiqlangan qiymat. */
  acked: number
  nextValue: number
}

export interface HistoryPoint {
  t: number
  ok: number
  err: number
  p50: number
  p95: number
  p99: number
  /** Follower bo'yicha qo'llash kechikishi, ms (n1..n5). */
  l0: number
  l1: number
  l2: number
  l3: number
  l4: number
  /** Eskirgan o'qishlar ulushi, %. */
  stale: number
  lost: number
}

export interface Totals {
  writes: number
  acked: number
  errors: number
  timeouts: number
  reads: number
  stale: number
  lost: number
  /** Split-brain paytida eski liderga yozilib tasdiqlangan yozuvlar. */
  splitBrain: number
  failovers: number
}

export interface ReplicationState {
  config: ReplicationConfig
  nodes: ReplicaNode[]
  /** Monitor (va to'g'ri klientlar) biladigan lider. */
  leader: number
  term: number
  /** Oxirgi failover'dan oldingi lider (eskirgan klientlar shunga yozadi). */
  prevLeader: number
  /** Monitor liderni qachondan beri ko'rmayapti (−1 — ko'rib turibdi). */
  leaderLostAt: number
  clients: ClientState[]
  pending: PendingWrite[]
  reads: PendingRead[]
  lat: { t: number; ms: number }[]
  totals: Totals
  sample: { ok: number; err: number; reads: number; stale: number }
  /** Yo'qolgan tasdiqlangan yozuvlar (term:lsn) — ikki marta sanamaslik uchun. */
  lostIds: string[]
  lostRecent: { client: number; value: number; lsn: number; term: number }[]
  history: HistoryPoint[]
}

// --- Yordamchilar ---

export const nodeId = (i: number) => `n${i + 1}`
export const lastLsn = (n: ReplicaNode) => n.base + n.log.length
export const entryAt = (n: ReplicaNode, lsn: number): WalEntry | undefined => (lsn > n.base ? n.log[lsn - n.base - 1] : undefined)

/** Lider tomonidan ko'rinadimi (ikkalasi ham ishlayapti va bo'linmagan). */
const linked = (a: ReplicaNode, b: ReplicaNode) => a.up && b.up && !a.partitioned && !b.partitioned

export function syncStandbyIndex(s: ReplicationState): number {
  const want = s.config.syncStandby
  if (want !== s.leader && want < s.nodes.length) return want
  return s.nodes.findIndex((_, i) => i !== s.leader)
}

export function followers(s: ReplicationState): number[] {
  return s.nodes.map((_, i) => i).filter((i) => i !== s.leader)
}

/** Tugun qo'llash kechikishi, ms: hali qo'llanmagan eng eski yozuv qancha vaqtdan beri kutyapti. */
export function applyLagMs(s: ReplicationState, i: number, now: number): number {
  const leader = s.nodes[s.leader]
  const n = s.nodes[i]
  if (i === s.leader || !leader) return 0
  const next = entryAt(leader, n.applied + 1)
  if (!next || n.applied >= lastLsn(leader)) return 0
  return Math.max(0, now - next.t)
}

/** Kvorum/sync shartini tekshiradi: `lsn` yozuvi tasdiqlash uchun yetarli followerda bormi. */
export function durableEnough(s: ReplicationState, lsn: number): { ok: boolean; at: number } {
  const mode = s.config.mode
  if (mode === 'async') return { ok: true, at: 0 }
  const fs = followers(s).map((i) => s.nodes[i])
  if (mode === 'sync') {
    const sb = s.nodes[syncStandbyIndex(s)]
    return sb && sb.confirmed >= lsn ? { ok: true, at: sb.confirmedAt } : { ok: false, at: 0 }
  }
  const k = Math.max(1, Math.min(fs.length, s.config.quorum))
  const ready = fs.filter((f) => f.confirmed >= lsn).sort((a, b) => a.confirmedAt - b.confirmedAt)
  return ready.length >= k ? { ok: true, at: ready[k - 1].confirmedAt } : { ok: false, at: 0 }
}

function poisson(ctx: SimContext, lambda: number): number {
  if (lambda <= 0) return 0
  const L = Math.exp(-lambda)
  let k = 0
  let p = 1
  do {
    k++
    p *= ctx.rng.next()
  } while (p > L)
  return k - 1
}

function newNode(i: number, role: ReplicaNode['role'], clients: number): ReplicaNode {
  return {
    id: nodeId(i),
    role,
    up: true,
    partitioned: false,
    term: 1,
    base: 0,
    log: [],
    received: 0,
    applied: 0,
    store: Array.from({ length: clients }, () => 0),
    applyBudget: 0,
    pausedUntil: 0,
    sentUpTo: 0,
    confirmed: 0,
    confirmedAt: 0,
    inflight: [],
    acksBack: [],
  }
}

/** Lider logidan `lsn` paytidagi holatni tiklaydi (log oxiridan orqaga qaytarib). */
function storeAt(L: ReplicaNode, lsn: number): number[] {
  const store = [...L.store]
  for (let k = L.log.length - 1; k >= 0 && L.log[k].lsn > lsn; k--) {
    const c = L.log[k].client
    if (c < store.length) store[c] = previousValue(L, k, c)
  }
  return store
}

function previousValue(L: ReplicaNode, idx: number, client: number): number {
  for (let k = idx - 1; k >= 0; k--) if (L.log[k].client === client) return L.log[k].value
  return 0
}

/** Basebackup: tugunni lider holatidan to'liq nusxalaydi. */
function basebackup(s: ReplicationState, i: number, now: number) {
  const L = s.nodes[s.leader]
  const n = s.nodes[i]
  n.base = L.base
  n.log = L.log.slice()
  n.received = lastLsn(L)
  n.applied = L.applied
  n.store = [...L.store]
  n.term = s.term
  n.sentUpTo = n.received
  n.confirmed = n.received
  n.confirmedAt = now
  n.inflight = []
  n.acksBack = []
}

function markLost(s: ReplicationState, e: WalEntry) {
  if (!e.acked) return false
  const id = `${e.term}:${e.lsn}`
  if (s.lostIds.includes(id)) return false
  s.lostIds.push(id)
  if (s.lostIds.length > 2000) s.lostIds.splice(0, s.lostIds.length - 2000)
  s.totals.lost++
  s.lostRecent.push({ client: e.client, value: e.value, lsn: e.lsn, term: e.term })
  if (s.lostRecent.length > 50) s.lostRecent.shift()
  // Klient bu qiymat bazada bor deb o'ylaydi — keyingi o'qishlar "eskirgan" bo'lib chiqadi.
  return true
}

/**
 * Tugunni joriy liderga follower qilib ulaydi. Umumiy prefiksdan keyingi (lider tarixida yo'q)
 * yozuvlar kesiladi (pg_rewind); ular orasidagi tasdiqlanganlari yo'qolgan deb sanaladi.
 */
function rejoin(s: ReplicationState, i: number, now: number, ctx: SimContext): number {
  const n = s.nodes[i]
  const L = s.nodes[s.leader]
  n.role = 'follower'
  n.term = s.term
  n.inflight = []
  n.acksBack = []
  let common = n.base
  const upto = Math.min(lastLsn(n), lastLsn(L))
  for (let lsn = n.base + 1; lsn <= upto; lsn++) {
    const a = entryAt(n, lsn)
    const b = entryAt(L, lsn)
    if (!a || !b || a.term !== b.term || a.value !== b.value || a.client !== b.client) break
    common = lsn
  }
  if (common < L.base) {
    basebackup(s, i, now)
    ctx.log(`${n.id}: kerakli WAL liderda allaqachon o‘chirilgan — to‘liq basebackup`, 'warn')
    return 0
  }
  let lost = 0
  for (let lsn = common + 1; lsn <= lastLsn(n); lsn++) {
    const e = entryAt(n, lsn)
    if (e && markLost(s, e)) lost++
  }
  const dropped = lastLsn(n) - common
  n.log.length = common - n.base
  n.received = common
  n.sentUpTo = common
  n.confirmed = common
  n.confirmedAt = now
  if (n.applied > common) {
    n.applied = common
    n.store = storeAt(L, common)
  }
  if (dropped > 0) ctx.log(`${n.id}: rewind — liderda yo‘q ${dropped} ta yozuv kesildi${lost > 0 ? `, ${lost} tasi klientga tasdiqlangan edi (yo‘qoldi)` : ''}`, lost > 0 ? 'error' : 'warn')
  return lost
}

function ackWrite(s: ReplicationState, w: PendingWrite, at: number) {
  const n = s.nodes[w.node]
  const e = entryAt(n, w.lsn)
  if (!e || e.term !== w.term) return
  e.acked = true
  const c = s.clients[w.client]
  if (c) c.acked = Math.max(c.acked, w.value)
  s.totals.acked++
  s.sample.ok++
  s.lat.push({ t: at, ms: at - w.at })
  if (w.node !== s.leader || n.term !== s.term) s.totals.splitBrain++
  s.reads.push({ at: at + s.config.readDelayMs, client: w.client, value: w.value, lsn: w.lsn, writtenTo: w.node })
}

function failWrite(s: ReplicationState, timeout = false) {
  s.totals.errors++
  s.sample.err++
  if (timeout) s.totals.timeouts++
}

/** Yangi liderni ko'taradi. */
function promote(s: ReplicationState, i: number, now: number, ctx: SimContext, reason: string) {
  const old = s.leader
  const oldNode = s.nodes[old]
  const n = s.nodes[i]
  s.term++
  s.prevLeader = old
  s.leader = i
  s.leaderLostAt = -1
  s.totals.failovers++
  // qabul qilingan, lekin hali qo'llanmagan WAL'ni oxirigacha qo'llaydi
  n.log.length = Math.max(0, n.received - n.base)
  for (let lsn = n.applied + 1; lsn <= n.received; lsn++) {
    const e = entryAt(n, lsn)
    if (e && e.client < n.store.length) n.store[e.client] = e.value
  }
  n.applied = n.received
  n.role = 'leader'
  n.term = s.term
  n.pausedUntil = 0
  n.inflight = []
  n.acksBack = []
  // Eski liderda bor, yangisida yo'q tasdiqlangan yozuvlar — yo'qoldi.
  let lost = 0
  for (let lsn = n.received + 1; lsn <= lastLsn(oldNode); lsn++) {
    const e = entryAt(oldNode, lsn)
    if (e && markLost(s, e)) lost++
  }
  ctx.log(`${reason}: ${n.id} yangi lider (term ${s.term}, LSN ${n.received})`, 'warn')
  if (lost > 0) ctx.log(`${oldNode.id} da qolgan ${lost} ta tasdiqlangan yozuv ${n.id} ga yetib bormagan — ular yo‘qoldi`, 'error')
  // Eski liderni kutayotgan yozuvlar endi tasdiqlanmaydi (agar eski lider o'zini lider deb bilmasa).
  for (const f of s.nodes) {
    f.sentUpTo = 0
    f.confirmed = 0
    f.inflight = []
    f.acksBack = []
  }
  // Qolgan followerlar yangi liderga ulanadi.
  s.nodes.forEach((f, k) => {
    if (k === i || k === old) return
    if (f.up && !f.partitioned) rejoin(s, k, now, ctx)
  })
  if (oldNode.up) {
    if (!oldNode.partitioned) {
      rejoin(s, old, now, ctx)
      ctx.log(`${oldNode.id} follower sifatida qayta ulandi`)
    } else if (s.config.fencing) {
      oldNode.up = false
      oldNode.role = 'follower'
      ctx.log(`Fencing (STONITH): eski lider ${oldNode.id} majburan o‘chirildi — split-brain bo‘lmaydi`, 'warn')
    } else {
      ctx.log(`${oldNode.id} tarmoqdan uzilgan, lekin hali ham o‘zini lider deb biladi — SPLIT-BRAIN`, 'error')
    }
  } else oldNode.role = 'follower'
  // Eski liderda tasdiq kutayotgan yozuvlar: u endi lider bo'lmasa — klientga xato qaytadi.
  if (oldNode.role !== 'leader') {
    const failed = s.pending.filter((w) => w.node === old)
    failed.forEach(() => failWrite(s))
    s.pending = s.pending.filter((w) => w.node !== old)
  }
}

/** Klient yozuvi qaysi tugunga boradi. */
function writeTarget(s: ReplicationState, client: number): number {
  const prev = s.nodes[s.prevLeader]
  if (client < s.config.staleClients && s.prevLeader !== s.leader && prev && prev.up && prev.role === 'leader') return s.prevLeader
  return s.leader
}

function canServeWrite(s: ReplicationState, i: number, client: number): boolean {
  const n = s.nodes[i]
  if (!n || !n.up || n.role !== 'leader') return false
  // Bo'lingan tugunga faqat u bilan bir zonadagi (eski manzilni bilgan) klientlar yeta oladi.
  if (n.partitioned) return client < s.config.staleClients
  return true
}

function readTarget(s: ReplicationState, r: PendingRead, ctx: SimContext): number {
  const pol = s.config.readPolicy
  const reachable = (i: number) => s.nodes[i].up && (!s.nodes[i].partitioned || i === r.writtenTo)
  if (r.writtenTo !== s.leader) return r.writtenTo // split-brain: eskirgan klient eski liderni o'qiydi
  if (pol === 'leader') return s.leader
  const fs = followers(s).filter((i) => reachable(i) && s.nodes[i].role === 'follower')
  if (pol === 'ryw') {
    const fresh = fs.filter((i) => s.nodes[i].applied >= r.lsn)
    if (fresh.length > 0) return fresh[ctx.rng.int(0, fresh.length - 1)]
    return s.leader
  }
  if (fs.length === 0) return s.leader
  return fs[ctx.rng.int(0, fs.length - 1)]
}

/** Tugun va lider orasidagi oqimni uzadi: yo'ldagi WAL va tasdiqlar yo'qoladi. */
function dropLink(f: ReplicaNode) {
  f.inflight = []
  f.acksBack = []
  f.sentUpTo = f.received
}

/** Tugun ishdan chiqsa yoki ajralsa: lider bo'lsa — hamma oqimlar, follower bo'lsa — faqat o'ziniki. */
function cutNode(s: ReplicationState, i: number) {
  if (i === s.leader) s.nodes.forEach(dropLink)
  else dropLink(s.nodes[i])
}

function compact(s: ReplicationState) {
  const L = s.nodes[s.leader]
  if (L.log.length < WAL_COMPACT_AT) return
  const cut = lastLsn(L) - WAL_KEEP
  for (const n of s.nodes) {
    // follower'lar faqat qo'llangan va lider ham o'chirgan qismni o'chiradi
    const limit = n === L ? cut : Math.min(cut, n.applied)
    const drop = limit - n.base
    if (drop > 0 && n.log.length > WAL_KEEP) {
      n.log.splice(0, drop)
      n.base = limit
    }
  }
}

// --- Model ---

export const replicationModel: SimulationModel<ReplicationState, ReplicationConfig, ReplicationInput> = {
  id: 'replication',
  init: (config) => {
    const cfg = structuredClone(config)
    return {
      config: cfg,
      nodes: cfg.nodes.map((_, i) => newNode(i, i === 0 ? 'leader' : 'follower', cfg.clients)),
      leader: 0,
      term: 1,
      prevLeader: 0,
      leaderLostAt: -1,
      clients: Array.from({ length: cfg.clients }, () => ({ acked: 0, nextValue: 1 })),
      pending: [],
      reads: [],
      lat: [],
      totals: { writes: 0, acked: 0, errors: 0, timeouts: 0, reads: 0, stale: 0, lost: 0, splitBrain: 0, failovers: 0 },
      sample: { ok: 0, err: 0, reads: 0, stale: 0 },
      lostIds: [],
      lostRecent: [],
      history: [],
    }
  },

  onTick: (s, ctx) => {
    const now = ctx.tick * TICK_MS
    const to = now + TICK_MS
    const cfg = s.config

    // 1. Klient yozuvlari
    const n = poisson(ctx, (cfg.writeRate * TICK_MS) / 1000)
    const arrivals: { at: number; client: number }[] = []
    for (let k = 0; k < n; k++) arrivals.push({ at: now + ctx.rng.next() * TICK_MS, client: ctx.rng.int(0, cfg.clients - 1) })
    arrivals.sort((a, b) => a.at - b.at)
    for (const a of arrivals) {
      s.totals.writes++
      const target = writeTarget(s, a.client)
      if (!canServeWrite(s, target, a.client)) {
        failWrite(s)
        continue
      }
      const L = s.nodes[target]
      const c = s.clients[a.client]
      const value = c.nextValue++
      const lsn = lastLsn(L) + 1
      L.log.push({ lsn, term: L.term, client: a.client, value, t: a.at, acked: false })
      L.received = lsn
      L.applied = lsn
      L.store[a.client] = value
      const w: PendingWrite = { lsn, node: target, term: L.term, client: a.client, value, at: a.at }
      // Bo'lingan eski lider ham o'z sozlamasi bo'yicha tasdiqlaydi: async — darhol, sync — hech qachon.
      if (cfg.mode === 'async') ackWrite(s, w, a.at + LOCAL_COMMIT_MS)
      else s.pending.push(w)
    }

    // 2. Lider → followerlar: WAL oqimi
    const L = s.nodes[s.leader]
    const leaderLsn = lastLsn(L)
    s.nodes.forEach((f, i) => {
      if (i === s.leader || f.role !== 'follower') return
      if (!linked(L, f) || L.role !== 'leader') return
      if (f.sentUpTo < f.received) f.sentUpTo = f.received
      if (f.sentUpTo < L.base) {
        basebackup(s, i, now)
        ctx.log(`${f.id} juda orqada qoldi: kerakli WAL o‘chirilgan — basebackup`, 'warn')
        return
      }
      if (leaderLsn > f.sentUpTo) {
        const d = cfg.nodes[i]?.delayMs ?? 5
        const lastAt = f.inflight.length > 0 ? f.inflight[f.inflight.length - 1].at : 0
        const at = Math.max(lastAt, to + d * (0.85 + 0.3 * ctx.rng.next()))
        f.inflight.push({ from: s.leader, term: s.term, upTo: leaderLsn, at })
        f.sentUpTo = leaderLsn
      }
    })

    // 3. Yetkazish va tasdiq
    s.nodes.forEach((f, i) => {
      if (i === s.leader) return
      while (f.inflight.length > 0 && f.inflight[0].at <= to) {
        const b = f.inflight.shift()!
        if (!f.up || f.partitioned || b.from !== s.leader || b.term !== s.term) continue
        for (let lsn = lastLsn(f) + 1; lsn <= b.upTo; lsn++) {
          const e = entryAt(L, lsn)
          if (e) f.log.push(e)
        }
        f.received = Math.max(f.received, Math.min(b.upTo, lastLsn(f)))
        const d = cfg.nodes[i]?.delayMs ?? 5
        f.acksBack.push({ from: i, term: b.term, upTo: f.received, at: b.at + d * (0.85 + 0.3 * ctx.rng.next()) })
      }
      while (f.acksBack.length > 0 && f.acksBack[0].at <= to) {
        const a = f.acksBack.shift()!
        if (!linked(L, f) || a.term !== s.term) continue
        if (a.upTo > f.confirmed) {
          f.confirmed = a.upTo
          f.confirmedAt = a.at
        }
      }
    })

    // 4. Kutilayotgan (sync/kvorum) yozuvlar
    if (s.pending.length > 0) {
      const keep: PendingWrite[] = []
      for (const w of s.pending) {
        const node = s.nodes[w.node]
        if (!node.up) {
          failWrite(s)
          continue
        }
        if (w.node === s.leader && node.term === s.term && L.role === 'leader') {
          const d = durableEnough(s, w.lsn)
          if (d.ok) {
            ackWrite(s, w, Math.max(w.at + LOCAL_COMMIT_MS, d.at))
            continue
          }
        }
        if (to - w.at > cfg.writeTimeoutMs) {
          failWrite(s, true)
          continue
        }
        keep.push(w)
      }
      s.pending = keep
    }

    // 5. WAL qo'llash
    s.nodes.forEach((f, i) => {
      if (i === s.leader && f.role === 'leader') return
      if (f.role === 'leader') return // split-brain'dagi eski lider o'zi yozadi
      if (!f.up) return
      if (f.pausedUntil > now) {
        f.applyBudget = 0
        return
      }
      const rate = cfg.nodes[i]?.applyRate ?? 500
      f.applyBudget = Math.min(f.applyBudget + (rate * TICK_MS) / 1000, rate)
      while (f.applied < f.received && f.applyBudget >= 1) {
        const e = entryAt(f, f.applied + 1)
        if (!e) break
        if (e.client < f.store.length) f.store[e.client] = e.value
        f.applied++
        f.applyBudget--
      }
      if (f.applied >= f.received) f.applyBudget = Math.min(f.applyBudget, 1)
    })

    // 6. O'qishlar (read-after-write)
    if (s.reads.length > 0) {
      s.reads.sort((a, b) => a.at - b.at)
      while (s.reads.length > 0 && s.reads[0].at < to) {
        const r = s.reads.shift()!
        const i = readTarget(s, r, ctx)
        const node = s.nodes[i]
        if (!node || !node.up) continue
        s.totals.reads++
        s.sample.reads++
        const seen = node.store[r.client] ?? 0
        if (seen < r.value) {
          s.totals.stale++
          s.sample.stale++
        }
      }
    }

    // 7. Monitor va avtomatik failover
    const leaderVisible = L.up && !L.partitioned && L.role === 'leader'
    if (leaderVisible) s.leaderLostAt = -1
    else if (s.leaderLostAt < 0) {
      s.leaderLostAt = now
      ctx.log(`Monitor: lider ${L.id} ko‘rinmayapti${cfg.autoFailover ? ` — ${cfg.failoverAfterMs / 1000} s kutib failover` : ' (avtomatik failover o‘chirilgan)'}`, 'warn')
    } else if (cfg.autoFailover && now - s.leaderLostAt >= cfg.failoverAfterMs) {
      const cands = s.nodes.map((_, i) => i).filter((i) => i !== s.leader && s.nodes[i].up && !s.nodes[i].partitioned)
      if (cands.length > 0) {
        cands.sort((a, b) => s.nodes[b].received - s.nodes[a].received || a - b)
        promote(s, cands[0], now, ctx, 'Avtomatik failover')
      }
    }

    compact(s)

    // 8. Metrikalar
    while (s.lat.length > 0 && s.lat[0].t <= to - LAT_WINDOW_MS) s.lat.shift()
    if ((ctx.tick + 1) % SAMPLE_EVERY === 0) {
      const k = 1000 / (SAMPLE_EVERY * TICK_MS)
      const sorted = s.lat.map((x) => x.ms).sort((a, b) => a - b)
      const lag = (i: number) => (s.nodes[i] && s.nodes[i].role === 'follower' ? Math.round(applyLagMs(s, i, to)) : 0)
      pushHistory(
        s.history,
        {
          t: to / 1000,
          ok: s.sample.ok * k,
          err: s.sample.err * k,
          p50: percentile(sorted, 50),
          p95: percentile(sorted, 95),
          p99: percentile(sorted, 99),
          l0: lag(0),
          l1: lag(1),
          l2: lag(2),
          l3: lag(3),
          l4: lag(4),
          stale: s.sample.reads > 0 ? (s.sample.stale / s.sample.reads) * 100 : 0,
          lost: s.totals.lost,
        },
        HISTORY_POINTS,
      )
      s.sample = { ok: 0, err: 0, reads: 0, stale: 0 }
    }
  },

  handleInput: (s, input, ctx) => {
    const now = ctx.tick * TICK_MS
    const log = (m: string, l?: LogLevel) => ctx.log(m, l)
    const node = 'node' in input ? s.nodes[input.node] : undefined
    switch (input.type) {
      case 'setMode': {
        s.config.mode = input.mode
        if (input.quorum !== undefined) s.config.quorum = input.quorum
        if (input.syncStandby !== undefined) s.config.syncStandby = input.syncStandby
        const extra = input.mode === 'sync' ? ` (standby ${nodeId(syncStandbyIndex(s))})` : input.mode === 'quorum' ? ` (ANY ${s.config.quorum})` : ''
        log(`Tasdiqlash rejimi: ${MODE_LABEL[input.mode]}${extra}`)
        return
      }
      case 'setReadPolicy':
        s.config.readPolicy = input.policy
        log(`O‘qish: ${READ_POLICY_LABEL[input.policy]}`)
        return
      case 'setTraffic':
        if (input.writeRate !== undefined) s.config.writeRate = input.writeRate
        if (input.readDelayMs !== undefined) s.config.readDelayMs = input.readDelayMs
        log(`Trafik: ${s.config.writeRate} yozuv/s, o‘qish ${s.config.readDelayMs} ms keyin`)
        return
      case 'setNode':
        if (!node) return
        Object.assign(s.config.nodes[input.node], input.patch)
        log(`${node.id}: kechikish ${s.config.nodes[input.node].delayMs} ms, qo‘llash ${s.config.nodes[input.node].applyRate} yozuv/s`)
        return
      case 'setFailover':
        if (input.autoFailover !== undefined) s.config.autoFailover = input.autoFailover
        if (input.fencing !== undefined) s.config.fencing = input.fencing
        if (input.failoverAfterMs !== undefined) s.config.failoverAfterMs = input.failoverAfterMs
        log(`Failover: ${s.config.autoFailover ? `avtomatik, ${s.config.failoverAfterMs / 1000} s` : 'qo‘lda'}, fencing ${s.config.fencing ? 'yoqilgan' : 'o‘chirilgan'}`)
        return
      case 'setFollowers': {
        const want = Math.max(MIN_FOLLOWERS, Math.min(MAX_FOLLOWERS, Math.round(input.count))) + 1
        while (s.nodes.length < want) {
          const i = s.nodes.length
          s.config.nodes.push({ ...(s.config.nodes[i - 1] ?? node0()) })
          s.nodes.push(newNode(i, 'follower', s.config.clients))
          basebackup(s, i, now)
          log(`${nodeId(i)} qo‘shildi (basebackup)`)
        }
        while (s.nodes.length > want) {
          const i = s.nodes.length - 1
          if (i === s.leader || i === s.prevLeader) break
          s.nodes.pop()
          s.config.nodes.pop()
          log(`${nodeId(i)} olib tashlandi`)
        }
        return
      }
      case 'crash': {
        if (!node || !node.up) return
        node.up = false
        cutNode(s, input.node)
        log(`${node.id} ishdan chiqdi${input.node === s.leader ? ' (LIDER)' : ''}`, 'error')
        return
      }
      case 'recover': {
        if (!node || node.up) return
        node.up = true
        node.pausedUntil = 0
        if (input.node === s.leader) {
          node.role = 'leader'
          log(`${node.id} qayta ishga tushdi va liderlikni davom ettiradi`)
        } else {
          rejoin(s, input.node, now, ctx)
          log(`${node.id} qayta ishga tushdi va follower sifatida yetib olmoqda`)
        }
        return
      }
      case 'partition':
        if (!node || node.partitioned) return
        node.partitioned = true
        cutNode(s, input.node)
        log(`${node.id} tarmoqdan ajraldi${input.node === s.leader ? ' (LIDER)' : ''}`, 'warn')
        return
      case 'heal': {
        if (!node || !node.partitioned) return
        node.partitioned = false
        if (node.up && node.role === 'leader' && input.node !== s.leader) {
          log(`${node.id} tarmoqqa qaytdi va yuqoriroq term ${s.term} ni ko‘rdi — liderlikdan tushdi`, 'warn')
          rejoin(s, input.node, now, ctx)
          s.pending = s.pending.filter((w) => w.node !== input.node)
        } else if (node.up && input.node !== s.leader) {
          rejoin(s, input.node, now, ctx)
          log(`${node.id} tarmoqqa qaytdi`)
        } else log(`${node.id} tarmoqqa qaytdi`)
        return
      }
      case 'analytics': {
        if (!node || input.node === s.leader) return
        node.pausedUntil = Math.max(node.pausedUntil, now + input.ms)
        log(`${node.id}: og‘ir analitik so‘rov (${input.ms / 1000} s) — WAL qo‘llash to‘xtab turadi`, 'warn')
        return
      }
      case 'promote': {
        if (!node || input.node === s.leader || !node.up || node.partitioned) return
        promote(s, input.node, now, ctx, 'Qo‘lda failover')
        return
      }
    }
  },
}

// --- Standart sozlamalar ---

export const node0 = (o: Partial<NodeConfig> = {}): NodeConfig => ({ delayMs: 20, applyRate: 500, ...o })

export const replicationConfig = (o: Partial<ReplicationConfig> = {}): ReplicationConfig => ({
  mode: 'async',
  quorum: 1,
  syncStandby: 1,
  writeRate: 20,
  clients: 6,
  readPolicy: 'leader',
  readDelayMs: 30,
  writeTimeoutMs: 3000,
  autoFailover: true,
  failoverAfterMs: 2000,
  fencing: true,
  staleClients: 0,
  nodes: [node0({ delayMs: 10 }), node0({ delayMs: 15 }), node0({ delayMs: 60 })],
  ...o,
})

export const DEFAULT_REPLICATION_CONFIG = replicationConfig()

// --- Ishonchsiz ma'lumotni tekshirish ---

const num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const int = (v: unknown, min: number, max: number) => num(v, min, max) && Number.isInteger(v)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const bool = (v: unknown) => typeof v === 'boolean'

function isNodeConfig(n: unknown): n is NodeConfig {
  return isObj(n) && num(n.delayMs, 0, 2000) && num(n.applyRate, 1, 5000)
}

export function isReplicationConfig(c: unknown): c is ReplicationConfig {
  return (
    isObj(c) &&
    MODES.includes(c.mode as Mode) &&
    int(c.quorum, 1, MAX_FOLLOWERS) &&
    int(c.syncStandby, 0, MAX_FOLLOWERS) &&
    num(c.writeRate, 0, 100) &&
    int(c.clients, 1, 12) &&
    READ_POLICIES.includes(c.readPolicy as ReadPolicy) &&
    num(c.readDelayMs, 0, 5000) &&
    num(c.writeTimeoutMs, 100, 60_000) &&
    bool(c.autoFailover) &&
    num(c.failoverAfterMs, 0, 60_000) &&
    bool(c.fencing) &&
    int(c.staleClients, 0, 12) &&
    Array.isArray(c.nodes) &&
    c.nodes.length >= MIN_FOLLOWERS + 1 &&
    c.nodes.length <= MAX_FOLLOWERS + 1 &&
    c.nodes.every(isNodeConfig)
  )
}

export function isReplicationInput(i: unknown): i is ReplicationInput {
  if (!isObj(i)) return false
  const nodeOk = int(i.node, 0, MAX_FOLLOWERS)
  switch (i.type) {
    case 'setMode':
      return MODES.includes(i.mode as Mode) && (i.quorum === undefined || int(i.quorum, 1, MAX_FOLLOWERS)) && (i.syncStandby === undefined || int(i.syncStandby, 0, MAX_FOLLOWERS))
    case 'setReadPolicy':
      return READ_POLICIES.includes(i.policy as ReadPolicy)
    case 'setTraffic':
      return (i.writeRate === undefined || num(i.writeRate, 0, 100)) && (i.readDelayMs === undefined || num(i.readDelayMs, 0, 5000))
    case 'setNode':
      return nodeOk && isObj(i.patch) && Object.keys(i.patch).every((k) => k === 'delayMs' || k === 'applyRate') && isNodeConfig({ ...node0(), ...i.patch })
    case 'setFailover':
      return (i.autoFailover === undefined || bool(i.autoFailover)) && (i.fencing === undefined || bool(i.fencing)) && (i.failoverAfterMs === undefined || num(i.failoverAfterMs, 0, 60_000))
    case 'setFollowers':
      return int(i.count, MIN_FOLLOWERS, MAX_FOLLOWERS)
    case 'crash':
    case 'recover':
    case 'partition':
    case 'heal':
    case 'promote':
      return nodeOk
    case 'analytics':
      return nodeOk && num(i.ms, 0, 120_000)
    default:
      return false
  }
}
