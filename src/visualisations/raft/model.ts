import type { SimContext, SimulationModel } from '@/engine'

/**
 * Raft consensus (19-qadam). 3–7 tugun, har biri follower / candidate / leader. Vaqt "sekinlashtirilgan":
 * heartbeat ~500 ms, saylov timeout 1.5–3 s, xabar ~150 ms — xabarlarni ko'z bilan kuzatish uchun.
 *
 * Amalga oshirilgan (Raft maqolasi, 5-bo'lim): term'lar, RequestVote (log up-to-date tekshiruvi bilan),
 * AppendEntries (prevLogIndex/prevLogTerm moslik tekshiruvi, ziddiyatli yozuvlarni kesish), commit
 * qoidasi (faqat joriy term yozuvi ko'pchilikda bo'lsa), yangi lider no-op yozuvi. Tarmoq: tugunlar
 * orasidagi masofaga bog'liq kechikish, tasodifiy yo'qotish, partition (guruhlar).
 *
 * Xavfsizlik buzilishlari `violations` ga yoziladi — testlar ularning yo'qligini ko'p seed'da tekshiradi.
 */

export const TICK_MS = 20
/** Pleyer 1× da: 25 tick/s = haqiqiy vaqtning yarmi. */
export const TICKS_PER_SECOND = 25
export const MIN_NODES = 3
export const MAX_NODES = 7
const MAX_LOG = 300
const MAX_BATCH = 5

export type Role = 'follower' | 'candidate' | 'leader'
export const ROLE_LABEL: Record<Role, string> = { follower: 'follower', candidate: 'nomzod', leader: 'lider' }

export interface Entry {
  term: number
  cmd: string
}

export interface RaftNode {
  name: string
  role: Role
  up: boolean
  term: number
  votedFor: number
  log: Entry[]
  /** Commit qilingan oxirgi indeks (1 dan boshlanadi, 0 — hech narsa). */
  commitIndex: number
  electionDeadline: number
  electionTimeout: number
  votes: number[]
  nextIndex: number[]
  matchIndex: number[]
  heartbeatAt: number
  /** Partition guruhi: faqat bir guruhdagilar gaplasha oladi. */
  group: number
  leaderId: number
}

interface MsgBase {
  id: number
  from: number
  to: number
  term: number
  sentAt: number
  arriveAt: number
  lost: boolean
}
export type Msg = MsgBase &
  (
    | { type: 'RV'; lastLogIndex: number; lastLogTerm: number }
    | { type: 'RVR'; granted: boolean }
    | { type: 'AE'; prevLogIndex: number; prevLogTerm: number; entries: Entry[]; leaderCommit: number }
    | { type: 'AER'; success: boolean; matchIndex: number }
  )

export interface RaftConfig {
  nodes: number
  electionMinMs: number
  electionMaxMs: number
  heartbeatMs: number
  delayMs: number
  jitterMs: number
  /** Xabar yo'qolish ehtimoli, 0..0.5. */
  loss: number
  /** Klient yozuvlari oralig'i (0 — o'chiq). */
  writeEveryMs: number
}

export type RaftInput =
  | { type: 'crash'; node: number }
  | { type: 'crashLeader' }
  | { type: 'recover'; node: number }
  | { type: 'recoverAll' }
  | { type: 'partition'; groups: number[] }
  | { type: 'isolateLeader'; with: number }
  | { type: 'heal' }
  | { type: 'forceTimeout'; node: number }
  | { type: 'clientWrite'; count?: number }
  | { type: 'setNetwork'; delayMs?: number; jitterMs?: number; loss?: number }
  | { type: 'setWriteEvery'; ms: number }

