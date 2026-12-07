import { assign } from './assignors'
import { partitionForKey, placeReplicas } from './partitioner'

const P = ['t-0', 't-1', 't-2', 't-3', 't-4', 't-5', 't-6']

describe('assignors', () => {
  it('range gives contiguous blocks, extras to first members', () => {
    expect(assign('range', ['b', 'a', 'c'], P)).toEqual({
      a: ['t-0', 't-1', 't-2'],
      b: ['t-3', 't-4'],
      c: ['t-5', 't-6'],
    })
  })

  it('roundrobin interleaves', () => {
    expect(assign('roundrobin', ['a', 'b', 'c'], P)).toEqual({
      a: ['t-0', 't-3', 't-6'],
      b: ['t-1', 't-4'],
      c: ['t-2', 't-5'],
    })
  })

  it('leaves extra members idle', () => {
    const r = assign('range', ['a', 'b', 'c', 'd'], ['t-0', 't-1'])
    expect(r.c).toEqual([])
    expect(r.d).toEqual([])
  })

  it('handles no members', () => {
    expect(assign('range', [], P)).toEqual({})
  })
})

describe('partitioner', () => {
  it('maps keys stably into range', () => {
    for (let k = 0; k < 50; k++) {
      const p = partitionForKey(k, 6)
      expect(p).toBe(partitionForKey(k, 6))
      expect(p).toBeGreaterThanOrEqual(0)
      expect(p).toBeLessThan(6)
    }
  })

  it('places replicas round-robin, capped by broker count', () => {
    expect(placeReplicas(0, 3, 3)).toEqual([0, 1, 2])
    expect(placeReplicas(2, 3, 2)).toEqual([2, 0])
    expect(placeReplicas(1, 2, 3)).toEqual([1, 0])
  })
})
