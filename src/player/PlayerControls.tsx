import { useId, type CSSProperties } from 'react'
import { IconPause, IconPlay, IconSkipBack, IconStepBack, IconStepForward } from '@/ui/icons'
import { SelectBox } from '@/ui/Select'
import type { Playable } from './playable'
import { useEngine } from './useEngine'
import { SPEEDS, type Player } from './usePlayer'

const SPEED_OPTIONS = SPEEDS.map((s) => ({ value: s, label: `${s}x` }))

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
  const speedLabel = useId()
  const { tick, maxTick } = engine
  const atEnd = engine.finite === true && tick >= maxTick

  return (
    <div className="card flex flex-wrap items-center gap-x-4 gap-y-3 px-3 py-2.5">
      <div className="flex items-center gap-1">
        <button className="btn btn-ghost btn-icon" onClick={player.reset} title="Boshidan" aria-label="Boshidan">
          <IconSkipBack />
        </button>
        <button
          className="btn btn-ghost btn-icon"
          onClick={player.stepBack}
          disabled={tick === 0}
          title="Bir qadam orqaga"
          aria-label="Bir qadam orqaga"
        >
          <IconStepBack size={18} />
        </button>
        <button
          className="btn btn-primary mx-1 w-24"
          onClick={player.toggle}
          aria-label={player.playing ? 'Pauza' : 'Ijro'}
        >
          {player.playing ? <IconPause size={14} /> : <IconPlay size={14} />}
          {player.playing ? 'Pauza' : 'Ijro'}
        </button>
        <button
          className="btn btn-ghost btn-icon"
          onClick={player.stepForward}
          title="Bir qadam oldinga"
          aria-label="Bir qadam oldinga"
          disabled={atEnd}
        >
          <IconStepForward size={18} />
        </button>
      </div>

      <label className="flex min-w-48 flex-1 items-center gap-3 text-sm">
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
          className="flex-1"
          style={{ '--progress': `${(tick / Math.max(maxTick, 1)) * 100}%` } as CSSProperties}
          aria-label="Timeline"
        />
        <span className="min-w-28 rounded-md bg-slate-100 px-2 py-1 text-center font-mono text-xs text-slate-600 tabular-nums dark:bg-slate-800 dark:text-slate-300">
          {tick} / {maxTick} {unit}
        </span>
      </label>

      <div className="flex items-center gap-2 text-sm">
        <span id={speedLabel} className="text-slate-500 dark:text-slate-400">
          Tezlik
        </span>
        <SelectBox
          aria-labelledby={speedLabel}
          value={player.speed}
          options={SPEED_OPTIONS}
          onChange={player.setSpeed}
          className="w-20"
        />
      </div>
    </div>
  )
}
