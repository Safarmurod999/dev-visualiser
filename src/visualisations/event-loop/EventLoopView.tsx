import { useState, type ReactNode } from 'react'
import { PlayerControls } from '@/player/PlayerControls'
import { resolveCode, sharedTick, useVizAdapter } from '@/share/bridge'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { CodeEditor } from '@/ui/CodeEditor'
import { compileProgram } from './compile'
import type { EventLoopState, Phase, Task } from './model'
import { emptyRunner, makeEngine } from './run'
import { LOOP_SAMPLES } from './samples'

const card = 'rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
const btn =
  'rounded-md border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800'

const PHASES: { id: Phase; label: string; tone: string }[] = [
  { id: 'stack', label: 'Call stack', tone: 'bg-sky-600' },
  { id: 'micro', label: 'Microtask’lar', tone: 'bg-violet-600' },
  { id: 'render', label: 'Render', tone: 'bg-emerald-600' },
  { id: 'macro', label: 'Macrotask', tone: 'bg-amber-600' },
  { id: 'timer', label: 'Kutish', tone: 'bg-slate-500' },
]

function Column({ title, hint, tone, children, empty }: { title: string; hint: string; tone: string; children: ReactNode[]; empty: string }) {
  return (
    <section className={`${card} flex min-h-28 flex-col p-3`}>
      <header className="mb-2">
        <h3 className={`text-[11px] font-semibold tracking-wide uppercase ${tone}`}>{title}</h3>
        <p className="text-[10px] text-slate-400">{hint}</p>
      </header>
      <div className="flex flex-1 flex-col gap-1.5">
        {children.length === 0 ? <p className="m-auto text-[11px] text-slate-400">{empty}</p> : children}
      </div>
    </section>
  )
}

const chip = (tone: string) =>
  `animate-[fadein_.25s_ease-out] rounded-md border px-2 py-1 font-mono text-[11px] leading-tight shadow-sm ${tone}`

function TaskChip({ t, tone }: { t: Task; tone: string }) {
  return (
    <div className={chip(tone)} title={t.label}>
      {t.label}
    </div>
  )
}

