import { SCENARIO_FORMAT, type Scenario } from '@/engine'
import { DEFAULT_IGNORE, simulate, type BuildEvent, type DockerConfig, type Timeline } from './model'

export type DockerScenario = Scenario<DockerConfig, never>

export const WRONG_ORDER = `FROM node:20-alpine
WORKDIR /app
COPY . .
RUN npm ci --omit=dev
EXPOSE 3000
CMD ["node", "src/index.js"]
`

export const RIGHT_ORDER = `FROM node:20-alpine
WORKDIR /app
# avval faqat bog'liqliklar ro'yxati
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
# keyin tez-tez o'zgaradigan kod
COPY . .
EXPOSE 3000
CMD ["node", "src/index.js"]
`

export const MULTI_STAGE = `# 1-bosqich: build (kompilyator, devDependencies)
FROM node:20 AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY src ./src
RUN npm run build

# 2-bosqich: faqat tayyor statik fayllar
FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80
`

type Pick = (e: BuildEvent, i: number, tl: Timeline) => boolean
type When = 'start' | 'end' | Pick

function scenario(id: string, title: string, summary: string, config: DockerConfig, notes: [When, string][], level: DockerScenario['level'] = 'boshlang‘ich'): DockerScenario {
  const tl = simulate(config)
  const used = new Set<number>()
  const narrative = notes.map(([when, text]) => {
    let tick = when === 'start' ? 0 : when === 'end' ? tl.events.length : tl.events.findIndex((e, i) => when(e, i, tl)) + 1
    if (tick <= 0 && when !== 'start') tick = tl.events.length
    while (used.has(tick)) tick++
    used.add(tick)
    return { tick, text }
  })
  narrative.sort((a, b) => a.tick - b.tick)
  return { format: SCENARIO_FORMAT, model: 'docker', id, title, summary, level, seed: id, config, script: [], narrative }
}

/** `b`-build'dagi, matni `text` bilan boshlanadigan qadam. */
const step =
  (b: number, text: string): Pick =>
  (e, _i, tl) =>
    e.kind === 'step' && e.build === b && tl.builds[b].steps[e.step].text.startsWith(text)
const end =
  (b: number): Pick =>
  (e) =>
    e.kind === 'end' && e.build === b

