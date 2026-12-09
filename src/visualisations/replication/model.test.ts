import { describe, expect, it } from 'vitest'
import { SimulationEngine } from '@/engine'
import {
  DEFAULT_REPLICATION_CONFIG,
  durableEnough,
  entryAt,
  isReplicationConfig,
  isReplicationInput,
  lastLsn,
  node0,
  replicationConfig,
  replicationModel,
  TICKS_PER_SECOND,
  type ReplicationConfig,
  type ReplicationState,
} from './model'
import { REPLICATION_SCENARIOS } from './presets'

const sec = (s: number) => Math.round(s * TICKS_PER_SECOND)
const engine = (cfg: Partial<ReplicationConfig> = {}, seed = 'test') => new SimulationEngine(replicationModel, replicationConfig(cfg), { seed })
const scenario = (id: string) => {
  const sc = REPLICATION_SCENARIOS.find((s) => s.id === id)!
  const e = new SimulationEngine(replicationModel, sc.config, { seed: sc.seed })
  e.load(sc.config, sc.seed, sc.script)
  return e
}

/** Klientlarga tasdiqlangan oxirgi qiymat joriy liderda bormi (yo'qolmaganmi). */
function ackedValuesSurvive(s: ReplicationState): boolean {
  const L = s.nodes[s.leader]
  return s.clients.every((c, i) => L.store[i] >= c.acked)
}

describe('replication: WAL stream', () => {
  it('followers receive and apply the leader WAL in order', () => {
    const e = engine()
    e.step(sec(10))
    const s = e.state
    const L = s.nodes[0]
    expect(lastLsn(L)).toBeGreaterThan(100)
    for (const f of s.nodes.slice(1)) {
      expect(lastLsn(L) - f.applied).toBeLessThan(10)
      expect(f.applied).toBeLessThanOrEqual(f.received)
      // follower log is a prefix of the leader log
      for (let lsn = f.base + 1; lsn <= f.received; lsn += 7) expect(entryAt(f, lsn)).toEqual(entryAt(L, lsn))
    }
  })

  it('async acks at local commit speed, sync waits for the standby round trip', () => {
    const a = engine({ mode: 'async' })
    const b = engine({ mode: 'sync', syncStandby: 2, nodes: [node0({ delayMs: 10 }), node0({ delayMs: 10 }), node0({ delayMs: 150 })] })
    a.step(sec(6))
    b.step(sec(6))
    const p50 = (e: typeof a) => e.state.history[e.state.history.length - 1].p50
    expect(p50(a)).toBeLessThan(5)
    expect(p50(b)).toBeGreaterThan(280)
  })

  it('quorum ANY 1 is as fast as the nearest follower', () => {
    const nodes = [node0({ delayMs: 10 }), node0({ delayMs: 15 }), node0({ delayMs: 200 })]
    const q = engine({ mode: 'quorum', quorum: 1, nodes })
    const q2 = engine({ mode: 'quorum', quorum: 2, nodes })
    q.step(sec(6))
    q2.step(sec(6))
    const p50 = (e: typeof q) => e.state.history[e.state.history.length - 1].p50
    expect(p50(q)).toBeLessThan(100)
    expect(p50(q2)).toBeGreaterThan(400)
  })

  it('durableEnough follows the mode rules', () => {
    const e = engine({ mode: 'quorum', quorum: 2 })
    const s = e.state
    s.nodes[1].confirmed = 10
    s.nodes[1].confirmedAt = 100
    s.nodes[2].confirmed = 5
    s.nodes[2].confirmedAt = 50
    expect(durableEnough(s, 5)).toEqual({ ok: true, at: 100 })
    expect(durableEnough(s, 6).ok).toBe(false)
    s.config.mode = 'sync'
    s.config.syncStandby = 2
    expect(durableEnough(s, 6).ok).toBe(false)
    expect(durableEnough(s, 5).ok).toBe(true)
  })
})

