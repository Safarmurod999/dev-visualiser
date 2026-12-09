import type { SimulationModel } from '@/engine'

/**
 * PostgreSQL tranzaksiyalari (15-qadam): MVCC, izolyatsiya darajalari, qator qulflari, deadlock, VACUUM.
 *
 * Chekli model: config'dagi qadamlar ro'yxati (qaysi tranzaksiya qaysi buyruqni qachon yuboradi)
 * tick'ma-tick bajariladi. Har tick — bitta harakat: kutayotgan tranzaksiyani davom ettirish,
 * navbatdagi buyrug'ini bajarish yoki ro'yxatdagi keyingi qadam. Tasodif yo'q.
 *
 * Soddalashtirishlar: xid BEGIN'da beriladi (PostgreSQL'da birinchi yozuvda), SSI faqat
 * rw-bog'liqliklar bo'yicha (predikat qulflari jadval + shart darajasida), deadlock darhol aniqlanadi.
 */

export type TxName = 'T1' | 'T2' | 'T3'
export const TX_NAMES: TxName[] = ['T1', 'T2', 'T3']
export type SessionName = TxName | 'V'
export type Isolation = 'read-committed' | 'repeatable-read' | 'serializable'
export const ISOLATIONS: Isolation[] = ['read-committed', 'repeatable-read', 'serializable']
export const ISOLATION_LABEL: Record<Isolation, string> = {
  'read-committed': 'Read Committed',
  'repeatable-read': 'Repeatable Read',
  serializable: 'Serializable',
}

export type Value = number | string | boolean
export type Row = Record<string, Value>
export type Op = '=' | '!=' | '<' | '>' | '<=' | '>='
export interface Pred {
  col: string
  op: Op
  value: Value
}
/** Qiymat: literal, ustun + son (balance - 100) yoki ilova o'zgaruvchisi + son. */
export type Expr = Value | { col: string; add: number } | { var: string; add?: number }

export type Stmt =
  | { kind: 'begin' }
  | { kind: 'select'; table: string; where?: Pred; forUpdate?: boolean; agg?: 'count' | 'sum'; col?: string; into?: string }
  | { kind: 'update'; table: string; where: Pred; set: Record<string, Expr> }
  | { kind: 'insert'; table: string; values: Row }
  | { kind: 'delete'; table: string; where: Pred }
  | { kind: 'commit' }
  | { kind: 'rollback' }
  | { kind: 'vacuum'; table: string }

export interface Step {
  tx: SessionName
  stmt: Stmt
}

export interface TableDef {
  name: string
  columns: string[]
  /** Mantiqiy qator kaliti (versiyalar shu bo'yicha guruhlanadi). */
  key: string
}

export interface PgConfig {
  isolation: Isolation
  tables: TableDef[]
  rows: Record<string, Row[]>
  steps: Step[]
}

/** Qatorning bitta versiyasi (heap tuple). */
export interface Tuple {
  id: number
  table: string
  key: Value
  values: Row
  xmin: number
  xmax: number | null
  /** SELECT ... FOR UPDATE qulfi (xmax'siz). */
  lockedBy: number | null
  /** Yangiroq versiya (ctid zanjiri). */
  next: number | null
  removed: boolean
}

export interface Snapshot {
  xmin: number
  xmax: number
  xip: number[]
}

export type TxStatus = 'idle' | 'active' | 'blocked' | 'committed' | 'aborted'

export interface Tx {
  name: TxName
  xid: number | null
  status: TxStatus
  snapshot: Snapshot | null
  waitingFor: number | null
  pending: number | null
  backlog: number[]
  error: string | null
  vars: Record<string, Value>
  /** Kutib qolgan buyruq qayta bajarilganda o'sha snapshot ishlatiladi. */
  reuseSnap: boolean
  /** SSI: o'qilgan predikatlar. */
  reads: { table: string; where?: Pred }[]
}

export type ClogStatus = 'in-progress' | 'committed' | 'aborted'

export type ResultStatus = 'ok' | 'blocked' | 'error' | 'skipped' | 'queued'

export interface StepResult {
  status: ResultStatus
  text: string
  rows?: Row[]
  tick: number
  waited?: boolean
}

