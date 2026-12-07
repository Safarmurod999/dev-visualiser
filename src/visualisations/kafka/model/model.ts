import type { SimContext, SimulationModel } from '@/engine'
import { assign } from './assignors'
import { HISTORY_LENGTH, perTick } from './defaults'
import { partitionForKey, placeReplicas } from './partitioner'
import type {
  GroupConfig,
  GroupState,
  KafkaConfig,
  KafkaInput,
  KafkaState,
  MemberState,
  PartitionState,
  ProducerConfig,
  ProducerState,
  TopicConfig,
} from './types'

/**
 * Kafka klasterining soddalashtirilgan, lekin xatti-harakati to'g'ri modeli.
 *
 * Bir tick tartibi:
 *   1. replikatsiya (follower'lar leader'dan oladi), ISR va high watermark
 *   2. producer'larning kutilayotgan ack'lari (acks=all)
 *   3. producer'lar yangi xabar yuboradi
 *   4. retention
 *   5. consumer group'lar: timeout'lar, rebalance, o'qish, commit
 *   6. metrikalar
 */
export const kafkaModel: SimulationModel<KafkaState, KafkaConfig, KafkaInput> = {
  id: 'kafka',

  init: (config) => {
    const state: KafkaState = {
      config,
      brokers: Array.from({ length: config.brokers }, (_, id) => ({ id, alive: true, slow: false })),
      topics: {},
      partitions: {},
      producers: {},
      groups: {},
      totals: { produced: 0, acked: 0, failed: 0, consumed: 0, lost: 0, expired: 0 },
      tickStats: emptyTickStats(),
      flows: {},
      history: [],
    }
    for (const t of config.topics) createTopic(state, t)
    for (const p of config.producers) state.producers[p.id] = createProducer(p)
    for (const g of config.groups) {
      const group = createGroup(state, g)
      state.groups[g.id] = group
      finishRebalance(state, group, 0)
      group.generation = 1
      group.rebalances = 0
    }
    return state
  },

  onTick: (s, ctx) => {
    s.tickStats = emptyTickStats()
    replicate(s, ctx)
    resolveAcks(s, ctx)
    for (const p of Object.values(s.producers)) produce(s, p, ctx)
    applyRetention(s)
    for (const g of Object.values(s.groups)) runGroup(s, g, ctx)
    recordMetrics(s, ctx)
  },

  handleInput: (s, input, ctx) => {
    switch (input.type) {
      case 'setProducer': {
        const p = s.producers[input.id]
        if (!p) return
        Object.assign(p.config, input.patch)
        ctx.log(`${p.config.id}: ${describePatch(input.patch)}`)
        return
      }
      case 'addProducer':
        if (s.producers[input.config.id] || !s.topics[input.config.topic]) return
        s.producers[input.config.id] = createProducer(input.config)
        ctx.log(`Producer qo‘shildi: ${input.config.id} → ${input.config.topic}`)
        return
      case 'removeProducer':
        if (!s.producers[input.id]) return
        delete s.producers[input.id]
        ctx.log(`Producer o‘chirildi: ${input.id}`)
        return
      case 'setGroup': {
        const g = s.groups[input.id]
        if (!g) return
        const assignorChanged = input.patch.assignor && input.patch.assignor !== g.config.assignor
        Object.assign(g.config, input.patch)
        if (input.patch.processingRate !== undefined) {
          for (const m of g.members) m.processingRate = input.patch.processingRate
        }
        ctx.log(`${g.config.id}: ${describePatch(input.patch)}`)
        if (assignorChanged) startRebalance(s, g, ctx, `assignor → ${g.config.assignor}`, true)
        return
      }
      case 'addConsumer': {
        const g = s.groups[input.groupId]
        if (!g) return
        const m = createMember(g, input.processingRate ?? g.config.processingRate)
        g.members.push(m)
        ctx.log(`${g.config.id}: ${m.id} guruhga qo‘shildi`)
        startRebalance(s, g, ctx, `${m.id} qo‘shildi`, true)
        return
      }
      case 'removeConsumer': {
        const g = s.groups[input.groupId]
        if (!g || g.members.length === 0) return
        const m = input.memberId ? g.members.find((x) => x.id === input.memberId) : g.members[g.members.length - 1]
        if (!m) return
        commitAll(g, ctx)
        g.members = g.members.filter((x) => x !== m)
        ctx.log(`${g.config.id}: ${m.id} guruhdan chiqdi (offset commit qilindi)`)
        startRebalance(s, g, ctx, `${m.id} chiqdi`, false)
        return
      }
      case 'killConsumer': {
        const m = findMember(s, input.groupId, input.memberId)
        if (!m || !m.alive) return
        m.alive = false
        m.troubleSince = ctx.tick
        ctx.log(`${m.id} to‘satdan o‘ldi: commit qilinmagan offset’lar qayta o‘qiladi`, 'error')
        return
      }
      case 'freezeConsumer': {
        const m = findMember(s, input.groupId, input.memberId)
        if (!m || !m.alive || m.frozen === input.frozen) return
        m.frozen = input.frozen
        m.troubleSince = input.frozen ? ctx.tick : null
        ctx.log(input.frozen ? `${m.id} muzladi (poll qilmayapti)` : `${m.id} qayta ishlay boshladi`, input.frozen ? 'warn' : 'info')
        return
      }
      case 'burst': {
        const p = s.producers[input.producerId]
        if (!p) return
        p.burstFactor = Math.max(1, input.factor)
        p.burstUntil = ctx.tick + input.durationTicks
        ctx.log(`${p.config.id}: trafik portlashi ×${p.burstFactor} (${input.durationTicks} tick)`, 'warn')
        return
      }
      case 'injectPoison': {
        const p = s.producers[input.producerId]
        if (!p) return
        p.poisonQueued += input.count ?? 1
        return
      }
      case 'killBroker':
        killBroker(s, input.brokerId, ctx)
        return
      case 'restartBroker':
        restartBroker(s, input.brokerId, ctx)
        return
      case 'setBrokerSlow': {
        const b = s.brokers[input.brokerId]
        if (!b) return
        b.slow = input.slow
        ctx.log(input.slow ? `Broker ${b.id} sekinlashdi (tarmoq/disk)` : `Broker ${b.id} normal holatga qaytdi`, input.slow ? 'warn' : 'info')
        return
      }
      case 'setTopic': {
        const topic = s.topics[input.topic]
        if (!topic) return
        Object.assign(topic.config, input.patch)
        ctx.log(`${input.topic}: ${describePatch(input.patch)}`)
        return
      }
      case 'setCluster':
        Object.assign(s.config, input.patch)
        ctx.log(`Klaster: ${describePatch(input.patch)}`)
        return
      case 'addPartitions': {
        const topic = s.topics[input.topic]
        if (!topic || input.count <= 0) return
        const from = topic.config.partitions
        topic.config.partitions += input.count
        for (let i = from; i < topic.config.partitions; i++) createPartition(s, topic.config, i)
        ctx.log(`${input.topic}: partition’lar ${from} → ${topic.config.partitions} (key → partition moslik o‘zgardi!)`, 'warn')
        for (const g of Object.values(s.groups)) {
          if (g.config.topic === input.topic) startRebalance(s, g, ctx, 'yangi partition’lar', true)
        }
        return
      }
    }
  },
}

