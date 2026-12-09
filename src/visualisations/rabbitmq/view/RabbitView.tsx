import { Background, Controls, ReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useCallback, useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { SimulationEngine } from '@/engine'
import { EventLog } from '@/player/EventLog'
import { NarrativeBanner } from '@/player/NarrativeBanner'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { FlowEdge } from '@/visualisations/kafka/view/FlowEdge'
import { useVizAdapter } from '@/share/bridge'
import { applyEngine, captureEngine } from '@/share/engineShare'
import { DEFAULT_RABBIT_CONFIG, rabbitModel, TICK_MS, TICKS_PER_SECOND, type RabbitState } from '../model'
import { RABBIT_SCENARIOS, type RabbitScenario } from '../presets'
import { RabbitControls } from './Controls'
import { buildRabbitGraph, type RabbitSelection } from './graph'
import { rabbitNodeTypes } from './nodeTypes'

const edgeTypes = { flow: FlowEdge }
const card = 'rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
const AXIS = { stroke: 'var(--chart-grid)', tick: { fill: 'var(--chart-text)', fontSize: 11 }, tickLine: false } as const

function Stat({ label, value, tone = '' }: { label: string; value: string | number; tone?: string }) {
  return (
    <div className={`${card} px-3 py-2`}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`font-mono text-lg font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  )
}

/** Oxirgi 1 soniyadagi o'rtacha (xabar/s). */
function recentRate(s: RabbitState, key: 'published' | 'acked') {
  const h = s.history.slice(-TICKS_PER_SECOND)
  return h.reduce((a, p) => a + p[key], 0) / Math.max(1, h.length / TICKS_PER_SECOND)
}

function DepthChart({ state }: { state: RabbitState }) {
  const names = state.config.queues.map((q) => q.name)
  const data = state.history.filter((_, i, arr) => (arr.length - 1 - i) % 2 === 0).map((p) => ({ t: (p.tick * TICK_MS) / 1000, ...p.depth }))
  return (
    <figure className={`${card} p-4`}>
      <figcaption className="mb-2 text-sm font-semibold">
        Navbat uzunligi (ready) <span className="ml-2 text-xs font-normal text-slate-500">oxirgi 60 s</span>
      </figcaption>
      <div className="h-48">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 24, bottom: 0, left: -12 }}>
            <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
            <XAxis dataKey="t" {...AXIS} type="number" domain={['dataMin', 'dataMax']} tickFormatter={(v: number) => `${Math.round(v)}s`} />
            <YAxis {...AXIS} allowDecimals={false} />
            <Tooltip
              contentStyle={{ background: 'var(--chart-surface)', border: '1px solid var(--chart-grid)', borderRadius: 8, fontSize: 12 }}
              labelFormatter={(v) => `${Number(v).toFixed(1)} s`}
              isAnimationActive={false}
            />
            {names.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
            {names.map((n, i) => (
              <Line key={n} dataKey={n} name={n} stroke={`var(--series-${(i % 4) + 1})`} strokeWidth={2} dot={false} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  )
}

export default function RabbitView() {
  const [scenario, setScenario] = useState<RabbitScenario | null>(RABBIT_SCENARIOS[0])
  const [engine] = useState(() => {
    const sc = RABBIT_SCENARIOS[0]
    const e = new SimulationEngine(rabbitModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    return e
  })
  useEngine(engine)
  const player = usePlayer(engine, { ticksPerSecond: TICKS_PER_SECOND })
  const [selection, setSelection] = useState<RabbitSelection>(null)
  /** ReactFlow har yuklashda qayta o'rnatiladi (fitView yangi topologiyaga). */
  const [loads, setLoads] = useState(0)

  const load = useCallback(
    (sc: RabbitScenario) => {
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
      setScenario(applyEngine(engine, d, RABBIT_SCENARIOS, { config: DEFAULT_RABBIT_CONFIG, seed: 'rabbitmq' }))
      setSelection(null)
      setLoads((n) => n + 1)
      if (d.play === true) player.play()
    },
  })

  const s = engine.state
  const graph = buildRabbitGraph(s, { selection, onSelect: setSelection }, player.playing)
  const ready = Object.values(s.queues).reduce((a, q) => a + q.ready.length, 0)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {RABBIT_SCENARIOS.map((sc) => (
          <button
            key={sc.id}
            aria-pressed={sc.id === scenario?.id}
            title={sc.summary}
            onClick={() => load(sc)}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              sc.id === scenario?.id
                ? 'border-sky-600 bg-sky-600 text-white'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            {sc.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={engine} player={player} />
      <NarrativeBanner scenario={scenario} tick={engine.tick} onSeek={(t) => engine.seek(t)} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Yuborilmoqda" value={`${recentRate(s, 'published').toFixed(0)}/s`} />
        <Stat label="Ack’lanmoqda" value={`${recentRate(s, 'acked').toFixed(0)}/s`} />
        <Stat label="Navbatlarda" value={ready} tone={ready > 100 ? 'text-rose-600' : ready > 30 ? 'text-amber-600' : ''} />
        <Stat label="Jami ack" value={s.acked} />
        <Stat label="DLQ" value={s.dlqTotal} tone={s.dlqTotal > 0 ? 'text-rose-600' : ''} />
        <Stat label="Unroutable" value={s.unroutable} tone={s.unroutable > 0 ? 'text-amber-600' : ''} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="h-[600px] overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
          <ReactFlow
            key={`${scenario?.id ?? 'custom'}-${loads}`}
            nodes={graph.nodes}
            edges={graph.edges}
            nodeTypes={rabbitNodeTypes}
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
          <RabbitControls engine={engine} selection={selection} onSelect={setSelection} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <DepthChart state={s} />
        <div className={`${card} p-4`}>
          <h3 className="mb-2 text-sm font-semibold">Hodisalar</h3>
          <EventLog entries={engine.log} limit={40} />
        </div>
      </div>
    </div>
  )
}
