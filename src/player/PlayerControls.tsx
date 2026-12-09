import type { Playable } from './playable'
import { useEngine } from './useEngine'
import { SPEEDS, type Player } from './usePlayer'

const btn =
  'rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800'

export function PlayerControls({
  engine,
  player,
  unit = 'tick',
}: {
  engine: Playable
  player: Player
  /** Timeline birligi (masalan, 'tick' yoki 'qadam'). */
  unit?: string
}) {
  useEngine(engine)
  const { tick, maxTick } = engine

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex gap-1.5">
        <button className={btn} onClick={player.reset} title="Boshidan">
          ⏮
        </button>
        <button className={btn} onClick={player.stepBack} disabled={tick === 0} title="Bir qadam orqaga">
          ◀
        </button>
        <button
          className={`${btn} w-24 !bg-sky-600 !text-white hover:!bg-sky-700`}
          onClick={player.toggle}
          aria-label={player.playing ? 'Pauza' : 'Ijro'}
        >
          {player.playing ? '⏸ Pauza' : '▶ Ijro'}
        </button>
        <button
          className={btn}
          onClick={player.stepForward}
          title="Bir qadam oldinga"
          disabled={engine.finite === true && tick >= maxTick}
        >
          ▶|
        </button>
      </div>

      <label className="flex min-w-48 flex-1 items-center gap-2 text-sm">
        <span className="sr-only">Timeline</span>
        <input
          type="range"
          min={0}
          max={Math.max(maxTick, 1)}
          value={tick}
          onChange={(e) => {
            player.pause()
            player.seek(Number(e.target.value))
          }}
          className="flex-1 accent-sky-600"
          aria-label="Timeline"
        />
        <span className="w-28 text-right font-mono text-xs tabular-nums text-slate-500">
          {tick} / {maxTick} {unit}
        </span>
      </label>

      <label className="flex items-center gap-2 text-sm">
        Tezlik
        <select
          value={player.speed}
          onChange={(e) => player.setSpeed(Number(e.target.value))}
          className="rounded-md border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
        >
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s}x
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
