import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { DEFAULT_REDIS_CONFIG, type RedisConfig, type RedisInput } from './model'

export type RedisScenario = Scenario<RedisConfig, RedisInput>

const t = (sec: number) => Math.round(sec * 10)

function scenario(
  id: string,
  title: string,
  summary: string,
  patch: Partial<RedisConfig>,
  script: [number, RedisInput][],
  narrative: [number, string][],
  level: RedisScenario['level'] = 'boshlang‘ich',
): RedisScenario {
  return {
    format: SCENARIO_FORMAT,
    model: 'redis',
    id,
    title,
    summary,
    level,
    seed: id,
    config: { ...DEFAULT_REDIS_CONFIG, ...patch },
    script: script.map(([sec, input]) => ({ tick: t(sec), input, scripted: true })),
    narrative: narrative.map(([sec, text]) => ({ tick: t(sec), text })),
  }
}

export const REDIS_SCENARIOS: RedisScenario[] = [
  scenario(
    'cache-aside',
    'Cache-aside: kesh qanday qiziydi',
    'Bo‘sh keshdan boshlab hit ratio o‘sishi.',
    {},
    [],
    [
      [0, 'Ilova avval Redis’dan so‘raydi. Kesh bo‘sh — har so‘rov “miss”, DB’ga boradi (sekin, ~200ms) va javob Redis’ga TTL bilan yoziladi.'],
      [5, 'Ommabop kalitlar (chapdagi kataklar) tez keshga tushadi. Trafik Zipf taqsimotida: oz sonli kalitlar ko‘p so‘raladi.'],
      [15, 'Hit ratio ~75% atrofida barqarorlashdi: keshda 200 kalitdan 80 tasi sig‘adi, lekin aynan eng ko‘p so‘raladiganlari.'],
      [30, 'Kataklar rangi — TTL qolgan vaqt. Muddati tugagan kalit o‘chadi va keyingi so‘rov yana DB’ga boradi.'],
    ],
  ),
  scenario(
    'eviction-policies',
    'Eviction: LRU, LFU va random',
    'Kesh kichik — qaysi kalit o‘chirilishi muhim.',
    { maxKeys: 30, policy: 'allkeys-random', ttlMs: null },
    [
      [20, { type: 'setConfig', patch: { policy: 'allkeys-lru' } }],
      [40, { type: 'setConfig', patch: { policy: 'allkeys-lfu' } }],
    ],
    [
      [0, 'maxmemory atigi 30 kalit. To‘lganda Redis 5 ta tasodifiy kalitni tanlab (maxmemory-samples), siyosat bo‘yicha bittasini o‘chiradi.'],
      [3, 'allkeys-random: ommabop kalit ham tasodifan o‘chib ketadi — hit ratio past.'],
      [20, 'allkeys-lru: eng uzoq vaqt ishlatilmaganini o‘chiradi. Issiq kalitlar keshda qoladi — hit ratio oshdi.'],
      [40, 'allkeys-lfu: eng kam ishlatilganini o‘chiradi. Barqaror “issiq” kalitlar bo‘lganda LRU’dan ham yaxshi.'],
    ],
    'o‘rta',
  ),
  scenario(
    'noeviction',
    'noeviction: xotira to‘lsa OOM',
    'Siyosat noeviction bo‘lsa, yangi yozuvlar rad etiladi.',
    { maxKeys: 40, policy: 'noeviction', ttlMs: null },
    [[20, { type: 'setConfig', patch: { policy: 'allkeys-lru' } }]],
    [
      [0, 'Siyosat “noeviction”: xotira to‘lgach Redis yozishni rad etadi (OOM xatosi), hech narsani o‘chirmaydi.'],
      [8, 'Kesh to‘ldi. Unga birinchi bo‘lib tushgan kalitlar qoldi — ular ommabop bo‘lmasligi ham mumkin. Qolgan barcha miss’lar DB’ga.'],
      [20, 'Siyosat allkeys-lru’ga o‘zgartirildi — kesh endi foydali kalitlar bilan yangilanadi.'],
    ],
  ),
  scenario(
    'stampede',
    'FLUSHALL va cache stampede',
    'Kesh birdan bo‘shasa, DB bosim ostida qoladi.',
    { dbCapacity: 80 },
    [[20, { type: 'flushAll' }]],
    [
      [0, 'Kesh qizigan, DB yengil yuklamada (sig‘imi 80 so‘rov/s).'],
      [20, 'FLUSHALL! Kesh bo‘sh — barcha so‘rovlar bir vaqtda DB’ga boradi. Bir kalit uchun ham o‘nlab parallel so‘rov ketadi (stampede).'],
      [22, 'DB sig‘imidan oshib ketdi: navbat o‘sdi, kechikish keskin oshdi. Real tizimda bu DB’ni yiqitishi mumkin.'],
      [30, 'Kesh asta-sekin qayta qizimoqda. Himoya usullari: so‘rovlarni birlashtirish (single-flight), lock, oldindan isitish.'],
    ],
    'murakkab',
  ),
  scenario(
    'synchronized-ttl',
    'Bir vaqtda tugaydigan TTL',
    'Hamma kalit bir paytda o‘chsa — davriy DB portlashlari.',
    { ttlMs: 15_000, ttlJitter: 0, requestRate: 150 },
    [
      [0, { type: 'warmup' }],
      [40, { type: 'setConfig', patch: { ttlJitter: 0.5 } }],
    ],
    [
      [0, 'Deploy’dan keyin kesh oldindan isitildi: 80 kalit bir vaqtda, bir xil TTL (15s) bilan yozildi.'],
      [15, '15-soniyada ularning hammasi birdan tugadi → miss’lar va DB so‘rovlari keskin oshdi.'],
      [40, 'Yechim: TTL’ga tasodifiy farq (jitter ±50%). Endi kalitlar turli vaqtda tugaydi — DB yuklamasi tekislanadi.'],
    ],
    'o‘rta',
  ),
  scenario(
    'hot-key',
    'Hot key',
    'Bitta kalitga to‘satdan juda ko‘p so‘rov.',
    { ttlMs: 5000, ttlJitter: 0 },
    [[10, { type: 'hotKey', key: 150, seconds: 20 }]],
    [
      [0, 'Odatiy trafik.'],
      [10, 'Kalit #150 (odatda kam so‘raladigan) to‘satdan “issiq” bo‘ldi — masalan, aksiya mahsuloti. U keshda bor ekan, Redis bemalol ko‘taradi.'],
      [15, 'Lekin uning TTL’i tugagan har safar o‘nlab so‘rov bir vaqtda DB’ga boradi. Hot key’lar uchun TTL’ni uzaytirish yoki fon yangilash kerak.'],
    ],
    'o‘rta',
  ),
]
