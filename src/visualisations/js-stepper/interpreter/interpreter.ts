/* oxlint-disable typescript/no-explicit-any -- ESTree tugunlari dinamik ravishda ko'rib chiqiladi */
import { parse } from 'acorn'
import { createRng } from '@/engine'
import type { FrameSnap, HeapSnap, InterpreterOptions, SnapValue, SnapVar, StepKind, Trace, TraceStep } from './types'

type N = any

/** Heap'dagi obyektga havola. Har obyekt uchun bitta Ref: `===` to'g'ri ishlaydi. */
export class Ref {
  readonly id: number
  constructor(id: number) {
    this.id = id
  }
}

type RV = number | string | boolean | null | undefined | Ref

type BuiltinFn = (args: RV[], thisVal: RV) => RV

type HeapObj =
  | { kind: 'object'; props: Map<string, RV>; hidden?: boolean }
  | { kind: 'array'; items: RV[]; hidden?: boolean }
  | {
      kind: 'function'
      name: string
      params: N[]
      body: N
      closure: Env
      arrow: boolean
      expression: boolean
      hidden?: boolean
    }
  | { kind: 'builtin'; name: string; call: BuiltinFn; hidden?: boolean }
  | { kind: 'error'; name: string; message: string; hidden?: boolean }

interface Binding {
  value: RV
  mutable: boolean
  initialized: boolean
  hidden?: boolean
}

class Env {
  readonly vars = new Map<string, Binding>()
  readonly parent: Env | null
  readonly kind: 'global' | 'function' | 'block'
  constructor(parent: Env | null, kind: 'global' | 'function' | 'block') {
    this.parent = parent
    this.kind = kind
  }
  lookup(name: string): Binding | undefined {
    return this.vars.get(name) ?? this.parent?.lookup(name)
  }
}

interface Frame {
  id: number
  name: string
  env: Env
  fnEnv: Env
  line: number
  thisVal: RV
  returnValue?: RV
}

// ---------------------------------------------------------------- signallar

class BreakSignal {
  readonly label: string | null
  constructor(label: string | null) {
    this.label = label
  }
}
class ContinueSignal {
  readonly label: string | null
  constructor(label: string | null) {
    this.label = label
  }
}
class ReturnSignal {
  readonly value: RV
  constructor(value: RV) {
    this.value = value
  }
}
/** Foydalanuvchi kodi tashlagan (yoki runtime) xato: try/catch bilan ushlanadi. */
class ThrowSignal {
  readonly value: RV
  readonly line: number
  constructor(value: RV, line: number) {
    this.value = value
    this.line = line
  }
}
/** Interpretatorni to'xtatadigan (ushlab bo'lmaydigan) holat. */
class HaltSignal {
  readonly message: string
  readonly truncated: boolean
  constructor(message: string, truncated: boolean) {
    this.message = message
    this.truncated = truncated
  }
}
class UnsupportedError extends Error {}

const UNSUPPORTED: Record<string, string> = {
  ClassDeclaration: 'class',
  ClassExpression: 'class',
  NewExpression: 'new',
  AwaitExpression: 'await',
  YieldExpression: 'yield (generator)',
  ImportDeclaration: 'import',
  ExportNamedDeclaration: 'export',
  ExportDefaultDeclaration: 'export',
  TaggedTemplateExpression: 'tagged template',
  WithStatement: 'with',
  ObjectPattern: 'obyekt destrukturizatsiyasi',
  ArrayPattern: 'massiv destrukturizatsiyasi',
  SpreadElement: 'spread (...)',
  ChainExpression: 'optional chaining (?.)',
}

export function interpret(code: string, options: InterpreterOptions = {}): Trace {
  return new Interpreter(code, options).run()
}

class Interpreter {
  private readonly maxSteps: number
  private readonly maxDepth: number
  private heap: HeapObj[] = []
  private refs: Ref[] = []
  private frames: Frame[] = []
  private nextFrameId = 1
  private steps: TraceStep[] = []
  private stdout: string[] = []
  private global = new Env(null, 'global')
  private rng = createRng('js-stepper')

  private readonly code: string

  constructor(code: string, opts: InterpreterOptions) {
    this.code = code
    this.maxSteps = opts.maxSteps ?? 3000
    this.maxDepth = opts.maxCallDepth ?? 100
  }

  run(): Trace {
    let program: N
    try {
      program = parse(this.code, { ecmaVersion: 2022, sourceType: 'script', locations: true })
    } catch (e) {
      const err = e as { message: string; loc?: { line: number } }
      const message = `Sintaksis xatosi: ${err.message.replace(/\s*\(\d+:\d+\)$/, '')}`
      return { steps: [], stdout: [], error: { message, line: err.loc?.line ?? 1 }, truncated: false }
    }

    this.installBuiltins()
    const main: Frame = { id: this.nextFrameId++, name: 'Global', env: this.global, fnEnv: this.global, line: 1, thisVal: undefined }
    this.frames.push(main)

    let error: Trace['error'] = null
    let truncated = false
    try {
      this.hoist(program.body, this.global, true)
      this.execStatements(program.body, this.global)
      this.record('done', program.loc.end.line, 'Dastur tugadi')
    } catch (e) {
      if (e instanceof HaltSignal) {
        truncated = e.truncated
        error = { message: e.message, line: this.currentLine() }
        this.record('error', this.currentLine(), e.message, true)
      } else if (e instanceof ThrowSignal) {
        const message = `Ushlanmagan xato: ${this.errorText(e.value)}`
        error = { message, line: e.line }
        this.record('error', e.line, message, true)
      } else if (e instanceof UnsupportedError) {
        error = { message: e.message, line: this.currentLine() }
        this.record('error', this.currentLine(), e.message, true)
      } else {
        throw e
      }
    }
    return { steps: this.steps, stdout: this.stdout, error, truncated }
  }

