import { useCallback, useState } from 'react'
import { SimulationEngine } from '@/engine'
import { EventLog } from '@/player/EventLog'
import { NarrativeBanner } from '@/player/NarrativeBanner'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { useVizAdapter } from '@/share/bridge'
import { applyEngine, captureEngine } from '@/share/engineShare'
import { MetricChart } from '@/ui/charts'
import type { ChartSeries } from '@/ui/chartConfig'
import { ALGO_LABEL, DEFAULT_RATE_LIMITER_CONFIG, isRateLimiterConfig, isRateLimiterInput, rateLimiterModel, TICKS_PER_SECOND } from '../model'
import { RATE_LIMITER_SCENARIOS, type RateLimiterScenario } from '../presets'
import { RlControls } from './Controls'
import { LANE_COLORS } from './colors'
import { LaneCard } from './LaneCard'

export default function RateLimiterView() {
  const [scenario, setScenario] = useState<RateLimiterScenario | null>(RATE_LIMITER_SCENARIOS[0])
  const [engine] = useState(() => {
    const sc = RATE_LIMITER_SCENARIOS[0]
    const e = new SimulationEngine(rateLimiterModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    return e
  })
  useEngine(engine)
  const player = usePlayer(engine, { ticksPerSecond: TICKS_PER_SECOND })
  const [laneIdx, setLaneIdx] = useState(0)

  const load = useCallback(
    (sc: RateLimiterScenario) => {
      player.pause()
      engine.load(sc.config, sc.seed, sc.script)
      setScenario(sc)
      setLaneIdx(0)
    },
    [engine, player],
  )

  useVizAdapter({
    capture: () => captureEngine(engine, scenario?.id ?? null),
    apply: (d) => {
      player.pause()
      setScenario(
        applyEngine(engine, d, RATE_LIMITER_SCENARIOS, { config: DEFAULT_RATE_LIMITER_CONFIG, seed: 'rate-limiter' }, { config: isRateLimiterConfig, input: isRateLimiterInput }),
      )
      setLaneIdx(0)
      if (d.play === true) player.play()
    },
  })

  const s = engine.state
  const lanes = s.config.lanes
  const name = (i: number) => `${i + 1}: ${ALGO_LABEL[lanes[i].algo]}`
  const lane0 = lanes[0]
  const allowedSeries: ChartSeries[] = [
    { key: 'arrivals', label: 'kelgan', color: 'var(--chart-text)', dashed: true },
    ...lanes.map((_, i) => ({ key: `a${i}`, label: name(i), color: LANE_COLORS[i] })),
  ]
  const peakSeries: ChartSeries[] = lanes.map((_, i) => ({ key: `w${i}`, label: name(i), color: LANE_COLORS[i] }))
  const leaky = lanes.map((l, i) => (l.algo === 'leaky-bucket' ? i : -1)).filter((i) => i >= 0)
  const delaySeries: ChartSeries[] = leaky.map((i) => ({ key: `d${i}`, label: name(i), color: LANE_COLORS[i] }))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {RATE_LIMITER_SCENARIOS.map((sc) => (
          <button key={sc.id} aria-pressed={sc.id === scenario?.id} title={sc.summary} onClick={() => load(sc)} className="chip">
            {sc.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={engine} player={player} />
      <NarrativeBanner scenario={scenario} tick={engine.tick} onSeek={(t) => engine.seek(t)} />

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span>
              Kirish: <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{s.config.traffic.rate} r/s</span>
              {s.config.traffic.pattern === 'onoff' ? ' (to‘lqinli)' : ''}
            </span>
            {s.config.traffic.clients > 1 && <span>{s.config.traffic.clients} klient</span>}
            {s.config.traffic.instances > 1 && <span>{s.config.traffic.instances} API instance (tasodifiy taqsimot)</span>}
            <span>Bir xil so‘rovlar oqimi hamma yo‘lakka beriladi.</span>
          </div>
          {lanes.map((_, i) => (
            <LaneCard key={i} s={s} index={i} tick={engine.tick} selected={i === laneIdx} onSelect={() => setLaneIdx(i)} />
          ))}
        </div>
        <div className="max-h-[860px] overflow-auto">
          <RlControls engine={engine} laneIdx={laneIdx} onLane={setLaneIdx} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <MetricChart title="O‘tkazilgan so‘rovlar" subtitle="so‘rov/s" data={s.history} series={allowedSeries} />
        <MetricChart
          title="Istalgan oynada eng ko‘p"
          subtitle={lane0 ? `sirpanuvchi ${lane0.windowMs / 1000} s oynada, limit ${lane0.limit}` : undefined}
          data={s.history}
          series={peakSeries}
        />
        {delaySeries.length > 0 && <MetricChart title="Leaky bucket: navbatda kutish" subtitle="o‘rtacha, ms" data={s.history} series={delaySeries} format={(v) => `${Math.round(v)} ms`} />}
      </div>

      <div className="card p-4">
        <h3 className="mb-2 text-sm font-semibold">Hodisalar</h3>
        <EventLog entries={engine.log} limit={40} />
      </div>
    </div>
  )
}
