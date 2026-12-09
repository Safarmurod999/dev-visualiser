/* oxlint-disable typescript/no-explicit-any -- acorn ESTree tugunlari dinamik */
import { parse } from 'acorn'
import type { Callback, CbRef, ChainLink, CompileResult, Op, PromiseSource, Program } from './types'

type AnyNode = any

class CompileError extends Error {
  readonly line: number | null
  constructor(message: string, line: number | null) {
    super(message)
    this.line = line
  }
}

const TRACKED = new Set([
  'setTimeout',
  'setInterval',
  'queueMicrotask',
  'requestAnimationFrame',
  'fetch',
  'delay',
  'blockFor',
  'Promise',
])

const isFn = (n: AnyNode) => n && (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration')

function short(text: string, max = 60) {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

/**
 * JS kodning Event Loop uchun muhim qismini "operatsiyalar" ro'yxatiga aylantiradi.
 * Qiymatlar hisoblanmaydi — faqat tartib (stack, navbatlar, Web API) modellashtiriladi.
 */
export function compileProgram(code: string): CompileResult {
  let ast: AnyNode
  try {
    ast = parse(code, { ecmaVersion: 2022, sourceType: 'script', locations: true })
  } catch (e: any) {
    return { ok: false, message: `Sintaksis xatosi: ${String(e?.message ?? e).replace(/\s*\(\d+:\d+\)$/, '')}`, line: e?.loc?.line ?? null }
  }
  try {
    return { ok: true, program: new Compiler(code).run(ast) }
  } catch (e) {
    if (e instanceof CompileError) return { ok: false, message: e.message, line: e.line }
    throw e
  }
}

class Compiler {
  private readonly code: string
  private callbacks: Record<string, Callback> = {}
  /** Nomlangan funksiyalar: nom -> callback id. */
  private named = new Map<string, string>()
  /** Joriy leksik doiradagi resolve/reject nomlari. */
  private settleScopes: Set<string>[] = []
  private counter = 0

  constructor(code: string) {
    this.code = code
  }

  run(ast: AnyNode): Program {
    this.hoist(ast.body)
    const main = this.newCallback('Asosiy skript', false, 1)
    main.ops = this.block(ast.body)
    return { callbacks: this.callbacks, main: main.id }
  }

  private src(n: AnyNode) {
    return this.code.slice(n.start, n.end)
  }

  private fail(message: string, n: AnyNode): never {
    throw new CompileError(message, n?.loc?.start.line ?? null)
  }

  private newCallback(name: string, async: boolean, line: number): Callback {
    const id = `cb${this.counter++}`
    const cb: Callback = { id, name, async, line, ops: [] }
    this.callbacks[id] = cb
    return cb
  }

  /** Funksiya e'lonlari va `const f = () => {}` larni oldindan ro'yxatga olish (hoisting). */
  private hoist(body: AnyNode[]) {
    const pending: [Callback, AnyNode][] = []
    for (const s of body) {
      if (s.type === 'FunctionDeclaration') {
        const cb = this.newCallback(s.id.name, s.async, s.loc.start.line)
        this.named.set(s.id.name, cb.id)
        pending.push([cb, s])
      } else if (s.type === 'VariableDeclaration') {
        for (const d of s.declarations) {
          if (d.id.type === 'Identifier' && isFn(d.init)) {
            const cb = this.newCallback(d.id.name, d.init.async, d.loc.start.line)
            this.named.set(d.id.name, cb.id)
            pending.push([cb, d.init])
          }
        }
      }
    }
    for (const [cb, fn] of pending) cb.ops = this.fnBody(fn)
  }

  private fnBody(fn: AnyNode): Op[] {
    if (fn.body.type === 'BlockStatement') {
      this.hoist(fn.body.body)
      return this.block(fn.body.body)
    }
    // Qisqa arrow: () => expr  — natijasi qaytariladi
    const e = fn.body
    if (this.isPromiseExpr(e)) {
      const { source, links } = this.promiseExpr(e)
      return [{ kind: 'return', source, links, text: short(this.src(e)), line: e.loc.start.line }]
    }
    return this.statement({ type: 'ExpressionStatement', expression: e, loc: e.loc, start: e.start, end: e.end })
  }

  /** Inline funksiya yoki nom -> CbRef. */
  private cbRef(n: AnyNode, label: string): CbRef {
    if (isFn(n)) {
      const cb = this.newCallback(`${label} · ${n.loc.start.line}-qator`, Boolean(n.async), n.loc.start.line)
      cb.ops = this.fnBody(n)
      return { kind: 'fn', cb: cb.id }
    }
    if (n.type === 'Identifier') {
      if (this.isSettleName(n.name)) return { kind: 'settle', name: n.name }
      const id = this.named.get(n.name)
      if (id) return { kind: 'fn', cb: id }
      this.fail(`“${n.name}” funksiyasi topilmadi (yuqorida e’lon qiling)`, n)
    }
    this.fail('Callback sifatida funksiya yoki funksiya nomi kerak', n)
  }

  private isSettleName(name: string) {
    return this.settleScopes.some((s) => s.has(name))
  }

  private block(list: AnyNode[]): Op[] {
    return list.flatMap((s) => this.statement(s))
  }

  private statement(s: AnyNode): Op[] {
    const line = s.loc.start.line
    switch (s.type) {
      case 'FunctionDeclaration':
      case 'EmptyStatement':
        return []
      case 'BlockStatement':
        return this.block(s.body)
      case 'VariableDeclaration': {
        const ops: Op[] = []
        for (const d of s.declarations) {
          const init = d.init
          const text = short(`${s.kind} ${this.src(d)}`)
          if (!init || isFn(init)) continue
          if (init.type === 'AwaitExpression') {
            ops.push({ kind: 'await', ...this.promiseExpr(init.argument, true), text, line: d.loc.start.line })
          } else if (this.isPromiseExpr(init)) {
            ops.push({ kind: 'promise', ...this.promiseExpr(init), bindTo: d.id.type === 'Identifier' ? d.id.name : null, text, line: d.loc.start.line })
          } else {
            this.assertNoAsync(init)
            ops.push({ kind: 'stmt', text, line: d.loc.start.line })
          }
        }
        return ops
      }
      case 'ExpressionStatement':
        return this.expression(s.expression, line)
      case 'ReturnStatement': {
        const arg = s.argument
        if (arg && arg.type === 'AwaitExpression') {
          return [
            { kind: 'await', ...this.promiseExpr(arg.argument, true), text: short(this.src(s)), line },
            { kind: 'return', source: null, links: [], text: 'return', line },
          ]
        }
        if (arg && this.isPromiseExpr(arg)) return [{ kind: 'return', ...this.promiseExpr(arg), text: short(this.src(s)), line }]
        if (arg) this.assertNoAsync(arg)
        return [{ kind: 'return', source: null, links: [], text: short(this.src(s)), line }]
      }
      case 'ThrowStatement': {
        const a = s.argument
        const msg = a.arguments?.[0] ? this.valueText(a.arguments[0]) : ''
        const error =
          a.type === 'NewExpression' && a.callee.type === 'Identifier' ? `${a.callee.name}${msg ? `: ${msg}` : ''}` : this.valueText(a)
        return [{ kind: 'throw', text: short(this.src(s)), error, line }]
      }
      case 'TryStatement':
        this.fail('try/catch hozircha qo‘llab-quvvatlanmaydi — .catch() dan foydalaning', s)
      default:
        if (this.containsAsync(s)) this.fail(`“${s.type.replace(/Statement$/, '')}” ichidagi asinxron chaqiruvlar hozircha qo‘llab-quvvatlanmaydi`, s)
        return [{ kind: 'stmt', text: short(this.src(s).split('\n')[0]), line }]
    }
  }

  private expression(e: AnyNode, line: number): Op[] {
    const text = short(this.src(e))
    if (e.type === 'AwaitExpression') return [{ kind: 'await', ...this.promiseExpr(e.argument, true), text, line }]
    if (e.type === 'CallExpression') {
      const callee = e.callee
      const name = callee.type === 'Identifier' ? callee.name : null
      const member =
        callee.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier'
          ? `${callee.object.name}.${callee.property.name}`
          : null
      if (member && /^console\.(log|info|warn|error)$/.test(member)) {
        const level = member.endsWith('error') ? 'error' : member.endsWith('warn') ? 'warn' : 'log'
        return [{ kind: 'log', text: e.arguments.map((a: AnyNode) => this.valueText(a)).join(' '), level, line }]
      }
      if (name === 'setTimeout') {
        const ms = e.arguments[1] ? this.number(e.arguments[1]) : 0
        return [{ kind: 'timer', cb: this.cbRef(e.arguments[0], `setTimeout callback (${ms}ms)`), ms, text, line }]
      }
      if (name === 'setInterval') this.fail('setInterval hozircha yo‘q — setTimeout ishlating', e)
      if (name === 'queueMicrotask') return [{ kind: 'micro', cb: this.cbRef(e.arguments[0], 'queueMicrotask callback'), text, line }]
      if (name === 'requestAnimationFrame') return [{ kind: 'raf', cb: this.cbRef(e.arguments[0], 'rAF callback'), text, line }]
      if (name === 'blockFor') return [{ kind: 'block', ms: this.number(e.arguments[0]), text, line }]
      if (name && this.isSettleName(name)) return [{ kind: 'settle', name, text, line }]
      if (this.isPromiseExpr(e)) return [{ kind: 'promise', ...this.promiseExpr(e), bindTo: null, text, line }]
      if (name && this.named.has(name)) return [{ kind: 'call', cb: this.named.get(name)!, text, line }]
    }
    this.assertNoAsync(e)
    return [{ kind: 'stmt', text, line }]
  }

  private valueText(a: AnyNode): string {
    if (a.type === 'Literal') return String(a.value)
    if (a.type === 'TemplateLiteral' && a.expressions.length === 0) return a.quasis[0].value.cooked
    return `«${short(this.src(a), 24)}»`
  }

  private number(n: AnyNode): number {
    if (n?.type === 'Literal' && typeof n.value === 'number' && n.value >= 0) return Math.round(n.value)
    this.fail('Bu yerda manfiy bo‘lmagan son kerak (masalan, 1000)', n ?? null)
  }

  /** Promise qaytaradigan ifodami? */
  private isPromiseExpr(e: AnyNode): boolean {
    if (!e) return false
    if (e.type === 'NewExpression') return e.callee.type === 'Identifier' && e.callee.name === 'Promise'
    if (e.type === 'Identifier') return false
    if (e.type !== 'CallExpression') return false
    const c = e.callee
    if (c.type === 'Identifier') return c.name === 'fetch' || c.name === 'delay' || Boolean(this.asyncNamed(c.name))
    if (c.type === 'MemberExpression' && !c.computed) {
      const prop = c.property.name
      if (prop === 'then' || prop === 'catch' || prop === 'finally') return true
      if (c.object.type === 'Identifier' && c.object.name === 'Promise' && (prop === 'resolve' || prop === 'reject')) return true
      if (prop === 'json' || prop === 'text') return true
    }
    return false
  }

  private asyncNamed(name: string) {
    const id = this.named.get(name)
    return id && this.callbacks[id].async ? id : null
  }

  private promiseExpr(e: AnyNode, allowPlain = false): { source: PromiseSource; links: ChainLink[] } {
    const links: ChainLink[] = []
    let cur = e
    while (cur.type === 'CallExpression' && cur.callee.type === 'MemberExpression' && ['then', 'catch', 'finally'].includes(cur.callee.property.name)) {
      const kind = cur.callee.property.name as ChainLink['kind']
      const [a, b] = cur.arguments
      links.unshift({
        kind,
        cb: a ? this.cbRef(a, `.${kind}() callback`) : null,
        onRejected: kind === 'then' && b ? this.cbRef(b, '.then() xato callback') : null,
      })
      cur = cur.callee.object
    }
    return { source: this.source(cur, allowPlain), links }
  }

  private source(e: AnyNode, allowPlain: boolean): PromiseSource {
    const text = short(this.src(e), 30)
    if (e.type === 'NewExpression' && e.callee.name === 'Promise') {
      const ex = e.arguments[0]
      if (!isFn(ex)) this.fail('new Promise ichiga funksiya bering: new Promise((resolve) => …)', e)
      const p = ex.params
      const resolveName = p[0]?.type === 'Identifier' ? p[0].name : null
      const rejectName = p[1]?.type === 'Identifier' ? p[1].name : null
      const cb = this.newCallback('Promise executor', false, ex.loc.start.line)
      cb.settleNames = { resolve: resolveName, reject: rejectName }
      this.settleScopes.push(new Set([resolveName, rejectName].filter((x): x is string => Boolean(x))))
      cb.ops = this.fnBody(ex)
      this.settleScopes.pop()
      return { kind: 'new', executor: cb.id, resolveName, rejectName }
    }
    if (e.type === 'CallExpression') {
      const c = e.callee
      if (c.type === 'Identifier') {
        if (c.name === 'fetch') return { kind: 'fetch', label: e.arguments[0] ? this.valueText(e.arguments[0]) : 'fetch' }
        if (c.name === 'delay') return { kind: 'delay', ms: this.number(e.arguments[0]) }
        const id = this.named.get(c.name)
        if (id) return { kind: 'call', cb: id }
      }
      if (c.type === 'MemberExpression' && !c.computed) {
        const prop = c.property.name
        if (c.object.type === 'Identifier' && c.object.name === 'Promise') {
          if (prop === 'resolve') return { kind: 'resolved', label: text }
          if (prop === 'reject') return { kind: 'rejected', label: text }
          this.fail(`Promise.${prop} hozircha qo‘llab-quvvatlanmaydi`, e)
        }
        if (prop === 'json' || prop === 'text') return { kind: 'resolved', label: text }
      }
    }
    if (e.type === 'Identifier') return { kind: 'ref', name: e.name }
    if (allowPlain) {
      this.assertNoAsync(e)
      return { kind: 'resolved', label: text }
    }
    this.fail('Bu ifoda Promise emas', e)
  }

  private containsAsync(n: AnyNode): boolean {
    let found = false
    const visit = (x: AnyNode) => {
      if (!x || found || typeof x !== 'object') return
      if (Array.isArray(x)) return x.forEach(visit)
      if (typeof x.type !== 'string') return
      if (x.type === 'Identifier' && (TRACKED.has(x.name) || this.isSettleName(x.name) || this.asyncNamed(x.name))) found = true
      if (x.type === 'AwaitExpression') found = true
      for (const k of Object.keys(x)) if (k !== 'loc') visit(x[k])
    }
    visit(n)
    return found
  }

  private assertNoAsync(e: AnyNode) {
    if (this.containsAsync(e)) this.fail('Bu ko‘rinishdagi asinxron ifoda hozircha qo‘llab-quvvatlanmaydi', e)
  }
}