// ---------------------------------------------------------------- yaratish

function emptyTickStats() {
  return { flows: {}, produced: 0, consumed: 0, ackLatencySum: 0, ackCount: 0, e2eSum: 0, e2eCount: 0 }
}

function createTopic(s: KafkaState, config: TopicConfig) {
  s.topics[config.name] = { config: { ...config }, partitions: [] }
  for (let i = 0; i < config.partitions; i++) createPartition(s, config, i)
}

function createPartition(s: KafkaState, topic: TopicConfig, index: number) {
  const replicas = placeReplicas(index, s.brokers.length, topic.replicationFactor)
  const alive = replicas.filter((b) => s.brokers[b].alive)
  const p: PartitionState = {
    id: `${topic.name}-${index}`,
    topic: topic.name,
    index,
    replicas,
    leader: alive[0] ?? null,
    isr: alive,
    lastIsr: [...replicas],
    leo: Object.fromEntries(replicas.map((b) => [b, 0])),
    caughtUpAt: Object.fromEntries(replicas.map((b) => [b, 0])),
    logStartOffset: 0,
    highWatermark: 0,
    messages: [],
    bytes: 0,
  }
  s.partitions[p.id] = p
  s.topics[topic.name].partitions.push(p.id)
}

function createProducer(config: ProducerConfig): ProducerState {
  return {
    config: { ...config },
    credit: 0,
    rr: 0,
    sent: 0,
    acked: 0,
    failed: 0,
    throttled: 0,
    pending: [],
    blocked: false,
    lastError: null,
    burstUntil: 0,
    burstFactor: 1,
    poisonQueued: 0,
  }
}

