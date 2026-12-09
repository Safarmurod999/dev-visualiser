import { useEffect, useRef } from 'react'
import { sqlOf, type PgState, type ResultStatus, type Row, type SessionName } from '../model'

const TONE: Record<ResultStatus, string> = {
  ok: 'text-slate-600 dark:text-slate-300',
  blocked: 'text-amber-700 dark:text-amber-300',
  error: 'text-rose-600 dark:text-rose-400',
  skipped: 'text-slate-400',
  queued: 'text-slate-400',
}
const CELL: Record<ResultStatus, string> = {
  ok: 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900',
  blocked: 'border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10',
  error: 'border-rose-300 bg-rose-50 dark:border-rose-500/40 dark:bg-rose-500/10',
  skipped: 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/50',
  queued: 'border-dashed border-slate-300 dark:border-slate-700',
}
const LABEL: Record<ResultStatus, string> = { ok: '', blocked: 'KUTMOQDA', error: 'XATO', skipped: 'O‘TKAZILDI', queued: 'NAVBATDA' }

const SESSION_LABEL: Record<SessionName, string> = { T1: 'T1', T2: 'T2', T3: 'T3', V: 'VACUUM' }

function RowsPreview({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return <span className="text-slate-400">(0 qator)</span>
  return (
    <span className="font-mono">
      {rows.slice(0, 3).map((r, i) => (
        <span key={i} className="mr-2 inline-block rounded bg-slate-100 px-1 dark:bg-slate-800">
          {Object.entries(r)
            .map(([k, v]) => `${k}=${String(v)}`)
            .join(' ')}
        </span>
      ))}
      {rows.length > 3 && <span className="text-slate-400">+{rows.length - 3}</span>}
    </span>
  )
}

/** Ketma-ketlik diagrammasi: har seans — ustun, har harakat — qator (bajarilish tartibida). */
export function Sequence({ s, sessions }: { s: PgState; sessions: SessionName[] }) {
  const cols = `2.25rem repeat(${sessions.length}, minmax(0, 1fr))`
  const executed = new Set(s.events.map((e) => e.step))
  const upcoming = s.config.steps.map((st, i) => ({ st, i })).filter(({ i }) => !executed.has(i) && s.results[i]?.status !== 'queued')
  const queued = s.config.steps.map((st, i) => ({ st, i })).filter(({ i }) => s.results[i]?.status === 'queued')
  const lastTick = s.events.length > 0 ? s.events[s.events.length - 1].tick : -1
  const listRef = useRef<HTMLOListElement>(null)
  // oxirgi harakat ko'rinib tursin (ro'yxat o'zi aylanadi, sahifa emas)
  useEffect(() => {
    const list = listRef.current
    const el = list?.querySelector<HTMLElement>('[data-current="true"]')
    if (list && el) list.scrollTop = Math.max(0, el.offsetTop - list.clientHeight / 2)
  }, [s.events.length])

  return (
    <section className="card overflow-hidden" aria-label="Ketma-ketlik diagrammasi">
      <div className="grid border-b border-slate-200 bg-slate-50 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900/60" style={{ gridTemplateColumns: cols }}>
        <div className="px-2 py-2 text-slate-400">#</div>
        {sessions.map((n) => (
          <div key={n} className="border-l border-slate-200 px-3 py-2 dark:border-slate-800">
            {SESSION_LABEL[n]}
          </div>
        ))}
      </div>
      <ol ref={listRef} className="relative max-h-[440px] overflow-auto">
        {s.events.map((e, k) => {
          const current = e.tick === lastTick
          return (
            <li
              key={k}
              data-current={current || undefined}
              className={`grid items-start border-b border-slate-100 text-xs last:border-0 dark:border-slate-800/70 ${current ? 'bg-sky-50/70 dark:bg-sky-500/[0.06]' : ''}`}
              style={{ gridTemplateColumns: cols }}
            >
              <div className="px-2 py-2 font-mono text-[10px] text-slate-400">{k + 1}</div>
              {sessions.map((n) => (
                <div key={n} className="min-w-0 border-l border-slate-100 px-2 py-1.5 dark:border-slate-800/70">
                  {e.session === n && (
                    <div className={`animate-fade-in rounded-md border px-2 py-1 ${CELL[e.status]}`}>
                      <code className="block font-mono text-[11px] leading-snug break-words text-slate-800 dark:text-slate-100">
                        {e.resumed ? <span className="mr-1 text-[10px] font-sans font-semibold text-emerald-600">davom etdi:</span> : null}
                        {sqlOf(s.config.steps[e.step].stmt)}
                      </code>
                      <div className={`mt-0.5 leading-snug ${TONE[e.status]}`}>
                        {LABEL[e.status] && <span className="mr-1 text-[10px] font-semibold tracking-wide">{LABEL[e.status]}</span>}
                        {e.rows && e.status === 'ok' ? <RowsPreview rows={e.rows} /> : <span>{e.text.replace(/^BEGIN /, '')}</span>}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </li>
          )
        })}
        {[...queued, ...upcoming].map(({ st, i }) => (
          <li key={`u${i}`} className="grid items-start border-b border-slate-100 text-xs opacity-45 last:border-0 dark:border-slate-800/70" style={{ gridTemplateColumns: cols }}>
            <div className="px-2 py-2 font-mono text-[10px] text-slate-400">·</div>
            {sessions.map((n) => (
              <div key={n} className="min-w-0 border-l border-slate-100 px-2 py-1.5 dark:border-slate-800/70">
                {st.tx === n && (
                  <div className={`rounded-md border px-2 py-1 ${CELL.queued}`}>
                    <code className="block font-mono text-[11px] break-words">{sqlOf(st.stmt)}</code>
                    {s.results[i]?.status === 'queued' && <div className="text-[10px] text-slate-500">seans band — kutmoqda</div>}
                  </div>
                )}
              </div>
            ))}
          </li>
        ))}
      </ol>
    </section>
  )
}
