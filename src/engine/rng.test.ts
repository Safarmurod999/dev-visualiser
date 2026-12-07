import { createRng, hashSeed } from './rng'

describe('rng', () => {
  it('is deterministic for the same seed', () => {
    const a = createRng('kafka')
    const b = createRng('kafka')
    const xs = Array.from({ length: 20 }, () => a.next())
    const ys = Array.from({ length: 20 }, () => b.next())
    expect(xs).toEqual(ys)
  })

  it('differs for different seeds', () => {
    expect(createRng(1).next()).not.toBe(createRng(2).next())
  })

  it('restores from saved state', () => {
    const r = createRng(42)
    r.next()
    const saved = r.getState()
    const expected = [r.next(), r.next()]
    r.setState(saved)
    expect([r.next(), r.next()]).toEqual(expected)
  })

  it('keeps values in range', () => {
    const r = createRng(7)
    for (let i = 0; i < 1000; i++) {
      const x = r.next()
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThan(1)
      const n = r.int(3, 5)
      expect(n).toBeGreaterThanOrEqual(3)
      expect(n).toBeLessThanOrEqual(5)
    }
  })

  it('hashes string seeds stably', () => {
    expect(hashSeed('abc')).toBe(hashSeed('abc'))
    expect(hashSeed(5)).toBe(5)
  })
})
