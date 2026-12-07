import { SimulationEngine } from '@/engine'
import { DEFAULT_QUEUE_CONFIG, queueModel } from './model'

const make = (over = {}) => new SimulationEngine(queueModel, { ...DEFAULT_QUEUE_CONFIG, ...over }, { seed: 'q' })

describe('queue demo model', () => {
  it('conserves jobs', () => {
    const e = make()
    e.step(300)
    const s = e.state
    const busy = s.workers.filter((w) => w.job).length
    expect(s.produced).toBe(s.processed + s.dropped + s.queue.length + busy)
  })

  it('backs up when producers outpace workers', () => {
    const e = make({ arrivalRate: 0.9, serviceTime: 10, workers: 1 })
    e.step(200)
    expect(e.state.queue.length).toBe(DEFAULT_QUEUE_CONFIG.capacity)
    expect(e.state.dropped).toBeGreaterThan(0)
  })

  it('drains when workers are added', () => {
    const e = make({ arrivalRate: 0.9, serviceTime: 10, workers: 1 })
    e.step(100)
    e.dispatch({ type: 'setWorkers', value: 12 })
    e.dispatch({ type: 'setArrivalRate', value: 0.2 })
    e.step(200)
    expect(e.state.queue.length).toBeLessThan(5)
  })

  it('returns jobs of removed workers to the queue', () => {
    const e = make({ arrivalRate: 1, workers: 4 })
    e.step(5)
    const busy = e.state.workers.filter((w) => w.job).length
    const before = e.state.queue.length
    e.dispatch({ type: 'setWorkers', value: 0 })
    expect(e.state.queue.length).toBe(before + busy)
  })

  it('replays identically after rewind with inputs', () => {
    const e = make()
    e.step(40)
    e.dispatch({ type: 'setWorkers', value: 1 })
    e.step(60)
    const final = structuredClone(e.state)
    e.seek(3)
    e.seek(100)
    expect(e.state).toEqual(final)
  })
})
