import { answerKey, useLearnStore } from './learnStore'
import { lessonScore } from './score'
import { QuestionCard } from './QuestionCard'
import { RichText } from './RichText'
import type { Lesson } from './types'
import { Link } from 'react-router'
import { nextInPath, pathsFor } from './paths'
import { IconArrowRight, IconX } from '@/ui/icons'


export function LessonPanel({
  lesson,
  step,
  onStep,
  onReload,
  onClose,
}: {
  lesson: Lesson
  step: number
  onStep: (i: number) => void
  /** Joriy qadam holatini vizualizatsiyaga qayta yuklash. */
  onReload: () => void
  onClose: () => void
}) {
  const answers = useLearnStore((s) => s.answers)
  const answer = useLearnStore((s) => s.answer)
  const complete = useLearnStore((s) => s.complete)
  const completed = useLearnStore((s) => !!s.completed[lesson.id])
  const resetLesson = useLearnStore((s) => s.resetLesson)

  const s = lesson.steps[step]
  const last = step === lesson.steps.length - 1
  const score = lessonScore(lesson, answers)
  const nexts = pathsFor(lesson.id)
    .map((p) => ({ path: p, next: nextInPath(p, lesson.id) }))
    .filter((x) => x.next)

  return (
    <section
      aria-label="Dars"
      className="mb-4 rounded-xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 shadow-card sm:p-5 dark:border-sky-500/25 dark:from-sky-500/10 dark:to-slate-900/40 dark:shadow-none"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-sky-600 px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-white uppercase dark:bg-sky-500 dark:text-slate-950">Dars</span>
        <h2 className="font-semibold">{lesson.title}</h2>
        <span className="ml-auto text-xs text-slate-500 tabular-nums dark:text-slate-400">
          {`${score.total > 0 ? `Savollar: ${score.correct}/${score.total} · ` : ''}${step + 1}/${lesson.steps.length} qadam`}
        </span>
        <button className="btn btn-ghost btn-sm btn-icon text-slate-500" aria-label="Darsni yopish" onClick={onClose}>
          <IconX size={15} />
        </button>
      </div>

      <ol className="mb-3 flex gap-1" aria-label="Dars qadamlari">
        {lesson.steps.map((st, i) => (
          <li key={i} className="flex-1">
            <button
              aria-label={`${i + 1}-qadam: ${st.title}`}
              aria-current={i === step ? 'step' : undefined}
              onClick={() => onStep(i)}
              className={`block h-1.5 w-full rounded-full ${
                i === step ? 'bg-sky-600' : i < step ? 'bg-sky-300 dark:bg-sky-700' : 'bg-slate-200 dark:bg-slate-700'
              }`}
            />
          </li>
        ))}
      </ol>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <h3 className="mb-1 font-medium">
            {step + 1}. {s.title}
          </h3>
          <RichText text={s.body} className="text-sm text-slate-700 dark:text-slate-300" />
          {s.state && (
            <button className="mt-2 text-xs text-sky-700 hover:underline dark:text-sky-300" onClick={onReload}>
              ↺ Shu qadam holatini qayta yuklash
            </button>
          )}
        </div>
        {s.question && (
          <QuestionCard
            key={`${lesson.id}/${step}`}
            q={s.question}
            chosen={answers[answerKey(lesson.id, step)]}
            onChoose={(o) => answer(lesson.id, step, o)}
          />
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button className="btn" disabled={step === 0} onClick={() => onStep(step - 1)}>
          ← Oldingi
        </button>
        {!last ? (
          <button className="btn btn-primary" onClick={() => onStep(step + 1)}>
            Keyingi →
          </button>
        ) : (
          <button
            className="btn btn-primary !border-emerald-600 !bg-emerald-600 hover:!bg-emerald-700 dark:!text-white"
            onClick={() => complete(lesson.id)}
            disabled={completed}
          >
            {completed ? 'Dars yakunlandi ✓' : 'Darsni yakunlash'}
          </button>
        )}
        {last &&
          completed &&
          nexts.map(({ path, next }) => (
            <Link key={path.id} to={`/viz/${next!.vizId}?lesson=${next!.id}`} className="btn btn-primary" title={`“${path.title}” yo‘lidagi keyingi dars`}>
              Keyingi dars: {next!.title} <IconArrowRight size={14} />
            </Link>
          ))}
        {(completed || score.answered > 0) && (
          <button className="ml-auto text-xs text-slate-500 hover:underline" onClick={() => resetLesson(lesson.id)}>
            Javoblarni tozalash
          </button>
        )}
      </div>
    </section>
  )
}
