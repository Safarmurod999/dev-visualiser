import type { SimulationModel } from '@/engine'

/**
 * Chekli model: soddalashtirilgan Dockerfile bir necha marta ketma-ket build qilinadi, har build oldidan
 * loyihada bitta o'zgarish (manba kodi, bog'liqliklar, README, bazaviy image). `simulate()` hamma build'larni
 * oldindan hisoblaydi, dvigatel har tick'da `docker build` chiqishidagi bitta qatorni ochadi.
 *
 * Kesh kaliti = hash(oldingi qatlam kaliti + instruksiya + COPY uchun fayllar versiyalari). Kalit avvalgi
 * build'larda uchragan bo'lsa — CACHED. Bitta qatlam o'zgarsa, undan keyingilarning hammasi qayta quriladi,
 * chunki ularning "oldingi qatlam" qismi o'zgaradi.
 */

// --- Parser ---

export type Instruction =
  | { op: 'FROM'; line: number; text: string; image: string; as: string | null }
  | { op: 'WORKDIR'; line: number; text: string; path: string }
  | { op: 'COPY'; line: number; text: string; from: string | null; sources: string[]; dest: string }
  | { op: 'RUN'; line: number; text: string; cmd: string }
  | { op: 'ENV' | 'CMD' | 'EXPOSE' | 'ENTRYPOINT' | 'ARG' | 'USER' | 'LABEL'; line: number; text: string }

export interface Stage {
  name: string
  index: number
  instructions: Instruction[]
}

export interface ParseError {
  line: number
  message: string
}

export type ParseResult = { ok: true; stages: Stage[] } | { ok: false; error: ParseError }

const META = ['ENV', 'CMD', 'EXPOSE', 'ENTRYPOINT', 'ARG', 'USER', 'LABEL'] as const
const KNOWN = ['FROM', 'WORKDIR', 'COPY', 'ADD', 'RUN', ...META]

export function parseDockerfile(src: string): ParseResult {
  const stages: Stage[] = []
  const lines = src.split('\n')
  const fail = (line: number, message: string): ParseResult => ({ ok: false, error: { line, message } })
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim()
    const line = i + 1
    if (!raw || raw.startsWith('#')) continue
    const m = /^(\S+)\s*(.*)$/.exec(raw)!
    const word = m[1].toUpperCase()
    const rest = m[2].trim()
    if (!KNOWN.includes(word)) {
      const near = KNOWN.find((k) => k[0] === word[0] && Math.abs(k.length - word.length) <= 1)
      return fail(line, `Noma’lum instruksiya “${m[1]}”${near ? ` — “${near}” demoqchimisiz?` : ''}`)
    }
    if (m[1] !== word) return fail(line, `Instruksiya katta harflar bilan yozilsin: “${word}”`)
    if (!rest) return fail(line, `${word} argumentsiz bo‘lmaydi`)
    if (word !== 'FROM' && stages.length === 0) return fail(line, 'Dockerfile FROM bilan boshlanishi kerak')
    const cur = stages[stages.length - 1]
    switch (word) {
      case 'FROM': {
        const fm = /^(\S+)(?:\s+AS\s+(\S+))?$/i.exec(rest)
        if (!fm) return fail(line, 'FROM sintaksisi: FROM image[:tag] [AS nom]')
        const as = fm[2] ?? null
        if (as && stages.some((s) => s.name === as)) return fail(line, `“${as}” nomli bosqich allaqachon bor`)
        const name = as ?? String(stages.length)
        stages.push({ name, index: stages.length, instructions: [{ op: 'FROM', line, text: raw, image: fm[1], as }] })
        break
      }
      case 'WORKDIR':
        if (!rest.startsWith('/')) return fail(line, 'WORKDIR mutlaq yo‘l bo‘lsin (masalan, /app)')
        cur.instructions.push({ op: 'WORKDIR', line, text: raw, path: rest.replace(/\/+$/, '') || '/' })
        break
      case 'COPY':
      case 'ADD': {
        const parts = rest.split(/\s+/)
        let from: string | null = null
        while (parts[0]?.startsWith('--')) {
          const flag = parts.shift()!
          const fm = /^--from=(\S+)$/.exec(flag)
          if (fm) from = fm[1]
          else if (!/^--(chown|chmod)=/.test(flag)) return fail(line, `${word}: noma’lum bayroq “${flag}”`)
        }
        if (parts.length < 2) return fail(line, `${word} kamida ikki argument oladi: manba(lar) va manzil`)
        if (from !== null && !stages.slice(0, -1).some((s) => s.name === from)) return fail(line, `--from=${from}: bunday bosqich yuqorida yo‘q`)
        const dest = parts.pop()!
        cur.instructions.push({ op: 'COPY', line, text: raw, from, sources: parts, dest })
        break
      }
      case 'RUN':
        cur.instructions.push({ op: 'RUN', line, text: raw, cmd: rest })
        break
      default:
        cur.instructions.push({ op: word as (typeof META)[number], line, text: raw })
    }
  }
  if (stages.length === 0) return fail(1, 'Dockerfile bo‘sh: kamida FROM kerak')
  return { ok: true, stages }
}

