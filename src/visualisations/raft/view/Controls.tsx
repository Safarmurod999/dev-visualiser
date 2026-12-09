import type { SimulationEngine } from '@/engine'
import { Panel, Slider } from '@/ui/controls'
import { currentLeader, ROLE_LABEL, type RaftConfig, type RaftInput, type RaftState } from '../model'

type Engine = SimulationEngine<RaftState, RaftConfig, RaftInput>

const ms = (v: number) => (v === 0 ? 'o‘chiq' : v >= 1000 ? `${Number((v / 1000).toFixed(1))} s` : `${v} ms`)

export function RaftControls({ engine, selected, onSelect }: { engine: Engine; selected: number; onSelect: (i: number) => void }) {
  const s = engine.state
  const c = s.config
  const send = (i: RaftInput) => engine.dispatch(i)
  const leader = currentLeader(s)
  const split = s.nodes.some((n) => n.group !== 0)
  const node = s.nodes[Math.min(selected, s.nodes.length - 1)]
  const sel = Math.min(selected, s.nodes.length - 1)
  return (
    <div className="flex flex-col gap-3">
      <Panel title="Klient">
        <button className="btn btn-sm btn-primary" disabled={leader < 0} onClick={() => send({ type: 'clientWrite', count: 1 })}>
          Yozuv yuborish
        </button>
        <Slider label="Avtomatik yozuv" value={c.writeEveryMs} min={0} max={3000} step={100} format={ms} onCommit={(v) => send({ type: 'setWriteEvery', ms: v })} />
      </Panel>

      <Panel
        title="Tugun"
        actions={
          <div className="segmented" role="tablist" aria-label="Tugun">
            {s.nodes.map((n, i) => (
              <button key={n.name} role="tab" aria-selected={sel === i} onClick={() => onSelect(i)}>
                {n.name}
              </button>
            ))}
          </div>
        }
      >
        <p className="text-[11px] text-slate-500">
          {node.name}: {node.up ? ROLE_LABEL[node.role] : 'o‘chgan'}, term {node.term}, log {node.log.length}, commit {node.commitIndex}
          {node.votedFor >= 0 ? `, ovoz: ${s.nodes[node.votedFor]?.name}` : ''}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {node.up ? (
            <button className="btn btn-sm btn-danger" onClick={() => send({ type: 'crash', node: sel })}>
              Yiqitish
            </button>
          ) : (
            <button className="btn btn-sm" onClick={() => send({ type: 'recover', node: sel })}>
              Yoqish
            </button>
          )}
          <button className="btn btn-sm" disabled={!node.up || node.role === 'leader'} onClick={() => send({ type: 'forceTimeout', node: sel })} title="Saylov timeout’ini hozir tugatish">
            Timeout
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button className="btn btn-sm" disabled={leader < 0} onClick={() => send({ type: 'crashLeader' })}>
            Liderni yiqitish
          </button>
          <button className="btn btn-sm" disabled={s.nodes.every((n) => n.up)} onClick={() => send({ type: 'recoverAll' })}>
            Hammasini yoqish
          </button>
        </div>
      </Panel>

      <Panel title="Tarmoq">
        <div className="flex flex-wrap gap-1.5">
          <button className="btn btn-sm" disabled={leader < 0} onClick={() => send({ type: 'isolateLeader', with: Math.max(0, Math.floor((s.nodes.length - 1) / 2) - 1) })}>
            Liderni ozchilikka ajratish
          </button>
          <button className="btn btn-sm" disabled={!split} onClick={() => send({ type: 'heal' })}>
            Tarmoqni tiklash
          </button>
        </div>
        <Slider label="Kechikish" value={c.delayMs} min={20} max={800} step={10} unit="ms" onCommit={(v) => send({ type: 'setNetwork', delayMs: v })} />
        <Slider label="Tebranish (jitter)" value={c.jitterMs} min={0} max={400} step={10} unit="ms" onCommit={(v) => send({ type: 'setNetwork', jitterMs: v })} />
        <Slider
          label="Yo‘qotish"
          value={Math.round(c.loss * 100)}
          min={0}
          max={50}
          step={5}
          format={(v) => `${v}%`}
          onCommit={(v) => send({ type: 'setNetwork', loss: v / 100 })}
        />
      </Panel>
    </div>
  )
}