  // ---------------------------------------------------------------- trace

  private currentLine() {
    return this.frames.at(-1)?.line ?? 1
  }

  private record(kind: StepKind, line: number, note: string, force = false) {
    if (!force && this.steps.length >= this.maxSteps) {
      throw new HaltSignal(`Qadamlar limiti (${this.maxSteps}) oshdi: cheksiz sikl yoki juda uzun hisob bo‘lishi mumkin`, true)
    }
    const top = this.frames.at(-1)
    if (top) top.line = line
    this.steps.push({
      kind,
      line,
      note,
      frames: this.frames.map((f) => this.snapFrame(f)),
      heap: this.snapHeap(),
      stdoutLength: this.stdout.length,
    })
  }

  private snapValue(v: RV): SnapValue {
    if (v instanceof Ref) return { k: 'ref', id: v.id }
    if (v === undefined) return { k: 'undef' }
    if (v === null) return { k: 'null' }
    if (typeof v === 'number') return { k: 'num', v }
    if (typeof v === 'string') return { k: 'str', v }
    return { k: 'bool', v }
  }

  private snapFrame(f: Frame): FrameSnap {
    const envs: Env[] = []
    for (let e: Env | null = f.env; e; e = e.parent) {
      envs.unshift(e)
      if (e === f.fnEnv) break
    }
    const vars: SnapVar[] = []
    for (const env of envs) {
      for (const [name, b] of env.vars) {
        if (b.hidden || !b.initialized) continue
        vars.push({ name, value: this.snapValue(b.value), constant: !b.mutable })
      }
    }
    const snap: FrameSnap = { id: f.id, name: f.name, line: f.line, vars }
    if ('returnValue' in f) snap.returnValue = this.snapValue(f.returnValue)
    return snap
  }

  /** Faqat stack'dan yetib boriladigan obyektlar (keraksizlari ko'rsatilmaydi). */
  private snapHeap(): Record<number, HeapSnap> {
    const out: Record<number, HeapSnap> = {}
    const visit = (v: RV) => {
      if (!(v instanceof Ref) || out[v.id]) return
      const o = this.heap[v.id]
      if (o.hidden) return
      if (o.kind === 'array') {
        out[v.id] = { kind: 'array', items: o.items.map((x) => this.snapValue(x)) }
        o.items.forEach(visit)
      } else if (o.kind === 'object') {
        out[v.id] = { kind: 'object', entries: [...o.props].map(([k, x]) => [k, this.snapValue(x)]) }
        o.props.forEach(visit)
      } else if (o.kind === 'function') {
        out[v.id] = { kind: 'function', label: `ƒ ${o.name}(${o.params.map(paramName).join(', ')})` }
      } else if (o.kind === 'error') {
        out[v.id] = { kind: 'object', entries: [['name', { k: 'str', v: o.name }], ['message', { k: 'str', v: o.message }]] }
      }
    }
    for (const f of this.frames) {
      for (let e: Env | null = f.env; e; e = e.parent) {
        for (const b of e.vars.values()) if (!b.hidden) visit(b.value)
        if (e === f.fnEnv) break
      }
      visit(f.returnValue)
      visit(f.thisVal)
    }
    return out
  }

  // ---------------------------------------------------------------- heap

  private alloc(o: HeapObj): Ref {
    const ref = new Ref(this.heap.length)
    this.heap.push(o)
    this.refs.push(ref)
    return ref
  }

  private obj(v: RV): HeapObj | null {
    return v instanceof Ref ? this.heap[v.id] : null
  }

  private makeArray(items: RV[]): Ref {
    return this.alloc({ kind: 'array', items })
  }

  private builtin(name: string, call: BuiltinFn): Ref {
    return this.alloc({ kind: 'builtin', name, call, hidden: true })
  }

  private installBuiltins() {
    const define = (name: string, value: RV) => this.global.vars.set(name, { value, mutable: false, initialized: true, hidden: true })
    const ns = (props: Record<string, BuiltinFn>) =>
      this.alloc({ kind: 'object', hidden: true, props: new Map(Object.entries(props).map(([k, fn]) => [k, this.builtin(k, fn)])) })

    const num = (v: RV) => this.toNumber(v)
    define(
      'console',
      ns({
        log: (args) => {
          this.stdout.push(args.map((a) => (typeof a === 'string' ? a : this.inspect(a))).join(' '))
          return undefined
        },
      }),
    )
    const math = ns({
      floor: (a) => Math.floor(num(a[0])),
      ceil: (a) => Math.ceil(num(a[0])),
      round: (a) => Math.round(num(a[0])),
      abs: (a) => Math.abs(num(a[0])),
      sqrt: (a) => Math.sqrt(num(a[0])),
      pow: (a) => Math.pow(num(a[0]), num(a[1])),
      max: (a) => Math.max(...a.map(num)),
      min: (a) => Math.min(...a.map(num)),
      trunc: (a) => Math.trunc(num(a[0])),
      sign: (a) => Math.sign(num(a[0])),
      random: () => this.rng.next(),
    })
    ;(this.heap[math.id] as { props: Map<string, RV> }).props.set('PI', Math.PI)
    define('Math', math)
    define('parseInt', this.builtin('parseInt', (a) => parseInt(this.toStr(a[0]), a[1] === undefined ? 10 : num(a[1]))))
    define('parseFloat', this.builtin('parseFloat', (a) => parseFloat(this.toStr(a[0]))))
    define('String', this.builtin('String', (a) => this.toStr(a[0])))
    define('Number', this.builtin('Number', (a) => num(a[0])))
    define('Boolean', this.builtin('Boolean', (a) => this.truthy(a[0])))
    define('isNaN', this.builtin('isNaN', (a) => Number.isNaN(num(a[0]))))
    define('Infinity', Infinity)
    define('NaN', NaN)
    define('undefined', undefined)
    define(
      'Array',
      ns({
        isArray: (a) => this.obj(a[0])?.kind === 'array',
        from: (a) => this.makeArray(this.iterate(a[0])),
      }),
    )
    define(
      'Object',
      ns({
        keys: (a) => this.makeArray(this.ownKeys(a[0])),
        values: (a) => this.makeArray(this.ownKeys(a[0]).map((k) => this.getMember(a[0], k))),
        entries: (a) => this.makeArray(this.ownKeys(a[0]).map((k) => this.makeArray([k, this.getMember(a[0], k)]))),
      }),
    )
    define('JSON', ns({ stringify: (a) => JSON.stringify(this.toNative(a[0])) ?? undefined }))
  }

