import { breakerFailureRate, EDGE_ENDS, TICK_MS, type BreakerState, type EdgeId, type ResilienceState } from '../model'

const POS: Record<BreakerState, { x: number; y: number; label: string }> = {
  closed: { x: 60, y: 70, label: 'Closed' },
  open: { x: 260, y: 70, label: 'Open' },
  'half-open': { x: 160, y: 150, label: 'Half-open' },
}
const R = 34

const FILL: Record<BreakerState, string> = {
  closed: 'fill-emerald-500',
  open: 'fill-rose-500',
  'half-open': 'fill-amber-400',
}

/** O'tish strelkasi: aylana chetidan chetigacha, ozgina egilgan. */
function Arrow({ from, to, label, bend = 0, lx = 0, ly = 0 }: { from: BreakerState; to: BreakerState; label: string; bend?: number; lx?: number; ly?: number }) {
  const a = POS[from]
  const b = POS[to]
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  const ux = dx / len
  const uy = dy / len
  const sx = a.x + ux * (R + 2)
  const sy = a.y + uy * (R + 2)
  const ex = b.x - ux * (R + 6)
  const ey = b.y - uy * (R + 6)
  const mx = (sx + ex) / 2 - uy * bend
  const my = (sy + ey) / 2 + ux * bend
  return (
    <g>
      <path d={`M${sx},${sy} Q${mx},${my} ${ex},${ey}`} fill="none" strokeWidth={1.5} className="stroke-slate-400 dark:stroke-slate-500" markerEnd="url(#cb-arrow)" />
      <text x={mx + lx} y={my + ly} textAnchor="middle" className="fill-slate-500 text-[10px] dark:fill-slate-400">
        {label}
      </text>
    </g>
  )
}

export function BreakerDiagram({ s, edge, tick }: { s: ResilienceState; edge: EdgeId; tick: number }) {
  const cfg = s.config.policies[edge].breaker
  const b = s.breakers[edge]
  const [from, to] = EDGE_ENDS[edge]
  const now = tick * TICK_MS
  const rate = breakerFailureRate(b)
  const left = b.state === 'open' ? Math.max(0, cfg.openMs - (now - b.openedAt)) : 0
  return (
    <figure className="card p-4">
      <figcaption className="mb-1 flex items-baseline justify-between text-sm font-semibold">
        <span>
          Circuit breaker: {from}→{to}
        </span>
        {!cfg.enabled && <span className="text-xs font-normal text-slate-500">o‘chiq</span>}
      </figcaption>
      <svg viewBox="0 0 320 200" className={`w-full max-w-sm ${cfg.enabled ? '' : 'opacity-40'}`} role="img" aria-label={`Breaker holati: ${b.state}`}>
        <defs>
          <marker id="cb-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="fill-slate-400 dark:fill-slate-500" />
          </marker>
        </defs>
        <Arrow from="closed" to="open" label={`xato ≥ ${Math.round(cfg.failureRate * 100)}%`} bend={-18} ly={-4} />
        <Arrow from="open" to="half-open" label={`${cfg.openMs / 1000} s kutish`} bend={-10} lx={58} ly={11} />
        <Arrow from="half-open" to="closed" label={`${cfg.probes} sinov OK`} bend={-10} lx={-26} />
        <Arrow from="half-open" to="open" label="sinov xato" bend={-22} lx={62} ly={20} />
        {(Object.keys(POS) as BreakerState[]).map((k) => {
          const p = POS[k]
          const active = cfg.enabled && b.state === k
          return (
            <g key={k}>
              <circle
                cx={p.x}
                cy={p.y}
                r={R}
                strokeWidth={active ? 3 : 1.5}
                className={active ? `${FILL[k]} stroke-white dark:stroke-slate-900` : 'fill-white stroke-slate-300 dark:fill-slate-900 dark:stroke-slate-700'}
              />
              <text x={p.x} y={p.y + 4} textAnchor="middle" className={`text-[12px] font-semibold ${active ? 'fill-white' : 'fill-slate-600 dark:fill-slate-300'}`}>
                {p.label}
              </text>
            </g>
          )
        })}
      </svg>
      {cfg.enabled && (
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
          {b.state === 'closed' && (
            <>
              Oynadagi xatolar: <b className="font-mono">{Math.round(rate * 100)}%</b> ({b.window.length} ta chaqiruv, kamida {cfg.minCalls} kerak)
            </>
          )}
          {b.state === 'open' && (
            <>
              Chaqiruvlar darhol rad etilmoqda. Half-open’gacha: <b className="font-mono">{(left / 1000).toFixed(1)} s</b>
            </>
          )}
          {b.state === 'half-open' && (
            <>
              Sinov: <b className="font-mono">{b.probeOk}</b>/{cfg.probes} muvaffaqiyatli, {b.probesInFlight} ta kutilmoqda
            </>
          )}
        </p>
      )}
    </figure>
  )
}
