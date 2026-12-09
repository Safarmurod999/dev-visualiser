/**
 * Kafka simulyatsiyasining tiplari. Vaqt birligi: 1 tick = TICK_MS millisekund.
 * Holat oddiy obyektlardan iborat (dvigatel snapshot'lari uchun structuredClone qilinadi).
 */

export type Acks = 0 | 1 | 'all'
export type KeyMode = 'none' | 'uniform' | 'hot'
export type AssignorName = 'range' | 'roundrobin'

export interface TopicConfig {
  name: string
  partitions: number
  replicationFactor: number
  /** Har partition'da saqlanadigan xabarlar soni (retention, soddalashtirilgan). */
  retentionMessages: number
}

export interface ProducerConfig {
  id: string
  topic: string
  /** Xabar/soniya. */
  rate: number
  /** none: round-robin; uniform: tasodifiy key; hot: bitta key yukning katta qismini oladi. */
  keyMode: KeyMode
  keyCount: number
  /** keyMode = 'hot' bo'lganda 0-key ulushi (0..1). */
  hotKeyRatio: number
  acks: Acks
  /** Bayt. */
  messageSize: number
  /** Javob kutilayotgan xabarlar limiti; oshsa producer bloklanadi (backpressure). */
  maxInFlight: number
}

export interface GroupConfig {
  id: string
  topic: string
  consumers: number
  /** Har bir consumer uchun xabar/soniya. */
  processingRate: number
  assignor: AssignorName
  /** Offset auto-commit oralig'i (tick). */
  commitIntervalTicks: number
  /** Qayta ishlab bo'lmaydigan ("poison") xabarga duch kelganda: crash yoki dead-letter queue'ga yuborish. */
  poisonHandling: 'crash' | 'dlq'
}

export interface KafkaConfig {
  brokers: number
  /** acks=all uchun ISR'dagi minimal replikalar soni. */
  minInsyncReplicas: number
  /** Follower bir tick'da bitta partition'dan nechta xabar ko'chira oladi. */
  replicaFetchRate: number
  /** Follower shuncha tick orqada qolsa ISR'dan chiqariladi (replica.lag.time.max.ms). */
  replicaLagMaxTicks: number
  /** O'lgan consumer shuncha tick'dan keyin guruhdan chiqariladi (session.timeout.ms). */
  sessionTimeoutTicks: number
  /** Muzlagan consumer shuncha tick'dan keyin chiqariladi (max.poll.interval.ms). */
  maxPollIntervalTicks: number
  /** Rebalance davomiyligi; bu vaqtda guruh xabar o'qimaydi (eager protokol). */
  rebalanceTicks: number
  /** acks=all javobi shuncha tick ichida kelmasa xato. */
  requestTimeoutTicks: number
  /** Client ↔ broker tarmoq kechikishi (tick); ack'lar shuncha kechroq keladi. */
  networkLatencyTicks: number
  topics: TopicConfig[]
  producers: ProducerConfig[]
  groups: GroupConfig[]
}

export interface Message {
  offset: number
  /** null = key'siz xabar. */
  key: number | null
  producer: string
  producedAt: number
  size: number
  /** Consumer qayta ishlay olmaydigan xabar. */
  poison?: boolean
}

export interface PartitionState {
  /** `${topic}-${index}` */
  id: string
  topic: string
  index: number
  /** Replikalar joylashgan broker'lar; birinchisi "preferred leader". */
  replicas: number[]
  leader: number | null
  isr: number[]
  /** Partition offline bo'lishidan oldingi oxirgi ISR (toza leader saylovi uchun). */
  lastIsr: number[]
  /** Har replikaning log end offset'i. */
  leo: Record<number, number>
  /** Follower leader'ga oxirgi marta yetib olgan tick. */
  caughtUpAt: Record<number, number>
  logStartOffset: number
  highWatermark: number
  /** Leader logi: logStartOffset..LEO oralig'idagi xabarlar. */
  messages: Message[]
  bytes: number
}

export interface BrokerState {
  id: number
  alive: boolean
  /** Sekin tarmoq/disk: replikatsiya juda sekinlashadi. */
  slow: boolean
}

export interface PendingAck {
  partition: string
  offset: number
  sentAt: number
  /** Tarmoq kechikishi tufayli javob shu tick'dan oldin kelmaydi. */
  readyAt: number
  /** true: acks=all (HW kutiladi), false: acks=1 (faqat tarmoq kechikishi). */
  needsHw: boolean
}

export interface ProducerState {
  config: ProducerConfig
  credit: number
  rr: number
  sent: number
  acked: number
  failed: number
  /** maxInFlight sababli yuborilmay qolgan xabarlar. */
  throttled: number
  pending: PendingAck[]
  blocked: boolean
  lastError: string | null
  /** Trafik portlashi: shu tick'gacha tezlik `burstFactor` marta yuqori. */
  burstUntil: number
  burstFactor: number
  /** Keyingi yuboriladigan xabarlardan nechtasi poison bo'ladi. */
  poisonQueued: number
}

