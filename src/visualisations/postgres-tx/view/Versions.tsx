import { isDead, txName, visibleTo, xidStatus, TX_NAMES, type PgState, type TableDef, type Tuple, type TxName } from '../model'

const XID_TONE = {
  committed: 'text-emerald-700 dark:text-emerald-300',
  'in-progress': 'text-amber-700 dark:text-amber-300',
  aborted: 'text-rose-600 line-through dark:text-rose-400',
} as const

function Xid({ s, xid }: { s: PgState; xid: number | null }) {
  if (xid === null) return <span className="text-slate-300 dark:text-slate-600">—</span>
  const st = xidStatus(s, xid)
  const name = txName(s, xid)
  return (
    <span className={`font-mono ${XID_TONE[st]}`} title={`xid ${xid}: ${st === 'committed' ? 'commit qilingan' : st === 'in-progress' ? 'davom etmoqda' : 'bekor qilingan'}`}>
      {xid}
      {name !== 'boot' && <span className="ml-1 text-[10px] font-sans">{name}</span>}
    </span>
  )
}

function stateOf(s: PgState, t: Tuple): { label: string; cls: string } {
  if (t.removed) return { label: 'tozalandi', cls: 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500' }
  if (isDead(s, t)) return { label: 'o‘lik', cls: 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300' }
  if (xidStatus(s, t.xmin) === 'in-progress') return { label: 'yangi (commit yo‘q)', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' }
  if (t.xmax !== null && xidStatus(s, t.xmax) === 'in-progress') return { label: 'yangilanmoqda', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' }
  return { label: 'jonli', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' }
}

function TableVersions({ s, def, viewers }: { s: PgState; def: TableDef; viewers: TxName[] }) {
  const tuples = s.tuples.filter((t) => t.table === def.name)
  const keys = [...new Set(tuples.map((t) => t.key))]
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-xs">
        <caption className="mb-1 text-left text-sm font-semibold">
          {def.name} <span className="text-xs font-normal text-slate-500">— har qatorning barcha versiyalari (heap)</span>
        </caption>
        <thead>
          <tr className="border-b border-slate-200 text-left text-[11px] text-slate-500 dark:border-slate-700">
            {def.columns.map((c) => (
              <th key={c} className="py-1 pr-3 font-medium">
                {c}
              </th>
            ))}
            <th className="py-1 pr-3 font-medium">xmin</th>
            <th className="py-1 pr-3 font-medium">xmax</th>
            <th className="py-1 pr-3 font-medium">holat</th>
            {viewers.map((v) => (
              <th key={v} className="py-1 pr-2 text-center font-medium" title={`${v} bu versiyani ko‘radimi`}>
                {v} ko‘radi
              </th>
            ))}
          </tr>
        </thead>
        {keys.map((k) => (
          <tbody key={String(k)} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
            {tuples
              .filter((t) => t.key === k)
              .map((t) => {
                const st = stateOf(s, t)
                return (
                  <tr key={t.id} className={t.removed ? 'opacity-40' : ''}>
                    {def.columns.map((c) => (
                      <td key={c} className={`py-1 pr-3 font-mono ${t.removed ? 'line-through' : ''}`}>
                        {String(t.values[c])}
                      </td>
                    ))}
                    <td className="py-1 pr-3">
                      <Xid s={s} xid={t.xmin} />
                    </td>
                    <td className="py-1 pr-3">
                      <Xid s={s} xid={t.xmax} />
                      {t.lockedBy !== null && xidStatus(s, t.lockedBy) === 'in-progress' && (
                        <span className="ml-1 rounded bg-violet-100 px-1 text-[10px] text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
                          FOR UPDATE: {txName(s, t.lockedBy)}
                        </span>
                      )}
                    </td>
                    <td className="py-1 pr-3">
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap ${st.cls}`}>{st.label}</span>
                    </td>
                    {viewers.map((v) => {
                      const vis = visibleTo(s, v, t)
                      return (
                        <td key={v} className="py-1 pr-2 text-center">
                          {vis === null ? (
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                          ) : vis ? (
                            <span className="font-semibold text-emerald-600" aria-label="ha">
                              ha
                            </span>
                          ) : (
                            <span className="text-slate-400" aria-label="yo‘q">
                              yo‘q
                            </span>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
          </tbody>
        ))}
      </table>
    </div>
  )
}

export function Versions({ s }: { s: PgState }) {
  const used = new Set(s.config.steps.map((st) => st.tx))
  const viewers = TX_NAMES.filter((n) => used.has(n))
  return (
    <section className="card flex flex-col gap-4 p-4" aria-label="Jadval versiyalari">
      {s.config.tables.map((def) => (
        <TableVersions key={def.name} s={s} def={def} viewers={viewers} />
      ))}
      <p className="text-[11px] leading-snug text-slate-500">
        <b>xmin</b> — versiyani yaratgan tranzaksiya, <b>xmax</b> — o‘chirgan/yangilagan. Rang: <span className="text-emerald-700 dark:text-emerald-300">commit</span>,{' '}
        <span className="text-amber-700 dark:text-amber-300">davom etmoqda</span>, <span className="text-rose-600 line-through">bekor qilingan</span>. “Ko‘radi” — shu tranzaksiyaning
        joriy snapshot’i bo‘yicha.
      </p>
    </section>
  )
}
