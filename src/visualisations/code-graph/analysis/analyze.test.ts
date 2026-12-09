import { analyzeCode } from './analyze'
import type { FlowGraph } from './types'

const edge = (g: FlowGraph, fromLabel: string, toLabel: string) => {
  const from = g.nodes.find((n) => n.label.includes(fromLabel))
  const to = g.nodes.find((n) => n.label.includes(toLabel))
  return g.edges.find((e) => e.from === from?.id && e.to === to?.id)
}

describe('flowchart', () => {
  it('groups simple statements and links start to end', () => {
    const { flowcharts } = analyzeCode('const a = 1\nlet b = a + 1\nconsole.log(b)')
    const main = flowcharts[0]
    expect(main.nodes.map((n) => n.kind)).toEqual(['start', 'stmt', 'end'])
    expect(main.nodes[1].label.split('\n')).toHaveLength(3)
    expect(main.nodes[1]).toMatchObject({ line: 1, endLine: 3 })
    expect(main.edges).toHaveLength(2)
  })

  it('builds if/else with yes/no branches', () => {
    const g = analyzeCode('if (x > 1) {\n  a()\n} else {\n  b()\n}\nc()').flowcharts[0]
    const d = g.nodes.find((n) => n.kind === 'decision')!
    expect(d.label).toBe('x > 1')
    expect(g.edges.filter((e) => e.from === d.id).map((e) => e.kind).sort()).toEqual(['no', 'yes'])
    expect(edge(g, 'a()', 'c()')).toBeDefined()
    expect(edge(g, 'b()', 'c()')).toBeDefined()
  })

  it('builds a for loop with a back edge and an exit', () => {
    const g = analyzeCode('for (let i = 0; i < 3; i++) {\n  sum += i\n}\ndone()').flowcharts[0]
    expect(edge(g, 'i++', 'i < 3')?.kind).toBe('back')
    expect(edge(g, 'sum += i', 'i++')).toBeDefined()
    expect(edge(g, 'i < 3', 'done()')?.kind).toBe('no')
  })

  it('routes break and continue', () => {
    const g = analyzeCode(
      'while (true) {\n  if (a) break\n  if (b) continue\n  work()\n}\nafter()',
    ).flowcharts[0]
    const ifA = g.nodes.find((n) => n.label === 'a')!
    const after = g.nodes.find((n) => n.label === 'after()')!
    expect(g.edges.some((e) => e.from === ifA.id && e.to === after.id && e.kind === 'yes')).toBe(true)
    const loop = g.nodes.find((n) => n.label === 'true')!
    const ifB = g.nodes.find((n) => n.label === 'b')!
    expect(g.edges.some((e) => e.from === ifB.id && e.to === loop.id && e.kind === 'yes')).toBe(true)
  })

  it('makes a flowchart per function and links return to the end', () => {
    const { flowcharts } = analyzeCode('function f(n) {\n  if (n < 2) return 1\n  return n * f(n - 1)\n}\nconst g = (x) => x * 2')
    expect(flowcharts.map((f) => f.name)).toEqual(['Asosiy dastur', 'f', 'g'])
    const f = flowcharts[1]
    expect(f.nodes[0].label).toBe('ƒ f(n)')
    const returns = f.nodes.filter((n) => n.kind === 'return')
    expect(returns).toHaveLength(2)
    for (const r of returns) expect(f.edges.some((e) => e.from === r.id && e.to === 'end')).toBe(true)
    expect(flowcharts[2].nodes.map((n) => n.kind)).toEqual(['start', 'return', 'end'])
    // funksiya e'lonlari asosiy grafikda alohida tugun bo'lmaydi
    expect(flowcharts[0].nodes[1].label).toBe('const g = ƒ(x)')
  })

  it('sends throw inside try to catch, and handles finally', () => {
    const g = analyzeCode('try {\n  if (x) throw new Error("e")\n  ok()\n} catch (e) {\n  bad()\n} finally {\n  fin()\n}').flowcharts[0]
    const thr = g.nodes.find((n) => n.kind === 'throw')!
    const c = g.nodes.find((n) => n.label === 'catch (e)')!
    expect(g.edges.some((e) => e.from === thr.id && e.to === c.id && e.kind === 'exception')).toBe(true)
    expect(edge(g, 'ok()', 'finally')).toBeDefined()
    expect(edge(g, 'bad()', 'finally')).toBeDefined()
  })

  it('handles switch with fallthrough, do-while and for-of', () => {
    const g = analyzeCode(
      'switch (k) {\n case 1:\n  a()\n case 2:\n  b(); break\n default:\n  c()\n}\ndo {\n  i++\n} while (i < 3)\nfor (const x of xs) {\n  use(x)\n}',
    ).flowcharts[0]
    expect(edge(g, 'a()', 'b()')).toBeDefined() // fallthrough: case 1 -> case 2
    expect(edge(g, 'b()', 'i++')).toBeDefined() // break -> switch'dan keyingi do-while tanasi
    expect(g.edges.some((e) => e.kind === 'case' && e.label === 'default')).toBe(true)
    expect(edge(g, 'i < 3', 'i++')).toMatchObject({ kind: 'yes', back: true })
    const loop = g.nodes.find((n) => n.kind === 'loop')!
    expect(loop.label).toBe('for (const x of xs)')
  })

  it('reports syntax errors with a line', () => {
    const r = analyzeCode('let a = 1\nif (')
    expect(r.error?.line).toBe(2)
    expect(r.flowcharts).toEqual([])
  })
})

