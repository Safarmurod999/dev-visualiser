import type { SimulationEngine } from '@/engine'
import { Panel, Select, Slider, Stepper } from '@/ui/controls'
import { producerDefaults, TICK_MS, type Acks, type AssignorName, type KafkaConfig, type KafkaInput, type KafkaState, type KeyMode } from '../model'

type Engine = SimulationEngine<KafkaState, KafkaConfig, KafkaInput>

const ACKS: { value: string; label: string }[] = [
  { value: '0', label: 'acks=0' },
  { value: '1', label: 'acks=1' },
  { value: 'all', label: 'acks=all' },
]
const KEY_MODES: { value: KeyMode; label: string }[] = [
  { value: 'none', label: 'key yo‘q (round-robin)' },
  { value: 'uniform', label: 'tasodifiy key' },
  { value: 'hot', label: 'hot key' },
]
const ASSIGNORS: { value: AssignorName; label: string }[] = [
  { value: 'range', label: 'range' },
  { value: 'roundrobin', label: 'round-robin' },
]

const seconds = (ticks: number) => `${((ticks * TICK_MS) / 1000).toFixed(1)} s`
const smallBtn =
  'rounded border border-slate-200 px-2 py-0.5 text-xs hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800'

/** Jonli boshqaruv: har o'zgarish dvigatelga input sifatida yoziladi (replay'da takrorlanadi). */
export function ControlPanel({ engine }: { engine: Engine }) {
  const s = engine.state
  const send = (input: KafkaInput) => engine.dispatch(input)
  const producers = Object.values(s.producers)

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-slate-500">
        O‘zgarishlar joriy tick’da qo‘llanadi va yoziladi. Orqaga qaytib o‘zgartirsangiz, timeline shu nuqtadan yangi shoxga ajraladi.
      </p>

      {producers.map((p) => (
        <Panel
          key={p.config.id}
          title={<span className="text-violet-600 dark:text-violet-300">{p.config.id}</span>}
          actions={
            producers.length > 1 && (
              <button className={smallBtn} onClick={() => send({ type: 'removeProducer', id: p.config.id })}>
                O‘chirish
              </button>
            )
          }
        >
          <Slider
            label="Tezlik"
            unit="msg/s"
            min={0}
            max={1000}
            step={10}
            value={p.config.rate}
            onCommit={(v) => send({ type: 'setProducer', id: p.config.id, patch: { rate: v } })}
          />
          <Select
            label="Tasdiqlash"
            value={String(p.config.acks)}
            options={ACKS}
            onChange={(v) => send({ type: 'setProducer', id: p.config.id, patch: { acks: (v === 'all' ? 'all' : Number(v)) as Acks } })}
          />
          <Select
            label="Key"
            value={p.config.keyMode}
            options={KEY_MODES}
            onChange={(v) => send({ type: 'setProducer', id: p.config.id, patch: { keyMode: v } })}
          />
          {p.config.keyMode === 'hot' && (
            <Slider
              label="Hot key ulushi"
              min={0}
              max={1}
              step={0.05}
              format={(v) => `${Math.round(v * 100)}%`}
              value={p.config.hotKeyRatio}
              onCommit={(v) => send({ type: 'setProducer', id: p.config.id, patch: { hotKeyRatio: v } })}
            />
          )}
          <Slider
            label="Xabar hajmi"
            unit="KB"
            min={1}
            max={64}
            value={Math.round(p.config.messageSize / 1024)}
            onCommit={(v) => send({ type: 'setProducer', id: p.config.id, patch: { messageSize: v * 1024 } })}
          />
        </Panel>
      ))}
      <button
        className={smallBtn}
        onClick={() => {
          const topic = Object.keys(s.topics)[0]
          let n = producers.length + 1
          while (s.producers[`producer-${n}`]) n++
          send({ type: 'addProducer', config: producerDefaults(`producer-${n}`, topic) })
        }}
      >
        + Producer qo‘shish
      </button>

      {Object.values(s.groups).map((g) => {
        const partitions = s.topics[g.config.topic]?.partitions.length ?? 0
        return (
          <Panel key={g.config.id} title={<span className="text-emerald-600 dark:text-emerald-300">Guruh: {g.config.id}</span>}>
            <Stepper
              label={`Consumer’lar (partition: ${partitions})`}
              value={g.members.length}
              min={0}
              max={16}
              onDec={() => send({ type: 'removeConsumer', groupId: g.config.id })}
              onInc={() => send({ type: 'addConsumer', groupId: g.config.id })}
              hint="Har o‘zgarish rebalance’ni boshlaydi"
            />
            <Slider
              label="Har consumer tezligi"
              unit="msg/s"
              min={1}
              max={200}
              value={g.config.processingRate}
              onCommit={(v) => send({ type: 'setGroup', id: g.config.id, patch: { processingRate: v } })}
            />
            <Select
              label="Assignor"
              value={g.config.assignor}
              options={ASSIGNORS}
              onChange={(v) => send({ type: 'setGroup', id: g.config.id, patch: { assignor: v } })}
            />
            <Slider
              label="Auto-commit oralig‘i"
              min={1}
              max={100}
              format={seconds}
              value={g.config.commitIntervalTicks}
              onCommit={(v) => send({ type: 'setGroup', id: g.config.id, patch: { commitIntervalTicks: v } })}
            />
          </Panel>
        )
      })}

      {Object.entries(s.topics).map(([name, t]) => (
        <Panel key={name} title={`Topic: ${name}`}>
          <Stepper
            label="Partition’lar"
            value={t.config.partitions}
            max={24}
            onInc={() => send({ type: 'addPartitions', topic: name, count: 1 })}
            hint="Kafka’da partition sonini faqat oshirish mumkin"
          />
          <Slider
            label="Retention (partition’da xabar)"
            min={50}
            max={5000}
            step={50}
            value={t.config.retentionMessages}
            onCommit={(v) => send({ type: 'setTopic', topic: name, patch: { retentionMessages: v } })}
          />
        </Panel>
      ))}

      <Panel title="Klaster">
        <Stepper
          label="min.insync.replicas"
          value={s.config.minInsyncReplicas}
          min={1}
          max={s.brokers.length}
          onDec={() => send({ type: 'setCluster', patch: { minInsyncReplicas: s.config.minInsyncReplicas - 1 } })}
          onInc={() => send({ type: 'setCluster', patch: { minInsyncReplicas: s.config.minInsyncReplicas + 1 } })}
        />
        <Slider
          label="Replikatsiya tezligi"
          unit="msg/tick"
          min={1}
          max={200}
          value={s.config.replicaFetchRate}
          onCommit={(v) => send({ type: 'setCluster', patch: { replicaFetchRate: v } })}
        />
        <Slider
          label="Rebalance davomiyligi"
          min={1}
          max={100}
          format={seconds}
          value={s.config.rebalanceTicks}
          onCommit={(v) => send({ type: 'setCluster', patch: { rebalanceTicks: v } })}
        />
        <Slider
          label="session.timeout"
          min={10}
          max={300}
          step={10}
          format={seconds}
          value={s.config.sessionTimeoutTicks}
          onCommit={(v) => send({ type: 'setCluster', patch: { sessionTimeoutTicks: v } })}
        />
      </Panel>
    </div>
  )
}