function createGroup(_s: KafkaState, config: GroupConfig): GroupState {
  const g: GroupState = {
    config: { ...config },
    generation: 0,
    phase: 'Empty',
    rebalanceEndsAt: null,
    rebalanceReason: null,
    members: [],
    nextMemberId: 1,
    committed: {},
    position: {},
    processedUpTo: {},
    lastCommitAt: 0,
    consumed: 0,
    duplicates: 0,
    skipped: 0,
    rebalances: 0,
    deadLettered: 0,
    poisonCrashes: 0,
  }
  for (let i = 0; i < config.consumers; i++) g.members.push(createMember(g, config.processingRate))
  return g
}

function createMember(g: GroupState, processingRate: number): MemberState {
  return {
    id: `${g.config.id}-c${g.nextMemberId++}`,
    alive: true,
    frozen: false,
    troubleSince: null,
    processingRate,
    credit: 0,
    assigned: [],
    rr: 0,
    consumed: 0,
  }
}

function findMember(s: KafkaState, groupId: string, memberId: string) {
  return s.groups[groupId]?.members.find((m) => m.id === memberId)
}

function describePatch(patch: object): string {
  return Object.entries(patch)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ')
}

// ---------------------------------------------------------------- replikatsiya

function replicate(s: KafkaState, ctx: SimContext) {
  for (const p of Object.values(s.partitions)) {
    if (p.leader === null) continue
    const leaderLeo = p.leo[p.leader]
    p.caughtUpAt[p.leader] = ctx.tick

    for (const r of p.replicas) {
      if (r === p.leader) continue
      const broker = s.brokers[r]
      if (!broker.alive) continue
      const leaderSlow = s.brokers[p.leader].slow
      const rate = broker.slow || leaderSlow ? Math.max(1, Math.floor(s.config.replicaFetchRate / 20)) : s.config.replicaFetchRate
      p.leo[r] = Math.min(leaderLeo, p.leo[r] + rate)
      if (p.leo[r] >= leaderLeo) p.caughtUpAt[r] = ctx.tick

      const inIsr = p.isr.includes(r)
      if (inIsr && ctx.tick - p.caughtUpAt[r] > s.config.replicaLagMaxTicks) {
        p.isr = p.isr.filter((b) => b !== r)
        ctx.log(`${p.id}: broker ${r} ISR’dan chiqdi (orqada qoldi), ISR=[${p.isr}]`, 'warn')
      } else if (!inIsr && p.leo[r] >= p.highWatermark && p.leo[r] >= leaderLeo) {
        p.isr = [...p.isr, r].sort((a, b) => a - b)
        ctx.log(`${p.id}: broker ${r} ISR’ga qaytdi, ISR=[${p.isr}]`)
      }
    }
    updateHighWatermark(p)
  }
}