export interface RaftState {
  config: RaftConfig
  nodes: RaftNode[]
  messages: Msg[]
  nextMsgId: number
  nextCmd: number
  nextWriteAt: number
  /** Klaster bo'yicha commit qilingan yozuvlar (har indeks bitta qiymat bo'lishi shart). */
  committed: Entry[]
  /** term → lider (bir term'da ikki lider bo'lmasligi tekshiruvi). */
  leaders: Record<string, number>
  violations: string[]
  stats: { elections: number; sent: number; lost: number; writes: number; rejected: number }
}

// --- Yordamchilar ---

export const nodeName = (i: number) => `S${i + 1}`
export const lastIndex = (n: RaftNode) => n.log.length
export const lastTerm = (n: RaftNode) => (n.log.length > 0 ? n.log[n.log.length - 1].term : 0)
export const majority = (n: number) => Math.floor(n / 2) + 1

/** Tugunlar doira bo'ylab joylashgan: kechikish ular orasidagi vatarga bog'liq. */
export function linkDelay(c: RaftConfig, from: number, to: number): number {
  const n = c.nodes
  const d = Math.min(Math.abs(from - to), n - Math.abs(from - to))
  const chord = Math.sin((Math.PI * d) / n) // 0..1
  return c.delayMs * (0.6 + 0.4 * chord)
}

/** Joriy lider: ishlayotgan, o'zini lider deb biladigan, eng katta term'dagi tugun. */
export function currentLeader(s: RaftState): number {
  let best = -1
  s.nodes.forEach((n, i) => {
    if (n.up && n.role === 'leader' && (best < 0 || n.term > s.nodes[best].term)) best = i
  })
  return best
}

function resetElection(n: RaftNode, now: number, c: RaftConfig, ctx: SimContext) {
  n.electionTimeout = c.electionMinMs + ctx.rng.next() * (c.electionMaxMs - c.electionMinMs)
  n.electionDeadline = now + n.electionTimeout
}

function send(s: RaftState, ctx: SimContext, now: number, m: Omit<MsgBase, 'id' | 'sentAt' | 'arriveAt' | 'lost'> & Record<string, unknown>) {
  const c = s.config
  const delay = linkDelay(c, m.from, m.to) + ctx.rng.next() * c.jitterMs
  const lost = c.loss > 0 && ctx.rng.next() < c.loss
  s.stats.sent++
  if (lost) s.stats.lost++
  s.messages.push({ ...(m as unknown as Msg), id: s.nextMsgId++, sentAt: now, arriveAt: now + delay, lost })
}

function stepDown(n: RaftNode, term: number, now: number, c: RaftConfig, ctx: SimContext) {
  const wasLeader = n.role !== 'follower'
  if (term > n.term) {
    n.term = term
    n.votedFor = -1
  }
  n.role = 'follower'
  n.votes = []
  if (wasLeader) resetElection(n, now, c, ctx)
}

function recordCommit(s: RaftState, n: RaftNode, upTo: number) {
  for (let i = n.commitIndex + 1; i <= upTo; i++) {
    const e = n.log[i - 1]
    const known = s.committed[i - 1]
    if (known && (known.term !== e.term || known.cmd !== e.cmd)) s.violations.push(`${n.name}: commit ${i} boshqacha (${e.term}/${e.cmd} ≠ ${known.term}/${known.cmd})`)
    else if (!known) s.committed[i - 1] = { term: e.term, cmd: e.cmd }
  }
  n.commitIndex = upTo
}

function startElection(s: RaftState, i: number, now: number, ctx: SimContext) {
  const n = s.nodes[i]
  n.role = 'candidate'
  n.term++
  n.votedFor = i
  n.votes = [i]
  n.leaderId = -1
  resetElection(n, now, s.config, ctx)
  s.stats.elections++
  ctx.log(`${n.name} timeout tugadi → nomzod, term ${n.term}`)
  s.nodes.forEach((_, j) => {
    if (j !== i) send(s, ctx, now, { type: 'RV', from: i, to: j, term: n.term, lastLogIndex: lastIndex(n), lastLogTerm: lastTerm(n) })
  })
}

