import { Link } from 'react-router'
import { getVisualisation } from '@/catalog/catalog'
import { LESSONS } from '@/learn/lessons'
import { useLearnStore } from '@/learn/learnStore'
import { lessonScore } from '@/learn/score'
import type { Lesson } from '@/learn/types'
import { IconCheck } from '@/ui/icons'
import { PageHeader } from '@/ui/PageHeader'

export function LessonCard({ lesson }: { lesson: Lesson }) {
  const answers = useLearnStore((s) => s.answers)
  const done = useLearnStore((s) => !!s.completed[lesson.id])
  const score = lessonScore(lesson, answers)
  const viz = getVisualisation(lesson.vizId)
  const progress = score.total > 0 ? score.answered / score.total : 0
  return (
    <Link
      to={`/viz/${lesson.vizId}?lesson=${lesson.id}`}
      className="card group flex flex-col gap-2 p-5 transition hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md dark:hover:border-sky-500/40 dark:hover:bg-slate-900"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
        <span className="font-medium text-sky-700 dark:text-sky-400">{viz?.title}</span>
        <span aria-hidden="true">·</span>
        <span>{lesson.level}</span>
        <span aria-hidden="true">·</span>
        <span>~{lesson.minutes} daqiqa</span>
        {done && (
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 ring-1 ring-emerald-600/20 ring-inset dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20">
            <IconCheck size={12} /> Yakunlangan
          </span>
        )}
      </div>
      <h3 className="font-semibold tracking-tight group-hover:text-sky-700 dark:group-hover:text-sky-300">{lesson.title}</h3>
      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">{lesson.summary}</p>
      <div className="mt-auto pt-2">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {lesson.steps.length} qadam · {score.total} savol
          {score.answered > 0 && ` · to‘g‘ri javoblar: ${score.correct}/${score.total}`}
        </p>
        {score.answered > 0 && (
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden="true">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${progress * 100}%` }} />
          </div>
        )}
      </div>
    </Link>
  )
}

export function LearnPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Darslar"
        description={
          <>
            Har dars vizualizatsiyani kerakli holatga keltiradi, nima bo‘layotganini tushuntiradi va savollar beradi. “Nima
        bo‘ladi agar…?” savollarida avval taxmin qiling, keyin simulyatsiyani o‘ynatib tekshiring. Natijalar shu
        brauzerda saqlanadi.
          </>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {LESSONS.map((l) => (
          <LessonCard key={l.id} lesson={l} />
        ))}
      </div>
    </div>
  )
}