export interface PgEvent {
  tick: number
  step: number
  session: SessionName
  status: ResultStatus
  text: string
  rows?: Row[]
  resumed?: boolean
}

export interface PgState {
  config: PgConfig
  tuples: Tuple[]
  txs: Record<TxName, Tx>
  clog: Record<number, ClogStatus>
  nextXid: number
  cursor: number
  results: (StepResult | null)[]
  events: PgEvent[]
  /** SSI rw-bog'liqliklari: `from` o'qidi, `to` yozdi (from ko'rmagan versiya). */
  rw: { from: TxName; to: TxName }[]
  done: boolean
  /** Oxirgi harakat qilgan qadam (ko'rinishda ajratish uchun). */
  active: number | null
}

const BOOT_XID = 1
const FIRST_XID = 100

// --- Yordamchilar ---

export function evalPred(p: Pred | undefined, row: Row): boolean {
  if (!p) return true
  const v = row[p.col]
  switch (p.op) {
    case '=':
      return v === p.value
    case '!=':
      return v !== p.value
    case '<':
      return v < p.value
    case '>':
      return v > p.value
    case '<=':
      return v <= p.value
    case '>=':
      return v >= p.value
  }
}

function evalExpr(e: Expr, row: Row, vars: Record<string, Value>): Value {
  if (typeof e !== 'object') return e
  if ('col' in e) return Number(row[e.col]) + e.add
  const v = vars[e.var]
  return e.add !== undefined ? Number(v ?? 0) + e.add : (v ?? 0)
}

const fmtVal = (v: Value) => (typeof v === 'string' ? `'${v}'` : String(v))
const fmtPred = (p?: Pred) => (p ? ` WHERE ${p.col} ${p.op} ${fmtVal(p.value)}` : '')
function fmtExpr(e: Expr): string {
  if (typeof e !== 'object') return fmtVal(e)
  if ('col' in e) return e.add === 0 ? e.col : `${e.col} ${e.add < 0 ? '-' : '+'} ${Math.abs(e.add)}`
  return e.add ? `:${e.var} ${e.add < 0 ? '-' : '+'} ${Math.abs(e.add)}` : `:${e.var}`
}

/** Qadamning SQL ko'rinishi. */
export function sqlOf(stmt: Stmt): string {
  switch (stmt.kind) {
    case 'begin':
      return 'BEGIN'
    case 'commit':
      return 'COMMIT'
    case 'rollback':
      return 'ROLLBACK'
    case 'vacuum':
      return `VACUUM ${stmt.table}`
    case 'select': {
      const what = stmt.agg ? `${stmt.agg}(${stmt.agg === 'count' ? '*' : stmt.col})` : (stmt.col ?? '*')
      return `SELECT ${what} FROM ${stmt.table}${fmtPred(stmt.where)}${stmt.forUpdate ? ' FOR UPDATE' : ''}${stmt.into ? `  → :${stmt.into}` : ''}`
    }
    case 'update':
      return `UPDATE ${stmt.table} SET ${Object.entries(stmt.set)
        .map(([c, e]) => `${c} = ${fmtExpr(e)}`)
        .join(', ')}${fmtPred(stmt.where)}`
    case 'insert': {
      const cols = Object.keys(stmt.values)
      return `INSERT INTO ${stmt.table} (${cols.join(', ')}) VALUES (${cols.map((c) => fmtVal(stmt.values[c])).join(', ')})`
    }
    case 'delete':
      return `DELETE FROM ${stmt.table}${fmtPred(stmt.where)}`
  }
}

const statusOf = (s: PgState, xid: number): ClogStatus => (xid === BOOT_XID ? 'committed' : (s.clog[xid] ?? 'aborted'))

function xidVisible(s: PgState, xid: number, snap: Snapshot, own: number | null): boolean {
  if (xid === own) return true
  if (xid === BOOT_XID) return true
  return statusOf(s, xid) === 'committed' && xid < snap.xmax && !snap.xip.includes(xid)
}

