import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { raftConfig, TICK_MS, type RaftConfig, type RaftInput } from './model'

export type RaftScenario = Scenario<RaftConfig, RaftInput>

const t = (sec: number) => Math.round((sec * 1000) / TICK_MS)

function scenario(
  id: string,
  title: string,
  summary: string,
  config: Partial<RaftConfig>,
  script: [number, RaftInput][],
  narrative: [number, string][],
  level: RaftScenario['level'] = 'o‘rta',
): RaftScenario {
  return {
    format: SCENARIO_FORMAT,
    model: 'raft',
    id,
    title,
    summary,
    level,
    seed: id,
    config: raftConfig(config),
    script: script.map(([sec, input]) => ({ tick: t(sec), input, scripted: true })),
    narrative: narrative.map(([sec, text]) => ({ tick: t(sec), text })),
  }
}

export const RAFT_SCENARIOS: RaftScenario[] = [
  scenario(
    'election',
    'Oddiy saylov',
    'Hamma follower; birinchi bo‘lib timeout tugagan tugun nomzod bo‘ladi va ko‘pchilik ovozini oladi.',
    { nodes: 5 },
    [],
    [
      [0, 'Hamma tugun **follower**, lider yo‘q. Har birining atrofidagi halqa — **saylov timeout**i; u tasodifiy (1.5–3 s), shuning uchun odatda bittasi boshqalardan oldin tugaydi.'],
      [1.4, 'Birinchi tugaganda tugun **nomzod** bo‘ladi: term’ni oshiradi, o‘ziga ovoz beradi va hammaga **RequestVote** yuboradi.'],
      [2.4, 'Har tugun bitta term’da **faqat bitta** ovoz beradi. Nomzod **ko‘pchilik** (5 dan 3) ovozini olsa — **lider**. U darhol **AppendEntries** (heartbeat) yuboradi va logga `no-op` yozadi.'],
      [4, 'Lider har 0.5 s da heartbeat yuboradi. Followerlar uni olganda timeout’ni qayta boshlaydi — shuning uchun yangi saylov boshlanmaydi.'],
    ],
    'boshlang‘ich',
  ),
  scenario(
    'leader-crash',
    'Lider yiqilishi va qayta saylov',
    'Lider o‘chadi, followerlar heartbeat olmay qoladi va yangi term’da yangi lider saylanadi.',
    { nodes: 5, writeEveryMs: 900 },
    [
      [6, { type: 'crashLeader' }],
      [14, { type: 'recoverAll' }],
    ],
    [
      [0, 'Klaster ishlayapti: lider klient yozuvlarini (`x←n`) followerlarga tarqatadi; ko‘pchilikda bo‘lgach — **commit** (logdagi qalin chiziqdan chapdagilar).'],
      [6, '**Lider yiqildi.** Followerlar heartbeat olmayapti — timeout halqalari tugashini kuting.'],
      [7.5, 'Birinchi tugagan follower yangi term bilan nomzod bo‘ladi. Faqat logi **kamida o‘zinikidek yangi** bo‘lgan nomzodga ovoz beriladi — shuning uchun commit qilingan yozuvlar yangi liderda albatta bor.'],
      [10, 'Yangi lider yozuvlarni qabul qilmoqda. Yiqilish va saylov orasidagi qisqa vaqtda yozuvlar qabul qilinmadi (lider yo‘q).'],
      [14, 'Eski lider qaytdi: u yuqoriroq term’ni ko‘rib follower bo‘ladi va yangi liderdan logini to‘ldiradi.'],
    ],
  ),
  scenario(
    'split-vote',
    'Split vote',
    '4 tugunda ikki nomzod bir vaqtda chiqadi va ovozlar 2:2 bo‘linadi; tasodifiy timeout keyingi urinishda buni hal qiladi.',
    { nodes: 4, jitterMs: 0, delayMs: 300 },
    [
      [0.2, { type: 'forceTimeout', node: 0 }],
      [0.2, { type: 'forceTimeout', node: 1 }],
    ],
    [
      [0, '4 tugun, ko‘pchilik — **3** ovoz. S1 va S2 ning timeout’i **bir vaqtda** tugaydi.'],
      [0.3, 'Ikkalasi nomzod (term 1) va o‘ziga ovoz berdi. S4 ga S1 ning so‘rovi oldin yetadi, S3 ga — S2 niki. Har biri birinchi kelganga ovoz beradi.'],
      [1.2, 'Natija **2:2** — hech kim ko‘pchilikni olmadi. Bu term lidersiz tugaydi.'],
      [1.4, 'Nomzodlar yangi **tasodifiy** timeout kutadi. Kimniki oldin tugasa, term 2 da birinchi so‘raydi va odatda yutadi. Tasodifiylik — split vote’ni takrorlanmaydigan qiladi.'],
    ],
  ),
  scenario(
    'partition-minority',
    'Partition: ozchilikdagi lider',
    'Lider ozchilikda qoladi: yozuvlarni qabul qiladi, lekin commit qila olmaydi. Ko‘pchilik yangi lider saylaydi.',
    { nodes: 5, writeEveryMs: 800 },
    [[5, { type: 'isolateLeader', with: 1 }]],
    [
      [0, '5 tugun, lider yozuvlarni commit qilmoqda (3 tasi kerak).'],
      [5, 'Tarmoq bo‘lindi: **lider + 1 follower** bir tomonda (2 ta), qolgan **3 tasi** boshqa tomonda.'],
      [6, 'Eski lider hali ham o‘zini lider deb biladi va klient yozuvlarini qabul qilmoqda — lekin faqat 2 tugunda: **commit bo‘lmaydi** (commit chizig‘i to‘xtadi).'],
      [8, 'Ko‘pchilik tomoni heartbeat olmay, saylov o‘tkazdi: **yangi lider**, yuqoriroq term. U 3 tugun bilan commit qila oladi.'],
      [12, 'Ikki “lider” bor, lekin **har xil term’da** — bir term’da ikki lider hech qachon bo‘lmaydi. Faqat ko‘pchilikdagisi commit qila oladi, shuning uchun klientga “OK” faqat u beradi.'],
    ],
    'murakkab',
  ),
  scenario(
    'partition-heal',
    'Partition tuzalgach log moslashuvi',
    'Tarmoq tiklanganda eski lider tushadi va uning commit bo‘lmagan yozuvlari yangi lider logi bilan almashtiriladi.',
    { nodes: 5, writeEveryMs: 800 },
    [
      [4, { type: 'isolateLeader', with: 1 }],
      [12, { type: 'heal' }],
    ],
    [
      [0, 'Oddiy ish: lider yozuvlarni commit qilmoqda.'],
      [4, 'Partition: eski lider ozchilikda. U yozuvlarni oladi, lekin commit qila olmaydi; ko‘pchilik yangi lider saylaydi.'],
      [10, 'Endi ikki tomonda **har xil** loglar: eski tomonda commit bo‘lmagan eski-term yozuvlari, yangi tomonda — yangi term’dagi commit qilingan yozuvlar.'],
      [12, '**Tarmoq tiklandi.** Eski lider yuqoriroq term’li AppendEntries oladi va follower bo‘ladi.'],
      [13, '**Log moslashuvi:** AppendEntries’dagi `prevLogIndex/prevLogTerm` mos kelmaydi, lider `nextIndex` ni orqaga suradi, topilgan umumiy nuqtadan keyingi eski yozuvlar **kesiladi** va lider logi bilan almashtiriladi.'],
      [16, 'Hamma loglar bir xil. Kesilgan yozuvlar hech qachon commit bo‘lmagan edi — klient ular uchun “OK” olmagan, shuning uchun hech narsa yo‘qolmadi.'],
    ],
    'murakkab',
  ),
  scenario(
    'replication',
    'Klient yozuvlari replikatsiyasi',
    'Yozuv liderga tushadi, followerlarga tarqaladi va ko‘pchilikda bo‘lgach commit qilinadi; ortda qolgan follower yetib oladi.',
    { nodes: 3, writeEveryMs: 600 },
    [
      [6, { type: 'crash', node: 0 }],
      [13, { type: 'recover', node: 0 }],
    ],
    [
      [0, '3 tugun: ko‘pchilik — **2**. Saylovdan keyin klient har 0.6 s da yozadi.'],
      [4, 'Har yozuv yo‘li: klient → lider logi → AppendEntries → followerlar logi → javob → lider **commit index**ni suradi → keyingi heartbeat’da followerlar ham commit qiladi.'],
      [6, '**S1 (follower) yiqildi.** Lider + 1 follower = 2 — hali ham ko‘pchilik, yozuvlar commit bo‘lishda davom etadi.'],
      [13, 'S1 qaytdi. Lider uning logi qisqaligini ko‘radi (AppendEntries rad etiladi), `nextIndex` ni kamaytiradi va yetishmagan yozuvlarni partiyalab yuboradi.'],
      [16, 'S1 yetib oldi. Bu mexanizm — Kafka **KRaft**, etcd, Consul va CockroachDB’dagi bilan bir xil.'],
    ],
    'boshlang‘ich',
  ),
]