  private ownKeys(v: RV): string[] {
    const o = this.obj(v)
    if (o?.kind === 'object') return [...o.props.keys()]
    if (o?.kind === 'array') return o.items.map((_, i) => String(i))
    return []
  }

  // ---------------------------------------------------------------- hoisting

  private hoist(body: N[], env: Env, functionScope: boolean) {
    for (const st of body) {
      if (st.type === 'FunctionDeclaration') {
        env.vars.set(st.id.name, { value: this.makeFunction(st, env), mutable: true, initialized: true })
      } else if (st.type === 'VariableDeclaration' && st.kind !== 'var') {
        for (const d of st.declarations) {
          this.checkPattern(d.id)
          env.vars.set(d.id.name, { value: undefined, mutable: st.kind === 'let', initialized: false })
        }
      }
    }
    if (functionScope) this.hoistVars(body, env)
  }

  /** `var` funksiya darajasida e'lon qilinadi (ichki bloklardan ham). */
  private hoistVars(nodes: N[], env: Env) {
    const walk = (n: N) => {
      if (!n || typeof n !== 'object') return
      if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') return
      if (n.type === 'VariableDeclaration' && n.kind === 'var') {
        for (const d of n.declarations) {
          this.checkPattern(d.id)
          if (!env.vars.has(d.id.name)) env.vars.set(d.id.name, { value: undefined, mutable: true, initialized: true })
        }
      }
      for (const key of ['body', 'consequent', 'alternate', 'init', 'block', 'handler', 'finalizer', 'cases']) {
        const c = n[key]
        if (Array.isArray(c)) c.forEach(walk)
        else if (c && typeof c === 'object' && c.type) walk(c)
      }
    }
    nodes.forEach(walk)
  }

  private checkPattern(p: N) {
    if (p.type !== 'Identifier') this.unsupported(p)
  }

  private unsupported(n: N): never {
    const what = UNSUPPORTED[n.type] ?? n.type
    throw new UnsupportedError(`${n.loc?.start.line ?? '?'}-qator: “${what}” hali qo‘llab-quvvatlanmaydi`)
  }

  // ---------------------------------------------------------------- statement'lar

  private execStatements(body: N[], env: Env) {
    for (const st of body) this.exec(st, env)
  }

  private block(body: N[], parent: Env) {
    const env = new Env(parent, 'block')
    this.hoist(body, env, false)
    const frame = this.frames.at(-1)!
    const prev = frame.env
    frame.env = env
    try {
      this.execStatements(body, env)
    } finally {
      frame.env = prev
    }
  }

  private line(n: N): number {
    return n.loc.start.line
  }

  private exec(n: N, env: Env): void {
    switch (n.type) {
      case 'EmptyStatement':
      case 'FunctionDeclaration':
        return
      case 'BlockStatement':
        return this.block(n.body, env)
      case 'ExpressionStatement':
        this.record('stmt', this.line(n), 'Ifoda bajarilmoqda')
        this.eval(n.expression, env)
        return
      case 'VariableDeclaration': {
        this.record('stmt', this.line(n), `${n.kind} e’lon qilinmoqda: ${n.declarations.map((d: N) => d.id.name).join(', ')}`)
        for (const d of n.declarations) {
          this.checkPattern(d.id)
          const value = d.init ? this.eval(d.init, env, d.id.name) : undefined
          if (n.kind === 'var') {
            if (d.init) this.assignName(d.id.name, value, env, d)
          } else {
            const b = env.vars.get(d.id.name)
            if (b) {
              b.value = value
              b.initialized = true
            } else {
              env.vars.set(d.id.name, { value, mutable: n.kind === 'let', initialized: true })
            }
          }
        }
        return
      }
      case 'ReturnStatement': {
        const value = n.argument ? this.eval(n.argument, env) : undefined
        const frame = this.frames.at(-1)!
        frame.returnValue = value
        this.record('return', this.line(n), `${frame.name} qiymat qaytarmoqda: ${this.inspect(value)}`)
        throw new ReturnSignal(value)
      }
      case 'IfStatement': {
        this.record('stmt', this.line(n), 'Shart tekshirilmoqda')
        const test = this.truthy(this.eval(n.test, env))
        if (test) this.exec(n.consequent, env)
        else if (n.alternate) this.exec(n.alternate, env)
        return
      }
      case 'WhileStatement':
        return this.loop(n, env, () => {
          this.record('stmt', this.line(n), 'while sharti tekshirilmoqda')
          return this.truthy(this.eval(n.test, env))
        }, null)
      case 'DoWhileStatement': {
        let first = true
        return this.loop(n, env, () => {
          if (first) {
            first = false
            return true
          }
          this.record('stmt', n.test.loc.start.line, 'do…while sharti tekshirilmoqda')
          return this.truthy(this.eval(n.test, env))
        }, null)
      }
      case 'ForStatement':
        return this.forLoop(n, env)
      case 'ForOfStatement':
      case 'ForInStatement':
        return this.forEachLoop(n, env)
      case 'BreakStatement':
        this.record('stmt', this.line(n), 'break: sikldan chiqish')
        throw new BreakSignal(n.label?.name ?? null)
      case 'ContinueStatement':
        this.record('stmt', this.line(n), 'continue: keyingi iteratsiya')
        throw new ContinueSignal(n.label?.name ?? null)
      case 'ThrowStatement': {
        const value = this.eval(n.argument, env)
        this.record('stmt', this.line(n), `Xato tashlanmoqda: ${this.errorText(value)}`)
        throw new ThrowSignal(value, this.line(n))
      }
      case 'TryStatement':
        return this.tryStatement(n, env)
      case 'SwitchStatement':
        return this.switchStatement(n, env)
      case 'LabeledStatement':
        try {
          return this.exec(n.body, env)
        } catch (e) {
          if (e instanceof BreakSignal && e.label === n.label.name) return
          throw e
        }
      default:
        this.unsupported(n)
    }
  }

