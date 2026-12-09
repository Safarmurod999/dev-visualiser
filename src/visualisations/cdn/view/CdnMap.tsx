import { REGIONS, type CdnState, type Edge } from '../model'
import { REGION_COLORS } from './colors'

// Sxema koordinatalari (foizda): taxminiy xarita joylashuvi
const POS = [
  { x: 68, y: 24 }, // Toshkent
  { x: 42, y: 18 }, // Frankfurt
  { x: 86, y: 58 }, // Singapur
  { x: 13, y: 30 }, // Virjiniya
]
const ORIGIN = { x: 26, y: 82 }
const SHIELD = { x: 58, y: 82 }

const pct = (v: number) => `${Math.round(v * 100)}%`

function EdgeCard({ edge, i, capacity }: { edge: Edge; i: number; capacity: number }) {
  const r = REGIONS[i]
  const fill = Math.min(1, edge.cache.length / capacity)
  return (
    <div
      className="card absolute bg-white dark:bg-slate-900 w-36 -translate-x-1/2 -translate-y-1/2 px-2.5 py-2 text-[11px] shadow-sm"
      style={{ left: `${POS[i].x}%`, top: `${POS[i].y}%`, borderColor: REGION_COLORS[i] }}
      role="group"
      aria-label={`${r.name} edge`}
    >
      <div className="flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: REGION_COLORS[i] }} />
        <span className="font-semibold">{r.name}</span>
        <span className="ml-auto text-[10px] text-slate-500">{pct(r.share)} trafik</span>
      </div>
      <div className="mt-1 flex justify-between font-mono tabular-nums">
        <span title="Hit ratio (oxirgi soniyalar)">hit {pct(edge.hitRatio)}</span>
        <span title="O‘rtacha javob vaqti">{Math.round(edge.latency)} ms</span>
      </div>
      <div className="mt-1 flex items-center gap-1.5" title={`Kesh: ${edge.cache.length} / ${capacity} obyekt`}>
        <span className="h-1 flex-1 rounded-full bg-slate-100 dark:bg-slate-800">
          <span className="block h-full rounded-full" style={{ width: pct(fill), background: REGION_COLORS[i] }} />
        </span>
        <span className="font-mono text-[10px] text-slate-500 tabular-nums">{edge.cache.length}</span>
      </div>
    </div>
  )
}

/** Mintaqalar sxemasi: edge'lar, shield va origin; chiziq qalinligi — origin tomonga ketayotgan so'rovlar. */
export function CdnMap({ s }: { s: CdnState }) {
  const c = s.config
  const shieldOn = c.shield && c.cacheControl !== 'no-store'
  const target = shieldOn ? SHIELD : ORIGIN
  const width = (rate: number) => Math.min(10, 1 + rate / 6)
  const util = s.origin.rate / c.originCapacity
  return (
    <figure className="card overflow-x-auto p-3" aria-label="CDN sxemasi">
      <figcaption className="mb-1 flex flex-wrap items-baseline gap-x-3 text-sm font-semibold">
        Mintaqalar
        <span className="text-xs font-normal text-slate-500">chiziq qalinligi — origin tomonga ketayotgan so‘rovlar</span>
      </figcaption>
      <div className="relative mx-auto aspect-[16/8] min-w-[620px]">
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {s.edges.map((e, i) => (
            <g key={i}>
              <line x1={POS[i].x} y1={POS[i].y} x2={target.x} y2={target.y} stroke={REGION_COLORS[i]} strokeOpacity={0.55} strokeWidth={width(e.upstreamRate)} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
            </g>
          ))}
          {shieldOn && <line x1={SHIELD.x} y1={SHIELD.y} x2={ORIGIN.x} y2={ORIGIN.y} className="stroke-slate-500" strokeWidth={width(s.shield.upstreamRate)} vectorEffect="non-scaling-stroke" strokeLinecap="round" />}
        </svg>
        {s.edges.map((e, i) => (
          <EdgeCard key={i} edge={e} i={i} capacity={c.capacity} />
        ))}
        <div
          className={`card absolute bg-white dark:bg-slate-900 w-40 -translate-x-1/2 -translate-y-1/2 px-2.5 py-2 text-[11px] ${util > 0.9 ? 'border-rose-400 dark:border-rose-500/60' : ''}`}
          style={{ left: `${ORIGIN.x}%`, top: `${ORIGIN.y}%` }}
          role="group"
          aria-label="Origin"
        >
          <div className="font-semibold">Origin · Frankfurt</div>
          <div className="mt-1 flex justify-between font-mono tabular-nums">
            <span>{Math.round(s.origin.rate)} / {c.originCapacity} so‘rov/s</span>
          </div>
          <div className="mt-1 h-1 rounded-full bg-slate-100 dark:bg-slate-800">
            <span className={`block h-full rounded-full ${util > 0.9 ? 'bg-rose-500' : 'bg-slate-500'}`} style={{ width: pct(Math.min(1, util)) }} />
          </div>
        </div>
        {shieldOn && (
          <div className="card absolute bg-white dark:bg-slate-900 w-36 -translate-x-1/2 -translate-y-1/2 px-2.5 py-2 text-[11px]" style={{ left: `${SHIELD.x}%`, top: `${SHIELD.y}%` }} role="group" aria-label="Origin shield">
            <div className="font-semibold">Origin shield</div>
            <div className="mt-1 flex justify-between font-mono tabular-nums">
              <span>hit {pct(s.shield.hitRatio)}</span>
              <span>{s.shield.cache.length} obyekt</span>
            </div>
          </div>
        )}
      </div>
    </figure>
  )
}
