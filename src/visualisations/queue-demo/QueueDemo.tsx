import { useState, type CSSProperties } from 'react'
import { SimulationEngine } from '@/engine'
import { EventLog } from '@/player/EventLog'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { useVizAdapter } from '@/share/bridge'
import { applyEngine, captureEngine } from '@/share/engineShare'
import { DEFAULT_QUEUE_CONFIG, queueModel, type QueueState } from './model'


export default function QueueDemo() {
  const [engine] = useState(() => new SimulationEngine(queueModel, DEFAULT_QUEUE_CONFIG, { seed: 'demo' }))
  useEngine(engine)
  const player = usePlayer(engine, { ticksPerSecond: 8 })
  useVizAdapter({
    capture: () => captureEngine(engine, null),
    apply: (d) => {
      player.pause()
      applyEngine(engine, d, [], { config: DEFAULT_QUEUE_CONFIG, seed: 'demo' })
      if (d.play === true) player.play()
    },
  })
  const s = engine.state

  return (
    <div className="flex flex-col gap-4">
      <PlayerControls engine={engine} player={player} />

      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <div className="card p-4">
          <Diagram s={s} />
        </div>
        <div className={`card p-4 flex flex-col gap-4`}>
          <h2 className="font-semibold">Parametrlar</h2>
          <Slider
            label="Kelish ehtimoli (har tick)"
            min={0}
            max={1}
            step={0.05}
            value={s.config.arrivalRate}
            onChange={(v) => engine.dispatch({ type: 'setArrivalRate', value: v })}
          />
          <Slider
            label="Qayta ishlash vaqti (tick)"
            min={1}
            max={20}
            step={1}
            value={s.config.serviceTime}
            onChange={(v) => engine.dispatch({ type: 'setServiceTime', value: v })}
          />
          <Slider
            label="Worker'lar soni"
            min={0}
            max={8}
            step={1}
            value={s.workers.length}
            onChange={(v) => engine.dispatch({ type: 'setWorkers', value: v })}
          />
          <p className="text-xs text-slate-500">
            O‘zgarishlar yoziladi: orqaga qaytib qayta o‘ynatsangiz, ular aynan shu tick’da takrorlanadi.
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <div className="card p-4">
          <Stats s={s} />
          <Sparkline values={s.history} max={s.config.capacity} />
        </div>
        <EventLog entries={engine.log} />
      </div>
    </div>
  )
}

function Diagram({ s }: { s: QueueState }) {
  const slots = s.config.capacity
  const W = 760
  const slotW = Math.min(18, (W - 260) / slots)
  const qx = 150
  return (
    <svg viewBox={`0 0 ${W} 260`} className="w-full" role="img" aria-label="Navbat diagrammasi">
      <g>
        <circle cx={60} cy={130} r={36} className="fill-violet-500" />
        <text x={60} y={135} textAnchor="middle" className="fill-white text-[13px] font-semibold">
          Producer
        </text>
      </g>
      <line x1={98} y1={130} x2={qx - 6} y2={130} className="stroke-slate-400" strokeWidth={2} markerEnd="url(#arrow)" />

      <rect x={qx} y={108} width={slots * slotW + 4} height={44} rx={6} className="fill-none stroke-slate-300 dark:stroke-slate-700" />
      {s.queue.map((job, i) => (
        <rect
          key={job.id}
          x={qx + 2 + (slots - 1 - i) * slotW}
          y={112}
          width={slotW - 2}
          height={36}
          rx={3}
          className={i >= slots * 0.8 ? 'fill-rose-500' : 'fill-sky-500'}
        />
      ))}
      <text x={qx} y={98} className="fill-slate-500 text-[12px]">
        Navbat: {s.queue.length}/{slots}
      </text>

      {s.workers.map((w, i) => {
        const n = s.workers.length
        const y = n === 1 ? 130 : 40 + (180 / Math.max(1, n - 1)) * i
        const x = W - 70
        return (
          <g key={w.id}>
            <line x1={qx + slots * slotW + 6} y1={130} x2={x - 30} y2={y} className="stroke-slate-300 dark:stroke-slate-700" />
            <rect x={x - 30} y={y - 14} width={90} height={28} rx={6} className={w.job ? 'fill-emerald-500' : 'fill-slate-300 dark:fill-slate-700'} />
            <text x={x + 15} y={y + 4} textAnchor="middle" className="fill-white text-[11px] font-medium">
              W{w.id} {w.job ? `#${w.job.id}` : 'bo‘sh'}
            </text>
          </g>
        )
      })}
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" className="fill-slate-400" />
        </marker>
      </defs>
    </svg>
  )
}

function Stats({ s }: { s: QueueState }) {
  const started = s.processed + s.workers.filter((w) => w.job).length
  const avgWait = started ? (s.totalWait / started).toFixed(1) : '0'
  const items = [
    ['Yaratildi', s.produced],
    ['Bajarildi', s.processed],
    ['Tashlandi', s.dropped],
    ['O‘rt. kutish', `${avgWait} tick`],
  ] as const
  return (
    <dl className="mb-3 grid grid-cols-4 gap-2">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-slate-500">{k}</dt>
          <dd className="font-mono text-lg tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function Sparkline({ values, max }: { values: number[]; max: number }) {
  const W = 400
  const H = 80
  const pts = values.map((v, i) => `${(i / 199) * W},${H - (v / max) * H}`).join(' ')
  return (
    <div>
      <p className="mb-1 text-xs text-slate-500">Navbat uzunligi (oxirgi 200 tick)</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-20 w-full" preserveAspectRatio="none">
        <polyline points={pts} fill="none" strokeWidth={2} className="stroke-sky-500" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  )
}

function Slider(props: {
  label: string
  min: number
  max: number
  step: number
  value: number
  onChange: (v: number) => void
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="flex justify-between">
        {props.label}
        <span className="font-mono tabular-nums">{props.value}</span>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="w-full"
        style={{ '--progress': `${((props.value - props.min) / Math.max(props.max - props.min, 1e-9)) * 100}%` } as CSSProperties}
      />
    </label>
  )
}