/** MVCC ko'rinish qoidasi: versiya `snap` va `own` tranzaksiya uchun ko'rinadimi. */
export function tupleVisible(s: PgState, t: Tuple, snap: Snapshot, own: number | null): boolean {
  if (t.removed) return false
  if (!xidVisible(s, t.xmin, snap, own)) return false
  if (t.xmax === null) return true
  if (t.xmax === own) return false
  if (statusOf(s, t.xmax) === 'aborted') return true
  return !xidVisible(s, t.xmax, snap, own)
}

function inProgress(s: PgState): number[] {
  return Object.entries(s.clog)
    .filter(([, st]) => st === 'in-progress')
    .map(([x]) => Number(x))
}

function takeSnapshot(s: PgState, own: number | null): Snapshot {
  const xip = inProgress(s).filter((x) => x !== own)
  return { xmin: Math.min(s.nextXid, ...xip, own ?? Infinity), xmax: s.nextXid, xip }
}

/** Shu buyruq uchun snapshot: RC — har buyruqda yangi; RR/Serializable — birinchi buyruqda olinadi. */
function statementSnapshot(s: PgState, tx: Tx): Snapshot {
  if (tx.reuseSnap && tx.snapshot) return tx.snapshot
  if (s.config.isolation === 'read-committed' || !tx.snapshot) tx.snapshot = takeSnapshot(s, tx.xid)
  return tx.snapshot
}

/** Shu snapshot uchun tranzaksiya oxirgi ko'rinish ufqi (VACUUM uchun). */
export function vacuumHorizon(s: PgState): { horizon: number; holder: TxName | null } {
  let horizon = s.nextXid
  let holder: TxName | null = null
  for (const tx of Object.values(s.txs)) {
    if (tx.status !== 'active' && tx.status !== 'blocked') continue
    const h = Math.min(tx.xid ?? Infinity, tx.snapshot?.xmin ?? Infinity)
    if (h < horizon) {
      horizon = h
      holder = tx.name
    }
  }
  return { horizon, holder }
}

/** Versiya "o'lik" (hech kim ko'rmaydigan bo'lishi mumkin): o'chirgan tranzaksiya commit bo'lgan yoki yaratgani bekor qilingan. */
export function isDead(s: PgState, t: Tuple): boolean {
  if (t.removed) return false
  if (statusOf(s, t.xmin) === 'aborted') return true
  return t.xmax !== null && statusOf(s, t.xmax) === 'committed'
}

const txByXid = (s: PgState, xid: number): Tx | undefined => Object.values(s.txs).find((t) => t.xid === xid)

function ensureTx(s: PgState, tx: Tx) {
  if (tx.status !== 'idle') return
  tx.xid = s.nextXid++
  tx.status = 'active'
  s.clog[tx.xid] = 'in-progress'
}

function finish(s: PgState, tx: Tx, outcome: 'committed' | 'aborted', error: string | null = null) {
  if (tx.xid !== null) s.clog[tx.xid] = outcome
  tx.status = outcome
  tx.error = error
  tx.waitingFor = null
  tx.pending = null
}

/** Boshqa (tugamagan) tranzaksiya bu versiyani o'zgartirgan yoki qulflaganmi. */
function foreignHolder(s: PgState, t: Tuple, own: number): number | null {
  if (t.xmax !== null && t.xmax !== own && statusOf(s, t.xmax) === 'in-progress') return t.xmax
  if (t.lockedBy !== null && t.lockedBy !== own && statusOf(s, t.lockedBy) === 'in-progress') return t.lockedBy
  return null
}

type Outcome = { status: 'ok'; text: string; rows?: Row[] } | { status: 'blocked'; on: number; text: string } | { status: 'error'; text: string }

const SERIALIZE_UPDATE = 'ERROR: could not serialize access due to concurrent update'
const SERIALIZE_RW = 'ERROR: could not serialize access due to read/write dependencies among transactions'

/**
 * Yangilash/qulflash uchun nishon versiyani topadi: kutish kerak bo'lsa — 'blocked',
 * RR/Serializable'da parallel yangilangan bo'lsa — xato, RC'da eng yangi versiyani qayta tekshiradi.
 */
