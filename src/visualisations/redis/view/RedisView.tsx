import { useCallback, useState, type ReactNode } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { SimulationEngine } from '@/engine'
import { EventLog } from '@/player/EventLog'
import { NarrativeBanner } from '@/player/NarrativeBanner'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { Panel, Select, Slider } from '@/ui/controls'
import { useVizAdapter } from '@/share/bridge'
import { applyEngine, captureEngine } from '@/share/engineShare'
import { DEFAULT_REDIS_CONFIG, dbLatencyTicks, hitRatio, redisModel, TICK_MS, TICKS_PER_SECOND, type EvictionPolicy, type RedisInput, type RedisState } from '../model'
import { REDIS_SCENARIOS, type RedisScenario } from '../presets'

const card = 'rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
const smallBtn = 'rounded border border-slate-200 px-2 py-0.5 text-xs hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800'
const AXIS = { stroke: 'var(--chart-grid)', tick: { fill: 'var(--chart-text)', fontSize: 11 }, tickLine: false } as const
const POLICIES: { value: EvictionPolicy; label: string }[] = [
  { value: 'allkeys-lru', label: 'allkeys-lru' },
  { value: 'allkeys-lfu', label: 'allkeys-lfu' },
  { value: 'allkeys-random', label: 'allkeys-random' },
  { value: 'volatile-ttl', label: 'volatile-ttl' },
  { value: 'noeviction', label: 'noeviction' },
]

function Stat({ label, value, hint, tone = '' }: { label: string; value: ReactNode; hint?: string; tone?: string }) {
  return (
    <div className={`${card} px-3 py-2`} title={hint}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`font-mono text-lg font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  )
}

function Keyspace({ s }: { s: RedisState }) {
  const evicted = new Set(s.evictedNow)
  const expired = new Set(s.expiredNow)
  const t = s.history[s.history.length - 1]?.tick ?? 0
  return (
    <section className={`${card} p-4`}>
      <header className="mb-2 flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-sm font-semibold">Kalitlar ({s.config.keyspace})</h3>
        <span className="text-xs text-slate-500">chapda eng ko‘p so‘raladigan kalitlar</span>
        <span className="ml-auto font-mono text-xs text-slate-500">
          xotira: {s.used}/{s.config.maxKeys}
        </span>
      </header>
      <div className="mb-2 h-1.5 rounded bg-slate-100 dark:bg-slate-800">
        <div
          className={`h-1.5 rounded ${s.used >= s.config.maxKeys ? 'bg-rose-500' : 'bg-sky-500'}`}
          style={{ width: `${Math.min(100, (s.used / s.config.maxKeys) * 100)}%` }}
        />
      </div>
      <div className="grid gap-[3px]" style={{ gridTemplateColumns: 'repeat(25, minmax(0, 1fr))' }} role="img" aria-label="Kesh holati">
        {Array.from({ length: s.config.keyspace }, (_, k) => {
          const e = s.cache[k]
          const loading = s.loading[k]
          let cls = 'bg-slate-100 dark:bg-slate-800'
          let style: React.CSSProperties | undefined
          let title = `#${k}: keshda yo‘q`
          if (evicted.has(k)) {
            cls = 'bg-rose-500'
            title = `#${k}: evict qilindi`
          } else if (expired.has(k)) {
            cls = 'bg-slate-400'
            title = `#${k}: TTL tugadi`
          } else if (loading) {
            cls = 'bg-amber-400 animate-pulse'
            title = `#${k}: DB’dan yuklanmoqda (${loading.waiters} ta parallel so‘rov)`
          } else if (e) {
            const total = e.expiresAt === null ? null : e.expiresAt - e.setAt
            const left = e.expiresAt === null ? 1 : Math.max(0, (e.expiresAt - t) / Math.max(1, total!))
            cls = 'bg-sky-500'
            style = { opacity: 0.3 + 0.7 * left }
            title = `#${k}: keshda · TTL ${e.expiresAt === null ? '∞' : `${(((e.expiresAt - t) * TICK_MS) / 1000).toFixed(1)}s`} · freq ${e.freq}`
          }
          return <span key={k} className={`aspect-square rounded-sm ${cls}`} style={style} title={title} />
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-500">
        <span className="flex items-center gap-1">
          <i className="h-2.5 w-2.5 rounded-sm bg-sky-500" /> keshda (xira — TTL tugayapti)
        </span>
        <span className="flex items-center gap-1">
          <i className="h-2.5 w-2.5 rounded-sm bg-amber-400" /> DB’dan yuklanmoqda
        </span>
        <span className="flex items-center gap-1">
          <i className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> evict
        </span>
        <span className="flex items-center gap-1">
          <i className="h-2.5 w-2.5 rounded-sm bg-slate-400" /> TTL tugadi
        </span>
      </div>
    </section>
  )
}

