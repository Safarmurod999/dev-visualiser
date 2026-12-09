import { PHASE_LABEL, type Phase, type Resource } from '../model'

const PHASE_COLOR: Record<Phase, string> = {
  queue: 'var(--chart-grid)',
  tcp: 'var(--series-2)',
  tls: 'var(--series-7)',
  wait: 'var(--series-3)',
  download: 'var(--series-1)',
}
const PHASES: Phase[] = ['queue', 'tcp', 'tls', 'wait', 'download']

function niceStep(max: number): number {
  const raw = max / 6
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1)))
  for (const m of [1, 2, 5, 10]) if (raw <= m * pow) return m * pow
  return 10 * pow
}

const fmt = (v: number) => (v >= 1000 ? `${Number((v / 1000).toFixed(2))} s` : `${Math.round(v)} ms`)

function tooltip(r: Resource): string {
  const parts = r.segments.map((s) => `${PHASE_LABEL[s.phase]}: ${Math.round(s.to - s.from)} ms`)
  return `${r.name} · ${r.kb} KB · ulanish #${r.conn}\n${parts.join('\n')}\nJami: ${Math.round(r.done - r.discovered)} ms`
}

/** Sahifa yuklanishi "waterfall": har resurs — qator, bosqichlar — rangli bo'laklar, `now` gacha chiziladi. */
export function Waterfall({ resources, total, now, rttMs }: { resources: readonly Resource[]; total: number; now: number; rttMs: number }) {
  const max = Math.max(total, 1)
  const step = niceStep(max)
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step)
  const pct = (v: number) => `${(Math.min(v, max) / max) * 100}%`
  const rttMarks = rttMs > 0 && max / rttMs <= 40 ? Array.from({ length: Math.floor(max / rttMs) }, (_, i) => (i + 1) * rttMs) : []

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
        {PHASES.map((p) => (
          <span key={p} className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-3.5 rounded-sm" style={{ background: PHASE_COLOR[p] }} />
            {PHASE_LABEL[p]}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-px border-l border-dashed border-slate-400" />
          har RTT
        </span>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[520px]">
          <div className="grid grid-cols-[7.5rem_2rem_minmax(0,1fr)] items-end gap-x-2 border-b border-slate-200 pb-1 text-[10px] text-slate-500 dark:border-slate-700">
            <span>Resurs</span>
            <span>Ul.</span>
            <div className="relative h-3.5">
              {ticks.map((t) => (
                <span key={t} className="absolute -translate-x-1/2 font-mono tabular-nums first:translate-x-0" style={{ left: pct(t) }}>
                  {fmt(t)}
                </span>
              ))}
            </div>
          </div>
          <div className="relative">
          <ol aria-label="Resurslar yuklanishi">
            {resources.map((r) => {
              const visible = r.discovered >= 0 && r.discovered <= now
              return (
                <li key={r.id} className="grid grid-cols-[7.5rem_2rem_minmax(0,1fr)] items-center gap-x-2 py-[2px] text-[11px]" title={visible ? tooltip(r) : undefined}>
                  <span className={`truncate font-mono ${visible ? 'text-slate-700 dark:text-slate-200' : 'text-slate-300 dark:text-slate-600'}`}>{r.name}</span>
                  <span className="font-mono text-[10px] text-slate-500 tabular-nums">{visible && r.conn > 0 && r.reqSent <= now ? `#${r.conn}` : ''}</span>
                  <div className="relative h-3">
                    {visible &&
                      r.segments.map((s, i) =>
                        s.from < now ? (
                          <span
                            key={i}
                            className="absolute top-0 h-full first:rounded-l-sm last:rounded-r-sm"
                            style={{ left: pct(s.from), width: `calc(${pct(Math.min(s.to, now) - s.from)} + 1px)`, background: PHASE_COLOR[s.phase] }}
                          />
                        ) : null,
                      )}
                    {visible && r.done > 0 && r.done <= now && r.done / max <= 0.9 && (
                      <span
                        className="absolute top-0 pl-1 font-mono text-[9px] leading-3 text-slate-500 tabular-nums"
                        style={{ left: pct(r.done) }}
                      >
                        {Math.round(r.done)}
                      </span>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
            <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 left-[10.5rem]">
              {rttMarks.map((t) => (
                <span key={t} className="absolute inset-y-0 border-l border-dashed border-slate-300 dark:border-slate-700" style={{ left: pct(t) }} />
              ))}
              {now > 0 && now < max && <span className="absolute inset-y-0 border-l-2 border-sky-500" style={{ left: pct(now) }} />}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
