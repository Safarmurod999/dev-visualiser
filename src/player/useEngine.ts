import { useSyncExternalStore } from 'react'
import type { Playable } from './playable'

/** Dvigatel har o'zgarganda komponentni qayta chizadi. */
export function useEngine<P extends Playable>(engine: P): P {
  useSyncExternalStore(engine.subscribe, engine.getVersion)
  return engine
}
