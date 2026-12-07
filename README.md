# Dev Visualiser

Kod va tizimlar (Kafka va boshqalar) qanday ishlashini jonli vizualizatsiya va
simulyatsiya orqali o'rganish uchun web vosita. To'liq frontend, backend talab qilinmaydi.

Reja: [docs/ROADMAP.md](docs/ROADMAP.md)

## Ishga tushirish

```bash
npm install
npm run dev        # http://localhost:5173
```

## Buyruqlar

| Buyruq | Vazifasi |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Production build (`dist/`) |
| `npm run preview` | Build'ni lokal ko'rish |
| `npm test` | Testlar (Vitest) |
| `npm run lint` | Lint (oxlint) |
| `npm run typecheck` | TypeScript tekshiruvi |

## Tuzilma

```
src/
  app/        layout, routing
  catalog/    vizualizatsiyalar ro'yxati (yangisini shu yerga qo'shing)
  pages/      sahifalar
  store/      Zustand store'lar
```

## Stek

React 19, TypeScript, Vite, React Router, Zustand, Tailwind CSS, Vitest.
