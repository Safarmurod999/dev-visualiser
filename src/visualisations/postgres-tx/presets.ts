import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { stepTicks, type Isolation, type PgConfig, type Row, type SessionName, type Stmt, type TableDef } from './model'

export type PgScenario = Scenario<PgConfig, never> & {
  /** Izohlar asl qadam raqamiga bog'langan (−1 = boshida): tartib o'zgarsa tick qayta hisoblanadi. */
  notes: { step: number; text: string }[]
}

/** Joriy tartib (asl qadam indekslari) uchun izohlar tick'lari. */
export function narrativeFor(sc: PgScenario, config: PgConfig, order: readonly number[]) {
  const ticks = stepTicks(config)
  return sc.notes.map((n) => {
    const pos = n.step < 0 ? -1 : order.indexOf(n.step)
    return { tick: pos < 0 ? 0 : Math.max(0, ticks[pos]) + 1, text: n.text }
  })
}

const ACCOUNTS: TableDef = { name: 'accounts', columns: ['id', 'owner', 'balance'], key: 'id' }
const ACCOUNT_ROWS: Row[] = [
  { id: 1, owner: 'Ali', balance: 1000 },
  { id: 2, owner: 'Vali', balance: 500 },
]
const ORDERS: TableDef = { name: 'orders', columns: ['id', 'customer', 'amount'], key: 'id' }
const ORDER_ROWS: Row[] = [
  { id: 1, customer: 'Ali', amount: 250 },
  { id: 2, customer: 'Vali', amount: 80 },
  { id: 3, customer: 'Ali', amount: 400 },
]
const DOCTORS: TableDef = { name: 'doctors', columns: ['id', 'name', 'on_call'], key: 'id' }
const DOCTOR_ROWS: Row[] = [
  { id: 1, name: 'Ali', on_call: true },
  { id: 2, name: 'Vali', on_call: true },
]

const S = {
  begin: { kind: 'begin' } as Stmt,
  commit: { kind: 'commit' } as Stmt,
  rollback: { kind: 'rollback' } as Stmt,
}
const balanceOf = (id: number, into?: string, forUpdate?: boolean): Stmt => ({
  kind: 'select',
  table: 'accounts',
  col: 'balance',
  where: { col: 'id', op: '=', value: id },
  into,
  forUpdate,
})

type StepDef = [SessionName, Stmt]

/**
 * Ssenariy: izohlar qadam raqamiga bog'lanadi (`[qadam, matn]`), tick'lar modelni bir marta
 * bajarib hisoblanadi — tartib o'zgarsa ham izoh to'g'ri qadamda chiqadi.
 */
function scenario(
  id: string,
  title: string,
  summary: string,
  isolation: Isolation,
  tables: TableDef[],
  rows: Record<string, Row[]>,
  steps: StepDef[],
  narrative: [number, string][],
  level: PgScenario['level'] = 'o‘rta',
): PgScenario {
  const config: PgConfig = { isolation, tables, rows, steps: steps.map(([tx, stmt]) => ({ tx, stmt })) }
  const notes = narrative.map(([step, text]) => ({ step, text }))
  const base = { format: SCENARIO_FORMAT, model: 'postgres-tx', id, title, summary, level, seed: id, config, script: [], narrative: [], notes } as PgScenario
  return { ...base, narrative: narrativeFor(base, config, config.steps.map((_, i) => i)) }
}

const NON_REPEATABLE: StepDef[] = [
  ['T1', S.begin],
  ['T2', S.begin],
  ['T1', balanceOf(1)],
  ['T2', { kind: 'update', table: 'accounts', set: { balance: { col: 'balance', add: -200 } }, where: { col: 'id', op: '=', value: 1 } }],
  ['T1', balanceOf(1)],
  ['T2', S.commit],
  ['T1', balanceOf(1)],
  ['T1', S.commit],
]

const LOST_UPDATE = (forUpdate: boolean): StepDef[] => [
  ['T1', S.begin],
  ['T2', S.begin],
  ['T1', balanceOf(1, 'b', forUpdate)],
  ['T2', balanceOf(1, 'b', forUpdate)],
  ['T1', { kind: 'update', table: 'accounts', set: { balance: { var: 'b', add: 100 } }, where: { col: 'id', op: '=', value: 1 } }],
  ['T2', { kind: 'update', table: 'accounts', set: { balance: { var: 'b', add: 50 } }, where: { col: 'id', op: '=', value: 1 } }],
  ['T1', S.commit],
  ['T2', S.commit],
]

