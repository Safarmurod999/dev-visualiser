import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { backend, DEFAULT_LB_CONFIG, type LbConfig, type LbInput } from './model'

export type LbScenario = Scenario<LbConfig, LbInput>

const t = (sec: number) => Math.round(sec * 10)

function scenario(
  id: string,
  title: string,
  summary: string,
  patch: Partial<LbConfig>,
  script: [number, LbInput][],
  narrative: [number, string][],
  level: LbScenario['level'] = 'boshlang‘ich',
): LbScenario {
  return {
    format: SCENARIO_FORMAT,
    model: 'load-balancer',
    id,
    title,
    summary,
    level,
    seed: id,
    config: { ...structuredClone(DEFAULT_LB_CONFIG), ...structuredClone(patch) },
    script: script.map(([sec, input]) => ({ tick: t(sec), input, scripted: true })),
    narrative: narrative.map(([sec, text]) => ({ tick: t(sec), text })),
  }
}

export const LB_SCENARIOS: LbScenario[] = [
  scenario(
    'rr-vs-least-conn',
    'Round-robin va least_conn',
    'Bitta backend sekin: navbat bilan taqsimlash va eng kam ulanish farqi.',
    { maxFails: 0 },
    [
      [3, { type: 'setBackend', index: 2, patch: { slowdown: 5 } }],
      [20, { type: 'setConfig', patch: { algorithm: 'least-conn' } }],
    ],
    [
      [0, 'Nginx so‘rovlarni 4 ta backend’ga **round-robin** bilan beradi: navbat bilan, har biriga teng ulush. Passive health check o‘chiq (`max_fails=0`), shunda faqat algoritm farqi ko‘rinadi.'],
      [3, 'web-3 5 baravar sekinlashdi (masalan, GC pauza yoki sekin disk). Round-robin buni bilmaydi va unga hamon 25% so‘rov yuboradi: web-3 navbati o‘sadi, p99 kechikish ko‘tariladi.'],
      [20, 'Algoritm **least_conn** ga o‘zgardi: so‘rov eng kam faol ulanishi bor serverga ketadi. Sekin server ulanishlari tugamagani uchun kamroq so‘rov oladi va p99 tushadi.'],
      [35, 'Xulosa: backend’lar har xil tezlikda bo‘lsa, least_conn (yoki random two choices) round-robin’dan ancha barqaror.'],
    ],
  ),
  scenario(
    'hung-backend',
    'Server osilib qoldi: health check',
    'Javob bermayotgan server, max_fails/fail_timeout va active health check.',
    { maxFails: 3, failTimeoutMs: 8000 },
    [
      [4, { type: 'setBackend', index: 1, patch: { slowdown: 1000 } }],
      [28, { type: 'setConfig', patch: { activeHealthCheck: true } }],
      [42, { type: 'setBackend', index: 1, patch: { slowdown: 1 } }],
    ],
    [
      [0, 'Hamma server sog‘. Passive health check sozlamasi: `max_fails=3 fail_timeout=8s` — 8 soniya ichida 3 ta xato bo‘lsa, server 8 soniyaga chiqariladi.'],
      [4, 'web-2 osilib qoldi: ulanishni qabul qiladi, lekin javob bermaydi. Unga ketgan so‘rovlar 1 soniyadan keyin **504** bilan tugaydi.'],
      [6, 'Uchta timeout’dan keyin Nginx web-2 ni chiqardi. Lekin 8 soniyadan keyin yana sinab ko‘radi — va yana 504’lar. Grafikdagi xatolar to‘lqini shundan.'],
      [28, '**Active health check** yoqildi: Nginx har 2 soniyada o‘zi tekshiradi. web-2 javob bermagani uchun foydalanuvchi so‘rovlari unga umuman yuborilmaydi.'],
      [42, 'web-2 tuzaldi. Keyingi tekshiruvda u sog‘ deb topiladi va trafik qaytadi.'],
    ],
    'o‘rta',
  ),
  scenario(
    'crash-and-slow-start',
    'Server yiqilishi va slow start',
    'Yiqilgan server, proxy_next_upstream va qaytgan serverni asta-sekin yuklash.',
    { algorithm: 'least-conn', activeHealthCheck: true, slowStartMs: 15_000, maxFails: 1 },
    [
      [5, { type: 'crash', index: 0 }],
      [20, { type: 'recover', index: 0 }],
    ],
    [
      [0, 'least_conn, active health check va `slow_start=15s` yoqilgan.'],
      [5, 'web-1 yiqildi. Bajarilayotgan so‘rovlari yo‘qoldi (502). Yangi so‘rovlar unga ketsa “connection refused” bo‘ladi — Nginx darhol keyingi serverga yuboradi (`proxy_next_upstream error`), klient xatoni sezmaydi.'],
      [8, 'Health check web-1 ni chiqardi. Qolgan 3 server yukni bo‘lishdi.'],
      [20, 'web-1 qayta ishga tushdi. Slow start bo‘lmasa, least_conn unga birdan juda ko‘p so‘rov yuborardi (ulanishlari 0). Endi uning og‘irligi 15 soniya davomida 0 dan to‘liqgacha oshadi.'],
      [38, 'web-1 to‘liq yukni oldi. Slow start “sovuq” serverni (bo‘sh kesh, JIT isimagan) birdan bosib qo‘ymaslik uchun kerak.'],
    ],
    'o‘rta',
  ),
  scenario(
    'ip-hash-hot-client',
    'ip_hash va issiq klient',
    'Sticky sessiya: bitta katta klient bitta serverni bosib qo‘yadi.',
    { algorithm: 'ip-hash', hotClientShare: 0.4, requestRate: 320, maxFails: 0, backends: ['web-1', 'web-2', 'web-3', 'web-4'].map((n) => backend(n, { concurrency: 6 })) },
    [[20, { type: 'setConfig', patch: { algorithm: 'least-conn' } }]],
    [
      [0, '**ip_hash**: klient IP’sidan xesh olinadi va u doim bitta serverga tushadi (sessiya o‘sha serverda saqlanganda qulay).'],
      [3, 'Lekin trafikning 40% bitta IP’dan keladi (masalan, katta kompaniyaning NAT’i yoki bot). Hammasi bitta serverga: u to‘lib, 504 qaytaradi, qolganlari esa bo‘sh turibdi.'],
      [20, 'least_conn’ga o‘tildi: yuk tekislandi. Sessiyani serverda emas, umumiy joyda (Redis) saqlash — sticky’siz ishlashning odatiy yo‘li.'],
    ],
    'o‘rta',
  ),
  scenario(
    'canary-weights',
    'Og‘irliklar bilan canary deploy',
    'Yangi versiyaga trafikning 10% i, xato ko‘paysa — qaytarish.',
    {
      algorithm: 'weighted',
      backends: [backend('v1-a', { weight: 3 }), backend('v1-b', { weight: 3 }), backend('v1-c', { weight: 3 }), backend('v2-canary', { weight: 1, errorRate: 0.3 })],
    },
    [[25, { type: 'setBackend', index: 3, patch: { weight: 0 } }]],
    [
      [0, 'Yangi versiya (v2-canary) `weight=1`, eskilari `weight=3`: canary trafikning 1/10 qismini oladi. Nginx “smooth weighted round-robin” bilan og‘irlikka mos taqsimlaydi.'],
      [5, 'Canary’ning 30% javobi 500. Umumiy xatolar ~3%: hamma foydalanuvchiga emas, faqat 10% ga ta’sir qildi.'],
      [25, 'Rollback: canary `weight=0` (nginx’da `down`). Xatolar to‘xtadi. Agar xato bo‘lmaganda, og‘irlikni asta-sekin oshirib, eski versiyani o‘chirgan bo‘lardik.'],
    ],
  ),
  scenario(
    'limit-req-burst',
    'limit_req: portlashni cheklash',
    'Leaky bucket: rate, burst va nodelay.',
    { requestRate: 180, rateLimit: { enabled: true, rate: 200, burst: 40, nodelay: false, key: 'global' } },
    [
      [8, { type: 'burst', multiplier: 3, seconds: 4 }],
      [25, { type: 'setRateLimit', patch: { nodelay: true } }],
      [30, { type: 'burst', multiplier: 3, seconds: 4 }],
    ],
    [
      [0, '`limit_req rate=200r/s burst=40`: Nginx paqirdan doimiy 200 r/s tezlikda o‘tkazadi. Trafik 180 r/s — hammasi o‘tadi.'],
      [8, 'Trafik 3 baravar oshdi (540 r/s). Ortiqcha so‘rovlar 40 tagacha navbatda **kutadi** (kechikish o‘sadi), undan oshganlari darhol **503** oladi.'],
      [25, '`nodelay` yoqildi: burst ichidagi so‘rovlar kutmasdan o‘tadi, faqat limitdan oshganlari 503. Kechikish o‘smaydi, lekin backend’ga birdan ko‘proq yuk tushadi.'],
      [30, 'Yana portlash: endi p99 kechikish deyarli o‘zgarmadi, 503’lar soni esa taxminan o‘sha.'],
    ],
    'o‘rta',
  ),
  scenario(
    'overload',
    'Hamma backend band: navbat va timeout',
    'Sig‘imdan ko‘p trafik va yangi server qo‘shish.',
    {
      requestRate: 260,
      backends: ['web-1', 'web-2', 'web-3'].map((n) => backend(n, { concurrency: 6, queueLimit: 150 })),
      maxFails: 0,
    },
    [
      [8, { type: 'burst', multiplier: 2.2, seconds: 30 }],
      [22, { type: 'addBackend' }],
      [24, { type: 'addBackend' }],
    ],
    [
      [0, '3 ta backend, har birida 6 ta worker (sig‘im ~370 r/s). Trafik 260 r/s — yuk yuqori, lekin hali yetadi.'],
      [8, 'Trafik 2.2 baravar oshdi. Worker’lar band, so‘rovlar backend navbatida kutadi. Kutish 1 soniyadan oshsa — **504**, navbat to‘lsa — keyingi serverga, hammasi to‘la bo‘lsa — 502.'],
      [12, 'Muhim: 504 olgan so‘rovlarni backend baribir bajaradi (Nginx kutishni to‘xtatdi, lekin ish to‘xtamadi) — sig‘im behuda ketadi.'],
      [22, 'Ikkita yangi server qo‘shildi (masshtablash). Navbatlar tez tarqaladi, 504’lar to‘xtaydi.'],
    ],
    'o‘rta',
  ),
]