function sendAppend(s: RaftState, i: number, j: number, now: number, ctx: SimContext) {
  const L = s.nodes[i]
  const next = Math.max(1, Math.min(L.nextIndex[j] ?? 1, lastIndex(L) + 1))
  const prev = next - 1
  const entries = L.log.slice(prev, prev + MAX_BATCH).map((e) => ({ ...e }))
  send(s, ctx, now, { type: 'AE', from: i, to: j, term: L.term, prevLogIndex: prev, prevLogTerm: prev > 0 ? L.log[prev - 1].term : 0, entries, leaderCommit: L.commitIndex })
}

function broadcastAppend(s: RaftState, i: number, now: number, ctx: SimContext) {
  const L = s.nodes[i]
  s.nodes.forEach((_, j) => {
    if (j !== i) sendAppend(s, i, j, now, ctx)
  })
  L.heartbeatAt = now + s.config.heartbeatMs
}

function becomeLeader(s: RaftState, i: number, now: number, ctx: SimContext) {
  const n = s.nodes[i]
  n.role = 'leader'
  n.leaderId = i
  n.nextIndex = s.nodes.map(() => lastIndex(n) + 1)
  n.matchIndex = s.nodes.map(() => 0)
  const prev = s.leaders[String(n.term)]
  if (prev !== undefined && prev !== i) s.violations.push(`term ${n.term} da ikki lider: ${nodeName(prev)} va ${n.name}`)
  s.leaders[String(n.term)] = i
  ctx.log(`${n.name} lider bo‘ldi (term ${n.term}, ${n.votes.length}/${s.nodes.length} ovoz)`, 'warn')
  // Yangi lider no-op yozadi: oldingi term'lardagi yozuvlarni commit qilish shu orqali bo'ladi (§8).
  if (n.log.length < MAX_LOG) n.log.push({ term: n.term, cmd: 'no-op' })
  n.matchIndex[i] = lastIndex(n)
  broadcastAppend(s, i, now, ctx)
}

function advanceCommit(s: RaftState, i: number) {
  const L = s.nodes[i]
  const need = majority(s.nodes.length)
  for (let N = lastIndex(L); N > L.commitIndex; N--) {
    if (L.log[N - 1].term !== L.term) break
    let count = 0
    s.nodes.forEach((_, j) => {
      if ((j === i ? lastIndex(L) : (L.matchIndex[j] ?? 0)) >= N) count++
    })
    if (count >= need) {
      recordCommit(s, L, N)
      return
    }
  }
}