  private loop(n: N, env: Env, test: () => boolean, label: string | null) {
    while (test()) {
      try {
        this.exec(n.body, env)
      } catch (e) {
        if (e instanceof BreakSignal && (e.label === null || e.label === label)) break
        if (e instanceof ContinueSignal && (e.label === null || e.label === label)) continue
        throw e
      }
    }
  }

  private forLoop(n: N, env: Env) {
    const loopEnv = new Env(env, 'block')
    const frame = this.frames.at(-1)!
    const prev = frame.env
    frame.env = loopEnv
    try {
      if (n.init) {
        if (n.init.type === 'VariableDeclaration') {
          this.hoist([n.init], loopEnv, false)
          this.exec(n.init, loopEnv)
        } else {
          this.record('stmt', this.line(n), 'Sikl boshlanmoqda')
          this.eval(n.init, loopEnv)
        }
      }
      let iterEnv = loopEnv
      for (;;) {
        this.record('stmt', this.line(n), 'for sharti tekshirilmoqda')
        if (n.test && !this.truthy(this.eval(n.test, iterEnv))) break
        try {
          this.exec(n.body, iterEnv)
        } catch (e) {
          if (e instanceof BreakSignal && e.label === null) break
          if (!(e instanceof ContinueSignal && e.label === null)) throw e
        }
        // Har iteratsiya uchun yangi let bog'lanishlar (closure'lar to'g'ri ishlashi uchun)
        const next = new Env(env, 'block')
        for (const [k, b] of iterEnv.vars) next.vars.set(k, { ...b })
        iterEnv = next
        frame.env = iterEnv
        if (n.update) this.eval(n.update, iterEnv)
      }
    } finally {
      frame.env = prev
    }
  }

  private forEachLoop(n: N, env: Env) {
    this.record('stmt', this.line(n), n.type === 'ForOfStatement' ? 'for…of boshlanmoqda' : 'for…in boshlanmoqda')
    const source = this.eval(n.right, env)
    const values = n.type === 'ForOfStatement' ? this.iterate(source) : this.ownKeys(source)
    const decl = n.left
    const frame = this.frames.at(-1)!
    const prev = frame.env
    try {
      for (const v of values) {
        const iterEnv = new Env(env, 'block')
        frame.env = iterEnv
        if (decl.type === 'VariableDeclaration') {
          const id = decl.declarations[0].id
          this.checkPattern(id)
          if (decl.kind === 'var') this.assignName(id.name, v, env, id)
          else iterEnv.vars.set(id.name, { value: v, mutable: decl.kind === 'let', initialized: true })
        } else {
          this.assignTo(decl, v, env)
        }
        this.record('stmt', this.line(n), `Keyingi element: ${this.inspect(v)}`)
        try {
          this.exec(n.body, iterEnv)
        } catch (e) {
          if (e instanceof BreakSignal && e.label === null) break
          if (!(e instanceof ContinueSignal && e.label === null)) throw e
        }
      }
    } finally {
      frame.env = prev
    }
  }

  private tryStatement(n: N, env: Env) {
    const depth = this.frames.length
    try {
      this.exec(n.block, env)
    } catch (e) {
      if (!(e instanceof ThrowSignal) || !n.handler) throw e
      this.frames.length = depth
      const catchEnv = new Env(env, 'block')
      if (n.handler.param) {
        this.checkPattern(n.handler.param)
        catchEnv.vars.set(n.handler.param.name, { value: e.value, mutable: true, initialized: true })
      }
      const frame = this.frames.at(-1)!
      const prev = frame.env
      frame.env = catchEnv
      try {
        this.record('stmt', this.line(n.handler), `Xato ushlandi: ${this.errorText(e.value)}`)
        this.block(n.handler.body.body, catchEnv)
      } finally {
        frame.env = prev
      }
    } finally {
      if (n.finalizer) this.exec(n.finalizer, env)
    }
  }

  private switchStatement(n: N, env: Env) {
    this.record('stmt', this.line(n), 'switch qiymati hisoblanmoqda')
    const d = this.eval(n.discriminant, env)
    let matched = false
    try {
      for (const c of n.cases) {
        if (!matched && c.test) matched = d === this.eval(c.test, env)
        if (matched) this.execStatements(c.consequent, env)
      }
      if (!matched) {
        const def = n.cases.findIndex((c: N) => !c.test)
        if (def >= 0) for (const c of n.cases.slice(def)) this.execStatements(c.consequent, env)
      }
    } catch (e) {
      if (e instanceof BreakSignal && e.label === null) return
      throw e
    }
  }

