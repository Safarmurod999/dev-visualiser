import { Handle, Position, type NodeProps } from '@xyflow/react'
import type { ReactNode } from 'react'
import { brokerDiskBytes, groupLag, LAG_CRITICAL, LAG_WARN, logEndOffset, type KafkaState, type PartitionState } from '../model'
import { formatBytes, keyColor } from './colors'
import { LAYOUT } from './graph'
import { isSelected, type Selection, type SelectFn } from './selection'

interface Common {
  state: KafkaState
  selection: Selection
  onSelect: SelectFn
}

const shell = (selected: boolean, extra = '') =>
  `rounded-xl border bg-white text-slate-800 shadow-sm dark:bg-slate-900 dark:text-slate-100 ${
    selected ? 'border-sky-500 ring-2 ring-sky-400/60' : 'border-slate-200 dark:border-slate-700'
  } ${extra}`

const hiddenHandle = '!h-2 !w-2 !min-w-0 !border-0 !bg-slate-400'

function Badge({ tone, children }: { tone: 'ok' | 'warn' | 'bad' | 'info' | 'muted'; children: ReactNode }) {
  const tones = {
    ok: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
    warn: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
    bad: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200',
    info: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
    muted: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  }
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${tones[tone]}`}>{children}</span>
}

// ---------------------------------------------------------------- Producer

export function ProducerNode({ data }: NodeProps & { data: Common & { producerId: string } }) {
  const p = data.state.producers[data.producerId]
  if (!p) return null
  const sel = isSelected(data.selection, { kind: 'producer', id: p.config.id })
  return (
    <div
      className={shell(sel, 'w-[210px] cursor-pointer p-3')}
      onClick={() => data.onSelect({ kind: 'producer', id: p.config.id })}
    >
      <div className="mb-1 flex items-center justify-between gap-1">
        <span className="truncate text-sm font-semibold text-violet-600 dark:text-violet-300">{p.config.id}</span>
        {p.blocked ? <Badge tone="bad">bloklangan</Badge> : <Badge tone="info">acks={String(p.config.acks)}</Badge>}
      </div>
      <div className="font-mono text-[11px] leading-5 text-slate-500 dark:text-slate-400">
        <div>
          {p.config.rate} msg/s · key: {p.config.keyMode}
        </div>
        <div>
          yuborildi {p.sent} · ack {p.acked}
        </div>
        <div className={p.failed ? 'text-rose-500' : ''}>
          xato {p.failed} · kutmoqda {p.pending.length}
        </div>
      </div>
      <Handle type="source" position={Position.Right} className={hiddenHandle} isConnectable={false} />
    </div>
  )
}

// ---------------------------------------------------------------- Topic + partition'lar

const LOG_CELLS = 32

function LogStrip({ p, state, topic }: { p: PartitionState; state: KafkaState; topic: string }) {
  const leo = logEndOffset(p)
  const start = Math.max(p.logStartOffset, leo - LOG_CELLS)
  const cellW = 8
  const W = LOG_CELLS * cellW
  const groups = Object.values(state.groups).filter((g) => g.config.topic === topic)
  const x = (offset: number) => (offset - (leo - LOG_CELLS)) * cellW

  return (
    <svg width={W} height={30} className="shrink-0 overflow-visible">
      <rect x={0} y={2} width={W} height={18} rx={3} className="fill-slate-100 dark:fill-slate-800" />
      {p.messages.slice(start - p.logStartOffset).map((m) => (
        <rect
          key={m.offset}
          x={x(m.offset) + 0.5}
          y={3}
          width={cellW - 1}
          height={16}
          rx={1.5}
          fill={keyColor(m.key)}
          opacity={m.offset < p.highWatermark ? 0.95 : 0.3}
        />
      ))}
      {p.highWatermark > leo - LOG_CELLS && (
        <line x1={x(p.highWatermark)} x2={x(p.highWatermark)} y1={0} y2={22} className="stroke-slate-700 dark:stroke-slate-200" strokeWidth={1.5} />
      )}
      {groups.map((g, gi) => {
        const pos = g.committed[p.id] ?? p.logStartOffset
        const cx = Math.max(0, x(pos))
        const lost = pos < p.logStartOffset
        const behind = pos < leo - LOG_CELLS
        return (
          <g key={g.config.id}>
            <path d={`M${cx - 4},${30 - gi * 3} L${cx + 4},${30 - gi * 3} L${cx},${23 - gi * 3} z`} className={lost ? 'fill-rose-500' : behind ? 'fill-amber-500' : 'fill-emerald-500'} />
          </g>
        )
      })}
    </svg>
  )
}

export function TopicNode({ data }: NodeProps & { data: Common & { topic: string } }) {
  const s = data.state
  const topic = s.topics[data.topic]
  if (!topic) return null
  const groups = Object.values(s.groups).filter((g) => g.config.topic === data.topic)
  const lags = groups.map((g) => groupLag(s, g))

  return (
    <div className={shell(false, 'overflow-visible')} style={{ width: LAYOUT.topicW }}>
      <div className="flex items-center justify-between border-b border-slate-200 px-3 dark:border-slate-700" style={{ height: LAYOUT.headerH }}>
        <span className="font-semibold">
          topic: <span className="font-mono">{data.topic}</span>
        </span>
        <span className="text-xs text-slate-500">
          {topic.partitions.length} partition · RF {topic.config.replicationFactor} · retention {topic.config.retentionMessages}
        </span>
      </div>
      {topic.partitions.map((pid) => {
        const p = s.partitions[pid]
        const sel = isSelected(data.selection, { kind: 'partition', id: pid })
        const lag = Math.max(0, ...lags.map((l) => l[pid] ?? 0))
        const offline = p.leader === null
        const under = !offline && p.isr.length < p.replicas.length
        return (
          <div
            key={pid}
            onClick={() => data.onSelect({ kind: 'partition', id: pid })}
            className={`relative flex cursor-pointer items-center gap-2 px-3 ${
              sel ? 'bg-sky-50 dark:bg-sky-900/30' : offline ? 'bg-rose-50 dark:bg-rose-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
            }`}
            style={{ height: LAYOUT.rowH }}
          >
            <Handle id={`in:${pid}`} type="target" position={Position.Left} className={hiddenHandle} isConnectable={false} />
            <span className="w-7 font-mono text-xs font-semibold">P{p.index}</span>
            <LogStrip p={p} state={s} topic={data.topic} />
            <div className="flex min-w-0 flex-1 flex-col items-end gap-0.5">
              <div className="flex gap-1">
                {offline ? (
                  <Badge tone="bad">OFFLINE</Badge>
                ) : (
                  <Badge tone="info">L: B{p.leader}</Badge>
                )}
                {!offline && <Badge tone={under ? 'warn' : 'ok'}>ISR {p.isr.length}/{p.replicas.length}</Badge>}
              </div>
              <span
                className={`font-mono text-[10px] ${lag >= LAG_CRITICAL ? 'text-rose-500' : lag >= LAG_WARN ? 'text-amber-500' : 'text-slate-400'}`}
              >
                HW {p.highWatermark} · lag {lag}
              </span>
            </div>
            <Handle id={`out:${pid}`} type="source" position={Position.Right} className={hiddenHandle} isConnectable={false} />
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- Consumer group

export function GroupNode({ data }: NodeProps & { data: Common & { groupId: string } }) {
  const s = data.state
  const g = s.groups[data.groupId]
  if (!g) return null
  const sel = isSelected(data.selection, { kind: 'group', id: g.config.id })
  const lag = Object.values(groupLag(s, g)).reduce((a, b) => a + b, 0)
  const phaseTone = g.phase === 'Stable' ? 'ok' : g.phase === 'Rebalancing' ? 'warn' : 'muted'

  return (
    <div className={shell(sel, 'overflow-visible')} style={{ width: LAYOUT.groupW }}>
      <div
        className="flex cursor-pointer items-center justify-between border-b border-slate-200 px-3 dark:border-slate-700"
        style={{ height: LAYOUT.headerH }}
        onClick={() => data.onSelect({ kind: 'group', id: g.config.id })}
      >
        <div className="flex flex-col">
          <span className="text-sm font-semibold text-emerald-600 dark:text-emerald-300">{g.config.id}</span>
          <span className="font-mono text-[10px] text-slate-500">
            gen {g.generation} · lag {lag}
          </span>
        </div>
        <Badge tone={phaseTone}>{g.phase === 'Rebalancing' ? 'REBALANCE' : g.phase}</Badge>
      </div>
      {g.members.length === 0 && (
        <div className="px-3 text-xs text-slate-400" style={{ height: LAYOUT.memberH, lineHeight: `${LAYOUT.memberH}px` }}>
          consumer yo‘q
        </div>
      )}
      {g.members.map((m) => {
        const msel = isSelected(data.selection, { kind: 'member', groupId: g.config.id, id: m.id })
        const status = !m.alive ? (
          <Badge tone="bad">o‘lgan</Badge>
        ) : m.frozen ? (
          <Badge tone="warn">muzlagan</Badge>
        ) : g.phase === 'Stable' && m.assigned.length === 0 ? (
          <Badge tone="warn">bo‘sh</Badge>
        ) : (
          <Badge tone="ok">{m.processingRate} msg/s</Badge>
        )
        return (
          <div
            key={m.id}
            onClick={() => data.onSelect({ kind: 'member', groupId: g.config.id, id: m.id })}
            className={`relative flex cursor-pointer flex-col justify-center px-3 ${
              msel ? 'bg-sky-50 dark:bg-sky-900/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
            }`}
            style={{ height: LAYOUT.memberH }}
          >
            <Handle id={`m:${m.id}`} type="target" position={Position.Left} className={hiddenHandle} isConnectable={false} />
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-xs font-semibold">{m.id}</span>
              {status}
            </div>
            <span className="font-mono text-[10px] text-slate-500">
              {m.assigned.length ? m.assigned.map((pid) => `P${s.partitions[pid]?.index}`).join(' ') : '—'} · {m.consumed} ta
            </span>
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- Broker

export function BrokerNode({ data }: NodeProps & { data: Common & { brokerId: number } }) {
  const s = data.state
  const b = s.brokers[data.brokerId]
  if (!b) return null
  const sel = isSelected(data.selection, { kind: 'broker', id: b.id })
  const replicas = Object.values(s.partitions).filter((p) => p.replicas.includes(b.id))
  return (
    <div
      className={shell(sel, `cursor-pointer p-3 ${b.alive ? '' : 'opacity-60'}`)}
      style={{ width: LAYOUT.brokerW }}
      onClick={() => data.onSelect({ kind: 'broker', id: b.id })}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold">Broker {b.id}</span>
        {!b.alive ? <Badge tone="bad">yiqilgan</Badge> : b.slow ? <Badge tone="warn">sekin</Badge> : <Badge tone="ok">tirik</Badge>}
      </div>
      <div className="mb-2 flex flex-wrap gap-1">
        {replicas.map((p) => {
          const leader = p.leader === b.id
          const inIsr = p.isr.includes(b.id)
          const cls = !b.alive
            ? 'bg-slate-200 text-slate-500 dark:bg-slate-800'
            : leader
              ? 'bg-sky-600 text-white'
              : inIsr
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
          return (
            <span
              key={p.id}
              title={leader ? 'leader' : inIsr ? 'follower (ISR)' : 'follower (orqada)'}
              className={`rounded px-1 font-mono text-[10px] font-semibold ${cls}`}
            >
              {p.topic === Object.keys(s.topics)[0] ? '' : `${p.topic}:`}P{p.index}
              {leader ? '★' : ''}
            </span>
          )
        })}
      </div>
      <div className="font-mono text-[10px] text-slate-500">disk {formatBytes(brokerDiskBytes(s, b.id))}</div>
    </div>
  )
}
