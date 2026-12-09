import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { simulate, type HttpConfig, type Msg } from './model'

export type HttpScenario = Scenario<HttpConfig, never>

export const BASE_CONFIG: HttpConfig = {
  rttMs: 100,
  bandwidthMbps: 20,
  lossPct: 0,
  tls: 'tls13',
  http: 'h1',
  maxConns: 6,
  keepAlive: true,
  htmlKb: 20,
  resources: 0,
  resourceKb: 10,
  serverMs: 20,
  seed: 1,
}

type Pick = (m: Msg, i: number, all: readonly Msg[]) => boolean
/** Izoh qaysi xabardan keyin chiqadi: boshida (−1), birinchi mos xabar yoki oxirida. */
type When = 'start' | 'end' | Pick

function scenario(id: string, title: string, summary: string, patch: Partial<HttpConfig>, notes: [When, string][], level: HttpScenario['level'] = 'boshlang‘ich'): HttpScenario {
  const config = { ...BASE_CONFIG, ...patch }
  const { msgs } = simulate(config)
  const used = new Set<number>()
  const narrative = notes.map(([when, text]) => {
    let tick = when === 'start' ? 0 : when === 'end' ? msgs.length : msgs.findIndex(when) + 1
    if (tick <= 0 && when !== 'start') tick = msgs.length
    // bir tick'ga ikki izoh tushmasin
    while (used.has(tick)) tick++
    used.add(tick)
    return { tick, text }
  })
  narrative.sort((a, b) => a.tick - b.tick)
  return { format: SCENARIO_FORMAT, model: 'http', id, title, summary, level, seed: id, config, script: [], narrative }
}

const label = (s: string): Pick => (m) => m.label.startsWith(s)
const nth =
  (pred: Pick, n: number): Pick =>
  (m, i, all) =>
    pred(m, i, all) && all.slice(0, i + 1).filter((x, j) => pred(x, j, all)).length === n

