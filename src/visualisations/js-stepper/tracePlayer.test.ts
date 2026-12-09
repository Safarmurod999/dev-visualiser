import { interpret } from './interpreter/interpreter'
import { TracePlayer } from './tracePlayer'

const code = `function f(n) { return n * 2 }\nconst a = f(1)\nconst b = f(2)\nconsole.log(a + b)`

describe('TracePlayer', () => {
  it('is finite and clamps seek to the trace length', () => {
    const tp = new TracePlayer(interpret(code))
    expect(tp.finite).toBe(true)
    expect(tp.maxTick).toBe(tp.data.steps.length - 1)
    tp.seek(10_000)
    expect(tp.tick).toBe(tp.maxTick)
    expect(tp.current?.kind).toBe('done')
    tp.seek(-5)
    expect(tp.tick).toBe(0)
  })

  it('notifies subscribers and bumps the version', () => {
    const tp = new TracePlayer(interpret(code))
    const l = vi.fn()
    const off = tp.subscribe(l)
    const v = tp.getVersion()
    tp.step()
    expect(l).toHaveBeenCalledTimes(1)
    expect(tp.getVersion()).toBe(v + 1)
    tp.seek(tp.tick) // no change -> no notify
    expect(l).toHaveBeenCalledTimes(1)
    off()
    tp.step()
    expect(l).toHaveBeenCalledTimes(1)
  })

  it('jumps between calls and returns', () => {
    const tp = new TracePlayer(interpret(code))
    tp.jumpTo((s) => s.kind === 'call')
    expect(tp.current?.kind).toBe('call')
    const first = tp.tick
    tp.jumpTo((s) => s.kind === 'call')
    expect(tp.tick).toBeGreaterThan(first)
    tp.jumpTo((s) => s.kind === 'call', -1)
    expect(tp.tick).toBe(first)
  })

  it('load() swaps the trace and rewinds', () => {
    const tp = new TracePlayer(interpret(code))
    tp.seek(3)
    tp.load(interpret('let x = 1'))
    expect(tp.tick).toBe(0)
    expect(tp.data.stdout).toEqual([])
  })
})
