import { SimulationEngine } from '@/engine'
import { FiniteEngine } from '@/player/finiteEngine'
import {
  findCycle,
  initState,
  isDead,
  isIsolation,
  isPermutation,
  pgModel,
  sqlOf,
  stepTicks,
  tupleVisible,
  type Isolation,
  type PgConfig,
  type PgState,
} from './model'
import { PG_SCENARIOS } from './presets'

const sc = (id: string) => PG_SCENARIOS.find((s) => s.id === id)!.config

function runAll(config: PgConfig, isolation?: Isolation): PgState {
  const cfg: PgConfig = { ...structuredClone(config), ...(isolation ? { isolation } : {}) }
  const e = new SimulationEngine(pgModel, cfg, { seed: 0 })
  for (let i = 0; i < 200 && !e.state.done; i++) e.step()
  expect(e.state.done).toBe(true)
  return e.state
}

/** Jadvaldagi joriy (commit qilingan, o'chirilmagan) qiymat. */
function committed(s: PgState, table: string, key: number, col: string) {
  const snap = { xmin: s.nextXid, xmax: s.nextXid, xip: [] }
  return s.tuples.find((t) => t.table === table && t.key === key && tupleVisible(s, t, snap, null))?.values[col]
}
const rowsOf = (s: PgState, step: number) => s.results[step]?.rows ?? []
const firstVal = (s: PgState, step: number, col: string) => rowsOf(s, step)[0]?.[col]

describe('postgres-tx: MVCC basics', () => {
  it('formats SQL', () => {
    const steps = sc('lost-update').steps
    expect(sqlOf(steps[2].stmt)).toBe('SELECT balance FROM accounts WHERE id = 1  → :b')
    expect(sqlOf(steps[4].stmt)).toBe('UPDATE accounts SET balance = :b + 100 WHERE id = 1')
    expect(sqlOf(sc('non-repeatable-read').steps[3].stmt)).toBe('UPDATE accounts SET balance = balance - 200 WHERE id = 1')
  })

  it('assigns xids at BEGIN and creates a new version per UPDATE', () => {
    const s = runAll(sc('non-repeatable-read'))
    expect(s.txs.T1.xid).toBe(100)
    expect(s.txs.T2.xid).toBe(101)
    const versions = s.tuples.filter((t) => t.table === 'accounts' && t.key === 1)
    expect(versions).toHaveLength(2)
    expect(versions[0].xmax).toBe(101)
    expect(versions[1].xmin).toBe(101)
    expect(versions[0].next).toBe(versions[1].id)
    expect(isDead(s, versions[0])).toBe(true)
  })

  it('never shows uncommitted data (no dirty read)', () => {
    for (const iso of ['read-committed', 'repeatable-read', 'serializable'] as Isolation[]) {
      const s = runAll(sc('non-repeatable-read'), iso)
      expect(firstVal(s, 4, 'balance')).toBe(1000)
    }
  })
})

describe('postgres-tx: anomalies by isolation level', () => {
  it('non-repeatable read happens in RC, not in RR/Serializable', () => {
    const rc = runAll(sc('non-repeatable-read'), 'read-committed')
    expect([firstVal(rc, 2, 'balance'), firstVal(rc, 6, 'balance')]).toEqual([1000, 800])
    for (const iso of ['repeatable-read', 'serializable'] as Isolation[]) {
      const s = runAll(sc('non-repeatable-read'), iso)
      expect(firstVal(s, 6, 'balance')).toBe(1000)
    }
  })

  it('phantom appears in RC, not in RR', () => {
    const rc = runAll(sc('phantom'), 'read-committed')
    expect([firstVal(rc, 1, 'count'), firstVal(rc, 5, 'count')]).toEqual([2, 3])
    const rr = runAll(sc('phantom'), 'repeatable-read')
    expect(firstVal(rr, 5, 'count')).toBe(2)
  })

  it('lost update in RC; RR raises a serialization failure', () => {
    const rc = runAll(sc('lost-update'), 'read-committed')
    expect(rc.results[5]?.waited).toBe(true)
    expect(rc.txs.T2.status).toBe('committed')
    expect(committed(rc, 'accounts', 1, 'balance')).toBe(1050)

    const rr = runAll(sc('lost-update'), 'repeatable-read')
    expect(rr.results[5]?.status).toBe('error')
    expect(rr.results[5]?.text).toMatch(/concurrent update/)
    expect(rr.txs.T2.status).toBe('aborted')
    expect(rr.results[7]?.text).toBe('ROLLBACK')
    expect(committed(rr, 'accounts', 1, 'balance')).toBe(1100)
  })

  it('SELECT FOR UPDATE prevents the lost update', () => {
    const s = runAll(sc('lost-update-for-update'))
    expect(s.results[3]?.waited).toBe(true)
    expect(firstVal(s, 3, 'balance')).toBe(1100)
    expect(committed(s, 'accounts', 1, 'balance')).toBe(1150)
  })

  it('write skew in RR; Serializable aborts the second commit', () => {
    const rr = runAll(sc('write-skew'), 'repeatable-read')
    expect(rr.txs.T1.status).toBe('committed')
    expect(rr.txs.T2.status).toBe('committed')
    expect([committed(rr, 'doctors', 1, 'on_call'), committed(rr, 'doctors', 2, 'on_call')]).toEqual([false, false])

    const ser = runAll(sc('write-skew'), 'serializable')
    expect(ser.txs.T1.status).toBe('committed')
    expect(ser.txs.T2.status).toBe('aborted')
    expect(ser.results[7]?.text).toMatch(/read\/write dependencies/)
    expect(committed(ser, 'doctors', 2, 'on_call')).toBe(true)
    expect(ser.rw).toEqual(expect.arrayContaining([{ from: 'T1', to: 'T2' }, { from: 'T2', to: 'T1' }]))
  })

  it('Serializable does not abort harmless interleavings', () => {
    for (const id of ['non-repeatable-read', 'repeatable-read', 'phantom', 'vacuum-long-tx']) {
      const s = runAll(sc(id), 'serializable')
      expect(s.txs.T1.status).toBe('committed')
      expect(s.txs.T2.status).toBe('committed')
    }
  })
})

