import { useState, type ReactNode } from 'react'
import { SimulationEngine } from '@/engine'
import { FiniteEngine } from '@/player/finiteEngine'
import { NarrativeBanner } from '@/player/NarrativeBanner'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { sharedTick, useVizAdapter } from '@/share/bridge'
import { CodeEditor } from '@/ui/CodeEditor'
import { SelectBox } from '@/ui/Select'
import { CHANGE_LABEL, DEFAULT_IGNORE, dockerModel, isDockerConfig, MAX_BUILDS, type Change, type DockerConfig, type DockerState } from '../model'
import { DOCKER_SCENARIOS, type DockerScenario } from '../presets'
import { Builds, Layers } from './Layers'
import { mb } from './format'

const makeEngine = (cfg: DockerConfig) => new SimulationEngine(dockerModel, cfg, { seed: 0 })
const CHANGE_OPTIONS = (['src', 'deps', 'readme', 'base', 'none'] as Change[]).map((c) => ({ value: c, label: CHANGE_LABEL[c] }))

function Stat({ label, value, hint, tone = '' }: { label: string; value: ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="card px-3 py-2" title={hint}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`truncate font-mono text-lg font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  )
}

export default function DockerView() {
  const [sc, setSc] = useState<DockerScenario | null>(DOCKER_SCENARIOS[0])
  const [config, setConfig] = useState<DockerConfig>(DOCKER_SCENARIOS[0].config)
  const [next, setNext] = useState<Change>('src')
  const [runner] = useState(() => new FiniteEngine(makeEngine(DOCKER_SCENARIOS[0].config), (s: Readonly<DockerState>) => s.done))
  useEngine(runner)
  const player = usePlayer(runner, { ticksPerSecond: 2 })

  const reload = (nextSc: DockerScenario | null, cfg: DockerConfig, seekTo = 0) => {
    player.pause()
    setSc(nextSc)
    setConfig(cfg)
    runner.load(makeEngine(cfg))
    runner.seek(Math.min(seekTo, runner.maxTick))
  }
  const change = (patch: Partial<DockerConfig>) => reload(null, { ...config, ...patch }, Number.MAX_SAFE_INTEGER)

  useVizAdapter({
    capture: () => {
      const d: Record<string, unknown> = { t: runner.tick, sc: sc?.id ?? null }
      if (!sc || sc.config !== config) d.cfg = config
      return d
    },
    apply: (d) => {
      const base = DOCKER_SCENARIOS.find((x) => x.id === d.sc) ?? null
      if (isDockerConfig(d.cfg)) reload(null, { ...d.cfg, changes: [...d.cfg.changes] }, sharedTick(d))
      else reload(base ?? DOCKER_SCENARIOS[0], (base ?? DOCKER_SCENARIOS[0]).config, sharedTick(d))
      if (d.play === true) player.play()
    },
  })

  const s = runner.state as DockerState
  const tl = s.timeline
  const ev = s.shown > 0 ? tl.events[s.shown - 1] : null
  const b = ev ? ev.build : 0
  const build = tl.builds[b]
  // shu build'da ko'rsatilgan qadamlar
  const shownSteps = tl.events.slice(0, s.shown).filter((e) => e.kind === 'step' && e.build === b).length
  const curStep = ev?.kind === 'step' ? ev.step : -1
  const buildDone = tl.events.slice(0, s.shown).some((e) => e.kind === 'end' && e.build === b)
  const activeLine = curStep >= 0 ? build.steps[curStep].line : null
  const errorLine = tl.parseError?.line ?? (buildDone && build && !build.ok ? build.errorLine : null)
  const elapsed = build ? (ev?.kind === 'start' ? 0 : build.contextTime + build.steps.slice(0, shownSteps).reduce((a, x) => a + x.time, 0)) : 0
  const finalStage = build?.steps.at(-1)?.stage ?? ''
  const ignoreOn = config.dockerignore.trim() !== ''
  const seekBuild = (i: number) => {
    const idx = tl.events.findIndex((e) => e.kind === 'end' && e.build === i)
    if (idx >= 0) runner.seek(idx + 1)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {DOCKER_SCENARIOS.map((x) => (
          <button key={x.id} aria-pressed={x.id === sc?.id} title={x.summary} onClick={() => reload(x, x.config)} className="chip">
            {x.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={runner} player={player} unit="qadam" />
      <NarrativeBanner scenario={sc && sc.config === config ? sc : null} tick={runner.tick} onSeek={(x) => runner.seek(x)} />

      {tl.parseError && (
        <div role="alert" className="card border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
          <strong>{tl.parseError.line}-qator:</strong> {tl.parseError.message}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Build" value={build ? `${b + 1} / ${tl.builds.length}` : '—'} hint={build ? (b === 0 ? 'birinchi build' : CHANGE_LABEL[build.change]) : undefined} />
        <Stat label="Build vaqti" value={build ? `${(Math.round(elapsed * 10) / 10).toFixed(1)} s` : '—'} />
        <Stat label="Yakuniy image" value={build && buildDone && build.ok ? mb(build.imageMb) : '…'} />
        <Stat label="Keshdan / qayta" value={build ? `${build.steps.slice(0, shownSteps).filter((x) => x.status === 'cached').length} / ${build.steps.slice(0, shownSteps).filter((x) => x.status !== 'cached').length}` : '—'} />
        <Stat label="Build konteksti" value={build ? mb(build.contextMb) : '—'} tone={build && build.contextMb > 50 ? 'text-amber-600' : ''} hint="Har build’da Docker daemon’ga yuboriladigan fayllar" />
        <Stat label="Maxfiy fayllar" value={build?.secrets.length ? build.secrets.join(', ') : 'yo‘q'} tone={build?.secrets.length ? 'text-rose-600' : ''} />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <section className="card flex flex-col gap-2 p-4" aria-label="Dockerfile">
            <h3 className="text-sm font-semibold">Dockerfile</h3>
            <div className="h-80 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
              <CodeEditor value={config.dockerfile} onChange={(v) => change({ dockerfile: v })} activeLine={activeLine} errorLine={errorLine} language="plain" label="Dockerfile" scrollToActive />
            </div>
            <p className="text-[11px] text-slate-500">FROM, WORKDIR, COPY (--from), RUN, ENV, CMD, EXPOSE. RUN’da npm ci / npm install (--omit=dev), npm run build va apk add taniladi.</p>
          </section>
          <section className="card flex flex-col gap-2 p-4" aria-label="Loyiha">
            <h3 className="text-sm font-semibold">Loyiha va build’lar</h3>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={ignoreOn} onChange={(e) => change({ dockerignore: e.target.checked ? DEFAULT_IGNORE : '' })} />
              <code>.dockerignore</code>
              {ignoreOn && <span className="font-mono text-[11px] text-slate-500">{config.dockerignore.split('\n').join(', ')}</span>}
            </label>
            <p className="text-[11px] text-slate-500">Loyiha: package.json, package-lock.json, src/, public/, README.md, .env, node_modules/ (230 MB), .git/ (45 MB).</p>
            <ol className="flex flex-wrap gap-1.5 text-[11px]">
              <li className="rounded-md bg-slate-100 px-2 py-1 dark:bg-slate-800">1. birinchi build</li>
              {config.changes.map((c, i) => (
                <li key={i} className="rounded-md bg-slate-100 px-2 py-1 dark:bg-slate-800">
                  {i + 2}. {CHANGE_LABEL[c]}
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-1.5">
              <SelectBox size="sm" value={next} options={CHANGE_OPTIONS} onChange={setNext} aria-label="Keyingi o‘zgarish" />
              <button className="btn btn-sm btn-primary" disabled={config.changes.length >= MAX_BUILDS - 1} onClick={() => change({ changes: [...config.changes, next] })}>
                Build qo‘shish
              </button>
              <button className="btn btn-sm btn-ghost" disabled={config.changes.length === 0} onClick={() => change({ changes: config.changes.slice(0, -1) })}>
                Oxirgisini olib tashlash
              </button>
            </div>
          </section>
        </div>

        <section className="card flex min-w-0 flex-col gap-3 p-4" aria-label="Qatlamlar">
          <header className="flex flex-wrap items-baseline gap-x-3">
            <h3 className="text-sm font-semibold">Qatlamlar</h3>
            {build && <span className="text-xs text-slate-500">{b + 1}-build: {b === 0 ? 'birinchi build, kesh bo‘sh' : CHANGE_LABEL[build.change]}</span>}
          </header>
          {ev && <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300">{ev.kind === 'step' ? `#${curStep + 1} ${ev.text}` : ev.text}</p>}
          {build ? <Layers build={build} upTo={shownSteps} current={curStep} finalStage={finalStage} /> : <p className="text-xs text-slate-500">Dockerfile’dagi xatoni tuzating.</p>}
          {build && buildDone && !build.ok && (
            <p role="alert" className="rounded-md bg-rose-50 px-2 py-1.5 text-xs text-rose-800 dark:bg-rose-500/10 dark:text-rose-200">
              {build.errorLine}-qator: {build.error}
            </p>
          )}
        </section>
      </div>

      {tl.builds.length > 0 && <Builds builds={tl.builds} current={b} upTo={b} onSelect={seekBuild} />}
    </div>
  )
}