function resolveTarget(s: PgState, tx: Tx, t: Tuple, where: Pred | undefined): { tuple: Tuple | null } | { blocked: number } | { error: string } {
  const own = tx.xid!
  let cur: Tuple | undefined = t
  while (cur) {
    const holder = foreignHolder(s, cur, own)
    if (holder !== null) return { blocked: holder }
    if (cur.xmax !== null && cur.xmax !== own && statusOf(s, cur.xmax) === 'committed') {
      // parallel tranzaksiya qatorni yangiladi va commit qildi
      if (s.config.isolation !== 'read-committed') return { error: SERIALIZE_UPDATE }
      // EvalPlanQual: zanjir bo'ylab eng yangi versiyaga o'tib, shartni qayta tekshirish
      cur = cur.next !== null ? s.tuples[cur.next] : undefined
      if (cur && !evalPred(where, cur.values)) return { tuple: null }
      continue
    }
    return { tuple: cur }
  }
  return { tuple: null }
}

function visibleRows(s: PgState, table: string, snap: Snapshot, own: number | null, where?: Pred): Tuple[] {
  return s.tuples.filter((t) => t.table === table && tupleVisible(s, t, snap, own) && evalPred(where, t.values))
}

// --- SSI (soddalashtirilgan) ---

const isSer = (s: PgState) => s.config.isolation === 'serializable'

function concurrent(a: Tx, b: Tx): boolean {
  return a.name !== b.name && a.xid !== null && b.xid !== null && a.status !== 'aborted' && b.status !== 'aborted' && (a.status !== 'committed' || b.status !== 'committed')
}

function addRw(s: PgState, from: TxName, to: TxName) {
  if (from === to) return
  if (!s.rw.some((e) => e.from === from && e.to === to)) s.rw.push({ from, to })
}

/** O'qish: parallel tranzaksiya yozgan, lekin bizga ko'rinmaydigan versiyalar → rw-bog'liqlik. */
function ssiOnRead(s: PgState, tx: Tx, table: string, snap: Snapshot, where?: Pred) {
  tx.reads.push({ table, where })
  for (const t of s.tuples) {
    if (t.table !== table || t.removed || !evalPred(where, t.values)) continue
    for (const x of [t.xmin, t.xmax]) {
      if (x === null || x === tx.xid || x === BOOT_XID) continue
      const w = txByXid(s, x)
      if (!w || !concurrent(tx, w) || statusOf(s, x) === 'aborted') continue
      if (!xidVisible(s, x, snap, tx.xid)) addRw(s, tx.name, w.name)
    }
  }
}

/** Yozish: parallel tranzaksiya shu qatorni o'qigan bo'lsa → o'quvchi → yozuvchi. */
function ssiOnWrite(s: PgState, tx: Tx, table: string, rows: Row[]) {
  for (const r of Object.values(s.txs)) {
    if (!concurrent(tx, r)) continue
    if (r.reads.some((p) => p.table === table && rows.some((row) => evalPred(p.where, row)))) addRw(s, r.name, tx.name)
  }
}

// --- Buyruqlar ---

