/**
 * Vizualizatsiyalar orasidagi bog'lanishlar: “keyin nimani ko'rish kerak” va nega.
 * Har vizualizatsiya sahifasining pastida ko'rsatiladi.
 */
export interface RelatedLink {
  id: string
  /** Nega bog'liq — bir jumla. */
  why: string
}

export const RELATED: Record<string, RelatedLink[]> = {
  'queue-demo': [
    { id: 'kafka', why: 'Haqiqiy navbat: partition’lar, consumer group va lag.' },
    { id: 'rabbitmq', why: 'Exchange va routing bilan boshqa turdagi broker.' },
  ],
  kafka: [
    { id: 'rabbitmq', why: 'Log emas, navbat: farqini solishtiring.' },
    { id: 'raft', why: 'KRaft rejimida Kafka metadata’ni Raft bilan kelishadi.' },
    { id: 'replication', why: 'Partition replikalari ham leader/follower va ISR orqali ishlaydi.' },
  ],
  'js-stepper': [
    { id: 'event-loop', why: 'Kod qadamlari orasida navbatlar qanday aylanadi.' },
    { id: 'code-graph', why: 'Xuddi shu kod — diagramma ko‘rinishida.' },
  ],
  'code-graph': [{ id: 'js-stepper', why: 'Diagrammadagi yo‘lni qadamma-qadam bajaring.' }],
  'event-loop': [
    { id: 'js-stepper', why: 'Stack va xotira ichkaridan.' },
    { id: 'http', why: 'fetch() ortida tarmoqda nima bo‘ladi.' },
  ],
  rabbitmq: [
    { id: 'kafka', why: 'Log asosidagi broker bilan solishtiring.' },
    { id: 'resilience', why: 'Consumer yiqilganda retry va backoff.' },
  ],
  redis: [
    { id: 'cdn', why: 'Xuddi shu kesh g‘oyalari (TTL, eviction) tarmoq chetida.' },
    { id: 'rate-limiter', why: 'Taqsimlangan limiter hisoblagichlari ko‘pincha Redis’da.' },
    { id: 'sharding', why: 'Redis Cluster kalitlarni slot’larga bo‘ladi.' },
  ],
  'load-balancer': [
    { id: 'resilience', why: 'Backend sekinlashganda retry va circuit breaker.' },
    { id: 'rate-limiter', why: 'Ortiqcha yukni kirishda to‘xtatish.' },
    { id: 'kubernetes', why: 'Service ham so‘rovlarni tayyor pod’lar orasida taqsimlaydi.' },
  ],
  resilience: [
    { id: 'load-balancer', why: 'Sog‘lom bo‘lmagan backend’ni health check bilan chiqarish.' },
    { id: 'rate-limiter', why: 'Retry bo‘roniga qarshi ikkinchi himoya.' },
  ],
  'rate-limiter': [
    { id: 'load-balancer', why: 'Limiter odatda balanser oldida turadi.' },
    { id: 'redis', why: 'Umumiy hisoblagich uchun kesh.' },
  ],
  'postgres-tx': [
    { id: 'btree', why: 'Tranzaksiya o‘qigan qatorlar indeks orqali topiladi.' },
    { id: 'replication', why: 'Commit qilingan o‘zgarish replikalarga WAL orqali boradi.' },
  ],
  btree: [
    { id: 'postgres-tx', why: 'Indeks ustida MVCC va izolyatsiya.' },
    { id: 'sharding', why: 'Range sharding — B-tree kalit diapazonlari kabi.' },
  ],
  replication: [
    { id: 'raft', why: 'Failover’ni avtomatik va xavfsiz qilish — consensus.' },
    { id: 'sharding', why: 'Nusxalash o‘qishni, bo‘lish yozishni masshtablaydi.' },
    { id: 'kafka', why: 'Kafka partition’lari ham leader/follower bilan nusxalanadi.' },
  ],
  sharding: [
    { id: 'replication', why: 'Har shard odatda o‘z replikalariga ega.' },
    { id: 'cdn', why: 'Consistent hashing CDN va keshlarda ham ishlatiladi.' },
  ],
  raft: [
    { id: 'replication', why: 'Consensus’siz failover va split-brain.' },
    { id: 'kafka', why: 'KRaft: Kafka o‘z metadata’sini Raft bilan saqlaydi.' },
    { id: 'kubernetes', why: 'Klaster holati etcd’da — u ham Raft.' },
  ],
  http: [
    { id: 'dns', why: 'Ulanishdan oldin nom IP manzilga aylanadi.' },
    { id: 'cdn', why: 'Yaqin edge — qisqa RTT, tezroq handshake.' },
    { id: 'load-balancer', why: 'Ulanish serverga emas, balanserga ochiladi.' },
  ],
  dns: [
    { id: 'cdn', why: 'CDN foydalanuvchini DNS orqali yaqin edge’ga yuboradi.' },
    { id: 'http', why: 'DNS javobidan keyin TCP va TLS.' },
  ],
  cdn: [
    { id: 'dns', why: 'Edge tanlash va CNAME zanjirlari.' },
    { id: 'redis', why: 'TTL va eviction ilova ichidagi keshda.' },
    { id: 'http', why: 'Masofa (RTT) handshake vaqtini qanday oshiradi.' },
  ],
  docker: [{ id: 'kubernetes', why: 'Yig‘ilgan image’ni klasterda ishga tushirish.' }],
  kubernetes: [
    { id: 'docker', why: 'Pod ichidagi image qanday yig‘iladi.' },
    { id: 'load-balancer', why: 'Klaster oldidagi balanser va health check’lar.' },
    { id: 'raft', why: 'etcd klaster holatini Raft bilan saqlaydi.' },
  ],
}
