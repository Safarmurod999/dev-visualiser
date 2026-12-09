import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import type { BtConfig, BtOp } from './model'

export type BtScenario = Scenario<BtConfig, never>

/** Deterministik "tasodifiy" kalitlar (LCG), takrorlanmaydi. */
export function pseudoRandomKeys(n: number, seed: number, max = 99): number[] {
  const out: number[] = []
  let x = seed
  while (out.length < n) {
    x = (x * 1103515245 + 12345) % 2147483648
    const k = 1 + (x % max)
    if (!out.includes(k)) out.push(k)
  }
  return out
}

const ins = (keys: number[]): BtOp[] => keys.map((key) => ({ kind: 'insert', key }))
const PLANNER = { rows: 100_000, selectivity: 0.01, correlation: 0 }

function scenario(
  id: string,
  title: string,
  summary: string,
  order: number,
  ops: BtOp[],
  notes: [number, string][],
  level: BtScenario['level'] = 'boshlang‘ich',
  planner = PLANNER,
): BtScenario {
  return {
    format: SCENARIO_FORMAT,
    model: 'btree',
    id,
    title,
    summary,
    level,
    seed: id,
    config: { order, ops, planner },
    script: [],
    // izoh `i`-amal bajarilgandan keyin chiqadi (−1 = boshida)
    narrative: notes.map(([i, text]) => ({ tick: i < 0 ? 0 : i + 1, text })),
  }
}

const SEQ = Array.from({ length: 16 }, (_, i) => (i + 1) * 5)
const RANDOM = pseudoRandomKeys(18, 7)
const BASE30 = pseudoRandomKeys(30, 42)

export const BT_SCENARIOS: BtScenario[] = [
  scenario(
    'sequential',
    'Ketma-ket kalitlar qo‘shish',
    'O‘sib boruvchi kalitlar (id, vaqt): har doim eng o‘ng barg bo‘linadi.',
    3,
    ins(SEQ),
    [
      [-1, 'Tugunga ko‘pi bilan **3 ta kalit** sig‘adi (haqiqiy PostgreSQL sahifasi 8 KB — yuzlab kalit). Har tugun — bitta **sahifa**. Kalitlar 5, 10, 15, … tartibida qo‘shiladi.'],
      [3, 'Barg to‘ldi (4 > 3) va **ikkiga bo‘lindi**. O‘ng yarmining birinchi kaliti ota tugunga nusxalandi — yangi **ildiz** paydo bo‘ldi. Daraxt pastdan emas, **yuqoridan o‘sadi**.'],
      [8, 'Ketma-ket kalitlar har doim **eng o‘ng** bargga tushadi. Bo‘lingan chap barglar yarim to‘la qoladi va boshqa hech qachon to‘lmaydi.'],
      [15, 'Natija: chap barglar to‘lmay qoladi (bu yerda 3 o‘rindan 2 tasi, katta sahifalarda ~50%), daraxt kerakligidan kengroq. PostgreSQL buni biladi: eng o‘ng sahifa bo‘linganda chap qismini ~90% to‘ldiradi (fillfactor) — `serial`/`bigserial` indekslari ixcham qoladi.'],
    ],
  ),
  scenario(
    'random',
    'Tasodifiy kalitlar',
    'Kalitlar har xil joyga tushadi: bo‘linishlar daraxt bo‘ylab tarqaladi.',
    3,
    [...ins(RANDOM), { kind: 'delete', key: RANDOM[3] }, { kind: 'delete', key: RANDOM[7] }],
    [
      [-1, 'Endi kalitlar tasodifiy tartibda (masalan, UUID yoki email). Har qo‘shishda **ildizdan bargga** yo‘l bosib o‘tiladi — ko‘k bilan belgilangan.'],
      [6, 'Bo‘linishlar daraxtning turli joylarida. To‘q sariq — oxirgi amalda yaratilgan tugunlar.'],
      [17, 'Barglar o‘rtacha ~70% to‘la: tasodifiy qo‘shish ketma-ketga qaraganda ixchamroq, lekin har insert turli sahifalarga tegadi (keshda qolishi qiyinroq).'],
      [19, 'O‘chirish soddalashtirilgan: kalit bargdan olinadi. PostgreSQL ham sahifalarni darhol birlashtirmaydi — bo‘sh sahifalarni VACUUM qaytaradi. Ichki tugundagi eski ajratuvchi kalitlar qolishi mumkin — bu xato emas.'],
    ],
  ),
  scenario(
    'point-lookup',
    'Nuqtaviy qidiruv',
    'Bitta kalitni topish uchun daraxt balandligicha sahifa o‘qiladi.',
    4,
    [...ins(BASE30), { kind: 'search', key: BASE30[12] }, { kind: 'search', key: BASE30[25] }, { kind: 'search', key: 100 }],
    [
      [-1, '30 ta kalit, tugunda 4 tadan. Avval daraxt quriladi, keyin qidiruvlar.'],
      [29, 'Daraxt tayyor. Balandligi va sahifalar sonini yuqoridagi ko‘rsatkichlarda ko‘ring.'],
      [30, '**Qidiruv**: ildizdan boshlab har tugunda qaysi bolaga borishni ajratuvchi kalitlar aytadi. O‘qilgan sahifalar = **daraxt balandligi**. 30 ta emas — atigi bir nechta.'],
      [32, 'Yo‘q kalit ham xuddi shuncha sahifa o‘qib aniqlanadi. Real indeksda 8 KB sahifaga ~300 kalit sig‘adi: 100 million qator uchun ham balandlik ~4.'],
    ],
  ),
  scenario(
    'range-scan',
    'Diapazon qidiruvi',
    'Birinchi kalitga tushib, barglar zanjiri bo‘ylab yuriladi.',
    4,
    [...ins(BASE30), { kind: 'range', from: 20, to: 60 }],
    [
      [-1, 'Xuddi shu 30 ta kalit. Endi `BETWEEN 20 AND 60`.'],
      [30, 'Daraxt bo‘ylab faqat **bir marta** tushiladi (20 uchun), keyin barglar **zanjiri** bo‘ylab o‘ngga yuriladi — binafsha barglar. Ichki tugunlarga qaytilmaydi. Shuning uchun B-tree `ORDER BY` va diapazonlarni arzon bajaradi.'],
    ],
    'o‘rta',
  ),
  scenario(
    'low-selectivity',
    'Past selektivlik: seq scan yutadi',
    'So‘rov qatorlarning katta qismini qaytarsa, indeks foydasiz.',
    4,
    [...ins(BASE30), { kind: 'range', from: 1, to: 90 }],
    [
      [-1, 'Diapazon deyarli hamma kalitlarni qamrab oladi. Pastdagi **planner** panelida selektivlik 30% ga qo‘yilgan.'],
      [30, 'Indeks deyarli barcha barglarni o‘qidi. Bundan tashqari har topilgan kalit uchun jadval sahifasiga **tasodifiy** murojaat kerak. Planner panelida narxlarni solishtiring: seq scan butun jadvalni **ketma-ket** o‘qiydi va arzonroq. Korrelyatsiyani 1 ga qo‘ying (jadval kalit tartibida yozilgan, masalan `CLUSTER` dan keyin): index scan ancha kengroq diapazonda yutadi.'],
    ],
    'o‘rta',
    { rows: 100_000, selectivity: 0.3, correlation: 0 },
  ),
]
