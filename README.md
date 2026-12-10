# Dev Visualiser

Kod va tizimlar (Kafka, PostgreSQL, Raft, DNS, CDN, Kubernetes va boshqalar) qanday ishlashini jonli vizualizatsiya va
simulyatsiya orqali o'rganish uchun web vosita. To'liq frontend, backend talab qilinmaydi.

Reja: [docs/ROADMAP.md](docs/ROADMAP.md) · Dvigatel: [docs/ENGINE.md](docs/ENGINE.md) · Kafka modeli: [docs/KAFKA_MODEL.md](docs/KAFKA_MODEL.md) · JS stepper: [docs/JS_STEPPER.md](docs/JS_STEPPER.md) · Kod → diagramma: [docs/CODE_GRAPH.md](docs/CODE_GRAPH.md) · Event Loop, RabbitMQ, Redis: [docs/SYSTEMS.md](docs/SYSTEMS.md) · Darslar va ulashish: [docs/LEARNING.md](docs/LEARNING.md) · Deploy va PWA: [docs/DEPLOY.md](docs/DEPLOY.md) · Tizim simulyatsiyalari (11–25): [docs/ROADMAP_SYSTEMS.md](docs/ROADMAP_SYSTEMS.md)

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
  engine/     deterministik simulyatsiya dvigateli (UI'siz)
  player/     pleyer hook'lari va boshqaruv komponentlari
  visualisations/  har bir vizualizatsiya (model + UI) va registry
  catalog/    vizualizatsiyalar ro'yxati (yangisini shu yerga qo'shing)
  pages/      sahifalar
  learn/      darslar, kvizlar va progress store
  share/      URL orqali ulashish (siqilgan holat), PNG eksport
  store/      Zustand store'lar
build/        Vite plaginlari (PWA service worker generatori)
```

## Stek

React 19, TypeScript, Vite, React Router, Zustand, Tailwind CSS, Vitest,
React Flow, Recharts, acorn, CodeMirror, html-to-image.
