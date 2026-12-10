# Dev Visualiser: reja (roadmap)

Maqsad: kod va tizimlar (Kafka va boshqalar) qanday ishlashini jonli vizualizatsiya
va simulyatsiya orqali o'rgatadigan web vosita. Hozircha **backend'siz**: hamma narsa
brauzerda ishlaydi, saqlash localStorage/JSON fayl va URL orqali.

**Stek:** React 19 + TypeScript + Vite, React Router, Zustand, Tailwind CSS,
React Flow (diagrammalar), Framer Motion (animatsiya), Recharts/D3 (grafiklar),
CodeMirror (kod muharriri), acorn (JS parser), Vitest (testlar).

**Ish tartibi:** har bir qadam alohida PR. Qadam tugagach, keyingisiga ruxsat so'raladi.

---

## 1-qadam. Loyiha poydevori
- Vite + React + TS, Tailwind, React Router, Zustand, Vitest, oxlint
- Asosiy layout: sidebar, yorug'/qorong'i rejim, bosh sahifa, kategoriya sahifalari
- Vizualizatsiyalar katalogi (`src/catalog`): yangi vizualizatsiya bitta yozuv bilan qo'shiladi
- GitHub Actions CI: lint, typecheck, test, build
- **Natija:** ishlaydigan "qobiq" ilova, CI yashil

## 2-qadam. Simulyatsiya dvigateli (core)
- Diskret hodisalarga asoslangan, **deterministik** dvigatel: `tick`, hodisalar navbati (priority queue), seed'li RNG
- Model interfeysi: `init(config)`, `step(state, events)`, sof funksiyalar (UI'dan mustaqil)
- Snapshot'lar: vaqtda orqaga qaytish (rewind), qayta o'ynatish (replay)
- Pleyer boshqaruvi UI: play/pause, qadam oldinga/orqaga, tezlik (0.25x–8x), timeline slider
- Unit testlar: bir xil seed → bir xil natija
- **Natija:** har qanday tizim simulyatsiyasi uchun umumiy asos

## 3-qadam. Kafka modeli (mantiq, UI'siz)
- Broker'lar, topic'lar, partition'lar, replication factor, leader/ISR
- Producer'lar: tezlik (msg/s), xabar hajmi, key taqsimoti (bir tekis / hot key), `acks` (0/1/all)
- Consumer group'lar: partition taqsimlash (range, round-robin), offset commit, qayta ishlash tezligi
- Lag, retention (vaqt/hajm bo'yicha o'chirish), throughput va latency metrikalari
- Rebalance va leader election mantig'i
- Keng unit testlar
- **Natija:** to'g'ri ishlaydigan Kafka "miyasi"

## 4-qadam. Kafka vizualizatsiyasi
- React Flow asosida diagramma: producer → broker/partition → consumer group
- Xabarlar oqimi animatsiyasi, partition ichidagi log (offset'lar) ko'rinishi
- Element ustiga bosilganda inspector paneli (holat, offset, lag)
- **Natija:** Kafka jonli ko'rinadi va pleyer bilan boshqariladi

## 5-qadam. Jonli boshqaruv va metrikalar paneli
- Slider'lar: producer/consumer soni va tezligi, partition soni, xabar hajmi, `acks`, retention
- Real vaqt grafiklari: throughput, lag (partition bo'yicha), latency, disk band bo'lishi
- Ogohlantirishlar: "lag kritik", "bo'sh consumer", "ISR qisqardi"
- **Natija:** parametrlarni o'zgartirib, ta'sirini darhol ko'rish

## 6-qadam. Ssenariylar va chaos
- Ssenariy formati (JSON): boshlang'ich konfiguratsiya + vaqt bo'yicha hodisalar + izohlar
- Tayyor ssenariylar:
  - producer consumer'dan tez → consumer lag o'sishi, retention xabarlarni o'chirishi
  - consumer'lar partition'dan ko'p → bo'sh consumer'lar
  - consumer qo'shish/o'chirish → rebalance
  - broker yiqilishi → leader election, ISR qisqarishi, `acks=all` bilan bloklanish
  - hot partition, sekin consumer, poison message, at-least-once vs exactly-once
- Chaos tugmalari: broker'ni o'chirish, tarmoqni sekinlashtirish, consumer'ni muzlatish
- Ssenariyni import/eksport (JSON), localStorage'da saqlash
- **Natija:** "nima bo'ladi agar..." savollariga jonli javob

## 7-qadam. JavaScript kodni qadamma-qadam bajarish
- CodeMirror muharriri (Monaco'dan ancha yengil), acorn bilan parsing
- Xavfsiz interpretator (eval'siz, o'zimizning AST interpretatori; qadamlar va chaqiruv chuqurligi limiti bilan) trace yaratadi
- Joriy qator, o'zgaruvchilar (scope'lar), call stack, heap (obyekt/massivlar strelkalar bilan)
- Pleyer (2-qadam) bilan oldinga/orqaga yurish
- **Natija:** "Python Tutor" uslubidagi JS vizualizator

## 8-qadam. Kod → diagramma
- AST'dan flowchart (if/loop/return) va call graph
- Avtomatik joylashtirish (dagre; sikl qaytishlari alohida o'ng yo'lakda), React Flow'da ko'rsatish
- Diagramma tugunini bosganda koddagi qator belgilanadi
- **Natija:** kod tuzilishini grafik ko'rinishda tushunish

## 9-qadam. Qo'shimcha tizimlar
- JS Event Loop, RabbitMQ, Redis (kesh/TTL/eviction) — tayyor, batafsil: [SYSTEMS.md](SYSTEMS.md)
- Keyinroq: Redis pub/sub, HTTP/TCP handshake va boshqalar
- Hammasi 2-qadamdagi dvigatel va 6-qadamdagi ssenariy formatidan foydalanadi
- **Natija:** dvigatel qayta ishlatilishi isbotlanadi, kontent boyiydi

## 10-qadam. O'rganish rejimi, ulashish va deploy
- Yo'naltirilgan darslar (guided tour), kvizlar, "nima bo'ladi agar" savollari — tayyor: 6 ta dars, `/learn` sahifasi ([LEARNING.md](LEARNING.md))
- Ssenariyni URL orqali ulashish (siqilgan holat linkda), PNG eksport — tayyor. GIF eksport keyinroqqa qoldirildi
- Vercel/Netlify'ga deploy, PWA (oflayn ishlash) — sozlamalar va PWA tayyor, deploy qadamlari: [DEPLOY.md](DEPLOY.md)
- **Natija:** ommaga tayyor MVP

---

## Davomi: yangi tizim simulyatsiyalari (11–25-qadamlar)

Nginx, circuit breaker, rate limiter, PostgreSQL, replikatsiya, sharding, Raft, HTTP/TLS, DNS,
CDN, Docker va Kubernetes: [ROADMAP_SYSTEMS.md](ROADMAP_SYSTEMS.md). **Holat:** hammasi tayyor
(14 ta simulyatsiya, 19 ta dars, 5 ta o'quv yo'li).

---

## Keyinroq (backend kerak bo'lganda)
- AI tushuntirish (Claude API): serverless proxy orqali
- Foydalanuvchilar va ssenariylarni ulashish: Supabase (auth + DB)
- Python/Java kabi tillarni haqiqiy bajarish: sandbox server
- Haqiqiy Kafka klasteridan metrikalar o'qish
