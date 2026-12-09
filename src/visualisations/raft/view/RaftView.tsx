import { useCallback, useState, type ReactNode } from 'react'
import { SimulationEngine } from '@/engine'
import { EventLog } from '@/player/EventLog'
import { NarrativeBanner } from '@/player/NarrativeBanner'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { useVizAdapter } from '@/share/bridge'
import { applyEngine, captureEngine } from '@/share/engineShare'
import { currentLeader, DEFAULT_RAFT_CONFIG, isRaftConfig, isRaftInput, raftModel, TICKS_PER_SECOND } from '../model'
import { RAFT_SCENARIOS, type RaftScenario } from '../presets'
import { Cluster } from './Cluster'
import { RaftControls } from './Controls'
import { Logs } from './Logs'

function Stat({ label, value, hint, tone = '' }: { label: string; value: ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="card px-3 py-2" title={hint}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`font-mono text-lg font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  )
}

export default function RaftView() {
  const [scenario, setScenario] = useState<RaftScenario | null>(RAFT_SCENARIOS[0])
  const [engine] = useState(() => {
    const sc = RAFT_SCENARIOS[0]
    const e = new SimulationEngine(raftModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    return e
  })
  useEngine(engine)
  const player = usePlayer(engine, { ticksPerSecond: TICKS_PER_SECOND })
  const [selected, setSelected] = useState(0)

  const load = useCallback(
    (sc: RaftScenario) => {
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
      setScenario(applyEngine(engine, d, RAFT_SCENARIOS, { config: DEFAULT_RAFT_CONFIG, seed: 'raft' }, { config: isRaftConfig, input: isRaftInput }))
      if (d.play === true) player.play()
    },
  })

  const s = engine.state
  const leader = currentLeader(s)
  const L = leader >= 0 ? s.nodes[leader] : null
  const term = Math.max(...s.nodes.map((n) => n.term))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {RAFT_SCENARIOS.map((sc) => (
          <button key={sc.id} aria-pressed={sc.id === scenario?.id} title={sc.summary} onClick={() => load(sc)} className="chip">
            {sc.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={engine} player={player} />
      <NarrativeBanner scenario={scenario} tick={engine.tick} onSeek={(t) => engine.seek(t)} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Eng katta term" value={term} />
        <Stat label="Lider" value={L ? `${L.name} (t${L.term})` : 'yo‘q'} tone={L ? '' : 'text-amber-600'} />
        <Stat label="Commit index" value={s.committed.length} hint="Klasterda commit qilingan yozuvlar soni" />
        <Stat label="Saylovlar" value={s.stats.elections} />
        <Stat label="Xabarlar" value={`${s.stats.sent}`} hint={`yo‘qolgan: ${s.stats.lost}`} />
        <Stat
          label="Xavfsizlik"
          value={s.violations.length === 0 ? 'OK' : s.violations.length}
          tone={s.violations.length === 0 ? 'text-emerald-600' : 'text-rose-600'}
          hint="Bir term’da ikki lider, commit yo‘qolishi, log mos kelmasligi tekshiriladi"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 2xl:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
          <Cluster s={s} tick={engine.tick} selected={selected} onSelect={setSelected} />
          <div className="flex min-w-0 flex-col gap-4">
            <Logs s={s} />
            <div className="card p-4">
              <h3 className="mb-2 text-sm font-semibold">Hodisalar</h3>
              <EventLog entries={engine.log} limit={30} />
            </div>
          </div>
        </div>
        <div className="max-h-[900px] overflow-auto">
          <RaftControls engine={engine} selected={selected} onSelect={setSelected} />
        </div>
      </div>
    </div>
  )
}
