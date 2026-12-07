# Simulyatsiya dvigateli

`src/engine` — UI'dan mustaqil, deterministik, diskret hodisalarga asoslangan dvigatel.
Har bir tizim (Kafka, RabbitMQ, ...) shu dvigatel ustida `SimulationModel` sifatida yoziladi.

## Model yozish

```ts
const model: SimulationModel<State, Config, Input> = {
  id: 'my-model',
  init: (config, ctx) => ({ ... }),            // boshlang'ich holat
  onTick: (state, ctx) => { ... },              // har tick
  handleEvent: (state, event, ctx) => { ... },  // ctx.schedule() qilingan hodisa
  handleInput: (state, input, ctx) => { ... },  // slider, chaos tugmasi
}
```

Qoidalar:
- Holat oddiy obyekt bo'lsin (`structuredClone` qilinadigan: class, funksiya yo'q).
- Tasodif faqat `ctx.rng` orqali. `Math.random()` va `Date.now()` ishlatilmaydi.
- Kelajakdagi ish `ctx.schedule(delay, type, payload)` bilan rejalashtiriladi.

## Tick tartibi

1. `tick++`
2. `onTick`
3. vaqti kelgan hodisalar `(time, seq)` tartibida → `handleEvent`
4. har `snapshotInterval` tick'da snapshot
5. shu tick'da yozilgan input'lar → `handleInput`

## Vaqt bo'ylab harakat

- `engine.seek(t)` orqaga: eng yaqin snapshot tiklanadi va `t` gacha qayta hisoblanadi.
- `engine.dispatch(input)` input'ni joriy tick bilan yozadi. Orqaga qaytilgan bo'lsa,
  kelajak o'chiriladi va timeline yangi shoxga ajraladi.
- Bir xil seed + config + input'lar = bir xil natija (testlarda tekshirilgan).

## React

- `useEngine(engine)` — dvigatel o'zgarganda qayta chizish.
- `usePlayer(engine)` — play/pause, tezlik, qadam, seek.
- `<PlayerControls>`, `<EventLog>` — tayyor komponentlar.

Namuna: `src/visualisations/queue-demo`.
