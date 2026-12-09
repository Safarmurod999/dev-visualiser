import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { queueUnacked } from '../model'
import type { NodeCtx } from './graph'

const handle = '!h-2 !w-2 !min-w-0 !border-0 !bg-slate-400'
const shell = (selected: boolean, extra = '') =>
  `rounded-xl border bg-white text-slate-800 shadow-sm dark:bg-slate-900 dark:text-slate-100 ${
    selected ? 'border-sky-500 ring-2 ring-sky-400/60' : 'border-slate-200 dark:border-slate-700'
  } ${extra}`

type N<T> = NodeProps<Node<NodeCtx & T>>

export function ProducerNode({ data }: N<{ name: string }>) {
  const p = data.state.config.producers.find((x) => x.name === data.name)!
  return (
    <div className={shell(false, 'w-44 p-3')}>
      <div className="text-[10px] font-semibold tracking-wide text-violet-600 uppercase dark:text-violet-300">Producer</div>
      <div className="font-mono text-sm font-semibold">{p.name}</div>
      <div className="mt-1 text-[11px] text-slate-500">{p.rate} xabar/s</div>
      <div className="mt-1 flex flex-wrap gap-1">
        {p.routingKeys.map((k) => (
          <span key={k} className="rounded bg-slate-100 px-1 font-mono text-[10px] dark:bg-slate-800">
            {k}
          </span>
        ))}
      </div>
      <Handle type="source" position={Position.Right} className={handle} />
    </div>
  )
}

const TYPE_HINT = { direct: 'kalit = binding', fanout: 'hammaga nusxa', topic: '* va # naqshlar' } as const

export function ExchangeNode({ data }: N<object>) {
  const s = data.state
  return (
    <div className={shell(false, 'w-48 border-violet-300 p-3 dark:border-violet-800')}>
      <Handle type="target" position={Position.Left} className={handle} />
      <div className="text-[10px] font-semibold tracking-wide text-violet-600 uppercase dark:text-violet-300">Exchange</div>
      <div className="flex items-baseline gap-2">
        <span className="font-mono text-sm font-semibold">{s.config.exchangeType}</span>
        <span className="text-[10px] text-slate-500">{TYPE_HINT[s.config.exchangeType]}</span>
      </div>
      <div className="mt-1 text-[11px] text-slate-500">
        Yuborilgan: <b>{s.published}</b>
      </div>
      {s.unroutable > 0 && (
        <div className="mt-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
          Unroutable: {s.unroutable}
        </div>
      )}
      <Handle type="source" position={Position.Right} className={handle} />
    </div>
  )
}

