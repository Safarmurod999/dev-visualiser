import { describe } from '@/sim/requests'
import { breakerFailureRate, capacity, currentRate, type BreakerState, type EdgeId, type ResilienceState, type ServiceId } from '../model'

export type ResSelection = ServiceId | null

const badge = (tone: 'ok' | 'warn' | 'bad' | 'info') =>
  `rounded px-1.5 py-px text-[10px] font-semibold whitespace-nowrap ${
    tone === 'ok'
      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
      : tone === 'warn'
        ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
        : tone === 'bad'
          ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200'
          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
  }`

const ROLE: Record<ServiceId, string> = { A: 'API gateway', B: 'Buyurtmalar xizmati', C: 'Tavsiyalar xizmati' }
const CB_TONE: Record<BreakerState, 'ok' | 'warn' | 'bad'> = { closed: 'ok', 'half-open': 'warn', open: 'bad' }
const CB_LABEL: Record<BreakerState, string> = { closed: 'CB closed', 'half-open': 'CB half-open', open: 'CB OPEN' }
const LINE: Record<'ok' | 'warn' | 'bad' | 'idle', string> = {
  ok: 'stroke-emerald-500',
  warn: 'stroke-amber-500',
  bad: 'stroke-rose-500',
  idle: 'stroke-slate-300 dark:stroke-slate-700',
}

