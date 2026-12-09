import {
  ALGO_LABEL,
  effective,
  slidingEstimate,
  TICK_MS,
  tokensAt,
  totalLimit,
  type Bucket,
  type LaneConfig,
  type LaneState,
  type RateLimiterState,
} from '../model'
import { LANE_COLORS } from './colors'

const MAX_BUCKETS = 6

const fmtWindow = (ms: number) => (ms >= 1000 ? `${Number((ms / 1000).toFixed(2))} s` : `${ms} ms`)

function bucketLabel(b: Bucket): string {
  const parts: string[] = []
  if (b.instance >= 0) parts.push(`instance ${b.instance + 1}`)
  if (b.client >= 0) parts.push(`klient ${b.client}`)
  return parts.length ? parts.join(' · ') : 'umumiy'
}

function Bar({ value, max, color, label, detail, full }: { value: number; max: number; color: string; label: string; detail: string; full: boolean }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  return (
    <div className="min-w-0">
      <div className="mb-0.5 flex items-baseline justify-between gap-2 text-[11px]">
        <span className="truncate text-slate-500">{label}</span>
        <span className={`font-mono tabular-nums ${full ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-slate-300'}`}>{detail}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
        <div className="h-full rounded-full transition-[width] duration-100" style={{ width: `${pct}%`, background: full ? 'rgb(225 29 72)' : color }} />
      </div>
    </div>
  )
}

/** Algoritmga xos holat: tokenlar, navbat, hisoblagich yoki log. */
function BucketGauge({ b, cfg, instances, now, color }: { b: Bucket; cfg: LaneConfig; instances: number; now: number; color: string }) {
  const { limit, capacity } = effective(cfg, instances)
  const lim = Number(limit.toFixed(1))
  const label = bucketLabel(b)
  switch (cfg.algo) {
    case 'token-bucket': {
      const tok = tokensAt(b, limit, cfg.windowMs, capacity, now)
      return <Bar label={`${label}: tokenlar`} value={tok} max={capacity} color={color} full={tok < 1} detail={`${tok.toFixed(1)} / ${Number(capacity.toFixed(1))}`} />
    }
    case 'leaky-bucket':
      return <Bar label={`${label}: navbat`} value={b.queue.length} max={Math.floor(capacity)} color={color} full={b.queue.length >= Math.floor(capacity)} detail={`${b.queue.length} / ${Math.floor(capacity)}`} />
    case 'fixed-window': {
      const ws = Math.floor(now / cfg.windowMs) * cfg.windowMs
      const count = ws === b.windowStart ? b.count : 0
      const left = ws + cfg.windowMs - now
      return <Bar label={`${label}: hisoblagich · ${fmtWindow(left)} qoldi`} value={count} max={limit} color={color} full={count >= limit - 1e-6} detail={`${count} / ${lim}`} />
    }
    case 'sliding-log': {
      const inWindow = b.log.filter((t) => t > now - cfg.windowMs)
      return (
        <div>
          <Bar label={`${label}: log (oxirgi ${fmtWindow(cfg.windowMs)})`} value={inWindow.length} max={limit} color={color} full={inWindow.length >= limit - 1e-6} detail={`${inWindow.length} / ${lim}`} />
          <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="mt-1 h-1.5 w-full" aria-hidden>
            {inWindow.map((t, i) => (
              <rect key={i} x={((t - (now - cfg.windowMs)) / cfg.windowMs) * 100 - 0.3} y={0} width={0.6} height={6} fill={color} />
            ))}
          </svg>
        </div>
      )
    }
    case 'sliding-counter': {
      const ws = Math.floor(now / cfg.windowMs) * cfg.windowMs
      // ko'rsatish uchun: holatni o'zgartirmasdan oynani "aylantiramiz"
      const view = ws === b.windowStart ? b : { ...b, prevCount: ws - b.windowStart === cfg.windowMs ? b.count : 0, count: 0, windowStart: ws }
      const est = slidingEstimate(view, cfg.windowMs, now)
      const w = Math.max(0, 1 - (now - ws) / cfg.windowMs)
      return (
        <Bar
          label={`${label}: ${view.prevCount} × ${w.toFixed(2)} + ${view.count}`}
          value={est}
          max={limit}
          color={color}
          full={est >= limit - 1e-6}
          detail={`${est.toFixed(1)} / ${lim}`}
        />
      )
    }
  }
}

