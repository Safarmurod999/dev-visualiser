import { BaseEdge, EdgeLabelRenderer, type Edge, type EdgeProps } from '@xyflow/react'
import { EDGE_COLORS, type PathEdgeData } from './elements'

/** dagre bergan nuqtalar orqali silliq chiziq. */
function smoothPath(points: { x: number; y: number }[]) {
  if (points.length === 0) return ''
  if (points.length === 2) return `M${points[0].x},${points[0].y} L${points[1].x},${points[1].y}`
  let d = `M${points[0].x},${points[0].y}`
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]
    const n = points[i + 1]
    const mx = i === points.length - 2 ? n.x : (p.x + n.x) / 2
    const my = i === points.length - 2 ? n.y : (p.y + n.y) / 2
    d += ` Q${p.x},${p.y} ${mx},${my}`
  }
  return d
}

export function PathEdge(props: EdgeProps<Edge<PathEdgeData>>) {
  const data = props.data
  if (!data) return null
  const color = EDGE_COLORS[data.tone]
  return (
    <>
      <BaseEdge
        id={props.id}
        path={smoothPath(data.points)}
        markerEnd={props.markerEnd}
        style={{ stroke: color, strokeWidth: 1.6, strokeDasharray: data.dashed ? '5 4' : undefined, opacity: 0.9 }}
      />
      {data.label && data.labelPos && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute rounded border bg-white px-1.5 py-px font-mono text-[10px] font-semibold dark:bg-slate-900"
            style={{
              transform: `translate(-50%, -50%) translate(${data.labelPos.x}px, ${data.labelPos.y}px)`,
              color,
              borderColor: color,
            }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
