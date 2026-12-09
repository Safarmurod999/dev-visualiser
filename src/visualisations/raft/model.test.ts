import { describe, expect, it } from 'vitest'
import { SimulationEngine, type RecordedInput } from '@/engine'
import {
  currentLeader,
  DEFAULT_RAFT_CONFIG,
  isRaftConfig,
  isRaftInput,
  linkDelay,
  logMatching,
  majority,
  raftConfig,
  raftModel,
  TICK_MS,
  type RaftConfig,
  type RaftInput,
  type RaftState,
} from './model'
import { RAFT_SCENARIOS } from './presets'

const sec = (s: number) => Math.round((s * 1000) / TICK_MS)
const engine = (cfg: Partial<RaftConfig> = {}, seed: string | number = 'test', script: RecordedInput<RaftInput>[] = []) => {
  const c = raftConfig(cfg)
  const e = new SimulationEngine(raftModel, c, { seed })
  e.load(c, seed, script)
  return e
}
const scenario = (id: string) => {
  const sc = RAFT_SCENARIOS.find((s) => s.id === id)!
  return engine(sc.config, sc.seed, sc.script)
}
const leaders = (s: RaftState) => s.nodes.filter((n) => n.up && n.role === 'leader')

function assertSafety(s: RaftState) {
  expect(s.violations).toEqual([])
  for (let a = 0; a < s.nodes.length; a++) for (let b = a + 1; b < s.nodes.length; b++) expect(logMatching(s.nodes[a].log, s.nodes[b].log)).toBe(true)
  // har tugunning commit qilingan qismi klaster commit tarixi bilan bir xil
  for (const n of s.nodes)
    for (let i = 0; i < n.commitIndex; i++) {
      expect(n.log[i].term).toBe(s.committed[i].term)
      expect(n.log[i].cmd).toBe(s.committed[i].cmd)
    }
}

describe('raft: elections', () => {
  it('elects exactly one leader with a majority of votes', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const e = engine({ nodes: 5 }, seed)
      e.step(sec(6))
      const s = e.state
      expect(leaders(s).length).toBe(1)
      const L = leaders(s)[0]
      expect(L.votes.length).toBeGreaterThanOrEqual(majority(5))
      expect(s.nodes.every((n) => n.term === L.term)).toBe(true)
      // the leader's no-op is committed everywhere
      expect(s.nodes.every((n) => n.commitIndex >= 1)).toBe(true)
    }
  })

  it('heartbeats prevent new elections while the leader is alive', () => {
    const e = engine({ nodes: 5 }, 'stable')
    e.step(sec(5))
    const term = e.state.nodes[currentLeader(e.state)].term
    const elections = e.state.stats.elections
    e.step(sec(20))
    expect(e.state.stats.elections).toBe(elections)
    expect(e.state.nodes[currentLeader(e.state)].term).toBe(term)
  })

  it('a crashed leader is replaced in a higher term', () => {
    const e = scenario('leader-crash')
    e.step(sec(5.9))
    const old = currentLeader(e.state)
    const oldTerm = e.state.nodes[old].term
    e.step(sec(5))
    const now = currentLeader(e.state)
    expect(now).not.toBe(old)
    expect(e.state.nodes[now].term).toBeGreaterThan(oldTerm)
    e.step(sec(6))
    expect(e.state.nodes[old].role).toBe('follower')
    assertSafety(e.state)
  })

  it('split vote: two simultaneous candidates in 4 nodes give no leader in term 1', () => {
    const e = scenario('split-vote')
    e.step(sec(1.2))
    const s = e.state
    expect(s.nodes.filter((n) => n.role === 'candidate').length).toBe(2)
    expect(leaders(s).length).toBe(0)
    expect(s.leaders['1']).toBeUndefined()
    e.step(sec(5))
    expect(leaders(e.state).length).toBe(1)
    expect(e.state.nodes[currentLeader(e.state)].term).toBeGreaterThan(1)
  })

  it('network delay depends on distance around the circle', () => {
    const c = raftConfig({ nodes: 4, delayMs: 100 })
    expect(linkDelay(c, 0, 1)).toBeCloseTo(linkDelay(c, 0, 3))
    expect(linkDelay(c, 0, 2)).toBeGreaterThan(linkDelay(c, 0, 1))
  })
})