describe('postgres-tx: locks, deadlock, vacuum', () => {
  it('detects the deadlock and aborts one transaction', () => {
    const s = runAll(sc('deadlock'))
    expect(s.results[4]?.status).not.toBe('error')
    expect(s.results[5]?.status).toBe('error')
    expect(s.results[5]?.text).toMatch(/deadlock detected/)
    expect(s.txs.T2.status).toBe('aborted')
    expect(s.txs.T1.status).toBe('committed')
    expect(committed(s, 'accounts', 1, 'balance')).toBe(900)
    expect(committed(s, 'accounts', 2, 'balance')).toBe(600)
  })

  it('finds wait-for cycles', () => {
    const s = initState(sc('deadlock'))
    s.txs.T1 = { ...s.txs.T1, xid: 100, status: 'blocked', waitingFor: 101 }
    s.txs.T2 = { ...s.txs.T2, xid: 101, status: 'blocked', waitingFor: 100 }
    expect(findCycle(s, 'T2')).toEqual(['T2', 'T1'])
    s.txs.T1.waitingFor = null
    expect(findCycle(s, 'T2')).toBeNull()
  })

  it('a blocked session queues its next commands until it wakes', () => {
    const steps = structuredClone(sc('lost-update').steps)
    // T2 kutayotganda uning COMMIT'i T1 COMMIT'dan oldin keladi
    const order = [0, 1, 2, 3, 4, 5, 7, 6]
    const s = runAll({ ...sc('lost-update'), steps: order.map((i) => steps[i]) })
    expect(s.events.some((e) => e.step === 6 && e.session === 'T2')).toBe(true)
    expect(s.txs.T2.status).toBe('committed')
    expect(committed(s, 'accounts', 1, 'balance')).toBe(1050)
  })

  it('a long transaction holds back VACUUM', () => {
    const s = runAll(sc('vacuum-long-tx'))
    expect(s.results[7]?.text).toMatch(/0 ta o‘lik versiya o‘chirildi, 3 tasi qoldi/)
    expect(s.results[9]?.text).toMatch(/3 ta o‘lik versiya o‘chirildi/)
    expect(s.tuples.filter((t) => t.removed)).toHaveLength(3)
    expect(committed(s, 'accounts', 1, 'balance')).toBe(1030)
  })

  it('rolled back versions become dead immediately', () => {
    const s = runAll(sc('deadlock'))
    const t2Versions = s.tuples.filter((t) => t.xmin === s.txs.T2.xid)
    expect(t2Versions.length).toBeGreaterThan(0)
    for (const t of t2Versions) expect(isDead(s, t)).toBe(true)
  })
})

describe('postgres-tx: scenarios and engine', () => {
  it.each(PG_SCENARIOS.map((s) => [s.id, s] as const))('%s runs to the end deterministically', (_, scn) => {
    const a = runAll(scn.config)
    const b = runAll(scn.config)
    expect(a.events).toEqual(b.events)
    expect(a.results.every((r) => r !== null)).toBe(true)
    expect(scn.narrative.length).toBeGreaterThan(2)
    expect(() => structuredClone(a)).not.toThrow()
  })

  it('works with FiniteEngine (seek back and forth)', () => {
    const cfg = sc('deadlock')
    const f = new FiniteEngine(new SimulationEngine(pgModel, cfg, { seed: 0 }), (s) => s.done)
    expect(f.maxTick).toBeGreaterThan(cfg.steps.length - 1)
    f.seek(f.maxTick)
    expect(f.state.txs.T2.status).toBe('aborted')
    f.seek(2)
    expect(f.state.txs.T2.status).toBe('active')
  })

  it('computes step ticks for narrative', () => {
    const ticks = stepTicks(sc('lost-update'))
    expect(ticks.every((t) => t >= 0)).toBe(true)
    expect(ticks[0]).toBe(0)
  })

  it('validates shared values', () => {
    expect(isIsolation('serializable')).toBe(true)
    expect(isIsolation('read-uncommitted')).toBe(false)
    expect(isPermutation([2, 0, 1], 3)).toBe(true)
    expect(isPermutation([0, 0, 1], 3)).toBe(false)
    expect(isPermutation([0, 1], 3)).toBe(false)
  })
})
