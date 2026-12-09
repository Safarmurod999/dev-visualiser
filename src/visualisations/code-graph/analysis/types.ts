export type FlowNodeKind = 'start' | 'end' | 'stmt' | 'decision' | 'loop' | 'return' | 'throw' | 'try' | 'break'

export interface FlowNode {
  id: string
  kind: FlowNodeKind
  label: string
  /** Kodda qamrab olgan qatorlar (1 dan). */
  line: number
  endLine: number
}

export type FlowEdgeKind = 'normal' | 'yes' | 'no' | 'back' | 'exception' | 'case'

export interface FlowEdge {
  id: string
  from: string
  to: string
  kind: FlowEdgeKind
  label?: string
  /** Sikl boshiga qaytuvchi qirra (yuqoriga yo'naladi). */
  back?: boolean
}

export interface FlowGraph {
  /** 'main' yoki funksiya id'si. */
  id: string
  name: string
  line: number
  nodes: FlowNode[]
  edges: FlowEdge[]
}

export interface CallNode {
  id: string
  name: string
  kind: 'main' | 'function' | 'external'
  line: number | null
  recursive: boolean
}

export interface CallEdge {
  id: string
  from: string
  to: string
  kind: 'call' | 'callback'
  /** Kodda necha joyda chaqirilgan. */
  count: number
  lines: number[]
}

export interface CallGraph {
  nodes: CallNode[]
  edges: CallEdge[]
}

export interface CodeAnalysis {
  flowcharts: FlowGraph[]
  callGraph: CallGraph
  error: { message: string; line: number | null } | null
}