function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  const k = max > 0 ? Math.min(1, value / max) : 0
  return (
    <div>
      <div className="flex justify-between text-[10px] text-slate-500">
        <span>{label}</span>
        <span className="font-mono tabular-nums">
          {value}/{max}
        </span>
      </div>
      <div className="mt-0.5 h-2 rounded bg-slate-100 dark:bg-slate-800">
        <div className={`h-2 rounded ${k >= 1 ? 'bg-rose-500' : k > 0.7 ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: `${k * 100}%` }} />
      </div>
    </div>
  )
}

function ServiceCard({ s, id, selected, onSelect }: { s: ResilienceState; id: ServiceId; selected: boolean; onSelect: () => void }) {
  const svc = s.services[id]
  const hung = !svc.down && svc.slowdown >= 100
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`card flex w-full flex-col gap-1.5 p-3 text-left transition ${selected ? 'border-sky-500 ring-2 ring-sky-400/60' : 'hover:border-sky-300 dark:hover:border-sky-500/40'} ${svc.down ? 'opacity-70' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-mono text-lg leading-none font-semibold">{id}</div>
          <div className="mt-0.5 text-[11px] text-slate-500">{ROLE[id]}</div>
        </div>
        {svc.down ? (
          <span className={badge('bad')}>yiqilgan</span>
        ) : hung ? (
          <span className={badge('bad')}>osilib qolgan</span>
        ) : svc.slowdown > 1.5 ? (
          <span className={badge('warn')}>sekin ×{Number(svc.slowdown.toFixed(1))}</span>
        ) : svc.cfg.errorRate > 0 ? (
          <span className={badge('warn')}>xato {Math.round(svc.cfg.errorRate * 100)}%</span>
        ) : (
          <span className={badge('ok')}>sog‘</span>
        )}
      </div>
      <Bar label="Worker’lar band" value={svc.workers.length} max={svc.cfg.concurrency} />
      <Bar label="Navbat" value={svc.queue.length} max={svc.cfg.queueLimit} />
      <div className="flex flex-wrap justify-between gap-x-2 text-[10px] text-slate-500">
        <span>ish: {describe(svc.cfg.serviceTime)}</span>
        {id === 'C' && <span>sig‘im ~{svc.down ? 0 : Math.round(capacity(svc))} r/s</span>}
      </div>
    </button>
  )
}

/** Ikki blok orasidagi bog'lanish: oqim chizig'i va siyosat belgilari. */
function Connector({ s, edge, attempts, playing, rate }: { s: ResilienceState; edge: EdgeId | 'user'; attempts: number; playing: boolean; rate?: number }) {
  let tone: 'ok' | 'warn' | 'bad' | 'idle' = attempts > 0 ? 'ok' : 'idle'
  const chips: { text: string; tone: 'ok' | 'warn' | 'bad' | 'info' }[] = []
  if (edge === 'user') {
    chips.push({ text: `${Math.round(rate ?? 0)} r/s`, tone: 'info' })
  } else {
    const p = s.config.policies[edge]
    const b = s.breakers[edge]
    chips.push({ text: `timeout ${p.timeoutMs >= 1000 ? `${p.timeoutMs / 1000}s` : `${p.timeoutMs}ms`}`, tone: 'info' })
    if (p.retries > 0) chips.push({ text: `retry ×${p.retries}${p.jitter ? ' + jitter' : ''}`, tone: 'info' })
    if (p.bulkhead > 0) chips.push({ text: `bulkhead ${s.edges[edge].inFlight}/${p.bulkhead}`, tone: s.edges[edge].inFlight >= p.bulkhead ? 'warn' : 'info' })
    if (p.fallback) chips.push({ text: 'fallback', tone: 'ok' })
    if (p.breaker.enabled) {
      chips.push({ text: CB_LABEL[b.state], tone: CB_TONE[b.state] })
      tone = b.state === 'open' ? 'bad' : b.state === 'half-open' ? 'warn' : tone
    } else if (breakerFailureRate(b) > 0.3 && attempts > 0) {
      tone = 'bad'
    }
  }
  const width = Math.min(6, 1 + attempts / 2)
  return (
    <div className="flex min-w-0 flex-col items-center justify-center gap-1 py-1 lg:px-1" aria-hidden="true">
      <svg viewBox="0 0 100 12" preserveAspectRatio="none" className="hidden h-3 w-full lg:block">
        <line x1="0" y1="6" x2="92" y2="6" strokeWidth={width} strokeDasharray="6 5" className={`${LINE[tone]} ${playing && attempts > 0 ? 'animate-flow-dash' : ''}`} vectorEffect="non-scaling-stroke" />
        <path d="M92,1 L100,6 L92,11 z" className={tone === 'idle' ? 'fill-slate-300 dark:fill-slate-700' : tone === 'bad' ? 'fill-rose-500' : tone === 'warn' ? 'fill-amber-500' : 'fill-emerald-500'} />
      </svg>
      <svg viewBox="0 0 12 30" className="h-6 w-3 lg:hidden">
        <line x1="6" y1="0" x2="6" y2="22" strokeWidth={2} strokeDasharray="4 3" className={LINE[tone]} />
        <path d="M1,22 L6,30 L11,22 z" className={tone === 'bad' ? 'fill-rose-500' : 'fill-emerald-500'} />
      </svg>
      <div className="flex flex-wrap justify-center gap-1">
        {chips.map((c) => (
          <span key={c.text} className={badge(c.tone)}>
            {c.text}
          </span>
        ))}
      </div>
    </div>
  )
}

export function Topology({ s, tick, playing, selection, onSelect }: { s: ResilienceState; tick: number; playing: boolean; selection: ResSelection; onSelect: (s: ResSelection) => void }) {
  const toggle = (id: ServiceId) => onSelect(selection === id ? null : id)
  return (
    <div className="grid grid-cols-1 items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 shadow-card lg:grid-cols-[92px_minmax(52px,0.7fr)_minmax(150px,1.6fr)_minmax(52px,0.7fr)_minmax(150px,1.6fr)_minmax(52px,0.7fr)_minmax(150px,1.6fr)] dark:border-slate-800 dark:bg-slate-900/30 dark:shadow-none">
      <div className="card p-3 text-center">
        <div className="text-[10px] font-semibold tracking-wide text-violet-600 uppercase dark:text-violet-300">Mijozlar</div>
        <div className="font-mono text-sm font-semibold">{Math.round(currentRate(s, tick))} r/s</div>
        {s.surge && <div className="text-[11px] font-semibold text-amber-600">×{s.surge.multiplier}</div>}
        <div className="text-[10px] text-slate-500">kutadi {s.config.userTimeoutMs / 1000} s</div>
      </div>
      <Connector s={s} edge="user" attempts={s.tickAttempts.user} playing={playing} rate={currentRate(s, tick)} />
      <ServiceCard s={s} id="A" selected={selection === 'A'} onSelect={() => toggle('A')} />
      <Connector s={s} edge="AB" attempts={s.tickAttempts.AB} playing={playing} />
      <ServiceCard s={s} id="B" selected={selection === 'B'} onSelect={() => toggle('B')} />
      <Connector s={s} edge="BC" attempts={s.tickAttempts.BC} playing={playing} />
      <ServiceCard s={s} id="C" selected={selection === 'C'} onSelect={() => toggle('C')} />
    </div>
  )
}
