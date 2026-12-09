import { describe, expect, it } from 'vitest'
import { SimulationEngine } from '@/engine'
import {
  buildRing,
  DEFAULT_SHARDING_CONFIG,
  evenRanges,
  hash32,
  imbalanceCv,
  isShardingConfig,
  isShardingInput,
  keyCounts,
  members,
  movedFraction,
  NODE_NAMES,
  ownerFor,
  rangeOwner,
  ringOwner,
  shardingConfig,
  shardingModel,
  TICKS_PER_SECOND,
  type ShardingConfig,
  type ShardNode,
} from './model'
import { SHARDING_SCENARIOS } from './presets'

const sec = (s: number) => Math.round(s * TICKS_PER_SECOND)
const engine = (cfg: Partial<ShardingConfig> = {}, seed = 'test') => new SimulationEngine(shardingModel, shardingConfig(cfg), { seed })
const scenario = (id: string) => {
  const sc = SHARDING_SCENARIOS.find((s) => s.id === id)!
  const e = new SimulationEngine(shardingModel, sc.config, { seed: sc.seed })
  e.load(sc.config, sc.seed, sc.script)
  return e
}
const KEYS = Array.from({ length: 5000 }, (_, i) => i)
const mkNodes = (n: number): ShardNode[] => Array.from({ length: n }, (_, i) => ({ name: NODE_NAMES[i], member: true, up: true, budget: 0 }))

describe('sharding: hashing primitives', () => {
  it('hash32 is deterministic and spreads sequential keys', () => {
    expect(hash32('user:1')).toBe(hash32('user:1'))
    const buckets = Array.from({ length: 10 }, () => 0)
    for (const id of KEYS) buckets[Math.floor((hash32(`user:${id}`) / 2 ** 32) * 10)]++
    for (const b of buckets) expect(b).toBeGreaterThan(400)
  })

  it('ring owner is the first point clockwise, wrapping around', () => {
    const ring = [
      { pos: 0.2, node: 0 },
      { pos: 0.5, node: 1 },
      { pos: 0.9, node: 2 },
    ]
    expect(ringOwner(ring, 0.1)).toBe(0)
    expect(ringOwner(ring, 0.2)).toBe(0)
    expect(ringOwner(ring, 0.3)).toBe(1)
    expect(ringOwner(ring, 0.95)).toBe(0)
  })

  it('range owner follows the boundaries; the last range is open', () => {
    const r = evenRanges([0, 1, 2], Array.from({ length: 300 }, (_, i) => i))
    expect(rangeOwner(r, 0)).toBe(0)
    expect(rangeOwner(r, 150)).toBe(1)
    expect(rangeOwner(r, 99_999)).toBe(2)
  })
})

describe('sharding: keys moved when a node is added (acceptance)', () => {
  it.each([3, 4, 6])('hash %% N moves about N/(N+1) of keys (N=%i)', (n) => {
    expect(movedFraction('modulo', KEYS, n, n + 1)).toBeCloseTo(n / (n + 1), 1)
  })

  it.each([3, 4, 6])('consistent hashing moves about 1/(N+1) of keys (N=%i)', (n) => {
    const f = movedFraction('consistent', KEYS, n, n + 1, 128)
    expect(Math.abs(f - 1 / (n + 1))).toBeLessThan(0.06)
  })

  it('consistent hashing only moves keys to the new node', () => {
    const cfg = { strategy: 'consistent', vnodes: 32 } as ShardingConfig
    const a = { config: cfg, nodes: mkNodes(4), ring: buildRing(mkNodes(4), 32), ranges: [] }
    const b = { config: cfg, nodes: mkNodes(5), ring: buildRing(mkNodes(5), 32), ranges: [] }
    for (const id of KEYS.slice(0, 2000)) {
      const x = ownerFor(a, id)
      const y = ownerFor(b, id)
      if (x !== y) expect(y).toBe(4)
    }
  })

  it('more virtual nodes reduce the spread of keys per node', () => {
    const cv = (v: number) => {
      const nodes = mkNodes(6)
      const s = { config: { strategy: 'consistent', vnodes: v } as ShardingConfig, nodes, ring: buildRing(nodes, v), ranges: [] }
      const owner = KEYS.map((id) => ownerFor(s, id))
      return imbalanceCv(keyCounts({ nodes, owner }), members(nodes))
    }
    const c1 = cv(1)
    const c16 = cv(16)
    const c128 = cv(128)
    expect(c16).toBeLessThan(c1)
    expect(c128).toBeLessThan(c16)
    expect(c128).toBeLessThan(0.15)
  })
})

