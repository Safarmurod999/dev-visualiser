import type { SimContext, SimulationModel } from '@/engine'
import type { CbRef, ChainLink, Op, Program, PromiseSource } from './types'

/**
 * JS Event Loop modeli. Har tick — bitta qadam: stack'dagi bitta operatsiya,
 * navbatdan bitta vazifa olish yoki vaqtni keyingi taymergacha surish.
 * Qiymatlar hisoblanmaydi — faqat bajarilish tartibi.
 */

export interface EventLoopConfig {
  program: Program
  /** fetch() tarmoq kechikishi (ms). */
  networkMs: number
}

export interface Closure {
  cb: string
  env: number
}

export interface Frame {
  id: number
  cb: string
  label: string
  pc: number
  env: number
  /** async funksiya qaytaradigan promise. */
  asyncPromise: number | null
  /** .then/.catch callback'i tugagach shu promise hal bo'ladi. */
  derived: { id: number; mode: 'value' | 'finally'; state: 'fulfilled' | 'rejected' } | null
  /** return <promise> bo'lsa, derived promise shunga "ergashadi". */
  adopt: number | null
  /** await qilingan promise (ichki chaqiruv tugashini kutib turibdi). */
  awaiting: number | null
}

export type PromiseState = 'pending' | 'fulfilled' | 'rejected'

export type Reaction =
  | { kind: 'link'; link: ChainLink; env: number; derived: number }
  | { kind: 'continue'; cb: string; pc: number; env: number; asyncPromise: number | null; label: string }
  | { kind: 'adopt'; target: number }

export interface PromiseRec {
  id: number
  label: string
  state: PromiseState
  reactions: Reaction[]
  /** Kimdir .then/.catch/await bilan ulanganmi (unhandled rejection uchun). */
  handled: boolean
}

export type Task =
  | { id: number; kind: 'run'; label: string; closure: Closure; source: 'script' | 'timeout' | 'microtask' | 'raf' }
  | { id: number; kind: 'settle'; label: string; promise: number; state: 'fulfilled' | 'rejected' }
  | { id: number; kind: 'reaction'; label: string; promise: number; state: 'fulfilled' | 'rejected'; reaction: Reaction }

export interface WebApi {
  id: number
  kind: 'timer' | 'fetch' | 'delay'
  label: string
  startedAt: number
  readyAt: number
  task: Task
}

export type Phase = 'start' | 'stack' | 'micro' | 'macro' | 'render' | 'timer' | 'done'

export interface ConsoleLine {
  text: string
  level: 'log' | 'warn' | 'error'
  step: number
}

export interface EventLoopState {
  config: EventLoopConfig
  nowMs: number
  nextRenderMs: number
  phase: Phase
  note: string
  line: number | null
  stack: Frame[]
  webApis: WebApi[]
  macro: Task[]
  micro: Task[]
  raf: Task[]
  promises: Record<number, PromiseRec>
  /** Leksik muhitlar: nom -> promise (o'zgaruvchi) yoki resolve/reject. */
  envs: Record<number, { parent: number | null; vars: Record<string, { promise: number; role: 'value' | 'resolve' | 'reject' }> }>
  console: ConsoleLine[]
  nextId: number
  steps: number
  done: boolean
}

const FRAME_MS = 16
const MAX_STACK = 200

export const eventLoopModel: SimulationModel<EventLoopState, EventLoopConfig> = {
  id: 'event-loop',
  init: (config) => {
    const s: EventLoopState = {
      config,
      nowMs: 0,
      nextRenderMs: FRAME_MS,
      phase: 'start',
      note: 'Brauzer skriptni yukladi. Butun skript — birinchi macrotask (vazifa).',
      line: null,
      stack: [],
      webApis: [],
      macro: [],
      micro: [],
      raf: [],
      promises: {},
      envs: { 0: { parent: null, vars: {} } },
      console: [],
      nextId: 1,
      steps: 0,
      done: false,
    }
    s.macro.push({ id: s.nextId++, kind: 'run', label: 'Skript (main)', closure: { cb: config.program.main, env: 0 }, source: 'script' })
    return s
  },
  onTick: (s, ctx) => step(s, ctx),
}

// ------------------------------------------------------------------ yordamchilar

const cbName = (s: EventLoopState, cb: string) => s.config.program.callbacks[cb]?.name ?? cb

function newEnv(s: EventLoopState, parent: number | null) {
  const id = s.nextId++
  s.envs[id] = { parent, vars: {} }
  return id
}

function lookup(s: EventLoopState, env: number | null, name: string) {
  for (let e = env; e !== null && e !== undefined; e = s.envs[e]?.parent ?? null) {
    const v = s.envs[e]?.vars[name]
    if (v) return v
  }
  return null
}

