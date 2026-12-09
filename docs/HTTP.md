# TCP, TLS va HTTP (20-qadam) — `/viz/http`

Kod: `src/visualisations/http`. Chekli model: `simulate(config)` butun sahifa yuklanishini oldindan
hisoblaydi (diskret hodisalar navbati), `httpModel` esa har tick'da bitta xabarni (paketni) ochadi.
Pleyer `FiniteEngine` orqali boshqaradi: bir tick = bitta paket, xabarlar **kelgan vaqti** bo'yicha tartiblangan.

## Model (`model.ts`)

- **TCP:** SYN → SYN-ACK → ACK (1 RTT). Klient ACK bilan birga keyingi xabarni yuboradi.
- **TLS 1.3:** `ACK + ClientHello (key_share)` → `ServerHello, sertifikat, Finished` (1 RTT). Klientning
  Finished'i birinchi so'rov bilan birga ketadi.
- **TLS 1.2:** ClientHello → ServerHello…HelloDone → ClientKeyExchange, Finished → ChangeCipherSpec, Finished (2 RTT).
- **HTTP/1.1:** bitta ulanishda bir vaqtda bitta so'rov (pipelining yo'q). Navbatdagi resurslar bo'sh ulanishni
  kutadi; navbat ulanishlar sonidan ko'p bo'lsa `maxConns` (brauzerda 6) gacha yangi ulanish ochiladi.
  `keepAlive: false` — server har javobdan keyin yopadi (FIN), keyingi so'rov yangi TCP + TLS to'laydi.
- **HTTP/2:** bitta ulanish, HTML o'qilgach barcha so'rovlar bir vaqtda (oqim id'lari 1, 3, 5, …).
- **Sahifa:** avval `/index.html`, u to'liq kelgach `resources` ta resurs topiladi (CSS, JS, rasmlar).
- **Kanal:** barcha javoblar bitta umumiy kanal orqali navbat bilan uzatiladi: `KB × 8 / Mbit/s` ms.
  Shuning uchun 6 ta ulanish HTTP/2 dan ko'p tezlik olmaydi.
- **Yo'qotish:** har paket `lossPct` ehtimol bilan yo'qoladi (seed'li RNG, `seed`). Qayta yuborish RTO'dan
  keyin: SYN/SYN-ACK uchun 1 s (RFC 6298 boshlang'ich RTO), qolganlar uchun `RTT + 200 ms`.
  Bitta ulanish va yo'nalishda paketlar **tartib bilan** yetkaziladi: yo'qolgan paket kelmaguncha keyingilari
  kutadi. HTTP/2 da bu barcha oqimlarni to'xtatadi (TCP darajasidagi head-of-line blocking).

Soddalashtirishlar: har xabar bitta mantiqiy paket (katta javob ham), slow start va congestion window yo'q,
DNS hisobga olinmaydi (21-qadam), server ishlov berish vaqti o'zgarmas (`serverMs`).

### Waterfall bosqichlari

Har resurs uchun `segments`: `queue` (navbat yoki bo'sh ulanishni kutish), `tcp`, `tls` (faqat ulanishdan
birinchi foydalangan resursda), `wait` (so'rov yuborilgandan birinchi baytgacha — TTFB), `download`.
Grafik joriy vaqtgacha chiziladi; vertikal punktir — har RTT.

## Ko'rinish (`view/`)

- `HttpView` — ssenariylar, pleyer, ko'rsatkichlar, ketma-ketlik diagrammasi (oxirgi 14 paket, umumiy
  `SequenceDiagram`, `colWidth` 300), waterfall va o'ng panel.
- `Controls.tsx` — protokol (HTTP/1.1 / 2, TLS), tarmoq (RTT, tezlik, yo'qotish, seed), sahifa parametrlari;
  `ComparePanel` — xuddi shu sahifa bitta sozlama o'zgartirilgan holda (HTTP versiyasi, TLS, keep-alive,
  yo'qotishsiz, RTT/2, tezlik ×2), har biri to'liq qayta simulyatsiya qilinadi. Bosilsa — o'sha variant ochiladi.
- Sozlama o'zgarsa natija darhol oxirigacha ko'rsatiladi; boshidan qayta o'ynatish mumkin.

## Ssenariylar (`presets.ts`)

| id | Nima ko'rsatadi |
| --- | --- |
| `first-connection` | TCP + TLS 1.3 + GET = 3 RTT |
| `keep-alive` | bitta ulanishda 5 so'rov, keyingilari 1 RTT; HTTP/1.1 navbati |
| `h1-vs-h2` | 30 resurs: 6 ulanish va zinapoya waterfall; HTTP/2 ~2 barobar tez |
| `mobile` | RTT 300 ms: vaqt asosan kutishga ketadi, tezlik emas RTT muhim |
| `packet-loss` | SYN yo'qolishi (1 s), DATA yo'qolishi va HTTP/2 head-of-line blocking |

Izohlar xabar indeksiga emas, **shartga** bog'langan (`first SYN-ACK`, `birinchi yo'qolgan paket` …):
`scenario()` vaqt chizig'ini hisoblab, tick'ni o'zi topadi. Model o'zgarsa izohlar siljimaydi.

## Ulashish

`{ sc, t }` yoki o'z sozlamasi bilan `{ sc: null, cfg, t }` (`isHttpConfig` tekshiradi).

## Testlar (`model.test.ts`)

RTT soni (TCP 1, TLS 1.3 +1, TLS 1.2 +2), waterfall bosqichlari, keep-alive va `Connection: close`,
6 ulanish limiti va ulanishda bittadan so'rov, HTTP/2 multiplexing, ssenariyda HTTP/2 < 0.7 × HTTP/1.1,
yo'qotish va RTO (SYN uchun 1 s), HTTP/2 head-of-line blocking, determinizm, ssenariy izohlari.
