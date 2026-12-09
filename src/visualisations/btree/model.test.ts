import { SimulationEngine } from '@/engine'
import { FiniteEngine } from '@/player/finiteEngine'
import { allKeys, checkTree, createTree, height, insert, leafChain, range, remove, search } from './btree'
import { btModel, isOps, opLabel, type BtState } from './model'
import { breakEven, costCurve, estimate, randomPages, COMPOSITE_QUERIES, COMPOSITE_ROWS } from './planner'
import { BT_SCENARIOS, pseudoRandomKeys } from './presets'

/** Deterministik aralashtirish. */
function shuffled(n: number, seed: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i + 1)
  let x = seed
  for (let i = a.length - 1; i > 0; i--) {
    x = (x * 1103515245 + 12345) % 2147483648
    const j = x % (i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

describe('btree: insert and invariants', () => {
  it('splits a full leaf and grows a new root', () => {
    const t = createTree(3)
    for (const k of [10, 20, 30]) insert(t, k)
    expect(height(t)).toBe(1)
    const tr = insert(t, 40)
    expect(tr.splits).toHaveLength(1)
    expect(tr.newRoot).toBe(true)
    expect(height(t)).toBe(2)
    const root = t.nodes[t.root]
    expect(root.keys).toEqual([30])
    expect(leafChain(t).map((n) => n.keys)).toEqual([
      [10, 20],
      [30, 40],
    ])
    expect(checkTree(t)).toEqual([])
  })

  it('ignores duplicates', () => {
    const t = createTree(4)
    insert(t, 5)
    expect(insert(t, 5).duplicate).toBe(true)
    expect(t.size).toBe(1)
  })

  it.each([3, 4, 5, 6])('keeps invariants and finds every key after thousands of random inserts (order %i)', (order) => {
    const t = createTree(order)
    const keys = shuffled(3000, order * 17)
    keys.forEach((k, i) => {
      insert(t, k)
      if (i % 500 === 0) expect(checkTree(t, { minFill: true })).toEqual([])
    })
    expect(checkTree(t, { minFill: true })).toEqual([])
    expect(t.size).toBe(3000)
    for (const k of keys) expect(search(t, k).found).toBe(true)
    expect(search(t, 0).found).toBe(false)
    expect(search(t, 3001).found).toBe(false)
    expect(allKeys(t)).toEqual(Array.from({ length: 3000 }, (_, i) => i + 1))
    // balandlik logarifmik
    expect(height(t)).toBeLessThanOrEqual(Math.ceil(Math.log(3000) / Math.log(Math.ceil((order + 1) / 2))) + 1)
  })

  it('sequential inserts leave half-full leaves', () => {
    const fill = (t: ReturnType<typeof createTree>) => {
      const leaves = leafChain(t)
      return leaves.reduce((a, n) => a + n.keys.length, 0) / (leaves.length * t.order)
    }
    const seq = createTree(3)
    for (let k = 1; k <= 300; k++) insert(seq, k)
    const rnd = createTree(3)
    for (const k of shuffled(300, 5)) insert(rnd, k)
    expect(checkTree(seq)).toEqual([])
    expect(fill(seq)).toBeLessThan(0.7)
    expect(fill(rnd)).toBeGreaterThan(fill(seq))
  })
})

describe('btree: search, range, delete', () => {
  const build = () => {
    const t = createTree(4)
    for (const k of shuffled(100, 3)) insert(t, k)
    return t
  }

  it('point search reads one page per level', () => {
    const t = build()
    const r = search(t, 42)
    expect(r.found).toBe(true)
    expect(r.path).toHaveLength(height(t))
  })

  it('range scan walks the leaf chain once', () => {
    const t = build()
    const r = range(t, 20, 45)
    expect(r.keys).toEqual(Array.from({ length: 26 }, (_, i) => i + 20))
    expect(r.path).toHaveLength(height(t))
    expect(r.leaves[0]).toBe(r.path[r.path.length - 1])
    expect(new Set(r.leaves).size).toBe(r.leaves.length)
    expect(range(t, 200, 300).keys).toEqual([])
  })

  it('delete keeps the tree valid and searchable', () => {
    const t = build()
    const order = shuffled(100, 9)
    order.slice(0, 70).forEach((k) => {
      expect(remove(t, k).found).toBe(true)
      expect(checkTree(t)).toEqual([])
    })
    expect(remove(t, order[0]).found).toBe(false)
    const left = order.slice(70).sort((a, b) => a - b)
    expect(allKeys(t)).toEqual(left)
    for (const k of left) expect(search(t, k).found).toBe(true)
    // hammasini o'chirish — bo'sh barg-ildiz
    for (const k of left) remove(t, k)
    expect(t.size).toBe(0)
    expect(t.nodes[t.root].leaf).toBe(true)
    expect(checkTree(t)).toEqual([])
    insert(t, 7)
    expect(search(t, 7).found).toBe(true)
  })
})

describe('btree: model and scenarios', () => {
  it.each(BT_SCENARIOS.map((s) => [s.id, s] as const))('%s runs and keeps invariants', (_, sc) => {
    const e = new SimulationEngine(btModel, sc.config, { seed: 0 })
    const f = new FiniteEngine(e, (s: Readonly<BtState>) => s.done)
    expect(f.maxTick).toBe(sc.config.ops.length)
    f.seek(f.maxTick)
    expect(checkTree(f.state.tree)).toEqual([])
    expect(f.state.results).toHaveLength(sc.config.ops.length)
    expect(isOps(sc.config.ops)).toBe(true)
  })

  it('records pages read for searches and ranges', () => {
    const sc = BT_SCENARIOS.find((s) => s.id === 'range-scan')!
    const e = new SimulationEngine(btModel, sc.config, { seed: 0 })
    e.step(sc.config.ops.length)
    const last = e.state.results.at(-1)!
    expect(last.pagesRead).toBe(last.path.length + last.leaves.length - 1)
    expect(last.keys.every((k) => k >= 20 && k <= 60)).toBe(true)
  })

  it('labels and validates ops', () => {
    expect(opLabel({ kind: 'range', from: 9, to: 3 })).toBe('WHERE k BETWEEN 3 AND 9')
    expect(isOps([{ kind: 'insert', key: 5 }])).toBe(true)
    expect(isOps([{ kind: 'insert', key: -1 }])).toBe(false)
    expect(isOps([{ kind: 'drop' }])).toBe(false)
    expect(pseudoRandomKeys(20, 1)).toHaveLength(20)
    expect(new Set(pseudoRandomKeys(20, 1)).size).toBe(20)
  })
})

describe('btree: planner', () => {
  it('index scan wins at low selectivity, seq scan at high', () => {
    expect(estimate({ rows: 100_000, selectivity: 0.001, correlation: 0 }).winner).toBe('index')
    expect(estimate({ rows: 100_000, selectivity: 0.3, correlation: 0 }).winner).toBe('seq')
  })

  it('correlation pushes the break-even point up', () => {
    const scattered = breakEven(100_000, 0)
    const clustered = breakEven(100_000, 1)
    expect(scattered).toBeGreaterThan(0)
    expect(scattered).toBeLessThan(0.1)
    expect(clustered).toBeGreaterThan(scattered * 3)
  })

  it('random page estimate is bounded by table size', () => {
    expect(randomPages(100, 1)).toBeCloseTo(1, 5)
    expect(randomPages(100, 100_000)).toBeLessThanOrEqual(100)
    expect(costCurve(10_000, 0, 0.3, 11)).toHaveLength(11)
  })

  it('composite index uses only a leading prefix', () => {
    for (const q of COMPOSITE_QUERIES) {
      const matches = COMPOSITE_ROWS.filter(q.match)
      expect(matches.length).toBeGreaterThan(0)
      if (q.scan) {
        // indeks o'qiydigan yozuvlar ketma-ket joylashgan
        const idx = COMPOSITE_ROWS.map((p, i) => (q.scan!(p) ? i : -1)).filter((i) => i >= 0)
        expect(idx[idx.length - 1] - idx[0] + 1).toBe(idx.length)
      }
    }
    // yosh bo'yicha mos yozuvlar ketma-ket emas
    const ages = COMPOSITE_ROWS.map((p, i) => (p.age === 30 ? i : -1)).filter((i) => i >= 0)
    expect(ages[ages.length - 1] - ages[0] + 1).toBeGreaterThan(ages.length)
  })
})