describe('call graph', () => {
  it('finds calls, recursion, callbacks and externals', () => {
    const { callGraph } = analyzeCode(
      [
        'function fact(n) { return n < 2 ? 1 : n * fact(n - 1) }',
        'const double = (x) => x * 2',
        'function main() {',
        '  console.log(fact(5))',
        '  return [1, 2].map(double).map((y) => fact(y))',
        '}',
        'main()',
        'main()',
      ].join('\n'),
    )
    const id = (name: string) => callGraph.nodes.find((n) => n.name === name)!.id
    const e = (from: string, to: string) => callGraph.edges.find((x) => x.from === from && x.to === to)
    expect(callGraph.nodes.find((n) => n.name === 'fact')!.recursive).toBe(true)
    expect(e('main', id('main'))?.count).toBe(2)
    expect(e(id('main'), id('fact'))?.count).toBe(2) // anonim callback ichidagi chaqiruv ham main'ga yoziladi
    expect(e(id('main'), id('double'))?.kind).toBe('callback')
    expect(e(id('main'), 'ext:console.log')).toBeDefined()
    expect(e(id('main'), 'ext:.map')?.count).toBe(2)
    expect(callGraph.nodes.find((n) => n.id === 'ext:.map')?.kind).toBe('external')
  })

  it('names object methods with their object', () => {
    const { callGraph } = analyzeCode('const counter = {\n  n: 0,\n  inc() { this.n++; this.log() },\n  log() {}\n}\ncounter.inc()')
    const inc = callGraph.nodes.find((n) => n.name === 'counter.inc')!
    const log = callGraph.nodes.find((n) => n.name === 'counter.log')!
    expect(callGraph.edges.some((e) => e.from === 'main' && e.to === inc.id)).toBe(true)
    expect(callGraph.edges.some((e) => e.from === inc.id && e.to === log.id)).toBe(true)
  })
})

describe('finally', () => {
  it('routes returns in try/catch through finally before the end', () => {
    const g = analyzeCode('function f() {\n  try {\n    return 1\n  } catch (e) {\n    return 2\n  } finally {\n    log()\n  }\n}').flowcharts[1]
    const fin = g.nodes.find((n) => n.label === 'finally')!
    for (const r of g.nodes.filter((n) => n.kind === 'return')) {
      expect(g.edges.some((e) => e.from === r.id && e.to === fin.id)).toBe(true)
      expect(g.edges.some((e) => e.from === r.id && e.to === 'end')).toBe(false)
    }
    const log = g.nodes.find((n) => n.label === 'log()')!
    expect(g.edges.find((e) => e.from === log.id && e.to === 'end')?.label).toBe('return')
  })
})