export const DOCKER_SCENARIOS: DockerScenario[] = [
  scenario(
    'wrong-order',
    'Noto‘g‘ri tartib: COPY . . oldin',
    'Kod har o‘zgarganda npm ci qaytadan ishlaydi.',
    { dockerfile: WRONG_ORDER, dockerignore: DEFAULT_IGNORE, changes: ['src', 'src'] },
    [
      ['start', 'Oddiy Node.js ilova. Har instruksiya — bitta **qatlam**. Docker qatlamni keshdan oladi, agar **kesh kaliti** (oldingi qatlam + instruksiya + nusxalangan fayllar) avval uchragan bo‘lsa.'],
      [end(0), 'Birinchi build: hamma qatlam quriladi, eng qimmati — `npm ci` (~25 s).'],
      [step(1, 'COPY'), 'Ikkinchi build: faqat `src/app.js` o‘zgardi. Lekin `COPY . .` **butun loyihani** nusxalaydi — fayllar o‘zgardi, demak kalit ham o‘zgardi: **kesh miss**.'],
      [step(1, 'RUN npm ci'), 'Undan keyingi hamma qatlam ham qayta quriladi — `npm ci` yana 25 s, garchi bog‘liqliklar o‘zgarmagan bo‘lsa ham!'],
      ['end', 'Har commit’da bir xil: kod o‘zgarishi bog‘liqliklarni qayta o‘rnatadi. Keyingi ssenariyda tartibni to‘g‘rilaymiz.'],
    ],
  ),
  scenario(
    'right-order',
    'To‘g‘ri tartib: avval package.json',
    'Bog‘liqliklar alohida qatlamda: kod o‘zgarsa npm ci keshdan olinadi.',
    { dockerfile: RIGHT_ORDER, dockerignore: DEFAULT_IGNORE, changes: ['src', 'deps'] },
    [
      ['start', 'Endi avval faqat `package.json` va `package-lock.json` nusxalanadi, `npm ci` ishlaydi, **keyin** qolgan kod.'],
      [step(1, 'RUN npm ci'), 'Kod o‘zgardi, lekin `package*.json` o‘zgarmagan: `npm ci` qatlami **CACHED**. Faqat oxirgi `COPY . .` qayta quriladi — build bir necha soniya.'],
      [step(2, 'COPY package.json'), 'Uchinchi build: yangi paket qo‘shildi — `package.json` o‘zgardi. Endi `npm ci` qayta ishlashi **to‘g‘ri**.'],
      ['end', 'Qoida: kam o‘zgaradigan narsalar tepada, tez-tez o‘zgaradiganlar pastda. Build vaqtlarini o‘ngdagi jadvalda solishtiring.'],
    ],
  ),
  scenario(
    'multi-stage',
    'Multi-stage build',
    'Build bosqichi katta node:20 image’da, yakuniy image esa faqat nginx va tayyor fayllar.',
    { dockerfile: MULTI_STAGE, dockerignore: DEFAULT_IGNORE, changes: ['src'] },
    [
      ['start', 'Frontend ilova: build uchun Node.js va barcha devDependencies kerak, ishga tushirish uchun esa faqat statik fayllar.'],
      [step(0, 'RUN npm run build'), '**builder** bosqichi: `node:20` (1.1 GB) + node_modules (260 MB) + dist. Bu bosqich yakuniy image’ga kirmaydi.'],
      [step(0, 'COPY --from'), 'Ikkinchi bosqich toza `nginx:alpine` dan boshlanadi va builder’dan faqat `dist` papkasini oladi.'],
      [end(0), 'Yakuniy image ~52 MB — builder bosqichidan **25 barobar** kichik. Kichik image tezroq yuklanadi va hujum yuzasi kam.'],
      [step(1, 'RUN npm ci'), 'Kod o‘zgardi: builder’da `npm ci` keshdan, faqat `COPY src` va build qayta ishladi.'],
    ],
    'o‘rta',
  ),
  scenario(
    'no-dockerignore',
    '.dockerignore yo‘q',
    'node_modules, .git va .env build kontekstiga va image’ga tushadi.',
    { dockerfile: RIGHT_ORDER, dockerignore: '', changes: ['readme'] },
    [
      ['start', 'Xuddi to‘g‘ri tartibdagi Dockerfile, lekin **`.dockerignore` yo‘q**.'],
      [(e) => e.kind === 'context', 'Build konteksti **275 MB**: lokal `node_modules` va `.git` har build’da Docker daemon’ga yuboriladi.'],
      [step(0, 'COPY . .'), '`COPY . .` lokal `node_modules` (boshqa OS uchun kompilyatsiya qilingan bo‘lishi mumkin!), `.git` va **`.env`** ni image’ga qo‘shdi. Image hajmi keskin oshdi, maxfiy kalitlar image’da.'],
      [step(1, 'COPY . .'), 'Faqat README tahrirlandi — lekin `.git` va `README.md` kontekstda, shuning uchun `COPY . .` keshdan foydalana olmadi.'],
      ['end', '`.dockerignore` ga `node_modules`, `.git`, `.env`, `*.md` qo‘shing — o‘ngdagi katakchani yoqib, farqni ko‘ring.'],
    ],
  ),
  scenario(
    'base-update',
    'Bazaviy image yangilanishi',
    'FROM qatlami o‘zgarsa undan keyingi hamma qatlam qayta quriladi.',
    { dockerfile: RIGHT_ORDER, dockerignore: DEFAULT_IGNORE, changes: ['src', 'base'] },
    [
      ['start', 'To‘g‘ri tartib. Ikkinchi build — oddiy kod o‘zgarishi, uchinchisi — `node:20-alpine` ning yangi versiyasi (xavfsizlik patchi).'],
      [step(2, 'FROM'), 'Bazaviy image yangilandi: yangi **digest**, demak birinchi qatlam kaliti o‘zgardi.'],
      [end(2), 'Zanjir uzildi: **hamma** qatlamlar qayta qurildi, `npm ci` ham. Bu to‘g‘ri — yangi bazada bog‘liqliklar ham yangidan o‘rnatilishi kerak. CI’da bazani muntazam yangilang (`docker build --pull`).'],
    ],
    'o‘rta',
  ),
]