  // ---------------------------------------------------------------- ifodalar

  private eval(n: N, env: Env, nameHint?: string): RV {
    switch (n.type) {
      case 'Literal':
        if (n.regex) this.unsupported({ ...n, type: 'RegExp' })
        if (typeof n.value === 'bigint') this.unsupported({ ...n, type: 'BigInt' })
        return n.value as RV
      case 'Identifier':
        return this.readName(n.name, env, n)
      case 'TemplateLiteral': {
        let s = ''
        n.quasis.forEach((q: N, i: number) => {
          s += q.value.cooked
          if (i < n.expressions.length) s += this.toStr(this.eval(n.expressions[i], env))
        })
        return s
      }
      case 'ArrayExpression':
        return this.makeArray(
          n.elements.map((el: N) => {
            if (el?.type === 'SpreadElement') this.unsupported(el)
            return el ? this.eval(el, env) : undefined
          }),
        )
      case 'ObjectExpression': {
        const props = new Map<string, RV>()
        for (const p of n.properties) {
          if (p.type !== 'Property' || p.kind !== 'init') this.unsupported(p)
          const key = p.computed ? this.toStr(this.eval(p.key, env)) : p.key.type === 'Identifier' ? p.key.name : String(p.key.value)
          props.set(key, this.eval(p.value, env, key))
        }
        return this.alloc({ kind: 'object', props })
      }
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        if (n.async || n.generator) this.unsupported({ ...n, type: n.async ? 'AwaitExpression' : 'YieldExpression' })
        return this.makeFunction(n, env, nameHint)
      case 'UnaryExpression':
        return this.unary(n, env)
      case 'UpdateExpression': {
        const old = this.toNumber(this.eval(n.argument, env))
        const next = n.operator === '++' ? old + 1 : old - 1
        this.assignTo(n.argument, next, env)
        return n.prefix ? next : old
      }
      case 'BinaryExpression':
        return this.binary(n.operator, this.eval(n.left, env), this.eval(n.right, env), n)
      case 'LogicalExpression': {
        const l = this.eval(n.left, env)
        if (n.operator === '&&') return this.truthy(l) ? this.eval(n.right, env) : l
        if (n.operator === '||') return this.truthy(l) ? l : this.eval(n.right, env)
        return l === null || l === undefined ? this.eval(n.right, env) : l
      }
      case 'ConditionalExpression':
        return this.truthy(this.eval(n.test, env)) ? this.eval(n.consequent, env) : this.eval(n.alternate, env)
      case 'AssignmentExpression': {
        if (n.left.type !== 'Identifier' && n.left.type !== 'MemberExpression') this.unsupported(n.left)
        let value: RV
        if (n.operator === '=') value = this.eval(n.right, env, n.left.type === 'Identifier' ? n.left.name : undefined)
        else if (n.operator === '&&=' || n.operator === '||=' || n.operator === '??=') {
          const cur = this.eval(n.left, env)
          const keep = n.operator === '&&=' ? !this.truthy(cur) : n.operator === '||=' ? this.truthy(cur) : cur !== null && cur !== undefined
          if (keep) return cur
          value = this.eval(n.right, env)
        } else value = this.binary(n.operator.slice(0, -1), this.eval(n.left, env), this.eval(n.right, env), n)
        this.assignTo(n.left, value, env)
        return value
      }
      case 'SequenceExpression': {
        let v: RV
        for (const e of n.expressions) v = this.eval(e, env)
        return v
      }
      case 'MemberExpression': {
        const obj = this.eval(n.object, env)
        return this.getMember(obj, this.memberKey(n, env), n)
      }
      case 'CallExpression':
        return this.call(n, env)
      case 'ThisExpression':
        return this.frames.at(-1)!.thisVal
      default:
        this.unsupported(n)
    }
  }

  private memberKey(n: N, env: Env): string {
    return n.computed ? this.toStr(this.eval(n.property, env)) : n.property.name
  }

  private readName(name: string, env: Env, n: N): RV {
    const b = env.lookup(name)
    if (!b) this.throwError('ReferenceError', `${name} aniqlanmagan`, n)
    if (!b.initialized) this.throwError('ReferenceError', `${name} e’lon qilinishidan oldin ishlatildi`, n)
    return b.value
  }

  private assignName(name: string, value: RV, env: Env, n: N) {
    const b = env.lookup(name)
    if (!b) this.throwError('ReferenceError', `${name} aniqlanmagan`, n)
    if (!b.mutable) this.throwError('TypeError', `const o‘zgaruvchiga qayta qiymat berib bo‘lmaydi: ${name}`, n)
    if (!b.initialized) this.throwError('ReferenceError', `${name} e’lon qilinishidan oldin ishlatildi`, n)
    b.value = value
  }

  private assignTo(target: N, value: RV, env: Env) {
    if (target.type === 'Identifier') return this.assignName(target.name, value, env, target)
    if (target.type === 'MemberExpression') {
      const obj = this.eval(target.object, env)
      const key = this.memberKey(target, env)
      const o = this.obj(obj)
      if (!o) this.throwError('TypeError', `${this.inspect(obj)} ga xususiyat yozib bo‘lmaydi`, target)
      if (o.kind === 'array') {
        if (key === 'length') {
          o.items.length = Math.max(0, Math.floor(this.toNumber(value)))
          return
        }
        const i = Number(key)
        if (!Number.isInteger(i) || i < 0) this.throwError('TypeError', `Massiv indeksi noto‘g‘ri: ${key}`, target)
        if (i > 10_000) this.throwError('RangeError', 'Massiv juda katta', target)
        while (o.items.length < i) o.items.push(undefined)
        o.items[i] = value
        return
      }
      if (o.kind === 'object') {
        o.props.set(key, value)
        return
      }
      this.throwError('TypeError', 'Bu obyektga xususiyat yozib bo‘lmaydi', target)
    }
    this.unsupported(target)
  }