function newPromise(s: EventLoopState, label: string): PromiseRec {
  const p: PromiseRec = { id: s.nextId++, label, state: 'pending', reactions: [], handled: false }
  s.promises[p.id] = p
  return p
}

function pushFrame(s: EventLoopState, closure: Closure, extra: Partial<Frame> = {}): Frame {
  if (s.stack.length >= MAX_STACK) throw new RangeError('Maximum call stack size exceeded')
  const cb = s.config.program.callbacks[closure.cb]
  const f: Frame = {
    id: s.nextId++,
    cb: closure.cb,
    label: cb?.name ?? closure.cb,
    pc: 0,
    env: newEnv(s, closure.env),
    asyncPromise: null,
    derived: null,
    adopt: null,
    awaiting: null,
    ...extra,
  }
  if (cb?.async && f.asyncPromise === null && !extra.pc) f.asyncPromise = newPromise(s, `${cb.name}() natijasi`).id
  s.stack.push(f)
  return f
}

function settle(s: EventLoopState, id: number, state: 'fulfilled' | 'rejected') {
  const p = s.promises[id]
  if (!p || p.state !== 'pending') return
  p.state = state
  for (const r of p.reactions) enqueueReaction(s, p, r)
  p.reactions = []
}

function enqueueReaction(s: EventLoopState, p: PromiseRec, r: Reaction) {
  const state = p.state as 'fulfilled' | 'rejected'
  let label: string
  if (r.kind === 'continue') label = `${r.label} davomi (await'dan keyin)`
  else if (r.kind === 'adopt') label = `promise #${r.target} ni hal qilish`
  else {
    const handler = pickHandler(r.link, state)
    label = handler ? `${cbName(s, handler.kind === 'fn' ? handler.cb : '')}` : `.${r.link.kind}() (o‘tkazib yuboriladi)`
    if (handler?.kind === 'settle') label = `${handler.name}()`
  }
  s.micro.push({ id: s.nextId++, kind: 'reaction', label, promise: p.id, state, reaction: r })
}

function pickHandler(link: ChainLink, state: 'fulfilled' | 'rejected'): CbRef | null {
  if (link.kind === 'then') return state === 'fulfilled' ? link.cb : (link.onRejected ?? null)
  if (link.kind === 'catch') return state === 'rejected' ? link.cb : null
  return link.cb // finally — har doim
}

function addReaction(s: EventLoopState, p: PromiseRec, r: Reaction) {
  p.handled = true
  if (p.state === 'pending') p.reactions.push(r)
  else enqueueReaction(s, p, r)
}

/** Promise manbasini yaratadi (Web API'ga yuborish, executor'ni chaqirish va h.k.). */
function createSource(s: EventLoopState, src: PromiseSource, env: number, ctx: SimContext): { promise: PromiseRec; note: string } {
  switch (src.kind) {
    case 'resolved': {
      const p = newPromise(s, src.label)
      p.state = 'fulfilled'
      return { promise: p, note: `${src.label} — darhol hal bo‘lgan promise` }
    }
    case 'rejected': {
      const p = newPromise(s, src.label)
      p.state = 'rejected'
      return { promise: p, note: `${src.label} — darhol rad etilgan promise` }
    }
    case 'fetch':
    case 'delay': {
      const ms = src.kind === 'fetch' ? s.config.networkMs : src.ms
      const label = src.kind === 'fetch' ? `fetch(${src.label})` : `delay(${src.ms})`
      const p = newPromise(s, label)
      s.webApis.push({
        id: s.nextId++,
        kind: src.kind,
        label,
        startedAt: s.nowMs,
        readyAt: s.nowMs + ms,
        task: { id: s.nextId++, kind: 'settle', label: `${label} tugadi`, promise: p.id, state: 'fulfilled' },
      })
      return {
        promise: p,
        note:
          src.kind === 'fetch'
            ? `${label} — so‘rov brauzerning tarmoq qismiga (Web API) yuborildi. JS kutib turmaydi.`
            : `${label} — taymer Web API'da ishga tushdi, promise ${ms}ms dan keyin hal bo‘ladi.`,
      }
    }
    case 'new': {
      const p = newPromise(s, 'new Promise')
      const execEnv = newEnv(s, env)
      if (src.resolveName) s.envs[execEnv].vars[src.resolveName] = { promise: p.id, role: 'resolve' }
      if (src.rejectName) s.envs[execEnv].vars[src.rejectName] = { promise: p.id, role: 'reject' }
      pushFrame(s, { cb: src.executor, env: execEnv })
      return { promise: p, note: 'new Promise — executor funksiyasi darhol (sinxron) chaqiriladi.' }
    }
    case 'call': {
      const f = pushFrame(s, { cb: src.cb, env })
      return { promise: s.promises[f.asyncPromise!], note: `${cbName(s, src.cb)}() chaqirildi — async funksiya ham birinchi await'gacha sinxron ishlaydi.` }
    }
    case 'ref': {
      const v = lookup(s, env, src.name)
      if (!v) {
        ctx.log(`${src.name} — promise topilmadi`, 'warn')
        const p = newPromise(s, src.name)
        p.state = 'fulfilled'
        return { promise: p, note: `${src.name} promise emas — oddiy qiymat sifatida qabul qilindi` }
      }
      return { promise: s.promises[v.promise], note: `${src.name} — mavjud promise` }
    }
  }
}

