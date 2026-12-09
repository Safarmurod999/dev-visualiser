import { useState } from 'react'
import type { SimulationEngine } from '@/engine'
import { Panel, Select, Slider } from '@/ui/controls'
import {
  MAX_FOLLOWERS,
  MIN_FOLLOWERS,
  MODE_LABEL,
  MODES,
  nodeId,
  READ_POLICIES,
  READ_POLICY_LABEL,
  type ReplicationConfig,
  type ReplicationInput,
  type ReplicationState,
} from '../model'
import { NODE_COLORS } from './colors'

type Engine = SimulationEngine<ReplicationState, ReplicationConfig, ReplicationInput>

const ms = (v: number) => (v >= 1000 ? `${Number((v / 1000).toFixed(1))} s` : `${v} ms`)

function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex items-center gap-2 text-xs" title={hint}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

const MODE_HINT: Record<string, string> = {
  async: 'Lider o‘zida saqlagach darhol tasdiqlaydi. Tez, lekin failover’da oxirgi yozuvlar yo‘qolishi mumkin.',
  sync: 'Nomlangan standby WAL’ni diskka yozib javob bergach tasdiqlanadi. U o‘lsa — yozish to‘xtaydi.',
  quorum: 'Istalgan k ta follower tasdiqlagach (ANY k). Eng tez k tasini kutadi.',
}

export function RepControls({ engine }: { engine: Engine }) {
  const s = engine.state
  const c = s.config
  const send = (i: ReplicationInput) => engine.dispatch(i)
  const [sel, setSel] = useState(1)
  const node = Math.min(sel, s.nodes.length - 1)
  const nc = c.nodes[node]
  const followerOpts = s.nodes.map((n, i) => ({ value: i, label: n.id })).filter((o) => o.value !== s.leader)
  const fCount = s.nodes.length - 1

  return (
    <div className="flex flex-col gap-3">
      <Panel title="Commit tasdig‘i">
        <div className="segmented" role="radiogroup" aria-label="Tasdiqlash rejimi">
          {MODES.map((m) => (
            <button key={m} role="radio" aria-checked={c.mode === m} onClick={() => send({ type: 'setMode', mode: m })}>
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
        <p className="text-[11px] leading-snug text-slate-500">{MODE_HINT[c.mode]}</p>
        {c.mode === 'sync' && (
          <Select label="Sync standby" value={c.syncStandby === s.leader ? (followerOpts[0]?.value ?? 1) : c.syncStandby} options={followerOpts} onChange={(v) => send({ type: 'setMode', mode: 'sync', syncStandby: v })} />
        )}
        {c.mode === 'quorum' && (
          <Slider label="Kvorum (ANY k)" value={Math.min(c.quorum, fCount)} min={1} max={fCount} onCommit={(v) => send({ type: 'setMode', mode: 'quorum', quorum: v })} />
        )}
      </Panel>

      <Panel title="O‘qishlar">
        <div className="segmented" role="radiogroup" aria-label="O‘qish siyosati">
          {READ_POLICIES.map((p) => (
            <button key={p} role="radio" aria-checked={c.readPolicy === p} onClick={() => send({ type: 'setReadPolicy', policy: p })}>
              {READ_POLICY_LABEL[p]}
            </button>
          ))}
        </div>
        <Slider label="Yozuvdan keyin o‘qish" value={c.readDelayMs} min={0} max={1000} step={10} format={ms} onCommit={(v) => send({ type: 'setTraffic', readDelayMs: v })} />
      </Panel>

      <Panel title="Trafik va klaster">
        <Slider label="Yozuvlar" value={c.writeRate} min={0} max={80} unit="/s" onCommit={(v) => send({ type: 'setTraffic', writeRate: v })} />
        <Slider label="Followerlar" value={fCount} min={MIN_FOLLOWERS} max={MAX_FOLLOWERS} onCommit={(v) => send({ type: 'setFollowers', count: v })} />
      </Panel>

      <Panel title="Failover">
        <Check label="Avtomatik failover (monitor)" checked={c.autoFailover} onChange={(v) => send({ type: 'setFailover', autoFailover: v })} />
        <Check
          label="Fencing (STONITH)"
          hint="Failover’da eski liderni majburan o‘chiradi — split-brain bo‘lmaydi"
          checked={c.fencing}
          onChange={(v) => send({ type: 'setFailover', fencing: v })}
        />
        <Slider label="Liderni kutish" value={c.failoverAfterMs} min={500} max={10_000} step={500} format={ms} onCommit={(v) => send({ type: 'setFailover', failoverAfterMs: v })} />
      </Panel>

      <Panel
        title="Tugun tarmog‘i"
        actions={
          <div className="segmented" role="tablist" aria-label="Tugun">
            {s.nodes.map((n, i) => (
              <button key={n.id} role="tab" aria-selected={node === i} onClick={() => setSel(i)}>
                <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: NODE_COLORS[i] }} />
                {n.id}
              </button>
            ))}
          </div>
        }
      >
        <p className="text-[11px] text-slate-500">
          {node === s.leader ? `${nodeId(node)} hozir lider; sozlama u follower bo‘lganda ishlaydi.` : `Lider → ${nodeId(node)} oqimi.`}
        </p>
        <Slider label="Tarmoq kechikishi" value={nc.delayMs} min={0} max={500} step={5} unit="ms" onCommit={(v) => send({ type: 'setNode', node, patch: { delayMs: v } })} />
        <Slider label="Qo‘llash tezligi" value={nc.applyRate} min={5} max={500} step={5} unit="/s" onCommit={(v) => send({ type: 'setNode', node, patch: { applyRate: v } })} />
      </Panel>
    </div>
  )
}
