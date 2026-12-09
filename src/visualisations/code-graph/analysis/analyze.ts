/* oxlint-disable typescript/no-explicit-any -- acorn ESTree tugunlari dinamik tarzda aylanib chiqiladi */
import { parse } from 'acorn'
import type { CallEdge, CallGraph, CallNode, CodeAnalysis, FlowEdge, FlowEdgeKind, FlowGraph, FlowNode, FlowNodeKind } from './types'

type AnyNode = any

const MAX_LABEL = 46
const MAX_GROUP_LINES = 5
const GLOBAL_OBJECTS = new Set(['console', 'Math', 'JSON', 'Object', 'Array', 'Number', 'String', 'Promise', 'Date'])

interface FnInfo {
  id: string
  name: string
  anonymous: boolean
  node: AnyNode
  line: number
}

/** Kodni tahlil qiladi: har bir funksiya uchun flowchart va umumiy call graph. */
export function analyzeCode(code: string): CodeAnalysis {
  let program: AnyNode
  try {
    program = parse(code, { ecmaVersion: 2022, sourceType: 'script', locations: true, allowReturnOutsideFunction: false })
  } catch (e: any) {
    const line = typeof e?.loc?.line === 'number' ? e.loc.line : null
    return {
      flowcharts: [],
      callGraph: { nodes: [], edges: [] },
      error: { message: `Sintaksis xatosi: ${String(e?.message ?? e).replace(/\s*\(\d+:\d+\)$/, '')}`, line },
    }
  }
  const fns = collectFunctions(program, code)
  const flowcharts: FlowGraph[] = [
    buildFlow('main', 'Asosiy dastur', program, code, program.body, null),
    ...fns.map((f) => buildFlow(f.id, f.name, f.node, code, f.node.body, f)),
  ]
  return { flowcharts, callGraph: buildCallGraph(program, code, fns), error: null }
}

// ------------------------------------------------------------------ yordamchilar

