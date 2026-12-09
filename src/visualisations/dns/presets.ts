import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { simulate, type DnsConfig, type Msg } from './model'

export type DnsScenario = Scenario<DnsConfig, never>

export const RECORDS: DnsConfig['records'] = [
  { name: 'www.example.uz', type: 'A', value: '203.0.113.10', ttl: 300 },
  { name: 'api.example.uz', type: 'A', value: '203.0.113.20', ttl: 300 },
  { name: 'static.example.uz', type: 'CNAME', value: 'example-uz.cdnet.net', ttl: 3600 },
  { name: 'example-uz.cdnet.net', type: 'A', value: '198.51.100.44', ttl: 60 },
]

export const BASE_CONFIG: DnsConfig = {
  records: RECORDS,
  changes: [],
  queries: [{ at: 0, name: 'www.example.uz' }],
  warm: [],
  browserCache: true,
  osCache: true,
  latency: { os: 2, resolver: 20, root: 30, tld: 40, auth: 60 },
  negativeTtl: 300,
  browserMaxTtl: 60,
}

/** Domen nomlari tanlovi uchun (mavjud bo'lmagan nomlar ham). */
export const NAMES = ['www.example.uz', 'api.example.uz', 'static.example.uz', 'yoq.example.uz', 'example.zz']

type Pick = (m: Msg, i: number, all: readonly Msg[]) => boolean
type When = 'start' | 'end' | Pick

function scenario(id: string, title: string, summary: string, patch: Partial<DnsConfig>, notes: [When, string][], level: DnsScenario['level'] = 'boshlang‘ich'): DnsScenario {
  const config = { ...BASE_CONFIG, ...patch }
  const { msgs } = simulate(config)
  const used = new Set<number>()
  const narrative = notes.map(([when, text]) => {
    let tick = when === 'start' ? 0 : when === 'end' ? msgs.length : msgs.findIndex(when) + 1
    if (tick <= 0 && when !== 'start') tick = msgs.length
    while (used.has(tick)) tick++
    used.add(tick)
    return { tick, text }
  })
  narrative.sort((a, b) => a.tick - b.tick)
  return { format: SCENARIO_FORMAT, model: 'dns', id, title, summary, level, seed: id, config, script: [], narrative }
}

const inLookup = (n: number, pred: Pick): Pick => (m, i, all) => m.lookup === n && pred(m, i, all)
const to = (p: Msg['to']): Pick => (m) => m.to === p && m.kind === 'query'
const from = (p: Msg['from']): Pick => (m) => m.from === p

