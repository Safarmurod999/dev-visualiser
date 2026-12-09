/**
 * Vizualizatsiyalar katalogi: ilovadagi har bir simulyatsiya yoki kod vizualizatori
 * shu yerda ro'yxatdan o'tadi. Yangi vizualizatsiya qo'shish uchun faqat shu
 * ro'yxatga yozuv qo'shiladi, navigatsiya va kartalar avtomatik paydo bo'ladi.
 */

export type VisualisationCategory = 'system' | 'code'

export type VisualisationStatus = 'available' | 'in-progress' | 'planned'

export interface VisualisationMeta {
  id: string
  title: string
  summary: string
  category: VisualisationCategory
  status: VisualisationStatus
  /** Qaysi roadmap qadamida qo'shiladi (docs/ROADMAP.md). */
  roadmapStep: number
  tags: string[]
}

export const CATEGORY_LABELS: Record<VisualisationCategory, string> = {
  system: 'Tizim simulyatsiyalari',
  code: 'Kod vizualizatsiyasi',
}

export const STATUS_LABELS: Record<VisualisationStatus, string> = {
  available: 'Tayyor',
  'in-progress': 'Ishlanmoqda',
  planned: 'Rejada',
}

export const VISUALISATIONS: VisualisationMeta[] = [
  {
    id: 'queue-demo',
    title: 'Navbat (dvigatel demosi)',
    summary:
      "Producer navbatga ish qo'shadi, worker'lar bajaradi. Parametrlarni o'zgartiring, vaqtda orqaga qayting va qayta o'ynating.",
    category: 'system',
    status: 'available',
    roadmapStep: 2,
    tags: ['queue', 'engine', 'demo'],
  },
  {
    id: 'kafka',
    title: 'Apache Kafka',
    summary:
      "Producer, topic/partition, consumer group, offset va lag. Ssenariylar: consumer lag, rebalance, broker yiqilishi, hot partition.",
    category: 'system',
    status: 'available',
    roadmapStep: 3,
    tags: ['messaging', 'streaming', 'distributed'],
  },
  {
    id: 'js-stepper',
    title: 'JavaScript qadamma-qadam',
    summary:
      "Kodni qatorma-qator bajarish: o'zgaruvchilar, call stack va heap jonli ko'rinadi.",
    category: 'code',
    status: 'available',
    roadmapStep: 7,
    tags: ['javascript', 'debugger', 'call stack'],
  },
  {
    id: 'code-graph',
    title: 'Kod → diagramma',
    summary: 'Koddan avtomatik flowchart va call graph yaratish.',
    category: 'code',
    status: 'available',
    roadmapStep: 8,
    tags: ['ast', 'flowchart', 'call graph'],
  },
  {
    id: 'event-loop',
    title: 'JS Event Loop',
    summary: 'Call stack, microtask va macrotask navbatlari qanday ishlashi.',
    category: 'system',
    status: 'available',
    roadmapStep: 9,
    tags: ['javascript', 'async', 'runtime'],
  },
  {
    id: 'rabbitmq',
    title: 'RabbitMQ',
    summary: "Exchange, queue va binding'lar, ack/nack, dead-letter queue.",
    category: 'system',
    status: 'available',
    roadmapStep: 9,
    tags: ['messaging', 'amqp'],
  },
  {
    id: 'redis',
    title: 'Redis',
    summary: 'Kesh, TTL, eviction siyosatlari, cache stampede va hot key.',
    category: 'system',
    status: 'available',
    roadmapStep: 9,
    tags: ['cache', 'in-memory'],
  },
]

export function getVisualisation(id: string): VisualisationMeta | undefined {
  return VISUALISATIONS.find((v) => v.id === id)
}

export function byCategory(category: VisualisationCategory): VisualisationMeta[] {
  return VISUALISATIONS.filter((v) => v.category === category)
}
