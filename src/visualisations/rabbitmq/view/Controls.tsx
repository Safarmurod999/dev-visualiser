import type { SimulationEngine } from '@/engine'
import { Panel, Select, Slider, Stepper } from '@/ui/controls'
import { queueUnacked, type AckMode, type ExchangeType, type RabbitConfig, type RabbitInput, type RabbitState } from '../model'
import type { RabbitSelection } from './graph'

type Engine = SimulationEngine<RabbitState, RabbitConfig, RabbitInput>

const smallBtn =
  'rounded border border-slate-200 px-2 py-0.5 text-xs hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800'
const EXCHANGES: { value: ExchangeType; label: string }[] = [
  { value: 'direct', label: 'direct — aniq kalit' },
  { value: 'fanout', label: 'fanout — hammaga' },
  { value: 'topic', label: 'topic — naqsh' },
]
const ACKS: { value: AckMode; label: string }[] = [
  { value: 'manual', label: 'manual (ishdan keyin)' },
  { value: 'auto', label: 'auto (darhol)' },
]

export function RabbitControls({ engine, selection, onSelect }: { engine: Engine; selection: RabbitSelection; onSelect: (s: RabbitSelection) => void }) {
  const s = engine.state
  const send = (i: RabbitInput) => engine.dispatch(i)
  const queueName =
    selection?.kind === 'queue' ? selection.name : selection?.kind === 'consumer' ? s.consumers.find((c) => c.id === selection.id)?.queue : s.config.queues[0]?.name
  const q = queueName ? s.queues[queueName] : null
  const consumer = selection?.kind === 'consumer' ? s.consumers.find((c) => c.id === selection.id) : null

  return (
    <div className="flex flex-col gap-3">
      <Panel title="Exchange">
        <Select label="Turi" value={s.config.exchangeType} options={EXCHANGES} onChange={(v) => send({ type: 'setExchangeType', value: v })} />
        <Select label="Ack" value={s.config.ackMode} options={ACKS} onChange={(v) => send({ type: 'setAckMode', value: v })} />
      </Panel>

      {s.config.producers.map((p) => (
        <Panel key={p.name} title={<span className="text-violet-600 dark:text-violet-300">{p.name}</span>}>
          <Slider label="Tezlik" value={p.rate} min={0} max={40} unit="xabar/s" onCommit={(v) => send({ type: 'setProducer', name: p.name, patch: { rate: v } })} />
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-600 dark:text-slate-300">Routing key’lar (vergul bilan)</span>
            <input
              key={p.routingKeys.join(',')}
              defaultValue={p.routingKeys.join(', ')}
              aria-label="Routing key’lar"
              className="rounded-md border border-slate-200 bg-white px-2 py-1 font-mono dark:border-slate-700 dark:bg-slate-900"
              onBlur={(e) => {
                const keys = e.target.value.split(',').map((k) => k.trim()).filter(Boolean)
                if (keys.length > 0 && keys.join(',') !== p.routingKeys.join(',')) send({ type: 'setProducer', name: p.name, patch: { routingKeys: keys } })
              }}
            />
          </label>
        </Panel>
      ))}

      {q && (
        <Panel
          title={
            <span>
              Navbat: <span className="font-mono text-sky-600 dark:text-sky-300">{q.setting.name}</span>
            </span>
          }
          actions={
            s.config.queues.length > 1 && (
              <select
                aria-label="Navbatni tanlash"
                className="rounded border border-slate-200 bg-white px-1 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                value={q.setting.name}
                onChange={(e) => onSelect({ kind: 'queue', name: e.target.value })}
              >
                {s.config.queues.map((x) => (
                  <option key={x.name}>{x.name}</option>
                ))}
              </select>
            )
          }
        >
          <Stepper
            label="Consumer’lar"
            value={s.consumers.filter((c) => c.queue === q.setting.name && c.alive).length}
            min={0}
            max={8}
            onDec={() => send({ type: 'removeConsumer', queue: q.setting.name })}
            onInc={() => send({ type: 'addConsumer', queue: q.setting.name })}
          />
          <Slider label="Prefetch" value={q.setting.prefetch} min={1} max={30} onCommit={(v) => send({ type: 'setQueue', name: q.setting.name, patch: { prefetch: v } })} />
          <Slider
            label="Qayta ishlash"
            value={q.setting.processingMs}
            min={50}
            max={3000}
            step={50}
            unit="ms"
            onCommit={(v) => send({ type: 'setQueue', name: q.setting.name, patch: { processingMs: v } })}
          />
          <Slider
            label="Xato ehtimoli"
            value={Math.round(q.setting.failRate * 100)}
            min={0}
            max={100}
            unit="%"
            onCommit={(v) => send({ type: 'setQueue', name: q.setting.name, patch: { failRate: v / 100 } })}
          />
          <Slider
            label="TTL"
            value={q.setting.ttlMs === null ? 0 : q.setting.ttlMs / 1000}
            min={0}
            max={20}
            format={(v) => (v === 0 ? 'cheksiz' : `${v} s`)}
            onCommit={(v) => send({ type: 'setQueue', name: q.setting.name, patch: { ttlMs: v === 0 ? null : v * 1000 } })}
          />
          <Slider
            label="Max-length"
            value={q.setting.maxLength ?? 0}
            min={0}
            max={200}
            step={5}
            format={(v) => (v === 0 ? 'cheksiz' : String(v))}
            onCommit={(v) => send({ type: 'setQueue', name: q.setting.name, patch: { maxLength: v === 0 ? null : v } })}
          />
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={q.setting.requeueOnFail}
              onChange={(e) => send({ type: 'setQueue', name: q.setting.name, patch: { requeueOnFail: e.target.checked } })}
            />
            Xatoda navbatga qaytarish (nack requeue=true)
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={q.setting.deadLetter}
              onChange={(e) => send({ type: 'setQueue', name: q.setting.name, patch: { deadLetter: e.target.checked } })}
            />
            Dead-letter exchange (DLQ) ulangan
          </label>
          <p className="text-[11px] text-slate-500">
            ready {q.ready.length} · unacked {queueUnacked(s, q.setting.name)} · requeued {q.stats.requeued} · expired {q.stats.expired} · lost {q.stats.lost}
          </p>
        </Panel>
      )}

      <Panel title="Chaos">
        <div className="flex flex-wrap gap-2">
          <button className={smallBtn} disabled={!consumer?.alive} onClick={() => consumer && send({ type: 'killConsumer', id: consumer.id })}>
            {consumer ? `Consumer #${consumer.id} ni yiqitish` : 'Consumer’ni tanlang (grafda bosing)'}
          </button>
          <button className={smallBtn} onClick={() => send({ type: 'burst', count: 200, key: null })}>
            Trafik portlashi (+200)
          </button>
          <button
            className={smallBtn}
            onClick={() => send({ type: 'poison', key: s.config.producers[0]?.routingKeys[0] ?? '' })}
            title="Qayta ishlash doim xato bilan tugaydigan xabar"
          >
            Poison xabar
          </button>
          <button className={smallBtn} onClick={() => send({ type: 'purgeDlq' })}>
            DLQ ro‘yxatini tozalash
          </button>
        </div>
      </Panel>
    </div>
  )
}
