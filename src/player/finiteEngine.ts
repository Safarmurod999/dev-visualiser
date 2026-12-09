import type { SimulationEngine } from '@/engine'
import type { Playable } from './playable'

/**
 * Oxiri bor simulyatsiya (masalan, Event Loop dasturi) uchun Playable: dvigatelni
 * `isDone` bo'lguncha oldindan yurgizib, oxirgi tick'ni aniqlaydi va boshiga qaytaradi.
 * Pleyer uni trace kabi boshqaradi (oxirida o'zi to'xtaydi). `load()` bilan dvigatelni
 * almashtirish mumkin — obunachilar saqlanib qoladi.
 */
export class FiniteEngine<S, C, I = never> implements Playable {
  readonly finite = true
  private _engine!: SimulationEngine<S, C, I>
  private end = 0
  private _truncated = false
  private version = 0
  private listeners = new Set<() => void>()
  private unsubscribe: (() => void) | null = null
  private readonly isDone: (s: Readonly<S>) => boolean
  private readonly limit: number

  constructor(engine: SimulationEngine<S, C, I>, isDone: (s: Readonly<S>) => boolean, limit = 5000) {
    this.isDone = isDone
    this.limit = limit
    this.load(engine)
  }

  load(engine: SimulationEngine<S, C, I>) {
    this.unsubscribe?.()
    this._engine = engine
    while (!this.isDone(engine.state) && engine.tick < this.limit) engine.step()
    this.end = engine.tick
    this._truncated = !this.isDone(engine.state)
    engine.seek(0)
    this.unsubscribe = engine.subscribe(() => this.notify())
    this.notify()
  }

  get engine() {
    return this._engine
  }
  get truncated() {
    return this._truncated
  }
  get tick() {
    return this._engine.tick
  }
  get maxTick() {
    return this.end
  }
  get state(): Readonly<S> {
    return this._engine.state
  }
  step(n = 1) {
    this.seek(this._engine.tick + n)
  }
  seek(t: number) {
    this._engine.seek(Math.max(0, Math.min(this.end, t)))
  }
  reset() {
    this.seek(0)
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
