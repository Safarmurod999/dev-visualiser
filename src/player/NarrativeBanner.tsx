import { currentNote, type NarrativeNote } from '@/engine'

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
    <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 dark:border-sky-900 dark:bg-sky-950/40" aria-live="polite">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-sky-800 dark:text-sky-200">
          Ssenariy: {scenario.title}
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
              className={`h-2.5 w-2.5 rounded-full ${
                i === idx ? 'bg-sky-600' : n.tick <= tick ? 'bg-sky-300 dark:bg-sky-700' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            />
          ))}
        </div>
      </div>
      <p className="text-sm text-sky-950 dark:text-sky-50">{note ? note.text : '▶ Ijro tugmasini bosing.'}</p>
    </div>
  )
}
