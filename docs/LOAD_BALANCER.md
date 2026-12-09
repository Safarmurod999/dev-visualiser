# Nginx / load balancer (12-qadam) — `/viz/load-balancer`

Dvigatel asosidagi simulyatsiya (1 tick = 100 ms). Kod: `src/visualisations/load-balancer`.
Backend'lar umumiy so'rov oqimi to'plamidagi `ServerState` ([SIM_KIT.md](SIM_KIT.md)).

## Model

- **Klientlar:** Puasson oqimi (`requestRate`), `clients` ta IP, ixtiyoriy "issiq klient" ulushi,
  trafik portlashi (×N, S soniya). Har so'rovning deadline'i = `timeoutMs` (proxy_read_timeout).
- **Algoritmlar:** `round-robin` (og'irliksiz), `weighted` (nginx smooth weighted round-robin),
  `least_conn` (faol ulanishlar / og'irlik), `ip_hash` (IP xeshi; server yo'q bo'lsa keyingisi,
  boshqa klientlar ko'chmaydi), `p2c` (random two choices).
- **Passive health check:** `max_fails` ta xato `fail_timeout` ichida → server `fail_timeout` ga
  chiqariladi, keyin yana sinab ko'riladi. Xato: connection refused, backlog to'la, 504, uzilgan ulanish.
  Backend'ning o'z 500 javoblari hisoblanmaydi (nginx standarti).
- **Active health check:** har `healthIntervalMs` da tekshiruv; server yiqilgan yoki javobi
  1 soniyadan sekin bo'lsa — `unhealthy`, trafik yuborilmaydi.
- **proxy_next_upstream:** ulanish rad etilsa yoki navbat to'la bo'lsa, so'rov keyingi serverga.
- **slow_start:** qaytgan server og'irligi 0 dan to'liqgacha chiziqli oshadi (weighted, least_conn, p2c).
- **limit_req:** leaky bucket (`excess = max(excess − rate·Δt + 1, 0)`), `burst`, `nodelay`,
  kalit: umumiy yoki har IP uchun. Ortiqchasi 503.
- **Javoblar:** 200, 500 (backend xatosi), 502 (yiqilish, hamma server chiqarilgan),
  503 (limit_req), 504 (timeout). 504 olgan so'rovni backend baribir bajaradi — sig'im behuda ketadi.

## Ko'rinish

React Flow grafi: klientlar → Nginx → backend'lar (worker'lar bandligi, navbat, holat belgilari:
yiqilgan, osilib qolgan, sekin, nginx chiqargan, unhealthy, slow start). Backend'ni bosib:
og'irlik, worker'lar, sekinlashuv, 500 ulushi, yiqitish/osilish/qayta ishga tushirish.
Grafiklar: p50/p95/p99 kechikish, javoblar statuslar bo'yicha, backend'lar bo'yicha taqsimot.

## Ssenariylar (7)

`rr-vs-least-conn`, `hung-backend`, `crash-and-slow-start`, `ip-hash-hot-client`, `canary-weights`,
`limit-req-burst`, `overload`. Dars: `load-balancer-basics` (4 qadam).

## Soddalashtirishlar

- Tarmoq kechikishi va Nginx'ning o'z ishlov berish vaqti hisobga olinmaydi.
- Active health check va slow start haqiqiy nginx'da NGINX Plus (yoki modul) imkoniyati.
- Ulanishlar keep-alive emas: har so'rov alohida "ulanish" deb hisoblanadi.