describe('sharding: simulation', () => {
  it('serves uniform traffic evenly without errors', () => {
    const e = engine({ vnodes: 128, rate: 160, capacity: 70 })
    e.step(sec(8))
    const s = e.state
    expect(s.totals.served).toBeGreaterThan(1000)
    expect(s.totals.unavailable).toBe(0)
    expect(s.totals.overloaded / s.totals.requests).toBeLessThan(0.02)
  })

  it('adding a node migrates keys gradually and keeps serving from the old owner', () => {
    const e = engine({ strategy: 'modulo', migrationRate: 100 })
    e.step(sec(1))
    e.dispatch({ type: 'addNode' })
    const ch = e.state.changes[e.state.changes.length - 1]
    expect(ch.moved / ch.total).toBeGreaterThan(0.7)
    e.step(sec(2))
    expect(e.state.queue.length).toBeGreaterThan(200)
    expect(e.state.totals.unavailable).toBe(0)
    e.step(sec(5))
    expect(e.state.queue.length).toBe(0)
    expect(e.state.owner).toEqual(e.state.target)
  })

  it('the modulo-vs-consistent scenario shows ~80% vs ~1/6 moved', () => {
    const e = scenario('modulo-vs-consistent')
    e.step(sec(26))
    const [add1, , add2] = e.state.changes
    expect(add1.moved / add1.total).toBeGreaterThan(0.7)
    expect(add2.moved / add2.total).toBeLessThan(0.26)
  })

  it('sequential ids make the last range hot, hashing spreads them', () => {
    const e = scenario('range-hot-shard')
    e.step(sec(6))
    let s = e.state
    const lastRange = s.ranges[s.ranges.length - 1].node
    const total = s.load.reduce((a, b) => a + b, 0)
    expect(s.load[lastRange] / total).toBeGreaterThan(0.9)
    e.step(sec(5)) // split at 8s: the new upper range becomes the hot one
    s = e.state
    const newLast = s.ranges[s.ranges.length - 1].node
    expect(newLast).toBe(4)
    expect(s.load[4]).toBeGreaterThan(s.load[lastRange])
    e.step(sec(12))
    s = e.state
    const live = members(s.nodes)
    expect(Math.max(...live.map((i) => s.load[i])) / Math.max(1, Math.min(...live.map((i) => s.load[i])))).toBeLessThan(5)
  })

  it('a hot key keeps one shard overloaded even after adding nodes', () => {
    const e = scenario('hot-key')
    e.step(sec(20))
    const s = e.state
    const hot = s.owner[0] as 0 | 1 | 2 | 3 | 4 | 5
    const recent = s.history.slice(-24)
    const avg = recent.reduce((a, p) => a + p[`l${hot}`], 0) / recent.length
    expect(avg).toBeGreaterThan(s.config.capacity)
    expect(s.totals.overloaded).toBeGreaterThan(50)
  })

  it('a crashed node fails its keys; removing it moves them to the ring successor', () => {
    const e = scenario('node-failure')
    e.step(sec(7))
    expect(e.state.totals.unavailable).toBeGreaterThan(20)
    e.step(sec(5))
    const s = e.state
    const counts = keyCounts(s)
    expect(counts[2]).toBe(0)
    // with one point per node all of C's keys land on a single successor
    const grown = counts.filter((c, i) => i !== 2 && c > 300)
    expect(grown.length).toBe(1)
    e.step(sec(8))
    const after = keyCounts(e.state)
    expect(Math.max(...after) / Math.min(...members(e.state.nodes).map((i) => after[i]))).toBeLessThan(2)
  })

  it('crash and recover toggles availability', () => {
    const e = engine()
    e.step(sec(1))
    e.dispatch({ type: 'crash', node: 0 })
    e.step(sec(2))
    const bad = e.state.totals.unavailable
    expect(bad).toBeGreaterThan(0)
    e.dispatch({ type: 'recover', node: 0 })
    e.step(sec(2))
    expect(e.state.totals.unavailable).toBe(bad)
  })

  it('never removes the last node', () => {
    const e = engine({ nodes: 1 })
    e.dispatch({ type: 'removeNode', node: 0 })
    e.step(1)
    expect(members(e.state.nodes)).toEqual([0])
  })

  it('is deterministic and seekable', () => {
    const a = scenario('range-hot-shard')
    const b = scenario('range-hot-shard')
    a.step(sec(18))
    b.step(sec(18))
    expect(a.state.totals).toEqual(b.state.totals)
    const at = structuredClone(a.state.totals)
    a.step(sec(4))
    a.seek(sec(18))
    expect(a.state.totals).toEqual(at)
  })

  it('every scenario runs and uses valid inputs', () => {
    for (const sc of SHARDING_SCENARIOS) {
      expect(isShardingConfig(sc.config)).toBe(true)
      for (const s of sc.script) expect(isShardingInput(s.input)).toBe(true)
      const ticks = sc.narrative.map((n) => n.tick)
      expect(new Set(ticks).size).toBe(ticks.length)
      const e = new SimulationEngine(shardingModel, sc.config, { seed: sc.seed })
      e.load(sc.config, sc.seed, sc.script)
      e.step(sec(30))
      expect(e.state.history.length).toBeGreaterThan(100)
    }
  })

  it('validates untrusted config and inputs', () => {
    expect(isShardingConfig(DEFAULT_SHARDING_CONFIG)).toBe(true)
    expect(isShardingConfig({ ...DEFAULT_SHARDING_CONFIG, strategy: 'random' })).toBe(false)
    expect(isShardingConfig({ ...DEFAULT_SHARDING_CONFIG, nodes: 20 })).toBe(false)
    expect(isShardingInput({ type: 'addNode' })).toBe(true)
    expect(isShardingInput({ type: 'crash', node: 3 })).toBe(true)
    expect(isShardingInput({ type: 'crash', node: 12 })).toBe(false)
    expect(isShardingInput({ type: 'setVnodes', vnodes: 0 })).toBe(false)
    expect(isShardingInput({ type: 'setTraffic', pattern: 'hot', hotShare: 0.3 })).toBe(true)
    expect(isShardingInput({ type: 'nope' })).toBe(false)
  })
})
