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
import { cdnModel, DEFAULT_CDN_CONFIG, isCdnConfig, isCdnInput, originMs, REGIONS, TICKS_PER_SECOND } from '../model'
import { CDN_SCENARIOS, type CdnScenario } from '../presets'
import { CdnMap } from './CdnMap'
import { REGION_COLORS } from './colors'
import { CdnControls } from './Controls'

const ORIGIN_SERIES = [
  { key: 'origin', label: 'origin’ga so‘rovlar', color: 'var(--series-1)' },
  { key: 'cap', label: 'origin sig‘imi', color: 'var(--chart-text)', dashed: true },
]
const HIT_SERIES = [{ key: 'hit', label: 'hit ratio', color: 'var(--series-1)' }]
const ORIGIN_MS_SERIES = [{ key: 'originMs', label: 'origin javob vaqti', color: 'var(--series-1)' }]
const LAT_SERIES = REGIONS.map((r, i) => ({ key: `r${i}`, label: r.name, color: REGION_COLORS[i] }))
const round = (v: number) => String(Math.round(v))
const percent = (v: number) => `${Math.round(v)}%`
const ms = (v: number) => `${Math.round(v)} ms`

function Stat({ label, value, hint, tone = '' }: { label: string; value: ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="card px-3 py-2" title={hint}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`font-mono text-lg font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  )
}

export default function CdnView() {
  const [scenario, setScenario] = useState<CdnScenario | null>(CDN_SCENARIOS[0])
  const [engine] = useState(() => {
    const sc = CDN_SCENARIOS[0]
    const e = new SimulationEngine(cdnModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    return e
  })
  useEngine(engine)
  const player = usePlayer(engine, { ticksPerSecond: TICKS_PER_SECOND })

  const load = useCallback(
    (sc: CdnScenario) => {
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
      setScenario(applyEngine(engine, d, CDN_SCENARIOS, { config: DEFAULT_CDN_CONFIG, seed: 'cdn' }, { config: isCdnConfig, input: isCdnInput }))
      if (d.play === true) player.play()
    },
  })

  const s = engine.state
  const last = s.history.slice(-4)
  const avg = (f: (p: (typeof last)[number]) => number) => (last.length ? last.reduce((a, p) => a + f(p), 0) / last.length : 0)
  const hit = avg((p) => p.hit)
  const origin = avg((p) => p.origin)
  const userLat = s.edges.reduce((a, e, i) => a + e.latency * REGIONS[i].share, 0)
  const oms = originMs(s)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {CDN_SCENARIOS.map((sc) => (
          <button key={sc.id} aria-pressed={sc.id === scenario?.id} title={sc.summary} onClick={() => load(sc)} className="chip">
            {sc.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={engine} player={player} />
      <NarrativeBanner scenario={scenario} tick={engine.tick} onSeek={(t) => engine.seek(t)} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Hit ratio" value={percent(hit)} tone={hit < 30 && s.history.length > 2 ? 'text-rose-600' : ''} hint="Oxirgi 2 soniya, barcha edge’lar" />
        <Stat label="Origin yuki" value={`${Math.round(origin)}/s`} tone={origin > s.config.originCapacity ? 'text-rose-600' : ''} />
        <Stat label="Origin javob vaqti" value={ms(oms)} tone={oms > 150 ? 'text-amber-600' : ''} hint="Yuk sig‘imga yaqinlashganda o‘sadi" />
        <Stat label="O‘rtacha kechikish" value={ms(userLat)} hint="Mintaqalar trafik ulushi bilan o‘rtacha" />
        <Stat label="Cache-Control" value={s.config.cacheControl === 'no-store' ? 'no-store' : `${s.config.ttl} s`} tone={s.config.cacheControl === 'no-store' ? 'text-rose-600' : ''} />
        <Stat label="Virusli obyekt → origin" value={s.origin.viral} hint="Virusli obyekt uchun origin’ga borgan so‘rovlar" />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-4">
          <CdnMap s={s} />
          <div className="grid gap-4 lg:grid-cols-2">
            <MetricChart title="Origin yuki" subtitle="so‘rov/s" data={s.history} series={ORIGIN_SERIES} format={round} />
            <MetricChart title="Hit ratio" subtitle="barcha edge’lar" data={s.history} series={HIT_SERIES} format={percent} yDomain={[0, 100]} />
            <MetricChart title="Kechikish mintaqa bo‘yicha" subtitle="o‘rtacha, ms" data={s.history} series={LAT_SERIES} format={round} />
            <MetricChart title="Origin javob vaqti" subtitle="ms" data={s.history} series={ORIGIN_MS_SERIES} format={round} />
          </div>
        </div>
        <CdnControls engine={engine} />
      </div>

      <div className="card p-4">
        <h3 className="mb-2 text-sm font-semibold">Hodisalar</h3>
        <EventLog entries={engine.log} limit={40} />
      </div>
    </div>
  )
}