/** Zanjirdagi .then/.catch/.finally larni ro'yxatdan o'tkazadi; oxirgi promise'ni qaytaradi. */
function attachLinks(s: EventLoopState, base: PromiseRec, links: ChainLink[], env: number): PromiseRec {
  let cur = base
  for (const link of links) {
    const derived = newPromise(s, `.${link.kind}() natijasi`)
    addReaction(s, cur, { kind: 'link', link, env, derived: derived.id })
    cur = derived
  }
  return cur
}

function closureOf(ref: CbRef, env: number): Closure | null {
  return ref.kind === 'fn' ? { cb: ref.cb, env } : null
}

function finishFrame(s: EventLoopState, f: Frame, outcome: 'fulfilled' | 'rejected') {
  s.stack.pop()
  if (f.asyncPromise !== null) settleOrAdopt(s, f.asyncPromise, f.adopt, outcome)
  if (f.derived) {
    const state = f.derived.mode === 'finally' && outcome === 'fulfilled' ? f.derived.state : outcome
    settleOrAdopt(s, f.derived.id, f.adopt, state)
  }
}

function settleOrAdopt(s: EventLoopState, target: number, adopt: number | null, state: 'fulfilled' | 'rejected') {
  if (adopt !== null && state === 'fulfilled') addReaction(s, s.promises[adopt], { kind: 'adopt', target })
  else settle(s, target, state)
}

// ------------------------------------------------------------------ bitta qadam

function step(s: EventLoopState, ctx: SimContext) {
  if (s.done) return
  s.steps++
  // Vaqti kelgan Web API'lar navbatga tushadi (stack band bo'lsa ham)
  moveReadyWebApis(s)

  const top = s.stack[s.stack.length - 1]
  if (top) {
    s.phase = 'stack'
    try {
      runOp(s, top, ctx)
    } catch (e) {
      if (e instanceof RangeError) {
        s.console.push({ text: `Uncaught RangeError: ${e.message}`, level: 'error', step: s.steps })
        s.stack = []
        s.note = 'Call stack to‘lib ketdi (cheksiz rekursiya?). Stack tozalandi.'
      } else throw e
    }
    return
  }

  if (s.micro.length > 0) {
    s.phase = 'micro'
    const t = s.micro.shift()!
    startTask(s, t, ctx)
    s.note = `Stack bo‘sh → avval microtask navbati: “${t.label}”. ${s.micro.length > 0 ? 'Microtask’lar navbat to‘liq bo‘shamaguncha ketma-ket bajariladi.' : ''}`.trim()
    return
  }

  // Microtask'lar tugadi: hech kim ushlamagan rad etilgan promise'lar haqida xabar
  const unhandled = Object.values(s.promises).filter((p) => p.state === 'rejected' && !p.handled)
  if (unhandled.length > 0) {
    for (const p of unhandled) {
      p.handled = true
      s.console.push({ text: `Uncaught (in promise) — ${p.label}`, level: 'error', step: s.steps })
    }
    s.phase = 'micro'
    s.line = null
    s.note = 'Rad etilgan promise’ni hech kim .catch() bilan ushlamadi — brauzer "Uncaught (in promise)" xatosini chiqaradi.'
    return
  }

  if (s.raf.length > 0 && s.nowMs >= s.nextRenderMs) {
    s.phase = 'render'
    const tasks = s.raf
    s.raf = []
    // rAF callback'larini teskari tartibda stack'ka qo'yamiz, birinchisi tepada bo'lsin
    for (const t of [...tasks].reverse()) startTask(s, t, ctx)
    s.nextRenderMs = (Math.floor(s.nowMs / FRAME_MS) + 1) * FRAME_MS
    s.note = `🎨 Render vaqti (${s.nowMs}ms): requestAnimationFrame callback'lari chizishdan oldin bajariladi.`
    s.line = null
    return
  }

  if (s.macro.length > 0) {
    s.phase = 'macro'
    const t = s.macro.shift()!
    startTask(s, t, ctx)
    s.note = `Microtask’lar yo‘q → macrotask navbatidan bitta vazifa olindi: “${t.label}”.`
    return
  }

  const pending = [...s.webApis.map((w) => w.readyAt), ...(s.raf.length > 0 ? [s.nextRenderMs] : [])]
  if (pending.length > 0) {
    const next = Math.min(...pending)
    s.phase = 'timer'
    s.note = `Hamma navbat bo‘sh — brauzer kutmoqda. Vaqt ${s.nowMs}ms → ${next}ms ga o‘tdi.`
    s.nowMs = Math.max(s.nowMs, next)
    s.line = null
    moveReadyWebApis(s)
    return
  }

  s.phase = 'done'
  s.done = true
  s.line = null
  s.note = 'Stack, navbatlar va Web API bo‘sh — dastur tugadi.'
}