function Chart({ title, subtitle, data, dataKey, color, unit, domain }: { title: string; subtitle: string; data: object[]; dataKey: string; color: string; unit: string; domain?: [number, number] }) {
  return (
    <figure className={`${card} p-4`}>
      <figcaption className="mb-2 text-sm font-semibold">
        {title} <span className="ml-2 text-xs font-normal text-slate-500">{subtitle}</span>
      </figcaption>
      <div className="h-44">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: -12 }}>
            <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
            <XAxis dataKey="t" {...AXIS} type="number" domain={['dataMin', 'dataMax']} tickFormatter={(v: number) => `${Math.round(v)}s`} />
            <YAxis {...AXIS} domain={domain} allowDecimals={false} />
            <Tooltip
              contentStyle={{ background: 'var(--chart-surface)', border: '1px solid var(--chart-grid)', borderRadius: 8, fontSize: 12 }}
              labelFormatter={(v) => `${Number(v).toFixed(0)} s`}
              formatter={(v) => [`${Math.round(Number(v))}${unit}`, title]}
              isAnimationActive={false}
            />
            <Line dataKey={dataKey} stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  )
}

/** 1 soniyalik oynalar bo'yicha agregatsiya. */
function perSecond(s: RedisState) {
  const out: { t: number; hit: number | null; db: number; lat: number | null }[] = []
  const h = s.history
  for (let end = h.length; end > 0; end -= TICKS_PER_SECOND) {
    const win = h.slice(Math.max(0, end - TICKS_PER_SECOND), end)
    const r = hitRatio(win)
    const req = win.reduce((a, p) => a + p.requests, 0)
    out.unshift({
      t: (win[win.length - 1].tick * TICK_MS) / 1000,
      hit: r === null ? null : r * 100,
      db: (win.reduce((a, p) => a + p.dbQueries, 0) * TICKS_PER_SECOND) / win.length,
      lat: req ? win.reduce((a, p) => a + p.latencySum, 0) / req : null,
    })
  }
  return out
}