function updateHighWatermark(p: PartitionState) {
  if (p.leader === null) return
  const hw = Math.min(...p.isr.map((b) => p.leo[b]))
  if (hw > p.highWatermark) p.highWatermark = hw
}

// ---------------------------------------------------------------- producer

function resolveAcks(s: KafkaState, ctx: SimContext) {
  for (const prod of Object.values(s.producers)) {
    if (prod.pending.length === 0) continue
    const still = []
    for (const req of prod.pending) {
      const p = s.partitions[req.partition]
      const ready = ctx.tick >= req.readyAt
      const durable = !req.needsHw || (p !== undefined && p.leader !== null && p.highWatermark > req.offset)
      if (p && ready && durable) {
        ack(s, prod, ctx.tick - req.sentAt)
      } else if (!p || ctx.tick - req.sentAt > s.config.requestTimeoutTicks) {
        fail(s, prod, 'request timeout')
      } else {
        still.push(req)
      }
    }
    prod.pending = still
  }
}

function ack(s: KafkaState, prod: ProducerState, latency: number) {
  prod.acked++
  s.totals.acked++
  s.tickStats.ackLatencySum += latency
  s.tickStats.ackCount++
}

function fail(s: KafkaState, prod: ProducerState, reason: string) {
  prod.failed++
  prod.lastError = reason
  s.totals.failed++
}

function choosePartition(prod: ProducerState, partitions: number, ctx: SimContext): { key: number | null; index: number } {
  const c = prod.config
  if (c.keyMode === 'none') return { key: null, index: prod.rr++ % partitions }
  const key =
    c.keyMode === 'hot' && ctx.rng.chance(c.hotKeyRatio) ? 0 : ctx.rng.int(0, Math.max(0, c.keyCount - 1))
  return { key, index: partitionForKey(key, partitions) }
}

function produce(s: KafkaState, prod: ProducerState, ctx: SimContext) {
  const topic = s.topics[prod.config.topic]
  if (!topic) return
  const factor = ctx.tick < prod.burstUntil ? prod.burstFactor : 1
  prod.credit += perTick(prod.config.rate * factor)
  const n = Math.floor(prod.credit)
  prod.credit -= n
  const wasBlocked = prod.blocked
  prod.blocked = false

  for (let i = 0; i < n; i++) {
    if (prod.pending.length >= prod.config.maxInFlight) {
      prod.blocked = true
      prod.throttled += n - i
      break
    }
    const { key, index } = choosePartition(prod, topic.partitions.length, ctx)
    const p = s.partitions[topic.partitions[index]]
    prod.sent++

    if (p.leader === null) {
      fail(s, prod, `${p.id} offline (leader yo‘q)`)
      continue
    }
    if (prod.config.acks === 'all' && p.isr.length < s.config.minInsyncReplicas) {
      fail(s, prod, `NotEnoughReplicas: ${p.id} ISR=${p.isr.length} < min.insync=${s.config.minInsyncReplicas}`)
      continue
    }

    const offset = p.leo[p.leader]
    const poison = prod.poisonQueued > 0
    if (poison) {
      prod.poisonQueued--
      ctx.log(`${prod.config.id}: poison xabar ${p.id}@${offset} ga yozildi`, 'warn')
    }
    p.messages.push({
      offset,
      key,
      producer: prod.config.id,
      producedAt: ctx.tick,
      size: prod.config.messageSize,
      ...(poison ? { poison: true } : {}),
    })
    p.leo[p.leader] = offset + 1
    p.bytes += prod.config.messageSize
    if (p.isr.length === 1) updateHighWatermark(p)
    s.totals.produced++
    s.tickStats.produced++
    bumpFlow(s, `p:${prod.config.id}>${p.id}`)

    const latency = s.config.networkLatencyTicks
    if (prod.config.acks === 0) ack(s, prod, 0)
    else if (prod.config.acks === 1 && latency === 0) ack(s, prod, 1)
    else {
      prod.pending.push({
        partition: p.id,
        offset,
        sentAt: ctx.tick,
        readyAt: ctx.tick + 1 + 2 * latency,
        needsHw: prod.config.acks === 'all',
      })
    }
  }

  if (prod.blocked && !wasBlocked) {
    ctx.log(`${prod.config.id} bloklandi: ${prod.pending.length} ta javob kutilmoqda (max.in.flight)`, 'warn')
  }
}

