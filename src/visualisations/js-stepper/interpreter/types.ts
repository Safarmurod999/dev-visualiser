/** Trace (bajarilish izi) — UI faqat shuni ko'radi; interpretator ichki tiplari tashqariga chiqmaydi. */

/** Snapshot'dagi qiymat. */
export type SnapValue =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'bool'; v: boolean }
  | { k: 'null' }
  | { k: 'undef' }
  | { k: 'ref'; id: number }

export interface SnapVar {
  name: string
  value: SnapValue
  /** const bo'lsa true. */
  constant: boolean
}

export interface FrameSnap {
  id: number
  name: string
  line: number
  vars: SnapVar[]
  /** Funksiya qaytarayotgan qiymat (return paytida). */
  returnValue?: SnapValue
}

export type HeapSnap =
  | { kind: 'array'; items: SnapValue[] }
  | { kind: 'object'; entries: [string, SnapValue][] }
  | { kind: 'function'; label: string }

export type StepKind = 'stmt' | 'call' | 'return' | 'error' | 'done'

export interface TraceStep {
  kind: StepKind
  line: number
  /** Inson tilida izoh (o'zbekcha). */
  note: string
  frames: FrameSnap[]
  heap: Record<number, HeapSnap>
  /** Shu qadamgacha konsolga chiqqan qatorlar soni. */
  stdoutLength: number
}

export interface Trace {
  steps: TraceStep[]
  stdout: string[]
  /** Sintaksis yoki bajarilish xatosi (bo'lsa). */
  error: { message: string; line: number } | null
  /** Qadamlar limiti sababli to'xtatildimi. */
  truncated: boolean
}

export interface InterpreterOptions {
  maxSteps?: number
  maxCallDepth?: number
}
