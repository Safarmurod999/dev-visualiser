import { useCallback, useState, type ReactNode } from 'react'
import { Background, Controls, ReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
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
import { FlowEdge } from '@/visualisations/kafka/view/FlowEdge'
import { DEFAULT_LB_CONFIG, isLbConfig, isLbInput, lbModel, TICKS_PER_SECOND, type LbState } from '../model'
import { LB_SCENARIOS, type LbScenario } from '../presets'
import { LbControls } from './Controls'
import { buildLbGraph, type LbSelection } from './graph'
import { lbNodeTypes } from './nodeTypes'

const edgeTypes = { flow: FlowEdge }

const STATUS_SERIES = [
  { key: 'ok', label: '200 OK', color: 'var(--series-1)' },
  { key: 'errors', label: 'xato (5xx, 504)', color: 'var(--series-2)' },
  { key: 'limited', label: 'rad etildi (503)', color: 'var(--series-3)' },
]

function Stat({ label, value, hint, tone = '' }: { label: string; value: ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="card px-3 py-2" title={hint}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`font-mono text-lg font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  )
}

/** Oxirgi 10 soniyada so'rovlar backend'lar bo'yicha qanday taqsimlangani (bitta rang, nom bilan). */
function Distribution({ s }: { s: LbState }) {
  const last = s.history.slice(-20)
  const rows = s.backends.map((b) => ({ name: b.cfg.name, v: last.reduce((a, p) => a + (p.perBackend[b.cfg.name] ?? 0), 0) / Math.max(1, last.length) }))
  const total = rows.reduce((a, r) => a + r.v, 0)
  const max = Math.max(1, ...rows.map((r) => r.v))
  return (
    <figure className="card p-4">
      <figcaption className="mb-3 text-sm font-semibold">
        Taqsimot <span className="ml-2 text-xs font-normal text-slate-500">so‘rov/s, oxirgi 10 s</span>
      </figcaption>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.name} className="grid grid-cols-[72px_1fr_88px] items-center gap-2 text-xs">
            <span className="truncate font-mono">{r.name}</span>
            <span className="h-3 rounded-r-[4px] bg-slate-100 dark:bg-slate-800">
              <span className="block h-3 rounded-r-[4px]" style={{ width: `${(r.v / max) * 100}%`, background: 'var(--series-1)' }} />
            </span>
            <span className="text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {Math.round(r.v)} · {total > 0 ? Math.round((r.v / total) * 100) : 0}%
            </span>
          </li>
        ))}
      </ul>
    </figure>
  )
}

export default function LoadBalancerView() {
  const [scenario, setScenario] = useState<LbScenario | null>(LB_SCENARIOS[0])
  const [engine] = useState(() => {
    const sc = LB_SCENARIOS[0]
    const e = new SimulationEngine(lbModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    return e
  })
  useEngine(engine)
  const player = usePlayer(engine, { ticksPerSecond: TICKS_PER_SECOND })
  const [selection, setSelection] = useState<LbSelection>(null)
  /** ReactFlow har yuklashda qayta o'rnatiladi (fitView yangi topologiyaga). */
  const [loads, setLoads] = useState(0)

  const load = useCallback(
    (sc: LbScenario) => {
      player.pause()
      engine.load(sc.config, sc.seed, sc.script)
      setScenario(sc)
      setSelection(null)
      setLoads((n) => n + 1)
    },
    [engine, player],
  )

  useVizAdapter({
    capture: () => captureEngine(engine, scenario?.id ?? null),
    apply: (d) => {
      player.pause()
      setScenario(applyEngine(engine, d, LB_SCENARIOS, { config: DEFAULT_LB_CONFIG, seed: 'load-balancer' }, { config: isLbConfig, input: isLbInput }))
      setSelection(null)
      setLoads((n) => n + 1)
      if (d.play === true) player.play()
    },
  })

  const s = engine.state
  const graph = buildLbGraph(s, { tick: engine.tick, selection, onSelect: setSelection }, player.playing)
  const last = s.history.slice(-4)
  const avg = (k: 'ok' | 'errors' | 'limited' | 'p99') => last.reduce((a, p) => a + p[k], 0) / Math.max(1, last.length)
  const p99 = avg('p99')
  const errors = avg('errors')
  const okRate = avg('ok')
  const errShare = okRate + errors > 0 ? errors / (okRate + errors) : 0

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {LB_SCENARIOS.map((sc) => (
          <button key={sc.id} aria-pressed={sc.id === scenario?.id} title={sc.summary} onClick={() => load(sc)} className="chip">
            {sc.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={engine} player={player} />
      <NarrativeBanner scenario={scenario} tick={engine.tick} onSeek={(t) => engine.seek(t)} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Muvaffaqiyatli" value={`${Math.round(okRate)}/s`} hint="200 OK javoblar, oxirgi 2 s" />
        <Stat label="Xatolar" value={`${(errShare * 100).toFixed(1)}%`} tone={errShare > 0.05 ? 'text-rose-600' : errShare > 0 ? 'text-amber-600' : ''} hint="500, 502 va 504 ulushi" />
        <Stat label="p99 kechikish" value={formatMs(p99)} tone={p99 >= s.config.timeoutMs * 0.9 ? 'text-rose-600' : p99 > 400 ? 'text-amber-600' : ''} />
        <Stat label="504 (timeout)" value={s.totals[504]} tone={s.totals[504] > 0 ? 'text-rose-600' : ''} />
        <Stat label="502" value={s.totals[502]} tone={s.totals[502] > 0 ? 'text-rose-600' : ''} hint="Server yiqilganda yoki hamma server chiqarilganda" />
        <Stat label="503 (limit_req)" value={s.totals[503]} tone={s.totals[503] > 0 ? 'text-amber-600' : ''} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="h-[600px] overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/60 shadow-card dark:border-slate-800 dark:bg-slate-900/30 dark:shadow-none">
          <ReactFlow
            key={`${scenario?.id ?? 'custom'}-${loads}-${s.backends.length}`}
            nodes={graph.nodes}
            edges={graph.edges}
            nodeTypes={lbNodeTypes}
            edgeTypes={edgeTypes}
            fitView
            fitViewOptions={{ padding: '6%' }}
            nodesDraggable={false}
            nodesConnectable={false}
            onPaneClick={() => setSelection(null)}
            minZoom={0.3}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={24} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
        <div className="max-h-[600px] overflow-auto">
          <LbControls engine={engine} selection={selection} onSelect={setSelection} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <LatencyChart data={s.history} />
        <MetricChart title="Javoblar" subtitle="so‘rov/s, oxirgi 60 s" data={s.history} series={STATUS_SERIES} format={(v) => String(Math.round(v))} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Distribution s={s} />
        <div className="card p-4">
          <h3 className="mb-2 text-sm font-semibold">Hodisalar</h3>
          <EventLog entries={engine.log} limit={40} />
        </div>
      </div>
    </div>
  )
}
