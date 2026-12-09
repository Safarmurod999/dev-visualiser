export type Selection =
  | { kind: 'producer'; id: string }
  | { kind: 'partition'; id: string }
  | { kind: 'broker'; id: number }
  | { kind: 'group'; id: string }
  | { kind: 'member'; groupId: string; id: string }
  | null

export type SelectFn = (s: Selection) => void

export function isSelected(sel: Selection, other: NonNullable<Selection>): boolean {
  if (!sel || sel.kind !== other.kind) return false
  if (sel.kind === 'member' && other.kind === 'member') return sel.groupId === other.groupId && sel.id === other.id
  return (sel as { id: unknown }).id === (other as { id: unknown }).id
}
