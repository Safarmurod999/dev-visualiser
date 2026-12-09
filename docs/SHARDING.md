# Sharding va consistent hashing (18-qadam) — `/viz/sharding`

Kod: `src/visualisations/sharding`. Tick modeli (`SimulationEngine`, 50 ms tick).

## Model (`model.ts`)

- **Kalitlar:** `user:<id>`, boshida `keys` ta (0..K−1). `hash32` — FNV-1a + murmur3 fmix
  (deterministik, ketma-ket ID'larni ham yaxshi sochadi). Halqadagi joy = `hash32 / 2³²`.
- **Tugunlar:** `A..H` (ko'pi 8). Olib tashlangan tugun massivda qoladi (`member: false`), shuning uchun
  rang va indeks tugunga bog'langan bo'lib qoladi.
- **Usullar (`ownerFor`):**
  - `modulo` — `members[hash % N]`;
  - `consistent` — halqa: har a'zo tugunga `vnodes` ta nuqta (`hash("A#3")`), kalit soat yo'nalishidagi
    birinchi nuqta egasiga tegishli (binar qidiruv, oxiridan boshiga aylanadi);
  - `range` — `[lo, hi)` diapazonlari, oxirgisi ochiq. Strategiyaga o'tilganda kalitlar soni bo'yicha
    teng bo'linadi. Tugun qo'shilsa **eng yuklangan** (teng bo'lsa — eng katta) diapazon medianasidan
    bo'linadi, yangi tugun yuqori yarmini oladi; olib tashlansa — chap qo'shnisiga qo'shiladi.
- **Ko'chirish:** har a'zolik/strategiya/vnodes o'zgarishida `retarget` har kalitning `target` egasini
  hisoblaydi, nechta kalitning egasi o'zgarganini `changes` ga yozadi va `owner ≠ target` kalitlarni
  navbatga qo'yadi. Navbat `migrationRate` kalit/s tezlikda bo'shaydi; kalit ko'chguncha so'rovlarga
  **eski ega** javob beradi.
- **Trafik:** Poisson, `rate` so'rov/s. `uniform` — tasodifiy kalit; `hot` — `hotShare` ulushi `user:0`
  ga; `sequential` — yarmi yangi kalit (`nextId++`, insert), yarmi eng yangi 5% kalitlarni o'qish
  (kalitlar `MAX_KEYS` gacha o'sadi).
- **Sig'im:** har tugun `capacity` so'rov/s, 250 ms gacha portlashga ruxsat (token budjet). Ortiqchasi —
  `overloaded`; yiqilgan tugun kalitlari — `unavailable` (replika yo'q).
- **Metrikalar:** tugun yuki (EMA, ~1 s), xizmat/xato, navbat uzunligi, nomutanosiblik (max / o'rtacha).

`movedFraction(strategy, keys, before, after, vnodes)` — sof funksiya: a'zolik o'zgarganda ko'chadigan
ulush. `imbalanceCv` — kalitlar soni bo'yicha variatsiya koeffitsiyenti.

## Qabul mezonlari (testlarda)

- `hash % N`, N → N+1: ko'chgan ulush ≈ N/(N+1) (N = 3, 4, 6; 5000 kalit, 1 kasr aniqlikda).
- Consistent hashing (128 vnode): ko'chgan ulush 1/(N+1) ± 0.06 va kalitlar faqat yangi tugunga ko'chadi.
- Virtual tugunlar 1 → 16 → 128 bo'lganda kalitlar soni variatsiyasi kamayadi (128 da < 0.15).
- Ketma-ket ID'lar diapazon rejimida oxirgi diapazonga >90% yuk beradi; bo'lishdan keyin issiq joy yangi
  tugunga o'tadi; hash'ga o'tganda yuk tarqaladi.
- Issiq kalit tugun qo'shilgandan keyin ham bitta shard'ni sig'imdan oshiradi.
- 1 vnode'da yiqilgan tugunning hamma kalitlari bitta vorisga o'tadi; 64 vnode'da tekislanadi.

## Ssenariylar (`presets.ts`)

| id | Nima ko'rsatadi |
| --- | --- |
| `modulo-vs-consistent` | `% N` da tugun qo'shish ~80% ko'chiradi, consistent hashing'da ~17% |
| `virtual-nodes` | 1 → 8 → 128 virtual tugun: yuk tekislanadi |
| `range-hot-shard` | Ketma-ket ID'lar oxirgi diapazonni qizdiradi; bo'lish yordam bermaydi; hash yordam beradi |
| `hot-key` | Bitta mashhur kalit; tugun qo'shish yordam bermaydi |
| `node-failure` | 1 vnode: yiqilgan tugun kalitlari bitta qo'shniga; 64 vnode: hammaga |

## Ko'rinish (`view/`)

- **Hash halqasi** (SVG): tugun nuqtalari (vnode ≤ 4 bo'lsa nomlari bilan), kalitlar egasi rangida, ko'chayotgan
  kalit — yangi ega rangidagi halqa bilan; `modulo` da ranglar halqada aralash (joylashuv egani belgilamaydi).
  `range` rejimida o'rniga **ID diapazonlari** chizig'i.
- **Tugunlar yuki:** har tugun uchun so'rov/s (sig'im chizig'i bilan), kalitlar soni, ko'chayotgan kalitlar,
  yiqitish / yoqish / olib tashlash tugmalari.
- Grafiklar: tugunlar yuki (sig'im uzuq chiziq), xizmat/xato, ko'chirish navbati; a'zolik o'zgarishlari jadvali.

## Soddalashtirishlar

- Replikatsiya yo'q (u 17-qadamda): yiqilgan tugun kalitlari olib tashlanguncha mavjud emas, keyin
  "zaxiradan" ko'chiriladi.
- Kalitlar hajmi bir xil; ko'chirish faqat kalit soni bilan o'lchanadi.
- Diapazonni bo'lish faqat tugun qo'shilganda (avtomatik split yo'q).
