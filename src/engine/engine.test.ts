import { SimulationEngine } from './engine'
import type { SimulationModel } from './types'

interface S {
  count: number
  rate: number
  done: number
  trace: string[]
}
type Input = { type: 'setRate'; value: number }

/** Kichik test modeli: har tick tasodifiy ish keladi, 3 tick'dan keyin tugaydi. */
const model: SimulationModel<S, { rate: number }, Input> = {
  id: 'test',
  init: (config, ctx) => {
    ctx.schedule(2, 'hello')
    return { count: 0, rate: config.rate, done: 0, trace: [] }
  },
  onTick: (s, ctx) => {
    if (ctx.rng.chance(s.rate)) {
      s.count++
      ctx.schedule(3, 'done', { at: ctx.tick })
    }
  },
  handleEvent: (s, e, ctx) => {
    s.trace.push(`${ctx.tick}:${e.type}`)
    if (e.type === 'done') {
      s.done++
      ctx.log(`done ${s.done}`)
    }
  },
  handleInput: (s, input) => {
    if (input.type === 'setRate') s.rate = input.value
  },
}

const make = (seed: string | number = 'seed', snapshotInterval = 10) =>
  new SimulationEngine(model, { rate: 0.5 }, { seed, snapshotInterval })

describe('SimulationEngine', () => {
  it('runs deterministically for the same seed', () => {
    const a = make()
    const b = make()
    a.step(200)
    b.step(200)
    expect(a.state).toEqual(b.state)
  })

  it('different seeds give different runs', () => {
    const a = make('x')
    const b = make('y')
    a.step(200)
    b.step(200)
    expect(a.state.trace).not.toEqual(b.state.trace)
  })

  it('processes scheduled events at the right tick', () => {
    const e = new SimulationEngine(model, { rate: 0 })
    e.step(5)
    expect(e.state.trace).toEqual(['2:hello'])
  })

  it('rewinds and replays to an identical state', () => {
    const e = make()
    e.step(37)
    const at37 = structuredClone(e.state)
    const log37 = e.log.map((l) => l.id)
    e.step(50)
    e.seek(37)
    expect(e.tick).toBe(37)
    expect(e.state).toEqual(at37)
    expect(e.log.map((l) => l.id)).toEqual(log37)
    e.seek(87)
    const fresh = make()
    fresh.step(87)
    expect(e.state).toEqual(fresh.state)
  })

  it('records inputs and replays them after rewind', () => {
    const e = make()
    e.step(20)
    e.dispatch({ type: 'setRate', value: 1 })
    e.step(30)
    const final = structuredClone(e.state)
    e.seek(5)
    expect(e.state.rate).toBe(0.5)
    e.seek(50)
    expect(e.state).toEqual(final)
  })

  it('applies an input recorded at a snapshot tick on restore', () => {
    const e = make('s', 10)
    e.step(10)
    e.dispatch({ type: 'setRate', value: 0 })
    e.step(10)
    const final = structuredClone(e.state)
    e.seek(10)
    expect(e.state.rate).toBe(0)
    e.seek(20)
    expect(e.state).toEqual(final)
  })

  it('branches the timeline when dispatching after a rewind', () => {
    const e = make()
    e.step(30)
    e.dispatch({ type: 'setRate', value: 1 })
    e.step(30)
    e.seek(10)
    e.dispatch({ type: 'setRate', value: 0 })
    expect(e.maxTick).toBe(10)
    expect(e.recordedInputs).toEqual([{ tick: 10, input: { type: 'setRate', value: 0 } }])
    const countAt10 = e.state.count
    e.step(20)
    expect(e.state.count).toBe(countAt10)
  })

  it('resets to the initial state', () => {
    const e = make()
    e.step(40)
    e.dispatch({ type: 'setRate', value: 1 })
    e.reset()
    expect(e.tick).toBe(0)
    expect(e.state.count).toBe(0)
    expect(e.recordedInputs).toHaveLength(0)
  })

  it('notifies subscribers', () => {
    const e = make()
    let calls = 0
    const off = e.subscribe(() => calls++)
    e.step()
    e.seek(0)
    off()
    e.step()
    expect(calls).toBe(2)
  })

  it('guards against infinite event loops', () => {
    const loop: SimulationModel<object, null> = {
      id: 'loop',
      init: (_c, ctx) => {
        ctx.schedule(1, 'again')
        return {}
      },
      handleEvent: (_s, _e, ctx) => ctx.schedule(0, 'again'),
    }
    const e = new SimulationEngine(loop, null, { maxEventsPerTick: 100 })
    expect(() => e.step()).toThrow(/limit/)
  })
})

describe('SimulationEngine scripts', () => {
  const script = [
    { tick: 30, input: { type: 'setRate' as const, value: 0 } },
    { tick: 10, input: { type: 'setRate' as const, value: 1 } },
  ]

  it('applies scripted inputs at their ticks', () => {
    const e = make()
    e.load({ rate: 0.5 }, 'seed', script)
    e.step(9)
    expect(e.state.rate).toBe(0.5)
    e.step(1)
    expect(e.state.rate).toBe(1)
    e.step(20)
    expect(e.state.rate).toBe(0)
  })

  it('keeps the script when the user intervenes or resets', () => {
    const e = make()
    e.load({ rate: 0.5 }, 'seed', script)
    e.step(20)
    e.seek(5)
    e.dispatch({ type: 'setRate', value: 0.2 })
    e.step(10)
    expect(e.state.rate).toBe(1)
    e.step(20)
    expect(e.state.rate).toBe(0)
    e.reset()
    expect(e.recordedInputs.every((r) => r.scripted)).toBe(true)
    expect(e.recordedInputs).toHaveLength(2)
  })
})
