# DNS resolution (21-qadam) — `/viz/dns`

Kod: `src/visualisations/dns`. Chekli model: `simulate(config)` so'rovlar ro'yxatini vaqt bo'yicha bajaradi va
xabarlar, kesh yozuvlari va natijalarni qaytaradi; `dnsModel` har tick'da bitta xabarni ochadi (`FiniteEngine`).

## Model (`model.ts`)

- **Ishtirokchilar:** brauzer → OS (stub resolver) → rekursiv resolver → root → TLD → authoritative.
- **Keshlar:** `browser`, `os`, `resolver` — har biri yozuvlar ro'yxati `{ name, type, value, ttl, storedAt, expiresAt }`.
  `cached(cache, layer, name, type, t)` — `t` paytdagi tirik yozuv; `cacheView(cache, t)` — jadval uchun oxirgi holat
  (muddati tugaganlari ham). Kesh turlari: `A`, `CNAME`, `NS` (referral), `NX` (negative cache).
- **Tartib:** brauzer keshi (o'chirilishi mumkin) → OS keshi → resolver keshi (CNAME zanjiri bo'ylab) → iterativ so'rov.
- **Iterativ so'rov:** zonaning NS yozuvi keshda bo'lmasa — TLD'ga, TLD'ning NS yozuvi ham bo'lmasa — root'ga.
  Root: `.uz → a.dns.uz` (TTL 48 soat), TLD: `example.uz → ns1.example.uz` (24 soat). Zona — oxirgi ikki yorliq
  (soddalashtirish). Authoritative bir zonadagi CNAME zanjirini bitta javobda beradi; CNAME boshqa zonaga
  ishora qilsa, resolver qidiruvni qaytadan boshlaydi.
- **TTL:** resolver quyi keshlarga **qolgan** TTL'ni beradi; brauzer keshi `browserMaxTtl` (60 s) dan oshmaydi.
- **NXDOMAIN:** nom yo'q — authoritative javobi; zona yo'q — TLD javobi. `negativeTtl` (SOA minimum) bilan keshlanadi.
- **`warm`:** boshqa klientlar 30 s oldin so'ragan nomlar (resolver keshida, xabarlarsiz).
- **`changes`:** authoritative yozuvni vaqt bo'yicha o'zgartiradi. `Lookup.stale` — javob shu paytdagi haqiqiy
  ma'lumotdan farq qilsa (eski kesh).
- **Vaqt:** xabar vaqti — kelgan payti (ms); so'rov vaqti soniyada. Kechikishlar — borib-kelish (RTT).

## Ko'rinish (`view/`)

- `DnsView` — ssenariylar, pleyer, ko'rsatkichlar, ketma-ketlik diagrammasi (6 ustun, oxirgi 14 xabar),
  kesh jadvallari, so'rovlar tarixi (bosilsa — o'sha so'rov oxiriga o'tadi).
- `Caches.tsx` — uchta kesh: qolgan TTL chizig'i, tugagan yozuvlar xira, joriy xabarda yozilganlari ajratilgan.
- `Controls.tsx` — so'rov qo'shish (nom + qancha vaqtdan keyin), keshlarni yoqish/o'chirish, `www` TTL,
  negative cache TTL, kechikishlar. O'zgarishdan keyin natija oxirigacha ko'rsatiladi.

## Ssenariylar (`presets.ts`)

| id | Nima ko'rsatadi |
| --- | --- |
| `cold` | to'liq zanjir: root → TLD → authoritative, uch keshga yozish |
| `warm` | resolver keshidan javob (qolgan TTL), NS keshi root va TLD'ni o'tkazib yuboradi, brauzer keshi |
| `ttl-expiry` | TTL 30 s: keshdan, keyin tugash va faqat authoritative'ga so'rov |
| `cname` | CNAME boshqa zonaga (`.net`), CDN qisqa TTL, CNAME keshda qolib A tugashi |
| `change` | IP o'zgardi, OS keshi eski IP'ni beradi, TTL tugagach yangi |
| `nxdomain` | NXDOMAIN va negative cache |

Izohlar shartlarga bog'langan (`inLookup(n, pred)`), tick'larni `scenario()` hisoblaydi.

## Ulashish

`{ sc, t }` yoki o'z sozlamasi bilan `{ sc: null, cfg, t }` (`isDnsConfig` tekshiradi).

## Testlar (`model.test.ts`)

Zanjir tartibi va vaqti, kesh qatlamlari, hit tartibi (brauzer → OS → resolver), iliq resolver va NS keshi,
CNAME boshqa zonaga, NXDOMAIN va negative cache, TTL kamayishi va tugashi, qolgan TTL va brauzer chegarasi,
TTL tugagach faqat authoritative, o'zgarish va eski kesh, ssenariy izohlari, konfiguratsiya tekshiruvi.
