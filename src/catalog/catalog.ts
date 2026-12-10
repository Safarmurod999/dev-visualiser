/**
 * Vizualizatsiyalar katalogi: ilovadagi har bir simulyatsiya yoki kod vizualizatori
 * shu yerda ro'yxatdan o'tadi. Yangi vizualizatsiya qo'shish uchun faqat shu
 * ro'yxatga yozuv qo'shiladi, navigatsiya va kartalar avtomatik paydo bo'ladi.
 */

export type VisualisationCategory = 'system' | 'code'

export type VisualisationStatus = 'available' | 'in-progress' | 'planned'

/** Tizim simulyatsiyalari ichidagi bo'limlar (docs/ROADMAP_SYSTEMS.md). */
export type SystemSection = 'messaging' | 'runtime' | 'network' | 'database' | 'distributed' | 'infra'

export interface VisualisationMeta {
  id: string
  title: string
  summary: string
  category: VisualisationCategory
  status: VisualisationStatus
  /** Qaysi roadmap qadamida qo'shiladi (docs/ROADMAP.md). */
  roadmapStep: number
  /** Faqat `system` kategoriyasi uchun: qaysi bo'limda ko'rsatiladi. */
  section?: SystemSection
  tags: string[]
}

export const CATEGORY_LABELS: Record<VisualisationCategory, string> = {
  system: 'Tizim simulyatsiyalari',
  code: 'Kod vizualizatsiyasi',
}

export const SECTION_LABELS: Record<SystemSection, string> = {
  messaging: 'Xabar almashish',
  runtime: 'Runtime va asoslar',
  network: 'Tarmoq',
  database: 'Ma’lumotlar bazasi va kesh',
  distributed: 'Taqsimlangan tizimlar',
  infra: 'Infratuzilma',
}

