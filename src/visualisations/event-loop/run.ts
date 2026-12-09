import { SimulationEngine } from '@/engine'
import { FiniteEngine } from '@/player/finiteEngine'
import { compileProgram } from './compile'
import { eventLoopModel, type EventLoopConfig, type EventLoopState } from './model'
import type { Program } from './types'

export const DEFAULT_NETWORK_MS = 300
export const MAX_STEPS = 3000

const isDone = (s: Readonly<EventLoopState>) => s.done
const EMPTY: Program = { callbacks: { main: { id: 'main', name: 'Asosiy skript', async: false, line: 1, ops: [] } }, main: 'main' }

export function makeEngine(program: Program, networkMs = DEFAULT_NETWORK_MS) {
  return new SimulationEngine(eventLoopModel, { program, networkMs } satisfies EventLoopConfig, { seed: 'event-loop', snapshotInterval: 25 })
}

/** Kodni kompilyatsiya qilib, oxirigacha hisoblangan pleyer qaytaradi. */
export function createEventLoopRun(code: string, networkMs = DEFAULT_NETWORK_MS) {
  const compiled = compileProgram(code)
  if (!compiled.ok) return { error: compiled, player: null }
  return { error: null, player: new FiniteEngine(makeEngine(compiled.program, networkMs), isDone, MAX_STEPS) }
}

export function emptyRunner() {
  return new FiniteEngine(makeEngine(EMPTY), isDone, MAX_STEPS)
}