  private unary(n: N, env: Env): RV {
    if (n.operator === 'typeof') {
      if (n.argument.type === 'Identifier' && !env.lookup(n.argument.name)) return 'undefined'
      return this.typeOf(this.eval(n.argument, env))
    }
    if (n.operator === 'delete') {
      if (n.argument.type !== 'MemberExpression') return true
      const o = this.obj(this.eval(n.argument.object, env))
      if (o?.kind === 'object') o.props.delete(this.memberKey(n.argument, env))
      return true
    }
    const v = this.eval(n.argument, env)
    switch (n.operator) {
      case '!':
        return !this.truthy(v)
      case '-':
        return -this.toNumber(v)
      case '+':
        return this.toNumber(v)
      case '~':
        return ~this.toNumber(v)
      case 'void':
        return undefined
    }
    this.unsupported(n)
  }

  private binary(op: string, l: RV, r: RV, n: N): RV {
    switch (op) {
      case '+':
        if (typeof l === 'string' || typeof r === 'string' || l instanceof Ref || r instanceof Ref) return this.toStr(l) + this.toStr(r)
        return this.toNumber(l) + this.toNumber(r)
      case '-':
        return this.toNumber(l) - this.toNumber(r)
      case '*':
        return this.toNumber(l) * this.toNumber(r)
      case '/':
        return this.toNumber(l) / this.toNumber(r)
      case '%':
        return this.toNumber(l) % this.toNumber(r)
      case '**':
        return this.toNumber(l) ** this.toNumber(r)
      case '===':
        return l === r
      case '!==':
        return l !== r
      case '==':
        return this.looseEq(l, r)
      case '!=':
        return !this.looseEq(l, r)
      case '<':
      case '>':
      case '<=':
      case '>=': {
        const a = typeof l === 'string' && typeof r === 'string' ? l : this.toNumber(l)
        const b = typeof l === 'string' && typeof r === 'string' ? r : this.toNumber(r)
        return op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b
      }
      case '&':
        return this.toNumber(l) & this.toNumber(r)
      case '|':
        return this.toNumber(l) | this.toNumber(r)
      case '^':
        return this.toNumber(l) ^ this.toNumber(r)
      case '<<':
        return this.toNumber(l) << this.toNumber(r)
      case '>>':
        return this.toNumber(l) >> this.toNumber(r)
      case '>>>':
        return this.toNumber(l) >>> this.toNumber(r)
      case 'in':
        return this.ownKeys(r).includes(this.toStr(l))
    }
    this.unsupported({ ...n, type: `operator ${op}` })
  }

  private looseEq(l: RV, r: RV): boolean {
    if ((l === null || l === undefined) && (r === null || r === undefined)) return true
    if (l instanceof Ref || r instanceof Ref) return l === r
    // eslint-disable-next-line eqeqeq
    return l == r
  }

  // ---------------------------------------------------------------- chaqiruvlar

  private makeFunction(n: N, env: Env, nameHint?: string): Ref {
    for (const p of n.params) {
      const id = p.type === 'AssignmentPattern' ? p.left : p.type === 'RestElement' ? p.argument : p
      this.checkPattern(id)
    }
    return this.alloc({
      kind: 'function',
      name: n.id?.name ?? nameHint ?? 'anonim',
      params: n.params,
      body: n.body,
      closure: env,
      arrow: n.type === 'ArrowFunctionExpression',
      expression: n.expression === true,
    })
  }

  private call(n: N, env: Env): RV {
    const callee = n.callee
    let thisVal: RV = undefined
    let fn: RV
    let label: string
    if (callee.type === 'MemberExpression') {
      thisVal = this.eval(callee.object, env)
      const key = this.memberKey(callee, env)
      const args = this.evalArgs(n.arguments, env)
      const method = this.builtinMethod(thisVal, key, args, n)
      if (method.handled) return method.value
      fn = this.getMember(thisVal, key, callee)
      label = key
      return this.callFunction(fn, thisVal, args, n, label)
    }
    fn = this.eval(callee, env)
    label = callee.type === 'Identifier' ? callee.name : 'funksiya'
    return this.callFunction(fn, thisVal, this.evalArgs(n.arguments, env), n, label)
  }

  private evalArgs(args: N[], env: Env): RV[] {
    return args.map((a) => {
      if (a.type === 'SpreadElement') this.unsupported(a)
      return this.eval(a, env)
    })
  }