function moveReadyWebApis(s: EventLoopState) {
  const ready = s.webApis.filter((w) => w.readyAt <= s.nowMs).sort((a, b) => a.readyAt - b.readyAt || a.id - b.id)
  if (ready.length === 0) return
  s.webApis = s.webApis.filter((w) => w.readyAt > s.nowMs)
  for (const w of ready) s.macro.push(w.task)
}

function startTask(s: EventLoopState, t: Task, ctx: SimContext) {
  if (t.kind === 'run') {
    pushFrame(s, t.closure)
    s.line = s.config.program.callbacks[t.closure.cb]?.line ?? null
    return
  }
  if (t.kind === 'settle') {
    settle(s, t.promise, t.state)
    s.line = null
    return
  }
  const r = t.reaction
  if (r.kind === 'continue') {
    s.stack.push({
      id: s.nextId++,
      cb: r.cb,
      label: `${r.label} (davomi)`,
      pc: r.pc,
      env: r.env,
      asyncPromise: r.asyncPromise,
      derived: null,
      adopt: null,
      awaiting: null,
    })
    s.line = null
    return
  }
  if (r.kind === 'adopt') {
    settle(s, r.target, t.state)
    return
  }
  const handler = pickHandler(r.link, t.state)
  if (!handler) {
    // Mos handler yo'q — natija keyingi promise'ga o'tadi
    settle(s, r.derived, t.state)
    return
  }
  if (handler.kind === 'settle') {
    const v = lookup(s, r.env, handler.name)
    if (v) settle(s, v.promise, v.role === 'reject' ? 'rejected' : 'fulfilled')
    settle(s, r.derived, 'fulfilled')
    return
  }
  pushFrame(s, closureOf(handler, r.env)!, {
    derived: { id: r.derived, mode: r.link.kind === 'finally' ? 'finally' : 'value', state: t.state },
  })
  s.line = s.config.program.callbacks[handler.cb]?.line ?? null
  void ctx
}

