import { interpret } from './interpreter'
import type { Trace } from './types'

const out = (code: string) => {
  const t = interpret(code)
  if (t.error) throw new Error(t.error.message)
  return t.stdout
}
const last = (t: Trace) => t.steps[t.steps.length - 1]
const varsOf = (t: Trace, stepIdx: number, frame = 0) =>
  Object.fromEntries(t.steps[stepIdx].frames[frame].vars.map((v) => [v.name, v.value]))

describe('interpreter: language', () => {
  it('evaluates arithmetic, strings and templates like JS', () => {
    expect(out('console.log(1 + 2 * 3, 7 % 3, 2 ** 10, "a" + 1, `x=${1 + 1}`)')).toEqual(['7 1 1024 a1 x=2'])
  })

  it('handles let/const/var scoping and closures', () => {
    const code = `
      function counter() {
        let n = 0
        return () => ++n
      }
      const c = counter()
      c(); c()
      console.log(c())
      var fns = []
      for (let i = 0; i < 3; i++) fns.push(() => i)
      console.log(fns.map(f => f()).join(','))
    `
    expect(out(code)).toEqual(['3', '0,1,2'])
  })

  it('supports recursion', () => {
    expect(out('function f(n) { return n <= 1 ? 1 : n * f(n - 1) } console.log(f(5))')).toEqual(['120'])
  })

  it('supports loops, break and continue', () => {
    const code = `
      let s = 0
      for (let i = 0; i < 10; i++) { if (i % 2) continue; if (i > 6) break; s += i }
      let j = 0
      while (true) { j++; if (j === 3) break }
      do { j-- } while (j > 0)
      for (const x of [1, 2, 3]) s += x
      for (const k in { a: 1, b: 2 }) s += k.length
      console.log(s, j)
    `
    expect(out(code)).toEqual(['20 0'])
  })

  it('supports objects, arrays and references', () => {
    const code = `
      const a = [3, 1, 2]
      const b = a
      b.push(4)
      const o = { name: 'Ali', tags: a }
      o.age = 30
      console.log(a.length, o.tags === a, o)
      console.log(a.slice().sort((x, y) => x - y), a.filter(x => x > 1).map(x => x * 10), a.reduce((s, x) => s + x, 0))
    `
    expect(out(code)).toEqual(['4 true { name: "Ali", tags: [3, 1, 2, 4], age: 30 }', '[1, 2, 3, 4] [30, 20, 40] 10'])
  })

  it('supports try/catch/finally and throw', () => {
    const code = `
      try { null.x } catch (e) { console.log(e.name) } finally { console.log('fin') }
      try { throw 'boom' } catch (e) { console.log(e) }
    `
    expect(out(code)).toEqual(['TypeError', 'fin', 'boom'])
  })

  it('supports switch, ternary, logical and nullish operators', () => {
    const code = `
      function f(x) { switch (x) { case 1: return 'bir'; case 2: return 'ikki'; default: return 'ko‘p' } }
      console.log(f(1), f(2), f(9), null ?? 'def', 0 || 'or', 1 && 'and', typeof f, typeof y)
    `
    expect(out(code)).toEqual(['bir ikki ko‘p def or and function undefined'])
  })

  it('supports object methods with this', () => {
    expect(out('const o = { n: 2, twice() { return this.n * 2 } }; console.log(o.twice())')).toEqual(['4'])
  })
})

describe('interpreter: trace', () => {
  it('records a step per statement with lines', () => {
    const t = interpret('let a = 1\nlet b = 2\nconsole.log(a + b)')
    expect(t.steps.map((s) => s.line)).toEqual([1, 2, 3, 3])
    expect(last(t).kind).toBe('done')
    expect(last(t).stdoutLength).toBe(1)
  })

  it('shows frames during a call and the return value', () => {
    const t = interpret('function add(x, y) {\n  return x + y\n}\nconst r = add(2, 3)')
    const call = t.steps.find((s) => s.kind === 'call')!
    expect(call.frames.map((f) => f.name)).toEqual(['Global', 'add'])
    expect(call.frames[1].vars).toEqual([
      { name: 'x', value: { k: 'num', v: 2 }, constant: false },
      { name: 'y', value: { k: 'num', v: 3 }, constant: false },
    ])
    const ret = t.steps.find((s) => s.kind === 'return')!
    expect(ret.frames[1].returnValue).toEqual({ k: 'num', v: 5 })
    expect(varsOf(t, t.steps.length - 1).r).toEqual({ k: 'num', v: 5 })
  })

  it('puts arrays/objects on the heap and shares references', () => {
    const t = interpret('const a = [1, 2]\nconst b = a\nconst o = { a }')
    const s = last(t)
    const v = Object.fromEntries(s.frames[0].vars.map((x) => [x.name, x.value]))
    expect(v.a).toEqual(v.b)
    expect(v.a.k).toBe('ref')
    const id = (v.a as { id: number }).id
    expect(s.heap[id]).toEqual({ kind: 'array', items: [{ k: 'num', v: 1 }, { k: 'num', v: 2 }] })
    expect(Object.keys(s.heap)).toHaveLength(2)
  })

  it('hides unreachable objects', () => {
    const t = interpret('let a = [1]\na = null')
    expect(Object.keys(last(t).heap)).toHaveLength(0)
  })

  it('does not show built-ins as variables', () => {
    const t = interpret('let x = 1')
    expect(last(t).frames[0].vars.map((v) => v.name)).toEqual(['x'])
  })
})

describe('interpreter: errors and limits', () => {
  it('reports syntax errors with a line', () => {
    const t = interpret('let a = 1\nlet b = (')
    expect(t.error?.message).toMatch(/Sintaksis xatosi/)
    expect(t.steps).toHaveLength(0)
    expect(t.error?.line).toBe(2)
  })

  it('reports uncaught runtime errors', () => {
    const t = interpret('let a = 1\nb + 1')
    expect(t.error?.message).toMatch(/ReferenceError: b aniqlanmagan/)
    expect(t.error?.line).toBe(2)
    expect(last(t).kind).toBe('error')
  })

  it('stops infinite loops at the step limit', () => {
    const t = interpret('while (true) {}', { maxSteps: 200 })
    expect(t.truncated).toBe(true)
    expect(t.steps.length).toBeLessThanOrEqual(201)
  })

  it('stops runaway recursion', () => {
    const t = interpret('function f() { return f() }\nf()', { maxCallDepth: 50 })
    expect(t.error?.message).toMatch(/RangeError/)
  })

  it('rejects const reassignment', () => {
    expect(interpret('const a = 1\na = 2').error?.message).toMatch(/const/)
  })

  it('explains unsupported features', () => {
    expect(interpret('class A {}').error?.message).toMatch(/“class” hali qo‘llab-quvvatlanmaydi/)
    expect(interpret('const { a } = {}').error?.message).toMatch(/destrukturizatsiya/)
  })

  it('has no access to the real environment', () => {
    expect(interpret('window.alert(1)').error?.message).toMatch(/window aniqlanmagan/)
    expect(interpret('globalThis.fetch("x")').error?.message).toMatch(/aniqlanmagan/)
  })

  it('is deterministic (Math.random is seeded)', () => {
    expect(out('console.log(Math.random())')).toEqual(out('console.log(Math.random())'))
  })
})