/** So'nggi 10 soniya: har 50 ms ustun, o'tgan (yashil) va rad etilgan (qizil), oyna chegaralari. */
function Timeline({ lane, cfg, tick }: { lane: LaneState; cfg: LaneConfig; tick: number }) {
  const cells = lane.timeline
  const n = cells.length
  const W = 1000
  const H = 56
  const colW = W / 200
  const max = Math.max(3, ...cells.map((c) => c.allowed + c.rejected))
  const unit = (H - 4) / max
  const startMs = (tick - n) * TICK_MS
  const endMs = tick * TICK_MS
  const x = (ms: number) => ((ms - startMs) / TICK_MS) * colW + (200 - n) * colW
  const boundaries: number[] = []
  if (cfg.algo === 'fixed-window' || cfg.algo === 'sliding-counter') {
    for (let b = Math.ceil(startMs / cfg.windowMs) * cfg.windowMs; b <= endMs; b += cfg.windowMs) boundaries.push(b)
  }
  const fixedLike = cfg.algo === 'fixed-window' || cfg.algo === 'sliding-counter'
  const winStart = fixedLike ? Math.floor(endMs / cfg.windowMs) * cfg.windowMs : endMs - cfg.windowMs
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-14 w-full rounded-md bg-slate-50 dark:bg-slate-950/40" role="img" aria-label="So‘nggi 10 soniya: o‘tgan va rad etilgan so‘rovlar">
        <rect x={Math.max(0, x(winStart))} y={0} width={Math.max(0, x(Math.min(endMs, winStart + cfg.windowMs)) - Math.max(0, x(winStart)))} height={H} className="fill-sky-500/10" />
        {boundaries.map((b) => (
          <line key={b} x1={x(b)} x2={x(b)} y1={0} y2={H} stroke="var(--chart-text)" strokeDasharray="3 3" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ))}
        {cells.map((c, i) => {
          const cx = (200 - n + i) * colW
          return (
            <g key={i}>
              {c.allowed > 0 && <rect x={cx} y={H - c.allowed * unit} width={colW - 1} height={c.allowed * unit} className="fill-emerald-500" />}
              {c.rejected > 0 && <rect x={cx} y={H - (c.allowed + c.rejected) * unit} width={colW - 1} height={c.rejected * unit} className="fill-rose-500" />}
            </g>
          )
        })}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-slate-500">
        <span>−10 s</span>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-sm bg-emerald-500" /> o‘tdi
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-sm bg-rose-500" /> rad etildi
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-3 rounded-sm bg-sky-500/20" /> joriy oyna
          </span>
        </span>
        <span>hozir</span>
      </div>
    </div>
  )
}

