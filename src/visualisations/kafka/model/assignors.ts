import type { AssignorName } from './types'

/**
 * Partition'larni a'zolarga taqsimlash. Natija: memberId → partition id'lar.
 * Partition'dan ko'p a'zo bo'lsa, ortiqchalari bo'sh qoladi.
 */
export function assign(
  assignor: AssignorName,
  members: readonly string[],
  partitions: readonly string[],
): Record<string, string[]> {
  const result: Record<string, string[]> = Object.fromEntries(members.map((m) => [m, []]))
  if (members.length === 0) return result
  const sortedMembers = [...members].sort()

  if (assignor === 'range') {
    const per = Math.floor(partitions.length / sortedMembers.length)
    const extra = partitions.length % sortedMembers.length
    let p = 0
    sortedMembers.forEach((m, i) => {
      const n = per + (i < extra ? 1 : 0)
      result[m] = partitions.slice(p, p + n)
      p += n
    })
  } else {
    partitions.forEach((pid, i) => result[sortedMembers[i % sortedMembers.length]].push(pid))
  }
  return result
}