function deliver(s: RaftState, m: Msg, now: number, ctx: SimContext) {
  const c = s.config
  const r = s.nodes[m.to]
  if (!r) return
  if (m.term > r.term) stepDown(r, m.term, now, c, ctx)
  switch (m.type) {
    case 'RV': {
      const upToDate = m.lastLogTerm > lastTerm(r) || (m.lastLogTerm === lastTerm(r) && m.lastLogIndex >= lastIndex(r))
      const granted = m.term === r.term && (r.votedFor < 0 || r.votedFor === m.from) && upToDate
      if (granted) {
        r.votedFor = m.from
        resetElection(r, now, c, ctx)
      }
      send(s, ctx, now, { type: 'RVR', from: m.to, to: m.from, term: r.term, granted })
      return
    }
    case 'RVR': {
      if (r.role !== 'candidate' || m.term !== r.term || !m.granted || r.votes.includes(m.from)) return
      r.votes.push(m.from)
      if (r.votes.length >= majority(s.nodes.length)) becomeLeader(s, m.to, now, ctx)
      return
    }
    case 'AE': {
      if (m.term < r.term) {
        send(s, ctx, now, { type: 'AER', from: m.to, to: m.from, term: r.term, success: false, matchIndex: 0 })
        return
      }
      if (r.role !== 'follower') stepDown(r, m.term, now, c, ctx)
      r.leaderId = m.from
      resetElection(r, now, c, ctx)
      const prev = m.prevLogIndex
      if (prev > lastIndex(r) || (prev > 0 && r.log[prev - 1].term !== m.prevLogTerm)) {
        send(s, ctx, now, { type: 'AER', from: m.to, to: m.from, term: r.term, success: false, matchIndex: Math.min(lastIndex(r), prev - 1) })
        return
      }
      m.entries.forEach((e, k) => {
        const idx = prev + 1 + k
        const have = r.log[idx - 1]
        if (have && have.term !== e.term) {
          if (idx <= r.commitIndex) s.violations.push(`${r.name}: commit qilingan ${idx} kesildi`)
          const dropped = r.log.length - (idx - 1)
          r.log.length = idx - 1
          ctx.log(`${r.name}: log mos kelmadi — ${idx}-dan boshlab ${dropped} ta yozuv lider logi bilan almashtirildi`, 'warn')
        }
        if (!r.log[idx - 1]) r.log.push({ term: e.term, cmd: e.cmd })
      })
      const lastNew = prev + m.entries.length
      if (m.leaderCommit > r.commitIndex) recordCommit(s, r, Math.min(m.leaderCommit, lastNew, lastIndex(r)))
      send(s, ctx, now, { type: 'AER', from: m.to, to: m.from, term: r.term, success: true, matchIndex: lastNew })
      return
    }
    case 'AER': {
      if (r.role !== 'leader' || m.term !== r.term) return
      if (m.success) {
        r.matchIndex[m.from] = Math.max(r.matchIndex[m.from] ?? 0, m.matchIndex)
        r.nextIndex[m.from] = r.matchIndex[m.from] + 1
        advanceCommit(s, m.to)
        if (r.nextIndex[m.from] <= lastIndex(r)) sendAppend(s, m.to, m.from, now, ctx)
      } else {
        r.nextIndex[m.from] = Math.max(1, Math.min((r.nextIndex[m.from] ?? 1) - 1, m.matchIndex + 1))
        sendAppend(s, m.to, m.from, now, ctx)
      }
      return
    }
  }
}

function clientWrite(s: RaftState, count: number, now: number, ctx: SimContext) {
  // Klient o'zi ko'ra oladigan har bir liderga yozadi (partition'da eski lider ham yozuv oladi).
  const leaders = s.nodes.map((n, i) => (n.up && n.role === 'leader' ? i : -1)).filter((i) => i >= 0)
  if (leaders.length === 0) {
    s.stats.rejected += count
    return
  }
  for (let k = 0; k < count; k++) {
    const cmd = `x←${s.nextCmd++}`
    for (const i of leaders) {
      const L = s.nodes[i]
      if (L.log.length >= MAX_LOG) continue
      L.log.push({ term: L.term, cmd })
      L.matchIndex[i] = lastIndex(L)
      s.stats.writes++
    }
  }
  for (const i of leaders) broadcastAppend(s, i, now, ctx)
}

function newNode(i: number): RaftNode {
  return {
    name: nodeName(i),
    role: 'follower',
    up: true,
    term: 0,
    votedFor: -1,
    log: [],
    commitIndex: 0,
    electionDeadline: 0,
    electionTimeout: 1,
    votes: [],
    nextIndex: [],
    matchIndex: [],
    heartbeatAt: 0,
    group: 0,
    leaderId: -1,
  }
}

// --- Model ---

