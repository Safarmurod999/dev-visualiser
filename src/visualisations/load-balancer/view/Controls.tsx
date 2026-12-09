import type { SimulationEngine } from '@/engine'
import { Panel, Select, Slider, Stepper } from '@/ui/controls'
import { ALGORITHM_LABELS, MAX_BACKENDS, MIN_BACKENDS, type Algorithm, type LbConfig, type LbInput, type LbState } from '../model'
import type { LbSelection } from './graph'

type Engine = SimulationEngine<LbState, LbConfig, LbInput>

const ALGORITHMS: { value: Algorithm; label: string }[] = (Object.keys(ALGORITHM_LABELS) as Algorithm[]).map((a) => ({ value: a, label: ALGORITHM_LABELS[a] }))
const ALGO_HINT: Record<Algorithm, string> = {
  'round-robin': 'Navbat bilan, og‘irlik va yukni hisobga olmaydi.',
  weighted: 'Og‘irlikka mos ulush (nginx standart algoritmi).',
  'least-conn': 'Eng kam faol ulanishi bor serverga.',
  'ip-hash': 'Bir IP doim bir serverga (sticky).',
  p2c: 'Ikki tasodifiy serverdan yuki kamrog‘iga.',
}
const KEYS = [
  { value: 'global' as const, label: 'umumiy (hammaga bitta)' },
  { value: 'client' as const, label: 'har IP uchun alohida' },
]

