/**
 * B+tree (PostgreSQL nbtree'ga o'xshash): kalitlar barglarda, ichki tugunlarda ajratuvchilar,
 * barglar `next` bilan zanjirlangan. Tugun — bitta sahifa. Holat oddiy obyekt (structuredClone qilinadi).
 *
 * `order` — tugundagi eng ko'p kalit. To'lgan tugun ikkiga bo'linadi: bargda o'ng yarmining birinchi
 * kaliti ota tugunga nusxalanadi (copy-up), ichki tugunda o'rtadagi kalit yuqoriga ko'tariladi (push-up).
 * O'chirish soddalashtirilgan: kalit bargdan olinadi, bo'shab qolgan barg daraxtdan uziladi
 * (PostgreSQL ham sahifalarni darhol birlashtirmaydi).
 */

export interface BNode {
  id: number
  leaf: boolean
  keys: number[]
  children: number[]
  next: number | null
}

export interface BTree {
  order: number
  root: number
  nodes: Record<number, BNode>
  nextId: number
  size: number
}

export interface Split {
  left: number
  right: number
  promoted: number
  leaf: boolean
}

export interface InsertTrace {
  path: number[]
  duplicate: boolean
  splits: Split[]
  newRoot: boolean
}

export interface SearchTrace {
  path: number[]
  found: boolean
  leaf: number
}

export interface RangeTrace {
  path: number[]
  leaves: number[]
  keys: number[]
}

export interface DeleteTrace {
  path: number[]
  found: boolean
  removedNodes: number[]
}

export const MIN_ORDER = 3
export const MAX_ORDER = 6

export function createTree(order: number): BTree {
  const o = Math.max(MIN_ORDER, Math.min(MAX_ORDER, Math.round(order)))
  return { order: o, root: 0, nodes: { 0: { id: 0, leaf: true, keys: [], children: [], next: null } }, nextId: 1, size: 0 }
}

/** Ichki tugunda qaysi bolaga tushish: `key >= keys[i]` bo'lgan kalitlar soni. */
export function childIndex(node: BNode, key: number): number {
  let i = 0
  while (i < node.keys.length && key >= node.keys[i]) i++
  return i
}

function newNode(t: BTree, leaf: boolean): BNode {
  const n: BNode = { id: t.nextId++, leaf, keys: [], children: [], next: null }
  t.nodes[n.id] = n
  return n
}

function descend(t: BTree, key: number): number[] {
  const path = [t.root]
  let n = t.nodes[t.root]
  while (!n.leaf) {
    n = t.nodes[n.children[childIndex(n, key)]]
    path.push(n.id)
  }
  return path
}

export function insert(t: BTree, key: number): InsertTrace {
  const path = descend(t, key)
  const leaf = t.nodes[path[path.length - 1]]
  if (leaf.keys.includes(key)) return { path, duplicate: true, splits: [], newRoot: false }
  let pos = 0
  while (pos < leaf.keys.length && leaf.keys[pos] < key) pos++
  leaf.keys.splice(pos, 0, key)
  t.size++

  const splits: Split[] = []
  let newRoot = false
  // pastdan yuqoriga: to'lgan tugunlarni bo'lish
  for (let level = path.length - 1; level >= 0; level--) {
    const node = t.nodes[path[level]]
    if (node.keys.length <= t.order) break
    const right = newNode(t, node.leaf)
    let promoted: number
    if (node.leaf) {
      const mid = Math.ceil(node.keys.length / 2)
      right.keys = node.keys.splice(mid)
      promoted = right.keys[0]
      right.next = node.next
      node.next = right.id
    } else {
      const mid = Math.floor(node.keys.length / 2)
      promoted = node.keys[mid]
      right.keys = node.keys.splice(mid + 1)
      node.keys.pop()
      right.children = node.children.splice(mid + 1)
    }
    splits.push({ left: node.id, right: right.id, promoted, leaf: node.leaf })
    if (level === 0) {
      const root = newNode(t, false)
      root.keys = [promoted]
      root.children = [node.id, right.id]
      t.root = root.id
      newRoot = true
    } else {
      const parent = t.nodes[path[level - 1]]
      const i = parent.children.indexOf(node.id)
      parent.keys.splice(i, 0, promoted)
      parent.children.splice(i + 1, 0, right.id)
    }
  }
  return { path, duplicate: false, splits, newRoot }
}

export function search(t: BTree, key: number): SearchTrace {
  const path = descend(t, key)
  const leaf = path[path.length - 1]
  return { path, found: t.nodes[leaf].keys.includes(key), leaf }
}

/** Diapazon: `lo` uchun bargga tushadi, keyin barglar zanjiri bo'ylab `hi` gacha yuradi. */
export function range(t: BTree, lo: number, hi: number): RangeTrace {
  const path = descend(t, lo)
  const leaves: number[] = []
  const keys: number[] = []
  let id: number | null = path[path.length - 1]
  while (id !== null) {
    const n: BNode = t.nodes[id]
    leaves.push(id)
    let past = false
    for (const k of n.keys) {
      if (k > hi) {
        past = true
        break
      }
      if (k >= lo) keys.push(k)
    }
    if (past) break
    id = n.next
  }
  return { path, leaves, keys }
}

