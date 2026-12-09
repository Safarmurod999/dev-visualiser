import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import type { CallNodeData, FlowNodeData } from './elements'

const handle = '!h-1 !w-1 !min-w-0 !border-0 !bg-transparent'

function Handles() {
  return (
    <>
      <Handle type="target" position={Position.Top} className={handle} isConnectable={false} />
      <Handle type="source" position={Position.Bottom} className={handle} isConnectable={false} />
    </>
  )
}

const ring = (selected: boolean, cursor: boolean) =>
  selected ? 'ring-2 ring-sky-500 ring-offset-2 ring-offset-white dark:ring-offset-slate-950' : cursor ? 'ring-2 ring-amber-400' : ''

const TONES = {
  stmt: 'border-slate-300 bg-white text-slate-800 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100',
  start: 'border-slate-700 bg-slate-800 text-white dark:border-slate-300 dark:bg-slate-200 dark:text-slate-900',
  end: 'border-slate-700 bg-slate-800 text-white dark:border-slate-300 dark:bg-slate-200 dark:text-slate-900',
  return: 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100',
  throw: 'border-rose-500 bg-rose-50 text-rose-900 dark:bg-rose-950 dark:text-rose-100',
  try: 'border-violet-500 border-dashed bg-violet-50 text-violet-900 dark:bg-violet-950 dark:text-violet-100',
  break: 'border-slate-300 bg-white text-slate-800 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100',
} as const

export function FlowNodeView({ data }: NodeProps<Node<FlowNodeData>>) {
  const { node, width, height, selected, cursor } = data
  const title = `${node.line === node.endLine ? `${node.line}-qator` : `${node.line}–${node.endLine}-qatorlar`}`
  if (node.kind === 'decision' || node.kind === 'loop') {
    const decision = node.kind === 'decision'
    const pts = decision
      ? `${width / 2},1 ${width - 1},${height / 2} ${width / 2},${height - 1} 1,${height / 2}`
      : `16,1 ${width - 16},1 ${width - 1},${height / 2} ${width - 16},${height - 1} 16,${height - 1} 1,${height / 2}`
    return (
      <div style={{ width, height }} className="relative cursor-pointer" title={title} data-line={node.line}>
        <Handles />
        <svg width={width} height={height} className="absolute inset-0 overflow-visible">
          <polygon
            points={pts}
            className={`${decision ? 'fill-amber-50 stroke-amber-500 dark:fill-amber-950' : 'fill-sky-50 stroke-sky-500 dark:fill-sky-950'}`}
            strokeWidth={selected || cursor ? 3 : 1.5}
            style={selected ? { stroke: '#0ea5e9' } : cursor ? { stroke: '#f59e0b' } : undefined}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center px-8 text-center font-mono text-xs whitespace-nowrap text-slate-900 dark:text-slate-100">
          {decision && node.label.startsWith('switch') ? node.label : decision ? `${node.label} ?` : node.label}
        </div>
      </div>
    )
  }
  const pill = node.kind === 'start' || node.kind === 'end' || node.kind === 'return' || node.kind === 'throw'
  return (
    <div
      style={{ width, height }}
      title={title}
      data-line={node.line}
      className={`flex cursor-pointer items-center border px-3 font-mono text-xs shadow-sm ${pill ? 'justify-center rounded-full' : 'rounded-md'} ${TONES[node.kind]} ${ring(selected, cursor)}`}
    >
      <Handles />
      <span className="whitespace-pre">{node.label}</span>
    </div>
  )
}

export function CallNodeView({ data }: NodeProps<Node<CallNodeData>>) {
  const { node, width, height, selected } = data
  const left = <Handle type="target" position={Position.Left} className={handle} isConnectable={false} />
  const right = <Handle type="source" position={Position.Right} className={handle} isConnectable={false} />
  if (node.kind === 'external') {
    return (
      <div
        style={{ width, height }}
        className={`flex items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 font-mono text-[11px] text-slate-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-400 ${ring(selected, false)}`}
        title="Tashqi (o‘rnatilgan) funksiya"
      >
        {left}
        {right}
        {node.name}
      </div>
    )
  }
  return (
    <div
      style={{ width, height }}
      className={`flex cursor-pointer flex-col justify-center border px-3 shadow-sm ${
        node.kind === 'main' ? `rounded-full ${TONES.start}` : 'rounded-lg border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'
      } ${ring(selected, false)}`}
    >
      {left}
      {right}
      <div className="flex items-center gap-1.5 font-mono text-xs font-semibold">
        {node.kind === 'function' && <span className="text-sky-600 dark:text-sky-400">ƒ</span>}
        <span className="truncate">{node.name}</span>
        {node.recursive && (
          <span className="rounded bg-violet-100 px-1 text-[9px] font-semibold text-violet-800 dark:bg-violet-900/60 dark:text-violet-200">
            rekursiv
          </span>
        )}
      </div>
      {node.line !== null && <div className="text-[10px] text-slate-400">{node.line}-qator</div>}
    </div>
  )
}
