import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { DEFAULT_QUEUE, type RabbitConfig, type RabbitInput } from './model'

export type RabbitScenario = Scenario<RabbitConfig, RabbitInput>

const s = (sec: number) => Math.round(sec * 10)

function scenario(
  id: string,
  title: string,
  summary: string,
  config: RabbitConfig,
  script: [number, RabbitInput][],
  narrative: [number, string][],
  level: RabbitScenario['level'] = 'boshlang‘ich',
): RabbitScenario {
  return {
    format: SCENARIO_FORMAT,
    model: 'rabbitmq',
    id,
    title,
    summary,
    level,
    seed: id,
    config,
    script: script.map(([sec, input]) => ({ tick: s(sec), input, scripted: true })),
    narrative: narrative.map(([sec, text]) => ({ tick: s(sec), text })),
    durationTicks: s(Math.max(...narrative.map(([t]) => t)) + 10),
  }
}

const q = (name: string, bindings: string[], patch: Partial<typeof DEFAULT_QUEUE> = {}) => ({ name, bindings, ...DEFAULT_QUEUE, ...patch })

export const RABBIT_SCENARIOS: RabbitScenario[] = [
  scenario(
    'direct',
    'Direct exchange: kalit bo‘yicha yo‘naltirish',
    'Har xabar routing key’i aynan mos keladigan navbatga tushadi.',
    {
      exchangeType: 'direct',
      ackMode: 'manual',
      producers: [{ name: 'orders-api', rate: 8, routingKeys: ['order.created', 'order.paid', 'order.refund'] }],
      queues: [q('emails', ['order.created']), q('billing', ['order.paid'])],
    },
    [],
    [
      [0, 'Producer xabarni to‘g‘ridan-to‘g‘ri navbatga emas, exchange’ga yuboradi. Direct exchange routing key’ni binding bilan aynan solishtiradi.'],
      [6, '“order.created” → emails, “order.paid” → billing. “order.refund” uchun binding yo‘q — bu xabarlar yo‘qoladi (unroutable). Pastdagi hisoblagichga qarang.'],
      [15, 'Har navbatda 2 ta consumer: xabarlar ular orasida round-robin bo‘linadi. Consumer tugunini bosib, uning ishini ko‘ring.'],
    ],
  ),
  scenario(
    'fanout',
    'Fanout: hammaga tarqatish (pub/sub)',
    'Bitta xabar barcha bog‘langan navbatlarga nusxalanadi.',
    {
      exchangeType: 'fanout',
      ackMode: 'manual',
      producers: [{ name: 'user-service', rate: 4, routingKeys: ['user.signup'] }],
      queues: [q('emails', []), q('analytics', [], { consumers: 1 }), q('crm', [], { consumers: 1, processingMs: 600 })],
    },
    [],
    [
      [0, 'Fanout exchange routing key’ga qaramaydi: har xabar barcha navbatlarga nusxa bo‘lib tushadi.'],
      [8, 'crm sekinroq ishlaydi (600ms), shuning uchun uning navbati boshqalardan ko‘proq to‘planadi — har bir navbat mustaqil.'],
    ],
  ),
  scenario(
    'topic',
    'Topic: naqsh bo‘yicha (*.error, app.#)',
    'Log xabarlarini naqshlar bilan saralash.',
    {
      exchangeType: 'topic',
      ackMode: 'manual',
      producers: [{ name: 'logger', rate: 10, routingKeys: ['app.info', 'app.error', 'db.error', 'db.slow.query', 'auth.warn'] }],
      queues: [q('alerts', ['*.error'], { consumers: 1 }), q('app-logs', ['app.#'], { consumers: 1 }), q('db-logs', ['db.#'], { consumers: 1 })],
    },
    [],
    [
      [0, 'Topic exchange: “*” — aynan bitta so‘z, “#” — nol yoki ko‘p so‘z. Kalit nuqtalar bilan ajratiladi.'],
      [6, '“app.error” ikkita navbatga tushadi: alerts (*.error) va app-logs (app.#). “auth.warn” hech biriga mos emas — unroutable.'],
      [14, '“db.slow.query” — db-logs’ga (db.#) tushadi, lekin alerts’ga emas: “*.error” faqat ikki so‘zli kalitlarga mos.'],
    ],
    'o‘rta',
  ),
  scenario(
    'slow-consumers',
    'Sekin consumer’lar va navbat o‘sishi',
    'Producer tezroq — navbat to‘planadi; consumer qo‘shilganda tarqaladi.',
    {
      exchangeType: 'direct',
      ackMode: 'manual',
      producers: [{ name: 'api', rate: 12, routingKeys: ['task'] }],
      queues: [q('tasks', ['task'], { consumers: 2, processingMs: 400, prefetch: 2 })],
    },
    [
      [20, { type: 'addConsumer', queue: 'tasks' }],
      [20, { type: 'addConsumer', queue: 'tasks' }],
      [20, { type: 'addConsumer', queue: 'tasks' }],
    ],
    [
      [0, '12 xabar/s keladi, 2 consumer esa ~5 xabar/s qayta ishlaydi (har biri 400ms). Navbat (ready) o‘sib boradi.'],
      [10, 'Prefetch=2: har consumer bir vaqtda ko‘pi bilan 2 ta ack’lanmagan xabar oladi. Qolganlari brokerda kutadi.'],
      [20, '3 ta consumer qo‘shildi (jami 5, ~12.5 xabar/s). Endi qayta ishlash tezligi kelish tezligidan biroz yuqori — navbat sekin kamayadi.'],
    ],
  ),
  scenario(
    'poison-requeue',
    'Poison xabar: cheksiz requeue',
    'Har doim xato beradigan xabar navbatga qayta-qayta qaytadi.',
    {
      exchangeType: 'direct',
      ackMode: 'manual',
      producers: [{ name: 'api', rate: 3, routingKeys: ['job'] }],
      queues: [q('jobs', ['job'], { consumers: 1, prefetch: 1, processingMs: 200, requeueOnFail: true })],
    },
    [
      [5, { type: 'poison', key: 'job' }],
      [25, { type: 'setQueue', name: 'jobs', patch: { requeueOnFail: false } }],
    ],
    [
      [0, 'Bitta consumer, prefetch=1. Hammasi joyida.'],
      [5, 'Poison xabar keldi: uni qayta ishlash doim xato bilan tugaydi. nack(requeue=true) uni navbat BOSHIGA qaytaradi…'],
      [12, '…va u yana shu consumer’ga keladi. Boshqa xabarlar uning ortida tiqilib qoldi — navbat o‘syapti. Bu “requeue loop”.'],
      [25, 'Yechim: requeue o‘chirildi — endi xato xabar reject qilinadi va dead-letter navbatga (DLQ) ketadi. Navbat yana harakatlandi.'],
    ],
    'o‘rta',
  ),
  scenario(
    'consumer-crash',
    'Consumer yiqilishi: manual va auto ack',
    'Ack’lanmagan xabarlar qayta yetkaziladi, auto-ack’da esa yo‘qoladi.',
    {
      exchangeType: 'direct',
      ackMode: 'manual',
      producers: [{ name: 'api', rate: 6, routingKeys: ['pay'] }],
      queues: [q('payments', ['pay'], { consumers: 2, prefetch: 10, processingMs: 800 })],
    },
    [
      [10, { type: 'killConsumer', id: 1 }],
      [20, { type: 'setAckMode', value: 'auto' }],
      [30, { type: 'killConsumer', id: 2 }],
      [32, { type: 'addConsumer', queue: 'payments' }],
    ],
    [
      [0, 'Manual ack: consumer xabarni qayta ishlab bo‘lgach ack yuboradi. Ungacha xabar “unacked” holatda.'],
      [10, 'Consumer #1 yiqildi. Uning ack’lanmagan xabarlari navbatga qaytdi (redelivered) — hech narsa yo‘qolmadi.'],
      [20, 'Ack rejimi “auto” ga o‘tdi: broker xabarni yuborgan zahoti o‘chiradi va prefetch amalda ishlamaydi — consumer xotirasiga ko‘p xabar to‘planadi.'],
      [30, 'Consumer #2 yiqildi — auto-ack sabab uning qo‘lidagi barcha xabarlar YO‘QOLDI (log’ga qarang). To‘lovlar uchun bu xavfli.'],
    ],
    'murakkab',
  ),
  scenario(
    'ttl-dlq',
    'TTL va max-length: dead-letter navbat',
    'Eskirgan va sig‘magan xabarlar DLQ’ga tushadi.',
    {
      exchangeType: 'direct',
      ackMode: 'manual',
      producers: [{ name: 'notifications', rate: 10, routingKeys: ['push'] }],
      queues: [q('push', ['push'], { consumers: 1, prefetch: 1, processingMs: 300, ttlMs: 3000, maxLength: 40 })],
    },
    [[25, { type: 'addConsumer', queue: 'push' }], [25, { type: 'addConsumer', queue: 'push' }], [25, { type: 'addConsumer', queue: 'push' }]],
    [
      [0, 'Push bildirishnomalar: 3 soniyadan eski xabar ahamiyatsiz (TTL=3s), navbatda ko‘pi bilan 40 ta xabar (max-length).'],
      [6, 'Consumer sekin — xabarlar navbatda 3s dan ko‘p kutib qoladi va TTL bo‘yicha DLQ’ga ko‘chadi.'],
      [14, 'Navbat 40 ga yetganda eng eski xabar (drop-head) DLQ’ga tushadi. DLQ’dagi sabablarga qarang: expired va maxlen.'],
      [25, 'Consumer’lar qo‘shildi — navbat qisqardi, DLQ’ga oqim to‘xtadi.'],
    ],
    'o‘rta',
  ),
]

export const getRabbitScenario = (id: string) => RABBIT_SCENARIOS.find((x) => x.id === id) ?? null
