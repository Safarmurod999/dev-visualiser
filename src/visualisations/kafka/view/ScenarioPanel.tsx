import { useRef, useState } from 'react'
import type { SimulationEngine } from '@/engine'
import { DEFAULT_KAFKA_CONFIG, type KafkaConfig, type KafkaInput, type KafkaState } from '../model'
import {
  deleteSavedScenario,
  downloadScenario,
  KAFKA_SCENARIOS,
  loadSavedScenarios,
  parseKafkaScenario,
  saveScenario,
  snapshotScenario,
  type KafkaScenario,
} from '../scenarios'

type Engine = SimulationEngine<KafkaState, KafkaConfig, KafkaInput>

const LEVEL_STYLE: Record<string, string> = {
  'boshlang‘ich': 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
  'o‘rta': 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
  murakkab: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200',
}

const btn =
  'rounded border border-slate-200 px-2 py-1 text-xs hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800'

export function ScenarioPanel({
  engine,
  current,
  onLoad,
}: {
  engine: Engine
  current: KafkaScenario | null
  onLoad: (sc: KafkaScenario) => void
}) {
  const [saved, setSaved] = useState(loadSavedScenarios)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const importFile = async (file: File) => {
    try {
      const sc = parseKafkaScenario(await file.text(), DEFAULT_KAFKA_CONFIG)
      setError(null)
      onLoad(sc)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const userInputs = engine.recordedInputs.filter((r) => !r.scripted).length

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-slate-500">
        Ssenariyni tanlang va ▶ Ijro bosing. Izohlar diagramma ustida chiqadi. Istalgan payt aralashishingiz mumkin: Boshqaruv va Chaos tab’lari.
      </p>

      <ul className="flex flex-col gap-2">
        {KAFKA_SCENARIOS.map((sc) => {
          const active = current?.id === sc.id
          return (
            <li key={sc.id}>
              <button
                onClick={() => onLoad(sc)}
                className={`w-full rounded-lg border p-2.5 text-left transition ${
                  active
                    ? 'border-sky-500 bg-sky-50 dark:bg-sky-900/30'
                    : 'border-slate-200 hover:border-sky-300 dark:border-slate-700 dark:hover:border-sky-700'
                }`}
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold">{sc.title}</span>
                  {sc.level && (
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${LEVEL_STYLE[sc.level]}`}>{sc.level}</span>
                  )}
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">{sc.summary}</span>
              </button>
            </li>
          )
        })}
      </ul>

      <section className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <h3 className="mb-2 text-sm font-semibold">Saqlash va ulashish</h3>
        <p className="mb-2 text-xs text-slate-500">
          Joriy holat: boshlang‘ich sozlamalar + {engine.recordedInputs.length} ta hodisa ({userInputs} tasi sizniki).
        </p>
        <div className="mb-2 flex gap-1.5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ssenariy nomi"
            aria-label="Ssenariy nomi"
            className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
          />
          <button
            className={btn}
            onClick={() => {
              const sc = snapshotScenario(engine, current, name.trim() || current?.title || 'Mening ssenariym')
              setSaved(saveScenario(sc))
              setName('')
            }}
          >
            Saqlash
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button className={btn} onClick={() => downloadScenario(snapshotScenario(engine, current, name.trim() || current?.title || 'scenario'))}>
            ⬇ JSON eksport
          </button>
          <button className={btn} onClick={() => fileRef.current?.click()}>
            ⬆ JSON import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Ssenariy fayli"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void importFile(f)
              e.target.value = ''
            }}
          />
        </div>
        {error && <p className="mt-2 text-xs text-rose-600">Import xatosi: {error}</p>}

        {saved.length > 0 && (
          <ul className="mt-3 flex flex-col gap-1">
            {saved.map((sc) => (
              <li key={sc.id} className="flex items-center justify-between gap-2 text-xs">
                <button className="truncate text-left text-sky-700 hover:underline dark:text-sky-300" onClick={() => onLoad(sc)}>
                  {sc.title}
                </button>
                <button className="text-slate-400 hover:text-rose-500" aria-label={`${sc.title} ni o‘chirish`} onClick={() => setSaved(deleteSavedScenario(sc.id))}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
