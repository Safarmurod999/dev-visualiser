import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { node0, replicationConfig, type NodeConfig, type ReplicationConfig, type ReplicationInput } from './model'

export type ReplicationScenario = Scenario<ReplicationConfig, ReplicationInput>

const t = (sec: number) => Math.round(sec * 20)

function scenario(
  id: string,
  title: string,
  summary: string,
  config: Partial<ReplicationConfig>,
  nodes: Partial<NodeConfig>[],
  script: [number, ReplicationInput][],
  narrative: [number, string][],
  level: ReplicationScenario['level'] = 'o‘rta',
): ReplicationScenario {
  return {
    format: SCENARIO_FORMAT,
    model: 'replication',
    id,
    title,
    summary,
    level,
    seed: id,
    config: replicationConfig({ ...config, nodes: nodes.map((n) => node0(n)) }),
    script: script.map(([sec, input]) => ({ tick: t(sec), input, scripted: true })),
    narrative: narrative.map(([sec, text]) => ({ tick: t(sec), text })),
  }
}

export const REPLICATION_SCENARIOS: ReplicationScenario[] = [
  scenario(
    'async-stale-read',
    'Async: eskirgan o‘qish',
    'Klient yozadi va darhol followerdan o‘qiydi — o‘z yozuvini ko‘rmaydi.',
    { mode: 'async', readPolicy: 'follower', readDelayMs: 100 },
    [{ delayMs: 10 }, { delayMs: 40 }, { delayMs: 150 }],
    [[10, { type: 'setReadPolicy', policy: 'ryw' }]],
    [
      [0, 'Lider **n1** yozuvni o‘zida saqlab, darhol tasdiqlaydi (**async**). WAL followerlarga 40–150 ms da yetib boradi. Klient yozgach **100 ms** o‘tib o‘sha qiymatni tasodifiy **followerdan** o‘qiydi.'],
      [3, '“Eskirgan o‘qish” ko‘rsatkichiga qarang: taxminan yarim o‘qish eski qiymatni qaytaryapti — n2 (40 ms) ulguradi, n3 (150 ms) esa hali yozuvni olmagan. Bu **read-your-writes** buzilishi: foydalanuvchi profilini saqlab, sahifani yangilaganda eski ma’lumotni ko‘radi.'],
      [10, 'Endi **read-your-writes**: klient o‘z yozuvining LSN’ini eslab qoladi va faqat shu LSN’ni qo‘llagan followerdan o‘qiydi, aks holda liderdan. Eskirgan o‘qishlar nolga tushadi, o‘qishlarning bir qismi liderga ketadi.'],
      [16, 'Xulosa: async replikatsiyada followerlar **eventually consistent**. Yechimlar: yozgandan keyin bir muddat liderdan o‘qish, LSN/“session token” bo‘yicha o‘qish (PostgreSQL: `pg_last_wal_replay_lsn()`), yoki sinxron replikatsiya.'],
    ],
    'boshlang‘ich',
  ),
  scenario(
    'sync-latency',
    'Sync: yozish sekinlashadi',
    'Uzoq regiondagi sync standby har bir commit’ga to‘liq aylanish vaqtini qo‘shadi; kvorum buni yumshatadi.',
    { mode: 'async' },
    [{ delayMs: 10 }, { delayMs: 20 }, { delayMs: 120 }],
    [
      [8, { type: 'setMode', mode: 'sync', syncStandby: 2 }],
      [18, { type: 'setMode', mode: 'quorum', quorum: 1 }],
    ],
    [
      [0, '**Async** rejim: yozish kechikishi ~2 ms (faqat lokal fsync). n2 yaqin (20 ms), n3 boshqa regionda (120 ms).'],
      [8, '**Sync**, standby = **n3** (`synchronous_standby_names = n3`). Endi har commit n3 WAL’ni diskka yozib javob qaytarishini kutadi: 120 ms borish + 120 ms qaytish. yozish kechikishi ~250–300 ms ga sakraydi, lekin endi tasdiqlangan yozuv **ikkita** tugunda bor.'],
      [18, '**Kvorum ANY 1** (`ANY 1 (n2, n3)`): istalgan bitta follower tasdiqlashi yetarli — eng tezi n2 javob beradi. Kechikish ~60 ms ga tushadi, kafolat esa o‘sha: har tasdiqlangan yozuv kamida ikki nusxada.'],
      [24, 'Xulosa: sinxron replikatsiyaning narxi — **eng sekin talab qilingan replika**gacha bo‘lgan aylanish vaqti. Kvorum (k dan n) eng tez k tasini kutadi.'],
    ],
  ),
  scenario(
    'sync-blocked',
    'Sync standby o‘lsa — yozish to‘xtaydi',
    'Yagona sync standby ishdan chiqsa, lider barcha commit’larni kutib qoladi.',
    { mode: 'sync', syncStandby: 1, writeTimeoutMs: 3000 },
    [{ delayMs: 10 }, { delayMs: 15 }, { delayMs: 25 }],
    [
      [6, { type: 'crash', node: 1 }],
      [14, { type: 'setMode', mode: 'quorum', quorum: 1 }],
      [20, { type: 'recover', node: 1 }],
    ],
    [
      [0, '**Sync** rejim, standby = **n2**. Har commit n2 tasdig‘ini kutadi (~50 ms).'],
      [6, '**n2 ishdan chiqdi.** Lider ishlayapti, n3 ham ishlayapti — lekin `synchronous_standby_names = n2` bo‘lgani uchun hech bir commit tasdiqlanmaydi. Klientlar 3 s kutib, timeout xatosini oladi.'],
      [9, 'Bu PostgreSQL’dagi haqiqiy holat: sync rejimda yagona standby o‘lsa, yozish **to‘liq to‘xtaydi**. Mavjudlik (availability) evaziga mustahkamlik (durability) tanlangan.'],
      [14, 'Yechim: **kvorum ANY 1** (n2 yoki n3). n3 tasdiqlaydi va yozish darhol tiklanadi — kutib turgan commit’lar ham tasdiqlanadi.'],
      [20, 'n2 qaytdi va WAL’ni yetib oldi. Amalda bitta sync standby o‘rniga `ANY 1 (…)` yoki Patroni’ning synchronous_mode’i ishlatiladi.'],
    ],
  ),
  scenario(
    'leader-crash-async',
    'Lider o‘ldi: async yozuvlar yo‘qoladi',
    'Async rejimda lider tasdiqlagan, lekin followerga yetmagan yozuvlar failover’da yo‘qoladi; sync’da yo‘qolmaydi.',
    { mode: 'async', writeRate: 30, failoverAfterMs: 2000 },
    [{ delayMs: 10 }, { delayMs: 250 }, { delayMs: 400 }],
    [
      [8, { type: 'crash', node: 0 }],
      [14, { type: 'recover', node: 0 }],
      [18, { type: 'setMode', mode: 'quorum', quorum: 1 }],
      [26, { type: 'crash', node: 1 }],
    ],
    [
      [0, '**Async**, followerlar uzoqda (250 va 400 ms). Lider yozuvni darhol tasdiqlaydi — klient “saqlandi” deb hisoblaydi, garchi yozuv hali faqat bitta tugunda bo‘lsa ham.'],
      [8, '**Lider n1 o‘ldi.** Uning WAL’ining oxirgi ~250 ms qismi hech bir followerga yetib bormagan.'],
      [10, 'Monitor 2 s kutdi va **eng ko‘p WAL olgan** followerni (n2) ko‘tardi. n1 da qolgan tasdiqlangan yozuvlar — **yo‘qolgan yozuvlar** (qizil ko‘rsatkich). Klientga “OK” deyilgan, lekin ma’lumot yo‘q.'],
      [14, 'n1 qaytdi: unda yangi liderda yo‘q yozuvlar bor. **pg_rewind** ularni kesadi va n1 follower bo‘ladi.'],
      [18, 'Endi **kvorum ANY 1**: har commit kamida bitta followerda ham diskka yozilganini kutadi (odatda eng yaqini — n1).'],
      [26, '**Lider n2 ham o‘ldi** — bu safar kvorum rejimida. Failover eng ko‘p WAL olgan n1 ni ko‘taradi va **birorta ham tasdiqlangan yozuv yo‘qolmaydi**: yo‘qolganlar soni o‘zgarmadi. (Endi yagona tirik follower — uzoqdagi n3, shuning uchun commit’lar sekinlashdi.)'],
      [30, 'Xulosa: async — tezroq, lekin failover’da **RPO > 0** (oxirgi yozuvlar yo‘qolishi mumkin). Sync/kvorum — har commit’ga aylanish vaqti qo‘shiladi, lekin **RPO = 0**.'],
    ],
  ),
  scenario(
    'split-brain',
    'Split-brain va fencing',
    'Tarmoqdan ajralgan eski lider yozuvlarni qabul qilishda davom etadi; fencing buni oldini oladi.',
    { mode: 'async', fencing: false, staleClients: 2, failoverAfterMs: 2000 },
    [{ delayMs: 10 }, { delayMs: 15 }, { delayMs: 25 }],
    [
      [6, { type: 'partition', node: 0 }],
      [16, { type: 'heal', node: 0 }],
      [20, { type: 'setFailover', fencing: true }],
      [22, { type: 'partition', node: 1 }],
      [30, { type: 'heal', node: 1 }],
      [30, { type: 'recover', node: 1 }],
    ],
    [
      [0, 'Fencing **o‘chirilgan**. 6 klientdan 2 tasi (k0, k1) lider manzilini keshlagan va lider bilan bir zonada.'],
      [6, '**n1 tarmoqdan ajraldi**: monitor va followerlar uni ko‘rmaydi, lekin n1 o‘zi ishlayapti va k0, k1 unga yozishda davom etyapti.'],
      [8, 'Monitor failover qildi: **n2 yangi lider** (term 2). Endi **ikkita lider**: n1 (term 1) va n2 (term 2) — **SPLIT-BRAIN**. Ikkalasi ham yozuvlarni tasdiqlaydi.'],
      [16, 'Tarmoq tiklandi. n1 yuqoriroq term’ni ko‘rib liderlikdan tushdi, rewind uning bo‘linish paytidagi barcha yozuvlarini **kesdi** — ular klientlarga tasdiqlangan edi, endi yo‘q.'],
      [20, 'Endi **fencing yoqildi** (STONITH: eski liderni majburan o‘chirish yoki uning disk/IP’ini olib qo‘yish).'],
      [22, 'n2 tarmoqdan ajraldi. Failover’da monitor avval **n2 ni o‘chiradi**, keyin yangi liderni ko‘taradi — ikkinchi lider yo‘q, split-brain yozuvlari soni o‘smaydi.'],
      [25, 'Lekin bo‘linishdan failover’gacha bo‘lgan 2 s ichida n2 tasdiqlagan async yozuvlar baribir yo‘qoldi: fencing **ikkita lider** muammosini hal qiladi, **RPO = 0** ni esa faqat sync/kvorum beradi.'],
      [30, 'n2 qayta yoqildi va follower sifatida ulandi. Xulosa: failover har doim **fencing** bilan birga bo‘lishi kerak (Patroni: DCS lock + watchdog; bulutda — eski instance’ni to‘xtatish).'],
    ],
    'murakkab',
  ),
  scenario(
    'analytics-lag',
    'Og‘ir analitik so‘rov followerni ortda qoldiradi',
    'Followerdagi uzun so‘rov WAL qo‘llashni to‘xtatadi: replikatsiya lag o‘sadi, o‘qishlar eskiradi.',
    { mode: 'async', readPolicy: 'follower', readDelayMs: 200 },
    [{ delayMs: 10 }, { delayMs: 15 }, { delayMs: 25 }],
    [
      [5, { type: 'analytics', node: 1, ms: 10_000 }],
      [10, { type: 'setReadPolicy', policy: 'ryw' }],
    ],
    [
      [0, 'Followerlar yaqin, lag ~20 ms. O‘qishlar followerlardan, yozuvdan 200 ms keyin — deyarli hammasi yangi qiymatni ko‘radi.'],
      [5, '**n2 da og‘ir analitik so‘rov** boshlandi. U o‘qiyotgan qatorlarni WAL o‘zgartirmoqchi — PostgreSQL ziddiyatni oldini olish uchun qo‘llashni **kutadi** (`max_standby_streaming_delay`). n2 WAL’ni qabul qiladi, lekin qo‘llamaydi.'],
      [7, '“Replikatsiya lag” grafigida n2 chizig‘i soniyalab o‘smoqda. n2 dan o‘qiganlarning hammasi eski ma’lumotni ko‘radi — eskirgan o‘qishlar ~50%.'],
      [10, '**Read-your-writes** yoqildi: router n2 ning qo‘llangan LSN’i eskiligini ko‘rib, o‘qishlarni n3 ga yuboradi. Eskirgan o‘qishlar yo‘qoladi.'],
      [15, 'So‘rov tugadi — n2 to‘plangan WAL’ni tez qo‘llab, yetib oldi. Amalda: analitikani alohida replikaga ajratish, `hot_standby_feedback`, yoki lag’ga qarab routing.'],
    ],
  ),
]
