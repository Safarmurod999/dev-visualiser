import type { SimulationEngine } from '@/engine'
import { keyCounts, members, type ShardingConfig, type ShardingInput, type ShardingState } from '../model'
import { NODE_COLORS } from './colors'

type Engine = SimulationEngine<ShardingState, ShardingConfig, ShardingInput>

/** Tugunlar bo'yicha yuk (so'rov/s, sig'im chizig'i bilan) va kalitlar soni. */
export function LoadBars({ engine }: { engine: Engine }) {
  const s = engine.state
  const send = (i: ShardingInput) => engine.dispatch(i)
  const cap = s.config.capacity
  const idx = s.nodes.map((_, i) => i).filter((i) => s.nodes[i].member || keyCounts(s)[i] > 0)
  const counts = keyCounts(s)
  const targets = keyCounts(s, s.target)
  const scale = Math.max(cap * 1.5, ...idx.map((i) => s.load[i] ?? 0))
  const maxKeys = Math.max(1, ...idx.map((i) => counts[i]))
  const canRemove = members(s.nodes).length > 1
  return (
    <section className="card self-start p-3" aria-label="Tugunlar yuki">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">Tugunlar: yuk va kalitlar</h3>
        <span className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <span className="inline-block h-3 w-0 border-l-2 border-dashed border-slate-500" /> sig‘im {cap} so‘rov/s
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {idx.map((i) => {
          const n = s.nodes[i]
          const load = s.load[i] ?? 0
          const over = load > cap
          const delta = targets[i] - counts[i]
          return (
            <div key={n.name} className={`grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-2 ${!n.member ? 'opacity-50' : ''}`}>
              <span className="font-mono text-sm font-semibold" style={{ color: NODE_COLORS[i] }}>
                {n.name}
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="relative h-3.5 rounded bg-slate-100 dark:bg-slate-800">
                  <div className="absolute inset-y-0 left-0 rounded" style={{ width: `${(Math.min(load, scale) / scale) * 100}%`, background: NODE_COLORS[i] }} />
                  <div className="absolute -inset-y-0.5 w-0 border-l-2 border-dashed border-slate-500" style={{ left: `${(cap / scale) * 100}%` }} />
                </div>
                <div className="relative h-1.5 rounded bg-slate-100 dark:bg-slate-800">
                  <div className="absolute inset-y-0 left-0 rounded bg-slate-400 dark:bg-slate-500" style={{ width: `${(counts[i] / maxKeys) * 100}%` }} />
                </div>
                <div className="flex flex-wrap gap-x-3 text-[11px] text-slate-500">
                  <span className={`font-mono tabular-nums ${over ? 'font-semibold text-rose-600' : ''}`}>{Math.round(load)} so‘rov/s</span>
                  <span className="font-mono tabular-nums">{counts[i]} kalit</span>
                  {delta !== 0 && (
                    <span className={`font-mono tabular-nums ${delta > 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {delta > 0 ? `+${delta}` : delta} ko‘chmoqda
                    </span>
                  )}
                  {!n.up && <span className="font-semibold text-rose-600">yiqilgan</span>}
                  {!n.member && <span>olib tashlangan</span>}
                </div>
              </div>
              {n.member ? (
                <div className="flex gap-1">
                  {n.up ? (
                    <button className="btn btn-xs btn-danger" onClick={() => send({ type: 'crash', node: i })}>
                      Yiqitish
                    </button>
                  ) : (
                    <button className="btn btn-xs" onClick={() => send({ type: 'recover', node: i })}>
                      Yoqish
                    </button>
                  )}
                  <button className="btn btn-xs" disabled={!canRemove} onClick={() => send({ type: 'removeNode', node: i })}>
                    Olib tashlash
                  </button>
                </div>
              ) : (
                <span />
              )}
            </div>
          )
        })}
      </div>
      <p className="mt-2 text-[11px] text-slate-500">Rangli chiziq — so‘rovlar/s, kulrang ingichka chiziq — saqlanayotgan kalitlar soni.</p>
    </section>
  )
}
