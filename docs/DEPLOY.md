# Deploy va PWA

Ilova to'liq statik (backend yo'q): `npm run build` natijasi `dist/` papkasida.

## Vercel

Repo'ni Vercel'ga ulang — `vercel.json` hammasini sozlaydi:
build `npm run build`, chiqish `dist`, SPA marshrutlari `index.html` ga, `sw.js` keshlanmaydi,
`/assets/*` bir yilga keshlanadi (fayl nomlarida xesh bor).

## Netlify

Repo'ni Netlify'ga ulang — `netlify.toml` (build va Node 22), `public/_redirects` (SPA marshrutlari)
va `public/_headers` (kesh sarlavhalari) yetarli.

## PWA (oflayn ishlash)

- `public/manifest.webmanifest` va `public/icons/*` — o'rnatish (Add to Home screen) uchun.
- `build/pwa.ts` — Vite plagini: build oxirida `dist/sw.js` ni yaratadi. U barcha build fayllarini
  (har bir vizualizatsiyaning alohida chunk'i ham) oldindan keshlaydi, shuning uchun ilova bir marta
  ochilgandan keyin internetsiz to'liq ishlaydi.
- Kesh nomi fayllar ro'yxatining xeshidan olinadi: yangi deploy — yangi kesh, eskisi o'chiriladi.
- Sahifa navigatsiyasi “avval tarmoq”, statik fayllar “avval kesh”.
- Service worker faqat production build'da ro'yxatdan o'tadi (`src/main.tsx`), dev rejimida yo'q.

Lokal tekshirish: `npm run build && npx vite preview`, sahifani oching, so'ng DevTools → Network → Offline.
