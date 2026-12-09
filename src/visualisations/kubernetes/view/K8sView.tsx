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
import { active, available, DEFAULT_K8S_CONFIG, isK8sConfig, isK8sInput, k8sModel, TICKS_PER_SECOND } from '../model'
import { K8S_SCENARIOS, type K8sScenario } from '../presets'
import { Cluster, PodDetails } from './Cluster'
import { K8sControls } from './Controls'

const REPLICA_SERIES = [
  { key: 'ready', label: 'tayyor pod’lar', color: 'var(--series-1)' },
  { key: 'desired', label: 'desired (Deployment)', color: 'var(--chart-text)', dashed: true },
]
const CPU_SERIES = [
  { key: 'util', label: 'CPU / requests', color: 'var(--series-1)' },
  { key: 'target', label: 'HPA maqsadi', color: 'var(--chart-text)', dashed: true },
]
const REQ_SERIES = [
  { key: 'ok', label: 'muvaffaqiyatli', color: 'var(--series-1)' },
  { key: 'err', label: 'xato', color: 'var(--series-2)' },
]
const POD_SERIES = [
  { key: 'pending', label: 'Pending', color: 'var(--series-1)' },
  { key: 'notReady', label: 'tayyor emas', color: 'var(--series-2)' },
]
const round = (v: number) => String(Math.round(v))
const percent = (v: number) => `${Math.round(v)}%`

function Stat({ label, value, hint, tone = '' }: { label: string; value: ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="card px-3 py-2" title={hint}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`font-mono text-lg font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  )
}

export default function K8sView() {
  const [scenario, setScenario] = useState<K8sScenario | null>(K8S_SCENARIOS[0])
  const [selected, setSelected] = useState<string | null>(null)
  const [engine] = useState(() => {
    const sc = K8S_SCENARIOS[0]
    const e = new SimulationEngine(k8sModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    return e
  })
  useEngine(engine)
  const player = usePlayer(engine, { ticksPerSecond: TICKS_PER_SECOND })

  const load = useCallback(
    (sc: K8sScenario) => {
      player.pause()
      engine.load(sc.config, sc.seed, sc.script)
      setScenario(sc)
      setSelected(null)
    },
    [engine, player],
  )

  useVizAdapter({
    capture: () => captureEngine(engine, scenario?.id ?? null),
    apply: (d) => {
      player.pause()
      setScenario(applyEngine(engine, d, K8S_SCENARIOS, { config: DEFAULT_K8S_CONFIG, seed: 'kubernetes' }, { config: isK8sConfig, input: isK8sInput }))
      setSelected(null)
      if (d.play === true) player.play()
    },
  })

  const s = engine.state
  const now = engine.tick / TICKS_PER_SECOND
  const act = active(s)
  const ready = act.filter(available).length
  const pending = act.filter((p) => p.phase === 'Pending').length
  const restarts = s.pods.reduce((a, p) => a + p.restarts, 0)
  const total = s.totals.ok + s.totals.err
  const errPct = total > 0 ? (s.totals.err / total) * 100 : 0

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {K8S_SCENARIOS.map((sc) => (
          <button key={sc.id} aria-pressed={sc.id === scenario?.id} title={sc.summary} onClick={() => load(sc)} className="chip">
            {sc.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={engine} player={player} />
      <NarrativeBanner scenario={scenario} tick={engine.tick} onSeek={(t) => engine.seek(t)} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Tayyor / desired" value={`${ready} / ${s.dep.replicas}`} tone={ready < s.dep.replicas ? 'text-amber-600' : ''} />
        <Stat label="CPU (requests’ga)" value={percent(s.now.util)} tone={s.now.util > 100 ? 'text-rose-600' : ''} hint="Tayyor pod’lar o‘rtachasi" />
        <Stat label="So‘rovlar" value={`${Math.round(s.now.ok + s.now.err)}/s`} />
        <Stat label="Xatolar hozir" value={`${Math.round(s.now.err)}/s`} tone={s.now.err > 0 ? 'text-rose-600' : ''} hint={`Jami: ${errPct.toFixed(1)}% so‘rovlar`} />
        <Stat label="Pending" value={pending} tone={pending > 0 ? 'text-amber-600' : ''} />
        <Stat label="Restarts" value={restarts} tone={restarts > 0 ? 'text-rose-600' : ''} hint="Hozirgi pod’lardagi qayta ishga tushishlar" />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Cluster s={s} now={now} selected={selected} onSelect={(n) => setSelected(n === selected ? null : n)} />
          {selected && <PodDetails s={s} name={selected} now={now} />}
          <div className="grid gap-4 lg:grid-cols-2">
            <MetricChart title="Replikalar" subtitle="pod’lar soni" data={s.history} series={REPLICA_SERIES} format={round} integer />
            <MetricChart title="CPU" subtitle="requests’ga nisbatan, %" data={s.history} series={CPU_SERIES} format={percent} />
            <MetricChart title="So‘rovlar" subtitle="so‘rov/s" data={s.history} series={REQ_SERIES} format={round} />
            <MetricChart title="Tayyor bo‘lmagan pod’lar" subtitle="soni" data={s.history} series={POD_SERIES} format={round} integer />
          </div>
        </div>
        <K8sControls engine={engine} />
      </div>

      <div className="card p-4">
        <h3 className="mb-2 text-sm font-semibold">Hodisalar</h3>
        <EventLog entries={engine.log} limit={40} />
      </div>
    </div>
  )
}