function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex items-center gap-2 text-xs" title={hint}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export function LbControls({ engine, selection, onSelect }: { engine: Engine; selection: LbSelection; onSelect: (s: LbSelection) => void }) {
  const s = engine.state
  const c = s.config
  const send = (i: LbInput) => engine.dispatch(i)
  const set = (patch: Extract<LbInput, { type: 'setConfig' }>['patch']) => send({ type: 'setConfig', patch })
  const idx = selection?.kind === 'backend' && selection.index < s.backends.length ? selection.index : null
  const b = idx !== null ? s.backends[idx] : null

  return (
    <div className="flex flex-col gap-3">
      <Panel title="Upstream">
        <Select label="Algoritm" value={c.algorithm} options={ALGORITHMS} onChange={(v) => set({ algorithm: v })} />
        <p className="-mt-1 text-[11px] text-slate-500">{ALGO_HINT[c.algorithm]}</p>
        <Stepper
          label="Backend’lar"
          value={s.backends.length}
          min={MIN_BACKENDS}
          max={MAX_BACKENDS}
          onDec={() => {
            if (idx === s.backends.length - 1) onSelect(null)
            send({ type: 'removeBackend' })
          }}
          onInc={() => send({ type: 'addBackend' })}
        />
        <Check
          label="Xatoda keyingi serverga (proxy_next_upstream)"
          checked={c.nextUpstream}
          onChange={(v) => set({ nextUpstream: v })}
          hint="Ulanish rad etilsa yoki navbat to‘la bo‘lsa, so‘rov boshqa serverga yuboriladi"
        />
      </Panel>

      <Panel title="Trafik">
        <Slider label="So‘rovlar" value={c.requestRate} min={0} max={1200} step={10} unit="r/s" onCommit={(v) => set({ requestRate: v })} />
        <Slider label="Timeout (proxy_read_timeout)" value={c.timeoutMs} min={200} max={5000} step={100} format={(v) => `${v / 1000} s`} onCommit={(v) => set({ timeoutMs: v })} />
        <Slider label="Klient IP’lari" value={c.clients} min={1} max={200} onCommit={(v) => set({ clients: v })} />
        <Slider
          label="Issiq klient ulushi"
          value={Math.round(c.hotClientShare * 100)}
          min={0}
          max={90}
          step={5}
          unit="%"
          onCommit={(v) => set({ hotClientShare: v / 100 })}
        />
        <button className="btn btn-sm" onClick={() => send({ type: 'burst', multiplier: 3, seconds: 5 })}>
          Trafik portlashi (×3, 5 s)
        </button>
      </Panel>

      <Panel title="Health check">
        <Slider
          label="max_fails"
          value={c.maxFails}
          min={0}
          max={10}
          format={(v) => (v === 0 ? 'o‘chiq' : String(v))}
          onCommit={(v) => set({ maxFails: v })}
        />
        <Slider label="fail_timeout" value={c.failTimeoutMs} min={1000} max={30_000} step={1000} format={(v) => `${v / 1000} s`} onCommit={(v) => set({ failTimeoutMs: v })} />
        <Check label="Active health check" checked={c.activeHealthCheck} onChange={(v) => set({ activeHealthCheck: v })} hint="Nginx o‘zi har necha soniyada serverlarni tekshiradi" />
        {c.activeHealthCheck && (
          <Slider label="Tekshiruv oralig‘i" value={c.healthIntervalMs} min={500} max={10_000} step={500} format={(v) => `${v / 1000} s`} onCommit={(v) => set({ healthIntervalMs: v })} />
        )}
        <Slider
          label="slow_start"
          value={c.slowStartMs}
          min={0}
          max={30_000}
          step={1000}
          format={(v) => (v === 0 ? 'o‘chiq' : `${v / 1000} s`)}
          onCommit={(v) => set({ slowStartMs: v })}
        />
      </Panel>

      <Panel title="limit_req">
        <Check label="Yoqilgan" checked={c.rateLimit.enabled} onChange={(v) => send({ type: 'setRateLimit', patch: { enabled: v } })} />
        {c.rateLimit.enabled && (
          <>
            <Slider label="rate" value={c.rateLimit.rate} min={10} max={1000} step={10} unit="r/s" onCommit={(v) => send({ type: 'setRateLimit', patch: { rate: v } })} />
            <Slider label="burst" value={c.rateLimit.burst} min={0} max={200} step={5} onCommit={(v) => send({ type: 'setRateLimit', patch: { burst: v } })} />
            <Check label="nodelay" checked={c.rateLimit.nodelay} onChange={(v) => send({ type: 'setRateLimit', patch: { nodelay: v } })} hint="burst ichidagi so‘rovlar kutmasdan o‘tadi" />
            <Select label="Kalit" value={c.rateLimit.key} options={KEYS} onChange={(v) => send({ type: 'setRateLimit', patch: { key: v } })} />
          </>
        )}
      </Panel>

      {b && idx !== null ? (
        <Panel
          title={
            <span>
              Backend: <span className="font-mono text-sky-600 dark:text-sky-300">{b.cfg.name}</span>
            </span>
          }
          actions={
            <button className="btn btn-xs btn-ghost" onClick={() => onSelect(null)}>
              Yopish
            </button>
          }
        >
          <Slider label="weight" value={b.cfg.weight} min={0} max={10} format={(v) => (v === 0 ? '0 (down)' : String(v))} onCommit={(v) => send({ type: 'setBackend', index: idx, patch: { weight: v } })} />
          <Slider label="Worker’lar" value={b.cfg.concurrency} min={1} max={32} onCommit={(v) => send({ type: 'setBackend', index: idx, patch: { concurrency: v } })} />
          <Slider
            label="Sekinlashuv"
            value={Math.min(20, b.server.slowdown)}
            min={1}
            max={20}
            step={0.5}
            format={(v) => `×${v}`}
            onCommit={(v) => send({ type: 'setBackend', index: idx, patch: { slowdown: v } })}
          />
          <Slider
            label="500 xatolar"
            value={Math.round(b.cfg.errorRate * 100)}
            min={0}
            max={100}
            step={5}
            unit="%"
            onCommit={(v) => send({ type: 'setBackend', index: idx, patch: { errorRate: v / 100 } })}
          />
          <div className="flex flex-wrap gap-1.5">
            {b.server.up ? (
              <>
                <button className="btn btn-sm btn-danger" onClick={() => send({ type: 'crash', index: idx })}>
                  Yiqitish
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => send({ type: 'setBackend', index: idx, patch: { slowdown: b.server.slowdown >= 100 ? 1 : 1000 } })}
                >
                  {b.server.slowdown >= 100 ? 'Osilishdan chiqarish' : 'Osilib qolish'}
                </button>
              </>
            ) : (
              <button className="btn btn-sm btn-primary" onClick={() => send({ type: 'recover', index: idx })}>
                Qayta ishga tushirish
              </button>
            )}
          </div>
        </Panel>
      ) : (
        <p className="rounded-xl border border-dashed border-slate-300 p-3 text-xs text-slate-500 dark:border-slate-700">
          Backend’ni yiqitish, sekinlashtirish yoki og‘irligini o‘zgartirish uchun grafda uni bosing.
        </p>
      )}
    </div>
  )
}
