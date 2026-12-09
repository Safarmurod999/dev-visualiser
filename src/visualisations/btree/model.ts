import type { SimulationModel } from '@/engine'
import { createTree, insert, range, remove, search, type BTree, type Split } from './btree'

/**
 * Chekli model: config'dagi amallar ro'yxati (insert/search/range/delete) tick'ma-tick bajariladi.
 * Har tick — bitta amal; natija (yo'l, bo'linishlar, o'qilgan sahifalar) tarixga yoziladi.
 */

export type BtOp = { kind: 'insert'; key: number } | { kind: 'search'; key: number } | { kind: 'delete'; key: number } | { kind: 'range'; from: number; to: number }

export interface BtConfig {
  order: number
  ops: BtOp[]
  /** Planner paneli uchun boshlang'ich qiymatlar. */
  planner: { rows: number; selectivity: number; correlation: number }
}

export interface OpResult {
  op: BtOp
  path: number[]
  /** Diapazonda zanjir bo'ylab o'qilgan barglar (yo'ldagi bargdan tashqari ham). */
  leaves: number[]
  found: boolean
  keys: number[]
  splits: Split[]
  newRoot: boolean
  duplicate: boolean
  removedNodes: number[]
  pagesRead: number
}

export interface BtState {
  config: BtConfig
  tree: BTree
  executed: number
  results: OpResult[]
  done: boolean
}

export const MAX_OPS = 400
export const MAX_KEY = 9999

export function applyOp(tree: BTree, op: BtOp): OpResult {
  const base = { op, leaves: [] as number[], found: false, keys: [] as number[], splits: [] as Split[], newRoot: false, duplicate: false, removedNodes: [] as number[] }
  switch (op.kind) {
    case 'insert': {
      const r = insert(tree, op.key)
      return { ...base, path: r.path, splits: r.splits, newRoot: r.newRoot, duplicate: r.duplicate, found: r.duplicate, pagesRead: r.path.length }
    }
    case 'search': {
      const r = search(tree, op.key)
      return { ...base, path: r.path, found: r.found, keys: r.found ? [op.key] : [], pagesRead: r.path.length }
    }
    case 'delete': {
      const r = remove(tree, op.key)
      return { ...base, path: r.path, found: r.found, removedNodes: r.removedNodes, pagesRead: r.path.length }
    }
    case 'range': {
      const lo = Math.min(op.from, op.to)
      const hi = Math.max(op.from, op.to)
      const r = range(tree, lo, hi)
      return { ...base, path: r.path, leaves: r.leaves, keys: r.keys, found: r.keys.length > 0, pagesRead: r.path.length + r.leaves.length - 1 }
    }
  }
}

export const btModel: SimulationModel<BtState, BtConfig> = {
  id: 'btree',
  init: (config) => {
    const cfg = structuredClone(config)
    return { config: cfg, tree: createTree(cfg.order), executed: 0, results: [], done: cfg.ops.length === 0 }
  },
  onTick: (s) => {
    if (s.done) return
    const op = s.config.ops[s.executed]
    s.results.push(applyOp(s.tree, op))
    s.executed++
    if (s.executed >= s.config.ops.length) s.done = true
  },
}

export function opLabel(op: BtOp): string {
  switch (op.kind) {
    case 'insert':
      return `INSERT ${op.key}`
    case 'search':
      return `WHERE k = ${op.key}`
    case 'delete':
      return `DELETE ${op.key}`
    case 'range':
      return `WHERE k BETWEEN ${Math.min(op.from, op.to)} AND ${Math.max(op.from, op.to)}`
  }
}

// --- Tekshiruv ---

const isInt = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_KEY

export function isBtOp(v: unknown): v is BtOp {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  if (o.kind === 'insert' || o.kind === 'search' || o.kind === 'delete') return isInt(o.key)
  if (o.kind === 'range') return isInt(o.from) && isInt(o.to)
  return false
}

export function isOps(v: unknown): v is BtOp[] {
  return Array.isArray(v) && v.length <= MAX_OPS && v.every(isBtOp)
}
