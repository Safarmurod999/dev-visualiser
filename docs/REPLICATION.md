# Replikatsiya va failover (17-qadam) — `/viz/replication`

Kod: `src/visualisations/replication`. Tick modeli (`SimulationEngine`, 50 ms tick), PostgreSQL
streaming replikatsiyasi va Patroni uslubidagi failover'ga yaqin, lekin soddalashtirilgan.

## Model (`model.ts`)

- **Tugunlar:** 1 lider + 2–4 follower (`n1..n5`). Har tugun o'z WAL logini saqlaydi: yozuv
  `{ lsn, term, client, value, t, acked }`. LSN = logdagi tartib raqami.
- **Yozuvlar:** Poisson oqimi (`writeRate`), har klient o'z kalitiga (`user:k`) ortib boruvchi versiya
  yozadi. Lider yozuvni darhol o'z logiga qo'shadi va qo'llaydi.
- **WAL oqimi:** har tick lider har followerga oxirgi LSN gacha "paket" yuboradi; u tugunning
  `delayMs` (±15%) kechikishi bilan yetib boradi (`received` = flush). Tasdiq xuddi shu kechikish bilan
  qaytadi (`confirmed`). Follower WAL'ni `applyRate` (yozuv/s) tezligida qo'llaydi (`applied` = replay);
  o'qishlar faqat qo'llangan holatni ko'radi.
- **Commit tasdig'i:**
  - `async` — lokal commit (2 ms) dan keyin;
  - `sync` — `syncStandby` (agar u lider bo'lsa — birinchi follower) tasdiqlagach;
  - `quorum` — istalgan `quorum` ta follower tasdiqlagach (`ANY k`), k-chi tasdiq vaqti hisoblanadi.
  - Tasdiq `writeTimeoutMs` ichida kelmasa — klientga timeout (yozuv baribir logda qoladi).
- **O'qishlar (read-after-write):** klient tasdiqdan `readDelayMs` keyin o'z kalitini o'qiydi.
  `leader` — liderdan; `follower` — tasodifiy followerdan; `ryw` — qo'llangan LSN'i yozuvnikidan katta
  yoki teng followerdan, bo'lmasa liderdan. Ko'rilgan qiymat klientga tasdiqlangandan kichik bo'lsa —
  **eskirgan o'qish**.
- **Analitik so'rov:** followerda WAL qo'llashni berilgan vaqtga to'xtatadi (`max_standby_streaming_delay`
  ziddiyati). WAL qabul qilinishda davom etadi, lag o'sadi.
- **Tugun buzilishi:** `crash` (o'chadi), `partition` (monitor va boshqa tugunlardan uziladi). Liderda
  ikkalasi ham yo'ldagi barcha WAL paketlari va tasdiqlarni yo'qotadi.
- **Lag (grafik):** followerda hali qo'llanmagan eng eski yozuv liderda qancha vaqt oldin yozilgan (ms).
- **WAL tozalash:** lider logi 1600 yozuvdan oshsa, oxirgi 800 tasidan oldingisi o'chiriladi
  (`wal_keep_size`). Kerakli WAL o'chirilgan followerga to'liq **basebackup** qilinadi.

## Failover

- **Monitor** lider ishlamayotganini yoki ajralganini ko'radi va `failoverAfterMs` kutadi
  (`autoFailover`). Keyin ishlayotgan, ajralmagan followerlardan **eng ko'p `received`** li ko'tariladi
  (`term++`). U qabul qilgan, lekin qo'llamagan WAL'ni oxirigacha qo'llaydi.
- Eski liderda bor, yangi liderda yo'q va **klientga tasdiqlangan** yozuvlar — **yo'qolgan yozuvlar**
  (`totals.lost`, `term:lsn` bo'yicha bir marta sanaladi).
- Qolgan followerlar yangi liderga ulanadi. Har qayta ulanishda (**rejoin**) umumiy prefiks topiladi,
  undan keyingi yozuvlar kesiladi (`pg_rewind`), store qayta tiklanadi.
- **Eski lider:**
  - ishlayotgan va ulangan bo'lsa (qo'lda `promote` — switchover) — darhol follower bo'ladi;
  - ajralgan va `fencing` yoqilgan — **STONITH**: majburan o'chiriladi;
  - ajralgan va `fencing` o'chirilgan — o'zini lider deb biladi (**split-brain**). `staleClients` ta
    klient (eski manzilni keshlagan, u bilan bir zonada) unga yozishda davom etadi. Tarmoq tiklanganda
    yuqoriroq term'ni ko'rib tushadi va bo'linish paytidagi yozuvlari kesiladi.
- Sync/kvorum rejimida ajralgan eski lider hech narsani tasdiqlay olmaydi (follower yo'q) — split-brain
  yozuvlari bo'lmaydi.

## Kafolatlar (testlarda)

- Sync va kvorum rejimida lider o'chganda **birorta ham tasdiqlangan yozuv yo'qolmaydi** (4 seed bilan).
- Async rejimda (`leader-crash-async`) yo'qolgan yozuvlar > 0, keyingi kvorum failover'da esa o'zgarmaydi.
- Fencing'siz split-brain'da ikki lider bo'ladi va yozuvlar keyin yo'qoladi; fencing bilan — bitta lider.
- Determinizm va `seek`.

## Ssenariylar (`presets.ts`)

| id | Nima ko'rsatadi |
| --- | --- |
| `async-stale-read` | Followerdan o'qish eskirgan qiymat beradi; read-your-writes tuzatadi |
| `sync-latency` | Uzoq sync standby commit'ni ~250 ms ga sekinlashtiradi; kvorum ANY 1 tezlashtiradi |
| `sync-blocked` | Yagona sync standby o'lsa yozish to'xtaydi; kvorumga o'tish tiklaydi |
| `leader-crash-async` | Async'da lider o'limi tasdiqlangan yozuvlarni yo'qotadi; kvorumda yo'qotmaydi |
| `split-brain` | Fencing'siz ikki lider va yo'qolgan yozuvlar; fencing bilan STONITH |
| `analytics-lag` | Og'ir so'rov follower replay'ini to'xtatadi; read-your-writes uni chetlab o'tadi |

## Ko'rinish (`view/`)

- **Tugun kartalari:** rol, term, holat belgilari (sync standby, kvorum a'zosi, ajralgan, analitika),
  `received`/`applied`, lag; tugmalar: o'chirish/yoqish, ajratish/qaytarish, analitika, lider qilish.
- **LSN chizig'i:** oxirgi 80 LSN oynasi, har tugun uchun qo'llangan (tugun rangi), qabul qilingan
  (kulrang) va liderda yo'q (qizil) qismlar, lider pozitsiyasi chizig'i.
- **Klient jadvali:** har kalit uchun tasdiqlangan versiya va har tugundagi qiymat (sariq — eskirgan,
  qizil — liderda ham yo'q).
- Grafiklar: yozish kechikishi (p50/p95/p99), follower lag'i, yozuvlar/xatolar, eskirgan o'qishlar %.

## Soddalashtirishlar

- Tranzaksiyalar yo'q: har yozuv bitta kalitga bitta commit.
- Tarmoq kechikishi faqat lider → tugun yo'nalishida sozlanadi; followerlar o'zaro bog'lanmaydi
  (kaskad replikatsiya yo'q).
- Monitorning o'zi (DCS, Patroni lock) ishdan chiqmaydi va har doim to'g'ri ko'radi.
- Rewind store'ni lider logidan tiklaydi; juda eski divergensiyada basebackup qilinadi.