function execute(s: PgState, tx: Tx, stmt: Stmt): Outcome {
  if (tx.status === 'aborted' || tx.status === 'committed') {
    if (stmt.kind === 'commit' || stmt.kind === 'rollback') return { status: 'ok', text: 'ROLLBACK' }
    return { status: 'error', text: 'ERROR: current transaction is aborted, commands ignored until end of transaction block' }
  }
  if (stmt.kind === 'begin') {
    ensureTx(s, tx)
    return { status: 'ok', text: `BEGIN (xid ${tx.xid})` }
  }
  ensureTx(s, tx)
  const own = tx.xid!

  switch (stmt.kind) {
    case 'select': {
      const snap = statementSnapshot(s, tx)
      let rows = visibleRows(s, stmt.table, snap, own, stmt.where)
      if (stmt.forUpdate) {
        const targets: Tuple[] = []
        for (const t of rows) {
          const r = resolveTarget(s, tx, t, stmt.where)
          if ('blocked' in r) return { status: 'blocked', on: r.blocked, text: waitText(s, r.blocked) }
          if ('error' in r) return { status: 'error', text: r.error }
          if (r.tuple) targets.push(r.tuple)
        }
        for (const t of targets) t.lockedBy = own
        rows = targets
      }
      if (isSer(s)) ssiOnRead(s, tx, stmt.table, snap, stmt.where)
      if (stmt.agg) {
        const v = stmt.agg === 'count' ? rows.length : rows.reduce((a, t) => a + Number(t.values[stmt.col ?? ''] ?? 0), 0)
        if (stmt.into) tx.vars[stmt.into] = v
        return { status: 'ok', text: `${stmt.agg} = ${v}`, rows: [{ [stmt.agg]: v }] }
      }
      const keyCol = s.config.tables.find((d) => d.name === stmt.table)?.key ?? 'id'
      const out = rows.map((t) => (stmt.col ? { [keyCol]: t.key, [stmt.col]: t.values[stmt.col] } : { ...t.values }))
      if (stmt.into && stmt.col && rows[0]) tx.vars[stmt.into] = rows[0].values[stmt.col]
      return { status: 'ok', text: `${rows.length} qator`, rows: out }
    }
    case 'update':
    case 'delete': {
      const snap = statementSnapshot(s, tx)
      const candidates = visibleRows(s, stmt.table, snap, own, stmt.where)
      // 1-o'tish: hech narsani o'zgartirmasdan kutish/xatoni aniqlash (qayta bajarishda takrorlanmasin)
      const targets: Tuple[] = []
      for (const t of candidates) {
        const r = resolveTarget(s, tx, t, stmt.where)
        if ('blocked' in r) return { status: 'blocked', on: r.blocked, text: waitText(s, r.blocked) }
        if ('error' in r) return { status: 'error', text: r.error }
        if (r.tuple) targets.push(r.tuple)
      }
      const written: Row[] = []
      for (const t of targets) {
        t.xmax = own
        written.push(t.values)
        if (stmt.kind === 'update') {
          const values: Row = { ...t.values }
          for (const [c, e] of Object.entries(stmt.set)) values[c] = evalExpr(e, t.values, tx.vars)
          const nt: Tuple = { id: s.tuples.length, table: t.table, key: t.key, values, xmin: own, xmax: null, lockedBy: null, next: null, removed: false }
          t.next = nt.id
          s.tuples.push(nt)
          written.push(values)
        }
      }
      if (isSer(s)) ssiOnWrite(s, tx, stmt.table, written)
      return { status: 'ok', text: `${stmt.kind.toUpperCase()} ${targets.length}` }
    }
    case 'insert': {
      const def = s.config.tables.find((d) => d.name === stmt.table)
      const nt: Tuple = {
        id: s.tuples.length,
        table: stmt.table,
        key: stmt.values[def?.key ?? 'id'] ?? s.tuples.length,
        values: { ...stmt.values },
        xmin: own,
        xmax: null,
        lockedBy: null,
        next: null,
        removed: false,
      }
      s.tuples.push(nt)
      if (isSer(s)) ssiOnWrite(s, tx, stmt.table, [nt.values])
      return { status: 'ok', text: 'INSERT 0 1' }
    }
    case 'commit': {
      if (isSer(s)) {
        const out = s.rw.filter((e) => e.from === tx.name && s.txs[e.to].status === 'committed')
        const inc = s.rw.filter((e) => e.to === tx.name && s.txs[e.from].status !== 'aborted')
        if (out.length > 0 && inc.length > 0) {
          finish(s, tx, 'aborted', SERIALIZE_RW)
          return { status: 'error', text: SERIALIZE_RW }
        }
      }
      finish(s, tx, 'committed')
      return { status: 'ok', text: 'COMMIT' }
    }
    case 'rollback':
      finish(s, tx, 'aborted')
      return { status: 'ok', text: 'ROLLBACK' }
    case 'vacuum':
      return { status: 'error', text: 'VACUUM tranzaksiya ichida ishlamaydi' }
  }
}

function waitText(s: PgState, xid: number): string {
  const holder = txByXid(s, xid)
  return `kutmoqda: ${holder?.name ?? `xid ${xid}`} qator qulfini qo‘yib yuborsin`
}

