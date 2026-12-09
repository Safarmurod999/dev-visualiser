import { SCENARIO_FORMAT, type SimulationEngine } from '@/engine'
import type { KafkaConfig, KafkaInput, KafkaState } from '../model'
import type { KafkaScenario } from './validate'

type Engine = SimulationEngine<KafkaState, KafkaConfig, KafkaInput>

/** Joriy holatni (boshlang'ich config + barcha input'lar) ssenariy sifatida yig'ish. */
export function snapshotScenario(engine: Engine, base: KafkaScenario | null, title: string): KafkaScenario {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return {
    format: SCENARIO_FORMAT,
    model: 'kafka',
    id: `${slug || 'scenario'}-${engine.maxTick}`,
    title,
    summary: base ? `“${base.title}” asosida` : 'Foydalanuvchi ssenariysi',
    seed: engine.currentSeed,
    config: engine.currentConfig,
    script: engine.recordedInputs.map((r) => ({ tick: r.tick, input: r.input, scripted: true })),
    narrative: base?.narrative ?? [],
    durationTicks: Math.max(engine.maxTick, base?.durationTicks ?? 0),
  }
}

