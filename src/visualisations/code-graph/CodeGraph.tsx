import { Background, Controls, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useVizAdapter, resolveCode } from '@/share/bridge'
import { CodeEditor } from '@/ui/CodeEditor'
import { analyzeCode } from './analysis/analyze'
import type { CodeAnalysis } from './analysis/types'
import { GRAPH_SAMPLES } from './samples'
import { callElements, flowElements } from './view/elements'
import { edgeTypes, nodeTypes } from './view/types'

const card = 'rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
const chip = (active: boolean) =>
  `rounded-full border px-3 py-1 text-xs font-medium ${
    active
      ? 'border-sky-600 bg-sky-600 text-white'
      : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
  }`

type Tab = 'flow' | 'calls'
type Highlight = { from: number; to: number } | null

const LEGEND = [
  { color: '#059669', label: 'ha / keyingi' },
  { color: '#e11d48', label: 'yo‘q / xato' },
  { color: '#7c3aed', label: 'siklga qaytish', dashed: true },
  { color: '#0284c7', label: 'case' },
]

/** Kod o'zgarganda grafni qayta moslash (fitView). */
function FitOnChange({ token }: { token: string }) {
  const { fitView } = useReactFlow()
  useEffect(() => {
    const t = setTimeout(() => fitView({ padding: '6%', maxZoom: 1.1, duration: 200 }), 80)
    return () => clearTimeout(t)
  }, [token, fitView])
  return null
}