describe('raft: replication and partitions', () => {
  it('replicates client writes and commits them on a majority', () => {
    const e = scenario('replication')
    e.step(sec(5.5))
    const s = e.state
    const L = s.nodes[currentLeader(s)]
    expect(L.commitIndex).toBeGreaterThan(3)
    expect(s.nodes.every((n) => n.log.length >= L.commitIndex)).toBe(true)
  })

  it('keeps committing with one follower down and catches it up afterwards', () => {
    const e = scenario('replication')
    e.step(sec(6.5))
    const before = e.state.nodes[currentLeader(e.state)].commitIndex
    e.step(sec(5))
    const s = e.state
    expect(s.nodes[currentLeader(s)].commitIndex).toBeGreaterThan(before + 3)
    expect(s.nodes[0].up).toBe(false)
    e.step(sec(5))
    const t = e.state
    const L = t.nodes[currentLeader(t)]
    expect(t.nodes[0].log.length).toBeGreaterThanOrEqual(L.commitIndex - 2)
    assertSafety(t)
  })

  it('a leader in the minority cannot commit; the majority elects a new one', () => {
    const e = scenario('partition-minority')
    e.step(sec(5.1))
    const old = currentLeader(e.state)
    const frozen = e.state.nodes[old].commitIndex
    e.step(sec(8))
    const s = e.state
    expect(s.nodes[old].role).toBe('leader')
    expect(s.nodes[old].commitIndex).toBe(frozen)
    expect(s.nodes[old].log.length).toBeGreaterThan(frozen + 3)
    const majorityLeader = s.nodes.findIndex((n, i) => i !== old && n.role === 'leader')
    expect(majorityLeader).toBeGreaterThanOrEqual(0)
    expect(s.nodes[majorityLeader].term).toBeGreaterThan(s.nodes[old].term)
    expect(s.nodes[majorityLeader].commitIndex).toBeGreaterThan(frozen)
    assertSafety(s)
  })

  it('after healing, the old leader steps down and logs converge', () => {
    const e = scenario('partition-heal')
    e.step(sec(18))
    const s = e.state
    expect(leaders(s).length).toBe(1)
    const L = s.nodes[currentLeader(s)]
    for (const n of s.nodes) {
      const k = Math.min(n.log.length, L.commitIndex)
      expect(n.log.slice(0, k)).toEqual(L.log.slice(0, k))
    }
    assertSafety(s)
  })
})

describe('raft: safety under chaos (many seeds)', () => {
  it('no two leaders in a term, no lost commits, logs match', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const script: RecordedInput<RaftInput>[] = []
      // deterministik "chaos": har ~1.2 s da tasodifiy hodisa (seed'dan)
      let x = seed * 7919
      const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648)
      for (let t = 1; t < 40; t += 1.2) {
        const r = rnd()
        const node = Math.floor(rnd() * 5)
        const input: RaftInput =
          r < 0.25
            ? { type: 'crash', node }
            : r < 0.5
              ? { type: 'recover', node }
              : r < 0.65
                ? { type: 'partition', groups: [0, 1, 2, 3, 4].map(() => (rnd() < 0.5 ? 0 : 1)) }
                : r < 0.8
                  ? { type: 'heal' }
                  : r < 0.9
                    ? { type: 'crashLeader' }
                    : { type: 'forceTimeout', node }
        script.push({ tick: sec(t), input })
      }
      script.push({ tick: sec(41), input: { type: 'heal' } }, { tick: sec(41), input: { type: 'recoverAll' } })
      const e = engine({ nodes: 5, writeEveryMs: 300, loss: 0.1, jitterMs: 100 }, seed, script)
      for (let k = 0; k < 12; k++) {
        e.step(sec(4))
        assertSafety(e.state)
      }
      // tiklangandan keyin: bitta lider va commit qilingan hamma yozuv uning logida
      const s = e.state
      expect(leaders(s).length).toBe(1)
      const L = s.nodes[currentLeader(s)]
      expect(L.commitIndex).toBe(s.committed.length)
      expect(s.committed.length).toBeGreaterThan(20)
      expect(s.stats.elections).toBeGreaterThan(2)
      s.committed.forEach((c, i) => expect(L.log[i]).toEqual(c))
    }
  })
})

describe('raft: engine and validation', () => {
  it('is deterministic and seekable', () => {
    const a = scenario('partition-heal')
    const b = scenario('partition-heal')
    a.step(sec(14))
    b.step(sec(14))
    expect(a.state.nodes).toEqual(b.state.nodes)
    const at = structuredClone(a.state.nodes)
    a.step(sec(3))
    a.seek(sec(14))
    expect(a.state.nodes).toEqual(at)
  })

  it('every scenario runs safely and uses valid inputs', () => {
    for (const sc of RAFT_SCENARIOS) {
      expect(isRaftConfig(sc.config)).toBe(true)
      for (const s of sc.script) expect(isRaftInput(s.input)).toBe(true)
      const ticks = sc.narrative.map((n) => n.tick)
      expect(new Set(ticks).size).toBe(ticks.length)
      const e = engine(sc.config, sc.seed, sc.script)
      e.step(sec(20))
      assertSafety(e.state)
    }
  })

  it('validates untrusted config and inputs', () => {
    expect(isRaftConfig(DEFAULT_RAFT_CONFIG)).toBe(true)
    expect(isRaftConfig({ ...DEFAULT_RAFT_CONFIG, nodes: 9 })).toBe(false)
    expect(isRaftConfig({ ...DEFAULT_RAFT_CONFIG, electionMinMs: 5000, electionMaxMs: 1000 })).toBe(false)
    expect(isRaftInput({ type: 'crashLeader' })).toBe(true)
    expect(isRaftInput({ type: 'partition', groups: [0, 1, 1] })).toBe(true)
    expect(isRaftInput({ type: 'partition', groups: ['a'] })).toBe(false)
    expect(isRaftInput({ type: 'crash', node: 11 })).toBe(false)
    expect(isRaftInput({ type: 'nope' })).toBe(false)
  })
})
