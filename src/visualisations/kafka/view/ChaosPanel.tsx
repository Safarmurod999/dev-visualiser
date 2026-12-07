import type { SimulationEngine } from '@/engine'
import { Panel, Slider } from '@/ui/controls'
import { TICK_MS, type KafkaConfig, type KafkaInput, type KafkaState } from '../model'

type Engine = SimulationEngine<KafkaState, KafkaConfig, KafkaInput>

const danger =
  'rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-40 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
const neutral =
  'rounded border border-slate-200 px-2 py-0.5 text-xs hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800'

/** "Nima bo'ladi agar..." tugmalari: har biri yoziladigan input. */
export function ChaosPanel({ engine }: { engine: Engine }) {
  const s = engine.state
  const send = (input: KafkaInput) => engine.dispatch(input)

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-slate-500">Simulyatsiya davomida nosozlik qo‘zg‘ating va tizim qanday javob berishini kuzating.</p>

      <Panel title="Broker’lar">
        {s.brokers.map((b) => (
          <div key={b.id} className="flex items-center justify-between gap-2 text-xs">
            <span>
              Broker {b.id}{' '}
              <span className={b.alive ? (b.slow ? 'text-amber-500' : 'text-emerald-500') : 'text-rose-500'}>
                ● {b.alive ? (b.slow ? 'sekin' : 'tirik') : 'yiqilgan'}
              </span>
            </span>
            <span className="flex gap-1">
              {b.alive ? (
                <button className={danger} onClick={() => send({ type: 'killBroker', brokerId: b.id })}>
                  Yiqitish
                </button>
              ) : (
                <button className={neutral} onClick={() => send({ type: 'restartBroker', brokerId: b.id })}>
                  Qayta ishga tushirish
                </button>
              )}
              <button
                className={neutral}
                disabled={!b.alive}
                onClick={() => send({ type: 'setBrokerSlow', brokerId: b.id, slow: !b.slow })}
              >
                {b.slow ? 'Tezlatish' : 'Sekinlashtirish'}
              </button>
            </span>
          </div>
        ))}
      </Panel>

      {Object.values(s.groups).map((g) => (
        <Panel key={g.config.id} title={`Consumer’lar: ${g.config.id}`}>
          {g.members.length === 0 && <p className="text-xs text-slate-400">Consumer yo‘q</p>}
          {g.members.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono">
                {m.id}{' '}
                <span className={!m.alive ? 'text-rose-500' : m.frozen ? 'text-amber-500' : 'text-emerald-500'}>
                  ● {!m.alive ? 'o‘lgan' : m.frozen ? 'muzlagan' : 'ishlayapti'}
                </span>
              </span>
              <span className="flex gap-1">
                <button
                  className={danger}
                  disabled={!m.alive}
                  onClick={() => send({ type: 'killConsumer', groupId: g.config.id, memberId: m.id })}
                  title="Crash: offset commit qilinmaydi, session timeout’dan keyin chiqariladi"
                >
                  O‘ldirish
                </button>
                <button
                  className={neutral}
                  disabled={!m.alive}
                  onClick={() => send({ type: 'freezeConsumer', groupId: g.config.id, memberId: m.id, frozen: !m.frozen })}
                  title="Poll qilmaydi: max.poll.interval’dan keyin chiqariladi"
                >
                  {m.frozen ? 'Eritish' : 'Muzlatish'}
                </button>
              </span>
            </div>
          ))}
          <div className="flex items-center justify-between gap-2 text-xs">
            <span>Xato xabarga munosabat</span>
            <button
              className={neutral}
              onClick={() =>
                send({ type: 'setGroup', id: g.config.id, patch: { poisonHandling: g.config.poisonHandling === 'crash' ? 'dlq' : 'crash' } })
              }
            >
              {g.config.poisonHandling === 'crash' ? 'crash → DLQ’ga o‘tish' : 'DLQ → crash’ga o‘tish'}
            </button>
          </div>
        </Panel>
      ))}

      {Object.values(s.producers).map((p) => (
        <Panel key={p.config.id} title={`Producer: ${p.config.id}`}>
          <div className="flex flex-wrap gap-1.5">
            <button
              className={danger}
              onClick={() => send({ type: 'burst', producerId: p.config.id, factor: 5, durationTicks: 100 })}
              disabled={s.history.length > 0 && p.burstUntil > (s.history.at(-1)?.tick ?? 0)}
            >
              Trafik portlashi ×5 (10 s)
            </button>
            <button className={danger} onClick={() => send({ type: 'injectPoison', producerId: p.config.id })}>
              Poison xabar yuborish
            </button>
          </div>
        </Panel>
      ))}

      <Panel title="Tarmoq">
        <Slider
          label="Client ↔ broker kechikishi"
          min={0}
          max={30}
          format={(v) => `${v * TICK_MS} ms`}
          value={s.config.networkLatencyTicks}
          onCommit={(v) => send({ type: 'setCluster', patch: { networkLatencyTicks: v } })}
        />
      </Panel>
    </div>
  )
}
