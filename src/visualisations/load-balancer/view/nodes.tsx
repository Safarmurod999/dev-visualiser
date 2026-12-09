import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { describe } from '@/sim/requests'
import { ALGORITHM_LABELS, backendView, currentRate, effectiveWeight, TICK_MS } from '../model'
import type { LbNodeCtx } from './graph'

const handle = '!h-2 !w-2 !min-w-0 !border-0 !bg-slate-400'
const shell = (selected: boolean, extra = '') =>
  `rounded-xl border bg-white text-slate-800 shadow-sm dark:bg-slate-900 dark:text-slate-100 ${
    selected ? 'border-sky-500 ring-2 ring-sky-400/60' : 'border-slate-200 dark:border-slate-700'
  } ${extra}`

type N<T> = NodeProps<Node<LbNodeCtx & T>>

const badge = (tone: 'ok' | 'warn' | 'bad' | 'info') =>
  `rounded px-1.5 py-px text-[10px] font-semibold ${
    tone === 'ok'
      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
      : tone === 'warn'
        ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
        : tone === 'bad'
          ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200'
          : 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200'
  }`

export function ClientsNode({ data }: N<object>) {
  const s = data.state
  const rate = currentRate(s, data.tick)
  return (
    <div className={shell(false, 'w-48 p-3')}>
      <div className="text-[10px] font-semibold tracking-wide text-violet-600 uppercase dark:text-violet-300">Klientlar</div>
      <div className="font-mono text-sm font-semibold">{s.config.clients} ta IP</div>
      <div className="mt-1 text-[11px] text-slate-500">
        {Math.round(rate)} so‘rov/s
        {s.burst && <span className="ml-1 font-semibold text-amber-600">×{s.burst.multiplier} portlash</span>}
      </div>
      {s.config.hotClientShare > 0 && (
        <div className="mt-1 text-[11px] text-slate-500">
          issiq klient: <b className="text-rose-600 dark:text-rose-400">{Math.round(s.config.hotClientShare * 100)}%</b>
        </div>
      )}
      <div className="mt-1 text-[11px] text-slate-500">timeout {s.config.timeoutMs / 1000}s</div>
      <Handle type="source" position={Position.Right} className={handle} />
    </div>
  )
}

export function NginxNode({ data }: N<object>) {
  const s = data.state
  const c = s.config
  const rl = c.rateLimit
  return (
    <div className={shell(false, 'w-60 border-emerald-300 p-3 dark:border-emerald-800')}>
      <Handle type="target" position={Position.Left} className={handle} />
      <div className="text-[10px] font-semibold tracking-wide text-emerald-700 uppercase dark:text-emerald-300">Nginx · upstream</div>
      <div className="font-mono text-sm font-semibold">{ALGORITHM_LABELS[c.algorithm]}</div>
      <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[11px]">
        <dt className="text-slate-500">passive</dt>
        <dd className="font-mono">{c.maxFails > 0 ? `max_fails=${c.maxFails} fail_timeout=${c.failTimeoutMs / 1000}s` : 'o‘chiq'}</dd>
        <dt className="text-slate-500">active</dt>
        <dd className="font-mono">{c.activeHealthCheck ? `har ${c.healthIntervalMs / 1000}s` : 'o‘chiq'}</dd>
        <dt className="text-slate-500">limit_req</dt>
        <dd className="font-mono">{rl.enabled ? `${rl.rate}r/s burst=${rl.burst}${rl.nodelay ? ' nodelay' : ''}` : 'o‘chiq'}</dd>
        {c.slowStartMs > 0 && (
          <>
            <dt className="text-slate-500">slow_start</dt>
            <dd className="font-mono">{c.slowStartMs / 1000}s</dd>
          </>
        )}
      </dl>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {s.delayed.length > 0 && <span className={badge('warn')}>kutmoqda {s.delayed.length}</span>}
        {s.totals.retries > 0 && <span className={badge('info')}>keyingi serverga {s.totals.retries}</span>}
        {s.totals[503] > 0 && <span className={badge('warn')}>503 × {s.totals[503]}</span>}
      </div>
      <Handle type="source" position={Position.Right} className={handle} />
    </div>
  )
}