function prevLeaf(t: BTree, leafId: number): BNode | null {
  let n = t.nodes[t.root]
  while (!n.leaf) n = t.nodes[n.children[0]]
  let prev: BNode | null = null
  while (n && n.id !== leafId) {
    prev = n
    if (n.next === null) return null
    n = t.nodes[n.next]
  }
  return prev
}

export function remove(t: BTree, key: number): DeleteTrace {
  const path = descend(t, key)
  const leaf = t.nodes[path[path.length - 1]]
  const idx = leaf.keys.indexOf(key)
  if (idx < 0) return { path, found: false, removedNodes: [] }
  leaf.keys.splice(idx, 1)
  t.size--
  const removedNodes: number[] = []
  // bo'sh qolgan tugunni otasidan uzish (yuqoriga qarab)
  let level = path.length - 1
  while (level > 0) {
    const node = t.nodes[path[level]]
    const empty = node.leaf ? node.keys.length === 0 : node.children.length === 0
    if (!empty) break
    if (node.leaf) {
      const prev = prevLeaf(t, node.id)
      if (prev) prev.next = node.next
    }
    const parent = t.nodes[path[level - 1]]
    const i = parent.children.indexOf(node.id)
    parent.children.splice(i, 1)
    if (parent.keys.length > 0) parent.keys.splice(Math.max(0, i - 1), 1)
    delete t.nodes[node.id]
    removedNodes.push(node.id)
    level--
  }
  // ildizda bitta bola qolsa — daraxt pasayadi
  let root = t.nodes[t.root]
  while (!root.leaf && root.children.length === 1) {
    delete t.nodes[root.id]
    removedNodes.push(root.id)
    t.root = root.children[0]
    root = t.nodes[t.root]
  }
  if (!root.leaf && root.children.length === 0) {
    root.leaf = true
    root.keys = []
    root.next = null
  }
  return { path, found: true, removedNodes }
}

// --- O'lchamlar va invariantlar ---

export function height(t: BTree): number {
  let h = 1
  let n = t.nodes[t.root]
  while (!n.leaf) {
    n = t.nodes[n.children[0]]
    h++
  }
  return h
}

/** Barglar chapdan o'ngga (zanjir bo'yicha). */
export function leafChain(t: BTree): BNode[] {
  let n = t.nodes[t.root]
  while (!n.leaf) n = t.nodes[n.children[0]]
  const out: BNode[] = []
  let cur: BNode | undefined = n
  const guard = Object.keys(t.nodes).length + 1
  while (cur && out.length < guard) {
    out.push(cur)
    cur = cur.next === null ? undefined : t.nodes[cur.next]
  }
  return out
}

export function allKeys(t: BTree): number[] {
  return leafChain(t).flatMap((n) => n.keys)
}

/** Daraxt sathlari (ildizdan barglargacha), ko'rinish uchun. */
export function levels(t: BTree): BNode[][] {
  const out: BNode[][] = []
  let cur = [t.nodes[t.root]]
  while (cur.length > 0) {
    out.push(cur)
    if (cur[0].leaf) break
    cur = cur.flatMap((n) => n.children.map((c) => t.nodes[c]))
  }
  return out
}

/** Invariantlarni tekshiradi; buzilishlar ro'yxatini qaytaradi (bo'sh — hammasi joyida). */
export function checkTree(t: BTree, opts: { minFill?: boolean } = {}): string[] {
  const errors: string[] = []
  const leafDepths = new Set<number>()
  const visit = (id: number, lo: number, hi: number, depth: number) => {
    const n = t.nodes[id]
    if (!n) {
      errors.push(`tugun ${id} yo'q`)
      return
    }
    if (n.keys.length > t.order) errors.push(`tugun ${id}: ${n.keys.length} > ${t.order} kalit`)
    for (let i = 1; i < n.keys.length; i++) if (n.keys[i - 1] >= n.keys[i]) errors.push(`tugun ${id}: kalitlar tartiblanmagan`)
    for (const k of n.keys) if (k < lo || k >= hi) errors.push(`tugun ${id}: ${k} chegaradan tashqarida [${lo}, ${hi})`)
    if (opts.minFill && id !== t.root && n.keys.length < Math.floor(t.order / 2)) errors.push(`tugun ${id}: juda bo'sh (${n.keys.length})`)
    if (n.leaf) {
      leafDepths.add(depth)
      return
    }
    if (n.children.length !== n.keys.length + 1) errors.push(`tugun ${id}: bolalar ${n.children.length}, kalitlar ${n.keys.length}`)
    n.children.forEach((c, i) => visit(c, i === 0 ? lo : n.keys[i - 1], i === n.keys.length ? hi : n.keys[i], depth + 1))
  }
  visit(t.root, -Infinity, Infinity, 0)
  if (leafDepths.size > 1) errors.push(`barglar har xil chuqurlikda: ${[...leafDepths].join(', ')}`)
  const keys = allKeys(t)
  for (let i = 1; i < keys.length; i++) if (keys[i - 1] >= keys[i]) errors.push('barglar zanjiri tartiblanmagan')
  if (keys.length !== t.size) errors.push(`size ${t.size}, barglarda ${keys.length}`)
  return errors
}
