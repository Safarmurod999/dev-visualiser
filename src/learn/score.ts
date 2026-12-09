import { answerKey } from './learnStore'
import type { Lesson } from './types'

export function lessonScore(lesson: Lesson, answers: Record<string, number>) {
  let total = 0
  let correct = 0
  let answered = 0
  lesson.steps.forEach((s, i) => {
    if (!s.question) return
    total++
    const a = answers[answerKey(lesson.id, i)]
    if (a !== undefined) answered++
    if (a === s.question.answer) correct++
  })
  return { total, correct, answered }
}