describe('replication: reads', () => {
  it('async follower reads can be stale; read-your-writes is never stale', () => {
    const e = scenario('async-stale-read')
    e.step(sec(9.5))
    const before = e.state.totals
    expect(before.stale / before.reads).toBeGreaterThan(0.2)
    const staleAt = before.stale
    e.step(sec(1))
    const mid = e.state.totals.stale
    e.step(sec(10))
    expect(e.state.totals.stale).toBe(mid)
    expect(mid - staleAt).toBeLessThan(5)
  })

  it('reads from the leader are never stale', () => {
    const e = engine({ readPolicy: 'leader', readDelayMs: 0 })
    e.step(sec(8))
    expect(e.state.totals.reads).toBeGreaterThan(50)
    expect(e.state.totals.stale).toBe(0)
  })

  it('a heavy analytics query stalls replay on one follower', () => {
    const e = scenario('analytics-lag')
    e.step(sec(9))
    const s = e.state
    expect(s.nodes[1].received - s.nodes[1].applied).toBeGreaterThan(50)
    expect(s.nodes[2].received - s.nodes[2].applied).toBeLessThan(5)
    expect(s.history[s.history.length - 1].l1).toBeGreaterThan(3000)
    e.step(sec(8))
    expect(e.state.nodes[1].received - e.state.nodes[1].applied).toBeLessThan(5)
  })
})

describe('replication: sync availability', () => {
  it('sync blocks when the only standby dies, quorum unblocks it', () => {
    const e = scenario('sync-blocked')
    e.step(sec(6.5))
    const acked = e.state.totals.acked
    e.step(sec(7))
    expect(e.state.totals.acked).toBe(acked)
    expect(e.state.totals.timeouts).toBeGreaterThan(20)
    e.step(sec(3))
    expect(e.state.totals.acked).toBeGreaterThan(acked + 30)
  })
})

describe('replication: failover', () => {
  it('a write acknowledged in sync mode is never lost after failover', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const e = engine({ mode: 'sync', syncStandby: 1, writeRate: 40, nodes: [node0({ delayMs: 10 }), node0({ delayMs: 80 }), node0({ delayMs: 200 })] }, seed)
      e.step(sec(5))
      e.dispatch({ type: 'crash', node: 0 })
      e.step(sec(4))
      const s = e.state
      expect(s.leader).not.toBe(0)
      expect(s.totals.failovers).toBe(1)
      expect(s.totals.lost).toBe(0)
      expect(ackedValuesSurvive(s)).toBe(true)
    }
  })

  it('quorum mode also keeps every acknowledged write', () => {
    const e = engine({ mode: 'quorum', quorum: 1, writeRate: 40, nodes: [node0({ delayMs: 10 }), node0({ delayMs: 120 }), node0({ delayMs: 250 })] }, 'q')
    e.step(sec(5))
    e.dispatch({ type: 'crash', node: 0 })
    e.step(sec(4))
    expect(e.state.totals.lost).toBe(0)
    expect(ackedValuesSurvive(e.state)).toBe(true)
  })

  it('async mode loses acknowledged writes when the leader crashes', () => {
    const e = scenario('leader-crash-async')
    e.step(sec(7.9))
    expect(e.state.totals.lost).toBe(0)
    e.step(sec(3))
    const s = e.state
    expect(s.leader).toBe(1)
    expect(s.term).toBe(2)
    expect(s.totals.lost).toBeGreaterThan(0)
    // the second crash happens in quorum mode: nothing more is lost
    const lost = s.totals.lost
    e.step(sec(22))
    expect(e.state.totals.failovers).toBe(2)
    expect(e.state.totals.lost).toBe(lost)
  })

  it('promotes the most up-to-date follower', () => {
    const e = engine({ writeRate: 40, nodes: [node0(), node0({ delayMs: 300 }), node0({ delayMs: 20 })] })
    e.step(sec(4))
    e.dispatch({ type: 'crash', node: 0 })
    e.step(sec(3))
    expect(e.state.leader).toBe(2)
  })

  it('a recovered old leader rewinds and follows the new one', () => {
    const e = scenario('leader-crash-async')
    e.step(sec(16))
    const s = e.state
    expect(s.nodes[0].role).toBe('follower')
    expect(s.nodes[0].up).toBe(true)
    const L = s.nodes[s.leader]
    for (let lsn = Math.max(s.nodes[0].base, L.base) + 1; lsn <= s.nodes[0].received; lsn += 5) expect(entryAt(s.nodes[0], lsn)?.term).toBe(entryAt(L, lsn)?.term)
  })

  it('manual promote is a switchover without losses when caught up', () => {
    const e = engine({ mode: 'sync', syncStandby: 1 })
    e.step(sec(3))
    e.dispatch({ type: 'promote', node: 1 })
    e.step(sec(3))
    expect(e.state.leader).toBe(1)
    expect(e.state.nodes[0].role).toBe('follower')
    expect(e.state.totals.lost).toBe(0)
    expect(e.state.totals.acked).toBeGreaterThan(50)
  })
})