export const HTTP_SCENARIOS: HttpScenario[] = [
  scenario(
    'first-connection',
    'Birinchi ulanish: TCP + TLS',
    'Bitta HTML so‘rovi: avval TCP handshake, keyin TLS 1.3, shundan keyingina GET.',
    { resources: 0, htmlKb: 30 },
    [
      ['start', 'Brauzer `https://example.uz` ni ochmoqda. RTT (borib-kelish vaqti) — **100 ms**. Hali bitta ham bayt ma’lumot so‘ralmagan.'],
      [label('SYN-ACK'), '**TCP 3-way handshake**: SYN → SYN-ACK. Klient ACK yuborishi bilan ulanish tayyor — bu **1 RTT** turadi.'],
      [label('ServerHello'), '**TLS 1.3**: ClientHello ichida kalit ulushi (key_share) bor edi, server bitta javobda sertifikat va Finished’ni yubordi — yana **1 RTT**. TLS 1.2 da bu 2 RTT bo‘lardi (taqqoslash panelida ko‘ring).'],
      [(m) => m.kind === 'request', 'Faqat endi **GET** ketdi — 200 ms (2 RTT) faqat tayyorgarlikka sarflandi. Klient o‘zining Finished’ini so‘rov bilan birga yuboradi.'],
      ['end', 'HTML **3 RTT** da keldi: TCP 1 + TLS 1 + so‘rov 1. Uzoq serverda (RTT 300 ms) bu deyarli bir soniya. Shuning uchun ulanishni **qayta ishlatish** va handshake’ni qisqartirish (TLS 1.3, 0-RTT, HTTP/3) muhim.'],
    ],
  ),
  scenario(
    'keep-alive',
    'Keep-alive: ulanishni qayta ishlatish',
    'Bitta ulanishda ketma-ket 5 ta so‘rov: handshake faqat bir marta.',
    { resources: 4, maxConns: 1, htmlKb: 10, resourceKb: 15 },
    [
      ['start', 'HTTP/1.1, bitta ulanish, **keep-alive yoqilgan** (HTTP/1.1 da sukut bo‘yicha). HTML va 4 ta resurs so‘raladi.'],
      [(m) => m.kind === 'response', 'HTML keldi — handshake bilan birga 3 RTT.'],
      [nth((m) => m.kind === 'request', 2), 'Ikkinchi so‘rov **o‘sha ulanishda** ketdi: SYN ham, TLS ham yo‘q. Har keyingi resurs atigi **1 RTT**.'],
      [nth((m) => m.kind === 'request', 3), 'Lekin HTTP/1.1 da bitta ulanishda **bir vaqtda bitta so‘rov**: keyingisi oldingi javob tugashini kutadi. Waterfall’dagi kulrang “Navbat” — shu kutish (head-of-line blocking).'],
      ['end', 'Taqqoslash panelida **keep-alive o‘chiq** variantini ko‘ring: har so‘rov yangi TCP + TLS (3 RTT) va FIN bilan yopish — sahifa ancha sekin.'],
    ],
  ),
  scenario(
    'h1-vs-h2',
    '30 ta resurs: HTTP/1.1 va HTTP/2',
    'HTTP/1.1 6 ta ulanish ochadi va navbat kutadi; HTTP/2 hammasini bitta ulanishda bir yo‘la so‘raydi.',
    { resources: 30, resourceKb: 8 },
    [
      ['start', 'Sahifada **30 ta kichik resurs** (CSS, JS, rasmlar). Protokol — **HTTP/1.1**.'],
      [(m) => m.kind === 'note', 'HTML o‘qildi. Brauzer bitta serverga ko‘pi bilan **6 ta** ulanish ochadi — 5 ta yangisi uchun yana TCP + TLS handshake kerak.'],
      [nth((m) => m.kind === 'request', 8), 'Har ulanishda bitta so‘rov “uchib” yuribdi, qolgan resurslar **navbatda**. 30 / 6 = 5 ta to‘lqin, har biri kamida 1 RTT.'],
      ['end', 'Waterfall **zinapoya** ko‘rinishida — har pog‘ona bitta RTT. Endi o‘ngdagi panelda **HTTP/2** ni tanlang: bitta ulanish, 30 ta so‘rov bir yo‘la (multiplexing), sahifa taxminan ikki barobar tezroq.'],
    ],
    'o‘rta',
  ),
  scenario(
    'mobile',
    'Yuqori RTT: mobil tarmoq',
    'RTT 300 ms, tezlik 5 Mbit/s: vaqtning asosiy qismi kutishga ketadi.',
    { rttMs: 300, bandwidthMbps: 5, resources: 12, resourceKb: 20, http: 'h2' },
    [
      ['start', 'Mobil tarmoq: **RTT 300 ms**, 5 Mbit/s. HTTP/2 va TLS 1.3 — eng yaxshi holat.'],
      [(m) => m.kind === 'request', 'Birinchi GET faqat **600 ms** dan keyin ketdi — ekran hali oq.'],
      ['end', 'Waterfall’ga qarang: yashil (yuklab olish) bo‘laklar qisqa, vaqtning asosiy qismi **kutish** va handshake. Tezlikni 2 barobar oshirish deyarli yordam bermaydi; RTT’ni kamaytirish (CDN, serverni foydalanuvchiga yaqinlashtirish) va round-trip’lar sonini qisqartirish yordam beradi. Taqqoslash panelida TLS 1.2 qancha qimmatligini ko‘ring.'],
    ],
    'o‘rta',
  ),
  scenario(
    'packet-loss',
    'Paket yo‘qolishi va qayta yuborish',
    '5% yo‘qotish: RTO kutish va HTTP/2 da bitta ulanishdagi head-of-line blocking.',
    { lossPct: 5, resources: 16, resourceKb: 12, http: 'h2', seed: 7 },
    [
      ['start', 'Har paket **5%** ehtimol bilan yo‘qoladi. Protokol — HTTP/2 (bitta TCP ulanish).'],
      [(m) => m.kind === 'lost', 'Birinchi **SYN yo‘qoldi** (qizil). Klient buni darhol bilmaydi: SYN uchun boshlang‘ich **RTO = 1 soniya**, shu vaqt o‘tgach qayta yuboradi. Ma’lumot paketlari uchun taymer qisqaroq (bu yerda RTT + 200 ms).'],
      [(m) => m.retransmit && m.kind === 'response', 'Qayta yuborilgan paket yetib keldi. TCP baytlarni **tartib bilan** beradi: undan keyin kelgan boshqa oqimlarning ma’lumoti ham shu paketni kutdi — bitta ulanishdagi **head-of-line blocking**.'],
      ['end', 'Yo‘qotish handshake’dan ham, multiplexing’dan ham qimmat. HTTP/1.1 ning 6 ta ulanishida bitta yo‘qotish faqat bitta ulanishni to‘xtatadi. HTTP/3 (QUIC) shu muammoni hal qiladi: oqimlar UDP ustida mustaqil.'],
    ],
    'murakkab',
  ),
]
