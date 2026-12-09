import { useCallback, useEffect, useRef, useState } from 'react'
import type { Playable } from './playable'

export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8] as const

export interface PlayerOptions {
  /** 1x tezlikda soniyasiga necha tick. */
  ticksPerSecond?: number
}

export interface Player {
  playing: boolean
  speed: number
  play(): void
  pause(): void
  toggle(): void
  setSpeed(speed: number): void
  stepForward(): void
  stepBack(): void
  seek(tick: number): void
  reset(): void
}

/** requestAnimationFrame asosidagi pleyer: real vaqtni tick'larga aylantiradi. */
export function usePlayer(engine: Playable, options: PlayerOptions = {}): Player {
  const ticksPerSecond = options.ticksPerSecond ?? 10
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const acc = useRef(0)

  useEffect(() => {
    if (!playing) return
    let raf = 0
    let last = performance.now()
    const loop = (now: number) => {
      acc.current += ((now - last) / 1000) * ticksPerSecond * speed
      last = now
      const n = Math.floor(acc.current)
      if (n > 0) {
        acc.current -= n
        try {
          engine.step(Math.min(n, 1000))
          if (engine.finite && engine.tick >= engine.maxTick) {
            setPlaying(false)
            return
          }
        } catch (err) {
          console.error(err)
          setPlaying(false)
          return
        }
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, ticksPerSecond, engine])

  const pause = useCallback(() => setPlaying(false), [])

  return {
    playing,
    speed,
    play: () => {
      if (engine.finite && engine.tick >= engine.maxTick) engine.seek(0)
      setPlaying(true)
    },
    pause,
    toggle: () => {
      if (!playing && engine.finite && engine.tick >= engine.maxTick) engine.seek(0)
      setPlaying((p) => !p)
    },
    setSpeed,
    stepForward: () => {
      pause()
      engine.step()
    },
    stepBack: () => {
      pause()
      engine.seek(engine.tick - 1)
    },
    seek: (tick) => engine.seek(tick),
    reset: () => {
      pause()
      engine.reset()
    },
  }
}