describe('replication: split-brain and fencing', () => {
  it('without fencing a partitioned leader keeps acking writes that are later lost', () => {
    const e = scenario('split-brain')
    e.step(sec(12))
    const s = e.state
    const leaders = s.nodes.filter((n) => n.up && n.role === 'leader')
    expect(leaders.length).toBe(2)
    expect(s.totals.splitBrain).toBeGreaterThan(0)
    const lostBefore = s.totals.lost
    e.step(sec(5))
    expect(e.state.nodes.filter((n) => n.up && n.role === 'leader').length).toBe(1)
    expect(e.state.totals.lost).toBeGreaterThan(lostBefore)
  })

  it('with fencing the old leader is shut down and no split-brain writes happen', () => {
    const e = scenario('split-brain')
    e.step(sec(21))
    const sb = e.state.totals.splitBrain
    e.step(sec(5))
    const s = e.state
    expect(s.leader).not.toBe(1)
    expect(s.nodes[1].up).toBe(false)
    expect(s.nodes.filter((n) => n.up && n.role === 'leader').length).toBe(1)
    expect(s.totals.splitBrain).toBe(sb)
    e.step(sec(6))
    expect(e.state.nodes[1].up).toBe(true)
    expect(e.state.nodes[1].role).toBe('follower')
  })

  it('sync mode prevents the partitioned leader from acking anything', () => {
    const e = engine({ mode: 'sync', fencing: false, staleClients: 2 })
    e.step(sec(3))
    e.dispatch({ type: 'partition', node: 0 })
    e.step(sec(8))
    expect(e.state.totals.splitBrain).toBe(0)
    expect(e.state.totals.lost).toBe(0)
  })
})

describe('replication: engine behaviour', () => {
  it('is deterministic and seekable', () => {
    const a = scenario('split-brain')
    const b = scenario('split-brain')
    a.step(sec(20))
    b.step(sec(20))
    expect(a.state.totals).toEqual(b.state.totals)
    const at = structuredClone(a.state.totals)
    a.step(sec(5))
    a.seek(sec(20))
    expect(a.state.totals).toEqual(at)
  })

  it('compacts the WAL on long runs', () => {
    const e = engine({ writeRate: 80 })
    e.step(sec(40))
    const L = e.state.nodes[0]
    expect(lastLsn(L)).toBeGreaterThan(2500)
    expect(L.log.length).toBeLessThan(1700)
    expect(e.state.nodes[1].applied).toBeGreaterThan(lastLsn(L) - 20)
  })

  it('adds and removes followers', () => {
    const e = engine()
    e.step(sec(2))
    e.dispatch({ type: 'setFollowers', count: 4 })
    e.step(sec(2))
    expect(e.state.nodes.length).toBe(5)
    expect(e.state.nodes[4].applied).toBeGreaterThan(lastLsn(e.state.nodes[0]) - 10)
    e.dispatch({ type: 'setFollowers', count: 2 })
    e.step(1)
    expect(e.state.nodes.length).toBe(3)
  })

  it('every scenario runs to the end and uses valid inputs', () => {
    for (const sc of REPLICATION_SCENARIOS) {
      expect(isReplicationConfig(sc.config)).toBe(true)
      for (const s of sc.script) expect(isReplicationInput(s.input)).toBe(true)
      const ticks = sc.narrative.map((n) => n.tick)
      expect(new Set(ticks).size).toBe(ticks.length)
      const e = new SimulationEngine(replicationModel, sc.config, { seed: sc.seed })
      e.load(sc.config, sc.seed, sc.script)
      e.step(sec(36))
      expect(e.state.history.length).toBeGreaterThan(100)
    }
  })

  it('validates untrusted config and inputs', () => {
    expect(isReplicationConfig(DEFAULT_REPLICATION_CONFIG)).toBe(true)
    expect(isReplicationConfig({ ...DEFAULT_REPLICATION_CONFIG, mode: 'eventual' })).toBe(false)
    expect(isReplicationConfig({ ...DEFAULT_REPLICATION_CONFIG, nodes: [node0()] })).toBe(false)
    expect(isReplicationInput({ type: 'crash', node: 1 })).toBe(true)
    expect(isReplicationInput({ type: 'crash', node: 9 })).toBe(false)
    expect(isReplicationInput({ type: 'setNode', node: 1, patch: { delayMs: 50 } })).toBe(true)
    expect(isReplicationInput({ type: 'setNode', node: 1, patch: { evil: 1 } })).toBe(false)
    expect(isReplicationInput({ type: 'setMode', mode: 'quorum', quorum: 2 })).toBe(true)
    expect(isReplicationInput({ type: 'nope' })).toBe(false)
  })
})
