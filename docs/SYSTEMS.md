# Qo'shimcha tizimlar (9-qadam)

Uchala vizualizatsiya ham 2-qadamdagi deterministik dvigatel (`SimulationEngine`) ustida
yozilgan: seed bir xil bo'lsa natija bir xil, orqaga o'tish (seek) va replay ishlaydi.
RabbitMQ va Redis ssenariylari 6-qadamdagi `dev-visualiser/scenario@1` formatida.

## JS Event Loop — `/viz/event-loop`

- `compile.ts`: acorn AST'dan "operatsiyalar" ro'yxati (console.log, setTimeout, queueMicrotask,
  requestAnimationFrame, Promise.resolve/reject, `new Promise`, `.then/.catch/.finally`,
  async/await, `fetch()` (300ms), `delay(ms)`, og'ir ishni ko'rsatuvchi `blockFor(ms)`).
  Qiymatlar hisoblanmaydi — faqat bajarilish tartibi. Sikl/if ichidagi asinxron chaqiruvlar,
  try/catch, setInterval hozircha yo'q (aniq xabar chiqadi).
- `model.ts`: har tick — bitta qadam. Algoritm: stack bo'sh bo'lmaguncha uning operatsiyalari →
  barcha microtask'lar → (kadr vaqti bo'lsa) rAF → bitta macrotask → navbatlar bo'sh bo'lsa
  soat keyingi taymergacha suriladi. Promise holatlari, reaksiyalar, `await` davomi,
  `return <promise>` ga ergashish, unhandled rejection modellashtirilgan.
- `FiniteEngine` (`src/player/finiteEngine.ts`): oxiri bor simulyatsiyani oldindan hisoblab,
  pleyerga "trace" kabi beradi.

## RabbitMQ — `/viz/rabbitmq` (1 tick = 100 ms)

- Exchange: direct / fanout / topic (`*` va `#` naqshlari — `topicMatches`).
- Navbat sozlamalari: consumer'lar, prefetch, qayta ishlash vaqti, xato ehtimoli,
  nack requeue yoki reject, TTL, max-length (drop-head), dead-letter.
- Ack: manual (xabar ish tugagach o'chadi; consumer yiqilsa qayta yetkaziladi) va auto
  (yetkazilganda o'chadi, prefetch ishlamaydi; consumer yiqilsa xabarlar yo'qoladi).
- Chaos: consumer'ni yiqitish (grafda tanlab), trafik portlashi, poison xabar.
- 7 ssenariy: direct, fanout, topic, sekin consumer'lar, poison requeue loop, consumer
  yiqilishi (manual vs auto), TTL + max-length → DLQ.

## Redis — `/viz/redis` (1 tick = 100 ms)

- Cache-aside: hit — ~1ms, miss — DB (sig'imdan oshsa kechikish o'sadi), javob TTL bilan yoziladi.
- Trafik Zipf taqsimotida (`skew`), maxmemory kalitlar sonida.
- Eviction: `noeviction` (OOM), `allkeys-lru`, `allkeys-lfu` (vaqt bilan kamayuvchi hisoblagich),
  `allkeys-random`, `volatile-ttl` — Redis kabi 5 ta tasodifiy namunadan tanlanadi.
- TTL jitter, FLUSHALL (stampede), hot key, oldindan isitish (warmup).
- 6 ssenariy: kesh qizishi, eviction siyosatlari, noeviction/OOM, FLUSHALL stampede,
  bir vaqtda tugaydigan TTL, hot key.

## Rejadan farqi

- Redis pub/sub va HTTP/TCP handshake bu qadamga kirmadi (kesh mavzusi chuqurroq qilindi).
