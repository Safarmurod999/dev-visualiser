# Kod → diagramma (8-qadam)

`/viz/code-graph` — JavaScript kodidan avtomatik **flowchart** (har bir funksiya uchun)
va **call graph** (kim kimni chaqiradi) yasaydi. Kod bajarilmaydi, faqat tahlil qilinadi,
shuning uchun bu yerda to'liq ES2022 sintaksisi (class, spread, destrukturizatsiya) ishlaydi.

## Qanday ishlaydi

1. `analysis/analyze.ts` — acorn AST'ini aylanib chiqadi.
   - **Flowchart:** "ochiq chiqishlar" (port) usuli. Har bir statement kirish portlarini
     oladi va chiqish portlarini qaytaradi. Ketma-ket oddiy statement'lar bitta blokka
     birlashadi (5 qatorgacha).
   - `if` → romb (ha/yo'q), `while/for/do` → romb va qaytish qirrasi, `for-of/in` → olti burchak
     (keyingi/tugadi), `switch` → case qirralari va fallthrough, `break/continue` (label bilan ham),
     `return` → "Funksiya tugadi", `throw` → eng yaqin `catch`ga (bo'lmasa tugashga),
     `try...finally` ichidagi `return` avval `finally`dan o'tadi.
   - **Call graph:** funksiya nomlari e'lon, `const f = () => …`, obyekt metodlari
     (`counter.inc`) va `a.b = function` dan olinadi. Anonim callback ichidagi chaqiruvlar
     uni o'rab turgan funksiyaga yoziladi. Argument sifatida uzatilgan funksiya `callback`
     qirrasi bo'ladi. O'rnatilgan funksiyalar (`console.log`, `.map()`) alohida, xohlasa ko'rsatiladi.
2. `view/layout.ts` — dagre bilan joylashtirish. "Tugash" har doim eng pastda bo'ladi
   (kerak bo'lsa ikkinchi o'tish bilan).
3. `view/elements.ts` — sikl qaytish qirralari dagre'ga berilmaydi: ular o'ng tomondagi
   alohida "yo'lak" orqali chiziladi (ichki sikl yaqinroq, tashqisi uzoqroq), shu bilan
   diagramma kesishmalarsiz o'qiladi.

## Bog'lanishlar

- Tugunni bosish → koddagi qatorlar belgilanadi va ko'rinadigan joyga aylantiriladi.
- Muharrirdagi kursor → shu qatorga mos tugun sariq bilan belgilanadi.
- Call graph'da funksiyani ikki marta bosish (yoki "Flowchart'ni ochish") → uning flowchart'i.
- Kodda sintaksis xatosi bo'lsa, diagramma oxirgi to'g'ri kod bo'yicha qoladi.

## Soddalashtirishlar

- Nomlar ko'rinish sohasi (shadowing) hisobga olinmaydi: bir xil nomli funksiyalar birinchisiga bog'lanadi.
- `&&`, `||`, `?:` ichidagi shartlar alohida romb bo'lmaydi.
- `try` ichidagi har bir statement xato berishi mumkinligi bitta "xato bo'lsa" qirrasi bilan ko'rsatiladi.
