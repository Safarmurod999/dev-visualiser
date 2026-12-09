import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface LearnState {
  /** `${lessonId}/${stepIndex}` → tanlangan variant. */
  answers: Record<string, number>
  /** Yakunlangan darslar. */
  completed: Record<string, true>
  answer(lessonId: string, step: number, option: number): void
  complete(lessonId: string): void
  resetLesson(lessonId: string): void
}

export const answerKey = (lessonId: string, step: number) => `${lessonId}/${step}`

export const useLearnStore = create<LearnState>()(
  persist(
    (set) => ({
      answers: {},
      completed: {},
      answer: (lessonId, step, option) =>
        set((s) => ({ answers: { ...s.answers, [answerKey(lessonId, step)]: option } })),
      complete: (lessonId) => set((s) => ({ completed: { ...s.completed, [lessonId]: true } })),
      resetLesson: (lessonId) =>
        set((s) => {
          const answers = Object.fromEntries(Object.entries(s.answers).filter(([k]) => !k.startsWith(`${lessonId}/`)))
          const completed = { ...s.completed }
          delete completed[lessonId]
          return { answers, completed }
        }),
    }),
    { name: 'dev-visualiser:learn' },
  ),
)
