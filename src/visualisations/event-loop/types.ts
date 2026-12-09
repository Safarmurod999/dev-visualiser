/** Event Loop uchun kompilyatsiya qilingan dastur (acorn AST'dan). */

export type CbRef =
  | { kind: 'fn'; cb: string }
  /** setTimeout(resolve, 1000) — Promise executor'idagi resolve/reject funksiyasi. */
  | { kind: 'settle'; name: string }

export type PromiseSource =
  | { kind: 'resolved'; label: string }
  | { kind: 'rejected'; label: string }
  | { kind: 'fetch'; label: string }
  | { kind: 'delay'; ms: number }
  | { kind: 'new'; executor: string; resolveName: string | null; rejectName: string | null }
  | { kind: 'call'; cb: string }
  | { kind: 'ref'; name: string }

export interface ChainLink {
  kind: 'then' | 'catch' | 'finally'
  cb: CbRef | null
  /** then(onOk, onErr) dagi ikkinchi argument. */
  onRejected?: CbRef | null
}

export type Op = { line: number } & (
  | { kind: 'log'; text: string; level: 'log' | 'error' | 'warn' }
  | { kind: 'stmt'; text: string }
  | { kind: 'call'; cb: string; text: string }
  | { kind: 'timer'; cb: CbRef; ms: number; text: string }
  | { kind: 'micro'; cb: CbRef; text: string }
  | { kind: 'raf'; cb: CbRef; text: string }
  | { kind: 'block'; ms: number; text: string }
  | { kind: 'promise'; source: PromiseSource; links: ChainLink[]; bindTo: string | null; text: string }
  | { kind: 'await'; source: PromiseSource; links: ChainLink[]; text: string }
  | { kind: 'settle'; name: string; text: string }
  | { kind: 'return'; source: PromiseSource | null; links: ChainLink[]; text: string }
  | { kind: 'throw'; text: string; error: string }
)

export interface Callback {
  id: string
  name: string
  async: boolean
  line: number
  ops: Op[]
  /** Promise executor bo'lsa: resolve/reject parametr nomlari. */
  settleNames?: { resolve: string | null; reject: string | null }
}

export interface Program {
  callbacks: Record<string, Callback>
  main: string
}

export type CompileResult = { ok: true; program: Program } | { ok: false; message: string; line: number | null }
