import { useState } from 'react'
import { MetricChart } from '@/ui/charts'
import { Select, Slider } from '@/ui/controls'
import { breakEven, COMPOSITE_QUERIES, COMPOSITE_ROWS, costCurve, estimate } from '../planner'

const ROWS = [10_000, 100_000, 1_000_000, 10_000_000].map((v) => ({ value: v, label: v.toLocaleString('en-US').replace(/,/g, ' ') }))
const fmt = (n: number) => Math.round(n).toLocaleString('en-US').replace(/,/g, ' ')
const pct = (v: number) => `${Number(v.toFixed(v < 1 ? 2 : 1))}%`

function PlanCard({ title, cost, pages, detail, win }: { title: string; cost: number; pages: number; detail: string; win: boolean }) {
  return (
    <div className={`rounded-lg border p-3 ${win ? 'border-emerald-400 bg-emerald-50/60 dark:border-emerald-500/50 dark:bg-emerald-500/10' : 'border-slate-200 dark:border-slate-700'}`}>
      <div className="flex items-center gap-2 text-sm font-semibold">
        {title}
        {win && <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-medium text-white">planner tanlaydi</span>}
      </div>
      <div className="mt-1 font-mono text-lg font-semibold tabular-nums">{fmt(cost)}</div>
      <div className="text-[11px] text-slate-500">
        narx · {fmt(pages)} sahifa ({detail})
      </div>
    </div>
  )
}

export function PlannerPanel({ initial }: { initial: { rows: number; selectivity: number; correlation: number } }) {
  const [rows, setRows] = useState(initial.rows)
  const [sel, setSel] = useState(initial.selectivity * 100)
  const [corr, setCorr] = useState(initial.correlation)
  const e = estimate({ rows, selectivity: sel / 100, correlation: corr })
  const be = breakEven(rows, corr) * 100
  const curve = costCurve(rows, corr, 0.3)

  return (
    <section className="card flex flex-col gap-4 p-4" aria-label="Seq scan va index scan">
      <header>
        <h3 className="text-sm font-semibold">Seq scan yoki index scan?</h3>
        <p className="text-xs text-slate-500">
          <code className="font-mono">SELECT * FROM t WHERE k BETWEEN …</code> — jadvalda {fmt(e.tablePages)} sahifa (100 qator/sahifa), indeks balandligi {e.indexHeight}.
        </p>
      </header>
      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <Select label="Qatorlar" value={rows} options={ROWS} onChange={setRows} />
          <Slider label="Selektivlik" value={sel} min={0} max={30} step={0.1} format={pct} onCommit={setSel} delay={0} />
          <Slider label="Korrelyatsiya" value={corr} min={0} max={1} step={0.1} format={(v) => v.toFixed(1)} onCommit={setCorr} delay={0} />
          <p className="text-[11px] leading-snug text-slate-500">
            Korrelyatsiya 1 — jadval kalit tartibida yozilgan (ketma-ket o‘qiladi), 0 — tarqoq (har qator uchun tasodifiy sahifa).
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <PlanCard title="Seq scan" cost={e.seq.cost} pages={e.seq.pages} detail="hammasi ketma-ket" win={e.winner === 'seq'} />
            <PlanCard
              title="Index scan"
              cost={e.index.cost}
              pages={e.index.pages}
              detail={`indeks ${fmt(e.index.indexPages)} + jadval ${fmt(e.index.heapPages)}`}
              win={e.winner === 'index'}
            />
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {fmt(e.matching)} qator mos keladi. Index scan taxminan <b>{pct(be)}</b> selektivlikkacha arzonroq; undan keyin har qator uchun tasodifiy sahifa o‘qish butun
            jadvalni ketma-ket o‘qishdan qimmatga tushadi. (Oradagi holat uchun PostgreSQL ko‘pincha <b>bitmap scan</b> tanlaydi.)
          </p>
        </div>
      </div>
      <MetricChart
        title="Narx va selektivlik"
        subtitle="0–30%, planner birliklarida"
        data={curve}
        series={[
          { key: 'seq', label: 'seq scan', color: 'var(--series-1)' },
          { key: 'index', label: 'index scan', color: 'var(--series-2)' },
        ]}
        xFormat={(t) => `${Math.round(t)}%`}
        format={fmt}
        height={200}
      />
    </section>
  )
}

export function CompositePanel() {
  const [qid, setQid] = useState(COMPOSITE_QUERIES[0].id)
  const q = COMPOSITE_QUERIES.find((x) => x.id === qid) ?? COMPOSITE_QUERIES[0]
  return (
    <section className="card flex flex-col gap-3 p-4" aria-label="Composite indeks">
      <header>
        <h3 className="text-sm font-semibold">Composite indeks: (city, age)</h3>
        <p className="text-xs text-slate-500">Indeks yozuvlari avval city, keyin age bo‘yicha tartiblangan. Qaysi so‘rov indeksdan foydalana oladi?</p>
      </header>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="So‘rovlar">
        {COMPOSITE_QUERIES.map((x) => (
          <button key={x.id} className="chip font-mono" aria-pressed={x.id === qid} onClick={() => setQid(x.id)}>
            {x.sql}
          </button>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-[220px_minmax(0,1fr)]">
        <ol className="flex flex-col gap-px rounded-lg border border-slate-200 p-1 font-mono text-[11px] dark:border-slate-700">
          {COMPOSITE_ROWS.map((p, i) => {
            const scanned = q.scan ? q.scan(p) : true
            const match = q.match(p)
            return (
              <li
                key={i}
                className={`flex justify-between rounded px-2 py-0.5 ${
                  match ? 'bg-emerald-100 font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' : scanned ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300' : 'text-slate-400'
                }`}
              >
                <span>{p.city}</span>
                <span>{p.age}</span>
              </li>
            )
          })}
        </ol>
        <div className="flex flex-col gap-2 text-xs">
          <p className="leading-relaxed text-slate-700 dark:text-slate-200">{q.explain}</p>
          <p className="text-slate-500">
            O‘qilgan yozuvlar: <b className="font-mono">{q.scan ? COMPOSITE_ROWS.filter(q.scan).length : COMPOSITE_ROWS.length}</b> / {COMPOSITE_ROWS.length}, mos kelgani:{' '}
            <b className="font-mono">{COMPOSITE_ROWS.filter(q.match).length}</b>.
          </p>
          <div className="flex flex-wrap gap-3 text-[11px] text-slate-500">
            <span className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-200 dark:bg-emerald-500/40" /> mos keldi
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-amber-100 dark:bg-amber-500/30" /> o‘qildi, lekin mos emas
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}

