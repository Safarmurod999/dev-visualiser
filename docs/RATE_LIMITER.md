# Rate limiter (14-qadam) — `/viz/rate-limiter`

Dvigatel asosidagi simulyatsiya (1 tick = 50 ms). Kod: `src/visualisations/rate-limiter`.

## Model

- **Yo'laklar:** 1–3 ta. Har tick'da kirish oqimi (Puasson, so'rovlar tick ichida aniq ms vaqt bilan)
  **bir marta** yaratiladi va hamma yo'laklarga bir xil beriladi. Yo'laklar `rng` ishlatmaydi, shuning
  uchun bitta yo'lak natijasi boshqa yo'laklarga bog'liq emas (testda tekshirilgan).
- **Algoritmlar** (`decide` funksiyasi, vaqt — ms):
  - `token-bucket` — tokenlar `limit / windowMs` tezlikda `capacity` gacha to'ladi, so'rov bitta token oladi.
  - `leaky-bucket` — navbat sifatida: bo'sh bo'lsa darhol o'tadi, aks holda `capacity` o'rinli navbatga
    tushadi va har `windowMs / limit` da bittadan chiqadi. `capacity = 0` — navbatsiz "meter".
  - `fixed-window` — `floor(t / windowMs)` oynasi uchun hisoblagich.
  - `sliding-log` — o'tgan so'rovlar vaqtlari; oxirgi `windowMs` dagilar soni < `limit`.
  - `sliding-counter` — `prev × (1 − oynadagi ulush) + curr < limit`; bir oyna o'tkazib yuborilsa `prev = 0`.
- **Kalit:** `global` yoki `client` (klientlar soni, 0-klient ulushi `hotShare`).
- **Taqsimlangan rejim:** `instances` ta API instance, so'rov tasodifiy instance'ga tushadi.
  Hisoblagich: `shared` (bitta umumiy, Redis kabi), `local` (har instance to'liq limit bilan),
  `split` (limit va sig'im instance'lar soniga bo'lingan).
- **Metrikalar:** o'tgan / rad etilgan (r/s), istalgan sirpanuvchi oynadagi eng ko'p o'tgan so'rov
  (`peakWindow`, fixed window'ning 2× portlashini ko'rsatadi), leaky bucket navbatida kutish,
  klientlar bo'yicha o'tgan ulush.

## Ko'rinish

Har yo'lak kartochkasi: ko'rsatkichlar, algoritmga xos holat (tokenlar, navbat, hisoblagich va oyna
qolgan vaqti, log nuqtalari, `prev × w + curr` formulasi), so'nggi 10 s vaqt chizig'i (har 50 ms ustun:
o'tgan / rad etilgan, oyna chegaralari, joriy oyna), klientlar jadvali. O'ngda trafik va algoritm
sozlamalari (yo'lak qo'shish/olib tashlash). Grafiklar: o'tkazilgan so'rovlar, istalgan oynada eng ko'p,
leaky bucket kutishi.

## Ssenariylar (5)

`window-boundary`, `token-burst`, `leaky-smooth`, `per-client`, `distributed`. Dars: `rate-limiting` (4 qadam).

## Soddalashtirishlar

- Umumiy hisoblagich bir zumda va atomik (Redis'ga tarmoq kechikishi yo'q).
- Rad etilgan so'rovlar qayta yuborilmaydi (klient retry'si yo'q).
- Yo'lak sozlamasi o'zgarganda uning hisoblagichlari va statistikasi nolga tushadi.
