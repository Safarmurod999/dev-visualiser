/** Yo'naltirilgan dars: vizualizatsiya ustida qadamma-qadam tushuntirish va savollar. */

export type QuestionKind = 'quiz' | 'what-if'

export interface Question {
  /** quiz — bilimni tekshirish; what-if — “nima bo'ladi agar…” bashorat savoli. */
  kind: QuestionKind
  question: string
  options: string[]
  /** To'g'ri variant indeksi. */
  answer: number
  /** Javobdan keyin ko'rsatiladigan izoh. */
  explain: string
}

export interface LessonStep {
  title: string
  /** Matn: paragraflar bo'sh qator bilan, **qalin** va `kod` qo'llab-quvvatlanadi. */
  body: string
  /**
   * Qadamga kirilganda vizualizatsiyaga yuklanadigan holat (ulashish havolasi bilan bir xil format).
   * Masalan: `{ sc: 'consumer-lag' }` yoki `{ sample: 'closure' }`.
   */
  state?: Record<string, unknown>
  question?: Question
}

export type LessonLevel = 'boshlang‘ich' | 'o‘rta' | 'murakkab'

export interface Lesson {
  id: string
  /** Katalogdagi vizualizatsiya id'si. */
  vizId: string
  title: string
  summary: string
  level: LessonLevel
  minutes: number
  steps: LessonStep[]
}