export const raftModel: SimulationModel<RaftState, RaftConfig, RaftInput> = {
  id: 'raft',
  init: (config, ctx) => {
    const cfg = structuredClone(config)
    const nodes = Array.from({ length: cfg.nodes }, (_, i) => newNode(i))
    for (const n of nodes) resetElection(n, 0, cfg, ctx)
    return {
      config: cfg,
      nodes,
      messages: [],
      nextMsgId: 1,
      nextCmd: 1,
      nextWriteAt: cfg.writeEveryMs > 0 ? cfg.writeEveryMs : 0,
      committed: [],
      leaders: {},
      violations: [],
      stats: { elections: 0, sent: 0, lost: 0, writes: 0, rejected: 0 },
    }
  },

  onTick: (s, ctx) => {
    const now = ctx.tick * TICK_MS
    const to = now + TICK_MS
    const c = s.config

    // 1. Xabarlarni yetkazish (vaqt tartibida)
    const due = s.messages.filter((m) => m.arriveAt < to).sort((a, b) => a.arriveAt - b.arriveAt || a.id - b.id)
    if (due.length > 0) {
      s.messages = s.messages.filter((m) => m.arriveAt >= to)
      for (const m of due) {
        const from = s.nodes[m.from]
        const r = s.nodes[m.to]
        if (m.lost || !r || !r.up || !from || from.group !== r.group) continue
        deliver(s, m, Math.max(now, m.arriveAt), ctx)
      }
    }

    // 2. Taymerlar
    s.nodes.forEach((n, i) => {
      if (!n.up) return
      if (n.role === 'leader') {
        if (now >= n.heartbeatAt) broadcastAppend(s, i, now, ctx)
      } else if (now >= n.electionDeadline) startElection(s, i, now, ctx)
    })

    // 3. Avtomatik klient yozuvlari
    if (c.writeEveryMs > 0 && now >= s.nextWriteAt) {
      s.nextWriteAt = now + c.writeEveryMs
      clientWrite(s, 1, now, ctx)
    }
  },

  handleInput: (s, input, ctx) => {
    const now = ctx.tick * TICK_MS
    const c = s.config
    const crash = (i: number) => {
      const n = s.nodes[i]
      if (!n || !n.up) return
      n.up = false
      n.role = 'follower'
      n.votes = []
      ctx.log(`${n.name} ishdan chiqdi`, 'error')
    }
    switch (input.type) {
      case 'crash':
        crash(input.node)
        return
      case 'crashLeader': {
        const l = currentLeader(s)
        if (l >= 0) crash(l)
        return
      }
      case 'recover':
      case 'recoverAll': {
        const idx = input.type === 'recover' ? [input.node] : s.nodes.map((_, i) => i)
        for (const i of idx) {
          const n = s.nodes[i]
          if (!n || n.up) continue
          n.up = true
          n.role = 'follower'
          n.leaderId = -1
          resetElection(n, now, c, ctx)
          ctx.log(`${n.name} qayta ishga tushdi (term ${n.term}, log ${n.log.length})`)
        }
        return
      }
      case 'partition':
        s.nodes.forEach((n, i) => (n.group = input.groups[i] ?? 0))
        ctx.log(`Tarmoq bo‘lindi: ${describeGroups(s)}`, 'warn')
        return
      case 'isolateLeader': {
        const l = currentLeader(s)
        if (l < 0) return
        const others = s.nodes.map((_, i) => i).filter((i) => i !== l)
        const minority = new Set([l, ...others.slice(0, Math.max(0, input.with))])
        s.nodes.forEach((n, i) => (n.group = minority.has(i) ? 1 : 0))
        ctx.log(`Tarmoq bo‘lindi: ${describeGroups(s)} (lider ${nodeName(l)} ozchilikda)`, 'warn')
        return
      }
      case 'heal':
        s.nodes.forEach((n) => (n.group = 0))
        ctx.log('Tarmoq tiklandi')
        return
      case 'forceTimeout': {
        const n = s.nodes[input.node]
        if (!n || !n.up || n.role === 'leader') return
        n.electionDeadline = now
        return
      }
      case 'clientWrite':
        clientWrite(s, Math.max(1, Math.min(20, input.count ?? 1)), now, ctx)
        return
      case 'setNetwork':
        if (input.delayMs !== undefined) c.delayMs = input.delayMs
        if (input.jitterMs !== undefined) c.jitterMs = input.jitterMs
        if (input.loss !== undefined) c.loss = input.loss
        ctx.log(`Tarmoq: kechikish ${c.delayMs} ms (±${c.jitterMs}), yo‘qotish ${Math.round(c.loss * 100)}%`)
        return
      case 'setWriteEvery':
        c.writeEveryMs = input.ms
        s.nextWriteAt = now + input.ms
        ctx.log(input.ms > 0 ? `Klient har ${input.ms} ms da yozadi` : 'Avtomatik yozuvlar to‘xtadi')
        return
    }
  },
}

