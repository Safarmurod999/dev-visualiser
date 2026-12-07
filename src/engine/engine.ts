import { EventQueue } from './eventQueue'
import { createRng, type Rng } from './rng'
import type { LogEntry, LogLevel, RecordedInput, SimContext, SimEvent, SimulationModel } from './types'

export interface EngineOptions {
  seed?: string | number
  /** Har necha tick'da snapshot olinadi. Kichik = tez orqaga qaytish, ko'proq xotira. */
  snapshotInterval?: number
  /** Logda saqlanadigan yozuvlar soni. */
  maxLog?: number
  /** Bitta tick ichida cheksiz sikldan himoya. */
  maxEventsPerTick?: number
}

interface Snapshot<S> {
  tick: number
  state: S
  queue: SimEvent[]
  rngState: number
  seq: number
  logCount: number
}

/**
 * Deterministik, diskret hodisalarga asoslangan simulyatsiya dvigateli.
 *
 * Bir tick'ning tartibi:
 *   1. tick++
 *   2. model.onTick()
 *   3. vaqti kelgan hodisalar (time, seq) tartibida model.handleEvent()
 *   4. (snapshot, kerak bo'lsa)
 *   5. shu tick'da yozilgan foydalanuvchi input'lari model.handleInput()
 *
 * Bir xil seed + config + input'lar => har doim bir xil natija. Shu sababli
 * orqaga qaytish = eng yaqin snapshot'ni tiklash va oldinga qayta hisoblash.
 */
export class SimulationEngine<S, C, I = never> {
  readonly model: SimulationModel<S, C, I>
  private config: C
  private seed: string | number
  private readonly snapshotInterval: number
  private readonly maxLog: number
  private readonly maxEventsPerTick: number

  private _tick = 0
  private _state!: S
  private _maxTick = 0
  private queue = new EventQueue()
  private rng: Rng
  private seq = 0
  private logEntries: LogEntry[] = []
  private logCount = 0
  private inputs: RecordedInput<I>[] = []
  private snapshots: Snapshot<S>[] = []
  private ctx: SimContext
  private listeners = new Set<() => void>()
  private _version = 0

  constructor(model: SimulationModel<S, C, I>, config: C, options: EngineOptions = {}) {
    this.model = model
    this.config = config
    this.seed = options.seed ?? 1
    this.snapshotInterval = Math.max(1, options.snapshotInterval ?? 50)
    this.maxLog = options.maxLog ?? 500
    this.maxEventsPerTick = options.maxEventsPerTick ?? 100_000
    this.rng = createRng(this.seed)

    this.ctx = Object.defineProperties(
      {
        schedule: (delay: number, type: string, payload?: unknown) => this.schedule(delay, type, payload),
        log: (message: string, level?: LogLevel) => this.appendLog(message, level),
      },
      {
        tick: { get: () => this._tick, enumerable: true },
        rng: { get: () => this.rng, enumerable: true },
      },
    ) as SimContext
    this.initialise()
  }

  // ---- O'qish uchun ----