  callFunction(fn: RV, thisVal: RV, args: RV[], n: N, label: string): RV {
    const o = this.obj(fn)
    if (!o || (o.kind !== 'function' && o.kind !== 'builtin')) this.throwError('TypeError', `${label} funksiya emas`, n)
    if (o.kind === 'builtin') return o.call(args, thisVal)

    if (this.frames.length > this.maxDepth) {
      this.throwError('RangeError', `Maksimal call stack chuqurligi (${this.maxDepth}) oshdi: cheksiz rekursiya?`, n)
    }
    const fnEnv = new Env(o.closure, 'function')
    o.params.forEach((p: N, i: number) => {
      if (p.type === 'RestElement') {
        fnEnv.vars.set(p.argument.name, { value: this.makeArray(args.slice(i)), mutable: true, initialized: true })
      } else if (p.type === 'AssignmentPattern') {
        const v = args[i] === undefined ? this.eval(p.right, fnEnv) : args[i]
        fnEnv.vars.set(p.left.name, { value: v, mutable: true, initialized: true })
      } else {
        fnEnv.vars.set(p.name, { value: args[i], mutable: true, initialized: true })
      }
    })
    const frame: Frame = {
      id: this.nextFrameId++,
      name: o.name,
      env: fnEnv,
      fnEnv,
      line: this.line(o.body),
      thisVal: o.arrow ? this.frames.at(-1)!.thisVal : thisVal,
    }
    const depth = this.frames.length
    this.frames.push(frame)
    try {
      this.record('call', this.line(o.body), `${o.name}(${args.map((a) => this.inspect(a, 1)).join(', ')}) chaqirildi`)
      if (o.expression) {
        const value = this.eval(o.body, fnEnv)
        frame.returnValue = value
        this.record('return', this.line(o.body), `${o.name} qiymat qaytarmoqda: ${this.inspect(value)}`)
        return value
      }
      this.hoist(o.body.body, fnEnv, true)
      try {
        this.execStatements(o.body.body, fnEnv)
      } catch (e) {
        if (e instanceof ReturnSignal) return e.value
        throw e
      }
      frame.returnValue = undefined
      this.record('return', o.body.loc.end.line, `${o.name} tugadi (undefined qaytaradi)`)
      return undefined
    } finally {
      this.frames.length = depth
    }
  }

  /** Massiv va satr metodlari (callback'lar foydalanuvchi funksiyalari bilan ishlaydi). */
  private builtinMethod(target: RV, key: string, args: RV[], n: N): { handled: boolean; value?: RV } {
    const done = (value: RV) => ({ handled: true, value })
    const cb = (fn: RV, ...a: RV[]) => this.callFunction(fn, undefined, a, n, 'callback')
    if (typeof target === 'string') {
      const s = target
      const str = (i: number) => (args[i] === undefined ? undefined : this.toStr(args[i]))
      switch (key) {
        case 'toUpperCase':
          return done(s.toUpperCase())
        case 'toLowerCase':
          return done(s.toLowerCase())
        case 'trim':
          return done(s.trim())
        case 'includes':
          return done(s.includes(str(0) ?? ''))
        case 'startsWith':
          return done(s.startsWith(str(0) ?? ''))
        case 'endsWith':
          return done(s.endsWith(str(0) ?? ''))
        case 'indexOf':
          return done(s.indexOf(str(0) ?? ''))
        case 'charAt':
          return done(s.charAt(this.toNumber(args[0] ?? 0)))
        case 'slice':
          return done(s.slice(this.optNum(args[0]), this.optNum(args[1])))
        case 'substring':
          return done(s.substring(this.toNumber(args[0] ?? 0), this.optNum(args[1])))
        case 'split':
          return done(this.makeArray(args[0] === undefined ? [s] : s.split(this.toStr(args[0]))))
        case 'repeat': {
          const count = this.toNumber(args[0])
          if (count * s.length > 10_000) this.throwError('RangeError', 'Satr juda uzun', n)
          return done(s.repeat(count))
        }
        case 'padStart':
          return done(s.padStart(Math.min(1000, this.toNumber(args[0])), str(1) ?? ' '))
      }
      return { handled: false }
    }
    const o = this.obj(target)
    if (o?.kind !== 'array') return { handled: false }
    const items = o.items
    switch (key) {
      case 'push':
        items.push(...args)
        return done(items.length)
      case 'pop':
        return done(items.pop())
      case 'shift':
        return done(items.shift())
      case 'unshift':
        items.unshift(...args)
        return done(items.length)
      case 'slice':
        return done(this.makeArray(items.slice(this.optNum(args[0]), this.optNum(args[1]))))
      case 'splice': {
        const start = this.toNumber(args[0] ?? 0)
        const count = args[1] === undefined ? items.length : this.toNumber(args[1])
        return done(this.makeArray(items.splice(start, count, ...args.slice(2))))
      }
      case 'concat':
        return done(this.makeArray(items.concat(...args.map((a) => (this.obj(a)?.kind === 'array' ? this.iterate(a) : [a])))))
      case 'join':
        return done(items.map((x) => (x === null || x === undefined ? '' : this.toStr(x))).join(args[0] === undefined ? ',' : this.toStr(args[0])))
      case 'indexOf':
        return done(items.indexOf(args[0]))
      case 'includes':
        return done(items.includes(args[0]))
      case 'reverse':
        items.reverse()
        return done(target)
      case 'fill':
        items.fill(args[0])
        return done(target)
      case 'map':
        return done(this.makeArray(items.map((x, i) => cb(args[0], x, i, target))))
      case 'filter':
        return done(this.makeArray(items.filter((x, i) => this.truthy(cb(args[0], x, i, target)))))
      case 'forEach':
        items.forEach((x, i) => cb(args[0], x, i, target))
        return done(undefined)
      case 'find':
        return done(items.find((x, i) => this.truthy(cb(args[0], x, i, target))))
      case 'findIndex':
        return done(items.findIndex((x, i) => this.truthy(cb(args[0], x, i, target))))
      case 'some':
        return done(items.some((x, i) => this.truthy(cb(args[0], x, i, target))))
      case 'every':
        return done(items.every((x, i) => this.truthy(cb(args[0], x, i, target))))
      case 'reduce': {
        let i = 0
        let acc: RV
        if (args.length > 1) acc = args[1]
        else {
          if (items.length === 0) this.throwError('TypeError', 'Bo‘sh massivni boshlang‘ich qiymatsiz reduce qilib bo‘lmaydi', n)
          acc = items[0]
          i = 1
        }
        for (; i < items.length; i++) acc = cb(args[0], acc, items[i], i, target)
        return done(acc)
      }
      case 'sort': {
        const cmp = args[0]
        const compare = (a: RV, b: RV) =>
          cmp === undefined ? (this.toStr(a) < this.toStr(b) ? -1 : this.toStr(a) > this.toStr(b) ? 1 : 0) : this.toNumber(cb(cmp, a, b))
        // Barqaror insertion sort: callback chaqiruvlari tartibi aniq ko'rinadi
        for (let i = 1; i < items.length; i++) {
          const cur = items[i]
          let j = i - 1
          while (j >= 0 && compare(items[j], cur) > 0) {
            items[j + 1] = items[j]
            j--
          }
          items[j + 1] = cur
        }
        return done(target)
      }
    }
    return { handled: false }
  }

