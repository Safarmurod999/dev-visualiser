import type { SimulationEngine } from '@/engine'
import { Panel, Slider } from '@/ui/controls'
import type { CacheControl, CdnConfig, CdnInput, CdnState } from '../model'

type Engine = SimulationEngine<CdnState, CdnConfig, CdnInput>
const CC: { value: CacheControl; label: string }[] = [
  { value: 'max-age', label: 'public, max-age' },
  { value: 'no-store', label: 'no-store' },
]

export function CdnControls({ engine }: { engine: Engine }) {
  const s = engine.state
  const c = s.config
  const send = (i: CdnInput) => engine.dispatch(i)
  return (
    <div className="flex flex-col gap-3">
      <Panel title="Kesh">
        <div className="segmented" role="radiogroup" aria-label="Cache-Control">
          {CC.map((o) => (
            <button key={o.value} role="radio" aria-checked={c.cacheControl === o.value} onClick={() => send({ type: 'setCache', cacheControl: o.value })}>
              {o.label}
            </button>
          ))}
        </div>
        <Slider label="TTL (max-age)" value={c.ttl} min={1} max={300} unit="s" onCommit={(v) => send({ type: 'setCache', ttl: v })} />
        <Slider label="Edge sig‘imi" value={c.capacity} min={10} max={500} step={10} unit="obyekt" onCommit={(v) => send({ type: 'setCache', capacity: v })} />
        <label className="flex items-center gap-2 text-xs" title="Edge’lar origin o‘rniga Frankfurtdagi umumiy kesh qatlamidan so‘raydi">
          <input type="checkbox" checked={c.shield} onChange={(e) => send({ type: 'setShield', on: e.target.checked })} />
          Origin shield
        </label>
        <button className="btn btn-sm btn-danger self-start" onClick={() => send({ type: 'purge' })}>
          Purge (hammasini tozalash)
        </button>
      </Panel>

      <Panel title="Trafik">
        <Slider label="So‘rovlar" value={c.rate} min={0} max={800} step={10} unit="so‘rov/s" onCommit={(v) => send({ type: 'setTraffic', rate: v })} />
        <Slider label="Obyektlar soni" value={c.catalog} min={50} max={2000} step={50} onCommit={(v) => send({ type: 'setTraffic', catalog: v })} />
        {s.viral ? (
          <button className="btn btn-sm self-start" onClick={() => send({ type: 'stopViral' })}>
            Virusli obyektni to‘xtatish ({Math.round(s.viral.share * 100)}%)
          </button>
        ) : (
          <button className="btn btn-sm self-start" onClick={() => send({ type: 'viral', share: 0.5 })} title="So‘rovlarning 50% yangi, hali keshlanmagan obyektga">
            Virusli obyekt (50%)
          </button>
        )}
      </Panel>

      <Panel title="Origin">
        <Slider label="Sig‘im" value={c.originCapacity} min={20} max={1000} step={10} unit="so‘rov/s" onCommit={(v) => send({ type: 'setOrigin', capacity: v })} />
        <p className="text-[11px] leading-snug text-slate-500">Yuk sig‘imga yaqinlashganda javob vaqti navbat tufayli keskin o‘sadi.</p>
      </Panel>
    </div>
  )
}