export default function EventLoopView() {
  const [code, setCode] = useState(LOOP_SAMPLES[0].code)
  const [sampleId, setSampleId] = useState(LOOP_SAMPLES[0].id)
  const [ranCode, setRanCode] = useState<string | null>(null)
  const [error, setError] = useState<{ message: string; line: number | null } | null>(null)
  const [runner] = useState(() => {
    const r = emptyRunner()
    const c = compileProgram(LOOP_SAMPLES[0].code)
    if (c.ok) r.load(makeEngine(c.program))
    return r
  })
  useEngine(runner)
  const player = usePlayer(runner, { ticksPerSecond: 2 })

  const run = (source = code) => {
    player.pause()
    const c = compileProgram(source)
    setRanCode(source)
    if (!c.ok) {
      setError({ message: c.message, line: c.line })
      runner.load(makeEngine({ callbacks: {}, main: 'none' }))
      return
    }
    setError(null)
    runner.load(makeEngine(c.program))
  }

  useVizAdapter({
    capture: () =>
      code === LOOP_SAMPLES.find((x) => x.id === sampleId)?.code ? { sample: sampleId, t: runner.tick } : { code, t: runner.tick },
    apply: (d) => {
      const r = resolveCode(d, LOOP_SAMPLES)
      if (!r) return
      setCode(r.code)
      setSampleId(r.sampleId ?? '')
      run(r.code)
      runner.seek(Math.min(sharedTick(d), runner.maxTick))
    },
  })

  const s: Readonly<EventLoopState> = runner.state
  const stale = ranCode !== null ? code !== ranCode : code !== LOOP_SAMPLES[0].code
  const stack = [...s.stack].reverse()

  return (
    <div className="flex flex-col gap-4">
      <style>{'@keyframes fadein{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}'}</style>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm">
          Namuna
          <select
            aria-label="Namuna"
            className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
            value={sampleId}
            onChange={(e) => {
              const sample = LOOP_SAMPLES.find((x) => x.id === e.target.value)
              if (!sample) return
              setSampleId(sample.id)
              setCode(sample.code)
              run(sample.code)
            }}
          >
            {sampleId === '' && <option value="">Ulashilgan kod</option>}
            {LOOP_SAMPLES.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </select>
        </label>
        <button className={`${btn} !border-sky-600 !bg-sky-600 font-medium !text-white hover:!bg-sky-700`} onClick={() => run()}>
          ⚙ Kodni ishga tushirish
        </button>
        {stale && <span className="text-xs text-amber-600 dark:text-amber-400">Kod o‘zgardi: qayta ishga tushiring</span>}
      </div>

      <PlayerControls engine={runner} player={player} unit="qadam" />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]">
        <div className="flex flex-col gap-4">
          <div className={`${card} h-[380px] overflow-hidden`}>
            <CodeEditor value={code} onChange={setCode} activeLine={stale ? null : s.line} errorLine={error?.line ?? null} />
          </div>
          <div className={`${card} p-3`}>
            <h3 className="mb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Konsol</h3>
            <ol className="max-h-48 min-h-16 overflow-auto font-mono text-xs">
              {s.console.map((c, i) => (
                <li
                  key={i}
                  className={`animate-[fadein_.25s_ease-out] border-b border-slate-100 py-0.5 last:border-0 dark:border-slate-800 ${
                    c.level === 'error' ? 'text-rose-600 dark:text-rose-400' : c.level === 'warn' ? 'text-amber-600' : ''
                  }`}
                >
                  <span className="mr-2 text-slate-400">{i + 1}.</span>
                  {c.text}
                </li>
              ))}
            </ol>
            {error && (
              <p className="mt-2 rounded bg-rose-50 px-2 py-1 text-xs text-rose-700 dark:bg-rose-950 dark:text-rose-300" role="alert">
                {error.line ? `${error.line}-qator: ` : ''}
                {error.message}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <div className={`${card} flex flex-wrap items-center gap-3 p-3`}>
            <div className="flex flex-wrap gap-1" aria-label="Event loop bosqichi">
              {PHASES.map((p) => (
                <span
                  key={p.id}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    s.phase === p.id ? `${p.tone} text-white` : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {p.label}
                </span>
              ))}
            </div>
            <span className="ml-auto font-mono text-sm tabular-nums" title="Simulyatsiya soati">
              ⏱ {s.nowMs} ms
            </span>
          </div>
          <p className="min-h-12 rounded-md bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60" aria-live="polite">
            {s.note}
          </p>

          <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            <Column title="Call stack" hint="Hozir bajarilayotgan funksiyalar (tepada — joriy)" tone="text-sky-600" empty="Bo‘sh">
              {stack.map((f, i) => (
                <div
                  key={f.id}
                  className={chip(
                    i === 0
                      ? 'border-sky-500 bg-sky-50 text-sky-900 dark:bg-sky-950 dark:text-sky-100'
                      : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900',
                  )}
                >
                  {f.label}
                </div>
              ))}
            </Column>
            <Column title="Web API" hint="Brauzer bajaradi: taymerlar, tarmoq" tone="text-slate-500" empty="Hech narsa kutilmayapti">
              {s.webApis.map((w) => {
                const total = Math.max(1, w.readyAt - w.startedAt)
                const done = Math.min(1, (s.nowMs - w.startedAt) / total)
                return (
                  <div key={w.id} className={chip('border-slate-300 bg-slate-50 dark:border-slate-600 dark:bg-slate-800')}>
                    <div className="flex justify-between gap-2">
                      <span>{w.label}</span>
                      <span className="text-slate-400">{w.readyAt}ms</span>
                    </div>
                    <div className="mt-1 h-1 rounded bg-slate-200 dark:bg-slate-700">
                      <div className="h-1 rounded bg-slate-500" style={{ width: `${done * 100}%` }} />
                    </div>
                  </div>
                )
              })}
            </Column>
            <Column title="Microtask navbati" hint="Promise.then, await davomi, queueMicrotask" tone="text-violet-600" empty="Bo‘sh">
              {s.micro.map((t) => (
                <TaskChip key={t.id} t={t} tone="border-violet-400 bg-violet-50 text-violet-900 dark:bg-violet-950 dark:text-violet-100" />
              ))}
            </Column>
            <Column title="Macrotask navbati" hint="setTimeout, tarmoq javobi, skript" tone="text-amber-600" empty="Bo‘sh">
              {s.macro.map((t) => (
                <TaskChip key={t.id} t={t} tone="border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100" />
              ))}
            </Column>
            <Column title="Animation frame" hint="requestAnimationFrame (har ~16ms)" tone="text-emerald-600" empty="Bo‘sh">
              {s.raf.map((t) => (
                <TaskChip key={t.id} t={t} tone="border-emerald-400 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" />
              ))}
            </Column>
            <section className={`${card} p-3 text-[11px] text-slate-500`}>
              <h3 className="mb-1 font-semibold tracking-wide uppercase">Qoida</h3>
              <ol className="list-decimal space-y-0.5 pl-4">
                <li>Stack bo‘shamaguncha boshqa hech narsa ishlamaydi.</li>
                <li>Keyin barcha microtask’lar (yangi qo‘shilganlari ham).</li>
                <li>Kadr vaqti bo‘lsa — rAF va render.</li>
                <li>So‘ng bitta macrotask, va yana boshidan.</li>
              </ol>
            </section>
          </div>
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Kod bajarilmaydi — faqat tartib modellashtiriladi (qiymatlar «…» ko‘rinishida). Qo‘llab-quvvatlanadi: console.log, setTimeout, queueMicrotask,
        requestAnimationFrame, Promise.resolve/reject, new Promise, .then/.catch/.finally, async/await, fetch() ({300}ms), delay(ms) va og‘ir ishni
        simulyatsiya qiluvchi blockFor(ms).
      </p>
    </div>
  )
}
