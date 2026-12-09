import { useState } from 'react'
import type { SimulationEngine } from '@/engine'
import { Panel, Select, Slider } from '@/ui/controls'
import { EDGE_ENDS, EDGES, type BackoffKind, type EdgeId, type ResilienceConfig, type ResilienceInput, type ResilienceState } from '../model'
import type { ResSelection } from './Topology'

type Engine = SimulationEngine<ResilienceState, ResilienceConfig, ResilienceInput>

const BACKOFFS: { value: BackoffKind; label: string }[] = [
  { value: 'none', label: 'darhol' },
  { value: 'constant', label: 'doimiy' },
  { value: 'exponential', label: 'eksponensial' },
]
const ms = (v: number) => (v >= 1000 ? `${Number((v / 1000).toFixed(1))} s` : `${v} ms`)

function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex items-center gap-2 text-xs" title={hint}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export function ResControls({ engine, selection, onSelect }: { engine: Engine; selection: ResSelection; onSelect: (s: ResSelection) => void }) {
  const s = engine.state
  const send = (i: ResilienceInput) => engine.dispatch(i)
  const [edge, setEdge] = useState<EdgeId>('BC')
  const p = s.config.policies[edge]
  const setP = (patch: Extract<ResilienceInput, { type: 'setPolicy' }>['patch']) => send({ type: 'setPolicy', edge, patch })
  const setB = (patch: Extract<ResilienceInput, { type: 'setBreaker' }>['patch']) => send({ type: 'setBreaker', edge, patch })
  const svc = selection ? s.services[selection] : null

  return (
    <div className="flex flex-col gap-3">
      <Panel title="Trafik">
        <Slider label="Foydalanuvchilar" value={s.config.requestRate} min={0} max={400} step={10} unit="r/s" onCommit={(v) => send({ type: 'setRate', value: v })} />
        <button className="btn btn-sm" onClick={() => send({ type: 'surge', multiplier: 3, seconds: 5 })}>
          Trafik portlashi (×3, 5 s)
        </button>
      </Panel>

      <Panel
        title="Chaqiruv siyosati"
        actions={
          <div className="segmented" role="tablist" aria-label="Bog‘lanish">
            {EDGES.map((e) => (
              <button key={e} role="tab" aria-selected={edge === e} onClick={() => setEdge(e)}>
                {EDGE_ENDS[e][0]}→{EDGE_ENDS[e][1]}
              </button>
            ))}
          </div>
        }
      >
        <Slider label="Timeout" value={p.timeoutMs} min={100} max={10_000} step={100} format={ms} onCommit={(v) => setP({ timeoutMs: v })} />
        <Slider label="Retry’lar" value={p.retries} min={0} max={5} onCommit={(v) => setP({ retries: v })} />
        {p.retries > 0 && (
          <>
            <Select label="Backoff" value={p.backoff} options={BACKOFFS} onChange={(v) => setP({ backoff: v })} />
            {p.backoff !== 'none' && <Slider label="Boshlang‘ich kutish" value={p.baseMs} min={10} max={1000} step={10} format={ms} onCommit={(v) => setP({ baseMs: v })} />}
            <Check label="Jitter (tasodifiy kutish)" checked={p.jitter} onChange={(v) => setP({ jitter: v })} hint="Full jitter: kutish [0, delay] oralig‘ida" />
            <Slider
              label="Retry budget"
              value={Math.round(p.retryBudget * 100)}
              min={0}
              max={100}
              step={5}
              format={(v) => (v === 0 ? 'cheksiz' : `${v}%`)}
              onCommit={(v) => setP({ retryBudget: v / 100 })}
            />
          </>
        )}
        <Slider label="Bulkhead" value={p.bulkhead} min={0} max={64} format={(v) => (v === 0 ? 'o‘chiq' : `${v} ta parallel`)} onCommit={(v) => setP({ bulkhead: v })} />
        <Check label="Fallback (zaxira javob)" checked={p.fallback} onChange={(v) => setP({ fallback: v })} />
        <div className="border-t border-slate-200 pt-2.5 dark:border-slate-800">
          <Check label="Circuit breaker" checked={p.breaker.enabled} onChange={(v) => setB({ enabled: v })} />
        </div>
        {p.breaker.enabled && (
          <>
            <Slider label="Xato chegarasi" value={Math.round(p.breaker.failureRate * 100)} min={5} max={100} step={5} unit="%" onCommit={(v) => setB({ failureRate: v / 100 })} />
            <Slider label="Minimal chaqiruvlar" value={p.breaker.minCalls} min={1} max={100} onCommit={(v) => setB({ minCalls: v })} />
            <Slider label="Open muddati" value={p.breaker.openMs} min={500} max={30_000} step={500} format={ms} onCommit={(v) => setB({ openMs: v })} />
            <Slider label="Sinov chaqiruvlari" value={p.breaker.probes} min={1} max={10} onCommit={(v) => setB({ probes: v })} />
          </>
        )}
      </Panel>

      {svc && selection ? (
        <Panel
          title={
            <span>
              Xizmat: <span className="font-mono text-sky-600 dark:text-sky-300">{selection}</span>
            </span>
          }
          actions={
            <button className="btn btn-xs btn-ghost" onClick={() => onSelect(null)}>
              Yopish
            </button>
          }
        >
          <Slider label="Worker’lar" value={svc.cfg.concurrency} min={1} max={128} onCommit={(v) => send({ type: 'setService', service: selection, patch: { concurrency: v } })} />
          <Slider
            label="Xatolar"
            value={Math.round(svc.cfg.errorRate * 100)}
            min={0}
            max={100}
            step={5}
            unit="%"
            onCommit={(v) => send({ type: 'setService', service: selection, patch: { errorRate: v / 100 } })}
          />
          <Slider
            label="Sekinlashuv"
            value={Math.min(20, svc.slowdown)}
            min={1}
            max={20}
            step={0.5}
            format={(v) => `×${v}`}
            onCommit={(v) => send({ type: 'setService', service: selection, patch: { slowdown: v } })}
          />
          <div className="flex flex-wrap gap-1.5">
            {svc.down ? (
              <button className="btn btn-sm btn-primary" onClick={() => send({ type: 'setService', service: selection, patch: { down: false } })}>
                Qayta ishga tushirish
              </button>
            ) : (
              <>
                <button className="btn btn-sm btn-danger" onClick={() => send({ type: 'setService', service: selection, patch: { down: true } })}>
                  Yiqitish
                </button>
                <button className="btn btn-sm" onClick={() => send({ type: 'setService', service: selection, patch: { slowdown: svc.slowdown >= 100 ? 1 : 1000 } })}>
                  {svc.slowdown >= 100 ? 'Osilishdan chiqarish' : 'Osilib qolish'}
                </button>
              </>
            )}
          </div>
        </Panel>
      ) : (
        <p className="rounded-xl border border-dashed border-slate-300 p-3 text-xs text-slate-500 dark:border-slate-700">
          Xizmatni yiqitish, sekinlashtirish yoki xato qo‘shish uchun grafda A, B yoki C ni bosing.
        </p>
      )}
    </div>
  )
}
