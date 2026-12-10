import { Link } from 'react-router'
import { getVisualisation } from '@/catalog/catalog'
import { LESSONS } from '@/learn/lessons'
import { useLearnStore } from '@/learn/learnStore'
import { pathLessons, pathProgress, PATHS, type LearningPath } from '@/learn/paths'
import { lessonScore } from '@/learn/score'
import type { Lesson } from '@/learn/types'
import { IconArrowRight, IconCheck } from '@/ui/icons'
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

function PathCard({ path }: { path: LearningPath }) {
  const completed = useLearnStore((s) => s.completed)
  const { done, total, next } = pathProgress(path, completed)
  const lessons = pathLessons(path)
  return (
    <section className="card flex min-w-0 flex-col gap-3 p-5" aria-label={`Yo‘l: ${path.title}`}>
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="font-semibold tracking-tight">{path.title}</h3>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {done}/{total} dars
        </span>
      </header>
      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">{path.summary}</p>
      <div className="h-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden="true">
        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
      </div>
      <ol className="flex flex-col gap-1">
        {lessons.map((l, i) => {
          const viz = getVisualisation(l.vizId)
          const isDone = !!completed[l.id]
          return (
            <li key={l.id}>
              <Link
                to={`/viz/${l.vizId}?lesson=${l.id}`}
                className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <span
                  className={`flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                    isDone ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                  aria-label={isDone ? 'yakunlangan' : undefined}
                >
                  {isDone ? <IconCheck size={12} /> : i + 1}
                </span>
                <span className="min-w-0 flex-1 truncate">{l.title}</span>
                <span className="hidden shrink-0 text-xs text-slate-500 sm:inline dark:text-slate-400">{viz?.title}</span>
              </Link>
            </li>
          )
        })}
      </ol>
      {next ? (
        <Link to={`/viz/${next.vizId}?lesson=${next.id}`} className="btn btn-sm btn-primary mt-auto self-start">
          {done === 0 ? 'Boshlash' : 'Davom ettirish'} <IconArrowRight size={14} />
        </Link>
      ) : (
        <p className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">
          <IconCheck size={14} /> Yo‘l tugatildi
        </p>
      )}
    </section>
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
      <h2 className="mb-3 text-lg font-semibold tracking-tight">O‘quv yo‘llari</h2>
      <div className="mb-10 grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
        {PATHS.map((p) => (
          <PathCard key={p.id} path={p} />
        ))}
      </div>
      <h2 className="mb-3 text-lg font-semibold tracking-tight">Barcha darslar</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {LESSONS.map((l) => (
          <LessonCard key={l.id} lesson={l} />
        ))}
      </div>
    </div>
  )
}
