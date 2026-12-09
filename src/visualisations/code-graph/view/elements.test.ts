import { analyzeCode } from '../analysis/analyze'
import { callElements, flowElements } from './elements'

describe('flowElements', () => {
  const g = analyzeCode('let i = 0\nwhile (i < 3) {\n  if (i === 1) {\n    i += 2\n  } else {\n    i++\n  }\n}\ndone()').flowcharts[0]
  const { nodes, edges } = flowElements(g, null, 4)

  it('places the end node at the bottom', () => {
    const end = nodes.find((n) => n.id === 'end')!
    for (const n of nodes) expect(n.position.y).toBeLessThanOrEqual(end.position.y)
  })

  it('routes loop back edges through a lane right of the loop body', () => {
    const back = edges.filter((e) => g.edges.find((x) => x.id === e.id)?.back)
    expect(back.length).toBe(2)
    for (const e of back) {
      const laneX = Math.max(...e.data!.points.map((p) => p.x))
      const body = nodes.filter((n) => n.data.node.line >= 3 && n.data.node.line <= 7)
      for (const n of body) expect(laneX).toBeGreaterThan(n.position.x + n.data.width)
    }
  })

  it('marks the node under the cursor', () => {
    expect(nodes.find((n) => n.data.cursor)?.data.node.label).toBe('i += 2')
  })
})

describe('callElements', () => {
  const cg = analyzeCode('function a() { b(); console.log(1) }\nfunction b() {}\na()').callGraph
  it('hides externals unless asked', () => {
    expect(callElements(cg, null, false, new Set()).nodes.map((n) => n.id)).not.toContain('ext:console.log')
    expect(callElements(cg, null, true, new Set()).nodes.map((n) => n.id)).toContain('ext:console.log')
  })
})
