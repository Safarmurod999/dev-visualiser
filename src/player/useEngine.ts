import { useSyncExternalStore } from 'react'
import type { SimulationEngine } from '@/engine'

/** Dvigatel har o'zgarganda komponentni qayta chizadi. */
export function useEngine<S, C, I>(engine: SimulationEngine<S, C, I>) {
  useSyncExternalStore(engine.subscribe, engine.getVersion)
  return engine
}
