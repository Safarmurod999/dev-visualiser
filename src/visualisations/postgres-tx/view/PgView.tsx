import { useMemo, useState } from 'react'
import { SimulationEngine } from '@/engine'
import { FiniteEngine } from '@/player/finiteEngine'
import { NarrativeBanner } from '@/player/NarrativeBanner'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { sharedTick, useVizAdapter } from '@/share/bridge'
import { ISOLATION_LABEL, ISOLATIONS, isIsolation, isPermutation, pgModel, sqlOf, TX_NAMES, type Isolation, type PgConfig, type PgState, type SessionName } from '../model'
import { narrativeFor, PG_SCENARIOS, type PgScenario } from '../presets'
import { Sequence } from './Sequence'
import { TxCards, WaitGraph } from './TxPanel'
import { Versions } from './Versions'

const identity = (n: number) => Array.from({ length: n }, (_, i) => i)

function buildConfig(sc: PgScenario, isolation: Isolation, order: readonly number[]): PgConfig {
  return { ...sc.config, isolation, steps: order.map((i) => sc.config.steps[i]) }
}
const makeEngine = (cfg: PgConfig) => new SimulationEngine(pgModel, cfg, { seed: 0 })

function ScheduleEditor({ sc, order, onChange }: { sc: PgScenario; order: number[]; onChange: (o: number[]) => void }) {
  const move = (pos: number, d: -1 | 1) => {
    const next = [...order]
    const j = pos + d
    if (j < 0 || j >= next.length) return
    ;[next[pos], next[j]] = [next[j], next[pos]]
    onChange(next)
  }
  const changed = order.some((v, i) => v !== i)
  return (
    <section className="card p-4" aria-label="Qadamlar tartibi">
      <header className="mb-2 flex items-center gap-2">
        <h3 className="text-sm font-semibold">Qadamlar tartibi</h3>
        {changed && (
          <button className="btn btn-xs ml-auto" onClick={() => onChange(identity(order.length))}>
            Asl tartib
          </button>
        )}
      </header>
      <p className="mb-2 text-[11px] text-slate-500">Seanslar buyruqlarni shu tartibda yuboradi. Tartibni o‘zgartiring — natija qayta hisoblanadi.</p>
      <ol className="flex flex-col gap-1">
        {order.map((orig, pos) => {
          const st = sc.config.steps[orig]
          return (
            <li key={orig} className="flex items-center gap-1.5 rounded-md border border-slate-200 px-1.5 py-1 text-[11px] dark:border-slate-700">
              <span className="w-12 shrink-0 font-semibold">{st.tx === 'V' ? 'VACUUM' : st.tx}</span>
              <code className="min-w-0 flex-1 truncate font-mono" title={sqlOf(st.stmt)}>
                {sqlOf(st.stmt)}
              </code>
              <button className="btn btn-xs btn-ghost btn-icon" aria-label={`${pos + 1}-qadamni yuqoriga`} disabled={pos === 0} onClick={() => move(pos, -1)}>
                ↑
              </button>
              <button className="btn btn-xs btn-ghost btn-icon" aria-label={`${pos + 1}-qadamni pastga`} disabled={pos === order.length - 1} onClick={() => move(pos, 1)}>
                ↓
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export default function PgView() {
  const [sc, setSc] = useState<PgScenario>(PG_SCENARIOS[0])
  const [isolation, setIsolation] = useState<Isolation>(PG_SCENARIOS[0].config.isolation)
  const [order, setOrder] = useState<number[]>(() => identity(PG_SCENARIOS[0].config.steps.length))
  const [runner] = useState(() => new FiniteEngine(makeEngine(PG_SCENARIOS[0].config), (s: Readonly<PgState>) => s.done))
  useEngine(runner)
  const player = usePlayer(runner, { ticksPerSecond: 1.2 })

  const reload = (next: PgScenario, iso: Isolation, ord: number[], seekTo = 0) => {
    player.pause()
    setSc(next)
    setIsolation(iso)
    setOrder(ord)
    runner.load(makeEngine(buildConfig(next, iso, ord)))
    runner.seek(Math.min(seekTo, runner.maxTick))
  }

  useVizAdapter({
    capture: () => {
      const d: Record<string, unknown> = { sc: sc.id, t: runner.tick }
      if (isolation !== sc.config.isolation) d.iso = isolation
      if (order.some((v, i) => v !== i)) d.order = order
      return d
    },
    apply: (d) => {
      const next = PG_SCENARIOS.find((x) => x.id === d.sc) ?? PG_SCENARIOS[0]
      const iso = isIsolation(d.iso) ? d.iso : next.config.isolation
      const ord = isPermutation(d.order, next.config.steps.length) ? d.order : identity(next.config.steps.length)
      reload(next, iso, ord, sharedTick(d))
      if (d.play === true) player.play()
    },
  })

  const s = runner.state as PgState
  const narrative = useMemo(() => ({ title: sc.title, narrative: narrativeFor(sc, buildConfig(sc, isolation, order), order) }), [sc, isolation, order])
  const used = new Set(sc.config.steps.map((st) => st.tx))
  const sessions: SessionName[] = [...TX_NAMES.filter((n) => used.has(n)), ...(used.has('V') ? (['V'] as const) : [])]
  const txNames = TX_NAMES.filter((n) => used.has(n))
  const isoChanged = isolation !== sc.config.isolation

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {PG_SCENARIOS.map((x) => (
          <button key={x.id} aria-pressed={x.id === sc.id} title={x.summary} onClick={() => reload(x, x.config.isolation, identity(x.config.steps.length))} className="chip">
            {x.title}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs text-slate-500">Izolyatsiya:</span>
        <div className="segmented" role="radiogroup" aria-label="Izolyatsiya darajasi">
          {ISOLATIONS.map((iso) => (
            <button key={iso} role="radio" aria-checked={isolation === iso} onClick={() => reload(sc, iso, order)}>
              {ISOLATION_LABEL[iso]}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-slate-500">Read Uncommitted PostgreSQL’da Read Committed kabi ishlaydi.</span>
        {isoChanged && <span className="text-[11px] text-amber-600">Ssenariy {ISOLATION_LABEL[sc.config.isolation]} uchun yozilgan — izohlar asl daraja haqida.</span>}
      </div>

      <PlayerControls engine={runner} player={player} unit="qadam" />
      <NarrativeBanner scenario={narrative} tick={runner.tick} onSeek={(t) => runner.seek(t)} />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Sequence s={s} sessions={sessions} />
          <Versions s={s} />
        </div>
        <div className="flex flex-col gap-4">
          <TxCards s={s} names={txNames} />
          <WaitGraph s={s} names={txNames} />
          <ScheduleEditor sc={sc} order={order} onChange={(o) => reload(sc, isolation, o)} />
        </div>
      </div>
    </div>
  )
}