export function QueueNode({ data }: N<{ name: string }>) {
  const q = data.state.queues[data.name]
  const st = q.setting
  const unacked = queueUnacked(data.state, data.name)
  const selected = data.selection?.kind === 'queue' && data.selection.name === data.name
  const cap = st.maxLength ?? 60
  const shown = q.ready.slice(0, 24)
  const tone = q.ready.length > 50 ? 'text-rose-600' : q.ready.length > 15 ? 'text-amber-600' : 'text-emerald-600'
  return (
    <div className={shell(selected, 'w-60 cursor-pointer p-3')} onClick={() => data.onSelect({ kind: 'queue', name: data.name })}>
      <Handle type="target" position={Position.Left} className={handle} />
      <div className="flex items-baseline justify-between">
        <span className="text-[10px] font-semibold tracking-wide text-sky-600 uppercase dark:text-sky-300">Queue</span>
        <span className="flex gap-1 text-[10px] text-slate-500">
          {st.ttlMs !== null && <span title="x-message-ttl">TTL {st.ttlMs / 1000}s</span>}
          {st.maxLength !== null && <span title="x-max-length">max {st.maxLength}</span>}
        </span>
      </div>
      <div className="font-mono text-sm font-semibold">{data.name}</div>
      <div className="mt-1.5 flex h-3 gap-px overflow-hidden rounded bg-slate-100 dark:bg-slate-800" title="Navbatdagi xabarlar (ready)">
        {shown.map((m) => (
          <span key={m.id} className={`h-3 flex-1 ${m.poison ? 'bg-rose-500' : m.deliveries > 0 ? 'bg-amber-400' : 'bg-sky-400'}`} />
        ))}
      </div>
      <div className="mt-1 h-1 rounded bg-slate-100 dark:bg-slate-800">
        <div className="h-1 rounded bg-sky-500" style={{ width: `${Math.min(100, (q.ready.length / cap) * 100)}%` }} />
      </div>
      <div className="mt-1.5 grid grid-cols-3 text-center text-[11px]">
        <div>
          <div className={`font-mono font-semibold ${tone}`}>{q.ready.length}</div>
          <div className="text-slate-500">ready</div>
        </div>
        <div>
          <div className="font-mono font-semibold">{unacked}</div>
          <div className="text-slate-500">unacked</div>
        </div>
        <div>
          <div className="font-mono font-semibold">{q.stats.acked}</div>
          <div className="text-slate-500">acked</div>
        </div>
      </div>
      {(q.stats.deadLettered > 0 || q.stats.lost > 0 || q.stats.dropped > 0) && (
        <div className="mt-1.5 flex gap-2 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
          {q.stats.deadLettered > 0 && <span>→ DLQ {q.stats.deadLettered}</span>}
          {q.stats.dropped > 0 && <span>tashlandi {q.stats.dropped}</span>}
          {q.stats.lost > 0 && <span>yo‘qoldi {q.stats.lost}</span>}
        </div>
      )}
      <Handle type="source" position={Position.Right} className={handle} />
    </div>
  )
}

export function ConsumerNode({ data }: N<{ id: number }>) {
  const c = data.state.consumers.find((x) => x.id === data.id)
  if (!c) return null
  const q = data.state.queues[c.queue]
  const selected = data.selection?.kind === 'consumer' && data.selection.id === c.id
  const limit = data.state.config.ackMode === 'auto' ? null : q.setting.prefetch
  return (
    <div
      className={shell(selected, `w-48 cursor-pointer px-3 py-2 ${c.alive ? '' : 'opacity-60'}`)}
      onClick={() => data.onSelect({ kind: 'consumer', id: c.id })}
    >
      <Handle type="target" position={Position.Left} className={handle} />
      <div className="flex items-center justify-between">
        <span className="font-mono text-xs font-semibold">consumer #{c.id}</span>
        {c.alive ? (
          <span className="text-[10px] text-slate-500">{c.processed} ta</span>
        ) : (
          <span className="rounded bg-rose-100 px-1 text-[10px] font-semibold text-rose-800 dark:bg-rose-900/50 dark:text-rose-200">yiqilgan</span>
        )}
      </div>
      <div className="mt-1 flex items-center gap-1">
        {Array.from({ length: Math.min(limit ?? Math.max(c.inFlight.length, 1), 12) }, (_, i) => {
          const f = c.inFlight[i]
          return (
            <span
              key={i}
              className={`h-2.5 w-2.5 rounded-sm ${f ? (f.msg.poison ? 'bg-rose-500' : 'bg-emerald-500') : 'bg-slate-200 dark:bg-slate-700'}`}
            />
          )
        })}
        <span className="ml-1 text-[10px] text-slate-500">
          {c.inFlight.length}
          {limit !== null ? `/${limit}` : ''} unacked
        </span>
      </div>
    </div>
  )
}

export function DlqNode({ data }: N<object>) {
  const s = data.state
  const reasons = { rejected: 0, expired: 0, maxlen: 0 }
  for (const d of s.dlq) reasons[d.reason]++
  return (
    <div className={shell(false, 'w-60 border-rose-300 p-3 dark:border-rose-900')}>
      <div className="text-[10px] font-semibold tracking-wide text-rose-600 uppercase">Dead-letter queue</div>
      <div className="font-mono text-lg font-semibold">{s.dlqTotal}</div>
      <div className="flex gap-2 text-[10px] text-slate-500">
        <span>rejected {reasons.rejected}</span>
        <span>expired {reasons.expired}</span>
        <span>max-length {reasons.maxlen}</span>
      </div>
    </div>
  )
}