export default function RedisView() {
  const [scenario, setScenario] = useState<RedisScenario | null>(REDIS_SCENARIOS[0])
  const [engine] = useState(() => {
    const sc = REDIS_SCENARIOS[0]
    const e = new SimulationEngine(redisModel, sc.config, { seed: sc.seed })
    e.load(sc.config, sc.seed, sc.script)
    return e
  })
  useEngine(engine)
  const player = usePlayer(engine, { ticksPerSecond: TICKS_PER_SECOND })
  const load = useCallback(
    (sc: RedisScenario) => {
      player.pause()
      engine.load(sc.config, sc.seed, sc.script)
      setScenario(sc)
    },
    [engine, player],
  )
  useVizAdapter({
    capture: () => captureEngine(engine, scenario?.id ?? null),
    apply: (d) => {
      player.pause()
      setScenario(applyEngine(engine, d, REDIS_SCENARIOS, { config: DEFAULT_REDIS_CONFIG, seed: 'redis' }))
      if (d.play === true) player.play()
    },
  })
  const send = (i: RedisInput) => engine.dispatch(i)
  const s = engine.state
  const c = s.config
  const series = perSecond(s)
  const last = series[series.length - 1]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {REDIS_SCENARIOS.map((sc) => (
          <button
            key={sc.id}
            aria-pressed={sc.id === scenario?.id}
            title={sc.summary}
            onClick={() => load(sc)}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              sc.id === scenario?.id
                ? 'border-sky-600 bg-sky-600 text-white'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            {sc.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={engine} player={player} />
      <NarrativeBanner scenario={scenario} tick={engine.tick} onSeek={(t) => engine.seek(t)} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat
          label="Hit ratio"
          value={last?.hit != null ? `${last.hit.toFixed(0)}%` : '—'}
          tone={last?.hit != null && last.hit < 50 ? 'text-rose-600' : last?.hit != null && last.hit < 75 ? 'text-amber-600' : 'text-emerald-600'}
        />
        <Stat label="So‘rovlar" value={`${c.requestRate}/s`} />
        <Stat label="DB so‘rovlari" value={`${(last?.db ?? 0).toFixed(0)}/s`} tone={(last?.db ?? 0) > c.dbCapacity ? 'text-rose-600' : ''} hint={`DB sig‘imi: ${c.dbCapacity}/s`} />
        <Stat label="O‘rtacha kechikish" value={last?.lat != null ? `${last.lat.toFixed(0)} ms` : '—'} hint="Hit ~1ms, miss — DB kechikishi" />
        <Stat label="Evictions" value={s.totals.evictions} />
        <Stat label="OOM xatolari" value={s.totals.oomErrors} tone={s.totals.oomErrors > 0 ? 'text-rose-600' : ''} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-4">
          <Keyspace s={s} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Chart title="Hit ratio" subtitle="%, har soniya" data={series} dataKey="hit" color="var(--series-1)" unit="%" domain={[0, 100]} />
            <Chart title="DB so‘rovlari" subtitle="so‘rov/s" data={series} dataKey="db" color="var(--series-2)" unit="/s" />
          </div>
        </div>
        <div className="flex max-h-[760px] flex-col gap-3 overflow-auto">
          <Panel title="Redis">
            <Select label="maxmemory-policy" value={c.policy} options={POLICIES} onChange={(v) => send({ type: 'setConfig', patch: { policy: v } })} />
            <Slider label="maxmemory" value={c.maxKeys} min={10} max={200} step={5} unit="kalit" onCommit={(v) => send({ type: 'setConfig', patch: { maxKeys: v } })} />
            <Slider
              label="TTL"
              value={c.ttlMs === null ? 0 : c.ttlMs / 1000}
              min={0}
              max={60}
              format={(v) => (v === 0 ? 'muddatsiz' : `${v} s`)}
              onCommit={(v) => send({ type: 'setConfig', patch: { ttlMs: v === 0 ? null : v * 1000 } })}
            />
            <Slider
              label="TTL jitter"
              value={Math.round(c.ttlJitter * 100)}
              min={0}
              max={80}
              format={(v) => `±${v}%`}
              onCommit={(v) => send({ type: 'setConfig', patch: { ttlJitter: v / 100 } })}
            />
          </Panel>
          <Panel title="Ilova va DB">
            <Slider label="So‘rovlar" value={c.requestRate} min={10} max={600} step={10} unit="/s" onCommit={(v) => send({ type: 'setConfig', patch: { requestRate: v } })} />
            <Slider
              label="Skew (Zipf)"
              value={c.skew}
              min={0}
              max={1.6}
              step={0.1}
              format={(v) => (v === 0 ? '0 — bir tekis' : v.toFixed(1))}
              onCommit={(v) => send({ type: 'setConfig', patch: { skew: v } })}
            />
            <Slider label="DB kechikishi" value={c.dbLatencyMs} min={20} max={1000} step={20} unit="ms" onCommit={(v) => send({ type: 'setConfig', patch: { dbLatencyMs: v } })} />
            <Slider label="DB sig‘imi" value={c.dbCapacity} min={20} max={500} step={10} unit="/s" onCommit={(v) => send({ type: 'setConfig', patch: { dbCapacity: v } })} />
            <p className="text-[11px] text-slate-500">Hozirgi miss kechikishi: {dbLatencyTicks(s) * TICK_MS} ms</p>
          </Panel>
          <Panel title="Chaos">
            <div className="flex flex-wrap gap-2">
              <button className={smallBtn} onClick={() => send({ type: 'flushAll' })}>
                FLUSHALL
              </button>
              <button className={smallBtn} onClick={() => send({ type: 'hotKey', key: 150, seconds: 15 })}>
                Hot key (#150, 15s)
              </button>
              <button className={smallBtn} onClick={() => send({ type: 'warmup' })}>
                Keshni isitish
              </button>
            </div>
          </Panel>
          <div className={`${card} p-3`}>
            <h3 className="mb-2 text-sm font-semibold">Hodisalar</h3>
            <EventLog entries={engine.log} limit={30} />
          </div>
        </div>
      </div>
    </div>
  )
}
