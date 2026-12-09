import { SCENARIO_FORMAT, type NarrativeNote } from '@/engine'
import { DEFAULT_KAFKA_CONFIG, groupDefaults, producerDefaults, type KafkaConfig, type KafkaInput } from '../model'
import type { KafkaScenario } from './validate'

/** Soniyani tick'ga aylantirish (1 tick = 100 ms). */
const s = (seconds: number) => Math.round(seconds * 10)

type Step = [seconds: number, input: KafkaInput]
type Note = [seconds: number, text: string]

function scenario(def: {
  id: string
  title: string
  summary: string
  level: KafkaScenario['level']
  config?: Partial<KafkaConfig>
  steps?: Step[]
  notes: Note[]
  seconds: number
}): KafkaScenario {
  return {
    format: SCENARIO_FORMAT,
    model: 'kafka',
    id: def.id,
    title: def.title,
    summary: def.summary,
    level: def.level,
    seed: def.id,
    config: { ...DEFAULT_KAFKA_CONFIG, ...def.config },
    script: (def.steps ?? []).map(([sec, input]) => ({ tick: s(sec), input, scripted: true })),
    narrative: def.notes.map(([sec, text]): NarrativeNote => ({ tick: s(sec), text })),
    durationTicks: s(def.seconds),
  }
}

const P = 'producer-1'
const G = 'billing'