function vacuum(s: PgState, table: string): string {
  const { horizon, holder } = vacuumHorizon(s)
  let removed = 0
  let kept = 0
  for (const t of s.tuples) {
    if (t.table !== table || !isDead(s, t)) continue
    const abortedInsert = statusOf(s, t.xmin) === 'aborted'
    if (abortedInsert || (t.xmax !== null && t.xmax < horizon)) {
      t.removed = true
      removed++
    } else kept++
  }
  return kept > 0
    ? `VACUUM: ${removed} ta o‘lik versiya o‘chirildi, ${kept} tasi qoldi (ufq xid ${horizon}${holder ? `, ${holder} ochiq` : ''})`
    : `VACUUM: ${removed} ta o‘lik versiya o‘chirildi`
}

// --- Rejalashtiruvchi ---

function record(s: PgState, tick: number, step: number, session: SessionName, o: { status: ResultStatus; text: string; rows?: Row[] }, resumed = false) {
  const prev = s.results[step]
  s.results[step] = { status: o.status, text: o.text, rows: o.rows, tick, waited: resumed || prev?.status === 'blocked' || undefined }
  s.events.push({ tick, step, session, status: o.status, text: o.text, rows: o.rows, resumed: resumed || undefined })
  s.active = step
}

/** Kutish grafida `start` dan boshlab yana o'ziga qaytish bormi. */
export function findCycle(s: PgState, start: TxName): TxName[] | null {
  const path: TxName[] = [start]
  let cur = s.txs[start]
  for (let i = 0; i < 4; i++) {
    if (cur.waitingFor === null) return null
    const next = txByXid(s, cur.waitingFor)
    if (!next) return null
    if (next.name === start) return path
    if (next.status !== 'blocked') return null
    path.push(next.name)
    cur = next
  }
  return null
}

function run(s: PgState, tick: number, idx: number, resumed = false) {
  const step = s.config.steps[idx]
  if (step.tx === 'V') {
    if (step.stmt.kind === 'vacuum') record(s, tick, idx, 'V', { status: 'ok', text: vacuum(s, step.stmt.table) })
    return
  }
  const tx = s.txs[step.tx]
  const wasEnded = tx.status === 'aborted' || tx.status === 'committed'
  const o = execute(s, tx, step.stmt)
  tx.reuseSnap = false
  if (o.status === 'blocked') {
    // buyruq qulf bo'shagach shu snapshot bilan davom etadi (RC'da ham)
    tx.reuseSnap = true
    tx.status = 'blocked'
    tx.waitingFor = o.on
    tx.pending = idx
    const cycle = findCycle(s, tx.name)
    if (cycle) {
      const text = `ERROR: deadlock detected — ${[...cycle, cycle[0]].join(' → ')}`
      finish(s, tx, 'aborted', text)
      record(s, tick, idx, tx.name, { status: 'error', text }, resumed)
      return
    }
    record(s, tick, idx, tx.name, { status: 'blocked', text: o.text }, resumed)
    return
  }
  if (o.status === 'error') {
    if (wasEnded) {
      record(s, tick, idx, tx.name, { status: 'skipped', text: o.text }, resumed)
      return
    }
    if (tx.status !== 'aborted') finish(s, tx, 'aborted', o.text)
    record(s, tick, idx, tx.name, { status: 'error', text: o.text }, resumed)
    return
  }
  if (tx.status === 'blocked') tx.status = 'active'
  tx.waitingFor = null
  tx.pending = null
  record(s, tick, idx, tx.name, o, resumed)
}

/** Bitta harakat. Hech narsa qolmasa — false. */
function advance(s: PgState, tick: number): boolean {
  s.active = null
  // 1) qulfni kutayotgan tranzaksiya: qulf egasi tugagan bo'lsa davom etadi
  for (const name of TX_NAMES) {
    const tx = s.txs[name]
    if (tx.status === 'blocked' && tx.waitingFor !== null && statusOf(s, tx.waitingFor) !== 'in-progress' && tx.pending !== null) {
      const idx = tx.pending
      tx.status = 'active'
      run(s, tick, idx, true)
      return true
    }
  }
  // 2) kutish paytida navbatga tushgan buyruqlar
  for (const name of TX_NAMES) {
    const tx = s.txs[name]
    if (tx.status !== 'blocked' && tx.backlog.length > 0) {
      run(s, tick, tx.backlog.shift()!)
      return true
    }
  }
  // 3) ro'yxatdagi keyingi qadam
  while (s.cursor < s.config.steps.length) {
    const idx = s.cursor++
    const step = s.config.steps[idx]
    if (step.tx !== 'V' && s.txs[step.tx].status === 'blocked') {
      s.txs[step.tx].backlog.push(idx)
      s.results[idx] = { status: 'queued', text: `${step.tx} band: oldingi buyruq tugashini kutadi`, tick }
      continue
    }
    run(s, tick, idx)
    return true
  }
  return false
}

