import { useMemo } from 'react'
import { Panel, Slider } from '@/ui/controls'
import { HTTP_LABEL, LIMITS, simulate, TLS_LABEL, type HttpConfig, type HttpVersion, type TlsMode } from '../model'

const TLS_MODES: TlsMode[] = ['none', 'tls12', 'tls13']
const VERSIONS: HttpVersion[] = ['h1', 'h2']
const fmt = (v: number) => (v >= 1000 ? `${Number((v / 1000).toFixed(2))} s` : `${Math.round(v)} ms`)

export function HttpControls({ config, onChange }: { config: HttpConfig; onChange: (patch: Partial<HttpConfig>) => void }) {
  const c = config
  return (
    <div className="flex flex-col gap-3">
      <Panel title="Protokol">
        <div className="segmented" role="radiogroup" aria-label="HTTP versiyasi">
          {VERSIONS.map((v) => (
            <button key={v} role="radio" aria-checked={c.http === v} onClick={() => onChange({ http: v })}>
              {HTTP_LABEL[v]}
            </button>
          ))}
        </div>
        <div className="segmented" role="radiogroup" aria-label="TLS">
          {TLS_MODES.map((m) => (
            <button key={m} role="radio" aria-checked={c.tls === m} onClick={() => onChange({ tls: m })}>
              {TLS_LABEL[m]}
            </button>
          ))}
        </div>
        {c.http === 'h1' ? (
          <>
            <Slider label="Parallel ulanishlar" value={c.maxConns} min={LIMITS.maxConns[0]} max={LIMITS.maxConns[1]} onCommit={(v) => onChange({ maxConns: v })} />
            <label className="flex items-center gap-2 text-xs" title="O‘chiq bo‘lsa har javobdan keyin server ulanishni yopadi (Connection: close)">
              <input type="checkbox" checked={c.keepAlive} onChange={(e) => onChange({ keepAlive: e.target.checked })} />
              Keep-alive
            </label>
          </>
        ) : (
          <p className="text-[11px] leading-snug text-slate-500">HTTP/2: bitta TCP ulanish, so‘rovlar oqimlar (stream) sifatida bir vaqtda yuboriladi.</p>
        )}
      </Panel>

      <Panel title="Tarmoq">
        <Slider label="RTT" value={c.rttMs} min={LIMITS.rttMs[0]} max={LIMITS.rttMs[1]} step={10} unit="ms" onCommit={(v) => onChange({ rttMs: v })} />
        <Slider label="Tezlik" value={c.bandwidthMbps} min={LIMITS.bandwidthMbps[0]} max={LIMITS.bandwidthMbps[1]} unit="Mbit/s" onCommit={(v) => onChange({ bandwidthMbps: v })} />
        <Slider label="Paket yo‘qolishi" value={c.lossPct} min={LIMITS.lossPct[0]} max={LIMITS.lossPct[1]} format={(v) => `${v}%`} onCommit={(v) => onChange({ lossPct: v })} />
        {c.lossPct > 0 && (
          <button className="btn btn-xs self-start" onClick={() => onChange({ seed: (c.seed % 9999) + 1 })} title="Boshqa paketlar yo‘qolsin">
            Boshqa tasodif (seed {c.seed})
          </button>
        )}
      </Panel>

      <Panel title="Sahifa">
        <Slider label="HTML hajmi" value={c.htmlKb} min={LIMITS.htmlKb[0]} max={LIMITS.htmlKb[1]} unit="KB" onCommit={(v) => onChange({ htmlKb: v })} />
        <Slider label="Resurslar soni" value={c.resources} min={LIMITS.resources[0]} max={LIMITS.resources[1]} onCommit={(v) => onChange({ resources: v })} />
        <Slider label="Resurs hajmi" value={c.resourceKb} min={LIMITS.resourceKb[0]} max={LIMITS.resourceKb[1]} unit="KB" onCommit={(v) => onChange({ resourceKb: v })} />
        <Slider label="Server ishlov berishi" value={c.serverMs} min={LIMITS.serverMs[0]} max={LIMITS.serverMs[1]} step={5} unit="ms" onCommit={(v) => onChange({ serverMs: v })} />
      </Panel>
    </div>
  )
}

interface Variant {
  label: string
  patch: Partial<HttpConfig>
}

function variantsFor(c: HttpConfig): Variant[] {
  const out: Variant[] = [{ label: 'Joriy sozlama', patch: {} }]
  out.push(c.http === 'h1' ? { label: 'HTTP/2', patch: { http: 'h2' } } : { label: 'HTTP/1.1, 6 ulanish', patch: { http: 'h1', maxConns: 6, keepAlive: true } })
  for (const m of TLS_MODES) if (m !== c.tls) out.push({ label: TLS_LABEL[m], patch: { tls: m } })
  if (c.http === 'h1') out.push(c.keepAlive ? { label: 'Keep-alive o‘chiq', patch: { keepAlive: false } } : { label: 'Keep-alive yoqilgan', patch: { keepAlive: true } })
  if (c.lossPct > 0) out.push({ label: 'Yo‘qotishsiz', patch: { lossPct: 0 } })
  out.push({ label: `RTT ${Math.max(LIMITS.rttMs[0], Math.round(c.rttMs / 2))} ms`, patch: { rttMs: Math.max(LIMITS.rttMs[0], Math.round(c.rttMs / 2)) } })
  out.push({ label: `Tezlik ×2`, patch: { bandwidthMbps: Math.min(LIMITS.bandwidthMbps[1], c.bandwidthMbps * 2) } })
  return out
}

/** Xuddi shu sahifa boshqa sozlamada qancha vaqt olishi: har variant to'liq qayta simulyatsiya qilinadi. */
export function ComparePanel({ config, onOpen }: { config: HttpConfig; onOpen: (patch: Partial<HttpConfig>) => void }) {
  const rows = useMemo(() => variantsFor(config).map((v) => ({ ...v, total: simulate({ ...config, ...v.patch }).total })), [config])
  const max = Math.max(...rows.map((r) => r.total), 1)
  const base = rows[0].total
  return (
    <Panel title="Taqqoslash">
      <p className="text-[11px] leading-snug text-slate-500">Xuddi shu sahifa, bitta sozlama o‘zgartirilgan. Bosing — o‘sha variant ochiladi.</p>
      <ul className="flex flex-col gap-1.5">
        {rows.map((r, i) => {
          const diff = r.total - base
          return (
            <li key={r.label}>
              <button
                className="w-full rounded-md px-1.5 py-1 text-left hover:bg-slate-100 disabled:cursor-default disabled:hover:bg-transparent dark:hover:bg-slate-800"
                disabled={i === 0}
                onClick={() => onOpen(r.patch)}
              >
                <span className="flex items-baseline justify-between gap-2 text-[11px]">
                  <span className={i === 0 ? 'font-semibold' : 'text-slate-700 dark:text-slate-200'}>{r.label}</span>
                  <span className="font-mono tabular-nums">
                    {fmt(r.total)}
                    {i > 0 && Math.abs(diff) >= 1 && (
                      <span className={`ml-1 ${diff < 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                        {diff < 0 ? '−' : '+'}
                        {fmt(Math.abs(diff))}
                      </span>
                    )}
                  </span>
                </span>
                <span className="mt-1 block h-1.5 rounded-full bg-slate-100 dark:bg-slate-800">
                  <span className="block h-full rounded-full" style={{ width: `${(r.total / max) * 100}%`, background: i === 0 ? 'var(--series-1)' : 'var(--chart-text)', opacity: i === 0 ? 1 : 0.45 }} />
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}
