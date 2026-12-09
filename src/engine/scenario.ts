import type { RecordedInput } from './types'

export const SCENARIO_FORMAT = 'dev-visualiser/scenario@1'

export interface NarrativeNote {
  /** Izoh shu tick'dan boshlab ko'rsatiladi. */
  tick: number
  text: string
}

/**
 * Ssenariy: boshlang'ich konfiguratsiya + seed + vaqt bo'yicha input'lar + izohlar.
 * Dvigatel deterministik bo'lgani uchun ssenariy har safar aynan bir xil o'ynaydi.
 */
export interface Scenario<C, I> {
  format: typeof SCENARIO_FORMAT
  /** Qaysi model uchun (masalan, 'kafka'). */
  model: string
  id: string
  title: string
  summary: string
  level?: 'boshlang‘ich' | 'o‘rta' | 'murakkab'
  seed: string | number
  config: C
  script: RecordedInput<I>[]
  narrative: NarrativeNote[]
  /** Ssenariy "tugadi" deb hisoblanadigan tick (izohlar shu yergacha). */
  durationTicks?: number
}

export class ScenarioError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Tashqaridan (fayl, localStorage) kelgan JSON'ni tekshiradi. Model'ga xos
 * tekshiruvlar `validateConfig` va `validateInput` orqali beriladi.
 */
export function parseScenario<C, I>(
  raw: unknown,
  opts: {
    model: string
    validateConfig: (c: unknown) => c is C
    validateInput: (i: unknown) => i is I
  },
): Scenario<C, I> {
  const data = typeof raw === 'string' ? safeJson(raw) : raw
  if (!isObj(data)) throw new ScenarioError('Ssenariy JSON obyekt bo‘lishi kerak')
  if (data.format !== SCENARIO_FORMAT) throw new ScenarioError(`Noma’lum format: ${String(data.format)}`)
  if (data.model !== opts.model) throw new ScenarioError(`Bu ssenariy "${String(data.model)}" uchun, "${opts.model}" emas`)
  if (typeof data.title !== 'string' || !data.title.trim()) throw new ScenarioError('title bo‘sh')
  if (typeof data.seed !== 'string' && typeof data.seed !== 'number') throw new ScenarioError('seed noto‘g‘ri')
  if (!opts.validateConfig(data.config)) throw new ScenarioError('config noto‘g‘ri')
  if (!Array.isArray(data.script)) throw new ScenarioError('script massiv bo‘lishi kerak')
  const script: RecordedInput<I>[] = data.script.map((r, i) => {
    if (!isObj(r) || !Number.isInteger(r.tick) || (r.tick as number) < 0) throw new ScenarioError(`script[${i}].tick noto‘g‘ri`)
    if (!opts.validateInput(r.input)) throw new ScenarioError(`script[${i}].input noto‘g‘ri`)
    return { tick: r.tick as number, input: r.input, scripted: true }
  })
  const narrative = Array.isArray(data.narrative)
    ? data.narrative.filter(
        (n): n is NarrativeNote => isObj(n) && Number.isInteger(n.tick) && typeof n.text === 'string',
      )
    : []
  return {
    format: SCENARIO_FORMAT,
    model: opts.model,
    id: typeof data.id === 'string' && data.id ? data.id : `imported-${Date.now().toString(36)}`,
    title: data.title,
    summary: typeof data.summary === 'string' ? data.summary : '',
    seed: data.seed,
    config: data.config,
    script,
    narrative: narrative.map((n) => ({ tick: n.tick, text: n.text })),
    durationTicks: typeof data.durationTicks === 'number' ? data.durationTicks : undefined,
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new ScenarioError('JSON o‘qib bo‘lmadi')
  }
}

/** Joriy tick uchun amaldagi izoh (eng oxirgi boshlangan). */
export function currentNote(narrative: readonly NarrativeNote[], tick: number): NarrativeNote | null {
  let best: NarrativeNote | null = null
  for (const n of narrative) if (n.tick <= tick && (!best || n.tick >= best.tick)) best = n
  return best
}
