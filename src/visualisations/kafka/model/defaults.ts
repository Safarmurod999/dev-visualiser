import type { GroupConfig, KafkaConfig, ProducerConfig } from './types'

/** 1 tick necha millisekund. */
export const TICK_MS = 100

/** Soniyadagi tezlikni bir tick'dagi miqdorga aylantiradi. */
export const perTick = (perSecond: number) => (perSecond * TICK_MS) / 1000

export const HISTORY_LENGTH = 600

export function producerDefaults(id: string, topic: string, over: Partial<ProducerConfig> = {}): ProducerConfig {
  return {
    id,
    topic,
    rate: 50,
    keyMode: 'uniform',
    keyCount: 100,
    hotKeyRatio: 0.8,
    acks: 'all',
    messageSize: 1024,
    maxInFlight: 500,
    ...over,
  }
}

export function groupDefaults(id: string, topic: string, over: Partial<GroupConfig> = {}): GroupConfig {
  return {
    id,
    topic,
    consumers: 3,
    processingRate: 25,
    assignor: 'range',
    commitIntervalTicks: 10,
    poisonHandling: 'crash',
    ...over,
  }
}

export const DEFAULT_KAFKA_CONFIG: KafkaConfig = {
  brokers: 3,
  minInsyncReplicas: 2,
  replicaFetchRate: 50,
  replicaLagMaxTicks: 100,
  sessionTimeoutTicks: 100,
  maxPollIntervalTicks: 300,
  rebalanceTicks: 30,
  requestTimeoutTicks: 300,
  networkLatencyTicks: 0,
  topics: [{ name: 'orders', partitions: 6, replicationFactor: 3, retentionMessages: 2000 }],
  producers: [producerDefaults('producer-1', 'orders')],
  groups: [groupDefaults('billing', 'orders')],
}