/** Bo'limlarning ko'rsatilish tartibi. */
export const SECTION_ORDER: SystemSection[] = ['messaging', 'runtime', 'network', 'database', 'distributed', 'infra']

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
    section: 'runtime',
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
    section: 'messaging',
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
    section: 'runtime',
    tags: ['javascript', 'async', 'runtime'],
  },
  {
    id: 'rabbitmq',
    title: 'RabbitMQ',
    summary: "Exchange, queue va binding'lar, ack/nack, dead-letter queue.",
    category: 'system',
    status: 'available',
    roadmapStep: 9,
    section: 'messaging',
    tags: ['messaging', 'amqp'],
  },
  {
    id: 'redis',
    title: 'Redis',
    summary: 'Kesh, TTL, eviction siyosatlari, cache stampede va hot key.',
    category: 'system',
    status: 'available',
    roadmapStep: 9,
    section: 'database',
    tags: ['cache', 'in-memory'],
  },
  // --- Rejada (docs/ROADMAP_SYSTEMS.md, 12–24-qadamlar) ---
  {
    id: 'load-balancer',
    title: 'Nginx / load balancer',
    summary:
      "Round-robin, least-conn va ip-hash, health check, server yiqilishi va limit_req bilan rate limiting.",
    category: 'system',
    status: 'available',
    roadmapStep: 12,
    section: 'network',
    tags: ['nginx', 'load balancing', 'proxy'],
  },
  {
    id: 'resilience',
    title: 'Circuit breaker va retry',
    summary:
      "Timeout, retry, eksponensial backoff va jitter, circuit breaker holatlari, kaskadli yiqilish.",
    category: 'system',
    status: 'available',
    roadmapStep: 13,
    section: 'distributed',
    tags: ['resilience', 'retry', 'circuit breaker'],
  },
  {
    id: 'rate-limiter',
    title: 'Rate limiter',
    summary:
      "Token bucket, leaky bucket, fixed va sliding window algoritmlarini yonma-yon taqqoslash.",
    category: 'system',
    status: 'available',
    roadmapStep: 14,
    section: 'distributed',
    tags: ['rate limiting', 'api'],
  },
  {
    id: 'postgres-tx',
    title: 'PostgreSQL tranzaksiyalari',
    summary:
      "MVCC, izolyatsiya darajalari, anomaliyalar (phantom, lost update, write skew) va deadlock.",
    category: 'system',
    status: 'available',
    roadmapStep: 15,
    section: 'database',
    tags: ['postgresql', 'mvcc', 'isolation'],
  },
  {
    id: 'btree',
    title: 'B-tree indeks',
    summary:
      "B-tree'ga qo'shish va tugun bo'linishi, qidiruv yo'li, index scan va seq scan farqi.",
    category: 'system',
    status: 'available',
    roadmapStep: 16,
    section: 'database',
    tags: ['postgresql', 'index', 'b-tree'],
  },
  {
    id: 'replication',
    title: 'Replikatsiya va failover',
    summary:
      "Leader/follower, sinxron va asinxron replikatsiya, kechikish, failover va split-brain.",
    category: 'system',
    status: 'available',
    roadmapStep: 17,
    section: 'database',
    tags: ['replication', 'failover', 'wal'],
  },
  {
    id: 'sharding',
    title: 'Sharding va consistent hashing',
    summary:
      "hash % N va consistent hashing, virtual tugunlar, node qo'shilganda kalitlar ko'chishi.",
    category: 'system',
    status: 'available',
    roadmapStep: 18,
    section: 'database',
    tags: ['sharding', 'consistent hashing'],
  },
  {
    id: 'raft',
    title: 'Raft consensus',
    summary:
      "Leader saylovi, log replikatsiyasi, term'lar va network partition.",
    category: 'system',
    status: 'available',
    roadmapStep: 19,
    section: 'distributed',
    tags: ['consensus', 'raft', 'kraft'],
  },
  {
    id: 'http',
    title: 'TCP, TLS va HTTP',
    summary:
      "3-way handshake, TLS 1.3, keep-alive, HTTP/1.1 va HTTP/2 multiplexing farqi.",
    category: 'system',
    status: 'available',
    roadmapStep: 20,
    section: 'network',
    tags: ['tcp', 'tls', 'http/2'],
  },
  {
    id: 'dns',
    title: 'DNS resolution',
    summary:
      "Resolver, root, TLD va authoritative serverlar zanjiri, kesh va TTL.",
    category: 'system',
    status: 'available',
    roadmapStep: 21,
    section: 'network',
    tags: ['dns', 'cache', 'ttl'],
  },
  {
    id: 'cdn',
    title: 'CDN',
    summary:
      "Edge kesh, cache hit va miss, origin shield, purge va origin'ga tushadigan yuk.",
    category: 'system',
    status: 'available',
    roadmapStep: 22,
    section: 'network',
    tags: ['cdn', 'edge', 'cache'],
  },
  {
    id: 'docker',
    title: 'Docker qatlamlari',
    summary:
      "Dockerfile qatlamlari, build kesh va multi-stage build.",
    category: 'system',
    status: 'available',
    roadmapStep: 23,
    section: 'infra',
    tags: ['docker', 'image', 'build cache'],
  },
  {
    id: 'kubernetes',
    title: 'Kubernetes',
    summary:
      "Pod scheduling, HPA autoscaling, rolling deploy va probe'lar.",
    category: 'system',
    status: 'available',
    roadmapStep: 24,
    section: 'infra',
    tags: ['kubernetes', 'autoscaling', 'deploy'],
  },
]

export function getVisualisation(id: string): VisualisationMeta | undefined {
  return VISUALISATIONS.find((v) => v.id === id)
}

export function byCategory(category: VisualisationCategory): VisualisationMeta[] {
  return VISUALISATIONS.filter((v) => v.category === category)
}

/** Tizim simulyatsiyalarini bo'limlar bo'yicha guruhlaydi (bo'sh bo'limlar tashlab ketiladi). */
export function bySection(items: readonly VisualisationMeta[] = byCategory('system')): { section: SystemSection; items: VisualisationMeta[] }[] {
  return SECTION_ORDER.map((section) => ({ section, items: items.filter((v) => v.section === section) })).filter((g) => g.items.length > 0)
}

export const isAvailable = (v: VisualisationMeta) => v.status === 'available'