// ---------------------------------------------------------------- retention

function applyRetention(s: KafkaState) {
  for (const p of Object.values(s.partitions)) {
    const limit = s.topics[p.topic].config.retentionMessages
    const excess = p.messages.length - limit
    if (excess <= 0) continue
    const removed = p.messages.splice(0, excess)
    for (const m of removed) p.bytes -= m.size
    p.logStartOffset += excess
    s.totals.expired += excess
  }
}

// ---------------------------------------------------------------- broker'lar

function killBroker(s: KafkaState, brokerId: number, ctx: SimContext) {
  const b = s.brokers[brokerId]
  if (!b || !b.alive) return
  b.alive = false
  ctx.log(`Broker ${brokerId} yiqildi!`, 'error')

  for (const p of Object.values(s.partitions)) {
    if (!p.replicas.includes(brokerId)) continue
    const wasLeader = p.leader === brokerId
    if (p.isr.includes(brokerId) && p.isr.length > 1) p.isr = p.isr.filter((x) => x !== brokerId)
    if (!wasLeader) continue

    const candidate = p.replicas.find((r) => r !== brokerId && s.brokers[r].alive && p.isr.includes(r))
    if (candidate === undefined) {
      p.lastIsr = [...p.isr]
      p.leader = null
      p.isr = []
      ctx.log(`${p.id} OFFLINE: ISR’da tirik replika qolmadi`, 'error')
      continue
    }
    p.isr = p.isr.filter((x) => x !== brokerId)
    becomeLeader(s, p, candidate, ctx)
  }
}

function restartBroker(s: KafkaState, brokerId: number, ctx: SimContext) {
  const b = s.brokers[brokerId]
  if (!b || b.alive) return
  b.alive = true
  ctx.log(`Broker ${brokerId} qayta ishga tushdi`)

  for (const p of Object.values(s.partitions)) {
    if (!p.replicas.includes(brokerId)) continue
    if (p.leader === null) {
      if (p.lastIsr.includes(brokerId)) {
        p.isr = [brokerId]
        becomeLeader(s, p, brokerId, ctx)
      }
      continue
    }
    // Follower: HW'dan keyingi tasdiqlanmagan qismini kesib tashlaydi va leader'dan qayta oladi
    p.leo[brokerId] = Math.min(p.leo[brokerId], p.highWatermark)
    p.caughtUpAt[brokerId] = ctx.tick
  }
}

/** Yangi leader: uning LEO'sidan keyingi xabarlar (faqat eski leader'da bo'lgan) yo'qoladi. */
function becomeLeader(s: KafkaState, p: PartitionState, leader: number, ctx: SimContext) {
  const newLeo = p.leo[leader]
  const oldLeo = p.logStartOffset + p.messages.length
  p.leader = leader
  if (!p.isr.includes(leader)) p.isr = [...p.isr, leader].sort((a, b) => a - b)
  p.caughtUpAt[leader] = ctx.tick
  if (newLeo < oldLeo) {
    const lost = oldLeo - newLeo
    const keep = Math.max(0, newLeo - p.logStartOffset)
    for (const m of p.messages.splice(keep)) p.bytes -= m.size
    if (newLeo < p.logStartOffset) p.logStartOffset = newLeo
    s.totals.lost += lost
    // Shu xabarlarni kutayotgan acks=all producer'lar xato oladi
    for (const prod of Object.values(s.producers)) {
      const before = prod.pending.length
      prod.pending = prod.pending.filter((r) => r.partition !== p.id || r.offset < newLeo)
      for (let i = prod.pending.length; i < before; i++) fail(s, prod, `${p.id}: leader almashdi, xabar yo‘qoldi`)
    }
    ctx.log(`${p.id}: ${lost} ta xabar yo‘qoldi (yangi leader ularni olmagan edi)`, 'error')
  }
  for (const r of p.replicas) if (p.leo[r] > newLeo) p.leo[r] = newLeo
  if (p.highWatermark > newLeo) p.highWatermark = newLeo
  ctx.log(`${p.id}: yangi leader → broker ${leader}`, 'warn')
}

