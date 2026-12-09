# JS stepper (7-qadam)

`/viz/js-stepper` — JavaScript kodini qatorma-qator bajarib, call stack, o'zgaruvchilar
va heap'ni (strelkalar bilan) ko'rsatadi.

## Qanday ishlaydi

1. `acorn` kodni AST'ga aylantiradi (`ecmaVersion: 2022`, `locations: true`).
2. `interpreter/interpreter.ts` — o'zimizning AST interpretatori. `eval`/`new Function`
   ishlatilmaydi, shuning uchun kod `window`, `document`, `fetch` kabi narsalarga yetolmaydi.
3. Har bir statement, funksiya chaqiruvi va qaytishda `TraceStep` yoziladi: qator, o'zbekcha
   izoh, frame'lar (o'zgaruvchilari bilan), stack'dan yetib boriladigan heap va konsol uzunligi.
4. `TracePlayer` tayyor trace'ni `Playable` interfeysiga moslaydi — Kafka bilan bir xil
   `PlayerControls` ishlatiladi (oldinga/orqaga, slider, tezlik).

## Cheklovlar

- 3000 qadam (cheksiz sikl shu yerda to'xtaydi), 100 chaqiruv chuqurligi.
- `Math.random` seed'li — natija har safar bir xil.
- Qo'llab-quvvatlanadi: `var/let/const` (TDZ, hoisting), funksiyalar, arrow, closure,
  rekursiya, `if/for/while/do/for-of/for-in/switch`, label, `try/catch/finally/throw`,
  template string, obyekt/massiv va ularning asosiy metodlari, `this` metodlarda,
  default/rest parametrlar, `console.log`, `Math`, `JSON.stringify`, `Object.keys/values/entries`.
- Hozircha yo'q (aniq o'zbekcha xato beriladi): `class`, `async/await`, generator,
  destrukturizatsiya, spread, `new`, `?.`, regex, import/export.

## Yangi namuna qo'shish

`samples.ts` ga `{ id, title, code }` qo'shing.
