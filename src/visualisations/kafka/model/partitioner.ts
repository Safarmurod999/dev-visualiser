import { hashSeed } from '@/engine'

/** Key → partition (Kafka'dagi murmur2 o'rniga soddaroq, lekin barqaror hash). */
export function partitionForKey(key: number, partitions: number): number {
  return hashSeed(`key-${key}`) % partitions
}

/** RF ta replikani broker'lar bo'ylab aylanma joylashtirish; birinchisi leader. */
export function placeReplicas(index: number, brokers: number, replicationFactor: number): number[] {
  const rf = Math.min(replicationFactor, brokers)
  return Array.from({ length: rf }, (_, i) => (index + i) % brokers)
}
