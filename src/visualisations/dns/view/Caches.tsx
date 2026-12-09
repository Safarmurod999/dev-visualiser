import { cacheView, fmtTime, fmtTtl, LAYER_LABEL, remainingTtl, SOURCE_LABEL, type CacheEntry, type Layer, type Lookup } from '../model'

const LAYERS: Layer[] = ['browser', 'os', 'resolver']
const LAYER_HINT: Record<Layer, string> = {
  browser: 'Har tab uchun umumiy, TTL ko‘pi bilan 60 s',
  os: 'Stub resolver (systemd-resolved, Windows DNS Client)',
  resolver: 'Provayder yoki 1.1.1.1 / 8.8.8.8 — minglab klientlar uchun umumiy',
}
const ORDER = { A: 0, CNAME: 1, NX: 2, NS: 3 }

function Entry({ e, now }: { e: CacheEntry; now: number }) {
  const left = remainingTtl(e, now)
  const alive = left > 0
  const fresh = now - e.storedAt < 1 && now >= e.storedAt
  return (
    <li className={`rounded-md border px-2 py-1.5 text-[11px] ${fresh ? 'border-sky-400 bg-sky-50 dark:border-sky-500/60 dark:bg-sky-500/10' : 'border-slate-200 dark:border-slate-700'} ${alive ? '' : 'opacity-50'}`}>
      <div className="flex items-baseline gap-1.5">
        <span className="rounded bg-slate-100 px-1 font-mono text-[10px] font-semibold dark:bg-slate-800">{e.type}</span>
        <span className="min-w-0 flex-1 truncate font-mono" title={e.name}>
          {e.name}
        </span>
      </div>
      <div className="mt-0.5 truncate font-mono text-slate-600 dark:text-slate-300" title={e.value}>
        {e.type === 'NS' ? `→ ${e.value}` : e.value}
      </div>
      <div className="mt-1 flex items-center gap-2">
        <span className="h-1 flex-1 rounded-full bg-slate-100 dark:bg-slate-800">
          <span className="block h-full rounded-full" style={{ width: `${(left / e.ttl) * 100}%`, background: 'var(--series-1)' }} />
        </span>
        <span className={`shrink-0 font-mono text-[10px] tabular-nums ${alive ? 'text-slate-600 dark:text-slate-300' : 'text-rose-700 dark:text-rose-400'}`}>
          {alive ? `${fmtTtl(left)} / ${fmtTtl(e.ttl)}` : 'tugagan'}
        </span>
      </div>
    </li>
  )
}

/** Uch qatlam keshlari: `now` paytdagi holat, qolgan TTL bilan. */
export function Caches({ cache, now }: { cache: readonly CacheEntry[]; now: number }) {
  const view = cacheView(cache, now)
  return (
    <section className="grid grid-cols-1 gap-3 md:grid-cols-3" aria-label="Keshlar">
      {LAYERS.map((layer) => {
        const items = view.filter((e) => e.layer === layer).sort((a, b) => ORDER[a.type] - ORDER[b.type] || a.name.localeCompare(b.name))
        return (
          <div key={layer} className="card flex flex-col gap-2 p-3" role="region" aria-label={`${LAYER_LABEL[layer]} keshi`}>
            <header>
              <h3 className="text-sm font-semibold">{LAYER_LABEL[layer]} keshi</h3>
              <p className="text-[11px] text-slate-500">{LAYER_HINT[layer]}</p>
            </header>
            {items.length === 0 ? <p className="text-xs text-slate-400">Bo‘sh</p> : <ul className="flex flex-col gap-1.5">{items.map((e) => <Entry key={`${e.type}|${e.name}`} e={e} now={now} />)}</ul>}
          </div>
        )
      })}
    </section>
  )
}

export function Lookups({ lookups, now, onSeek }: { lookups: readonly Lookup[]; now: number; onSeek: (i: number) => void }) {
  const seen = lookups.map((l, i) => ({ l, i })).filter(({ l }) => l.start <= now)
  return (
    <section className="card p-4" aria-label="So‘rovlar tarixi">
      <h3 className="mb-2 text-sm font-semibold">So‘rovlar</h3>
      {seen.length === 0 ? (
        <p className="text-xs text-slate-500">Hali so‘rov yo‘q.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead className="text-slate-500">
              <tr>
                <th className="py-1 pr-2 font-medium">Vaqt</th>
                <th className="py-1 pr-2 font-medium">Nom</th>
                <th className="py-1 pr-2 font-medium">Javob</th>
                <th className="py-1 pr-2 font-medium">Kim javob berdi</th>
                <th className="py-1 pr-2 text-right font-medium">Davomiyligi</th>
                <th className="py-1 text-right font-medium">Tashqi so‘rov</th>
              </tr>
            </thead>
            <tbody>
              {seen.map(({ l, i }) => {
                const done = l.end <= now
                return (
                  <tr key={i} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50" onClick={() => onSeek(i)}>
                    <td className="py-1 pr-2 font-mono tabular-nums">{fmtTime(l.start)}</td>
                    <td className="py-1 pr-2 font-mono">{l.name}</td>
                    <td className="py-1 pr-2 font-mono">
                      {!done ? '…' : l.ips ? l.ips.join(', ') : <span className="text-rose-700 dark:text-rose-400">NXDOMAIN</span>}
                      {done && l.stale && <span className="ml-1.5 rounded bg-amber-100 px-1 text-[10px] text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">eski</span>}
                    </td>
                    <td className="py-1 pr-2">{done ? SOURCE_LABEL[l.servedBy] : '…'}</td>
                    <td className="py-1 pr-2 text-right font-mono tabular-nums">{done ? `${Math.round(l.end - l.start)} ms` : '…'}</td>
                    <td className="py-1 text-right font-mono tabular-nums">{done ? l.upstream : '…'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
