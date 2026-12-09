import { currentNote, type NarrativeNote } from '@/engine'
import { RichText } from '@/learn/RichText'

/** Ssenariy izohi: joriy tick uchun tushuntirish va izohlar bo'ylab sakrash. */
export function NarrativeBanner({
  scenario,
  tick,
  onSeek,
}: {
  scenario: { title: string; narrative: readonly NarrativeNote[] } | null
  tick: number
  onSeek: (tick: number) => void
}) {
  if (!scenario || scenario.narrative.length === 0) return null
  const note = currentNote(scenario.narrative, tick)
  const notes = [...scenario.narrative].sort((a, b) => a.tick - b.tick)
  const idx = note ? notes.indexOf(note) : -1

  return (
    <div
      className="relative overflow-hidden rounded-xl border border-sky-200 bg-sky-50/80 py-3 pr-3 pl-4 dark:border-sky-500/25 dark:bg-sky-500/[0.07]"
      aria-live="polite"
    >
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-sky-500" />
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-sky-800 dark:text-sky-200">
          <span className="font-normal text-sky-600/80 dark:text-sky-400/80">Ssenariy:</span> {scenario.title}
          {idx >= 0 && (
            <span className="ml-2 font-normal text-sky-600 dark:text-sky-400">
              {idx + 1}/{notes.length}
            </span>
          )}
        </span>
        <div className="flex gap-1" role="group" aria-label="Izohlar">
          {notes.map((n, i) => (
            <button
              key={`${n.tick}-${i}`}
              onClick={() => onSeek(n.tick)}
              title={`${(n.tick / 10).toFixed(1)} s`}
              aria-label={`${i + 1}-izohga o‘tish`}
              className={`h-2 rounded-full transition-all ${
                i === idx ? 'w-5 bg-sky-600 dark:bg-sky-400' : n.tick <= tick ? 'w-2 bg-sky-300 dark:bg-sky-700' : 'w-2 bg-slate-300 dark:bg-slate-700'
              }`}
            />
          ))}
        </div>
      </div>
      <RichText className="text-sm leading-relaxed text-sky-950 dark:text-sky-50" text={note ? note.text : 'Ijro tugmasini bosing.'} />
    </div>
  )
}