export const KAFKA_SCENARIOS: KafkaScenario[] = [
  scenario({
    id: 'healthy',
    title: 'Sog‘lom klaster',
    summary: 'Asosiy oqim: producer → partition’lar → consumer group. Hammasi muvozanatda.',
    level: 'boshlang‘ich',
    seconds: 30,
    notes: [
      [0, 'Producer soniyasiga 50 ta xabar yozadi. Key bo‘yicha xabarlar 6 ta partition’ga taqsimlanadi (rangli kataklar).'],
      [5, 'Har partition 3 ta broker’da nusxalanadi (RF=3). ★ belgisi leader’ni bildiradi: yozish va o‘qish faqat leader orqali.'],
      [12, '3 ta consumer guruhda partition’larni bo‘lishib oladi (har biriga 2 tadan). Har consumer 25 msg/s qayta ishlaydi: jami 75 > 50, shuning uchun lag deyarli nol.'],
      [20, 'Partition’ni bosing: inspector LEO, high watermark va commit offset’larni ko‘rsatadi. Consumer faqat HW’gacha o‘qiy oladi.'],
    ],
  }),

  scenario({
    id: 'consumer-lag',
    title: 'Producer consumer’dan tez',
    summary: 'Kirish oqimi qayta ishlash tezligidan oshadi: lag o‘sadi, keyin consumer qo‘shib tuzatamiz.',
    level: 'boshlang‘ich',
    seconds: 70,
    steps: [
      [8, { type: 'setProducer', id: P, patch: { rate: 150 } }],
      [35, { type: 'addConsumer', groupId: G }],
      [35, { type: 'addConsumer', groupId: G }],
      [35, { type: 'addConsumer', groupId: G }],
    ],
    notes: [
      [0, 'Boshida 50 msg/s yoziladi, 3 consumer 75 msg/s o‘qiy oladi: muvozanat.'],
      [8, 'Producer tezligi 150 msg/s ga oshdi. Consumer’lar baribir 75 msg/s o‘qiydi: har soniyada lag ~75 ga o‘sadi. Lag grafigiga qarang.'],
      [20, 'Consumer lag = HW − commit offset. Yozish→o‘qish kechikishi ham chiziqli o‘smoqda: xabarlar navbatda kutyapti.'],
      [35, '3 ta consumer qo‘shildi. Diqqat: avval REBALANCE bo‘ladi va guruh ~3 s to‘xtaydi.'],
      [42, 'Endi 6 consumer × 25 = 150 msg/s: kirish bilan teng. Lag o‘smaydi, lekin to‘plangan lag kamaymaydi ham!'],
      [55, 'Xulosa: lag’ni kamaytirish uchun o‘qish tezligi yozishdan ANCHA yuqori bo‘lishi kerak. Partition soni consumer parallelligining chegarasi (6).'],
    ],
  }),

  scenario({
    id: 'retention-loss',
    title: 'Retention o‘qilmagan xabarlarni o‘chiradi',
    summary: 'Lag retention chegarasidan oshsa, Kafka xabarlarni consumer o‘qimasdan o‘chirib yuboradi.',
    level: 'o‘rta',
    seconds: 40,
    config: {
      topics: [{ name: 'orders', partitions: 6, replicationFactor: 3, retentionMessages: 300 }],
      producers: [producerDefaults(P, 'orders', { rate: 200 })],
      groups: [groupDefaults(G, 'orders', { processingRate: 20 })],
    },
    notes: [
      [0, 'Retention har partition’da atigi 300 xabar. Producer 200 msg/s, consumer’lar jami 60 msg/s.'],
      [6, 'Lag tez o‘smoqda. Partition logidagi ▲ (commit offset) chap tomonga, eski xabarlar tomonga siljiyapti.'],
      [12, 'Retention eng eski xabarlarni o‘chira boshladi. ▲ qizil bo‘lsa: consumer o‘qimagan xabarlar o‘chib ketyapti!'],
      [20, '“O‘tkazib yuborildi” ogohlantirishiga qarang: bu xabarlar hech qachon qayta ishlanmaydi. Real tizimda bu ma’lumot yo‘qotish.'],
      [30, 'Yechimlar: retention’ni oshirish (Boshqaruv → Topic), consumer’larni tezlashtirish yoki lag monitoring bilan oldindan ogohlantirish.'],
    ],
  }),

  scenario({
    id: 'idle-consumers',
    title: 'Consumer’lar partition’dan ko‘p',
    summary: 'Bitta partition’ni guruhda faqat bitta consumer o‘qiydi: ortiqchalari bo‘sh turadi.',
    level: 'boshlang‘ich',
    seconds: 40,
    config: { producers: [producerDefaults(P, 'orders', { rate: 120 })] },
    steps: [
      [5, { type: 'addConsumer', groupId: G }],
      [5, { type: 'addConsumer', groupId: G }],
      [5, { type: 'addConsumer', groupId: G }],
      [5, { type: 'addConsumer', groupId: G }],
      [5, { type: 'addConsumer', groupId: G }],
      [22, { type: 'addPartitions', topic: 'orders', count: 2 }],
    ],
    notes: [
      [0, 'Producer 120 msg/s, 3 consumer jami 75 msg/s: lag o‘sadi.'],
      [5, '5 ta consumer qo‘shildi: jami 8 ta, lekin partition’lar 6 ta.'],
      [10, 'Rebalance tugadi: 2 ta consumer “bo‘sh” (sariq). Ular hech narsa o‘qimaydi, chunki partition yetmaydi.'],
      [22, 'Topic’ga 2 ta partition qo‘shildi → yana rebalance. Endi har bir consumer o‘z partition’iga ega.'],
      [30, 'Muhim: partition qo‘shilganda key → partition moslik o‘zgaradi. Tartib key bo‘yicha kafolatlanishi kerak bo‘lsa, bu xavfli.'],
    ],
  }),

  scenario({
    id: 'rebalance-storm',
    title: 'Rebalance bo‘roni',
    summary: 'Consumer’lar tez-tez qo‘shilib-chiqsa, guruh deyarli doim to‘xtab turadi.',
    level: 'o‘rta',
    seconds: 50,
    config: { producers: [producerDefaults(P, 'orders', { rate: 60 })] },
    steps: [
      [5, { type: 'addConsumer', groupId: G }],
      [9, { type: 'removeConsumer', groupId: G }],
      [13, { type: 'addConsumer', groupId: G }],
      [17, { type: 'removeConsumer', groupId: G }],
      [21, { type: 'addConsumer', groupId: G }],
      [25, { type: 'removeConsumer', groupId: G }],
    ],
    notes: [
      [0, 'Muvozanatli guruh: 60 msg/s yoziladi, 75 msg/s o‘qiladi.'],
      [5, 'Consumer qo‘shildi → REBALANCE. Eager protokolda butun guruh o‘qishni to‘xtatadi.'],
      [9, 'Har 4 soniyada a’zolik o‘zgaryapti (masalan, autoscaler yoki deploy). Rebalance 3 s davom etadi: guruh vaqtining ko‘p qismida ishlamaydi.'],
      [20, 'Lag grafigida “zinapoya”: har rebalance’da lag sakraydi. Throughput’da o‘qish nolga tushgan joylar ko‘rinadi.'],
      [32, 'Bo‘ron tugadi, guruh lag’ni asta yopmoqda. Real hayotda: static membership, cooperative-sticky assignor va to‘g‘ri timeout’lar yordam beradi.'],
    ],
  }),

  scenario({
    id: 'broker-failure',
    title: 'Broker yiqilishi va leader saylovi',
    summary: 'Leader broker o‘ladi: ISR’dan yangi leader tanlanadi, broker qaytgach replikalar tiklanadi.',
    level: 'o‘rta',
    seconds: 45,
    steps: [
      [8, { type: 'killBroker', brokerId: 0 }],
      [28, { type: 'restartBroker', brokerId: 0 }],
    ],
    notes: [
      [0, 'Broker 0 ikki partition’ning leader’i (P0★, P3★). Hamma replikalar ISR’da (yashil).'],
      [8, 'Broker 0 yiqildi! Uning leader partition’lari uchun ISR’dagi boshqa replika leader bo‘ldi. Hodisalar logiga qarang.'],
      [12, 'Partition’lar endi “ISR 2/3” (under-replicated). RF=3, min.insync=2 bo‘lgani uchun acks=all yozuvlar davom etmoqda.'],
      [20, 'Failover paytida tasdiqlanmagan bir nechta xabar yo‘qolgan bo‘lishi mumkin: acks=all bo‘lgani uchun producer ularni xato sifatida oldi (qayta yuboradi), jim yo‘qotish yo‘q.'],
      [28, 'Broker 0 qaytdi: u follower sifatida HW’gacha kesadi, leader’dan yetib oladi va ISR’ga qaytadi.'],
      [35, 'ISR yana 3/3. Leader’lik avtomatik qaytmaydi: real Kafka’da preferred leader election buni keyinroq tiklaydi.'],
    ],
  }),

  scenario({
    id: 'acks-durability',
    title: 'acks=1 va acks=all: ma’lumot yo‘qotish',
    summary: 'Ikki producer bir xil tezlikda yozadi. Leader yiqilganda acks=1 tasdiqlangan xabarlarni yo‘qotadi.',
    level: 'murakkab',
    seconds: 30,
    config: {
      replicaFetchRate: 8,
      producers: [
        producerDefaults('fast-acks1', 'orders', { rate: 300, acks: 1 }),
        producerDefaults('safe-acksall', 'orders', { rate: 300, acks: 'all' }),
      ],
      groups: [groupDefaults(G, 'orders', { consumers: 6, processingRate: 120 })],
    },
    steps: [[10, { type: 'killBroker', brokerId: 1 }]],
    notes: [
      [0, 'Ikki producer: “fast-acks1” (acks=1) va “safe-acksall” (acks=all). Replikatsiya biroz sekin: follower’lar leader’dan bir oz orqada.'],
      [5, 'Producer ack kechikishini solishtiring: acks=1 faqat leader’ni kutadi, acks=all esa ISR’dagi hamma replikani.'],
      [10, 'Broker 1 (leader) yiqildi. Yangi leader’da hali yetib kelmagan xabarlar KESIB TASHLANDI.'],
      [13, 'acks=1 producer bu xabarlar uchun allaqachon “OK” olgan edi: ular jimgina yo‘qoldi (“Yo‘qolgan” hisoblagich). acks=all producer esa xato oldi va qayta yuborishi mumkin.'],
      [20, 'Xulosa: muhim ma’lumot uchun acks=all + min.insync.replicas ≥ 2 + RF ≥ 3. Tezlik uchun acks=1, yo‘qotishga chidash mumkin bo‘lsa.'],
    ],
  }),

  scenario({
    id: 'min-isr',
    title: 'min.insync.replicas: yozuv to‘xtaydi',
    summary: 'Ikki broker yiqilsa ISR=1 < min.insync=2: acks=all yozuvlar rad etiladi.',
    level: 'o‘rta',
    seconds: 45,
    steps: [
      [8, { type: 'killBroker', brokerId: 1 }],
      [16, { type: 'killBroker', brokerId: 2 }],
      [32, { type: 'restartBroker', brokerId: 2 }],
    ],
    notes: [
      [0, 'RF=3, min.insync.replicas=2, producer acks=all.'],
      [8, 'Bitta broker yiqildi: ISR=2, hali ham ≥ 2. Yozish davom etadi.'],
      [16, 'Ikkinchi broker yiqildi: ISR=1. Endi har yozuv “NotEnoughReplicas” bilan rad etiladi. Producer xatolari tez o‘smoqda.'],
      [22, 'Bu ataylab: Kafka bitta nusxada saqlab ma’lumotni xavf ostiga qo‘yishdan ko‘ra yozishni to‘xtatadi (availability o‘rniga durability).'],
      [32, 'Broker 2 qaytdi, ISR’ga qo‘shilgach yozish tiklanadi. Boshqaruv’da min.insync’ni 1 ga tushirib ko‘ring: yozish davom etadi, lekin xavf ortadi.'],
    ],
  }),

  scenario({
    id: 'hot-partition',
    title: 'Hot partition',
    summary: 'Bitta key yukning 90% ini oladi: bitta partition va bitta consumer tor joyga aylanadi.',
    level: 'o‘rta',
    seconds: 45,
    config: { producers: [producerDefaults(P, 'orders', { rate: 100, keyMode: 'hot', hotKeyRatio: 0.9 })] },
    steps: [
      [20, { type: 'addConsumer', groupId: G }],
      [20, { type: 'addConsumer', groupId: G }],
      [20, { type: 'addConsumer', groupId: G }],
    ],
    notes: [
      [0, 'Producer xabarlarining 90% bitta key’ga (qizil) ega. Bir xil key doim bir xil partition’ga tushadi.'],
      [6, 'Bitta partition’ga ~90 msg/s keladi, uni bitta consumer o‘qiydi (25 msg/s). Faqat shu partition’da lag o‘syapti.'],
      [20, 'Consumer qo‘shamiz: 6 ta bo‘ldi.'],
      [28, 'Foyda yo‘q! Hot partition baribir bitta consumer’ga tegishli. Gorizontal masshtab key taqsimoti yomon bo‘lsa ishlamaydi.'],
      [36, 'Yechimlar: key’ni o‘zgartirish (masalan, key + tasodifiy suffix), hot key’ni alohida topic’ga ajratish yoki consumer’ni tezlashtirish.'],
    ],
  }),

  scenario({
    id: 'slow-consumer',
    title: 'Muzlagan consumer va max.poll.interval',
    summary: 'Consumer osilib qoladi: uning partition’lari to‘xtaydi, 30 s dan keyin guruhdan chiqariladi.',
    level: 'o‘rta',
    seconds: 55,
    steps: [[6, { type: 'freezeConsumer', groupId: G, memberId: 'billing-c2', frozen: true }]],
    notes: [
      [0, 'Hammasi normal ishlayapti.'],
      [6, 'billing-c2 muzladi (masalan, uzoq DB so‘rovi yoki GC pauza). U poll qilmayapti, lekin guruh buni darhol bilmaydi.'],
      [12, 'Uning partition’laridagi lag o‘smoqda, boshqa partition’lar normal. Heartbeat alohida thread’da ishlaydi, shuning uchun session timeout yordam bermaydi.'],
      [36, 'max.poll.interval (30 s) oshdi: billing-c2 guruhdan chiqarildi → rebalance → uning partition’lari boshqalarga berildi.'],
      [45, 'Lag yopilmoqda. Xulosa: max.poll.interval qayta ishlashning eng uzoq vaqtidan katta bo‘lishi kerak, lekin juda katta bo‘lsa osilgan consumer uzoq sezilmaydi.'],
    ],
  }),

  scenario({
    id: 'crash-duplicates',
    title: 'Consumer crash va dublikatlar (at-least-once)',
    summary: 'Commit qilinmagan offset’lar crash’dan keyin qayta o‘qiladi.',
    level: 'o‘rta',
    seconds: 40,
    config: { groups: [groupDefaults(G, 'orders', { commitIntervalTicks: 50 })] },
    steps: [[7.5, { type: 'killConsumer', groupId: G, memberId: 'billing-c1' }]],
    notes: [
      [0, 'Auto-commit har 5 soniyada. Ya’ni oxirgi 5 s ichida o‘qilgan xabarlar hali commit qilinmagan.'],
      [7.5, 'billing-c1 to‘satdan o‘ldi (kill -9). U o‘qigan, lekin commit qilmagan xabarlar bor.'],
      [10, 'Guruh hali sezmadi: heartbeat yo‘q, lekin session timeout (10 s) tugashi kerak. Shu vaqt davomida uning partition’lari to‘xtagan.'],
      [18, 'Session timeout → rebalance. Yangi egasi oxirgi COMMIT qilingan offset’dan boshlaydi.'],
      [24, '“Dublikatlar” ogohlantirishiga qarang: ba’zi xabarlar ikki marta qayta ishlandi. Bu at-least-once semantikasi.'],
      [32, 'Yechim: qayta ishlash idempotent bo‘lsin (masalan, xabar ID bo‘yicha tekshirish) yoki Kafka transaksiyalari bilan exactly-once.'],
    ],
  }),

  scenario({
    id: 'poison-message',
    title: 'Poison message',
    summary: 'Qayta ishlab bo‘lmaydigan bitta xabar consumer’larni birin-ketin yiqitadi. DLQ bilan tuzatamiz.',
    level: 'murakkab',
    seconds: 80,
    config: { sessionTimeoutTicks: 50 },
    steps: [
      [5, { type: 'injectPoison', producerId: P }],
      [40, { type: 'setGroup', id: G, patch: { poisonHandling: 'dlq', processingRate: 60 } }],
      [40, { type: 'addConsumer', groupId: G }],
      [40, { type: 'addConsumer', groupId: G }],
      [40, { type: 'addConsumer', groupId: G }],
    ],
    notes: [
      [0, 'Hammasi normal. Consumer’lar xabarni qayta ishlay olmasa crash bo‘ladi (poisonHandling=crash).'],
      [5, 'Producer bitta buzilgan (“poison”) xabar yozdi.'],
      [7, 'Uni o‘qigan consumer yiqildi. Offset commit qilinmagani uchun xabar partition’da qoladi.'],
      [14, 'Session timeout → rebalance → partition boshqa consumer’ga o‘tdi → u ham shu xabarda yiqiladi... Crash loop!'],
      [30, 'Guruh asta-sekin barcha consumer’larini yo‘qotmoqda, lag hamma partition’da o‘sadi.'],
      [40, 'Tuzatish: xato xabarlar Dead Letter Queue’ga yuboriladi (poisonHandling=dlq), yangi consumer’lar ishga tushirildi va ular tezlashtirildi (60 msg/s).'],
      [50, 'Poison xabar DLQ’ga ketdi, guruh tiklandi va lag’ni yopmoqda. Xulosa: har doim xato xabar strategiyasi bo‘lsin (retry → DLQ).'],
    ],
  }),

  scenario({
    id: 'slow-network',
    title: 'Sekin tarmoq va backpressure',
    summary: 'Tarmoq kechikishi oshadi: javob kutayotgan xabarlar to‘planib, producer bloklanadi.',
    level: 'murakkab',
    seconds: 45,
    config: { producers: [producerDefaults(P, 'orders', { rate: 200, maxInFlight: 300 })], groups: [groupDefaults(G, 'orders', { consumers: 6, processingRate: 50 })] },
    steps: [
      [6, { type: 'setCluster', patch: { networkLatencyTicks: 10 } }],
      [28, { type: 'setCluster', patch: { networkLatencyTicks: 0 } }],
    ],
    notes: [
      [0, 'Producer 200 msg/s, bir vaqtda ko‘pi bilan 300 ta xabar javob kutishi mumkin (max.in.flight).'],
      [6, 'Tarmoq kechikishi 1 s ga oshdi (har yo‘nalishda). Har xabar javobi ~2 s keladi.'],
      [10, '200 msg/s × 2 s = 400 > 300: javob kutayotganlar limitga yetdi. Producer BLOKLANDI va tezlikni pasaytirishga majbur (throughput grafigi).'],
      [20, 'Bu backpressure: tizim sekin qismga moslashadi. Real ilovada bu send() chaqiruvlarining bloklanishi yoki buffer to‘lishi bo‘lib ko‘rinadi.'],
      [28, 'Tarmoq tiklandi, producer yana to‘liq tezlikda.'],
    ],
  }),

  scenario({
    id: 'traffic-burst',
    title: 'Trafik portlashi',
    summary: '10 soniyalik 6 baravar yuk: lag sakraydi, keyin asta-sekin yopiladi.',
    level: 'boshlang‘ich',
    seconds: 60,
    config: { groups: [groupDefaults(G, 'orders', { consumers: 6, processingRate: 25 })] },
    steps: [[8, { type: 'burst', producerId: P, factor: 6, durationTicks: 100 }]],
    notes: [
      [0, 'Normal yuk 50 msg/s, consumer’lar 150 msg/s gacha o‘qiy oladi (zaxira 3×).'],
      [8, 'Portlash: 10 s davomida 300 msg/s (masalan, aksiya boshlandi).'],
      [14, 'Kirish 300, chiqish 150: lag o‘smoqda. Kafka buffer vazifasini bajaradi: xabarlar yo‘qolmaydi, navbatda kutadi.'],
      [18, 'Portlash tugadi. Endi zaxira quvvat (150 − 50 = 100 msg/s) bilan lag yopiladi.'],
      [35, 'Lag nolga qaytdi. Xulosa: consumer’lar uchun zaxira quvvat qancha ko‘p bo‘lsa, portlashdan keyin shuncha tez tiklanadi.'],
    ],
  }),
]

export function getKafkaScenario(id: string): KafkaScenario | undefined {
  return KAFKA_SCENARIOS.find((x) => x.id === id)
}
