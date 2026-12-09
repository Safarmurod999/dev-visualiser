import type { Rng } from './rng'

/** Vaqt "tick"larda o'lchanadi (butun son). */
export interface SimEvent<P = unknown> {
  time: number
  /** Bir vaqtdagi hodisalarni barqaror tartiblash uchun. */
  seq: number
  type: string
  payload: P
}

export type LogLevel = 'info' | 'warn' | 'error'

export interface LogEntry {
  /** Mutlaq tartib raqami (log qisqartirilsa ham o'zgarmaydi). */
  id: number
  tick: number
  level: LogLevel
  message: string
}

/** Model funksiyalariga beriladigan kontekst. Tasodif faqat `rng` orqali olinadi. */
export interface SimContext {
  readonly tick: number
  readonly rng: Rng
  /** `delay` tick'dan keyin hodisa rejalashtiradi (0 = shu tick ichida). */
  schedule<P>(delay: number, type: string, payload?: P): void
  log(message: string, level?: LogLevel): void
}

/**
 * Simulyatsiya modeli. Holat (S) oddiy JSON-ga o'xshash obyekt bo'lishi kerak
 * (structuredClone qilinadigan), funksiyalar uni joyida o'zgartiradi.
 * Determinizm sharti: tashqi tasodif, Date.now() va hokazo ishlatilmaydi.
 */
export interface SimulationModel<S, C, I = never> {
  id: string
  init(config: C, ctx: SimContext): S
  /** Har tick boshida chaqiriladi. */
  onTick?(state: S, ctx: SimContext): void
  /** Rejalashtirilgan hodisa vaqti kelganda. */
  handleEvent?(state: S, event: SimEvent, ctx: SimContext): void
  /** Foydalanuvchi harakati (slider, chaos tugmasi): yoziladi va qayta o'ynatiladi. */
  handleInput?(state: S, input: I, ctx: SimContext): void
}

export interface RecordedInput<I> {
  tick: number
  input: I
  /** Ssenariy skriptidan kelgan (foydalanuvchi aralashganda o'chirilmaydi). */
  scripted?: boolean
}
