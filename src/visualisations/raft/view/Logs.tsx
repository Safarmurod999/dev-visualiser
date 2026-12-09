import { ROLE_LABEL, type RaftState } from '../model'
import { termColor } from './geometry'

const WINDOW = 22

/** Har tugun logi: katak — yozuv (term rangida va raqamida), to'liq — commit qilingan, och — hali yo'q. */
export function Logs({ s }: { s: RaftState }) {
  const maxLen = Math.max(1, ...s.nodes.map((n) => n.log.length))
  const start = Math.max(0, maxLen - WINDOW)
  const idx = Array.from({ length: Math.min(WINDOW, maxLen) }, (_, k) => start + k + 1)
  return (
    <section className="card min-w-0 overflow-x-auto p-3" aria-label="Loglar">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">Loglar</h3>
        <span className="text-[11px] text-slate-500">katakdagi raqam — term; to‘liq rang — commit qilingan; qalin chiziq — commit index</span>
      </div>
      <table className="text-[11px]">
        <thead>
          <tr className="text-slate-400">
            <th className="pr-2 text-left font-normal">indeks</th>
            {idx.map((i) => (
              <th key={i} className="w-6 text-center font-mono font-normal">
                {i % 5 === 0 || i === idx[0] ? i : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {s.nodes.map((n) => (
            <tr key={n.name} className={!n.up ? 'opacity-50' : ''}>
              <td className="whitespace-nowrap py-0.5 pr-2">
                <span className="font-mono font-semibold">{n.name}</span> <span className="text-slate-500">{n.up ? ROLE_LABEL[n.role] : 'o‘chgan'}</span>
              </td>
              {idx.map((i) => {
                const e = n.log[i - 1]
                const committed = i <= n.commitIndex
                const edge = i === n.commitIndex
                return (
                  <td key={i} className="p-[1px]">
                    <div
                      title={e ? `#${i} term ${e.term}: ${e.cmd}${committed ? ' (commit)' : ''}` : undefined}
                      className={`relative flex h-6 w-6 items-center justify-center rounded-sm font-mono text-[10px] font-semibold ${e ? '' : 'bg-slate-50 dark:bg-slate-900'}`}
                      style={
                        e
                          ? committed
                            ? { background: termColor(e.term), color: 'white' }
                            : { background: `color-mix(in srgb, ${termColor(e.term)} 18%, transparent)`, border: `1.5px solid ${termColor(e.term)}` }
                          : undefined
                      }
                    >
                      {e ? e.term : ''}
                      {edge && <span className="absolute -right-[2px] -top-1 -bottom-1 w-[3px] rounded bg-slate-800 dark:bg-white" />}
                    </div>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {start > 0 && <p className="mt-1 text-[10px] text-slate-400">Oxirgi {WINDOW} indeks ko‘rsatilgan.</p>}
    </section>
  )
}
