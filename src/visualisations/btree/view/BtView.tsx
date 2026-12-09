import { useState, type ReactNode } from 'react'
import { SimulationEngine } from '@/engine'
import { FiniteEngine } from '@/player/finiteEngine'
import { NarrativeBanner } from '@/player/NarrativeBanner'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { sharedTick, useVizAdapter } from '@/share/bridge'
import { Panel, Select } from '@/ui/controls'
import { height, leafChain, MAX_ORDER, MIN_ORDER } from '../btree'
import { btModel, isOps, MAX_KEY, MAX_OPS, opLabel, type BtConfig, type BtOp, type BtState, type OpResult } from '../model'
import { BT_SCENARIOS, pseudoRandomKeys, type BtScenario } from '../presets'
import { CompositePanel, PlannerPanel } from './Planner'
import { TreeView } from './TreeView'

const ORDERS = Array.from({ length: MAX_ORDER - MIN_ORDER + 1 }, (_, i) => ({
  value: MIN_ORDER + i,
  label: `${MIN_ORDER + i} kalit`,
}))
const makeEngine = (cfg: BtConfig) => new SimulationEngine(btModel, cfg, { seed: 0 })

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="card px-3 py-2" title={hint}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className="font-mono text-lg font-semibold tabular-nums">{value}</div>
    </div>
  )
}

function describe(r: OpResult): string {
  const pages = `${r.pagesRead} sahifa o‘qildi`
  switch (r.op.kind) {
    case 'insert':
      if (r.duplicate) return `${r.op.key} allaqachon bor (${pages}).`
      if (r.splits.length === 0) return `${r.op.key} bargga joylandi: ${pages}, bo‘linish yo‘q.`
      return `${r.op.key} qo‘shildi: ${pages}, ${r.splits.length} ta bo‘linish (${r.splits.map((s) => `${s.leaf ? 'barg' : 'ichki tugun'} → ${s.promoted} yuqoriga`).join(', ')})${r.newRoot ? ', yangi ildiz — daraxt bir qavat o‘sdi' : ''}.`
    case 'search':
      return r.found ? `${r.op.key} topildi: ${pages} (daraxt balandligi).` : `${r.op.key} yo‘q: ${pages} o‘qib aniqlandi.`
    case 'delete':
      return r.found ? `${r.op.key} o‘chirildi${r.removedNodes.length ? `, ${r.removedNodes.length} ta bo‘sh sahifa uzildi` : ''}.` : `${r.op.key} topilmadi.`
    case 'range':
      return `${r.keys.length} ta kalit topildi: ${r.path.length} sahifa pastga + ${r.leaves.length - 1} ta qo‘shni barg zanjir bo‘ylab = ${pages}.`
  }
}

function OpControls({
  onAdd,
  onRandom,
  onClear,
  order,
  onOrder,
}: {
  onAdd: (op: BtOp) => void
  onRandom: () => void
  onClear: () => void
  order: number
  onOrder: (o: number) => void
}) {
  const [key, setKey] = useState('42')
  const [from, setFrom] = useState('20')
  const [to, setTo] = useState('60')
  const num = (v: string) => {
    const n = Math.round(Number(v))
    return Number.isFinite(n) && n >= 0 && n <= MAX_KEY ? n : null
  }
  const k = num(key)
  const a = num(from)
  const b = num(to)
  return (
    <Panel title="Amallar">
      <Select label="Tugun sig‘imi" value={order} options={ORDERS} onChange={onOrder} />
      <label className="flex items-center gap-2 text-xs">
        <span className="w-12 shrink-0 text-slate-600 dark:text-slate-300">Kalit</span>
        <input className="field w-full font-mono" inputMode="numeric" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Kalit" />
      </label>
      <div className="flex flex-wrap gap-1.5">
        <button className="btn btn-sm btn-primary" disabled={k === null} onClick={() => k !== null && onAdd({ kind: 'insert', key: k })}>
          Qo‘shish
        </button>
        <button className="btn btn-sm" disabled={k === null} onClick={() => k !== null && onAdd({ kind: 'search', key: k })}>
          Qidirish
        </button>
        <button className="btn btn-sm btn-danger" disabled={k === null} onClick={() => k !== null && onAdd({ kind: 'delete', key: k })}>
          O‘chirish
        </button>
      </div>
      <div className="flex items-center gap-1.5 text-xs">
        <span className="w-12 shrink-0 text-slate-600 dark:text-slate-300">Oraliq</span>
        <input className="field w-full font-mono" inputMode="numeric" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Oraliq boshi" />
        <span>…</span>
        <input className="field w-full font-mono" inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Oraliq oxiri" />
      </div>
      <button className="btn btn-sm" disabled={a === null || b === null} onClick={() => a !== null && b !== null && onAdd({ kind: 'range', from: a, to: b })}>
        Diapazon qidirish
      </button>
      <div className="flex flex-wrap gap-1.5 border-t border-slate-200 pt-2 dark:border-slate-700">
        <button className="btn btn-sm" onClick={onRandom}>
          Tasodifiy 10 ta qo‘shish
        </button>
        <button className="btn btn-sm btn-ghost" onClick={onClear}>
          Tozalash
        </button>
      </div>
    </Panel>
  )
}