// ---------------------------------------------------------------- consumer group'lar

function commitAll(g: GroupState, ctx: SimContext) {
  for (const [pid, pos] of Object.entries(g.position)) g.committed[pid] = pos
  g.lastCommitAt = ctx.tick
}

function startRebalance(s: KafkaState, g: GroupState, ctx: SimContext, reason: string, commitFirst: boolean) {
  if (commitFirst) commitAll(g, ctx)
  for (const m of g.members) m.assigned = []
  g.position = {}
  g.phase = 'Rebalancing'
  g.rebalanceEndsAt = ctx.tick + s.config.rebalanceTicks
  g.rebalanceReason = reason
  g.rebalances++
  ctx.log(`${g.config.id}: REBALANCE boshlandi (${reason}), guruh to‘xtadi`, 'warn')
}

function finishRebalance(s: KafkaState, g: GroupState, tick: number) {
  const members = g.members.filter((m) => m.alive)
  const partitions = s.topics[g.config.topic]?.partitions ?? []
  const plan = assign(g.config.assignor, members.map((m) => m.id), partitions)
  for (const m of g.members) {
    m.assigned = plan[m.id] ?? []
    m.rr = 0
    m.credit = 0
  }
  g.position = {}
  for (const pid of partitions) {
    const p = s.partitions[pid]
    const committed = g.committed[pid] ?? p.logStartOffset
    g.position[pid] = Math.max(committed, p.logStartOffset)
  }
  g.generation++
  g.phase = members.length > 0 ? 'Stable' : 'Empty'
  g.rebalanceEndsAt = null
  g.rebalanceReason = null
  g.lastCommitAt = tick
}

function runGroup(s: KafkaState, g: GroupState, ctx: SimContext) {
  // O'lgan / muzlagan a'zolarni timeout'dan keyin chiqarish
  for (const m of [...g.members]) {
    if (m.troubleSince === null) continue
    const limit = m.alive ? s.config.maxPollIntervalTicks : s.config.sessionTimeoutTicks
    if (ctx.tick - m.troubleSince >= limit) {
      g.members = g.members.filter((x) => x !== m)
      ctx.log(
        m.alive
          ? `${m.id} max.poll.interval oshdi, guruhdan chiqarildi`
          : `${m.id} heartbeat yo‘q (session timeout), guruhdan chiqarildi`,
        'warn',
      )
      startRebalance(s, g, ctx, `${m.id} timeout`, false)
    }
  }

  if (g.phase === 'Rebalancing') {
    if (g.rebalanceEndsAt !== null && ctx.tick >= g.rebalanceEndsAt) {
      finishRebalance(s, g, ctx.tick)
      const idle = g.members.filter((m) => m.alive && m.assigned.length === 0).length
      ctx.log(`${g.config.id}: rebalance tugadi, generation ${g.generation}`)
      if (idle > 0) ctx.log(`${g.config.id}: ${idle} ta consumer bo‘sh turibdi (partition’dan ko‘p)`, 'warn')
    }
    return
  }
  if (g.phase !== 'Stable') return

  for (const m of g.members) {
    if (!m.alive || m.frozen || m.assigned.length === 0) continue
    const budget = perTick(m.processingRate)
    m.credit = Math.min(m.credit + budget, budget + 1)
    while (m.credit >= 1) {
      if (!consumeOne(s, g, m, ctx)) break
      m.credit -= 1
    }
  }

  if (ctx.tick - g.lastCommitAt >= g.config.commitIntervalTicks) {
    for (const m of g.members) {
      if (!m.alive || m.frozen) continue
      for (const pid of m.assigned) g.committed[pid] = g.position[pid]
    }
    g.lastCommitAt = ctx.tick
  }
}

