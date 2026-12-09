import { answerKey, useLearnStore } from './learnStore'
import { lessonScore } from './score'
import { QuestionCard } from './QuestionCard'
import { RichText } from './RichText'
import type { Lesson } from './types'

const btn =
  'rounded-md border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800'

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

  return (
    <section
      aria-label="Dars"
      className="mb-4 rounded-xl border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-900 dark:bg-sky-950/30"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold tracking-wide text-sky-700 uppercase dark:text-sky-300">Dars</span>
        <h2 className="font-semibold">{lesson.title}</h2>
        <span className="ml-auto text-xs text-slate-500">
          {`${score.total > 0 ? `Savollar: ${score.correct}/${score.total} · ` : ''}${step + 1}/${lesson.steps.length} qadam`}
        </span>
        <button className="rounded px-1.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800" aria-label="Darsni yopish" onClick={onClose}>
          ✕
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
        <button className={btn} disabled={step === 0} onClick={() => onStep(step - 1)}>
          ← Oldingi
        </button>
        {!last ? (
          <button className={`${btn} !border-sky-600 !bg-sky-600 !text-white hover:!bg-sky-700`} onClick={() => onStep(step + 1)}>
            Keyingi →
          </button>
        ) : (
          <button
            className={`${btn} !border-emerald-600 !bg-emerald-600 !text-white hover:!bg-emerald-700`}
            onClick={() => complete(lesson.id)}
            disabled={completed}
          >
            {completed ? 'Dars yakunlandi ✓' : 'Darsni yakunlash'}
          </button>
        )}
        {(completed || score.answered > 0) && (
          <button className="ml-auto text-xs text-slate-500 hover:underline" onClick={() => resetLesson(lesson.id)}>
            Javoblarni tozalash
          </button>
        )}
      </div>
    </section>
  )
}
