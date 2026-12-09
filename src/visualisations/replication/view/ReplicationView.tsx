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
import { DEFAULT_REPLICATION_CONFIG, isReplicationConfig, isReplicationInput, MODE_LABEL, READ_POLICY_LABEL, replicationModel, TICKS_PER_SECOND } from '../model'
import { REPLICATION_SCENARIOS, type ReplicationScenario } from '../presets'
import { Cluster } from './Cluster'
import { NODE_COLORS } from './colors'
import { RepControls } from './Controls'

const ANSWER_SERIES = [
  { key: 'ok', label: 'tasdiqlangan', color: 'var(--series-1)' },
  { key: 'err', label: 'xato / timeout', color: 'var(--series-2)' },
]
const STALE_SERIES = [{ key: 'stale', label: 'eskirgan o‘qishlar', color: 'var(--series-2)' }]
const round = (v: number) => String(Math.round(v))

function Stat({ label, value, hint, tone = '' }: { label: string; value: ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="card px-3 py-2" title={hint}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`font-mono text-lg font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  )
}

export default function ReplicationView() {
  const [scenario, setScenario] = useState<ReplicationScenario | null>(REPLICATION_SCENARIOS[0])
  const [engine] = useState(() => {
    const sc = REPLICATION_SCENARIOS[0]
    const e = new SimulationEngine(replicationModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    return e
  })
  useEngine(engine)
  const player = usePlayer(engine, { ticksPerSecond: TICKS_PER_SECOND })

  const load = useCallback(
    (sc: ReplicationScenario) => {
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
      setScenario(
        applyEngine(engine, d, REPLICATION_SCENARIOS, { config: DEFAULT_REPLICATION_CONFIG, seed: 'replication' }, { config: isReplicationConfig, input: isReplicationInput }),
      )
      if (d.play === true) player.play()
    },
  })

  const s = engine.state
  const last = s.history.slice(-4)
  const avg = (k: 'ok' | 'err' | 'p99' | 'stale') => last.reduce((a, p) => a + p[k], 0) / Math.max(1, last.length)
  const p99 = avg('p99')
  const stale = avg('stale')
  const lagSeries = s.nodes.map((n, i) => ({ key: `l${i}`, label: n.id, color: NODE_COLORS[i] })).filter((_, i) => i !== s.leader)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {REPLICATION_SCENARIOS.map((sc) => (
          <button key={sc.id} aria-pressed={sc.id === scenario?.id} title={sc.summary} onClick={() => load(sc)} className="chip">
            {sc.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={engine} player={player} />
      <NarrativeBanner scenario={scenario} tick={engine.tick} onSeek={(t) => engine.seek(t)} />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
        <span>
          Rejim: <span className="font-semibold text-slate-700 dark:text-slate-200">{MODE_LABEL[s.config.mode]}</span>
          {s.config.mode === 'quorum' ? ` (ANY ${s.config.quorum})` : ''}
        </span>
        <span>
          O‘qish: <span className="font-semibold text-slate-700 dark:text-slate-200">{READ_POLICY_LABEL[s.config.readPolicy]}</span>
        </span>
        <span>
          Term: <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{s.term}</span>
        </span>
        <span>Failover: {s.totals.failovers}</span>
        <span>Fencing: {s.config.fencing ? 'yoqilgan' : 'o‘chirilgan'}</span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Tasdiqlangan yozuv" value={`${Math.round(avg('ok'))}/s`} />
        <Stat label="Yozish p99" value={formatMs(p99)} tone={p99 > 1000 ? 'text-rose-600' : p99 > 100 ? 'text-amber-600' : ''} hint="Klient commit tasdig‘ini qancha kutdi" />
        <Stat label="Xato / timeout" value={`${Math.round(avg('err'))}/s`} tone={avg('err') > 0 ? 'text-rose-600' : ''} />
        <Stat label="Eskirgan o‘qish" value={`${Math.round(stale)}%`} tone={stale > 10 ? 'text-amber-600' : ''} hint="Klient o‘z yozuvidan eski qiymatni o‘qidi" />
        <Stat label="Yo‘qolgan yozuvlar" value={s.totals.lost} tone={s.totals.lost > 0 ? 'text-rose-600' : ''} hint="Klientga tasdiqlangan, lekin failover/rewind’dan keyin bazada yo‘q" />
        <Stat label="Split-brain yozuvlari" value={s.totals.splitBrain} tone={s.totals.splitBrain > 0 ? 'text-rose-600' : ''} hint="Yangi lider bor paytda eski lider tasdiqlagan yozuvlar" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <Cluster engine={engine} />
        <div className="max-h-[900px] overflow-auto">
          <RepControls engine={engine} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <LatencyChart data={s.history} subtitle="yozish (commit) kechikishi, oxirgi 60 s" />
        <MetricChart title="Replikatsiya lag" subtitle="qo‘llanmagan eng eski yozuv yoshi" data={s.history} series={lagSeries} format={(v) => formatMs(v)} />
        <MetricChart title="Yozuvlar" subtitle="so‘rov/s" data={s.history} series={ANSWER_SERIES} format={round} />
        <MetricChart title="Eskirgan o‘qishlar" subtitle="read-after-write, %" data={s.history} series={STALE_SERIES} format={(v) => `${Math.round(v)}%`} yDomain={[0, 100]} />
      </div>

      <div className="card p-4">
        <h3 className="mb-2 text-sm font-semibold">Hodisalar</h3>
        <EventLog entries={engine.log} limit={40} />
      </div>
    </div>
  )
}
