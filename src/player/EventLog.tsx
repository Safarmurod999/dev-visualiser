import type { LogEntry } from '@/engine'

const LEVEL: Record<LogEntry['level'], string> = {
  info: 'text-slate-600 dark:text-slate-300',
  warn: 'text-amber-600 dark:text-amber-400',
  error: 'text-rose-600 dark:text-rose-400',
}

export function EventLog({ entries, limit = 50 }: { entries: readonly LogEntry[]; limit?: number }) {
  const shown = entries.slice(-limit).reverse()
  return (
    <div className="h-64 overflow-auto rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs dark:border-slate-800 dark:bg-slate-900">
      {shown.length === 0 && <p className="text-slate-400">Hali hodisa yo‘q</p>}
      {shown.map((e) => (
        <div key={e.id} className={`flex gap-2 ${LEVEL[e.level]}`}>
          <span className="w-12 shrink-0 text-right text-slate-400">{e.tick}</span>
          <span>{e.message}</span>
        </div>
      ))}
    </div>
  )
}