export const PG_SCENARIOS: PgScenario[] = [
  scenario(
    'non-repeatable-read',
    'Non-repeatable read (Read Committed)',
    'Bitta tranzaksiyada bir xil SELECT ikki xil natija qaytaradi.',
    'read-committed',
    [ACCOUNTS],
    { accounts: ACCOUNT_ROWS },
    NON_REPEATABLE,
    [
      [-1, 'Ikki seans: **T1** hisobni o‘qiydi, **T2** undan 200 yechadi. Daraja — **Read Committed** (PostgreSQL standarti). Har qadamni ▶ yoki → bilan bajaring.'],
      [3, 'T2 qatorni yangiladi, lekin hali **commit qilmadi**. Jadvalda endi ikkita versiya bor: eskisi (`xmax` = T2) va yangisi (`xmin` = T2).'],
      [4, 'T1 yana o‘qidi — **1000**. Commit qilinmagan o‘zgarish ko‘rinmaydi: PostgreSQL’da **dirty read yo‘q** (hatto Read Uncommitted darajasida ham).'],
      [6, 'T2 commit qildi. T1 uchinchi marta o‘qidi — **800**. Bir tranzaksiya ichida bir xil so‘rov ikki xil javob berdi: bu **non-repeatable read**. Read Committed har buyruqda yangi snapshot oladi.'],
      [7, 'Yuqoridagi “Izolyatsiya” tugmasidan **Repeatable Read** ni tanlang va qayta o‘ynating: T1 uch marta ham 1000 ko‘radi.'],
    ],
    'boshlang‘ich',
  ),
  scenario(
    'repeatable-read',
    'Repeatable Read: snapshot o‘zgarmaydi',
    'Xuddi shu qadamlar, lekin T1 butun tranzaksiya davomida bitta snapshot’dan o‘qiydi.',
    'repeatable-read',
    [ACCOUNTS],
    { accounts: ACCOUNT_ROWS },
    NON_REPEATABLE,
    [
      [-1, 'Oldingi ssenariy, lekin daraja — **Repeatable Read**.'],
      [2, 'T1 birinchi SELECT’da **snapshot** oldi: `xmin`, `xmax` va o‘sha paytda ishlayotgan tranzaksiyalar ro‘yxati (`xip`). Tranzaksiyalar panelida ko‘ring.'],
      [6, 'T2 commit qilgan bo‘lsa ham T1 **1000** ko‘radi: T2 ning xid’i snapshot’da “hali tugamagan” deb yozilgan. Qatorning ikkala versiyasi jadvalda yonma-yon turibdi — bu **MVCC**.'],
      [7, 'Narxi: eski versiyalar T1 tugaguncha saqlanadi (VACUUM ularni o‘chira olmaydi — oxirgi ssenariy).'],
    ],
    'boshlang‘ich',
  ),
  scenario(
    'phantom',
    'Phantom: yangi qator paydo bo‘ladi',
    'Shartli so‘rov ikkinchi marta ko‘proq qator topadi.',
    'read-committed',
    [ORDERS],
    { orders: ORDER_ROWS },
    [
      ['T1', S.begin],
      ['T1', { kind: 'select', table: 'orders', agg: 'count', where: { col: 'amount', op: '>', value: 100 } }],
      ['T2', S.begin],
      ['T2', { kind: 'insert', table: 'orders', values: { id: 4, customer: 'Vali', amount: 300 } }],
      ['T2', S.commit],
      ['T1', { kind: 'select', table: 'orders', agg: 'count', where: { col: 'amount', op: '>', value: 100 } }],
      ['T1', S.commit],
    ],
    [
      [-1, 'T1 100 dan katta buyurtmalarni sanaydi. T2 yangi buyurtma qo‘shadi.'],
      [1, 'Birinchi hisob: **2** ta.'],
      [5, 'T2 commit qilgach T1 yana sanadi: **3** ta. Mavjud qator o‘zgarmadi — **yangi qator paydo bo‘ldi**: bu **phantom read**.'],
      [6, 'SQL standarti phantom’ni faqat Serializable’da taqiqlaydi, lekin PostgreSQL’ning **Repeatable Read**’i snapshot tufayli uni ham ko‘rsatmaydi. Darajani almashtirib tekshiring.'],
    ],
    'boshlang‘ich',
  ),
  scenario(
    'lost-update',
    'Lost update',
    'Ikki tranzaksiya o‘qib-yozadi: birining o‘zgarishi yo‘qoladi.',
    'read-committed',
    [ACCOUNTS],
    { accounts: ACCOUNT_ROWS },
    LOST_UPDATE(false),
    [
      [-1, 'Ilova “o‘qi → hisobla → yoz” qiladi: balansni `:b` o‘zgaruvchisiga o‘qiydi, keyin `:b + summa` yozadi. T1 +100, T2 +50 qo‘shmoqchi. To‘g‘ri natija: **1150**.'],
      [3, 'Ikkalasi ham **1000** o‘qidi.'],
      [5, 'T1 qatorni yangiladi (commit qilmagan). T2 ham yangilamoqchi — lekin qator T1 qulfida: T2 **kutmoqda**. Kutish grafiga qarang.'],
      [6, 'T1 commit qildi va T2 davom etdi. Read Committed’da PostgreSQL qatorning **eng yangi versiyasini** qayta tekshiradi va yangilaydi — lekin qiymat ilovada hisoblangan: `1000 + 50`.'],
      [7, 'Natija **1050**: T1 ning +100 i **yo‘qoldi** (lost update). Yechimlar: `SET balance = balance + 50` (atomik), `SELECT ... FOR UPDATE` (keyingi ssenariy) yoki Repeatable Read (T2 xato oladi va qayta urinadi).'],
    ],
  ),
  scenario(
    'lost-update-for-update',
    'Lost update: FOR UPDATE bilan yechim',
    'Qatorni o‘qishda qulflash: ikkinchi tranzaksiya kutadi va yangi qiymatni o‘qiydi.',
    'read-committed',
    [ACCOUNTS],
    { accounts: ACCOUNT_ROWS },
    LOST_UPDATE(true),
    [
      [-1, 'Xuddi shu o‘qi-hisobla-yoz, lekin o‘qish `SELECT ... FOR UPDATE` bilan: qator o‘qilgan zahoti qulflanadi.'],
      [3, 'T2 ning SELECT’i **kutmoqda**: qatorni T1 qulflagan. T2 hali hech narsa o‘qimadi.'],
      [6, 'T1 commit qildi — T2 uyg‘ondi va **1100** o‘qidi (eng yangi versiya).'],
      [7, 'Natija **1150** — to‘g‘ri. Narxi: T2 kutdi. Qulflar qisqa bo‘lishi uchun tranzaksiyalarni qisqa tuting.'],
    ],
  ),
  scenario(
    'write-skew',
    'Write skew: navbatchi shifokorlar',
    'Har biri boshqa qatorni yozadi — qoida buziladi; faqat Serializable ushlaydi.',
    'repeatable-read',
    [DOCTORS],
    { doctors: DOCTOR_ROWS },
    [
      ['T1', S.begin],
      ['T2', S.begin],
      ['T1', { kind: 'select', table: 'doctors', agg: 'count', where: { col: 'on_call', op: '=', value: true }, into: 'n' }],
      ['T2', { kind: 'select', table: 'doctors', agg: 'count', where: { col: 'on_call', op: '=', value: true }, into: 'n' }],
      ['T1', { kind: 'update', table: 'doctors', set: { on_call: false }, where: { col: 'id', op: '=', value: 1 } }],
      ['T2', { kind: 'update', table: 'doctors', set: { on_call: false }, where: { col: 'id', op: '=', value: 2 } }],
      ['T1', S.commit],
      ['T2', S.commit],
    ],
    [
      [-1, 'Qoida: kamida **bitta** shifokor navbatchi bo‘lishi kerak. Ali (T1) va Vali (T2) bir vaqtda “navbatchilar 2 ta, men keta olaman” deb tekshiradi.'],
      [3, 'Ikkalasi ham **2** ta navbatchini ko‘rdi.'],
      [5, 'Har biri **o‘z qatorini** yangiladi — qatorlar har xil, shuning uchun hech kim kutmadi va qulf to‘qnashuvi yo‘q.'],
      [7, 'Ikkalasi commit qildi: **navbatchi qolmadi**. Bu **write skew**: Repeatable Read (snapshot isolation) uni ushlamaydi. Darajani **Serializable** ga o‘zgartiring: PostgreSQL o‘qish-yozish bog‘liqliklarini (SSI) kuzatadi va ikkinchi COMMIT’ni `could not serialize access` xatosi bilan bekor qiladi. Ilova uni qayta urinishi kerak.'],
    ],
    'murakkab',
  ),
  scenario(
    'deadlock',
    'Deadlock',
    'Ikki tranzaksiya qulflarni teskari tartibda oladi.',
    'read-committed',
    [ACCOUNTS],
    { accounts: ACCOUNT_ROWS },
    [
      ['T1', S.begin],
      ['T2', S.begin],
      ['T1', { kind: 'update', table: 'accounts', set: { balance: { col: 'balance', add: -100 } }, where: { col: 'id', op: '=', value: 1 } }],
      ['T2', { kind: 'update', table: 'accounts', set: { balance: { col: 'balance', add: -50 } }, where: { col: 'id', op: '=', value: 2 } }],
      ['T1', { kind: 'update', table: 'accounts', set: { balance: { col: 'balance', add: 100 } }, where: { col: 'id', op: '=', value: 2 } }],
      ['T2', { kind: 'update', table: 'accounts', set: { balance: { col: 'balance', add: 50 } }, where: { col: 'id', op: '=', value: 1 } }],
      ['T1', S.commit],
      ['T2', S.rollback],
    ],
    [
      [-1, 'T1: Ali → Vali 100 o‘tkazma. T2: Vali → Ali 50. Har biri avval **o‘z** hisobini yangilaydi.'],
      [3, 'T1 1-qatorni, T2 2-qatorni qulfladi.'],
      [4, 'T1 2-qatorga yozmoqchi — T2 qulfida, **kutmoqda**.'],
      [5, 'T2 1-qatorga yozmoqchi — T1 qulfida. Kutish grafida **halqa**: T1 → T2 → T1. Hech biri davom eta olmaydi: **deadlock**. PostgreSQL (`deadlock_timeout`dan keyin) buni aniqlaydi va bittasini bekor qiladi.'],
      [6, 'T2 bekor qilindi, uning qulflari bo‘shadi va T1 davom etdi. Oldini olish: qulflarni **doim bir xil tartibda** oling (masalan, id bo‘yicha o‘sish).'],
    ],
  ),
  scenario(
    'vacuum-long-tx',
    'Uzun tranzaksiya VACUUM’ni to‘xtatadi',
    'Ochiq qolgan eski snapshot o‘lik versiyalarni tozalashga yo‘l qo‘ymaydi.',
    'repeatable-read',
    [ACCOUNTS],
    { accounts: ACCOUNT_ROWS },
    [
      ['T1', S.begin],
      ['T1', balanceOf(2)],
      ['T2', S.begin],
      ['T2', { kind: 'update', table: 'accounts', set: { balance: { col: 'balance', add: 10 } }, where: { col: 'id', op: '=', value: 1 } }],
      ['T2', { kind: 'update', table: 'accounts', set: { balance: { col: 'balance', add: 10 } }, where: { col: 'id', op: '=', value: 1 } }],
      ['T2', { kind: 'update', table: 'accounts', set: { balance: { col: 'balance', add: 10 } }, where: { col: 'id', op: '=', value: 1 } }],
      ['T2', S.commit],
      ['V', { kind: 'vacuum', table: 'accounts' }],
      ['T1', S.commit],
      ['V', { kind: 'vacuum', table: 'accounts' }],
    ],
    [
      [-1, 'T1 — “unutilgan” uzun tranzaksiya (masalan, hisobot yoki ochiq qolgan seans). U bitta SELECT qilib, snapshot oldi.'],
      [6, 'T2 Ali qatorini 3 marta yangiladi: har UPDATE **yangi versiya** yaratadi, eskisi “o‘lik” bo‘ladi. Jadvalda 4 ta versiya.'],
      [7, '**VACUUM** o‘lik versiyalarni o‘chira olmadi: T1 ning snapshot’i ularni hali “ko‘rishi” mumkin (ufq = T1). Jadval shishmoqda (**bloat**).'],
      [9, 'T1 tugagach VACUUM hammasini tozaladi. Amalda: `idle in transaction` seanslarni kuzating, `idle_in_transaction_session_timeout` qo‘ying.'],
    ],
  ),
]
