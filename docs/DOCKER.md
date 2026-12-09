# Docker qatlamlari (23-qadam) — `/viz/docker`

Kod: `src/visualisations/docker`. Cheklangan (finite) model, xuddi `http` va `dns` kabi: `simulate(config)` butun
build'lar ketma-ketligini oldindan hisoblaydi, 1 tick = 1 hodisa (build boshlanishi, kontekst yuborish, bitta
instruksiya, build tugashi). Pleyer orqaga ham, oldinga ham suriladi.

## Model (`model.ts`)

- **Parser:** `parseDockerfile` — FROM (`AS name`), WORKDIR, COPY (`--from=stage`), RUN, ENV, CMD, EXPOSE va boshqa
  meta-instruksiyalar. Izohlar va bo'sh qatorlar o'tkaziladi. Xatolar qator raqami bilan, o'zbekcha:
  noma'lum instruksiya (yaqin variantni taklif qiladi), kichik harf, argument yo'q, FROM bilan boshlanmagan,
  `--from` oldingi bosqichni ko'rsatmagan, WORKDIR absolyut emas.
- **Loyiha (`PROJECT`):** package.json, package-lock.json, src/, public/, README.md, `.env` (maxfiy),
  `node_modules/` (230 MB) va `.git/` (45 MB). `.dockerignore` (`DEFAULT_IGNORE` yoki bo'sh) kontekstni filtrlaydi.
- **O'zgarishlar:** har keyingi build oldidan bittasi — `src` (kod), `deps` (package.json), `readme`, `base`
  (bazaviy image'ning yangi digest'i), `none`. Ko'pi bilan `MAX_BUILDS` (8) build.
- **Kesh kaliti:** `hash(oldingi kalit | instruksiya matni | nusxalangan fayllar versiyalari)`. FROM uchun —
  image va uning versiyasi. Kalit avval uchragan bo'lsa qatlam **KESH**, aks holda **QURILDI**; zanjirning qolgan
  qismi avtomatik ravishda yangi kalit oladi. Kesh build'lar orasida saqlanadi.
- **Fayl tizimi:** har bosqichda `{size, ver}` xaritasi. RUN natijalari (node_modules, dist) versiya sifatida
  qatlam kalitini oladi — shuning uchun `COPY --from=builder` faqat builder'dagi natija o'zgarganda qayta quriladi.
- **RUN effektlari:** `npm ci`/`npm install` (85 MB va 25 s `--omit=dev` bilan, aks holda 260 MB va 38 s;
  package.json bo'lmasa xato), `npm run build` (dist 4 MB, 12 s; src va node_modules kerak), `apk add`, boshqa
  buyruqlar — kichik qatlam.
- **Natija (`BuildResult`):** kontekst hajmi, vaqt, yakuniy image hajmi (oxirgi bosqich), keshdan/qayta qurilgan
  qatlamlar, image ichiga tushgan maxfiy fayllar, xato va uning qatori.

## Ko'rinish (`view/`)

- Dockerfile muharriri (`CodeEditor`, `language="plain"`): joriy instruksiya va xato qatori belgilanadi, tahrir
  darhol qayta hisoblaydi.
- "Loyiha va build'lar": `.dockerignore` katakchasi, build'lar ro'yxati, keyingi o'zgarishni qo'shish/olib tashlash.
- `Layers` — har bosqich alohida stek (pastda FROM), KESH/QURILDI/XATO belgilari, hajm chizig'i (√ shkala), vaqt.
  Multi-stage'da oraliq bosqichlar "faqat build uchun", oxirgisi "yakuniy image" deb belgilanadi.
- `Builds` — build'lar jadvali: vaqt, image hajmi, kesh/qayta, kontekst. Qatorni bosib o'sha build'ga o'tiladi.
- Statistika: build, build vaqti, yakuniy image, keshdan/qayta, kontekst hajmi, maxfiy fayllar.

## Ssenariylar (`presets.ts`)

| id | Nima ko'rsatadi |
| --- | --- |
| `wrong-order` | `COPY . .` `npm ci` dan oldin: har kod o'zgarishi bog'liqliklarni qayta o'rnatadi |
| `right-order` | avval package*.json + `npm ci`: kod o'zgarsa `npm ci` keshdan; paket qo'shilsa qayta |
| `multi-stage` | node:20 builder (≈1.4 GB) va nginx:alpine yakuniy image (≈52 MB) |
| `no-dockerignore` | 275 MB kontekst, `node_modules`/`.git`/`.env` image ichida, README o'zgarishi keshni buzadi |
| `base-update` | bazaviy image yangilanishi butun zanjirni qayta quradi |

Ulashish: `{ sc, t?, play? }` yoki o'z sozlamasi bilan `{ sc: null, cfg, t }`.

## Dars

`docker-layers` — 5 qadam, 3 savol (tartib, paket qo'shilishi, multi-stage).

## Soddalashtirishlar

Vaqt va hajmlar taxminiy va deterministik. BuildKit'ning parallel bosqichlari, `--mount=type=cache`, registry'dan
kesh (`--cache-from`) va `ADD` modellashtirilmagan.