export default function CodeGraph() {
  const [code, setCode] = useState(GRAPH_SAMPLES[0].code)
  const [sampleId, setSampleId] = useState(GRAPH_SAMPLES[0].id)
  const deferred = useDeferredValue(code)
  const [lastGood, setLastGood] = useState<CodeAnalysis>(() => analyzeCode(GRAPH_SAMPLES[0].code))
  const current = useMemo(() => analyzeCode(deferred), [deferred])
  const analysis = current.error ? lastGood : current
  if (!current.error && current !== lastGood) setLastGood(current)

  const [tab, setTab] = useState<Tab>('flow')
  const [graphId, setGraphId] = useState('main')
  const [selected, setSelected] = useState<string | null>(null)
  const [highlight, setHighlight] = useState<Highlight>(null)
  const [cursorLine, setCursorLine] = useState<number | null>(null)
  const [showExternal, setShowExternal] = useState(false)

  const flow = analysis.flowcharts.find((f) => f.id === graphId) ?? analysis.flowcharts[0]
  const flowIds = useMemo(() => new Set(analysis.flowcharts.map((f) => f.id)), [analysis])

  const elements = useMemo((): { nodes: Node[]; edges: Edge[] } => {
    if (tab === 'calls') return callElements(analysis.callGraph, selected, showExternal, flowIds)
    return flow ? flowElements(flow, selected, cursorLine) : { nodes: [], edges: [] }
  }, [tab, analysis, flow, selected, cursorLine, showExternal, flowIds])

  const loadSample = (id: string) => {
    const s = GRAPH_SAMPLES.find((x) => x.id === id)
    if (!s) return
    setSampleId(s.id)
    setCode(s.code)
    setGraphId('main')
    setSelected(null)
    setHighlight(null)
  }

  const openFlow = (id: string) => {
    const f = analysis.flowcharts.find((x) => x.id === id)
    if (!f) return
    setTab('flow')
    setGraphId(id)
    setSelected(null)
    setHighlight({ from: f.line, to: f.line })
  }

  const lastClick = useRef({ id: '', at: 0 })
  const onNodeClick = (id: string, at: number) => {
    // Ikki marta bosish (call graph'da) — funksiyaning flowchart'ini ochadi
    const double = lastClick.current.id === id && at - lastClick.current.at < 400
    lastClick.current = { id, at }
    if (double && tab === 'calls' && flowIds.has(id) && id !== 'main') return openFlow(id)
    setSelected(id)
    if (tab === 'flow') {
      const n = flow?.nodes.find((x) => x.id === id)
      if (n) setHighlight({ from: n.line, to: n.endLine })
    } else {
      const n = analysis.callGraph.nodes.find((x) => x.id === id)
      setHighlight(n?.line ? { from: n.line, to: n.line } : null)
    }
  }

  useVizAdapter({
    capture: () => ({
      ...(code === GRAPH_SAMPLES.find((x) => x.id === sampleId)?.code ? { sample: sampleId } : { code }),
      tab,
      graph: graphId,
    }),
    apply: (d) => {
      const r = resolveCode(d, GRAPH_SAMPLES)
      if (r) {
        setCode(r.code)
        setSampleId(r.sampleId ?? '')
      }
      setTab(d.tab === 'calls' ? 'calls' : 'flow')
      setGraphId(typeof d.graph === 'string' ? d.graph : 'main')
      setSelected(null)
      setHighlight(null)
    },
  })

  const fitToken = `${tab}:${flow?.id}:${showExternal}:${deferred.length}:${elements.nodes.length}`

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm">
          Namuna
          <select
            aria-label="Namuna"
            className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
            value={sampleId}
            onChange={(e) => loadSample(e.target.value)}
          >
            {sampleId === '' && <option value="">Ulashilgan kod</option>}
            {GRAPH_SAMPLES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700" role="tablist">
          {(
            [
              ['flow', 'Flowchart'],
              ['calls', 'Call graph'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                setTab(id)
                setSelected(null)
              }}
              className={`rounded-md px-3 py-1 text-sm ${tab === id ? 'bg-sky-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col gap-2">
          <div className={`${card} h-[640px] overflow-hidden`}>
            <CodeEditor
              value={code}
              onChange={(v) => {
                setCode(v)
                setSelected(null)
                setHighlight(null)
              }}
              activeLine={highlight?.from ?? null}
              activeEndLine={highlight?.to ?? null}
              errorLine={current.error?.line ?? null}
              onCursorLine={setCursorLine}
              scrollToActive
            />
          </div>
          {current.error ? (
            <p className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:bg-rose-950 dark:text-rose-200" role="alert">
              {current.error.message}
              {current.error.line ? ` (${current.error.line}-qator)` : ''}. Diagramma oxirgi to‘g‘ri kod bo‘yicha ko‘rsatilmoqda.
            </p>
          ) : (
            <p className="text-xs text-slate-500">
              Kodni o‘zgartiring — diagramma darhol yangilanadi. Kursor turgan qator diagrammada sariq bilan belgilanadi.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          {tab === 'flow' ? (
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Funksiyalar">
              {analysis.flowcharts.map((f) => (
                <button key={f.id} className={chip(f.id === flow?.id)} onClick={() => openFlow(f.id)}>
                  {f.id === 'main' ? f.name : `ƒ ${f.name}`}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex min-h-7 flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input type="checkbox" checked={showExternal} onChange={(e) => setShowExternal(e.target.checked)} />
                O‘rnatilgan funksiyalarni ham ko‘rsatish (console.log, .map, …)
              </label>
              {selected && flowIds.has(selected) && selected !== 'main' && (
                <button className={`${chip(true)} ml-auto`} onClick={() => openFlow(selected)}>
                  Flowchart'ni ochish →
                </button>
              )}
            </div>
          )}
          <div className={`${card} relative h-[640px] overflow-hidden`}>
            <ReactFlowProvider>
              <ReactFlow
                nodes={elements.nodes}
                edges={elements.edges}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                fitView
                fitViewOptions={{ padding: '6%', maxZoom: 1.1 }}
                nodesDraggable={false}
                nodesConnectable={false}
                minZoom={0.2}
                zoomOnDoubleClick={false}
                onNodeClick={(e, n) => onNodeClick(n.id, e.timeStamp)}
                onPaneClick={() => {
                  setSelected(null)
                  setHighlight(null)
                }}
                proOptions={{ hideAttribution: true }}
              >
                <Background gap={24} />
                <Controls showInteractive={false} />
                <FitOnChange token={fitToken} />
              </ReactFlow>
            </ReactFlowProvider>
          </div>
          {tab === 'flow' ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
              {LEGEND.map((l) => (
                <span key={l.label} className="flex items-center gap-1.5">
                  <svg width="22" height="6" aria-hidden>
                    <line x1="0" y1="3" x2="22" y2="3" stroke={l.color} strokeWidth="2" strokeDasharray={l.dashed ? '4 3' : undefined} />
                  </svg>
                  {l.label}
                </span>
              ))}
              <span>Romb — shart, olti burchak — sikl, yashil — return, qizil — throw. Tugunni bosing — kod belgilanadi.</span>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">
              Strelka — chaqiruv (×N — necha joyda), sariq uzuq chiziq — callback sifatida uzatilgan. Funksiyani ikki marta bosing — uning
              flowchart'i ochiladi.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
