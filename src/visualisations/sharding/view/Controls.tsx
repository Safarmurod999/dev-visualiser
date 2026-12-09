import type { SimulationEngine } from '@/engine'
import { Panel, Slider } from '@/ui/controls'
import { MAX_NODES, members, PATTERN_LABEL, PATTERNS, STRATEGIES, STRATEGY_LABEL, type ShardingConfig, type ShardingInput, type ShardingState } from '../model'

type Engine = SimulationEngine<ShardingState, ShardingConfig, ShardingInput>

const SHORT: Record<string, string> = { modulo: 'hash % N', consistent: 'Halqa', range: 'Range' }

const STRATEGY_HINT: Record<string, string> = {
  modulo: 'Egasi = hash(key) % N. Sodda, lekin N o‘zgarsa deyarli hamma kalit ko‘chadi.',
  consistent: 'Kalit halqada soat yo‘nalishidagi birinchi tugun nuqtasiga tegishli. Tugun qo‘shilsa ~1/(N+1) kalit ko‘chadi.',
  range: 'ID diapazonlari. Diapazon so‘rovlari arzon, lekin ketma-ket ID’lar bitta shard’ni qizdiradi.',
}

export function ShardControls({ engine }: { engine: Engine }) {
  const s = engine.state
  const c = s.config
  const send = (i: ShardingInput) => engine.dispatch(i)
  const count = members(s.nodes).length
  return (
    <div className="flex flex-col gap-3">
      <Panel title="Taqsimlash usuli">
        <div className="segmented" role="radiogroup" aria-label="Taqsimlash usuli">
          {STRATEGIES.map((st) => (
            <button key={st} role="radio" title={STRATEGY_LABEL[st]} aria-label={STRATEGY_LABEL[st]} aria-checked={c.strategy === st} onClick={() => send({ type: 'setStrategy', strategy: st })}>
              {SHORT[st]}
            </button>
          ))}
        </div>
        <p className="text-[11px] leading-snug text-slate-500">{STRATEGY_HINT[c.strategy]}</p>
        {c.strategy === 'consistent' && (
          <Slider label="Virtual tugunlar" value={c.vnodes} min={1} max={256} onCommit={(v) => send({ type: 'setVnodes', vnodes: v })} />
        )}
      </Panel>

      <Panel title="Klaster">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-600 dark:text-slate-300">Tugunlar: {count}</span>
          <button className="btn btn-sm btn-primary" disabled={count >= MAX_NODES} onClick={() => send({ type: 'addNode' })}>
            Tugun qo‘shish
          </button>
        </div>
        <Slider label="Tugun sig‘imi" value={c.capacity} min={10} max={300} step={5} unit="/s" onCommit={(v) => send({ type: 'setCapacity', capacity: v })} />
        <Slider label="Ko‘chirish tezligi" value={c.migrationRate} min={10} max={1000} step={10} unit="kalit/s" onCommit={(v) => send({ type: 'setMigrationRate', rate: v })} />
      </Panel>

      <Panel title="Trafik">
        <Slider label="So‘rovlar" value={c.rate} min={0} max={500} step={10} unit="/s" onCommit={(v) => send({ type: 'setTraffic', rate: v })} />
        <div className="segmented" role="radiogroup" aria-label="Kalitlar taqsimoti">
          {PATTERNS.map((p) => (
            <button key={p} role="radio" aria-checked={c.pattern === p} onClick={() => send({ type: 'setTraffic', pattern: p })}>
              {PATTERN_LABEL[p]}
            </button>
          ))}
        </div>
        {c.pattern === 'hot' && (
          <Slider
            label="Issiq kalit ulushi"
            value={Math.round(c.hotShare * 100)}
            min={0}
            max={90}
            step={5}
            format={(v) => `${v}%`}
            onCommit={(v) => send({ type: 'setTraffic', hotShare: v / 100 })}
          />
        )}
      </Panel>
    </div>
  )
}