  get tick(): number {
    return this._tick
  }
  /** Hozirgacha hisoblangan eng katta tick (timeline uzunligi). */
  get maxTick(): number {
    return this._maxTick
  }
  get state(): Readonly<S> {
    return this._state
  }
  get log(): readonly LogEntry[] {
    return this.logEntries
  }
  get pendingEvents(): number {
    return this.queue.size
  }
  get recordedInputs(): readonly RecordedInput<I>[] {
    return this.inputs
  }
  get currentSeed(): string | number {
    return this.seed
  }
  get currentConfig(): C {
    return this.config
  }
  /** Har o'zgarishda oshadi (useSyncExternalStore uchun). */
  get version(): number {
    return this._version
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getVersion = (): number => this._version

  // ---- Boshqarish ----

  /** n tick oldinga yuradi. */
  step(n = 1): void {
    for (let i = 0; i < n; i++) this.advance()
    this.notify()
  }

  /** Istalgan tick'ga o'tish (oldinga yoki orqaga). */
  seek(target: number): void {
    target = Math.max(0, Math.floor(target))
    if (target === this._tick) return
    if (target < this._tick) this.restore(this.nearestSnapshot(target))
    while (this._tick < target) this.advance()
    this.notify()
  }

  /**
   * Foydalanuvchi harakati joriy tick'da qo'llanadi va yoziladi. Agar orqaga
   * qaytilgan bo'lsa, kelajak (keyingi input'lar va snapshot'lar) o'chiriladi:
   * timeline shu nuqtadan yangi shoxga ajraladi.
   */
  dispatch(input: I): void {
    this.truncateFuture()
    this.inputs.push({ tick: this._tick, input })
    this.model.handleInput?.(this._state, input, this.ctx)
    this.notify()
  }

  /**
   * Boshidan boshlash (ixtiyoriy yangi config/seed bilan). Foydalanuvchi
   * input'lari o'chiriladi, ssenariy skripti saqlanadi.
   */
  reset(config: C = this.config, seed: string | number = this.seed): void {
    this.config = config
    this.seed = seed
    this.inputs = this.inputs.filter((r) => r.scripted)
    this.initialise()
    this.notify()
  }

  /**
   * Ssenariyni yuklash: yangi config/seed va vaqt bo'yicha rejalashtirilgan
   * input'lar (skript). Skript input'lari o'z tick'ida avtomatik qo'llanadi.
   */
  load(config: C, seed: string | number, script: readonly RecordedInput<I>[] = []): void {
    this.config = config
    this.seed = seed
    this.inputs = [...script]
      .map((r) => ({ tick: Math.max(0, Math.floor(r.tick)), input: r.input, scripted: true }))
      .sort((a, b) => a.tick - b.tick)
    this.initialise()
    this.notify()
  }

  // ---- Ichki ----

  private initialise(): void {
    this._tick = 0
    this._maxTick = 0
    this.queue = new EventQueue()
    this.rng = createRng(this.seed)
    this.seq = 0
    this.logEntries = []
    this.logCount = 0
    this.snapshots = []
    this._state = this.model.init(structuredClone(this.config), this.ctx)
    this.takeSnapshot()
    this.applyInputs(0)
  }

  private advance(): void {
    this._tick++
    this.model.onTick?.(this._state, this.ctx)

    let processed = 0
    for (let ev = this.queue.peek(); ev && ev.time <= this._tick; ev = this.queue.peek()) {
      this.queue.pop()
      this.model.handleEvent?.(this._state, ev, this.ctx)
      if (++processed > this.maxEventsPerTick) {
        throw new Error(`Tick ${this._tick}: hodisalar soni limitdan oshdi (cheksiz sikl?)`)
      }
    }

    if (this._tick > this._maxTick) {
      this._maxTick = this._tick
      if (this._tick % this.snapshotInterval === 0) this.takeSnapshot()
    }
    this.applyInputs(this._tick)
  }

  private applyInputs(tick: number): void {
    for (const rec of this.inputs) {
      if (rec.tick === tick) this.model.handleInput?.(this._state, rec.input, this.ctx)
    }
  }

  private schedule(delay: number, type: string, payload: unknown): void {
    if (!(delay >= 0)) throw new Error(`Noto‘g‘ri delay: ${delay}`)
    this.queue.push({ time: this._tick + Math.ceil(delay), seq: this.seq++, type, payload })
  }

  private appendLog(message: string, level: LogLevel = 'info'): void {
    this.logEntries.push({ id: this.logCount++, tick: this._tick, level, message })
    if (this.logEntries.length > this.maxLog * 2) this.logEntries = this.logEntries.slice(-this.maxLog)
  }

  private takeSnapshot(): void {
    this.snapshots.push({
      tick: this._tick,
      state: structuredClone(this._state),
      queue: this.queue.toArray(),
      rngState: this.rng.getState(),
      seq: this.seq,
      logCount: this.logCount,
    })
  }

  private nearestSnapshot(target: number): Snapshot<S> {
    let best = this.snapshots[0]
    for (const s of this.snapshots) {
      if (s.tick <= target) best = s
      else break
    }
    return best
  }

  private restore(s: Snapshot<S>): void {
    this._tick = s.tick
    this._state = structuredClone(s.state)
    this.queue = EventQueue.fromHeapArray(s.queue)
    this.rng.setState(s.rngState)
    this.seq = s.seq
    this.logCount = s.logCount
    this.logEntries = this.logEntries.filter((e) => e.id < s.logCount)
    this.applyInputs(s.tick)
  }

  private truncateFuture(): void {
    if (this._maxTick === this._tick) return
    this.inputs = this.inputs.filter((r) => r.scripted || r.tick <= this._tick)
    this.snapshots = this.snapshots.filter((s) => s.tick <= this._tick)
    this._maxTick = this._tick
  }

  private notify(): void {
    this._version++
    for (const l of this.listeners) l()
  }
}
