import { Background, Controls, ReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useCallback, useEffect, useState } from 'react'
import { SimulationEngine } from '@/engine'
import { EventLog } from '@/player/EventLog'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { DEFAULT_KAFKA_CONFIG, kafkaModel, TICK_MS } from '../model'
import { FlowEdge } from './FlowEdge'
import { buildGraph } from './graph'
import { Inspector } from './Inspector'
import { nodeTypes } from './nodeTypes'
import type { Selection } from './selection'
import { Summary } from './Summary'

const edgeTypes = { flow: FlowEdge }

export default function KafkaView() {
  const [engine] = useState(() => new SimulationEngine(kafkaModel, DEFAULT_KAFKA_CONFIG, { seed: 'kafka' }))
  useEngine(engine)
  // Dev rejimida konsoldan sinash uchun: window.__kafka.dispatch({ type: 'killBroker', brokerId: 0 })
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __kafka: engine })
  }, [engine])
  const player = usePlayer(engine, { ticksPerSecond: 1000 / TICK_MS })
  const [selection, setSelection] = useState<Selection>(null)
  const onSelect = useCallback((s: Selection) => setSelection(s), [])

  const state = engine.state
  const graph = buildGraph({ state, selection, onSelect, playing: player.playing })

  return (
    <div className="flex flex-col gap-4">
      <PlayerControls engine={engine} player={player} />
      <Summary state={state} />

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="h-[640px] overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
          <ReactFlow
            nodes={graph.nodes}
            edges={graph.edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView
            fitViewOptions={{ padding: 0.08 }}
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
        <aside className="max-h-[640px] overflow-auto rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <Inspector state={state} selection={selection} />
        </aside>
      </div>

      <EventLog entries={engine.log} limit={80} />
    </div>
  )
}
