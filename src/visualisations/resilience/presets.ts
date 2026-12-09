import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { breaker, DEFAULT_RESILIENCE_CONFIG, policy, type CallPolicy, type ResilienceConfig, type ResilienceInput } from './model'

export type ResilienceScenario = Scenario<ResilienceConfig, ResilienceInput>

const t = (sec: number) => Math.round(sec * 50)

function scenario(
  id: string,
  title: string,
  summary: string,
  policies: Partial<Record<'AB' | 'BC', Partial<CallPolicy>>>,
  script: [number, ResilienceInput][],
  narrative: [number, string][],
  level: ResilienceScenario['level'] = 'o‘rta',
  tweak?: (c: ResilienceConfig) => void,
): ResilienceScenario {
  const config = structuredClone(DEFAULT_RESILIENCE_CONFIG)
  tweak?.(config)
  if (policies.AB) config.policies.AB = policy({ ...config.policies.AB, ...policies.AB })
  if (policies.BC) config.policies.BC = policy({ ...config.policies.BC, ...policies.BC })
  return {
    format: SCENARIO_FORMAT,
    model: 'resilience',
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

export const RESILIENCE_SCENARIOS: ResilienceScenario[] = [
  scenario(
    'retry-amplifies',
    'Retry: xato kamayadi, yuk oshadi',
    'Vaqtinchalik xatolarda retry yordam beradi, lekin pastdagi xizmatga yuk ko‘payadi.',
    { BC: { retries: 0, baseMs: 20 } },
    [
      [5, { type: 'setService', service: 'C', patch: { errorRate: 0.5 } }],
      [15, { type: 'setPolicy', edge: 'BC', patch: { retries: 3 } }],
    ],
    [
      [0, 'Foydalanuvchi → A (gateway) → B → C. Har xizmat pastdagisini **sinxron** chaqiradi: javob kelguncha worker band. Hozir hammasi sog‘.'],
      [5, 'C so‘rovlarning 50% ida xato qaytaryapti (vaqtinchalik nosozlik). B retry qilmaydi — foydalanuvchilarning yarmi xato oladi.'],
      [15, 'B→C ga **3 ta retry** yoqildi. Muvaffaqiyat ~94% ga chiqdi (1 − 0.5⁴). Lekin “C ga yuk” grafigiga qarang: C ga endi ~1.9 baravar ko‘p so‘rov tushyapti.'],
      [25, 'Xulosa: retry vaqtinchalik xatoni yashiradi, lekin har retry — pastdagi xizmatga qo‘shimcha yuk. Eng yomon holatda yuk 1 + retries baravar oshadi.'],
    ],
    'boshlang‘ich',
  ),
  scenario(
    'retry-storm',
    'Retry storm va kaskadli yiqilish',
    'Ikki qavatli retry va sekin C: hamma xizmat to‘lib qoladi.',
    { AB: { retries: 3 }, BC: { retries: 3 } },
    [
      [5, { type: 'setService', service: 'C', patch: { slowdown: 4 } }],
      [20, { type: 'setService', service: 'C', patch: { slowdown: 1 } }],
    ],
    [
      [0, 'A→B va B→C ikkalasida 3 tadan retry. Bitta foydalanuvchi so‘rovi eng yomon holatda C ga 4 × 4 = **16** ta urinish bo‘lib tushishi mumkin.'],
      [5, 'C 4 baravar sekinlashdi: sig‘imi ~67 r/s, trafik esa 100 r/s. Timeout’lar boshlandi va har biri retry bilan qaytadi.'],
      [9, 'B ning worker’lari C ni kutib (timeout + backoff) band bo‘lib qoldi, navbati to‘ldi. Endi A ham B ni kutib to‘ladi — **kaskadli yiqilish**. Faqat C sekin edi, lekin butun tizim ishlamayapti.'],
      [14, 'E’tibor bering: C to‘liq quvvatda ishlayapti, ammo foydalanuvchiga deyarli hech narsa yetmayapti. Ishlarning ko‘pi allaqachon voz kechilgan so‘rovlar uchun (behuda ish).'],
      [20, 'C tiklandi va to‘plangan navbatlar tarqaldi. Lekin 15 soniya davomida **butun tizim** ishlamadi. Yechimlar: retry faqat bitta qavatda, retry budget, qisqa timeout va circuit breaker (keyingi ssenariylar).'],
    ],
    'murakkab',
  ),
  scenario(
    'thundering-herd',
    'Thundering herd va jitter',
    'C yiqilganda bir vaqtda xato olgan so‘rovlar birga qaytib uradi.',
    { AB: { timeoutMs: 8000 }, BC: { retries: 5, baseMs: 250, maxMs: 4000, timeoutMs: 3000 } },
    [
      [3, { type: 'surge', multiplier: 3.5, seconds: 2 }],
      [5, { type: 'setService', service: 'C', patch: { down: true } }],
      [8, { type: 'setService', service: 'C', patch: { down: false } }],
      [18, { type: 'setPolicy', edge: 'BC', patch: { jitter: true } }],
      [23, { type: 'surge', multiplier: 3.5, seconds: 2 }],
      [25, { type: 'setService', service: 'C', patch: { down: true } }],
      [28, { type: 'setService', service: 'C', patch: { down: false } }],
    ],
    [
      [0, 'B→C: 5 ta retry, eksponensial backoff (250, 500, 1000, 2000 ms), **jitter yo‘q**. B da worker’lar ko‘p, shuning uchun u to‘lib qolmaydi.'],
      [3, 'Trafik portlashi: C ning navbatida ~150 ta so‘rov to‘plandi.'],
      [5, 'C yiqildi (masalan, xotira tugab). Navbatdagi **hamma** so‘rov bir lahzada xato oldi va bir xil jadval bilan qayta urinadi: 250 ms, 750 ms, 1.75 s, 3.75 s keyin — hammasi birga.'],
      [9, 'C qaytdi va to‘plangan to‘da bitta 20 ms ichida urildi: “C ga yuk” grafigidagi **cho‘qqi** (o‘rtacha emas, eng yuqori 20 ms). Bu **thundering herd**: yangi tiklangan xizmatni yana yiqitishi mumkin.'],
      [18, '**Full jitter** yoqildi: kutish vaqti [0, delay] oralig‘ida tasodifiy. Endi xuddi shu hodisani takrorlaymiz.'],
      [25, 'C yana yiqildi — navbat yana to‘la edi.'],
      [29, 'Cho‘qqini oldingisi bilan solishtiring: retry’lar vaqt bo‘ylab tarqaldi, eng yuqori yuk bir necha baravar past.'],
    ],
    'o‘rta',
    (c) => {
      c.userTimeoutMs = 10_000
      c.services.A.concurrency = 400
      c.services.B.concurrency = 300
      c.services.B.queueLimit = 400
      c.services.C.queueLimit = 300
    },
  ),
  scenario(
    'breaker-protects',
    'Circuit breaker C ni himoya qiladi',
    'Closed → Open → Half-open → Closed holatlari.',
    { BC: { timeoutMs: 500, breaker: breaker({ enabled: true, failureRate: 0.5, minCalls: 20, openMs: 4000, probes: 3 }) } },
    [
      [5, { type: 'setService', service: 'C', patch: { slowdown: 10 } }],
      [24, { type: 'setService', service: 'C', patch: { slowdown: 1 } }],
    ],
    [
      [0, 'B→C da circuit breaker: 5 soniyalik oynada kamida 20 ta chaqiruvdan 50% xato bo‘lsa — **Open**.'],
      [5, 'C 10 baravar sekinlashdi. Timeout’lar ko‘paydi va breaker **ochildi**: B endi C ni chaqirmaydi, darhol xato qaytaradi (fail fast). B ning worker’lari bo‘sh qoladi, C esa navbatini tugatib nafas oladi.'],
      [10, '4 soniyadan keyin **Half-open**: 3 ta sinov chaqiruvi. C hali sekin — sinov muvaffaqiyatsiz, breaker yana Open. Bu sikl C tiklanguncha davom etadi.'],
      [24, 'C tiklandi. Keyingi half-open’da sinovlar muvaffaqiyatli — breaker **yopildi**, trafik qaytdi.'],
    ],
  ),
  scenario(
    'long-timeout',
    'Juda uzun timeout: thread’lar tugaydi',
    'Osilib qolgan C va 10 soniyalik timeout B ni ham to‘xtatadi.',
    { BC: { timeoutMs: 10_000 } },
    [
      [5, { type: 'setService', service: 'C', patch: { slowdown: 1000 } }],
      [18, { type: 'setPolicy', edge: 'BC', patch: { timeoutMs: 300 } }],
      [30, { type: 'setPolicy', edge: 'BC', patch: { fallback: true } }],
    ],
    [
      [0, 'B→C timeout’i 10 soniya — “ehtiyot uchun” katta qo‘yilgan.'],
      [5, 'C osilib qoldi: ulanishni qabul qiladi, lekin javob bermaydi. B ning 32 ta worker’i bittadan C ni 10 soniya kutib qotib qoldi.'],
      [8, 'B ning navbati to‘ldi: A ning B ga so‘rovlari rad etilmoqda. Muammo C da, lekin B ham ishlamay qoldi — **resource exhaustion**.'],
      [18, 'Timeout 300 ms ga tushirildi. Eski 10 soniyalik chaqiruvlar tugagach B tiklanadi: endi u tez xato qaytaradi va worker’lar bo‘sh. Foydalanuvchilar hali xato oladi, lekin tez.'],
      [30, '**Fallback** yoqildi: C javob bermasa B zaxira javob qaytaradi (kesh yoki standart qiymat). Foydalanuvchi xato ko‘rmaydi.'],
    ],
  ),
  scenario(
    'fallback',
    'Fallback: foydalanuvchi xato ko‘rmaydi',
    'Breaker + fallback: C yiqilganda ham javob bor.',
    { BC: { timeoutMs: 500, fallback: true, breaker: breaker({ enabled: true }) } },
    [
      [5, { type: 'setService', service: 'C', patch: { down: true } }],
      [20, { type: 'setService', service: 'C', patch: { down: false } }],
    ],
    [
      [0, 'B→C da breaker va **fallback** yoqilgan: C ishlamasa B keshdagi yoki standart javobni qaytaradi (masalan, “tavsiyalar” bloki o‘rniga ommabop mahsulotlar).'],
      [5, 'C yiqildi. Foydalanuvchilar xato emas, **zaxira javob** olmoqda (javoblar grafigida “fallback”). Breaker ochilgani uchun C ni bekorga chaqirmaymiz va javob juda tez.'],
      [20, 'C qaytdi. Breaker half-open’da tekshirib yopiladi va to‘liq javoblar qaytadi.'],
      [28, 'Fallback har joyda mumkin emas (masalan, to‘lov). Lekin ikkinchi darajali funksiyalar uchun — eng yaxshi himoya.'],
    ],
    'boshlang‘ich',
  ),
]
