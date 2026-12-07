import { DEFAULT_KAFKA_CONFIG } from '../model'
import { parseKafkaScenario, type KafkaScenario } from './validate'

const KEY = 'dev-visualiser:kafka:scenarios'

/** localStorage'dagi saqlangan ssenariylar (buzilganlari o'tkazib yuboriladi). */
export function loadSavedScenarios(): KafkaScenario[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw.flatMap((x) => {
      try {
        return [parseKafkaScenario(x, DEFAULT_KAFKA_CONFIG)]
      } catch {
        return []
      }
    })
  } catch {
    return []
  }
}

export function saveScenario(sc: KafkaScenario): KafkaScenario[] {
  const list = loadSavedScenarios().filter((x) => x.id !== sc.id)
  list.unshift(sc)
  localStorage.setItem(KEY, JSON.stringify(list))
  return list
}

export function deleteSavedScenario(id: string): KafkaScenario[] {
  const list = loadSavedScenarios().filter((x) => x.id !== id)
  localStorage.setItem(KEY, JSON.stringify(list))
  return list
}

export function downloadScenario(sc: KafkaScenario) {
  const blob = new Blob([JSON.stringify(sc, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${sc.id}.kafka-scenario.json`
  a.click()
  URL.revokeObjectURL(url)
}
