import { groupLag } from './model'
import type { GroupState, KafkaState, PartitionState } from './types'

export { groupLag }

/** Broker diskida egallangan taxminiy hajm (bayt). */
export function brokerDiskBytes(s: KafkaState, brokerId: number): number {
  let total = 0
  for (const p of Object.values(s.partitions)) {
    if (!p.replicas.includes(brokerId) || p.messages.length === 0) continue
    const have = Math.max(0, (p.leo[brokerId] ?? 0) - p.logStartOffset)
    total += (p.bytes * Math.min(have, p.messages.length)) / p.messages.length
  }
  return Math.round(total)
}

export function logEndOffset(p: PartitionState): number {
  return p.logStartOffset + p.messages.length
}

export function totalLag(s: KafkaState, g: GroupState): number {
  return Object.values(groupLag(s, g)).reduce((a, b) => a + b, 0)
}

/** Partition qaysi consumer'ga biriktirilgan (yo'q bo'lsa null). */
export function ownerOf(g: GroupState, partitionId: string): string | null {
  return g.members.find((m) => m.assigned.includes(partitionId))?.id ?? null
}

export function idleConsumers(g: GroupState): string[] {
  return g.phase === 'Stable' ? g.members.filter((m) => m.alive && m.assigned.length === 0).map((m) => m.id) : []
}

export function offlinePartitions(s: KafkaState): string[] {
  return Object.values(s.partitions)
    .filter((p) => p.leader === null)
    .map((p) => p.id)
}

export function underReplicatedPartitions(s: KafkaState): string[] {
  return Object.values(s.partitions)
    .filter((p) => p.leader !== null && p.isr.length < p.replicas.length)
    .map((p) => p.id)
}

/** Oxirgi `window` tick bo'yicha soniyadagi o'rtacha qiymat. */
export function ratePerSecond(s: KafkaState, field: 'produced' | 'consumed', window = 10, tickMs = 100): number {
  const pts = s.history.slice(-window)
  if (pts.length === 0) return 0
  const sum = pts.reduce((a, p) => a + p[field], 0)
  return (sum / pts.length) * (1000 / tickMs)
}
