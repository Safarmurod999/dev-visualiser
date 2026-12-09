import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from '@xyflow/react'
import { FLOW_COLORS } from './colors'
import type { FlowEdgeData } from './graph'

/** Xabarlar oqimini harakatlanuvchi nuqtalar bilan ko'rsatadi; zichlik tezlikka bog'liq. */
export function FlowEdge(props: EdgeProps<Edge<FlowEdgeData>>) {
  const [path, labelX, labelY] = getBezierPath(props)
  const data = props.data ?? { rate: 0, tone: 'produce' as const, playing: false }
  const color = FLOW_COLORS[data.tone]
  const active = data.rate > 0.05
  const dots = active ? Math.min(6, Math.max(1, Math.round(Math.sqrt(data.rate) * 2))) : 0
  const dur = 1.6

  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        style={{
          stroke: active ? color : 'var(--edge-idle, #cbd5e1)',
          strokeWidth: active ? 1 + Math.min(4, data.rate / 2) : 1,
          opacity: active ? 0.55 : 0.5,
        }}
      />
      {data.playing &&
        Array.from({ length: dots }, (_, i) => (
          <circle key={i} r={3.5} fill={color}>
            <animateMotion dur={`${dur}s`} begin={`${-(i * dur) / dots}s`} repeatCount="indefinite" path={path} />
          </circle>
        ))}
      {data.label && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, background: color }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