function Metric({ label, value, tone = '', hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div title={hint}>
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className={`font-mono text-sm font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  )
}

export function LaneCard({ s, index, tick, selected, onSelect }: { s: RateLimiterState; index: number; tick: number; selected: boolean; onSelect: () => void }) {
  const cfg = s.config.lanes[index]
  const lane = s.lanes[index]
  if (!cfg || !lane) return null
  const color = LANE_COLORS[index]
  const now = tick * TICK_MS
  const recent = s.history.slice(-4)
  const allowed = recent.reduce((a, p) => a + p[`a${index as 0 | 1 | 2}`], 0) / Math.max(1, recent.length)
  const rejected = recent.reduce((a, p) => a + p[`r${index as 0 | 1 | 2}`], 0) / Math.max(1, recent.length)
  const delay = recent.reduce((a, p) => a + p[`d${index as 0 | 1 | 2}`], 0) / Math.max(1, recent.length)
  const share = allowed + rejected > 0 ? rejected / (allowed + rejected) : 0
  const total = totalLimit(cfg, s.config.traffic.clients)
  const over = lane.peakWindow > total
  const buckets = Object.values(lane.buckets).sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }))
  const clients = s.config.traffic.clients
  const instances = s.config.traffic.instances
  const params = [
    `${cfg.limit} / ${fmtWindow(cfg.windowMs)}`,
    cfg.algo === 'token-bucket' ? `sig‘im ${cfg.capacity}` : cfg.algo === 'leaky-bucket' ? `navbat ${cfg.capacity}` : null,
    cfg.keyBy === 'client' ? 'har klientga' : null,
    instances > 1 ? { shared: 'umumiy hisoblagich', local: 'lokal hisoblagich', split: 'bo‘lingan limit' }[cfg.counter] : null,
  ].filter(Boolean)

  return (
    <section
      className={`card flex flex-col gap-3 p-4 transition-shadow ${selected ? 'ring-2 ring-sky-500/60' : ''}`}
      aria-label={`${index + 1}-yo‘lak: ${ALGO_LABEL[cfg.algo]}`}
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button className="flex items-center gap-2 text-left" onClick={onSelect} title="Sozlash">
          <span className="inline-block h-3 w-3 rounded-full" style={{ background: color }} />
          <span className="text-sm font-semibold">
            {index + 1}. {ALGO_LABEL[cfg.algo]}
          </span>
        </button>
        <span className="text-xs text-slate-500">{params.join(' · ')}</span>
      </header>

      <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <Metric label="O‘tdi" value={`${allowed.toFixed(1)}/s`} />
        <Metric label="Rad etildi" value={`${Math.round(share * 100)}%`} tone={share > 0.3 ? 'text-rose-600 dark:text-rose-400' : share > 0 ? 'text-amber-600' : ''} />
        <Metric
          label={`Eng ko‘p (${fmtWindow(cfg.windowMs)} oynada${cfg.keyBy === 'client' ? ', jami' : ''})`}
          value={`${lane.peakWindow} / ${total}`}
          tone={over ? 'text-rose-600 dark:text-rose-400' : ''}
          hint="Istalgan sirpanuvchi oynada o‘tgan eng ko‘p so‘rov (boshidan beri)"
        />
        {cfg.algo === 'leaky-bucket' ? (
          <Metric label="Kutish (o‘rtacha)" value={`${Math.round(delay)} ms`} tone={delay > 500 ? 'text-amber-600' : ''} />
        ) : (
          <Metric label="Jami" value={`${lane.totals.allowed} / ${lane.totals.arrivals}`} hint="o‘tgan / kelgan" />
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {buckets.slice(0, MAX_BUCKETS).map((b) => (
          <BucketGauge key={b.key} b={b} cfg={cfg} instances={instances} now={now} color={color} />
        ))}
        {buckets.length === 0 && <p className="text-xs text-slate-500">Hali so‘rov kelmadi.</p>}
        {buckets.length > MAX_BUCKETS && <p className="text-xs text-slate-500">+{buckets.length - MAX_BUCKETS} ta hisoblagich</p>}
      </div>

      <Timeline lane={lane} cfg={cfg} tick={tick} />

      {clients > 1 && (
        <table className="w-full text-[11px]">
          <caption className="sr-only">Klientlar bo‘yicha o‘tgan so‘rovlar ulushi</caption>
          <tbody>
            {lane.perClient.map((c, i) => {
              const tot = c.allowed + c.rejected
              const pct = tot > 0 ? c.allowed / tot : 1
              return (
                <tr key={i}>
                  <th scope="row" className="w-16 py-0.5 text-left font-normal text-slate-500">
                    klient {i}
                  </th>
                  <td className="py-0.5">
                    <div className="h-1.5 overflow-hidden rounded-full bg-rose-500/25">
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct * 100}%` }} />
                    </div>
                  </td>
                  <td className="w-20 py-0.5 text-right font-mono tabular-nums">
                    {Math.round(pct * 100)}% <span className="text-slate-400">({tot})</span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}
