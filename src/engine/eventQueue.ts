import type { SimEvent } from './types'

/** (time, seq) bo'yicha tartiblangan binary heap. Bir vaqtdagi hodisalar qo'shilish tartibida chiqadi. */
export class EventQueue {
  private heap: SimEvent[]

  constructor(items: SimEvent[] = []) {
    this.heap = []
    for (const item of items) this.push(item)
  }

  get size(): number {
    return this.heap.length
  }

  peek(): SimEvent | undefined {
    return this.heap[0]
  }

  push(event: SimEvent): void {
    const h = this.heap
    h.push(event)
    let i = h.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (!before(h[i], h[parent])) break
      ;[h[i], h[parent]] = [h[parent], h[i]]
      i = parent
    }
  }

  pop(): SimEvent | undefined {
    const h = this.heap
    if (h.length === 0) return undefined
    const top = h[0]
    const last = h.pop()!
    if (h.length > 0) {
      h[0] = last
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        const r = l + 1
        let m = i
        if (l < h.length && before(h[l], h[m])) m = l
        if (r < h.length && before(h[r], h[m])) m = r
        if (m === i) break
        ;[h[i], h[m]] = [h[m], h[i]]
        i = m
      }
    }
    return top
  }

  /** Snapshot uchun: heap massivining nusxasi (tartib saqlanadi, qayta qurish shart emas). */
  toArray(): SimEvent[] {
    return structuredClone(this.heap)
  }

  static fromHeapArray(items: SimEvent[]): EventQueue {
    const q = new EventQueue()
    q.heap = structuredClone(items)
    return q
  }
}

function before(a: SimEvent, b: SimEvent): boolean {
  return a.time < b.time || (a.time === b.time && a.seq < b.seq)
}