export interface MemberState {
  id: string
  alive: boolean
  frozen: boolean
  /** O'lgan yoki muzlagan payt (timeout hisoblash uchun). */
  troubleSince: number | null
  processingRate: number
  credit: number
  assigned: string[]
  rr: number
  consumed: number
}

export type GroupPhase = 'Stable' | 'Rebalancing' | 'Empty'

export interface GroupState {
  config: GroupConfig
  generation: number
  phase: GroupPhase
  rebalanceEndsAt: number | null
  rebalanceReason: string | null
  members: MemberState[]
  nextMemberId: number
  /** Commit qilingan offset (lag shu bo'yicha hisoblanadi). */
  committed: Record<string, number>
  /** Consumer'ning joriy o'qish pozitsiyasi. */
  position: Record<string, number>
  /** Qayta ishlangan eng katta offset+1 (dublikatlarni aniqlash uchun). */
  processedUpTo: Record<string, number>
  lastCommitAt: number
  consumed: number
  duplicates: number
  /** Retention o'qilmagan xabarlarni o'chirib yuborgani sababli o'tkazib yuborilganlar. */
  skipped: number
  rebalances: number
  /** Dead-letter queue'ga yuborilgan poison xabarlar. */
  deadLettered: number
  /** Poison xabar sababli o'lgan consumer'lar. */
  poisonCrashes: number
}

export interface MetricsPoint {
  tick: number
  produced: number
  consumed: number
  /** Guruh bo'yicha umumiy lag. */
  lag: Record<string, number>
  /** O'rtacha producer ack kechikishi (tick), shu tick'da ack bo'lmasa null. */
  ackLatency: number | null
  /** O'rtacha produce→consume kechikishi (tick). */
  e2eLatency: number | null
}

export interface TickStats {
  /** Shu tick'dagi oqimlar soni (flows kalitlari bilan). */
  flows: Record<string, number>
  produced: number
  consumed: number
  ackLatencySum: number
  ackCount: number
  e2eSum: number
  e2eCount: number
}

export interface KafkaTotals {
  produced: number
  acked: number
  failed: number
  consumed: number
  /** Leader almashganda yo'qolgan (truncate qilingan) xabarlar. */
  lost: number
  /** Retention o'chirgan xabarlar. */
  expired: number
}

export interface KafkaState {
  config: KafkaConfig
  brokers: BrokerState[]
  topics: Record<string, { config: TopicConfig; partitions: string[] }>
  partitions: Record<string, PartitionState>
  producers: Record<string, ProducerState>
  groups: Record<string, GroupState>
  totals: KafkaTotals
  tickStats: TickStats
  /**
   * Oqimlar tezligi (xabar/tick, eksponensial o'rtacha) vizualizatsiya uchun.
   * Kalitlar: `p:<producerId>><partitionId>` va `c:<groupId>:<partitionId>`.
   */
  flows: Record<string, number>
  history: MetricsPoint[]
}

export type KafkaInput =
  | { type: 'setProducer'; id: string; patch: Partial<Omit<ProducerConfig, 'id' | 'topic'>> }
  | { type: 'addProducer'; config: ProducerConfig }
  | { type: 'removeProducer'; id: string }
  | {
      type: 'setGroup'
      id: string
      patch: Partial<Pick<GroupConfig, 'processingRate' | 'assignor' | 'commitIntervalTicks' | 'poisonHandling'>>
    }
  /** Trafik portlashi: `durationTicks` davomida tezlik `factor` marta oshadi. */
  | { type: 'burst'; producerId: string; factor: number; durationTicks: number }
  /** Keyingi `count` ta xabar poison bo'ladi. */
  | { type: 'injectPoison'; producerId: string; count?: number }
  | { type: 'addConsumer'; groupId: string; processingRate?: number }
  /** Toza chiqish: offset commit + darhol rebalance. */
  | { type: 'removeConsumer'; groupId: string; memberId?: string }
  /** Crash: commit yo'q, session timeout'dan keyin rebalance. */
  | { type: 'killConsumer'; groupId: string; memberId: string }
  | { type: 'freezeConsumer'; groupId: string; memberId: string; frozen: boolean }
  | { type: 'killBroker'; brokerId: number }
  | { type: 'restartBroker'; brokerId: number }
  | { type: 'setBrokerSlow'; brokerId: number; slow: boolean }
  | { type: 'addPartitions'; topic: string; count: number }
  | { type: 'setTopic'; topic: string; patch: Partial<Pick<TopicConfig, 'retentionMessages'>> }
  | { type: 'setCluster'; patch: Partial<Pick<KafkaConfig, ClusterSetting>> }

/** Simulyatsiya davomida o'zgartirish mumkin bo'lgan klaster sozlamalari. */
export type ClusterSetting =
  | 'minInsyncReplicas'
  | 'replicaFetchRate'
  | 'replicaLagMaxTicks'
  | 'sessionTimeoutTicks'
  | 'maxPollIntervalTicks'
  | 'rebalanceTicks'
  | 'networkLatencyTicks'