/** Navbatdagi partition'dan bitta xabar o'qiydi. O'qishga hech narsa bo'lmasa false. */
function consumeOne(s: KafkaState, g: GroupState, m: MemberState, ctx: SimContext): boolean {
  for (let k = 0; k < m.assigned.length; k++) {
    const pid = m.assigned[(m.rr + k) % m.assigned.length]
    const p = s.partitions[pid]
    if (p.leader === null) continue
    let pos = g.position[pid] ?? p.logStartOffset
    if (pos < p.logStartOffset) {
      const missed = p.logStartOffset - pos
      g.skipped += missed
      ctx.log(`${g.config.id}/${pid}: ${missed} ta o‘qilmagan xabarni retention o‘chirib yubordi!`, 'error')
      pos = p.logStartOffset
    }
    if (pos >= p.highWatermark) {
      g.position[pid] = pos
      continue
    }
    const msg = p.messages[pos - p.logStartOffset]
    if (msg?.poison) {
      if (g.config.poisonHandling === 'crash') {
        m.alive = false
        m.troubleSince = ctx.tick
        g.poisonCrashes++
        ctx.log(`${m.id} ${pid}@${pos} poison xabarda yiqildi! (offset commit qilinmagan)`, 'error')
        return false
      }
      g.deadLettered++
      ctx.log(`${g.config.id}: ${pid}@${pos} poison xabar DLQ’ga yuborildi`, 'warn')
    }
    g.position[pid] = pos + 1
    if (pos < (g.processedUpTo[pid] ?? 0)) g.duplicates++
    else g.processedUpTo[pid] = pos + 1
    m.consumed++
    g.consumed++
    s.totals.consumed++
    s.tickStats.consumed++
    bumpFlow(s, `c:${g.config.id}:${pid}`)
    if (msg) {
      s.tickStats.e2eSum += ctx.tick - msg.producedAt
      s.tickStats.e2eCount++
    }
    m.rr = (m.rr + k + 1) % m.assigned.length
    return true
  }
  return false
}

// ---------------------------------------------------------------- metrikalar

export function groupLag(s: KafkaState, g: GroupState): Record<string, number> {
  const out: Record<string, number> = {}
  for (const pid of s.topics[g.config.topic]?.partitions ?? []) {
    const p = s.partitions[pid]
    const committed = Math.max(g.committed[pid] ?? p.logStartOffset, p.logStartOffset)
    out[pid] = Math.max(0, p.highWatermark - committed)
  }
  return out
}

function bumpFlow(s: KafkaState, key: string) {
  s.tickStats.flows[key] = (s.tickStats.flows[key] ?? 0) + 1
}

const FLOW_SMOOTHING = 0.15

function updateFlows(s: KafkaState) {
  const keys = new Set([...Object.keys(s.flows), ...Object.keys(s.tickStats.flows)])
  for (const k of keys) {
    const v = (s.flows[k] ?? 0) * (1 - FLOW_SMOOTHING) + (s.tickStats.flows[k] ?? 0) * FLOW_SMOOTHING
    if (v < 0.001) delete s.flows[k]
    else s.flows[k] = v
  }
}

function recordMetrics(s: KafkaState, ctx: SimContext) {
  updateFlows(s)
  const t = s.tickStats
  const lag: Record<string, number> = {}
  for (const g of Object.values(s.groups)) {
    lag[g.config.id] = Object.values(groupLag(s, g)).reduce((a, b) => a + b, 0)
  }
  s.history.push({
    tick: ctx.tick,
    produced: t.produced,
    consumed: t.consumed,
    lag,
    ackLatency: t.ackCount ? t.ackLatencySum / t.ackCount : null,
    e2eLatency: t.e2eCount ? t.e2eSum / t.e2eCount : null,
  })
  if (s.history.length > HISTORY_LENGTH) s.history.shift()
}
