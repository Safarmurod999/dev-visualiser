import { useCallback, useState, type ReactNode } from 'react'
import { SimulationEngine } from '@/engine'
import { EventLog } from '@/player/EventLog'
import { NarrativeBanner } from '@/player/NarrativeBanner'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { useVizAdapter } from '@/share/bridge'
import { applyEngine, captureEngine } from '@/share/engineShare'
import { MetricChart } from '@/ui/charts'
import { DEFAULT_SHARDING_CONFIG, isShardingConfig, isShardingInput, members, shardingModel, TICKS_PER_SECOND } from '../model'
import { SHARDING_SCENARIOS, type ShardingScenario } from '../presets'
import { NODE_COLORS } from './colors'
import { ShardControls } from './Controls'
import { LoadBars } from './LoadBars'
import { RangeBar, Ring } from './Ring'

const ANSWER_SERIES = [
  { key: 'ok', label: 'xizmat qilindi', color: 'var(--series-1)' },
  { key: 'err', label: 'xato (yiqilgan / sig‘imdan oshgan)', color: 'var(--series-2)' },
]
const MOVING_SERIES = [{ key: 'moving', label: 'ko‘chirilishi kutilayotgan kalitlar', color: 'var(--series-1)' }]
const round = (v: number) => String(Math.round(v))

function Stat({ label, value, hint, tone = '' }: { label: string; value: ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="card px-3 py-2" title={hint}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`font-mono text-lg font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  )
}

export default function ShardingView() {
  const [scenario, setScenario] = useState<ShardingScenario | null>(SHARDING_SCENARIOS[0])
  const [engine] = useState(() => {
    const sc = SHARDING_SCENARIOS[0]
    const e = new SimulationEngine(shardingModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    return e
  })
  useEngine(engine)
  const player = usePlayer(engine, { ticksPerSecond: TICKS_PER_SECOND })

  const load = useCallback(
    (sc: ShardingScenario) => {
      player.pause()
      engine.load(sc.config, sc.seed, sc.script)
      setScenario(sc)
    },
    [engine, player],
  )

  useVizAdapter({
    capture: () => captureEngine(engine, scenario?.id ?? null),
    apply: (d) => {
      player.pause()
      setScenario(applyEngine(engine, d, SHARDING_SCENARIOS, { config: DEFAULT_SHARDING_CONFIG, seed: 'sharding' }, { config: isShardingConfig, input: isShardingInput }))
      if (d.play === true) player.play()
    },
  })

  const s = engine.state
  const last = s.history.slice(-4)
  const avg = (k: 'ok' | 'err' | 'imbalance') => last.reduce((a, p) => a + p[k], 0) / Math.max(1, last.length)
  const ch = s.changes[s.changes.length - 1]
  const movedPct = ch && ch.total > 0 ? Math.round((ch.moved / ch.total) * 100) : null
  const imb = avg('imbalance')
  const err = avg('err')
  const loadSeries = [
    ...s.nodes.map((n, i) => ({ key: `l${i}`, label: n.name, color: NODE_COLORS[i] })).filter((_, i) => s.nodes[i].member),
    { key: 'cap', label: 'sig‘im', color: 'var(--chart-text)', dashed: true },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {SHARDING_SCENARIOS.map((sc) => (
          <button key={sc.id} aria-pressed={sc.id === scenario?.id} title={sc.summary} onClick={() => load(sc)} className="chip">
            {sc.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={engine} player={player} />
      <NarrativeBanner scenario={scenario} tick={engine.tick} onSeek={(t) => engine.seek(t)} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Tugunlar" value={members(s.nodes).length} />
        <Stat label="Kalitlar" value={s.keys.length} />
        <Stat
          label="Oxirgi o‘zgarishda ko‘chdi"
          value={movedPct === null ? '—' : `${movedPct}%`}
          tone={movedPct !== null && movedPct >= 50 ? 'text-rose-600' : ''}
          hint={ch ? `${ch.label}: ${ch.moved} / ${ch.total} kalit` : 'Hali a’zolik o‘zgarmadi'}
        />
        <Stat label="Ko‘chmoqda" value={s.queue.length} tone={s.queue.length > 0 ? 'text-amber-600' : ''} />
        <Stat label="Xatolar" value={`${Math.round(err)}/s`} tone={err > 0 ? 'text-rose-600' : ''} />
        <Stat label="Nomutanosiblik" value={`×${imb.toFixed(1)}`} tone={imb > 1.8 ? 'text-amber-600' : ''} hint="Eng yuklangan tugun / o‘rtacha yuk" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
          {s.config.strategy === 'range' ? <RangeBar s={s} /> : <Ring s={s} />}
          <LoadBars engine={engine} />
        </div>
        <div className="max-h-[900px] overflow-auto">
          <ShardControls engine={engine} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <MetricChart title="Tugunlar yuki" subtitle="so‘rov/s" data={s.history} series={loadSeries} format={round} />
        <MetricChart title="So‘rovlar" subtitle="so‘rov/s" data={s.history} series={ANSWER_SERIES} format={round} />
        <MetricChart title="Qayta muvozanatlash" subtitle="navbatdagi kalitlar" data={s.history} series={MOVING_SERIES} format={round} />
        <section className="card p-4">
          <h3 className="mb-2 text-sm font-semibold">A’zolik o‘zgarishlari</h3>
          {s.changes.length === 0 ? (
            <p className="text-xs text-slate-500">Tugun qo‘shing yoki olib tashlang — bu yerda nechta kalit ko‘chgani chiqadi.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 font-medium">vaqt</th>
                  <th className="py-1 font-medium">o‘zgarish</th>
                  <th className="py-1 text-right font-medium">ko‘chgan</th>
                </tr>
              </thead>
              <tbody>
                {s.changes
                  .slice()
                  .reverse()
                  .map((c, i) => {
                    const p = c.total > 0 ? (c.moved / c.total) * 100 : 0
                    return (
                      <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="py-1 font-mono text-slate-500">{(c.t / 1000).toFixed(1)} s</td>
                        <td className="py-1">{c.label}</td>
                        <td className="py-1 text-right">
                          <span className="inline-flex items-center gap-2">
                            <span className="relative inline-block h-1.5 w-16 rounded bg-slate-100 dark:bg-slate-800">
                              <span className="absolute inset-y-0 left-0 rounded" style={{ width: `${p}%`, background: 'var(--series-1)' }} />
                            </span>
                            <span className="w-24 text-right font-mono tabular-nums">
                              {c.moved}/{c.total} ({Math.round(p)}%)
                            </span>
                          </span>
                        </td>
                      </tr>
                    )
                  })}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <div className="card p-4">
        <h3 className="mb-2 text-sm font-semibold">Hodisalar</h3>
        <EventLog entries={engine.log} limit={40} />
      </div>
    </div>
  )
}
