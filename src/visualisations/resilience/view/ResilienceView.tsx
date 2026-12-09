import { useCallback, useState, type ReactNode } from 'react'
import { SimulationEngine } from '@/engine'
import { EventLog } from '@/player/EventLog'
import { NarrativeBanner } from '@/player/NarrativeBanner'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { useVizAdapter } from '@/share/bridge'
import { applyEngine, captureEngine } from '@/share/engineShare'
import { formatMs } from '@/ui/chartConfig'
import { LatencyChart, MetricChart } from '@/ui/charts'
import { DEFAULT_RESILIENCE_CONFIG, isResilienceConfig, isResilienceInput, resilienceModel, TICKS_PER_SECOND } from '../model'
import { RESILIENCE_SCENARIOS, type ResilienceScenario } from '../presets'
import { BreakerDiagram } from './BreakerDiagram'
import { ResControls } from './Controls'
import { Topology, type ResSelection } from './Topology'


const ANSWER_SERIES = [
  { key: 'ok', label: 'to‘liq javob', color: 'var(--series-1)' },
  { key: 'fallback', label: 'fallback', color: 'var(--series-3)' },
  { key: 'errors', label: 'xato', color: 'var(--series-2)' },
]
const LOAD_SERIES = [
  { key: 'users', label: 'foydalanuvchi so‘rovlari', color: 'var(--series-1)' },
  { key: 'loadC', label: 'C ga haqiqiy yuk', color: 'var(--series-2)' },
  { key: 'capacityC', label: 'C sig‘imi', color: 'var(--chart-text)', dashed: true },
]
const PEAK_SERIES = [{ key: 'peakC', label: 'eng yuqori 20 ms', color: 'var(--series-2)' }]
const round = (v: number) => String(Math.round(v))

function Stat({ label, value, hint, tone = '' }: { label: string; value: ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="card px-3 py-2" title={hint}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`font-mono text-lg font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  )
}

export default function ResilienceView() {
  const [scenario, setScenario] = useState<ResilienceScenario | null>(RESILIENCE_SCENARIOS[0])
  const [engine] = useState(() => {
    const sc = RESILIENCE_SCENARIOS[0]
    const e = new SimulationEngine(resilienceModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    return e
  })
  useEngine(engine)
  const player = usePlayer(engine, { ticksPerSecond: TICKS_PER_SECOND })
  const [selection, setSelection] = useState<ResSelection>(null)

  const load = useCallback(
    (sc: ResilienceScenario) => {
      player.pause()
      engine.load(sc.config, sc.seed, sc.script)
      setScenario(sc)
      setSelection(null)
    },
    [engine, player],
  )

  useVizAdapter({
    capture: () => captureEngine(engine, scenario?.id ?? null),
    apply: (d) => {
      player.pause()
      setScenario(
        applyEngine(engine, d, RESILIENCE_SCENARIOS, { config: DEFAULT_RESILIENCE_CONFIG, seed: 'resilience' }, { config: isResilienceConfig, input: isResilienceInput }),
      )
      setSelection(null)
      if (d.play === true) player.play()
    },
  })

  const s = engine.state
  const last = s.history.slice(-4)
  const avg = (k: 'ok' | 'errors' | 'fallback' | 'p99' | 'loadC' | 'users') => last.reduce((a, p) => a + p[k], 0) / Math.max(1, last.length)
  const total = avg('ok') + avg('fallback') + avg('errors')
  const errShare = total > 0 ? avg('errors') / total : 0
  const amp = avg('users') > 0 ? avg('loadC') / avg('users') : 0
  const p99 = avg('p99')

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {RESILIENCE_SCENARIOS.map((sc) => (
          <button key={sc.id} aria-pressed={sc.id === scenario?.id} title={sc.summary} onClick={() => load(sc)} className="chip">
            {sc.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={engine} player={player} />
      <NarrativeBanner scenario={scenario} tick={engine.tick} onSeek={(t) => engine.seek(t)} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="To‘liq javob" value={`${Math.round(avg('ok'))}/s`} />
        <Stat label="Fallback" value={`${Math.round(avg('fallback'))}/s`} tone={avg('fallback') > 0 ? 'text-emerald-600' : ''} />
        <Stat label="Xatolar" value={`${(errShare * 100).toFixed(0)}%`} tone={errShare > 0.1 ? 'text-rose-600' : errShare > 0 ? 'text-amber-600' : ''} />
        <Stat label="p99 kechikish" value={formatMs(p99)} tone={p99 >= s.config.userTimeoutMs * 0.9 ? 'text-rose-600' : p99 > 1000 ? 'text-amber-600' : ''} />
        <Stat
          label="Yuk ko‘paytmasi (C)"
          value={`×${amp.toFixed(1)}`}
          tone={amp > 2 ? 'text-rose-600' : amp > 1.2 ? 'text-amber-600' : ''}
          hint="C ga tushgan urinishlar / foydalanuvchi so‘rovlari"
        />
        <Stat label="Behuda ish" value={s.totals.wasted} hint="Chaqiruvchi timeout bilan ketganidan keyin bajarilgan ishlar" tone={s.totals.wasted > 0 ? 'text-amber-600' : ''} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Topology s={s} tick={engine.tick} playing={player.playing} selection={selection} onSelect={setSelection} />
          <div className="grid gap-4 md:grid-cols-2">
            <BreakerDiagram s={s} edge="BC" tick={engine.tick} />
            <BreakerDiagram s={s} edge="AB" tick={engine.tick} />
          </div>
        </div>
        <div className="max-h-[760px] overflow-auto">
          <ResControls engine={engine} selection={selection} onSelect={setSelection} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <LatencyChart data={s.history} subtitle="foydalanuvchi, oxirgi 60 s" />
        <MetricChart title="Javoblar" subtitle="so‘rov/s" data={s.history} series={ANSWER_SERIES} format={round} />
        <MetricChart title="C ga yuk" subtitle="so‘rov/s, retry’lar bilan" data={s.history} series={LOAD_SERIES} format={round} />
        <MetricChart title="C ga cho‘qqi yuk" subtitle="eng band 20 ms, so‘rov/s ga aylantirilgan" data={s.history} series={PEAK_SERIES} format={round} />
      </div>
      <div className="card p-4">
        <h3 className="mb-2 text-sm font-semibold">Hodisalar</h3>
        <EventLog entries={engine.log} limit={40} />
      </div>
    </div>
  )
}
