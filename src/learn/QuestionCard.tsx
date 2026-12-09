import type { Question } from './types'
import { RichText } from './RichText'

const KIND_LABEL = { quiz: 'Savol', 'what-if': 'Nima bo‘ladi agar…?' } as const

export function QuestionCard({
  q,
  chosen,
  onChoose,
}: {
  q: Question
  chosen: number | undefined
  onChoose: (option: number) => void
}) {
  const answered = chosen !== undefined
  const correct = chosen === q.answer
  return (
    <fieldset className="rounded-lg border border-violet-200 bg-violet-50/60 p-3 dark:border-violet-900 dark:bg-violet-950/30">
      <legend className="px-1 text-xs font-semibold tracking-wide text-violet-700 uppercase dark:text-violet-300">
        {KIND_LABEL[q.kind]}
      </legend>
      <p className="mb-2 font-medium">{q.question}</p>
      <div className="flex flex-col gap-1.5" role="radiogroup" aria-label={q.question}>
        {q.options.map((opt, i) => {
          const isChosen = chosen === i
          const isAnswer = i === q.answer
          const tone = !answered
            ? 'border-slate-200 bg-white hover:border-violet-400 dark:border-slate-700 dark:bg-slate-900'
            : isAnswer
              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40'
              : isChosen
                ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/40'
                : 'border-slate-200 bg-white opacity-60 dark:border-slate-700 dark:bg-slate-900'
          return (
            <button
              key={i}
              role="radio"
              aria-checked={isChosen}
              disabled={answered}
              onClick={() => onChoose(i)}
              className={`flex items-start gap-2 rounded-md border px-3 py-2 text-left text-sm ${tone}`}
            >
              <span className="font-mono text-xs text-slate-500">{String.fromCharCode(65 + i)}</span>
              <span className="flex-1">{opt}</span>
              {answered && isAnswer && <span aria-hidden>✓</span>}
              {answered && isChosen && !isAnswer && <span aria-hidden>✗</span>}
            </button>
          )
        })}
      </div>
      {answered && (
        <div role="status" className="mt-2 text-sm">
          <p className={`font-semibold ${correct ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
            {correct ? 'To‘g‘ri!' : 'Unchalik emas.'}
          </p>
          <RichText text={q.explain} className="text-slate-700 dark:text-slate-300" />
        </div>
      )}
    </fieldset>
  )
}
