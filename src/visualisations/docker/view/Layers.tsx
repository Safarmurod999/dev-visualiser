import type { BuildResult, Step } from '../model'
import { mb } from './format'

const STATUS: Record<Step['status'], { label: string; cls: string }> = {
  cached: { label: 'KESH', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  built: { label: 'QURILDI', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  error: { label: 'XATO', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300' },
}

const stageTitle = (name: string) => (/^\d+$/.test(name) ? `${Number(name) + 1}-bosqich` : `Bosqich “${name}”`)


/** Bitta build qatlamlari: har bosqich alohida stek, pastda FROM. `upTo` — ko'rsatilgan qadamlar soni. */
export function Layers({ build, upTo, current, finalStage }: { build: BuildResult; upTo: number; current: number; finalStage: string }) {
  const steps = build.steps.map((s, i) => ({ s, i })).filter(({ i }) => i < upTo)
  const stages = [...new Set(build.steps.map((s) => s.stage))]
  const max = Math.max(1, ...build.steps.map((s) => s.size))
  return (
    <div className="flex flex-col gap-3">
      {stages.map((stage) => {
        const rows = steps.filter(({ s }) => s.stage === stage)
        const total = rows.reduce((a, { s }) => a + s.size, 0)
        const isFinal = stage === finalStage
        return (
          <section key={stage} className={`rounded-lg border p-2.5 ${isFinal ? 'border-sky-300 dark:border-sky-500/50' : 'border-slate-200 dark:border-slate-700'}`} aria-label={stageTitle(stage)}>
            <header className="mb-1.5 flex items-baseline gap-2 text-xs">
              <span className="font-semibold">{stages.length > 1 ? stageTitle(stage) : 'Image qatlamlari'}</span>
              {stages.length > 1 && <span className={`rounded px-1 text-[10px] ${isFinal ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{isFinal ? 'yakuniy image' : 'faqat build uchun'}</span>}
              <span className="ml-auto font-mono tabular-nums text-slate-500">{mb(total)}</span>
            </header>
            {rows.length === 0 ? (
              <p className="text-[11px] text-slate-400">Hali boshlanmadi</p>
            ) : (
              <ol className="flex flex-col-reverse gap-1">
                {rows.map(({ s, i }) => (
                  <li
                    key={i}
                    className={`grid grid-cols-[3.75rem_minmax(0,1fr)_4.5rem_3rem] items-center gap-2 rounded-md px-1.5 py-1 text-[11px] ${i === current ? 'bg-sky-50 ring-1 ring-sky-400 dark:bg-sky-500/10' : ''}`}
                    title={s.note}
                  >
                    <span className={`rounded px-1 text-center text-[10px] font-semibold ${STATUS[s.status].cls}`}>{STATUS[s.status].label}</span>
                    <span className="min-w-0">
                      <code className="block truncate font-mono">{s.text}</code>
                      {s.size > 0 && (
                        <span className="mt-0.5 block h-1 rounded-full bg-slate-100 dark:bg-slate-800">
                          <span className="block h-full rounded-full" style={{ width: `${Math.max(2, Math.sqrt(s.size / max) * 100)}%`, background: s.status === 'cached' ? 'var(--series-3)' : 'var(--series-4)' }} />
                        </span>
                      )}
                      {s.note && <span className={`mt-0.5 block truncate text-[10px] ${s.status === 'error' || s.note.includes('maxfiy') ? 'text-rose-700 dark:text-rose-400' : 'text-slate-500'}`}>{s.note}</span>}
                    </span>
                    <span className="text-right font-mono tabular-nums">{mb(s.size)}</span>
                    <span className="text-right font-mono text-slate-500 tabular-nums">{s.time > 0 ? `${s.time} s` : '—'}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )
      })}
    </div>
  )
}

export function Builds({ builds, current, upTo, onSelect }: { builds: readonly BuildResult[]; current: number; upTo: number; onSelect: (b: number) => void }) {
  const maxTime = Math.max(1, ...builds.map((b) => b.time))
  return (
    <section className="card p-4" aria-label="Build’lar">
      <h3 className="mb-2 text-sm font-semibold">Build’lar</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[11px]">
          <thead className="text-slate-500">
            <tr>
              <th className="py-1 pr-2 font-medium">#</th>
              <th className="py-1 pr-2 font-medium">O‘zgarish</th>
              <th className="py-1 pr-2 font-medium">Vaqt</th>
              <th className="py-1 pr-2 text-right font-medium">Image</th>
              <th className="py-1 pr-2 text-right font-medium">Kesh / qayta</th>
              <th className="py-1 text-right font-medium">Kontekst</th>
            </tr>
          </thead>
          <tbody>
            {builds.map((b) => {
              const visible = b.index <= upTo
              return (
                <tr
                  key={b.index}
                  className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50 ${b.index === current ? 'bg-sky-50 dark:bg-sky-500/10' : ''} ${visible ? '' : 'opacity-40'}`}
                  onClick={() => onSelect(b.index)}
                >
                  <td className="py-1 pr-2 font-mono">{b.index + 1}</td>
                  <td className="py-1 pr-2">{b.index === 0 ? 'birinchi build' : b.change === 'none' ? 'o‘zgarishsiz' : b.change === 'src' ? 'kod' : b.change === 'deps' ? 'bog‘liqliklar' : b.change === 'readme' ? 'README' : 'bazaviy image'}</td>
                  <td className="py-1 pr-2">
                    <span className="flex items-center gap-2">
                      <span className="h-1.5 w-24 rounded-full bg-slate-100 dark:bg-slate-800">
                        <span className="block h-full rounded-full" style={{ width: `${(b.time / maxTime) * 100}%`, background: b.ok ? 'var(--series-1)' : 'var(--series-8)' }} />
                      </span>
                      <span className="font-mono tabular-nums">{b.ok ? `${b.time} s` : 'xato'}</span>
                    </span>
                  </td>
                  <td className="py-1 pr-2 text-right font-mono tabular-nums">{b.ok ? mb(b.imageMb) : '—'}</td>
                  <td className="py-1 pr-2 text-right font-mono tabular-nums">
                    {b.cached} / {b.rebuilt}
                  </td>
                  <td className="py-1 text-right font-mono tabular-nums">{mb(b.contextMb)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