// --- Loyiha va bazaviy image'lar ---

export interface ContextFile {
  path: string
  /** MB. */
  size: number
  /** O'zgarishlar soni — kesh kalitiga kiradi. */
  ver: number
  secret?: boolean
}

export const PROJECT: ContextFile[] = [
  { path: 'package.json', size: 0.002, ver: 1 },
  { path: 'package-lock.json', size: 0.3, ver: 1 },
  { path: 'src/index.js', size: 0.01, ver: 1 },
  { path: 'src/app.js', size: 0.02, ver: 1 },
  { path: 'public/logo.png', size: 0.2, ver: 1 },
  { path: 'README.md', size: 0.005, ver: 1 },
  { path: '.env', size: 0.001, ver: 1, secret: true },
  { path: 'node_modules', size: 230, ver: 1 },
  { path: '.git', size: 45, ver: 1 },
]

export const IMAGES: Record<string, number> = {
  'node:20': 1100,
  'node:20-slim': 240,
  'node:20-alpine': 135,
  'nginx:alpine': 48,
  'alpine:3.20': 8,
  'gcr.io/distroless/nodejs20': 130,
  scratch: 0,
}
const UNKNOWN_IMAGE = 100

export type Change = 'none' | 'src' | 'deps' | 'readme' | 'base'
export const CHANGE_LABEL: Record<Change, string> = {
  none: 'o‘zgarishsiz qayta build',
  src: 'src/app.js o‘zgardi (commit)',
  deps: 'yangi paket: package.json o‘zgardi',
  readme: 'README.md tahrirlandi',
  base: 'bazaviy image yangilandi (xavfsizlik patchi)',
}

export const DEFAULT_IGNORE = 'node_modules\n.git\n.env\n*.md'

export interface DockerConfig {
  dockerfile: string
  /** `.dockerignore` mazmuni; bo'sh satr — fayl yo'q. */
  dockerignore: string
  /** Birinchi build'dan keyingi build'lar oldidan bo'ladigan o'zgarishlar. */
  changes: Change[]
}

// --- Build ---

export type StepStatus = 'cached' | 'built' | 'error'

export interface Step {
  build: number
  stage: string
  stageIndex: number
  line: number
  text: string
  status: StepStatus
  /** Qatlam hajmi, MB (metadata instruksiyalari uchun 0). */
  size: number
  /** Soniya. */
  time: number
  key: string
  note?: string
}

export interface BuildResult {
  index: number
  change: Change
  contextMb: number
  contextTime: number
  steps: Step[]
  time: number
  ok: boolean
  error: string | null
  errorLine: number | null
  /** Yakuniy image (oxirgi bosqich) hajmi. */
  imageMb: number
  cached: number
  rebuilt: number
  secrets: string[]
}

export type EventKind = 'start' | 'context' | 'step' | 'end'
export interface BuildEvent {
  kind: EventKind
  build: number
  /** `step` uchun: build ichidagi qadam indeksi. */
  step: number
  text: string
}

export interface Timeline {
  ok: boolean
  parseError: ParseError | null
  builds: BuildResult[]
  events: BuildEvent[]
}

