import type { Playable } from '@/player/playable'
import type { Trace, TraceStep } from './interpreter/types'

/** Tayyor trace'ni pleyer orqali boshqarish (tick = qadam indeksi). */
export class TracePlayer implements Playable {
  readonly finite = true
  private trace: Trace
  private index = 0
  private version = 0
  private listeners = new Set<() => void>()

  constructor(trace: Trace) {
    this.trace = trace
  }

  get tick() {
    return this.index
  }
  get maxTick() {
    return Math.max(0, this.trace.steps.length - 1)
  }
  get current(): TraceStep | undefined {
    return this.trace.steps[this.index]
  }
  get data(): Trace {
    return this.trace
  }

  load(trace: Trace) {
    this.trace = trace
    this.index = 0
    this.notify()
  }

  step(n = 1) {
    this.seek(this.index + n)
  }

  seek(tick: number) {
    const next = Math.max(0, Math.min(this.maxTick, Math.floor(tick)))
    if (next === this.index) return
    this.index = next
    this.notify()
  }

  reset() {
    this.seek(0)
  }

  /** Keyingi/oldingi shu turdagi qadamga sakrash (masalan, keyingi funksiya chaqiruvi). */
  jumpTo(predicate: (s: TraceStep) => boolean, direction: 1 | -1 = 1) {
    for (let i = this.index + direction; i >= 0 && i < this.trace.steps.length; i += direction) {
      if (predicate(this.trace.steps[i])) return this.seek(i)
    }
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => {
      this.listeners.delete(l)
    }
  }

  getVersion = () => this.version

  private notify() {
    this.version++
    for (const l of this.listeners) l()
  }
}
