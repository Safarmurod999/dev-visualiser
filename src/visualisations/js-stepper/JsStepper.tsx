import { useMemo, useState } from 'react'
import { PlayerControls } from '@/player/PlayerControls'
import { resolveCode, sharedTick, useVizAdapter } from '@/share/bridge'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { CodeEditor } from '@/ui/CodeEditor'
import { interpret } from './interpreter/interpreter'
import { MemoryView } from './MemoryView'
import { SAMPLES } from './samples'
import { TracePlayer } from './tracePlayer'

const card = 'rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
const btn =
  'rounded-md border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800'

const KIND_LABEL = { stmt: 'Qadam', call: 'Chaqiruv', return: 'Qaytish', error: 'Xato', done: 'Tugadi' } as const

export default function JsStepper() {
  const [code, setCode] = useState(SAMPLES[0].code)
  const [sampleId, setSampleId] = useState(SAMPLES[0].id)
  const [ranCode, setRanCode] = useState(SAMPLES[0].code)
  const [tp] = useState(() => new TracePlayer(interpret(SAMPLES[0].code)))
  useEngine(tp)
  const player = usePlayer(tp, { ticksPerSecond: 3 })

  const run = (source = code) => {
    player.pause()
    tp.load(interpret(source))
    setRanCode(source)
  }

  useVizAdapter({
    capture: () => (code === SAMPLES.find((x) => x.id === sampleId)?.code ? { sample: sampleId, t: tp.tick } : { code, t: tp.tick }),
    apply: (d) => {
      const r = resolveCode(d, SAMPLES)
      if (!r) return
      setCode(r.code)
      setSampleId(r.sampleId ?? '')
      run(r.code)
      tp.seek(Math.min(sharedTick(d), tp.maxTick))
    },
  })

  const trace = tp.data
  const step = tp.current
  const prev = tp.tick > 0 ? trace.steps[tp.tick - 1] : undefined
  const stale = code !== ranCode
  const stdout = useMemo(() => trace.stdout.slice(0, step?.stdoutLength ?? 0), [trace, step])
  const errorLine = trace.error && (!step || step.kind === 'error') ? trace.error.line : null

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm">
          Namuna
          <select
            className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
            onChange={(e) => {
              const s = SAMPLES.find((x) => x.id === e.target.value)
              if (!s) return
              setSampleId(s.id)
              setCode(s.code)
              run(s.code)
            }}
            value={sampleId}
            aria-label="Namuna"
          >
            {sampleId === '' && <option value="">Ulashilgan kod</option>}
            {SAMPLES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        <button className={`${btn} !border-sky-600 !bg-sky-600 font-medium !text-white hover:!bg-sky-700`} onClick={() => run()}>
          ⚙ Kodni ishga tushirish
        </button>
        <button className={btn} onClick={() => tp.jumpTo((s) => s.kind === 'call')} disabled={trace.steps.length === 0}>
          Keyingi chaqiruv
        </button>
        <button className={btn} onClick={() => tp.jumpTo((s) => s.kind === 'return')} disabled={trace.steps.length === 0}>
          Keyingi qaytish
        </button>
        {stale && <span className="text-xs text-amber-600 dark:text-amber-400">Kod o‘zgardi: qayta ishga tushiring</span>}
      </div>

      <PlayerControls engine={tp} player={player} unit="qadam" />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col gap-4">
          <div className={`${card} h-[420px] overflow-hidden`}>
            <CodeEditor value={code} onChange={setCode} activeLine={stale ? null : (step?.line ?? null)} errorLine={stale ? null : errorLine} />
          </div>
          <div className={`${card} p-3`}>
            <h3 className="mb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Konsol</h3>
            <pre className="max-h-40 min-h-12 overflow-auto font-mono text-xs whitespace-pre-wrap">
              {stdout.join('\n')}
              {trace.error && (!step || step.kind === 'error') && (
                <span className="block text-rose-600 dark:text-rose-400">
                  {trace.error.line}-qator: {trace.error.message}
                </span>
              )}
            </pre>
          </div>
        </div>

        <div className={`${card} min-h-[420px] overflow-auto p-4`}>
          {step ? (
            <>
              <p className="mb-4 rounded-md bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60" aria-live="polite">
                <span className="mr-2 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase dark:bg-slate-700">
                  {KIND_LABEL[step.kind]}
                </span>
                <span className="mr-2 font-mono text-xs text-slate-500">{step.line}-qator</span>
                {step.note}
              </p>
              <MemoryView step={step} prev={prev} />
            </>
          ) : (
            <p className="text-sm text-slate-500">{trace.error ? 'Kodda xato bor, chap tomonda belgilangan qatorni tekshiring.' : 'Kodni ishga tushiring.'}</p>
          )}
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Kod brauzerning o‘zida emas, xavfsiz interpretatorda bajariladi: tarmoq, DOM va global obyektlarga kirish yo‘q, {`3000`} qadam va 100 chaqiruv
        chuqurligi limiti bor. Qo‘llab-quvvatlanadi: o‘zgaruvchilar, funksiyalar, closure, rekursiya, sikllar, massiv/obyekt metodlari, try/catch.
        Hozircha yo‘q: class, async, destrukturizatsiya, spread.
      </p>
    </div>
  )
}
