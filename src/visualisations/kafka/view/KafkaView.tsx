import { Background, Controls, ReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useCallback, useEffect, useState } from 'react'
import { SimulationEngine } from '@/engine'
import { EventLog } from '@/player/EventLog'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { applyEngine, captureEngine } from '@/share/engineShare'
import { useVizAdapter } from '@/share/bridge'
import { DEFAULT_KAFKA_CONFIG, kafkaModel, TICK_MS } from '../model'
import { getKafkaScenario, isKafkaConfig, isKafkaInput, KAFKA_SCENARIOS, type KafkaScenario } from '../scenarios'
import { ChaosPanel } from './ChaosPanel'
import { NarrativeBanner } from '@/player/NarrativeBanner'
import { ScenarioPanel } from './ScenarioPanel'
import { FlowEdge } from './FlowEdge'
import { buildGraph } from './graph'
import { ControlPanel } from './ControlPanel'
import { Inspector } from './Inspector'
import { MetricsCharts } from './MetricsCharts'
import { nodeTypes } from './nodeTypes'
import type { Selection } from './selection'
import { Summary } from './Summary'

const edgeTypes = { flow: FlowEdge }

type Tab = 'scenarios' | 'controls' | 'chaos' | 'inspector'
const TABS: [Tab, string][] = [
  ['scenarios', 'Ssenariylar'],
  ['controls', 'Boshqaruv'],
  ['chaos', 'Chaos'],
  ['inspector', 'Inspector'],
]

export default function KafkaView() {
  const [scenario, setScenario] = useState<KafkaScenario | null>(() => getKafkaScenario('healthy') ?? null)
  const [engine] = useState(() => {
    const sc = getKafkaScenario('healthy')!
    const e = new SimulationEngine(kafkaModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    return e
  })
  useEngine(engine)
  // Dev rejimida konsoldan sinash uchun: window.__kafka.dispatch({ type: 'killBroker', brokerId: 0 })
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __kafka: engine })
  }, [engine])
  const player = usePlayer(engine, { ticksPerSecond: 1000 / TICK_MS })
  const [selection, setSelection] = useState<Selection>(null)
  const [tab, setTab] = useState<Tab>('scenarios')
  const onSelect = useCallback((s: Selection) => {
    setSelection(s)
    if (s) setTab('inspector')
  }, [])

  const loadScenario = useCallback(
    (sc: KafkaScenario) => {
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
      const sc = applyEngine(engine, d, KAFKA_SCENARIOS, { config: DEFAULT_KAFKA_CONFIG, seed: 'kafka' }, {
        config: isKafkaConfig,
        input: isKafkaInput,
      })
      setScenario(sc)
      setSelection(null)
      setTab('scenarios')
      if (d.play === true) player.play()
    },
  })

  const state = engine.state
  const graph = buildGraph({ state, selection, onSelect, playing: player.playing })

  return (
    <div className="flex flex-col gap-4">
      <PlayerControls engine={engine} player={player} />
      <NarrativeBanner scenario={scenario} tick={engine.tick} onSeek={(t) => engine.seek(t)} />
      <Summary state={state} />

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="h-[640px] overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/60 shadow-card dark:border-slate-800 dark:bg-slate-900/30 dark:shadow-none">
          <ReactFlow
            nodes={graph.nodes}
            edges={graph.edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView
            fitViewOptions={{ padding: '5%' }}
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
        <aside className="flex max-h-[640px] flex-col overflow-hidden card">
          <div role="tablist" className="segmented m-2 mb-0 flex">
            {TABS.map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className="flex-1 !px-1.5 !py-1.5"
              >
                {label}
              </button>
            ))}
          </div>
          <div key={tab} className="flex-1 overflow-auto p-4">
            {tab === 'scenarios' && <ScenarioPanel engine={engine} current={scenario} onLoad={loadScenario} />}
            {tab === 'controls' && <ControlPanel engine={engine} />}
            {tab === 'chaos' && <ChaosPanel engine={engine} />}
            {tab === 'inspector' && <Inspector state={state} selection={selection} />}
          </div>
        </aside>
      </div>

      <MetricsCharts state={state} />

      <EventLog entries={engine.log} limit={80} />
    </div>
  )
}
