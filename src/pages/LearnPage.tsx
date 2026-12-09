import { Link } from 'react-router'
import { getVisualisation } from '@/catalog/catalog'
import { LESSONS } from '@/learn/lessons'
import { useLearnStore } from '@/learn/learnStore'
import { lessonScore } from '@/learn/score'
import type { Lesson } from '@/learn/types'

export function LessonCard({ lesson }: { lesson: Lesson }) {
  const answers = useLearnStore((s) => s.answers)
  const done = useLearnStore((s) => !!s.completed[lesson.id])
  const score = lessonScore(lesson, answers)
  const viz = getVisualisation(lesson.vizId)
  return (
    <Link
      to={`/viz/${lesson.vizId}?lesson=${lesson.id}`}
      className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <span>{viz?.title}</span>
        <span>·</span>
        <span>{lesson.level}</span>
        <span>·</span>
        <span>~{lesson.minutes} daqiqa</span>
        {done && <span className="ml-auto rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">✓ Yakunlangan</span>}
      </div>
      <h3 className="font-semibold">{lesson.title}</h3>
      <p className="text-sm text-slate-600 dark:text-slate-400">{lesson.summary}</p>
      <p className="mt-auto text-xs text-slate-500">
        {lesson.steps.length} qadam · {score.total} savol
        {score.answered > 0 && ` · to‘g‘ri javoblar: ${score.correct}/${score.total}`}
      </p>
    </Link>
  )
}

export function LearnPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="mb-2 text-2xl font-bold">Darslar</h1>
      <p className="mb-6 max-w-3xl text-slate-600 dark:text-slate-400">
        Har dars vizualizatsiyani kerakli holatga keltiradi, nima bo‘layotganini tushuntiradi va savollar beradi. “Nima
        bo‘ladi agar…?” savollarida avval taxmin qiling, keyin simulyatsiyani o‘ynatib tekshiring. Natijalar shu
        brauzerda saqlanadi.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {LESSONS.map((l) => (
          <LessonCard key={l.id} lesson={l} />
        ))}
      </div>
    </div>
  )
}
