import { hash32, keyPos, members, STRATEGY_LABEL, type ShardingState } from '../model'
import { NODE_COLORS } from './colors'

const SIZE = 380
const C = SIZE / 2
const R = 150
const MAX_DOTS = 900

const polar = (pos: number, r: number) => {
  const a = pos * Math.PI * 2 - Math.PI / 2
  return [C + r * Math.cos(a), C + r * Math.sin(a)] as const
}

/** Hash halqasi: tugunlarning (virtual) nuqtalari tashqarida, kalitlar ichkarida egasining rangida. */
export function Ring({ s }: { s: ShardingState }) {
  const consistent = s.config.strategy === 'consistent'
  const step = Math.max(1, Math.ceil(s.keys.length / MAX_DOTS))
  const showLabels = consistent && s.config.vnodes <= 4
  const dots: { x: number; y: number; owner: number; target: number; moving: boolean; hot: boolean }[] = []
  for (let k = 0; k < s.keys.length; k += step) {
    const id = s.keys[k]
    const lane = hash32(`lane:${id}`) % 5
    const [x, y] = polar(keyPos(id), R - 12 - lane * 7)
    dots.push({ x, y, owner: s.owner[k], target: s.target[k], moving: s.owner[k] !== s.target[k], hot: s.config.pattern === 'hot' && id === 0 })
  }
  const m = members(s.nodes)
  return (
    <figure className="card flex min-w-0 flex-col items-center gap-2 self-start p-3" aria-label="Hash halqasi">
      <figcaption className="self-start text-sm font-semibold">
        {consistent ? 'Hash halqasi' : 'Kalitlar halqada (hash bo‘yicha)'}
        <span className="ml-2 text-xs font-normal text-slate-500">
          {consistent ? `${m.length} tugun × ${s.config.vnodes} virtual nuqta` : 'hash % N: halqadagi joy egasini belgilamaydi — ranglar aralash'}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="w-full max-w-[420px]" role="img" aria-label={`${STRATEGY_LABEL[s.config.strategy]}: ${s.keys.length} kalit`}>
        <circle cx={C} cy={C} r={R} fill="none" stroke="var(--chart-grid)" strokeWidth={2} />
        {consistent &&
          s.ring.map((p, i) => {
            const [x1, y1] = polar(p.pos, R - 4)
            const [x2, y2] = polar(p.pos, R + (showLabels ? 14 : 10))
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={NODE_COLORS[p.node]} strokeWidth={showLabels ? 3 : 1.5} strokeLinecap="round" />
          })}
        {showLabels &&
          s.ring.map((p, i) => {
            const [x, y] = polar(p.pos, R + 26)
            return (
              <text key={`t${i}`} x={x} y={y} textAnchor="middle" dominantBaseline="central" className="fill-slate-700 text-[13px] font-semibold dark:fill-slate-200">
                {s.nodes[p.node].name}
              </text>
            )
          })}
        {dots.map((d, i) =>
          d.moving ? (
            <circle key={i} cx={d.x} cy={d.y} r={3.6} fill={NODE_COLORS[d.owner] ?? 'var(--chart-text)'} stroke={NODE_COLORS[d.target]} strokeWidth={2} />
          ) : (
            <circle key={i} cx={d.x} cy={d.y} r={d.hot ? 6 : 2.4} fill={NODE_COLORS[d.owner] ?? 'var(--chart-text)'} stroke={d.hot ? 'var(--chart-surface)' : undefined} strokeWidth={d.hot ? 2 : 0} />
          ),
        )}
        <text x={C} y={C - 8} textAnchor="middle" className="fill-slate-700 text-[14px] font-semibold dark:fill-slate-200">
          {STRATEGY_LABEL[s.config.strategy]}
        </text>
        <text x={C} y={C + 12} textAnchor="middle" className="fill-slate-500 text-[12px]">
          {s.keys.length} kalit{step > 1 ? ` (har ${step}-si)` : ''}
        </text>
        {s.queue.length > 0 && (
          <text x={C} y={C + 30} textAnchor="middle" className="fill-amber-600 text-[12px] font-medium">
            ko‘chmoqda: {s.queue.length}
          </text>
        )}
      </svg>
      <p className="self-start text-[11px] text-slate-500">
        Nuqta — kalit, rangi — hozirgi egasi. Halqali nuqta — ko‘chayotgan kalit (halqa rangi — yangi egasi).
        {s.config.pattern === 'hot' ? ' Katta nuqta — issiq kalit user:0.' : ''}
      </p>
    </figure>
  )
}

/** Diapazon sharding: ID o'qi bo'ylab diapazonlar va kalitlar. */
export function RangeBar({ s }: { s: ShardingState }) {
  const max = Math.max(s.nextId, 1)
  const pct = (v: number) => `${(Math.min(v, max) / max) * 100}%`
  const step = Math.max(1, Math.ceil(s.keys.length / 400))
  return (
    <figure className="card flex min-w-0 flex-col gap-2 self-start p-3" aria-label="ID diapazonlari">
      <figcaption className="text-sm font-semibold">
        ID diapazonlari
        <span className="ml-2 text-xs font-normal text-slate-500">qo‘shni ID’lar bitta shard’da; o‘ngda — eng yangi ID’lar</span>
      </figcaption>
      <div className="relative mt-5 h-12 rounded bg-slate-100 dark:bg-slate-800">
        {s.ranges.map((r) => {
          const hi = r.hi < 0 ? max : r.hi
          return (
            <div
              key={r.node}
              className="absolute inset-y-0 border-r-2 border-white dark:border-slate-950"
              style={{ left: pct(r.lo), width: `calc(${pct(hi)} - ${pct(r.lo)})`, background: `color-mix(in srgb, ${NODE_COLORS[r.node]} 28%, transparent)` }}
            >
              <span className="absolute -top-5 left-1 text-xs font-semibold text-slate-700 dark:text-slate-200">{s.nodes[r.node].name}</span>
            </div>
          )
        })}
        {s.keys
          .filter((_, k) => k % step === 0)
          .map((id, i) => {
            const k = i * step
            return (
              <div
                key={id}
                className="absolute top-1/2 h-5 w-px -translate-y-1/2"
                style={{ left: pct(id), background: NODE_COLORS[s.owner[k]] ?? 'var(--chart-text)', opacity: s.owner[k] !== s.target[k] ? 1 : 0.7 }}
              />
            )
          })}
      </div>
      <div className="flex justify-between font-mono text-[10px] text-slate-400">
        <span>0</span>
        <span>ID {s.nextId}</span>
      </div>
      <p className="text-[11px] text-slate-500">
        {s.config.pattern === 'sequential'
          ? 'Yangi yozuvlar ketma-ket ID oladi — hammasi eng o‘ngdagi diapazonga tushadi.'
          : 'Tugun qo‘shilganda eng yuklangan diapazon o‘rtasidan bo‘linadi.'}
      </p>
    </figure>
  )
}
