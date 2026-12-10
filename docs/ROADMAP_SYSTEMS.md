# Dev Visualiser: yangi tizim simulyatsiyalari rejasi (11–25-qadamlar)

Bu reja [ROADMAP.md](ROADMAP.md) dagi 10 qadamning davomi. Maqsad: tarmoq, ma'lumotlar bazasi,
taqsimlangan tizimlar va infratuzilma bo'yicha 14 ta yangi simulyatsiya qo'shish.

**Ish tartibi (o'zgarmaydi):**
- Har bir qadam alohida branch (`claude/step-N-*`) va alohida PR, `main` ga.
- Qadam tugagach to'xtaymiz va keyingisiga ruxsat so'raymiz.
- Har bir qadamda: model (sof funksiyalar, UI'siz) + unit testlar, ko'rinish, ssenariylar,
  kamida bitta dars (`src/learn/lessons.ts`), katalog yozuvi, `docs/` dagi qisqa hujjat,
  ulashish (`useVizAdapter`) va PNG eksport ishlashi, yorug'/qorong'i rejim va mobil ko'rinish.
- CI yashil bo'lishi shart: lint, typecheck, test, build.

**Ikki xil simulyatsiya turi** (mavjud kod asosida):
- **Uzluksiz (dvigatel)** — `SimulationEngine` ustida, tick bo'yicha, slider'lar, chaos va
  real vaqt grafiklari bilan (Kafka, RabbitMQ, Redis kabi). Ssenariylar `scenario@1` formatida.
- **Chekli (trace)** — oxiri bor jarayon oldindan hisoblanadi va `FiniteEngine` orqali
  qadamma-qadam o'ynatiladi (Event Loop kabi). Handshake, DNS, B-tree, Docker build shunday bo'ladi.

## Umumiy ko'rinish

| Qadam | Simulyatsiya | Tur | Bo'lim |
| --- | --- | --- | --- |
| 11 | Umumiy poydevor (so'rov oqimi to'plami, katalog bo'limlari) | — | — |
| 12 | Nginx / load balancer | dvigatel | Tarmoq |
| 13 | Circuit breaker, retry va backoff | dvigatel | Taqsimlangan |
| 14 | Rate limiter algoritmlari | dvigatel | Taqsimlangan |
| 15 | PostgreSQL tranzaksiyalari (MVCC, izolyatsiya, deadlock) | chekli | Ma'lumotlar bazasi |
| 16 | PostgreSQL B-tree indeks | chekli | Ma'lumotlar bazasi |
| 17 | Replikatsiya va failover | dvigatel | Ma'lumotlar bazasi |
| 18 | Sharding va consistent hashing | dvigatel | Ma'lumotlar bazasi |
| 19 | Raft consensus | dvigatel | Taqsimlangan |
| 20 | TCP, TLS va HTTP/1.1 vs HTTP/2 | chekli | Tarmoq |
| 21 | DNS resolution | chekli | Tarmoq |
| 22 | CDN | dvigatel | Tarmoq |
| 23 | Docker image qatlamlari va build kesh | chekli | Infra |
| 24 | Kubernetes (scheduling, HPA, rolling deploy) | dvigatel | Infra |
| 25 | O'quv yo'llari va yakuniy sayqal | — | — |

Tartib sababi: 12–14 bitta "so'rov oqimi" poydevoridan foydalanadi va eng tez natija beradi;
15–18 ma'lumotlar bazasi bloki; 19 replikatsiyadan keyin tushunarliroq; 20–22 tarmoq bloki
(DNS va CDN bir-biriga bog'liq); 23–24 infra oxirida, chunki eng katta qadamlar.

---

## 11-qadam. Umumiy poydevor

12, 13, 14, 17, 22, 24-qadamlar bir xil narsalarni talab qiladi: so'rovlar, tugunlar, kechikish
va foizlik (percentile) metrikalar. Ularni bir marta yozamiz.

- **So'rov oqimi to'plami** (`src/sim/requests`): `Request` (id, yaratilgan vaqt, manzil, holat),
  tugun xizmat vaqti taqsimoti (doimiy / eksponensial / uzun dum), ulanish kechikishi,
  timeout, navbat sig'imi. Sof funksiyalar, dvigatelga bog'liq emas.
- **Metrikalar**: p50/p95/p99 kechikish (sirpanuvchi oyna), throughput, xato ulushi,
  tugun bandligi. Grafik komponentlari mavjud dataviz palitrasi (`--series-N`) bilan.
- **Ketma-ketlik diagrammasi** (sequence diagram) komponenti: 20, 21, 15-qadamlar uchun
  (ishtirokchilar ustunlari, vaqt bo'yicha strelkalar, joriy qadam belgilanadi).
- **Katalog bo'limlari**: `system` kategoriyasi ichida bo'limlar (Xabar almashish, Tarmoq,
  Ma'lumotlar bazasi, Taqsimlangan tizimlar, Infra). Bosh sahifa va sidebar bo'lim bo'yicha
  guruhlaydi. 12–24-qadamlar katalogga `planned` holatida qo'shiladi ("Rejada" belgisi).
- **Qabul mezonlari:** to'plam uchun testlar (percentile hisobi, timeout, navbat to'lishi);
  mavjud vizualizatsiyalar o'zgarmay ishlaydi; bosh sahifada yangi bo'limlar va "Rejada" kartalar.
- **Holat:** tayyor, batafsil: [SIM_KIT.md](SIM_KIT.md).

## 12-qadam. Nginx / load balancer — `/viz/load-balancer`

- **Model:** klientlar (so'rov tezligi, portlash), Nginx (upstream ro'yxati), 3–8 backend
  (har biriga sig'im, xizmat vaqti, og'irlik `weight`).
- **Algoritmlar:** round-robin, weighted round-robin, least-conn, ip-hash (sticky), random two
  choices. Algoritmni ishlash paytida almashtirish mumkin.
- **Health check:** passive (`max_fails`, `fail_timeout`) va active (har N soniyada tekshiruv),
  server qayta qo'shilganda "slow start".
- **Rate limiting:** `limit_req` (leaky bucket, `burst`, `nodelay`), ortiqcha so'rov 503/429.
- **Ko'rinish:** klient → Nginx → backend'lar grafi, so'rovlar animatsiyasi, har backend ustida
  faol ulanishlar va navbat, grafiklar: backend bo'yicha yuk, p95/p99, xatolar.
- **Chaos:** backend'ni yiqitish, sekinlashtirish (GC pauza), trafik portlashi.
- **Ssenariylar (6):** round-robin vs least-conn (bitta sekin backend), sekin server yiqilishi va
  health check, ip-hash va issiq klient, og'irliklar bilan kanareyka (10%), `limit_req` portlashda,
  hamma backend band → navbat va timeout.
- **Qabul mezonlari:** har algoritm uchun taqsimot testlari (masalan round-robin teng, least-conn
  sekin serverga kamroq); yiqilgan backend'ga `fail_timeout` davomida so'rov yuborilmaydi;
  seed bir xil → natija bir xil; kamida 1 dars.
- **Holat:** tayyor (7 ssenariy, 4 qadamli dars), batafsil: [LOAD_BALANCER.md](LOAD_BALANCER.md).

## 13-qadam. Circuit breaker, retry va backoff — `/viz/resilience`

- **Model:** A → B → C xizmatlar zanjiri. Har chaqiruvda timeout, retry soni, backoff turi
  (doimiy, eksponensial, eksponensial + jitter), circuit breaker.
- **Circuit breaker holatlari:** Closed → Open (xato ulushi chegarasi, minimal so'rovlar soni,
  sirpanuvchi oyna) → Half-open (sinov so'rovlari) → Closed/Open. Holat mashinasi diagrammasi.
- **Qo'shimcha:** bulkhead (ulanishlar limiti), fallback javob, retry budget.
- **Ko'rinish:** xizmatlar grafi, har bog'lanishda breaker holati (rang), urinishlar animatsiyasi,
  grafiklar: C ga tushayotgan haqiqiy yuk (retry'lar bilan), xato ulushi, kechikish.
- **Ssenariylar (6):** retry'siz vs retry bilan (yuk ko'payishi), retry storm va kaskadli yiqilish,
  jitter'siz thundering herd vs jitter bilan, breaker C ni himoya qiladi va tiklanishga imkon beradi,
  noto'g'ri timeout (juda uzun → thread'lar tugaydi), fallback bilan foydalanuvchi xato ko'rmaydi.
- **Qabul mezonlari:** holat mashinasi uchun to'liq testlar (har o'tish); retry yukni
  `1 + retries` martagacha oshirishi testda; jitter tiklanish vaqtidagi cho'qqini kamaytirishi
  ssenariyda ko'rinadi.
- **Holat:** tayyor (6 ssenariy, 4 qadamli dars), batafsil: [RESILIENCE.md](RESILIENCE.md).

## 14-qadam. Rate limiter algoritmlari — `/viz/rate-limiter`

- **Algoritmlar:** token bucket, leaky bucket, fixed window, sliding window log, sliding window
  counter. Bir xil trafik bir vaqtda 2–3 algoritmga beriladi (yonma-yon taqqoslash).
- **Ko'rinish:** paqir to'lishi/oqishi animatsiyasi, oyna chegaralari vaqt chizig'ida,
  o'tkazilgan va rad etilgan so'rovlar grafigi.
- **Taqsimlangan variant:** bir nechta API instance va umumiy hisoblagich (Redis kabi) vs lokal
  hisoblagich, shu sababli limitdan oshib ketish.
- **Ssenariylar (5):** oyna chegarasidagi portlash (fixed window 2x o'tkazadi), token bucket
  portlashga ruxsat beradi, leaky bucket tekis chiqish, ko'p klient (har biriga alohida limit),
  lokal hisoblagichlar bilan taqsimlangan limit buzilishi.
- **Qabul mezonlari:** har algoritm uchun aniq testlar (chegara holatlari, oyna o'tishi); taqqoslash
  rejimida bir xil kirish oqimi ishlatilishi tasdiqlangan.
- **Holat:** tayyor (5 ssenariy, 4 qadamli dars), batafsil: [RATE_LIMITER.md](RATE_LIMITER.md).

## 15-qadam. PostgreSQL tranzaksiyalari — `/viz/postgres-tx`

- **Model (chekli):** 2–3 tranzaksiya, har biri SQL'ga o'xshash qadamlar ro'yxati (`BEGIN`,
  `SELECT`, `UPDATE`, `INSERT`, `SELECT ... FOR UPDATE`, `COMMIT`, `ROLLBACK`). Foydalanuvchi
  qadamlarni tartiblaydi (qaysi tranzaksiya qachon), simulyator natijani hisoblaydi.
- **MVCC:** qator versiyalari (`xmin`/`xmax`), snapshot, ko'rinish qoidalari; VACUUM ko'rinishi.
- **Izolyatsiya darajalari:** Read Committed, Repeatable Read, Serializable (SSI, soddalashtirilgan).
  Anomaliyalar: non-repeatable read, phantom, lost update, write skew, serialization failure.
  (PostgreSQL'da dirty read yo'qligi alohida ko'rsatiladi.)
- **Qulflar:** qator qulflari, kutish grafi (wait-for graph), deadlock aniqlash va bitta
  tranzaksiyani bekor qilish.
- **Ko'rinish:** tranzaksiyalar ustunlarda (ketma-ketlik diagrammasi), jadval qatorlari versiyalari
  bilan, qulflar va kutish grafi.
- **Ssenariylar (7):** non-repeatable read (RC), RR da yo'qolishi, phantom, lost update va
  `FOR UPDATE` bilan yechim, write skew (shifokorlar navbatchiligi) va Serializable, klassik
  deadlock, uzun tranzaksiya VACUUM'ni to'xtatadi.
- **Qabul mezonlari:** har anomaliya uchun test: kerakli darajada paydo bo'ladi, yuqori darajada
  yo'q; deadlock aniqlanadi va bitta tranzaksiya bekor qilinadi.
- **Holat:** tayyor (8 ssenariy, 4 qadamli dars), batafsil: [POSTGRES_TX.md](POSTGRES_TX.md).

## 16-qadam. PostgreSQL B-tree indeks — `/viz/btree`

- **Model (chekli):** B-tree (sozlanadigan tartib, masalan 3–6 kalit tugunga), insert (tugun
  bo'linishi, ildiz o'sishi), qidiruv, diapazon qidiruvi (barglar zanjiri), delete (soddalashtirilgan).
- **Seq scan vs index scan:** jadval sahifalari va o'qilgan sahifalar soni, selektivlik ortganda
  index scan foydasi yo'qolishi; composite indeks va ustunlar tartibi (oddiy misolda).
- **Ko'rinish:** daraxt, qidiruv yo'li belgilanadi, bo'linish animatsiyasi, "o'qilgan sahifalar" hisoblagichi.
- **Ssenariylar (5):** ketma-ket kalitlar qo'shish, tasodifiy kalitlar, nuqtaviy qidiruv, diapazon
  qidiruvi, past selektivlik (seq scan yutadi).
- **Qabul mezonlari:** daraxt invariantlari testlarda (tartiblangan, barglar bir chuqurlikda,
  tugun to'lishi chegarasi); minglab tasodifiy insert'dan keyin barcha kalitlar topiladi.
- **Holat:** tayyor (5 ssenariy, 4 qadamli dars), batafsil: [BTREE.md](BTREE.md).

## 17-qadam. Replikatsiya va failover — `/viz/replication`

- **Model:** 1 leader + 2–4 follower, WAL oqimi, replikatsiya kechikishi (tarmoq + qo'llash tezligi).
  Rejimlar: asinxron, sinxron, kvorum (`synchronous_standby_names` kabi).
- **O'qish:** leader'dan yoki follower'dan; "o'z yozganingni o'qish" (read-your-writes) buzilishi.
- **Failover:** leader yiqilishi, eng yangi follower tanlanishi, asinxron rejimda yo'qolgan yozuvlar,
  eski leader qaytganda split-brain va fencing.
- **Ko'rinish:** tugunlar, WAL pozitsiyalari (LSN) chiziqda, kechikish grafigi, klient so'rovlari.
- **Ssenariylar (6):** asinxron kechikish va eski ma'lumot o'qish, sinxron rejimda yozish
  sekinlashishi, follower yiqilsa sinxron rejim bloklanadi, leader yiqilishi va yo'qolgan yozuvlar,
  split-brain, og'ir analitik so'rov follower'ni orqada qoldiradi.
- **Qabul mezonlari:** sinxron rejimda tasdiqlangan yozuv failover'dan keyin yo'qolmasligi testda;
  asinxron rejimda yo'qolishi mumkinligi ssenariyda ko'rinadi.
- **Holat:** tayyor (6 ssenariy, 5 qadamli dars), batafsil: [REPLICATION.md](REPLICATION.md).

## 18-qadam. Sharding va consistent hashing — `/viz/sharding`

- **Model:** kalitlar oqimi, shard'lash usullari: `hash % N`, diapazon (range), consistent hashing
  (halqa, virtual tugunlar soni sozlanadi).
- **Hodisalar:** tugun qo'shish/olib tashlash → qaysi kalitlar ko'chishi; hot shard; qayta
  muvozanatlash (rebalancing) davomida trafik.
- **Ko'rinish:** hash halqasi (tugunlar va virtual tugunlar), kalitlar nuqta sifatida,
  ko'chayotgan kalitlar belgilanadi; tugunlar bo'yicha yuk gistogrammasi.
- **Ssenariylar (5):** `hash % N` da tugun qo'shish (deyarli hamma kalit ko'chadi) vs consistent
  hashing (~1/N), virtual tugunlar tekislaydi, range sharding va ketma-ket ID'lar (hot shard),
  issiq kalit, tugun yiqilishi.
- **Qabul mezonlari:** ko'chgan kalitlar ulushi testda: modulo ~ (N/(N+1)), consistent ~ 1/(N+1)
  (tolerantlik bilan); virtual tugunlar ko'payganda yuk dispersiyasi kamayadi.
- **Holat:** tayyor (5 ssenariy, 4 qadamli dars), batafsil: [SHARDING.md](SHARDING.md).

## 19-qadam. Raft consensus — `/viz/raft`

- **Model:** 3–7 tugun, holatlar: follower / candidate / leader, term'lar, tasodifiy saylov timeout
  (seed'li RNG), `RequestVote`, `AppendEntries`, heartbeat, log replikatsiyasi va commit index.
- **Tarmoq:** xabar kechikishi, yo'qolishi, partition (tugunlarni guruhlarga ajratish).
- **Ko'rinish:** tugunlar doira bo'ylab, timeout halqasi, xabarlar strelkalar bilan, har tugun logi
  (term rangida), commit chizig'i.
- **Ssenariylar (6):** oddiy saylov, leader yiqilishi va qayta saylov, split vote, partition
  (ozchilikdagi leader commit qila olmaydi), partition tuzalgach log moslashuvi, klient yozuvlari
  replikatsiyasi.
- **Qabul mezonlari:** xavfsizlik testlari ko'p seed'da: bir term'da ikki leader yo'q, commit
  qilingan yozuv yo'qolmaydi, log'lar mos keladi (Log Matching). Kafka KRaft'ga havola.
- **Holat:** tayyor (6 ssenariy, 5 qadamli dars), batafsil: [RAFT.md](RAFT.md).

## 20-qadam. TCP, TLS va HTTP — `/viz/http`

- **Model (chekli):** TCP 3-way handshake (SYN, SYN-ACK, ACK), ma'lumot va ACK, yopish (FIN),
  TLS 1.3 handshake (1-RTT; TLS 1.2 bilan taqqoslash 2-RTT), HTTP/1.1 (keep-alive, head-of-line
  blocking, 6 ulanish limiti) va HTTP/2 (bitta ulanishda multiplexing).
- **Parametrlar:** RTT, paket yo'qolishi (qayta yuborish), resurslar soni va hajmi.
- **Ko'rinish:** klient–server ketma-ketlik diagrammasi; sahifa yuklanishi uchun "waterfall" grafigi.
- **Ssenariylar (5):** birinchi ulanish (TCP + TLS), keep-alive bilan qayta so'rov, 30 ta kichik
  resurs HTTP/1.1 vs HTTP/2, yuqori RTT (mobil tarmoq), paket yo'qolishi.
- **Qabul mezonlari:** RTT soni testlarda (TCP 1, TLS 1.3 1, TLS 1.2 2); HTTP/2 waterfall'i
  HTTP/1.1 dan qisqa bo'lishi ssenariyda.
- **Holat:** tayyor (5 ssenariy, 5 qadamli dars), batafsil: [HTTP.md](HTTP.md).

## 21-qadam. DNS resolution — `/viz/dns`

- **Model (chekli):** brauzer keshi → OS keshi → rekursiv resolver → root → TLD → authoritative.
  Har bosqichda TTL bilan kesh; CNAME zanjiri; NXDOMAIN (negative cache).
- **Ko'rinish:** ketma-ketlik diagrammasi + kesh jadvallari (qolgan TTL bilan), umumiy vaqt.
- **Ssenariylar (5):** sovuq kesh (to'liq zanjir), iliq kesh (resolver javobi), TTL tugashi,
  CNAME (CDN'ga yo'naltirish, 22-qadamga ko'prik), DNS o'zgarishi va eski TTL tufayli kechikish.
- **Qabul mezonlari:** kesh hit/miss mantig'i testlarda; TTL vaqt bo'yicha kamayadi va tugaydi.
- **Holat:** tayyor (6 ssenariy, 5 qadamli dars), batafsil: [DNS.md](DNS.md).

## 22-qadam. CDN — `/viz/cdn`

- **Model:** bir nechta mintaqa (edge PoP), foydalanuvchilar mintaqalarda, origin server.
  Edge kesh (TTL, `Cache-Control`, sig'im va LRU), origin shield (ixtiyoriy), purge.
- **Ko'rinish:** xarita uslubidagi sxema (mintaqalar), har edge'da hit ratio, origin'ga tushayotgan
  yuk grafigi, foydalanuvchi kechikishi mintaqa bo'yicha.
- **Ssenariylar (5):** sovuq start va qizish, origin shield bilan origin yuki kamayishi, purge →
  origin'ga to'lqin, `no-store` noto'g'ri sozlangan (hammasi origin'ga), virusli kontent (hot object).
- **Qabul mezonlari:** hit ratio va origin yuki testlarda; shield yoqilganda bitta obyekt uchun origin'ga
  keladigan miss'lar mintaqalar sonidan bittaga tushadi.
- **Holat:** tayyor (5 ssenariy, 5 qadamli dars), batafsil: [CDN.md](CDN.md).

## 23-qadam. Docker image qatlamlari va build kesh — `/viz/docker`

- **Model (chekli):** soddalashtirilgan Dockerfile (`FROM`, `WORKDIR`, `COPY`, `RUN`, `ENV`, `CMD`)
  parseri; har instruksiya qatlam; kesh kaliti (oldingi qatlam + instruksiya + fayllar xeshi).
  Fayllar o'zgarishini tanlash (`package.json` yoki `src/`).
- **Ko'rinish:** Dockerfile muharriri (`src/ui/CodeEditor.tsx`), qatlamlar steki (hajmi, kesh
  hit/miss), build vaqti; multi-stage build'da yakuniy image hajmi.
- **Ssenariylar (5):** noto'g'ri tartib (`COPY . .` oldin → har o'zgarishda `npm install`),
  to'g'ri tartib, multi-stage (hajm kamayishi), `.dockerignore` yo'q, bazaviy image yangilanishi.
- **Qabul mezonlari:** kesh invalidatsiyasi testlarda (o'zgargan qatlamdan keyingi hammasi qayta
  quriladi); noto'g'ri sintaksis uchun aniq xato xabari.
- **Holat:** tayyor (5 ssenariy, 5 qadamli dars), batafsil: [DOCKER.md](DOCKER.md).

## 24-qadam. Kubernetes — `/viz/kubernetes`

- **Model:** node'lar (CPU/xotira), deployment (replicas, requests/limits), scheduler (filtrlash
  + baholash), pod holatlari (Pending, Running, CrashLoopBackOff, Terminating), readiness/liveness,
  Service orqali trafik faqat tayyor pod'larga.
- **HPA:** CPU bo'yicha masshtablash (maqsad foizi, stabilizatsiya oynasi), cluster autoscaler
  (soddalashtirilgan: yangi node qo'shilishi kechikish bilan).
- **Rolling deploy:** `maxSurge`, `maxUnavailable`, readiness yo'q bo'lsa xatolar, rollback.
- **Ko'rinish:** node'lar qutilar sifatida, ichida pod'lar (holat rangida), resurs bandligi,
  replika soni va CPU grafigi.
- **Chaos:** node'ni yiqitish, pod'ni o'ldirish, xotira oqishi (OOMKilled).
- **Ssenariylar (6):** sig'im yetmaydi → Pending, trafik o'sishi va HPA, rolling deploy (to'g'ri),
  readiness probe'siz deploy → xatolar, buzuq versiya → CrashLoopBackOff va rollback, node yiqilishi.
- **Qabul mezonlari:** scheduler pod'ni resurs yetmaydigan node'ga qo'ymaydi (test); rolling deploy
  `maxUnavailable` ni buzmaydi (test); HPA replikalarni chegaralar ichida o'zgartiradi.
- **Holat:** tayyor (7 ssenariy, 6 qadamli dars), batafsil: [KUBERNETES.md](KUBERNETES.md).

## 25-qadam. O'quv yo'llari va yakuniy sayqal

- `/learn` da mavzular bo'yicha yo'llar: "Backend asoslari" (HTTP, DNS, load balancer, rate limiter),
  "Ma'lumotlar bazasi" (tranzaksiya, B-tree, replikatsiya, sharding), "Ishonchlilik" (circuit breaker,
  Raft, CDN), "Infra" (Docker, Kubernetes).
- Vizualizatsiyalar orasida havolalar (masalan DNS → CDN, replikatsiya → Raft → Kafka KRaft).
- Mobil ko'rinish, yorug'/qorong'i rejim, PWA kesh ro'yxati va bundle hajmini tekshirish
  (yangi sahifalar lazy-load).
- ROADMAP.md va katalogdagi holatlar yangilanadi.
- **Natija:** 14 ta yangi simulyatsiya bir tizim sifatida ishlaydi.
- **Holat:** tayyor. `/learn` da 5 ta o'quv yo'li (4 ta rejadagi + "JavaScript va navbatlar"; har dars
  bitta yo'lda), dars oxirida yo'ldagi keyingi darsga havola, har vizualizatsiya sahifasida "Bog'liq mavzular"
  (`src/catalog/related.ts`). Mobil (390 px) va qorong'i rejim tekshirildi, PWA barcha chunk'larni avtomatik
  keshlaydi (`build/pwa.ts`), simulyatsiyalar lazy-load. Kirish chunk'i ~130 KB gzip (darslar matni bilan).
  Batafsil: [LEARNING.md](LEARNING.md#oquv-yollari).

---

## Hali kirmagan g'oyalar (keyinroq)

Redis pub/sub, GIF eksport, gRPC/WebSocket, OAuth/JWT oqimi, Elasticsearch inverted index,
LSM-tree (Cassandra/RocksDB), service mesh, Saga/outbox pattern.
