# B-tree indeks (16-qadam) — `/viz/btree`

Kod: `src/visualisations/btree`. Uch qism: daraxt kutubxonasi (`btree.ts`), chekli model (`model.ts`,
`FiniteEngine`) va planner hisobi (`planner.ts`).

## Daraxt (`btree.ts`)

- **B+tree**, PostgreSQL nbtree kabi: kalitlar barglarda, ichki tugunlarda ajratuvchilar, barglar
  `next` bilan zanjirlangan. Har tugun — bitta sahifa. `order` (3–6) — tugundagi eng ko'p kalit.
- **Insert:** ildizdan bargga tushish, bargga joylash; to'lgan barg bo'linadi va o'ng yarmining
  birinchi kaliti otaga **nusxalanadi** (copy-up), to'lgan ichki tugunda o'rtadagi kalit **ko'tariladi**
  (push-up). Ildiz bo'linsa — yangi ildiz, daraxt bir qavat o'sadi. Takroriy kalit e'tiborsiz qoldiriladi.
- **Qidiruv:** yo'l = balandlik. **Diapazon:** `lo` ga tushish + barglar zanjiri bo'ylab `hi` gacha.
- **Delete (soddalashtirilgan):** kalit bargdan olinadi; bo'sh barg otasidan uziladi (zanjir tuzatiladi),
  bitta bolali ildiz pasayadi. Qo'shni tugunlar bilan qayta taqsimlash/birlashtirish yo'q (PostgreSQL ham
  darhol birlashtirmaydi). Ichki tugunlarda eskirgan ajratuvchilar qolishi mumkin.
- **Invariantlar** (`checkTree`): tugun ≤ `order` kalit, kalitlar tartiblangan va ota chegaralarida,
  bolalar = kalitlar + 1, barglar bir chuqurlikda, zanjir tartiblangan va `size` ga teng; faqat insert
  bo'lsa — ildizdan boshqa tugunlar kamida `⌊order/2⌋` to'la. Testda 3000 tasodifiy insert (har order)
  va 70 ta delete'dan keyin tekshiriladi.

## Model

Config: `{ order, ops, planner }`; amallar `insert`, `search`, `delete`, `range`. Har tick bitta amal;
natijada yo'l, zanjir bo'ylab o'qilgan barglar, bo'linishlar, yangi ildiz, o'qilgan sahifalar.
Foydalanuvchi amallarni qo'shishi mumkin (oxiriga yoziladi, natija darhol ko'rinadi).

## Planner (`planner.ts`)

100 qator/sahifa, indeks sahifasiga ~300 kalit. Seq scan = sahifalar × 1 + qatorlar × 0.01.
Index scan = indeks sahifalari × 4 + jadval sahifalari: korrelyatsiya² ulushi ketma-ket (×1), qolgani
tasodifiy (Mackert–Lohman taqribiy, ×4) + CPU. `breakEven` — index scan yutadigan eng katta selektivlik.
Bitmap scan modellashtirilmagan (matnda eslatiladi). Composite indeks `(city, age)`: qaysi so'rov
indeksda ketma-ket diapazon o'qiydi, qaysi biri butun indeksni.

## Ko'rinish

SVG daraxt (sathlar, ko'rsatkich joyidan chiziqlar, barglar zanjiri; ranglar: qidiruv yo'li, bo'linishda
yaratilgan, zanjir bo'ylab o'qilgan barg, topilgan kalit), ko'rsatkichlar (kalitlar, balandlik, sahifalar,
barglar to'liqligi, oxirgi amal sahifalari), amallar tarixi, amal paneli, planner paneli va grafik,
composite indeks paneli.

## Ssenariylar (5)

`sequential`, `random`, `point-lookup`, `range-scan`, `low-selectivity`. Dars: `btree-index` (4 qadam).
Ulashish: `{ sc, t }` yoki `{ sc: null, order, ops, t }`.