const newTx = (name: TxName): Tx => ({ name, xid: null, status: 'idle', snapshot: null, waitingFor: null, pending: null, backlog: [], error: null, vars: {}, reuseSnap: false, reads: [] })

export function initState(config: PgConfig): PgState {
  const cfg = structuredClone(config)
  const tuples: Tuple[] = []
  for (const def of cfg.tables) {
    for (const r of cfg.rows[def.name] ?? []) {
      tuples.push({ id: tuples.length, table: def.name, key: r[def.key], values: { ...r }, xmin: BOOT_XID, xmax: null, lockedBy: null, next: null, removed: false })
    }
  }
  return {
    config: cfg,
    tuples,
    txs: { T1: newTx('T1'), T2: newTx('T2'), T3: newTx('T3') },
    clog: {},
    nextXid: FIRST_XID,
    cursor: 0,
    results: cfg.steps.map(() => null),
    events: [],
    rw: [],
    done: cfg.steps.length === 0,
    active: null,
  }
}

export const pgModel: SimulationModel<PgState, PgConfig> = {
  id: 'postgres-tx',
  init: (config) => initState(config),
  onTick: (s, ctx) => {
    if (s.done) {
      s.active = null
      return
    }
    if (!advance(s, ctx.tick)) s.done = true
    // keyingi tick'da qiladigan ish qolmagan bo'lsa — tugadi
    if (!s.done && s.cursor >= s.config.steps.length) {
      const pending = TX_NAMES.some((n) => s.txs[n].backlog.length > 0 || (s.txs[n].status === 'blocked' && statusOf(s, s.txs[n].waitingFor ?? 0) !== 'in-progress'))
      if (!pending) s.done = true
    }
  },
}

/** Hamma qadamlarni bajarib, har qadam birinchi marta bajarilgan tick'ni qaytaradi (izohlar uchun). */
export function stepTicks(config: PgConfig): number[] {
  const s = initState(config)
  const ticks = config.steps.map(() => -1)
  for (let tick = 0; tick < config.steps.length * 3 + 5 && !s.done; tick++) {
    const before = s.events.length
    pgModel.onTick!(s, { tick, rng: null as never, schedule: () => {}, log: () => {} })
    for (const e of s.events.slice(before)) if (ticks[e.step] < 0) ticks[e.step] = tick
  }
  return ticks
}

/** Tranzaksiya ko'radigan qatorlar (ko'rinishda har tranzaksiya nuqtai nazari uchun). */
export function visibleTo(s: PgState, name: TxName, t: Tuple): boolean | null {
  const tx = s.txs[name]
  if (tx.status !== 'active' && tx.status !== 'blocked') return null
  const snap = tx.snapshot && s.config.isolation !== 'read-committed' ? tx.snapshot : takeSnapshot(s, tx.xid)
  return tupleVisible(s, t, snap, tx.xid)
}

export function xidStatus(s: PgState, xid: number): ClogStatus {
  return statusOf(s, xid)
}

export function txName(s: PgState, xid: number | null): string {
  if (xid === null) return ''
  if (xid === BOOT_XID) return 'boot'
  return txByXid(s, xid)?.name ?? String(xid)
}

// --- Ishonchsiz ma'lumotni tekshirish ---

export function isIsolation(v: unknown): v is Isolation {
  return ISOLATIONS.includes(v as Isolation)
}

/** Ulashilgan tartib: asl qadamlar indekslarining o'rin almashtirilishi bo'lishi kerak. */
export function isPermutation(order: unknown, n: number): order is number[] {
  if (!Array.isArray(order) || order.length !== n) return false
  const seen = new Set<number>()
  for (const v of order) {
    if (!Number.isInteger(v) || v < 0 || v >= n || seen.has(v)) return false
    seen.add(v)
  }
  return true
}