export interface DockerState {
  config: DockerConfig
  timeline: Timeline
  shown: number
  done: boolean
}

function hash(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** `.dockerignore` naqshlari: aniq nom, papka yoki `*.ext`. */
export function ignored(path: string, patterns: readonly string[]): boolean {
  return patterns.some((p) => {
    if (p.startsWith('*.')) return path.endsWith(p.slice(1))
    const clean = p.replace(/^\.?\//, '').replace(/\/$/, '')
    return path === clean || path.startsWith(`${clean}/`)
  })
}

/** COPY manbasi kontekstdagi qaysi fayllarga mos keladi. */
function matchSource(src: string, files: readonly ContextFile[]): ContextFile[] {
  const s = src.replace(/^\.\//, '').replace(/\/$/, '')
  if (s === '.' || s === '') return [...files]
  if (s.includes('*')) {
    const re = new RegExp(`^${s.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`)
    return files.filter((f) => re.test(f.path))
  }
  return files.filter((f) => f.path === s || f.path.startsWith(`${s}/`))
}

export function join(dir: string, p: string): string {
  const rel = p.replace(/^(\.\/)+/, '').replace(/\/+$/, '')
  if (p.startsWith('/')) return p.replace(/\/+$/, '') || '/'
  if (rel === '' || rel === '.') return dir
  return `${dir === '/' ? '' : dir}/${rel}`
}

interface Fs {
  /** Mutlaq yo'l → hajm (MB) va mazmun versiyasi. */
  files: Map<string, { size: number; ver: string }>
}

function runEffect(cmd: string, fs: Fs, workdir: string): { size: number; time: number; error?: string; add?: [string, number][] } {
  const c = cmd.toLowerCase()
  const has = (p: string) => [...fs.files.keys()].some((k) => k === join(workdir, p) || k.startsWith(`${join(workdir, p)}/`))
  if (/\bnpm (ci|install|i)\b/.test(c)) {
    if (!has('package.json')) return { size: 0, time: 0.5, error: 'npm: package.json topilmadi — avval uni COPY qiling' }
    const prod = /--omit=dev|--production|--only=prod/.test(c)
    const size = prod ? 85 : 260
    return { size, time: prod ? 25 : 38, add: [[join(workdir, 'node_modules'), size]] }
  }
  if (/\bnpm run build\b/.test(c)) {
    if (!has('src')) return { size: 0, time: 0.5, error: 'npm run build: src/ papkasi yo‘q' }
    if (!has('node_modules')) return { size: 0, time: 0.5, error: 'npm run build: node_modules yo‘q — avval npm ci' }
    return { size: 4, time: 12, add: [[join(workdir, 'dist'), 4]] }
  }
  if (/\b(apk add|apt-get install|apt install)\b/.test(c)) return { size: 30, time: 9 }
  return { size: 0.1, time: 1 }
}

const r1 = (v: number) => Math.round(v * 10) / 10

export function simulate(cfg: DockerConfig): Timeline {
  const parsed = parseDockerfile(cfg.dockerfile)
  if (!parsed.ok) return { ok: false, parseError: parsed.error, builds: [], events: [] }
  const patterns = cfg.dockerignore
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
  const project = PROJECT.map((f) => ({ ...f }))
  const seen = new Set<string>()
  const localImages = new Map<string, number>() // image → digest versiyasi
  let baseVer = 1
  const builds: BuildResult[] = []
  const events: BuildEvent[] = []

  const plan: Change[] = ['none', ...cfg.changes]
  plan.forEach((change, b) => {
    if (b > 0) {
      const bump = (p: string) => {
        const f = project.find((x) => x.path === p)
        if (f) f.ver++
      }
      if (change === 'src') {
        bump('src/app.js')
        bump('.git')
      } else if (change === 'deps') {
        bump('package.json')
        bump('package-lock.json')
        bump('.git')
      } else if (change === 'readme') {
        bump('README.md')
        bump('.git')
      } else if (change === 'base') baseVer++
    }
    const context = project.filter((f) => !ignored(f.path, patterns))
    const contextMb = context.reduce((a, f) => a + f.size, 0)
    const result: BuildResult = {
      index: b,
      change,
      contextMb: r1(contextMb),
      contextTime: r1(contextMb / 100 + 0.1),
      steps: [],
      time: 0,
      ok: true,
      error: null,
      errorLine: null,
      imageMb: 0,
      cached: 0,
      rebuilt: 0,
      secrets: [],
    }
    events.push({ kind: 'start', build: b, step: -1, text: b === 0 ? 'Birinchi build (kesh bo‘sh)' : `${b + 1}-build: ${CHANGE_LABEL[change]}` })
    events.push({ kind: 'context', build: b, step: -1, text: `Build konteksti yuborildi: ${result.contextMb} MB` })
    let time = result.contextTime
    const stageFs = new Map<string, Fs>()
    const stageSize = new Map<string, number>()

    outer: for (const stage of parsed.stages) {
      const fs: Fs = { files: new Map() }
      let workdir = '/'
      let key = ''
      let size = 0
      for (const ins of stage.instructions) {
        let status: StepStatus = 'built'
        let layer = 0
        let t = 0
        let note: string | undefined
        let error: string | null = null
        if (ins.op === 'FROM') {
          const baseStage = stageFs.get(ins.image)
          if (baseStage) {
            for (const [p, f] of baseStage.files) fs.files.set(p, f)
            key = hash(`stage:${ins.image}:${[...baseStage.files.entries()].map(([p, f]) => `${p}@${f.ver}`).join(',')}`)
            layer = stageSize.get(ins.image) ?? 0
            status = 'cached'
          } else {
            const ver = ins.image === 'scratch' ? 1 : baseVer
            key = hash(`from:${ins.image}@${ver}`)
            layer = IMAGES[ins.image] ?? UNKNOWN_IMAGE
            const have = localImages.get(ins.image)
            if (have === ver) status = 'cached'
            else {
              t = layer / 50
              localImages.set(ins.image, ver)
              note = have === undefined ? `yuklab olindi (${layer} MB)` : 'yangi versiya yuklab olindi'
            }
            if (!(ins.image in IMAGES)) note = `${note ? `${note}; ` : ''}noma’lum image — hajmi taxminan ${UNKNOWN_IMAGE} MB`
          }
          size = layer
          seen.add(key)
          result.steps.push({ build: b, stage: stage.name, stageIndex: stage.index, line: ins.line, text: ins.text, status, size: layer, time: r1(t), key, note })
          if (status === 'cached') result.cached++
          else result.rebuilt++
          events.push({ kind: 'step', build: b, step: result.steps.length - 1, text: ins.text })
          time += t
          continue
        }
        let content = ''
        let adds: [string, number, string][] = []
        if (ins.op === 'WORKDIR') workdir = join(workdir, ins.path)
        else if (ins.op === 'COPY') {
          if (ins.from !== null) {
            const src = stageFs.get(ins.from)!
            for (const s of ins.sources) {
              const abs = join('/', s)
              const hit = [...src.files.entries()].filter(([p]) => p === abs || p.startsWith(`${abs}/`))
              if (hit.length === 0) error = `COPY --from=${ins.from}: ${abs} topilmadi`
              const destAbs = join(workdir, ins.dest)
              for (const [p, f] of hit) adds.push([p === abs ? destAbs : join(destAbs, p.slice(abs.length + 1)), f.size, f.ver])
              content += hit.map(([p, f]) => `${p}@${f.ver}`).join(',')
            }
          } else {
            // manba → (fayl, manzil ichidagi nisbiy yo'l)
            const matched = new Map<string, { f: ContextFile; rel: string }>()
            for (const s of ins.sources) {
              const m = matchSource(s, context)
              if (m.length === 0) error = `COPY: “${s}” build kontekstida topilmadi${PROJECT.some((f) => matchSource(s, [f]).length > 0) ? ' (.dockerignore chiqarib tashlagan)' : ''}`
              const base = s.replace(/^\.\//, '').replace(/\/$/, '')
              for (const f of m) {
                const rel = base === '.' || base === '' ? f.path : base.includes('*') || f.path === base ? f.path.split('/').pop()! : f.path.slice(base.length + 1)
                matched.set(f.path, { f, rel })
              }
            }
            const files = [...matched.values()].map((x) => x.f)
            const dest = join(workdir, ins.dest)
            const single = matched.size === 1 && ins.sources.length === 1 && !ins.dest.endsWith('/') && ins.dest !== '.' && !matchSource(ins.sources[0], context).some((f) => f.path.includes('/'))
            for (const { f, rel } of matched.values()) adds.push([single ? dest : join(dest, rel), f.size, String(f.ver)])
            content = files.map((f) => `${f.path}@${f.ver}`).join(',')
            const leaks = files.filter((f) => f.secret).map((f) => f.path)
            if (leaks.length > 0) {
              result.secrets.push(...leaks)
              note = `${leaks.join(', ')} image ichiga tushdi — maxfiy ma’lumot!`
            }
          }
          layer = adds.reduce((a, [, sz]) => a + sz, 0)
          t = layer / 200 + 0.2
        } else if (ins.op === 'RUN') {
          const eff = runEffect(ins.cmd, fs, workdir)
          if (eff.error) error = eff.error
          layer = eff.size
          t = eff.time
          adds = (eff.add ?? []).map(([p, sz]) => [p, sz, ''])
        }
        const newKey = hash(`${key}|${ins.text}|${content}`)
        // RUN natijasi mazmuni — shu qatlam kaliti (kirish o'zgarsa, chiqish ham yangi)
        adds = adds.map(([p, sz, v]) => [p, sz, v || newKey])
        if (error) {
          result.steps.push({ build: b, stage: stage.name, stageIndex: stage.index, line: ins.line, text: ins.text, status: 'error', size: 0, time: r1(t), key: newKey, note: error })
          events.push({ kind: 'step', build: b, step: result.steps.length - 1, text: ins.text })
          result.ok = false
          result.error = error
          result.errorLine = ins.line
          time += t
          break outer
        }
        key = newKey
        if (seen.has(key)) {
          status = 'cached'
          t = 0
        } else seen.add(key)
        for (const [p, sz, v] of adds) fs.files.set(p, { size: sz, ver: v })
        if (ins.op === 'WORKDIR' || META.includes(ins.op as (typeof META)[number])) layer = 0
        size += layer
        result.steps.push({ build: b, stage: stage.name, stageIndex: stage.index, line: ins.line, text: ins.text, status, size: Math.round(layer * 1000) / 1000, time: r1(t), key, note })
        if (status === 'cached') result.cached++
        else result.rebuilt++
        events.push({ kind: 'step', build: b, step: result.steps.length - 1, text: ins.text })
        time += t
      }
      stageFs.set(stage.name, fs)
      stageSize.set(stage.name, size)
      result.imageMb = r1(size)
    }
    result.time = r1(time)
    events.push({
      kind: 'end',
      build: b,
      step: -1,
      text: result.ok ? `Tayyor: ${result.time} s, image ${result.imageMb} MB (${result.cached} qatlam keshdan, ${result.rebuilt} qayta qurildi)` : `Xato: ${result.error}`,
    })
    builds.push(result)
  })
  return { ok: true, parseError: null, builds, events }
}

export const dockerModel: SimulationModel<DockerState, DockerConfig> = {
  id: 'docker',
  init: (config) => {
    const cfg = structuredClone(config)
    const timeline = simulate(cfg)
    return { config: cfg, timeline, shown: 0, done: timeline.events.length === 0 }
  },
  onTick: (s) => {
    if (s.done) return
    s.shown++
    if (s.shown >= s.timeline.events.length) s.done = true
  },
}

// --- Tekshiruv ---

export const MAX_BUILDS = 8
const CHANGES: Change[] = ['none', 'src', 'deps', 'readme', 'base']
export function isDockerConfig(v: unknown): v is DockerConfig {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  return (
    typeof o.dockerfile === 'string' &&
    o.dockerfile.length <= 4000 &&
    typeof o.dockerignore === 'string' &&
    o.dockerignore.length <= 1000 &&
    Array.isArray(o.changes) &&
    o.changes.length <= MAX_BUILDS - 1 &&
    o.changes.every((c) => CHANGES.includes(c as Change))
  )
}