const isFunction = (n: AnyNode) =>
  n && (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression')

/** Tugunning bolalari (ESTree), tartib bilan. */
function children(n: AnyNode): AnyNode[] {
  const out: AnyNode[] = []
  for (const key of Object.keys(n)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue
    const v = n[key]
    if (Array.isArray(v)) {
      for (const c of v) if (c && typeof c.type === 'string') out.push(c)
    } else if (v && typeof v.type === 'string') out.push(v)
  }
  return out
}

function walk(n: AnyNode, visit: (n: AnyNode, parent: AnyNode | null) => void, parent: AnyNode | null = null) {
  visit(n, parent)
  for (const c of children(n)) walk(c, visit, n)
}

function src(code: string, n: AnyNode) {
  return code.slice(n.start, n.end)
}

/** Bir qatorli qisqa yorliq. */
function short(text: string, max = MAX_LABEL) {
  const lines = text.split('\n')
  let t = lines[0].replace(/\s+/g, ' ').trim()
  if (lines.length > 1 && !t.endsWith('…')) t += ' …'
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

function paramsText(code: string, fn: AnyNode) {
  return fn.params.map((p: AnyNode) => short(src(code, p), 16)).join(', ')
}

function collectFunctions(program: AnyNode, code: string): FnInfo[] {
  const out: FnInfo[] = []
  walk(program, (n, parent) => {
    if (!isFunction(n)) return
    let name: string | null = null
    if (n.id?.name) name = n.id.name
    else if (parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier') name = parent.id.name
    else if (parent?.type === 'AssignmentExpression' && parent.right === n) name = short(src(code, parent.left), 30)
    else if (parent?.type === 'Property' && parent.value === n) {
      const key = parent.key.name ?? String(parent.key.value)
      name = key
    } else if (parent?.type === 'MethodDefinition') name = parent.key.name ?? String(parent.key.value)
    out.push({
      id: `fn:${n.start}`,
      name: name ?? `anonim (${n.loc.start.line}-qator)`,
      anonymous: name === null,
      node: n,
      line: n.loc.start.line,
    })
  })
  // Obyekt metodlariga obyekt nomini qo'shamiz: const counter = { inc() {} } -> counter.inc
  walk(program, (n) => {
    if (n.type !== 'VariableDeclarator' || n.id.type !== 'Identifier' || n.init?.type !== 'ObjectExpression') return
    for (const p of n.init.properties) {
      if (p.type !== 'Property' || !isFunction(p.value)) continue
      const f = out.find((x) => x.node === p.value)
      if (f && !p.value.id) f.name = `${n.id.name}.${f.name}`
    }
  })
  return out
}

// ------------------------------------------------------------------ flowchart

interface Port {
  from: string
  kind: FlowEdgeKind
  label?: string
}

interface JumpCtx {
  label: string | null
  kind: 'loop' | 'switch' | 'label'
  breaks: Port[]
  continues: Port[]
}

class FlowBuilder {
  readonly nodes: FlowNode[] = []
  readonly edges: FlowEdge[] = []
  private readonly code: string
  private jumps: JumpCtx[] = []
  private tryStack: Port[][] = []
  /** try...finally ichidagi return'lar avval finally'ga boradi. */
  private finallyStack: Port[][] = []
  endId = ''

  constructor(code: string) {
    this.code = code
  }

  add(kind: FlowNodeKind, label: string, line: number, endLine = line): string {
    const id = `n${this.nodes.length}`
    this.nodes.push({ id, kind, label, line, endLine })
    return id
  }

  connect(ports: Port[], to: string, override?: FlowEdgeKind) {
    for (const p of ports) {
      const kind = override && p.kind === 'normal' ? override : p.kind
      this.edges.push({ id: `e${this.edges.length}`, from: p.from, to, kind, label: p.label, ...(override === 'back' ? { back: true } : {}) })
    }
  }

  private header(s: AnyNode) {
    return short(this.code.slice(s.start, s.body.start).trim().replace(/\{\s*$/, ''))
  }

  private isSimple(s: AnyNode) {
    return (
      s.type === 'ExpressionStatement' ||
      s.type === 'VariableDeclaration' ||
      s.type === 'ClassDeclaration' ||
      s.type === 'DebuggerStatement'
    )
  }

  private simpleLabel(s: AnyNode) {
    if (s.type === 'VariableDeclaration') {
      return s.declarations
        .map((d: AnyNode) =>
          d.init && isFunction(d.init)
            ? `${s.kind} ${short(src(this.code, d.id), 20)} = ƒ(${paramsText(this.code, d.init)})`
            : short(`${s.kind} ${src(this.code, d)}`),
        )
        .join('\n')
    }
    return short(src(this.code, s))
  }

  stmts(list: AnyNode[], ports: Port[]): Port[] {
    let group: AnyNode[] = []
    const flush = () => {
      if (group.length === 0) return
      const labels = group.flatMap((g) => this.simpleLabel(g).split('\n'))
      const shown = labels.length > MAX_GROUP_LINES ? [...labels.slice(0, MAX_GROUP_LINES - 1), `… yana ${labels.length - MAX_GROUP_LINES + 1} qator`] : labels
      const id = this.add('stmt', shown.join('\n'), group[0].loc.start.line, group[group.length - 1].loc.end.line)
      this.connect(ports, id)
      ports = [{ from: id, kind: 'normal' }]
      group = []
    }
    for (const s of list) {
      if (s.type === 'FunctionDeclaration' || s.type === 'EmptyStatement') continue
      if (this.isSimple(s)) {
        group.push(s)
        continue
      }
      flush()
      ports = this.stmt(s, ports)
    }
    flush()
    return ports
  }

  stmt(s: AnyNode, ports: Port[], label: string | null = null): Port[] {
    const line = s.loc.start.line
    switch (s.type) {
      case 'BlockStatement':
        return this.stmts(s.body, ports)
      case 'FunctionDeclaration':
      case 'EmptyStatement':
        return ports
      case 'IfStatement': {
        const d = this.add('decision', short(src(this.code, s.test)), line)
        this.connect(ports, d)
        const yes = this.stmt(s.consequent, [{ from: d, kind: 'yes', label: 'ha' }])
        const no = s.alternate ? this.stmt(s.alternate, [{ from: d, kind: 'no', label: 'yo‘q' }]) : [{ from: d, kind: 'no' as const, label: 'yo‘q' }]
        return [...yes, ...no]
      }
      case 'WhileStatement': {
        const d = this.add('decision', short(src(this.code, s.test)), line)
        this.connect(ports, d)
        const ctx = this.pushJump('loop', label)
        const body = this.stmt(s.body, [{ from: d, kind: 'yes', label: 'ha' }])
        this.jumps.pop()
        this.connect([...body, ...ctx.continues], d, 'back')
        return [{ from: d, kind: 'no', label: 'yo‘q' }, ...ctx.breaks]
      }
      case 'ForStatement': {
        if (s.init) {
          const i = this.add('stmt', short(src(this.code, s.init)), line)
          this.connect(ports, i)
          ports = [{ from: i, kind: 'normal' }]
        }
        const d = this.add('decision', s.test ? short(src(this.code, s.test)) : 'cheksiz sikl', line)
        this.connect(ports, d)
        const ctx = this.pushJump('loop', label)
        const body = this.stmt(s.body, [{ from: d, kind: 'yes', label: 'ha' }])
        this.jumps.pop()
        let tail = [...body, ...ctx.continues]
        if (s.update) {
          const u = this.add('stmt', short(src(this.code, s.update)), s.update.loc.start.line)
          this.connect(tail, u)
          tail = [{ from: u, kind: 'normal' }]
        }
        this.connect(tail, d, 'back')
        return s.test ? [{ from: d, kind: 'no', label: 'yo‘q' }, ...ctx.breaks] : ctx.breaks
      }
      case 'DoWhileStatement': {
        const before = this.nodes.length
        const ctx = this.pushJump('loop', label)
        const body = this.stmt(s.body, ports)
        this.jumps.pop()
        const d = this.add('decision', short(src(this.code, s.test)), s.test.loc.start.line)
        this.connect([...body, ...ctx.continues], d)
        const entry = this.nodes.length - 1 > before ? this.nodes[before].id : d
        this.edges.push({ id: `e${this.edges.length}`, from: d, to: entry, kind: 'yes', label: 'ha', back: true })
        return [{ from: d, kind: 'no', label: 'yo‘q' }, ...ctx.breaks]
      }
      case 'ForOfStatement':
      case 'ForInStatement': {
        const l = this.add('loop', this.header(s), line)
        this.connect(ports, l)
        const ctx = this.pushJump('loop', label)
        const body = this.stmt(s.body, [{ from: l, kind: 'yes', label: 'keyingi' }])
        this.jumps.pop()
        this.connect([...body, ...ctx.continues], l, 'back')
        return [{ from: l, kind: 'no', label: 'tugadi' }, ...ctx.breaks]
      }
      case 'SwitchStatement': {
        const d = this.add('decision', `switch (${short(src(this.code, s.discriminant), 30)})`, line)
        this.connect(ports, d)
        const ctx = this.pushJump('switch', label)
        let fall: Port[] = []
        let hasDefault = false
        for (const c of s.cases) {
          if (!c.test) hasDefault = true
          const entry: Port = { from: d, kind: 'case', label: c.test ? short(src(this.code, c.test), 18) : 'default' }
          fall = this.stmts(c.consequent, [entry, ...fall])
        }
        this.jumps.pop()
        return [...fall, ...ctx.breaks, ...(hasDefault ? [] : [{ from: d, kind: 'no' as const, label: 'boshqa' }])]
      }
      case 'LabeledStatement': {
        const body = s.body
        if (/^(For|While|DoWhile|ForOf|ForIn)Statement$/.test(body.type)) {
          return this.stmt(body, ports, s.label.name)
        }
        const ctx = this.pushJump('label', s.label.name)
        const out = this.stmt(body, ports)
        this.jumps.pop()
        return [...out, ...ctx.breaks]
      }
      case 'BreakStatement': {
        const ctx = s.label
          ? [...this.jumps].reverse().find((j) => j.label === s.label.name)
          : [...this.jumps].reverse().find((j) => j.kind !== 'label')
        ctx?.breaks.push(...ports.map((p) => ({ ...p, label: p.label ?? 'break' })))
        return []
      }
      case 'ContinueStatement': {
        const ctx = s.label
          ? [...this.jumps].reverse().find((j) => j.label === s.label.name)
          : [...this.jumps].reverse().find((j) => j.kind === 'loop')
        ctx?.continues.push(...ports.map((p) => ({ ...p, label: p.label ?? 'continue' })))
        return []
      }
      case 'ReturnStatement': {
        const r = this.add('return', short(src(this.code, s)), line, s.loc.end.line)
        this.connect(ports, r)
        const fin = this.finallyStack[this.finallyStack.length - 1]
        if (fin) fin.push({ from: r, kind: 'normal' })
        else this.connect([{ from: r, kind: 'normal' }], this.endId)
        return []
      }
      case 'ThrowStatement': {
        const t = this.add('throw', short(src(this.code, s)), line, s.loc.end.line)
        this.connect(ports, t)
        const handler = this.tryStack[this.tryStack.length - 1]
        if (handler) handler.push({ from: t, kind: 'exception', label: 'xato' })
        else this.connect([{ from: t, kind: 'exception', label: 'xato' }], this.endId)
        return []
      }
      case 'TryStatement': {
        const t = this.add('try', 'try', line)
        this.connect(ports, t)
        const thrown: Port[] = []
        const returns: Port[] = []
        if (s.finalizer) this.finallyStack.push(returns)
        if (s.handler) this.tryStack.push(thrown)
        let out = this.stmt(s.block, [{ from: t, kind: 'normal' }])
        if (s.handler) {
          this.tryStack.pop()
          const param = s.handler.param ? src(this.code, s.handler.param) : ''
          const c = this.add('try', `catch${param ? ` (${param})` : ''}`, s.handler.loc.start.line)
          this.connect([{ from: t, kind: 'exception', label: 'xato bo‘lsa' }, ...thrown], c)
          out = [...out, ...this.stmt(s.handler.body, [{ from: c, kind: 'normal' }])]
        }
        if (s.finalizer) {
          this.finallyStack.pop()
          const f = this.add('try', 'finally', s.finalizer.loc.start.line)
          this.connect([...out, ...returns], f)
          const after = this.stmt(s.finalizer, [{ from: f, kind: 'normal' }])
          if (returns.length > 0) {
            // finally'dan keyin kutilayotgan return bajariladi
            const outer = this.finallyStack[this.finallyStack.length - 1]
            const ret = after.map((p) => ({ ...p, label: 'return' }))
            if (outer) outer.push(...ret)
            else this.connect(ret, this.endId)
          }
          out = out.length > 0 ? after : []
        }
        return out
      }
      default: {
        const id = this.add('stmt', short(src(this.code, s)), line, s.loc.end.line)
        this.connect(ports, id)
        return [{ from: id, kind: 'normal' }]
      }
    }
  }

  private pushJump(kind: JumpCtx['kind'], label: string | null): JumpCtx {
    const ctx: JumpCtx = { kind, label, breaks: [], continues: [] }
    this.jumps.push(ctx)
    return ctx
  }
}

function buildFlow(id: string, name: string, owner: AnyNode, code: string, body: AnyNode, fn: FnInfo | null): FlowGraph {
  const b = new FlowBuilder(code)
  const line = owner.loc.start.line
  const startLabel = fn ? `ƒ ${fn.anonymous ? '' : fn.name}(${paramsText(code, fn.node)})` : 'Boshlanish'
  const start = b.add('start', startLabel, line)
  b.endId = `end`
  let out: Port[]
  if (fn && body.type !== 'BlockStatement') {
    // Qisqa arrow: x => x * 2
    const r = b.add('return', short(`return ${src(code, body)}`), body.loc.start.line, body.loc.end.line)
    b.connect([{ from: start, kind: 'normal' }], r)
    out = [{ from: r, kind: 'normal' }]
  } else {
    out = b.stmts(fn ? body.body : body, [{ from: start, kind: 'normal' }])
  }
  const endLine = owner.loc.end.line
  b.nodes.push({ id: 'end', kind: 'end', label: fn ? 'Funksiya tugadi' : 'Tugash', line: endLine, endLine })
  b.connect(out, 'end')
  return { id, name, line, nodes: b.nodes, edges: b.edges }
}

// ------------------------------------------------------------------ call graph

function buildCallGraph(program: AnyNode, code: string, fns: FnInfo[]): CallGraph {
  const named = fns.filter((f) => !f.anonymous)
  const byNode = new Map(fns.map((f) => [f.node, f]))
  const nodes = new Map<string, CallNode>()
  nodes.set('main', { id: 'main', name: 'Asosiy dastur', kind: 'main', line: null, recursive: false })
  for (const f of named) nodes.set(f.id, { id: f.id, name: f.name, kind: 'function', line: f.line, recursive: false })
  const edges = new Map<string, CallEdge>()

  const resolve = (callee: AnyNode): { id: string; name: string; external: boolean } | null => {
    if (callee.type === 'Identifier') {
      const f = named.find((x) => x.name === callee.name)
      return f ? { id: f.id, name: f.name, external: false } : { id: `ext:${callee.name}`, name: callee.name, external: true }
    }
    if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier') {
      const full = src(code, callee)
      const prop = callee.property.name
      const exact = named.find((x) => x.name === full)
      if (exact) return { id: exact.id, name: exact.name, external: false }
      const suffix = named.filter((x) => x.name.endsWith(`.${prop}`))
      if (suffix.length === 1) return { id: suffix[0].id, name: suffix[0].name, external: false }
      if (callee.object.type === 'Identifier' && GLOBAL_OBJECTS.has(callee.object.name)) {
        const name = `${callee.object.name}.${prop}`
        return { id: `ext:${name}`, name, external: true }
      }
      return { id: `ext:.${prop}`, name: `.${prop}()`, external: true }
    }
    if (isFunction(callee)) {
      const f = byNode.get(callee)
      return f && !f.anonymous ? { id: f.id, name: f.name, external: false } : null
    }
    return null
  }

  const addEdge = (from: string, to: { id: string; name: string; external: boolean }, kind: CallEdge['kind'], line: number) => {
    if (to.external && !nodes.has(to.id)) nodes.set(to.id, { id: to.id, name: to.name, kind: 'external', line: null, recursive: false })
    const key = `${from}->${to.id}:${kind}`
    const e = edges.get(key)
    if (e) {
      e.count++
      if (!e.lines.includes(line)) e.lines.push(line)
    } else edges.set(key, { id: key, from, to: to.id, kind, count: 1, lines: [line] })
    if (from === to.id) nodes.get(from)!.recursive = true
  }

  const visit = (n: AnyNode, owner: string) => {
    let current = owner
    if (isFunction(n)) {
      const f = byNode.get(n)
      if (f && !f.anonymous) current = f.id
    }
    if (n.type === 'CallExpression') {
      const target = resolve(n.callee)
      if (target) addEdge(current, target, 'call', n.loc.start.line)
      for (const a of n.arguments) {
        if (a.type !== 'Identifier') continue
        const f = named.find((x) => x.name === a.name)
        if (f) addEdge(current, { id: f.id, name: f.name, external: false }, 'callback', a.loc.start.line)
      }
    }
    for (const c of children(n)) visit(c, current)
  }
  visit(program, 'main')

  return { nodes: [...nodes.values()], edges: [...edges.values()] }
}