  private optNum(v: RV): number | undefined {
    return v === undefined ? undefined : this.toNumber(v)
  }

  private getMember(obj: RV, key: string, n?: N): RV {
    if (obj === null || obj === undefined) {
      this.throwError('TypeError', `${this.toStr(obj)} ning “${key}” xususiyatini o‘qib bo‘lmaydi`, n)
    }
    if (typeof obj === 'string') {
      if (key === 'length') return obj.length
      const i = Number(key)
      return Number.isInteger(i) ? obj[i] : undefined
    }
    const o = this.obj(obj)
    if (!o) return undefined
    if (o.kind === 'array') {
      if (key === 'length') return o.items.length
      const i = Number(key)
      return Number.isInteger(i) ? o.items[i] : undefined
    }
    if (o.kind === 'object') return o.props.get(key)
    if (o.kind === 'error') return key === 'message' ? o.message : key === 'name' ? o.name : undefined
    if (o.kind === 'function' && key === 'name') return o.name
    return undefined
  }

  private iterate(v: RV): RV[] {
    if (typeof v === 'string') return [...v]
    const o = this.obj(v)
    if (o?.kind === 'array') return [...o.items]
    this.throwError('TypeError', `${this.inspect(v)} iterable emas`)
  }

  private throwError(name: string, message: string, n?: N): never {
    const ref = this.alloc({ kind: 'error', name, message })
    throw new ThrowSignal(ref, n?.loc?.start.line ?? this.currentLine())
  }

  // ---------------------------------------------------------------- konvertatsiya

  private truthy(v: RV): boolean {
    return v instanceof Ref ? true : Boolean(v)
  }

  private toNumber(v: RV): number {
    if (v instanceof Ref) {
      const o = this.heap[v.id]
      if (o.kind === 'array') return o.items.length === 0 ? 0 : o.items.length === 1 ? this.toNumber(o.items[0]) : NaN
      return NaN
    }
    return Number(v)
  }

  private toStr(v: RV): string {
    if (v instanceof Ref) {
      const o = this.heap[v.id]
      if (o.kind === 'array') return o.items.map((x) => (x === null || x === undefined ? '' : this.toStr(x))).join(',')
      if (o.kind === 'error') return `${o.name}: ${o.message}`
      if (o.kind === 'function' || o.kind === 'builtin') return `function ${o.name}() { … }`
      return '[object Object]'
    }
    return String(v)
  }

  private typeOf(v: RV): string {
    if (v instanceof Ref) {
      const k = this.heap[v.id].kind
      return k === 'function' || k === 'builtin' ? 'function' : 'object'
    }
    return v === null ? 'object' : typeof v
  }

  private errorText(v: RV): string {
    const o = this.obj(v)
    return o?.kind === 'error' ? `${o.name}: ${o.message}` : this.inspect(v)
  }

  /** console.log uslubidagi chiroyli chiqarish. */
  inspect(v: RV, depth = 3, seen = new Set<number>()): string {
    if (typeof v === 'string') return depth < 3 ? JSON.stringify(v) : v === '' ? '""' : JSON.stringify(v)
    if (!(v instanceof Ref)) return String(v)
    const o = this.heap[v.id]
    if (seen.has(v.id)) return '[Circular]'
    if (o.kind === 'function' || o.kind === 'builtin') return `[Function: ${o.name}]`
    if (o.kind === 'error') return `${o.name}: ${o.message}`
    if (depth <= 0) return o.kind === 'array' ? '[Array]' : '[Object]'
    const next = new Set(seen).add(v.id)
    if (o.kind === 'array') return `[${o.items.map((x) => this.inspect(x, depth - 1, next)).join(', ')}]`
    const entries = [...o.props].map(([k, x]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${this.inspect(x, depth - 1, next)}`)
    return entries.length ? `{ ${entries.join(', ')} }` : '{}'
  }

  private toNative(v: RV, seen = new Set<number>()): unknown {
    if (!(v instanceof Ref)) return v
    if (seen.has(v.id)) this.throwError('TypeError', 'Aylanma struktura JSON’ga o‘girilmaydi')
    const next = new Set(seen).add(v.id)
    const o = this.heap[v.id]
    if (o.kind === 'array') return o.items.map((x) => this.toNative(x, next) ?? null)
    if (o.kind === 'object') return Object.fromEntries([...o.props].map(([k, x]) => [k, this.toNative(x, next)]))
    return undefined
  }
}

function paramName(p: N): string {
  if (p.type === 'AssignmentPattern') return `${p.left.name} = …`
  if (p.type === 'RestElement') return `...${p.argument.name}`
  return p.name
}
