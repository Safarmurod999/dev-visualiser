# Umumiy poydevor (11-qadam)

12–24-qadamlardagi simulyatsiyalar uchun qayta ishlatiladigan qismlar. Reja: [ROADMAP_SYSTEMS.md](ROADMAP_SYSTEMS.md).

## So'rov oqimi to'plami — `src/sim/requests`

Sof funksiyalar, React'ga bog'liq emas. Vaqt **ms** da (model o'z `TICK_MS` i bilan ko'paytiradi).
Holat oddiy obyekt, funksiyalar uni joyida o'zgartiradi (dvigatel qoidasi, [ENGINE.md](ENGINE.md)).
Tasodif faqat `ctx.rng` orqali.

| Fayl | Nima bor |
| --- | --- |
| `dist.ts` | `Distribution`: `constant`, `uniform`, `exponential`, `long-tail` (median + p99, lognormal). `sample`, `mean`, `describe` |
| `server.ts` | `createServer` (concurrency, navbat sig'imi, xizmat vaqti, `slowdown`, `errorRate`), `admit`, `advance`, `crash`, `recover`, `utilisation`, `load` |
| `metrics.ts` | sirpanuvchi oyna: `record`/`recordCompletion`, `summarize` → p50/p95/p99, throughput, xato ulushi; `percentile` (nearest-rank), `pushHistory` |

So'rov natijalari (`Completion.status`):
- `ok` — deadline ichida muvaffaqiyatli;
- `error` — server xato qaytardi;
- `late` — bajarildi, lekin deadline'dan keyin (klient allaqachon voz kechgan, ish behuda ketdi);
- `timeout` — navbatda kutib, deadline o'tdi;
- `dropped` — server yiqilganda yo'qoldi.

`advance(server, now)` tugagan so'rovlarni vaqt tartibida yakunlaydi va bo'shagan joyga navbatdagi
so'rovni **aynan bo'shagan paytda** oladi, shuning uchun natija tick uzunligiga bog'liq emas.

```ts
const s = createServer({ id: 'web-1', concurrency: 4, queueLimit: 50, serviceTime: { kind: 'long-tail', median: 30, p99: 300 } })
admit(s, { id: 1, createdAt: now, deadline: now + 1000, source: 'c1', attempt: 1 }, now, ctx.rng)
for (const c of advance(s, now, ctx.rng)) recordCompletion(state.window, c)
const m = summarize(state.window, now) // { p50, p95, p99, throughput, errorRate, ... }
```

## Grafiklar — `src/ui/charts.tsx`, `src/ui/chartConfig.ts`

- `MetricChart` — bitta o'qli chiziqli grafik (seriyalar ro'yxati bilan), ekran o'quvchilar uchun
  oxirgi qiymatlar jadvali bor.
- `LatencyChart` — p50/p95/p99. Ranglar `--pct-50/95/99` (bitta ko'k rang, och → to'q;
  yorug' va qorong'i rejim uchun alohida, dataviz validatoridan o'tgan).
- Turli kategoriyalar uchun `--series-1..4`. Ikki o'qli grafik ishlatilmaydi.

## Ketma-ketlik diagrammasi — `src/ui/SequenceDiagram.tsx`

Ishtirokchilar ustunlarda, xabarlar yuqoridan pastga. Turlari: `request`, `response` (uzuq chiziq),
`error` (qizil), `note` (izoh). `current` — joriy qadam (belgilanadi), `future: 'dim' | 'hide'`,
`onSelect` — xabarni bosish. 15, 20, 21-qadamlarda ishlatiladi.

## Katalog bo'limlari

`VisualisationMeta.section` (faqat `system` uchun): `messaging`, `runtime`, `network`, `database`,
`distributed`, `infra`. `/systems` sahifasi bo'limlar bo'yicha guruhlaydi (`bySection`).
12–24-qadamlar katalogda `planned` holatida: `/systems` da "Rejada" kartalar, `/viz/<id>` da
"N-qadamda qo'shiladi" degan joy. Bosh sahifada faqat tayyorlari ko'rsatiladi.
Qadam bajarilganda: `status: 'available'` + `registry.ts` ga komponent (test ikkalasini tekshiradi).