export default function BtView() {
  const [sc, setSc] = useState<BtScenario | null>(BT_SCENARIOS[0])
  const [config, setConfig] = useState<BtConfig>(BT_SCENARIOS[0].config)
  const [runner] = useState(() => new FiniteEngine(makeEngine(BT_SCENARIOS[0].config), (s: Readonly<BtState>) => s.done, MAX_OPS + 5))
  useEngine(runner)
  const player = usePlayer(runner, { ticksPerSecond: 2 })

  const reload = (next: BtScenario | null, cfg: BtConfig, seekTo = 0) => {
    player.pause()
    setSc(next)
    setConfig(cfg)
    runner.load(makeEngine(cfg))
    runner.seek(Math.min(seekTo, runner.maxTick))
  }
  // foydalanuvchi amali: oxiriga qo'shiladi va natija darhol ko'rsatiladi
  const append = (ops: BtOp[]) => {
    const cfg = { ...config, ops: [...config.ops, ...ops].slice(-MAX_OPS) }
    reload(null, cfg, Number.MAX_SAFE_INTEGER)
  }

  useVizAdapter({
    capture: () => {
      const d: Record<string, unknown> = { t: runner.tick }
      if (sc && sc.config === config) d.sc = sc.id
      else {
        d.sc = sc?.id ?? null
        d.order = config.order
        d.ops = config.ops
      }
      return d
    },
    apply: (d) => {
      const base = BT_SCENARIOS.find((x) => x.id === d.sc) ?? null
      const custom = isOps(d.ops)
      const order = typeof d.order === 'number' && d.order >= MIN_ORDER && d.order <= MAX_ORDER ? Math.round(d.order) : (base?.config.order ?? 4)
      const cfg: BtConfig = custom
        ? {
            order,
            ops: d.ops as BtOp[],
            planner: base?.config.planner ?? BT_SCENARIOS[0].config.planner,
          }
        : (base ?? BT_SCENARIOS[0]).config
      reload(custom ? null : (base ?? BT_SCENARIOS[0]), cfg, sharedTick(d))
      if (d.play === true) player.play()
    },
  })

  const s = runner.state as BtState
  const t = s.tree
  const last = s.executed > 0 ? s.results[s.executed - 1] : null
  const leaves = leafChain(t)
  const fill = leaves.length > 0 && t.size > 0 ? leaves.reduce((a, n) => a + n.keys.length, 0) / (leaves.length * t.order) : 0

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {BT_SCENARIOS.map((x) => (
          <button key={x.id} aria-pressed={x.id === sc?.id} title={x.summary} onClick={() => reload(x, x.config)} className="chip">
            {x.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={runner} player={player} unit="amal" />
      <NarrativeBanner scenario={sc && sc.config === config ? sc : null} tick={runner.tick} onSeek={(x) => runner.seek(x)} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Stat label="Kalitlar" value={t.size} />
        <Stat label="Balandlik" value={height(t)} hint="Nuqtaviy qidiruvda o‘qiladigan sahifalar soni" />
        <Stat label="Sahifalar" value={Object.keys(t.nodes).length} hint="Har tugun — bitta sahifa" />
        <Stat label="Barglar to‘liqligi" value={`${Math.round(fill * 100)}%`} />
        <Stat label="Oxirgi amal" value={last ? `${last.pagesRead} sahifa` : '—'} hint="Oxirgi amalda o‘qilgan sahifalar" />
      </div>

      <section className="card flex flex-col gap-3 p-4" aria-label="B-tree">
        <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="text-sm font-semibold">Indeks daraxti</h3>
          {last && <code className="font-mono text-xs text-sky-700 dark:text-sky-300">{opLabel(last.op)}</code>}
          {last && <span className="text-xs text-slate-600 dark:text-slate-300">{describe(last)}</span>}
        </header>
        <TreeView tree={t} last={last} />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-4 rounded-sm border-2 border-sky-500" /> qidiruv yo‘li
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-4 rounded-sm border-2 border-amber-500" /> bo‘linishda yaratilgan
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-4 rounded-sm border-2 border-violet-500" /> zanjir bo‘ylab o‘qilgan barg
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-4 rounded-sm bg-emerald-500/30" /> topilgan kalit
          </span>
        </div>
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="card p-4" aria-label="Amallar tarixi">
          <h3 className="mb-2 text-sm font-semibold">Amallar ({config.ops.length})</h3>
          {config.ops.length === 0 ? (
            <p className="text-xs text-slate-500">Bo‘sh daraxt. O‘ngdagi panel orqali kalit qo‘shing.</p>
          ) : (
            <ol className="flex max-h-32 flex-wrap gap-1 overflow-auto">
              {config.ops.map((op, i) => (
                <li key={i}>
                  <button
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
                      i === s.executed - 1
                        ? 'bg-sky-600 text-white'
                        : i < s.executed
                          ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          : 'text-slate-400 ring-1 ring-slate-200 ring-inset dark:ring-slate-700'
                    }`}
                    onClick={() => runner.seek(i + 1)}
                    title={`${i + 1}-amalgacha o‘tish`}
                  >
                    {opLabel(op)}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
        <OpControls
          order={config.order}
          onOrder={(o) => reload(null, { ...config, order: o }, Number.MAX_SAFE_INTEGER)}
          onAdd={(op) => append([op])}
          onRandom={() => {
            const present = new Set(config.ops.filter((o) => o.kind === 'insert').map((o) => (o as { key: number }).key))
            const fresh = pseudoRandomKeys(60, config.ops.length + 11)
              .filter((k) => !present.has(k))
              .slice(0, 10)
            append(fresh.map((key) => ({ kind: 'insert', key })))
          }}
          onClear={() => reload(null, { ...config, ops: [] })}
        />
      </div>

      <PlannerPanel key={sc?.id ?? 'custom'} initial={config.planner} />
      <CompositePanel />
    </div>
  )
}
