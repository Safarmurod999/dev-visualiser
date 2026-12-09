import { findCycle, txName, TX_NAMES, vacuumHorizon, type PgState, type TxName, type TxStatus } from '../model'

const STATUS: Record<TxStatus, { label: string; cls: string }> = {
  idle: { label: 'boshlanmagan', cls: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400' },
  active: { label: 'faol', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300' },
  blocked: { label: 'kutmoqda', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  committed: { label: 'COMMIT', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  aborted: { label: 'bekor qilindi', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' },
}

export function TxCards({ s, names }: { s: PgState; names: TxName[] }) {
  const { horizon, holder } = vacuumHorizon(s)
  return (
    <section className="card flex flex-col gap-3 p-4" aria-label="Tranzaksiyalar">
      <h3 className="text-sm font-semibold">Tranzaksiyalar</h3>
      {names.map((n) => {
        const tx = s.txs[n]
        const st = STATUS[tx.status]
        return (
          <div key={n} className="rounded-lg border border-slate-200 p-2.5 text-xs dark:border-slate-700">
            <div className="flex items-center gap-2">
              <span className="font-semibold">{n}</span>
              {tx.xid !== null && <span className="font-mono text-slate-500">xid {tx.xid}</span>}
              <span className={`ml-auto rounded px-1.5 py-0.5 text-[10px] font-medium ${st.cls}`}>{st.label}</span>
            </div>
            {tx.snapshot && (tx.status === 'active' || tx.status === 'blocked') && (
              <div className="mt-1 font-mono text-[11px] text-slate-500" title="Snapshot: xmin dan kichik hammasi tugagan, xmax va undan kattasi — kelajak, xip — o‘sha paytda ishlayotganlar">
                snapshot {tx.snapshot.xmin}:{tx.snapshot.xmax}:[{tx.snapshot.xip.join(',')}]
              </div>
            )}
            {Object.keys(tx.vars).length > 0 && (
              <div className="mt-1 font-mono text-[11px]">
                {Object.entries(tx.vars).map(([k, v]) => (
                  <span key={k} className="mr-2">
                    :{k} = {String(v)}
                  </span>
                ))}
              </div>
            )}
            {tx.status === 'blocked' && tx.waitingFor !== null && <div className="mt-1 text-amber-700 dark:text-amber-300">{txName(s, tx.waitingFor)} ni kutmoqda</div>}
            {tx.error && <div className="mt-1 leading-snug text-rose-600 dark:text-rose-400">{tx.error}</div>}
          </div>
        )
      })}
      <p className="text-[11px] text-slate-500">
        VACUUM ufqi: <span className="font-mono">xid {horizon}</span>
        {holder ? ` (${holder} ushlab turibdi)` : ''}
      </p>
    </section>
  )
}

const POS: Record<TxName, { x: number; y: number }> = { T1: { x: 50, y: 40 }, T2: { x: 210, y: 40 }, T3: { x: 130, y: 120 } }

/** Kutish grafi (wait-for graph) va Serializable'da rw-bog'liqliklar. */
export function WaitGraph({ s, names }: { s: PgState; names: TxName[] }) {
  const waits = names
    .map((n) => ({ from: n, to: s.txs[n].status === 'blocked' && s.txs[n].waitingFor !== null ? (txName(s, s.txs[n].waitingFor) as TxName) : null }))
    .filter((e): e is { from: TxName; to: TxName } => e.to !== null && TX_NAMES.includes(e.to))
  const cycle = names.some((n) => s.txs[n].status === 'blocked' && findCycle(s, n))
  const deadlockEvent = [...s.events].reverse().find((e) => e.text.includes('deadlock'))
  const ser = s.config.isolation === 'serializable'
  const h = names.includes('T3') ? 160 : 80

  const arrow = (a: TxName, b: TxName, offset: number) => {
    const p = POS[a]
    const q = POS[b]
    const dx = q.x - p.x
    const dy = q.y - p.y
    const len = Math.hypot(dx, dy) || 1
    const ux = dx / len
    const uy = dy / len
    const nx = -uy * offset
    const ny = ux * offset
    return { x1: p.x + ux * 24 + nx, y1: p.y + uy * 24 + ny, x2: q.x - ux * 26 + nx, y2: q.y - uy * 26 + ny }
  }

  return (
    <section className="card p-4" aria-label="Kutish grafi">
      <h3 className="text-sm font-semibold">Kutish grafi</h3>
      <svg viewBox={`0 0 260 ${h}`} className="mt-2 w-full max-w-xs" role="img" aria-label={waits.map((w) => `${w.from} ${w.to} ni kutadi`).join(', ') || 'Hech kim kutmayapti'}>
        <defs>
          <marker id="pg-wait" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className={cycle ? 'fill-rose-500' : 'fill-amber-500'} />
          </marker>
          <marker id="pg-rw" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="fill-violet-500" />
          </marker>
        </defs>
        {waits.map((w) => {
          const a = arrow(w.from, w.to, 5)
          return <line key={`w${w.from}`} {...a} strokeWidth={2} className={cycle ? 'stroke-rose-500' : 'stroke-amber-500'} markerEnd="url(#pg-wait)" />
        })}
        {ser &&
          s.rw.map((e) => {
            const a = arrow(e.from, e.to, -5)
            return <line key={`rw${e.from}${e.to}`} {...a} strokeWidth={1.5} strokeDasharray="4 3" className="stroke-violet-500" markerEnd="url(#pg-rw)" />
          })}
        {names.map((n) => {
          const st = s.txs[n].status
          const fill =
            st === 'blocked'
              ? 'fill-amber-100 stroke-amber-500 dark:fill-amber-500/20'
              : st === 'aborted'
                ? 'fill-rose-100 stroke-rose-500 dark:fill-rose-500/20'
                : st === 'committed'
                  ? 'fill-emerald-100 stroke-emerald-500 dark:fill-emerald-500/20'
                  : 'fill-white stroke-slate-300 dark:fill-slate-900 dark:stroke-slate-600'
          return (
            <g key={n}>
              <circle cx={POS[n].x} cy={POS[n].y} r={22} strokeWidth={2} className={fill} />
              <text x={POS[n].x} y={POS[n].y + 4} textAnchor="middle" className="fill-slate-700 text-[12px] font-semibold dark:fill-slate-200">
                {n}
              </text>
            </g>
          )
        })}
      </svg>
      <div className="mt-1 flex flex-col gap-0.5 text-[11px] text-slate-500">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-amber-500" /> A → B: A qulfni kutyapti, B ushlab turibdi
        </span>
        {ser && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0 w-4 border-t-2 border-dashed border-violet-500" /> rw: A o‘qidi, B yozdi (SSI)
          </span>
        )}
        {waits.length === 0 && <span>Hozir hech kim kutmayapti.</span>}
        {deadlockEvent && <span className="font-medium text-rose-600 dark:text-rose-400">Deadlock aniqlandi: {deadlockEvent.session} bekor qilindi.</span>}
      </div>
    </section>
  )
}