function describeGroups(s: RaftState): string {
  const groups = new Map<number, string[]>()
  s.nodes.forEach((n) => groups.set(n.group, [...(groups.get(n.group) ?? []), n.name]))
  return [...groups.values()].map((g) => `{${g.join(', ')}}`).join(' | ')
}

// --- Tekshiruvlar (testlar va ko'rinish uchun) ---

/** Log Matching: ikki logda bir indeksda term bir xil bo'lsa, undan oldingi hamma yozuvlar ham bir xil. */
export function logMatching(a: readonly Entry[], b: readonly Entry[]): boolean {
  const n = Math.min(a.length, b.length)
  let last = -1
  for (let i = n - 1; i >= 0; i--)
    if (a[i].term === b[i].term) {
      last = i
      break
    }
  for (let i = 0; i <= last; i++) if (a[i].term !== b[i].term || a[i].cmd !== b[i].cmd) return false
  return true
}

// --- Standart sozlamalar ---

export const raftConfig = (o: Partial<RaftConfig> = {}): RaftConfig => ({
  nodes: 5,
  electionMinMs: 1500,
  electionMaxMs: 3000,
  heartbeatMs: 500,
  delayMs: 150,
  jitterMs: 60,
  loss: 0,
  writeEveryMs: 0,
  ...o,
})

export const DEFAULT_RAFT_CONFIG = raftConfig()

// --- Ishonchsiz ma'lumotni tekshirish ---

const num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const int = (v: unknown, min: number, max: number) => num(v, min, max) && Number.isInteger(v)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export function isRaftConfig(c: unknown): c is RaftConfig {
  return (
    isObj(c) &&
    int(c.nodes, MIN_NODES, MAX_NODES) &&
    num(c.electionMinMs, 100, 20_000) &&
    num(c.electionMaxMs, 100, 20_000) &&
    (c.electionMaxMs as number) >= (c.electionMinMs as number) &&
    num(c.heartbeatMs, 20, 10_000) &&
    num(c.delayMs, 0, 5000) &&
    num(c.jitterMs, 0, 5000) &&
    num(c.loss, 0, 0.5) &&
    num(c.writeEveryMs, 0, 60_000)
  )
}

export function isRaftInput(i: unknown): i is RaftInput {
  if (!isObj(i)) return false
  const nodeOk = int(i.node, 0, MAX_NODES - 1)
  switch (i.type) {
    case 'crash':
    case 'recover':
    case 'forceTimeout':
      return nodeOk
    case 'crashLeader':
    case 'recoverAll':
    case 'heal':
      return true
    case 'partition':
      return Array.isArray(i.groups) && i.groups.length <= MAX_NODES && i.groups.every((g) => int(g, 0, MAX_NODES))
    case 'isolateLeader':
      return int(i.with, 0, MAX_NODES - 1)
    case 'clientWrite':
      return i.count === undefined || int(i.count, 1, 20)
    case 'setNetwork':
      return (i.delayMs === undefined || num(i.delayMs, 0, 5000)) && (i.jitterMs === undefined || num(i.jitterMs, 0, 5000)) && (i.loss === undefined || num(i.loss, 0, 0.5))
    case 'setWriteEvery':
      return num(i.ms, 0, 60_000)
    default:
      return false
  }
}
