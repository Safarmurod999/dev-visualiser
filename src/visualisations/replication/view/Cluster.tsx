import type { SimulationEngine } from '@/engine'
import { formatMs } from '@/ui/chartConfig'
import {
  applyLagMs,
  entryAt,
  lastLsn,
  syncStandbyIndex,
  TICK_MS,
  type ReplicaNode,
  type ReplicationConfig,
  type ReplicationInput,
  type ReplicationState,
} from '../model'
import { NODE_COLORS } from './colors'

type Engine = SimulationEngine<ReplicationState, ReplicationConfig, ReplicationInput>

const badge = (tone: 'ok' | 'warn' | 'bad' | 'info' | 'lead') =>
  `rounded px-1.5 py-px text-[10px] font-semibold whitespace-nowrap ${
    tone === 'ok'
      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
      : tone === 'warn'
        ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
        : tone === 'bad'
          ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200'
          : tone === 'lead'
            ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200'
            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
  }`

/** Tugun lider tarixidan ajralgan joy (shu LSN'dan keyin yozuvlar liderda yo'q). */
function divergeFrom(s: ReplicationState, n: ReplicaNode): number {
  const L = s.nodes[s.leader]
  if (n === L) return Infinity
  const from = Math.max(n.base, L.base) + 1
  for (let lsn = from; lsn <= lastLsn(n); lsn++) {
    const a = entryAt(n, lsn)
    const b = entryAt(L, lsn)
    if (!a || !b || a.term !== b.term) return lsn
  }
  return Infinity
}

