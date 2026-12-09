# Circuit breaker va retry (13-qadam) — `/viz/resilience`

Dvigatel asosidagi simulyatsiya (1 tick = 20 ms). Kod: `src/visualisations/resilience`.
Xizmatlar umumiy so'rov oqimi to'plamidagi taqsimotlardan foydalanadi ([SIM_KIT.md](SIM_KIT.md)).

## Model

- **Zanjir:** foydalanuvchilar → A (API gateway) → B (buyurtmalar) → C (tavsiyalar).
  Har xizmatda `concurrency` worker, `queueLimit` navbat, ish vaqti taqsimoti va `errorRate`.
  Chaqiruvlar **sinxron**: B ning worker'i C javobini kutib band turadi, shuning uchun C ning
  sekinlashishi B va A ning worker'larini ham tugatadi (kaskad).
- **Chaqiruv siyosati** (har bog'lanish uchun, A→B va B→C):
  - `timeoutMs` — kutish chegarasi; timeout'dan keyin C ishni baribir tugatadi (`behuda ish`).
  - `retries` va `backoff`: `none`, `constant`, `exponential` (`baseMs · 2^n`, `maxMs` gacha),
    `jitter` — "full jitter" (0…kechikish oralig'ida tasodifiy).
  - `retryBudget` — oxirgi 1 s da retry'lar birinchi urinishlarning shu ulushidan oshmaydi.
  - `bulkhead` — bir vaqtdagi chaqiruvlar limiti; ortiqchasi darhol rad etiladi.
  - `fallback` — yakuniy xatoda zaxira javob (foydalanuvchi uchun "degraded" muvaffaqiyat).
- **Circuit breaker:** Closed → Open (oxirgi `windowMs` ichida kamida `minCalls` chaqiruv va
  xato ulushi ≥ `failureRate`) → `openMs` dan keyin Half-open → `probes` ta sinov chaqiruvi:
  hammasi OK bo'lsa Closed, bittasi xato bo'lsa yana Open. Open holatda chaqiruvlar C ga
  yetmasdan rad etiladi. Har o'tish `transitions` ga yoziladi va hodisalar jurnaliga chiqadi.
- **Metrikalar** (har 0.5 s): p50/p95/p99, to'liq javob / fallback / xato soni, C ga tushgan
  urinishlar (retry'lar bilan), C ga eng yuqori 20 ms dagi yuk (`peakC`, thundering herd uchun),
  breaker holatlari.

## Ko'rinish

HTML topologiya: foydalanuvchilar → A → B → C (worker'lar va navbat bandligi, holat belgisi),
bog'lanishlarda timeout, retry, bulkhead, fallback va breaker holati chiplari. Xizmatni bosib:
worker'lar, xato ulushi, sekinlashuv, yiqitish. Ikkita breaker holat mashinasi diagrammasi
(joriy holat, xato ulushi, Open qolgan vaqt, sinovlar). Grafiklar: kechikish, javoblar,
C ga yuk (foydalanuvchi so'rovlari va sig'im bilan), C ga cho'qqi yuk.

## Ssenariylar (6)

`retry-amplifies`, `retry-storm`, `thundering-herd`, `breaker-protects`, `long-timeout`,
`fallback`. Dars: `resilience-patterns` (4 qadam).

## Soddalashtirishlar

- Tarmoq kechikishi yo'q; xizmatlar orasida faqat ish vaqti va navbat bor.
- Breaker sirpanuvchi oynasi vaqtga asoslangan (son bo'yicha oyna emas).
- Foydalanuvchilar retry qilmaydi; ular `userTimeoutMs` dan keyin ketadi.
