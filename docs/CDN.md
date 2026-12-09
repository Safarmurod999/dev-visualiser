# CDN (22-qadam) — `/viz/cdn`

Kod: `src/visualisations/cdn`. Tick modeli (`SimulationEngine`, 50 ms tick, 20 tick/s). Vaqt siqilgan: TTL'lar
soniyalarda (haqiqatda daqiqa yoki soat), shuning uchun qizish va eskirish bir necha soniyada ko'rinadi.

## Model (`model.ts`)

- **Mintaqalar:** Toshkent (40% trafik), Frankfurt (25%), Singapur (20%), Virjiniya (15%). Har birida edge PoP.
  Origin Frankfurtda; edge → origin RTT: 95 / 8 / 160 / 90 ms. Foydalanuvchi → edge 15 ms.
- **Obyektlar:** `catalog` ta, mashhurligi Zipf (`zipf = 1`): bir nechta obyekt so'rovlarning katta qismini oladi.
- **Edge keshi:** `capacity` ta obyekt; joy kerak bo'lsa avval eskirgan, keyin eng uzoq ishlatilmagan (LRU) chiqariladi.
  Obyekt `max-age = ttl` soniya yashaydi. `no-store` — hech narsa keshlanmaydi, har so'rov origin'ga.
- **So'rov:** hit (keshda va tirik) → 15 ms. Miss → edge obyektni yuqoridan oladi; obyekt kelguncha shu obyektga kelgan
  boshqa so'rovlar o'sha javobni kutadi (**request collapsing**) — origin'ga yangi so'rov ketmaydi.
- **Origin shield:** yoqilsa edge'lar origin o'rniga Frankfurtdagi shield'dan so'raydi (shield keshi edge'nikidan
  4 barobar katta, o'zi ham collapsing qiladi). Bitta obyekt uchun origin'ga ko'pi bilan bitta so'rov.
- **Origin javob vaqti:** `30 ms / (1 − ρ)`, `ρ = origin yuki / sig'im` (0.95 bilan cheklangan) — sig'imga
  yaqinlashganda navbat tufayli keskin o'sadi.
- **Purge:** barcha edge va shield keshlari bo'shatiladi.
- **Virusli obyekt:** so'rovlarning `share` ulushi yangi, hech qayerda keshlanmagan obyektga (`VIRAL_OBJ`).
  `origin.viral` — u uchun origin'ga borgan so'rovlar.
- **Inputlar:** `purge`, `setShield`, `setCache { ttl, cacheControl, capacity }`, `setTraffic { rate, catalog }`,
  `setOrigin`, `viral`, `stopViral`.
- **Metrikalar** (har 0.5 s): origin so'rov/s va sig'im, umumiy hit ratio, origin javob vaqti, mintaqalar kechikishi.
  Edge kartalaridagi qiymatlar silliqlangan (EMA).

## Ko'rinish (`view/`)

- `CdnMap` — xarita uslubidagi sxema: edge kartalari (hit ratio, kechikish, kesh to'liqligi), origin va shield;
  chiziq qalinligi — edge'dan yuqoriga ketayotgan so'rovlar.
- `Controls` — Cache-Control, TTL, sig'im, shield, purge; trafik va virusli obyekt; origin sig'imi.
- Grafiklar: origin yuki (sig'im punktir), hit ratio, mintaqalar kechikishi, origin javob vaqti. Hodisalar jurnali.

## Ssenariylar (`presets.ts`)

| id | Nima ko'rsatadi |
| --- | --- |
| `cold-start` | bo'sh keshlar: hit ratio o'sadi, origin yuki va kechikish tushadi |
| `shield` | shield'siz sovuq start, keyin purge + shield: ikkinchi cho'qqi past, origin yuki deyarli nol |
| `purge` | to'liq purge → origin'ga to'lqin, sig'imdan oshish, javob vaqti sakrashi |
| `no-store` | noto'g'ri sarlavha: hit 0%, origin bo'g'ilgan; tuzatilgach tiklanish |
| `viral` | yangi obyekt 50% so'rovni oladi: origin'ga faqat 4 so'rov (har mintaqadan bitta) |

## Testlar (`model.test.ts`)

Qizish (hit ratio o'sishi, origin yuki ikki barobardan ko'p tushishi), masofa va kechikish, `no-store`,
LRU sig'imi va TTL, purge to'lqini, request collapsing (virusli obyekt → origin = mintaqalar soni),
**shield bilan virusli obyekt → origin = 1**, shield sovuq start yukini kamaytirishi, ssenariylar, determinizm.