export function BackendNode({ data }: N<{ index: number }>) {
  const s = data.state
  const b = s.backends[data.index]
  if (!b) return null
  const now = data.tick * TICK_MS
  const view = backendView(s, b, now)
  const srv = b.server
  const selected = data.selection?.kind === 'backend' && data.selection.index === data.index
  const hung = srv.up && srv.slowdown >= 100
  const ew = effectiveWeight(s, b, now)
  const ramp = s.config.slowStartMs > 0 && b.cfg.weight > 0 && ew < b.cfg.weight * 0.999 ? ew / b.cfg.weight : null
  const slots = Math.min(srv.concurrency, 16)
  const queueFill = srv.queueLimit > 0 ? srv.queue.length / srv.queueLimit : 0

  return (
    <div
      className={shell(selected, `w-64 cursor-pointer px-3 py-2 ${!srv.up || view === 'disabled' ? 'opacity-70' : ''}`)}
      onClick={() => data.onSelect({ kind: 'backend', index: data.index })}
    >
      <Handle type="target" position={Position.Left} className={handle} />
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-sm font-semibold">{b.cfg.name}</span>
        <span className="flex gap-1">
          {!srv.up ? (
            <span className={badge('bad')}>yiqilgan</span>
          ) : hung ? (
            <span className={badge('bad')}>osilib qolgan</span>
          ) : srv.slowdown > 1.5 ? (
            <span className={badge('warn')}>sekin ×{Number(srv.slowdown.toFixed(1))}</span>
          ) : (
            <span className={badge('ok')}>ishlayapti</span>
          )}
        </span>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-slate-500">
        <span>weight {b.cfg.weight}</span>
        <span>·</span>
        <span>{describe(srv.serviceTime)}</span>
        {srv.errorRate > 0 && <span className="text-rose-600 dark:text-rose-400">· 500: {Math.round(srv.errorRate * 100)}%</span>}
      </div>
      <div className="mt-1.5 flex items-center gap-[3px]" title={`Worker'lar: ${srv.inFlight.length}/${srv.concurrency} band`}>
        {Array.from({ length: slots }, (_, i) => (
          <span key={i} className={`h-2.5 flex-1 rounded-sm ${i < srv.inFlight.length ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-700'}`} />
        ))}
        <span className="ml-1 w-10 text-right font-mono text-[10px] text-slate-500">
          {srv.inFlight.length}/{srv.concurrency}
        </span>
      </div>
      <div className="mt-1 flex items-center gap-2" title={`Backend navbati: ${srv.queue.length}/${srv.queueLimit}`}>
        <div className="h-1.5 flex-1 rounded bg-slate-100 dark:bg-slate-800">
          <div className={`h-1.5 rounded ${queueFill > 0.7 ? 'bg-rose-500' : 'bg-amber-400'}`} style={{ width: `${Math.min(100, queueFill * 100)}%` }} />
        </div>
        <span className="w-16 text-right font-mono text-[10px] text-slate-500">navbat {srv.queue.length}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {view === 'excluded' && <span className={badge('warn')}>nginx: chiqarilgan {Math.ceil(((b.downUntil ?? now) - now) / 1000)}s</span>}
        {view === 'unhealthy' && <span className={badge('bad')}>health check: unhealthy</span>}
        {view === 'disabled' && <span className={badge('info')}>down (weight 0)</span>}
        {ramp !== null && view === 'ok' && <span className={badge('info')}>slow start {Math.round(ramp * 100)}%</span>}
        <span className="ml-auto text-[10px] text-slate-500">
          {b.served} javob{b.failed > 0 && <span className="text-rose-600 dark:text-rose-400"> · {b.failed} xato</span>}
        </span>
      </div>
    </div>
  )
}