export const DNS_SCENARIOS: DnsScenario[] = [
  scenario(
    'cold',
    'Sovuq kesh: to‘liq zanjir',
    'Hech qayerda kesh yo‘q: resolver root, TLD va authoritative serverlardan so‘raydi.',
    {},
    [
      ['start', 'Brauzer `www.example.uz` ni ochmoqchi, lekin unga **IP manzil** kerak. Hamma keshlar bo‘sh (masalan, kompyuter endi yoqildi).'],
      [to('resolver'), 'Brauzer va OS keshida yo‘q. OS (stub resolver) so‘rovni **rekursiv resolver**ga yuboradi — odatda provayderniki yoki 1.1.1.1 / 8.8.8.8.'],
      [from('root'), '**Root server** javobni bilmaydi, lekin `.uz` zonasini kim boshqarishini aytadi (referral). Resolver buni 2 kunga eslab qoladi.'],
      [from('tld'), '**TLD server** (`.uz`) ham javobni bilmaydi: `example.uz` uchun `ns1.example.uz` ga boring, deydi.'],
      [from('auth'), '**Authoritative** server — zona egasi. U aniq javob beradi: A yozuv va **TTL 300 s** (5 daqiqa keshlash mumkin).'],
      ['end', 'Javob resolver, OS va brauzer keshlariga yozildi. Jami ~150 ms, shundan 130 ms — resolverning iterativ so‘rovlari. Pastdagi jadvallarda keshlarni va qolgan TTL’ni ko‘ring.'],
    ],
  ),
  scenario(
    'warm',
    'Iliq kesh: resolver javob beradi',
    'Boshqa foydalanuvchilar allaqachon so‘ragan: resolver keshidan bir zumda javob.',
    { warm: ['www.example.uz'], queries: [{ at: 0, name: 'www.example.uz' }, { at: 5, name: 'api.example.uz' }, { at: 20, name: 'www.example.uz' }] },
    [
      ['start', 'Resolver umumiy: provayderning minglab mijozlari bitta resolverdan foydalanadi. `www.example.uz` ni 30 soniya oldin boshqa kimdir so‘ragan.'],
      [inLookup(0, from('resolver')), '**Resolver keshida bor**: root ham, TLD ham, authoritative ham so‘ralmadi. TTL esa 300 emas — **qolgan** vaqt (~270 s). Quyi keshlar shu qolgan TTL’ni oladi.'],
      [inLookup(1, to('auth')), '`api.example.uz` keshda yo‘q, lekin resolver `example.uz` ning NS yozuvini eslab qolgan — to‘g‘ridan-to‘g‘ri **authoritative**’ga bordi. Root va TLD o‘tkazib yuborildi.'],
      [inLookup(2, (m) => m.kind === 'hit'), '20 soniyadan keyin yana `www` — endi **brauzer keshida** bor: tarmoqqa umuman chiqilmadi, 0 ms.'],
    ],
  ),
  scenario(
    'ttl-expiry',
    'TTL tugashi',
    'TTL 30 s: 10 s dan keyin keshdan, 45 s dan keyin yana so‘rash kerak.',
    {
      records: RECORDS.map((r) => (r.name === 'www.example.uz' ? { ...r, ttl: 30 } : r)),
      queries: [
        { at: 0, name: 'www.example.uz' },
        { at: 10, name: 'www.example.uz' },
        { at: 45, name: 'www.example.uz' },
      ],
    },
    [
      ['start', 'Bu safar `www.example.uz` ning TTL’i atigi **30 soniya** (tez-tez o‘zgaradigan xizmatlar shunday qiladi).'],
      [inLookup(1, (m) => m.kind === 'hit'), '10 soniyadan keyin: brauzer keshida, qolgan TTL **20 s**. Jadvaldagi chiziqlar vaqt o‘tishi bilan qisqaradi.'],
      [inLookup(2, (m) => m.kind === 'miss'), '45 soniya: TTL tugadi — brauzer, OS va resolver keshlaridagi yozuv **eskirdi**.'],
      [inLookup(2, to('auth')), 'Resolver yana so‘raydi, lekin faqat **authoritative**’dan: `.uz` va `example.uz` NS yozuvlari hali tirik (TTL 1–2 kun). Qisqa TTL — tez o‘zgarish, lekin ko‘proq so‘rov va kechikish.'],
    ],
    'o‘rta',
  ),
  scenario(
    'cname',
    'CNAME: CDN’ga yo‘naltirish',
    '`static.example.uz` CNAME orqali CDN nomiga, u esa boshqa zonadagi A yozuvga.',
    { queries: [{ at: 0, name: 'static.example.uz' }, { at: 90, name: 'static.example.uz' }] },
    [
      ['start', '`static.example.uz` — **CNAME** (taxallus): u CDN provayderining `example-uz.cdnet.net` nomiga ishora qiladi. Saytlar statik fayllarni shunday CDN’ga beradi (22-qadam).'],
      [inLookup(0, from('auth')), 'Authoritative IP emas, **CNAME** qaytardi. Nom boshqa zonada (`.net`), shuning uchun resolver qidiruvni **qaytadan** boshlaydi.'],
      [inLookup(0, (m, i, all) => m.to === 'root' && all.slice(0, i).some((x) => x.from === 'root')), 'Yangi TLD — yana root’dan: `.net` ni kim boshqaradi?'],
      [inLookup(0, (m) => m.from === 'resolver' && m.to === 'os'), 'Yakuniy javob — zanjir: CNAME (TTL 1 soat) → A (TTL **60 s**). CDN qisqa TTL ishlatadi: foydalanuvchini eng yaqin yoki sog‘lom serverga tez yo‘naltirish uchun.'],
      [inLookup(1, to('auth')), '90 soniyadan keyin: CNAME hali resolver keshida, A esa tugagan — resolver faqat CDN’ning authoritative serveriga bordi.'],
    ],
    'o‘rta',
  ),
  scenario(
    'change',
    'DNS o‘zgarishi va eski TTL',
    'Server ko‘chirildi, lekin keshlar 5 daqiqa davomida eski IP’ni beradi.',
    {
      changes: [{ at: 60, name: 'www.example.uz', value: '192.0.2.77' }],
      queries: [
        { at: 0, name: 'www.example.uz' },
        { at: 120, name: 'www.example.uz' },
        { at: 310, name: 'www.example.uz' },
      ],
    },
    [
      ['start', 'Sayt yangi serverga ko‘chirilmoqda. Hozircha `www.example.uz` → 203.0.113.10, TTL 300 s.'],
      [(m) => m.kind === 'change', '1-daqiqada admin A yozuvni **yangi IP**’ga o‘zgartirdi. Authoritative serverda — darhol. Lekin keshlar buni bilmaydi.'],
      [inLookup(1, (m) => m.kind === 'note'), '2-daqiqa: brauzer keshi (60 s) tugagan, lekin **OS keshi** hali eski IP’ni beradi — foydalanuvchi **eski serverga** boradi. Shuning uchun eski server bir muddat ishlab turishi kerak.'],
      ['end', '5 daqiqadan keyin TTL tugadi — yangi IP. Amaliy qoida: ko‘chirishdan bir kun oldin TTL’ni kamaytiring (masalan 60 s), ko‘chirgach yana oshiring.'],
    ],
    'o‘rta',
  ),
  scenario(
    'nxdomain',
    'NXDOMAIN va negative cache',
    'Mavjud bo‘lmagan nom: “yo‘q” javobi ham keshlanadi.',
    { queries: [{ at: 0, name: 'yoq.example.uz' }, { at: 30, name: 'yoq.example.uz' }] },
    [
      ['start', 'Foydalanuvchi manzilni xato yozdi: `yoq.example.uz` — bunday yozuv yo‘q.'],
      [inLookup(0, from('auth')), 'Authoritative **NXDOMAIN** qaytardi (bunday nom yo‘q). Bu javob ham keshlanadi — zonaning SOA yozuvidagi minimum vaqtga (**negative cache**, bu yerda 300 s).'],
      [inLookup(1, (m) => m.kind === 'nx' || m.kind === 'hit'), '30 soniyadan keyin yana: javob keshdan, tashqi serverlarga so‘rov yo‘q. Agar yozuv hozir qo‘shilsa ham, keshlar 5 daqiqa davomida “yo‘q” deyishi mumkin.'],
    ],
    'o‘rta',
  ),
]
