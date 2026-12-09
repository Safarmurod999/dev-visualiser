import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { DEFAULT_RATE_LIMITER_CONFIG, lane, traffic, type LaneConfig, type RateLimiterConfig, type RateLimiterInput, type TrafficConfig } from './model'

export type RateLimiterScenario = Scenario<RateLimiterConfig, RateLimiterInput>

const t = (sec: number) => Math.round(sec * 20)

function scenario(
  id: string,
  title: string,
  summary: string,
  tr: Partial<TrafficConfig>,
  lanes: Partial<LaneConfig>[],
  script: [number, RateLimiterInput][],
  narrative: [number, string][],
  level: RateLimiterScenario['level'] = 'o‘rta',
): RateLimiterScenario {
  const config: RateLimiterConfig = { ...structuredClone(DEFAULT_RATE_LIMITER_CONFIG), traffic: traffic(tr), lanes: lanes.map((l) => lane(l)) }
  return {
    format: SCENARIO_FORMAT,
    model: 'rate-limiter',
    id,
    title,
    summary,
    level,
    seed: id,
    config,
    script: script.map(([sec, input]) => ({ tick: t(sec), input, scripted: true })),
    narrative: narrative.map(([sec, text]) => ({ tick: t(sec), text })),
  }
}

export const RATE_LIMITER_SCENARIOS: RateLimiterScenario[] = [
  scenario(
    'window-boundary',
    'Oyna chegarasidagi portlash',
    'Fixed window oyna chegarasida limitdan 2 baravar ko‘p o‘tkazadi.',
    { rate: 1 },
    [{ algo: 'fixed-window' }, { algo: 'sliding-log' }, { algo: 'sliding-counter' }],
    [
      [2.8, { type: 'burst', count: 10, spreadMs: 150 }],
      [3.0, { type: 'burst', count: 10, spreadMs: 150 }],
      [7.8, { type: 'burst', count: 10, spreadMs: 150 }],
      [8.0, { type: 'burst', count: 10, spreadMs: 150 }],
    ],
    [
      [0, 'Limit: **10 so‘rov / 1 s**. Bir xil so‘rovlar oqimi uch algoritmga bir vaqtda beriladi. Vaqt chizig‘idagi uzuq chiziqlar — fixed window oyna chegaralari.'],
      [2.8, 'Oyna oxirida 10 ta so‘rov keldi, 3.0-soniyada — yana 10 ta. Fixed window uchun bular **ikki xil oyna**: hisoblagich 3.0 da nolga tushadi.'],
      [3.5, 'Natija: fixed window 300 ms ichida ~20 ta so‘rov o‘tkazdi — limitdan **2 baravar** ko‘p. “Istalgan oynada eng ko‘p” ko‘rsatkichiga qarang. Sliding log aniq 10 ta, sliding counter esa ~11–13 (taxminiy, lekin xotirasi kam).'],
      [8.5, 'Takror: har oyna chegarasida xuddi shu holat. Hujumchi oyna chegarasini bilsa, limitni ikki baravar chetlab o‘tadi.'],
      [11, 'Xulosa: **fixed window** sodda va arzon, lekin chegarada 2× portlashga yo‘l qo‘yadi. **Sliding log** aniq, ammo har so‘rov vaqtini saqlaydi (xotira). **Sliding counter** — ikki hisoblagich bilan yaxshi taxmin, amalda eng ko‘p ishlatiladi.'],
    ],
    'boshlang‘ich',
  ),
  scenario(
    'token-burst',
    'Token bucket portlashga ruxsat beradi',
    'Jim turgandan keyin token bucket to‘plangan tokenlarni darhol beradi.',
    { rate: 1 },
    [{ algo: 'token-bucket', capacity: 10 }, { algo: 'leaky-bucket', capacity: 10 }, { algo: 'fixed-window' }],
    [
      [3, { type: 'burst', count: 15, spreadMs: 100 }],
      [8, { type: 'setTraffic', patch: { rate: 20 } }],
      [16, { type: 'setTraffic', patch: { rate: 1 } }],
    ],
    [
      [0, 'Trafik kam (1 r/s). Token bucket’da tokenlar sig‘imgacha (10) to‘lib turadi. Leaky bucket — 10 o‘rinli navbat, undan har 100 ms da bitta so‘rov chiqadi.'],
      [3, '100 ms ichida 15 ta so‘rov. **Token bucket** 10 tasini darhol o‘tkazdi (to‘plangan tokenlar), 5 tasini rad etdi. **Leaky bucket** 1 tasini o‘tkazdi, 10 tasini navbatga qo‘ydi (qolgani rad etildi) va navbatni har 100 ms da bittadan chiqaradi — kechikish evaziga.'],
      [8, 'Endi doimiy 20 r/s — limitdan 2 baravar ko‘p. Uchala algoritm ham uzoq muddatda ~10 r/s o‘tkazadi; farq portlashga munosabatda. E’tibor bering: token bucket istalgan 1 s oynada ~20 gacha o‘tkazishi mumkin (10 token zaxira + 10 to‘lish).'],
      [16, 'Trafik tushdi: token bucket yana tokenlar yig‘adi, keyingi portlashga tayyor. Xulosa: token bucket **o‘rtacha tezlikni** cheklaydi va qisqa portlashga ruxsat beradi (API’lar uchun qulay).'],
    ],
    'boshlang‘ich',
  ),
  scenario(
    'leaky-smooth',
    'Leaky bucket tekis chiqish beradi',
    'To‘lqinli trafikni leaky bucket bir tekis oqimga aylantiradi.',
    { rate: 25, pattern: 'onoff', onMs: 1000, offMs: 2000 },
    [{ algo: 'leaky-bucket', capacity: 20 }, { algo: 'token-bucket', capacity: 10 }, { algo: 'fixed-window' }],
    [],
    [
      [0, 'Trafik **to‘lqinli**: 1 soniya 25 r/s, keyin 2 soniya jim. O‘rtacha ~8 r/s — limitdan (10 r/s) kam, lekin cho‘qqilarda 2.5 baravar ko‘p.'],
      [4, 'Vaqt chizig‘iga qarang: **leaky bucket** cho‘qqini navbatga oladi va har 100 ms da bittadan chiqaradi — pastdagi xizmatga yuk tekis. Narxi: navbatdagi so‘rovlar kutadi (“kechikish” grafigi).'],
      [8, '**Token bucket** va **fixed window** cho‘qqining boshini darhol o‘tkazadi, qolganini rad etadi: chiqish ham to‘lqinli, rad etilganlar ko‘proq.'],
      [14, 'Xulosa: leaky bucket — “shaper” (chiqishni tekislaydi, masalan nginx `limit_req` burst bilan), token bucket — “policer” (portlashni ruxsat etadi, ortiqchasini kesadi).'],
    ],
  ),
  scenario(
    'per-client',
    'Har klientga alohida limit',
    'Umumiy limitda bitta shovqinli klient hammani bo‘g‘adi.',
    { rate: 20, clients: 4, hotShare: 0.7 },
    [
      { algo: 'token-bucket', limit: 10, capacity: 10, keyBy: 'global' },
      { algo: 'token-bucket', limit: 4, capacity: 4, keyBy: 'client' },
    ],
    [],
    [
      [0, '4 ta klient: **0-klient** trafikning 70% ini yuboradi (~14 r/s), qolganlari ~2 r/s dan. Yuqori yo‘lak — bitta umumiy limit (10 r/s), pastki — har klientga 4 r/s.'],
      [5, 'Umumiy limitda kvota “birinchi kelganga” beriladi: 0-klient hammaning kvotasini yeydi va **kichik klientlar ham rad etilmoqda** — garchi ular hech narsani buzmagan bo‘lsa ham.'],
      [10, 'Har klientga alohida kalit: faqat 0-klient cheklanadi, qolganlar 100% o‘tadi. Klientlar bo‘yicha jadvalni solishtiring.'],
      [16, 'Amalda kalit: API kaliti, foydalanuvchi ID yoki IP. Ko‘pincha ikkalasi birga: har klientga limit + umumiy himoya limiti.'],
    ],
  ),
  scenario(
    'distributed',
    'Taqsimlangan limit: lokal hisoblagich',
    '3 ta API instance: lokal hisoblagichlar limitni bir necha baravar buzadi.',
    { rate: 30, instances: 3 },
    [
      { algo: 'sliding-counter', counter: 'shared' },
      { algo: 'sliding-counter', counter: 'local' },
      { algo: 'sliding-counter', counter: 'split' },
    ],
    [],
    [
      [0, 'Load balancer so‘rovlarni 3 ta API instance’ga tasodifiy taqsimlaydi. Limit: **10 r/s** jami. Trafik 30 r/s.'],
      [4, '**Umumiy hisoblagich** (Redis’dagi `INCR` kabi): hamma instance bitta sonni ko‘radi — jami ~10 r/s o‘tadi.'],
      [8, '**Lokal hisoblagich**: har instance “10 r/s” ni o‘zi hisoblaydi va ~10 tadan o‘tkazadi — jami **~25 r/s**, limitdan 2.5 baravar ko‘p (eng yomon holatda 3 baravar).'],
      [12, '**Bo‘lingan limit** (10 / 3 ≈ 3.3 har instance’ga): jami deyarli to‘g‘ri, lekin trafik notekis taqsimlansa adolatsiz — bir instance band, boshqasi bo‘sh. Instance qo‘shilsa, limitni qayta bo‘lish kerak.'],
      [18, 'Xulosa: aniq taqsimlangan limit uchun umumiy holat kerak (Redis + Lua, atomik). Narxi — har so‘rovga tarmoq chaqiruvi; shuning uchun ba’zan lokal + davriy sinxronlash ishlatiladi.'],
    ],
    'murakkab',
  ),
]
