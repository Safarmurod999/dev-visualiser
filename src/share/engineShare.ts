import type { RecordedInput, Scenario, SimulationEngine } from '@/engine'
import { isRecord } from './bridge'

/** Ulashishda tick va input soni uchun yuqori chegara (buzilgan havola brauzerni osib qo'ymasin). */
export const MAX_SHARED_TICK = 50_000
export const MAX_SHARED_INPUTS = 5_000

/**
 * Dvigatel asosidagi vizualizatsiya holati:
 * `sc` — ssenariy id'si; `cfg`/`seed`/`in` — to'liq qayta tiklash uchun; `t` — joriy tick.
 * Darslarda faqat `{ sc }` yetarli: ssenariy o'z sozlamalari bilan yuklanadi.
 */
export type EngineShareState = {
  sc: string | null
  cfg?: unknown
  seed?: string | number
  in?: { tick: number; input: unknown }[]
  t?: number
  play?: boolean
}

export function captureEngine<S, C, I>(engine: SimulationEngine<S, C, I>, scenarioId: string | null): EngineShareState {
  return {
    sc: scenarioId,
    cfg: engine.currentConfig,
    seed: engine.currentSeed,
    in: engine.recordedInputs.map((r) => ({ tick: r.tick, input: r.input })),
    t: engine.tick,
  }
}

/**
 * Ishonchsiz config'ni asos config bilan birlashtiradi: faqat asosda bor va turi mos kalitlar olinadi.
 * Ichki obyekt/massivlar asos bilan bir xil shaklda bo'lsa, qabul qilinadi.
 */
export function mergeConfig<C>(base: C, incoming: unknown): C {
  if (!isRecord(incoming) || !isRecord(base)) return base
  const out: Record<string, unknown> = { ...base }
  for (const [k, v] of Object.entries(base)) {
    if (!(k in incoming)) continue
    const nv = incoming[k]
    if (v === null || nv === null) {
      out[k] = nv
    } else if (Array.isArray(v)) {
      if (Array.isArray(nv)) out[k] = nv
    } else if (typeof v === typeof nv) {
      out[k] = nv
    }
  }
  return out as C
}

/**
 * Holatni dvigatelga yuklaydi va mos ssenariyni qaytaradi (narrativ uchun).
 * `scenarios` — shu vizualizatsiyaning tayyor ssenariylari, `base` — ssenariy topilmasa asos.
 */
export function applyEngine<S, C, I, Sc extends Scenario<C, I>>(
  engine: SimulationEngine<S, C, I>,
  data: Record<string, unknown>,
  scenarios: readonly Sc[],
  base: { config: C; seed: string | number },
  validate: { config?: (c: unknown) => boolean; input?: (i: unknown) => boolean } = {},
): Sc | null {
  const id = typeof data.sc === 'string' ? data.sc : null
  const sc = (id && scenarios.find((s) => s.id === id)) || null
  const baseConfig = sc?.config ?? base.config

  if ('cfg' in data) {
    const seed = typeof data.seed === 'string' || typeof data.seed === 'number' ? data.seed : (sc?.seed ?? base.seed)
    const inputs: RecordedInput<I>[] = Array.isArray(data.in)
      ? data.in
          .slice(0, MAX_SHARED_INPUTS)
          .filter(
            (r): r is { tick: number; input: I } =>
              isRecord(r) && typeof r.tick === 'number' && isRecord(r.input) && (validate.input?.(r.input) ?? true),
          )
          .map((r) => ({ tick: Math.min(Math.max(0, r.tick), MAX_SHARED_TICK), input: r.input }))
      : []
    const merged = mergeConfig(baseConfig, data.cfg)
    engine.load(validate.config && !validate.config(merged) ? baseConfig : merged, seed, inputs)
  } else if (sc) {
    engine.load(sc.config, sc.seed, sc.script)
  } else {
    engine.load(base.config, base.seed, [])
  }

  const t = typeof data.t === 'number' && Number.isFinite(data.t) ? Math.min(Math.max(0, data.t), MAX_SHARED_TICK) : 0
  if (t > 0) engine.seek(t)
  return sc
}