function NodeCard({ engine, i }: { engine: Engine; i: number }) {
  const s = engine.state
  const n = s.nodes[i]
  const send = (inp: ReplicationInput) => engine.dispatch(inp)
  const now = engine.tick * TICK_MS
  const isLeader = i === s.leader
  const rogue = n.role === 'leader' && !isLeader
  const mode = s.config.mode
  const lag = applyLagMs(s, i, now)
  const behind = lastLsn(s.nodes[s.leader]) - n.applied
  const paused = n.pausedUntil > now
  return (
    <div
      className={`card flex min-w-0 flex-col gap-2 p-3 ${!n.up ? 'opacity-60' : ''} ${rogue ? 'border-rose-400 ring-2 ring-rose-400/50' : isLeader ? 'border-sky-400 dark:border-sky-500/60' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: NODE_COLORS[i] }} />
          <span className="font-mono text-lg leading-none font-semibold">{n.id}</span>
        </div>
        <span className="font-mono text-[10px] text-slate-500">term {n.term}</span>
      </div>
      <div className="flex flex-wrap gap-1">
        {isLeader && <span className={badge('lead')}>LIDER</span>}
        {rogue && <span className={badge('bad')}>ESKI LIDER (split-brain)</span>}
        {!isLeader && !rogue && <span className={badge('info')}>follower</span>}
        {!n.up && <span className={badge('bad')}>o‘chgan</span>}
        {n.partitioned && <span className={badge('warn')}>tarmoqdan ajralgan</span>}
        {paused && n.up && <span className={badge('warn')}>analitik so‘rov</span>}
        {!isLeader && mode === 'sync' && syncStandbyIndex(s) === i && <span className={badge('ok')}>sync standby</span>}
        {!isLeader && mode === 'quorum' && <span className={badge('ok')}>kvorum a’zosi</span>}
      </div>
      <dl className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px]">
        <dt className="text-slate-500">qabul (flush)</dt>
        <dd className="text-right font-mono tabular-nums">{n.received}</dd>
        <dt className="text-slate-500">qo‘llangan (replay)</dt>
        <dd className="text-right font-mono tabular-nums">{n.applied}</dd>
        {!isLeader && n.role === 'follower' && (
          <>
            <dt className="text-slate-500">lag</dt>
            <dd className={`text-right font-mono tabular-nums ${lag > 1000 ? 'text-rose-600' : lag > 200 ? 'text-amber-600' : ''}`}>
              {n.up ? `${formatMs(lag)} · ${behind}` : '—'}
            </dd>
          </>
        )}
      </dl>
      <div className="mt-auto flex flex-wrap gap-1">
        {n.up ? (
          <button className="btn btn-xs btn-danger" onClick={() => send({ type: 'crash', node: i })}>
            O‘chirish
          </button>
        ) : (
          <button className="btn btn-xs" onClick={() => send({ type: 'recover', node: i })}>
            Yoqish
          </button>
        )}
        {n.partitioned ? (
          <button className="btn btn-xs" onClick={() => send({ type: 'heal', node: i })}>
            Tarmoqqa qaytarish
          </button>
        ) : (
          <button className="btn btn-xs" onClick={() => send({ type: 'partition', node: i })}>
            Ajratish
          </button>
        )}
        {!isLeader && n.up && !n.partitioned && n.role === 'follower' && (
          <>
            <button className="btn btn-xs" title="Og‘ir so‘rov WAL qo‘llashni 10 s to‘xtatadi" onClick={() => send({ type: 'analytics', node: i, ms: 10_000 })}>
              Analitika
            </button>
            <button className="btn btn-xs" title="Qo‘lda failover / switchover" onClick={() => send({ type: 'promote', node: i })}>
              Lider qilish
            </button>
          </>
        )}
      </div>
    </div>
  )
}

const WINDOW = 80

/** LSN chizig'i: har tugun oxirgi ~80 yozuvdan qayerigacha qabul qilgan va qo'llagan. */
function LsnTrack({ s }: { s: ReplicationState }) {
  const max = Math.max(...s.nodes.map(lastLsn), 1)
  const start = Math.max(0, max - WINDOW)
  const pct = (lsn: number) => `${(Math.max(0, Math.min(WINDOW, lsn - start)) / WINDOW) * 100}%`
  const L = s.nodes[s.leader]
  const pending = s.pending.filter((w) => w.node === s.leader).length
  return (
    <div className="card p-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">WAL pozitsiyalari (LSN)</h3>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-3 rounded-sm bg-slate-500 dark:bg-slate-400" /> qo‘llangan
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-3 rounded-sm bg-slate-300 dark:bg-slate-600" /> qabul qilingan
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-3 rounded-sm bg-rose-500" /> liderda yo‘q
          </span>
          {pending > 0 && <span className="font-medium text-amber-600">tasdiq kutmoqda: {pending}</span>}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        {s.nodes.map((n, i) => {
          const div = divergeFrom(s, n)
          const top = lastLsn(n)
          const good = Math.min(top, div - 1)
          return (
            <div key={n.id} className="grid grid-cols-[2.5rem_minmax(0,1fr)_4.5rem] items-center gap-2 text-[11px]">
              <span className="flex items-center gap-1 font-mono font-semibold">
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: NODE_COLORS[i] }} />
                {n.id}
              </span>
              <div className={`relative h-3.5 overflow-hidden rounded bg-slate-100 dark:bg-slate-800 ${!n.up ? 'opacity-50' : ''}`}>
                <div className="absolute inset-y-0 left-0 bg-slate-300 dark:bg-slate-600" style={{ width: pct(Math.min(n.received, good)) }} />
                <div className="absolute inset-y-0 left-0" style={{ width: pct(Math.min(n.applied, good)), background: NODE_COLORS[i] }} />
                {div <= top && <div className="absolute inset-y-0 bg-rose-500" style={{ left: pct(div - 1), width: `calc(${pct(top)} - ${pct(div - 1)})` }} />}
                {i !== s.leader && <div className="absolute inset-y-0 w-px bg-slate-900/40 dark:bg-white/50" style={{ left: pct(lastLsn(L)) }} />}
              </div>
              <span className="text-right font-mono tabular-nums text-slate-500">{n.applied}</span>
            </div>
          )
        })}
      </div>
      <div className="mt-1 flex justify-between pl-12 pr-[5rem] font-mono text-[10px] text-slate-400">
        <span>{start}</span>
        <span>LSN {max}</span>
      </div>
    </div>
  )
}

/** Har klient oxirgi tasdiqlangan qiymati va uni har tugun qanday ko'radi. */
function ClientTable({ s }: { s: ReplicationState }) {
  return (
    <div className="card overflow-x-auto p-3">
      <h3 className="mb-1 text-sm font-semibold">Klient ma’lumotlari: kim nimani ko‘radi</h3>
      <p className="mb-2 text-[11px] text-slate-500">Har klient o‘z kalitiga (user:k) yozadi. Qiymat klientga tasdiqlangan oxirgi versiyadan kichik bo‘lsa — eskirgan (sariq) yoki yo‘qolgan (qizil, liderda ham yo‘q).</p>
      <table className="w-full text-[11px]">
        <thead>
          <tr className="text-left text-slate-500">
            <th className="py-0.5 pr-2 font-medium">kalit</th>
            <th className="px-2 py-0.5 text-right font-medium">tasdiqlangan</th>
            {s.nodes.map((n, i) => (
              <th key={n.id} className="px-2 py-0.5 text-right font-medium">
                {n.id}
                {i === s.leader ? ' (L)' : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="font-mono tabular-nums">
          {s.clients.map((c, k) => {
            const leaderVal = s.nodes[s.leader].store[k] ?? 0
            return (
              <tr key={k} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-0.5 pr-2">
                  user:{k}
                  {k < s.config.staleClients ? <span className="ml-1 text-[10px] text-slate-400">eski DNS</span> : null}
                </td>
                <td className="px-2 py-0.5 text-right font-semibold">v{c.acked}</td>
                {s.nodes.map((n, i) => {
                  const v = n.store[k] ?? 0
                  const lost = i === s.leader && v < c.acked
                  const stale = !lost && v < c.acked && leaderVal >= c.acked
                  const tone = lost ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200' : stale ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' : ''
                  return (
                    <td key={n.id} className={`px-2 py-0.5 text-right ${!n.up ? 'text-slate-400' : ''}`}>
                      <span className={`rounded px-1 ${tone}`}>v{v}</span>
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function Cluster({ engine }: { engine: Engine }) {
  const s = engine.state
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        {s.nodes.map((n, i) => (
          <NodeCard key={n.id} engine={engine} i={i} />
        ))}
      </div>
      <LsnTrack s={s} />
      <ClientTable s={s} />
    </div>
  )
}
