import { EventQueue } from './eventQueue'

const ev = (time: number, seq: number) => ({ time, seq, type: 't', payload: null })

describe('EventQueue', () => {
  it('pops by time, then by insertion order', () => {
    const q = new EventQueue()
    ;[ev(5, 0), ev(1, 1), ev(3, 2), ev(1, 3), ev(3, 4), ev(0, 5)].forEach((e) => q.push(e))
    const out: [number, number][] = []
    while (q.size) {
      const e = q.pop()!
      out.push([e.time, e.seq])
    }
    expect(out).toEqual([
      [0, 5],
      [1, 1],
      [1, 3],
      [3, 2],
      [3, 4],
      [5, 0],
    ])
  })

  it('round-trips through toArray', () => {
    const q = new EventQueue([ev(2, 0), ev(1, 1)])
    const copy = EventQueue.fromHeapArray(q.toArray())
    q.pop()
    expect(copy.size).toBe(2)
    expect(copy.pop()?.seq).toBe(1)
  })
})
