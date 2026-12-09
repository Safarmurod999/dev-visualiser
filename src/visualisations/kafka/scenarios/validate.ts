import { parseScenario, type Scenario } from '@/engine'
import type { KafkaConfig, KafkaInput } from '../model'

export type KafkaScenario = Scenario<KafkaConfig, KafkaInput>

const INPUT_TYPES: ReadonlySet<string> = new Set<KafkaInput['type']>([
  'setProducer',
  'addProducer',
  'removeProducer',
  'setGroup',
  'addConsumer',
  'removeConsumer',
  'killConsumer',
  'freezeConsumer',
  'killBroker',
  'restartBroker',
  'setBrokerSlow',
  'addPartitions',
  'setTopic',
  'setCluster',
  'burst',
  'injectPoison',
])

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isInt = (v: unknown, min = 0, max = 1e6) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max

export function isKafkaConfig(c: unknown): c is KafkaConfig {
  if (!isObj(c)) return false
  if (!isInt(c.brokers, 1, 9) || !isInt(c.minInsyncReplicas, 1, 9)) return false
  if (!Array.isArray(c.topics) || c.topics.length === 0) return false
  const topicsOk = c.topics.every(
    (t) => isObj(t) && typeof t.name === 'string' && isInt(t.partitions, 1, 64) && isInt(t.replicationFactor, 1, 9) && isInt(t.retentionMessages, 1, 1e6),
  )
  const names = new Set((c.topics as { name: string }[]).map((t) => t.name))
  const producersOk =
    Array.isArray(c.producers) &&
    c.producers.every((p) => isObj(p) && typeof p.id === 'string' && names.has(p.topic as string) && typeof p.rate === 'number' && p.rate >= 0 && p.rate <= 10000)
  const groupsOk =
    Array.isArray(c.groups) &&
    c.groups.every((g) => isObj(g) && typeof g.id === 'string' && names.has(g.topic as string) && isInt(g.consumers, 0, 64))
  const numbers = ['replicaFetchRate', 'replicaLagMaxTicks', 'sessionTimeoutTicks', 'maxPollIntervalTicks', 'rebalanceTicks', 'requestTimeoutTicks']
  return topicsOk && producersOk && groupsOk && numbers.every((k) => isInt(c[k], 0, 1e6))
}

export function isKafkaInput(i: unknown): i is KafkaInput {
  return isObj(i) && typeof i.type === 'string' && INPUT_TYPES.has(i.type)
}

/** Eski/qisman config'larni joriy standart qiymatlar bilan to'ldiradi. */
export function parseKafkaScenario(raw: unknown, defaults: KafkaConfig): KafkaScenario {
  const parsed = parseScenario<KafkaConfig, KafkaInput>(raw, {
    model: 'kafka',
    validateConfig: isKafkaConfig,
    validateInput: isKafkaInput,
  })
  return { ...parsed, config: { ...defaults, ...parsed.config } }
}