function runOp(s: EventLoopState, f: Frame, ctx: SimContext) {
  if (f.awaiting !== null) {
    const p = s.promises[f.awaiting]
    f.awaiting = null
    suspend(s, f, p)
    s.note = `await — “${f.label}” to‘xtadi va stack'dan chiqdi; promise hal bo‘lgach davomi microtask sifatida qaytadi.`
    return
  }
  const cb = s.config.program.callbacks[f.cb]
  const op: Op | undefined = cb?.ops[f.pc]
  if (!op) {
    s.line = null
    const extra = f.asyncPromise !== null ? ' async funksiya promise’i hal bo‘ldi.' : f.derived ? ' Zanjirdagi keyingi promise hal bo‘ldi.' : ''
    s.note = `“${f.label}” tugadi — stack'dan olib tashlandi.${extra}`
    finishFrame(s, f, 'fulfilled')
    return
  }
  f.pc++
  s.line = op.line
  switch (op.kind) {
    case 'log':
      s.console.push({ text: op.text, level: op.level, step: s.steps })
      s.note = `console.${op.level}: “${op.text}” — darhol (sinxron) chiqadi.`
      return
    case 'stmt':
      s.note = `Sinxron kod: ${op.text}`
      return
    case 'block':
      s.nowMs += op.ms
      s.note = `${op.ms}ms davom etadigan og‘ir sinxron ish — bu vaqtda brauzer hech narsa qila olmaydi (taymerlar ham kutadi).`
      return
    case 'call':
      pushFrame(s, { cb: op.cb, env: f.env })
      s.note = `${op.text} — yangi frame call stack'ka qo‘shildi.`
      return
    case 'timer':
    case 'micro':
    case 'raf': {
      const closure = closureOf(op.cb, f.env)
      const settleName = op.cb.kind === 'settle' ? op.cb.name : null
      const label = closure ? cbName(s, closure.cb) : `${settleName}()`
      let task: Task
      if (closure) {
        task = { id: s.nextId++, kind: 'run', label, closure, source: op.kind === 'timer' ? 'timeout' : op.kind === 'micro' ? 'microtask' : 'raf' }
      } else {
        const v = lookup(s, f.env, settleName!)
        task = { id: s.nextId++, kind: 'settle', label, promise: v?.promise ?? -1, state: v?.role === 'reject' ? 'rejected' : 'fulfilled' }
      }
      if (op.kind === 'timer') {
        s.webApis.push({ id: s.nextId++, kind: 'timer', label: `setTimeout ${op.ms}ms`, startedAt: s.nowMs, readyAt: s.nowMs + op.ms, task })
        s.note =
          op.ms === 0
            ? 'setTimeout(…, 0) — 0ms bo‘lsa ham callback darhol emas, macrotask navbati orqali, stack va microtask’lar bo‘shagach bajariladi.'
            : `setTimeout — taymer Web API'ga topshirildi. ${op.ms}ms o‘tgach callback macrotask navbatiga tushadi.`
      } else if (op.kind === 'micro') {
        s.micro.push(task)
        s.note = 'queueMicrotask — callback microtask navbatiga qo‘yildi.'
      } else {
        s.raf.push(task)
        s.note = 'requestAnimationFrame — callback keyingi kadr chizilishidan oldin bajariladi.'
      }
      return
    }
    case 'promise': {
      const { promise, note } = createSource(s, op.source, f.env, ctx)
      const last = attachLinks(s, promise, op.links, f.env)
      if (op.bindTo) s.envs[f.env].vars[op.bindTo] = { promise: last.id, role: 'value' }
      const thenNote = op.links.length > 0 ? ` .${op.links.map((l) => l.kind).join('/.')}() callback'lari promise hal bo‘lganda microtask bo‘lib navbatga tushadi.` : ''
      s.note = `${note}${thenNote}`
      return
    }
    case 'await': {
      const { promise, note } = createSource(s, op.source, f.env, ctx)
      const last = attachLinks(s, promise, op.links, f.env)
      if (s.stack[s.stack.length - 1] !== f) {
        // Avval executor / chaqirilgan async funksiya bajariladi, keyin await kutishni boshlaydi
        f.awaiting = last.id
        s.note = `${note} (await shu chaqiruv tugagach kutishni boshlaydi.)`
        return
      }
      suspend(s, f, last)
      s.note = `${note} await — funksiya shu yerda to‘xtaydi va stack'dan chiqadi; promise hal bo‘lgach davomi microtask sifatida qaytadi.`
      return
    }
    case 'settle': {
      const v = lookup(s, f.env, op.name)
      if (v) settle(s, v.promise, v.role === 'reject' ? 'rejected' : 'fulfilled')
      s.note = `${op.text} — promise ${v?.role === 'reject' ? 'rad etildi' : 'hal bo‘ldi'}; unga ulangan .then/await'lar microtask navbatiga tushadi.`
      return
    }
    case 'return': {
      if (op.source) {
        const { promise } = createSource(s, op.source, f.env, ctx)
        const last = attachLinks(s, promise, op.links, f.env)
        f.adopt = last.id
      }
      f.pc = cb.ops.length
      s.note = `${op.text} — funksiya tugaydi.`
      return
    }
    case 'throw': {
      s.note = `${op.text} — xato.`
      if (f.asyncPromise !== null || f.derived) {
        s.note += ' Bu callback/async funksiya promise’ini rad etadi (.catch tutadi).'
        finishFrame(s, f, 'rejected')
      } else {
        s.console.push({ text: `Uncaught ${op.error}`, level: 'error', step: s.steps })
        s.stack.pop()
        s.note += ' Hech kim ushlamadi — "Uncaught" xatosi, joriy vazifa to‘xtadi.'
      }
      return
    }
  }
}

/** await: funksiyani to'xtatib, davomini promise'ga reaksiya sifatida qo'yadi. */
function suspend(s: EventLoopState, f: Frame, p: PromiseRec) {
  const idx = s.stack.lastIndexOf(f)
  s.stack.splice(idx, 1)
  addReaction(s, p, { kind: 'continue', cb: f.cb, pc: f.pc, env: f.env, asyncPromise: f.asyncPromise, label: f.label.replace(/ \(davomi\)$/, '') })
}

