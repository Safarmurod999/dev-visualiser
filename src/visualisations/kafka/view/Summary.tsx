import { useState } from 'react'
import { computeAlerts, ratePerSecond, TICK_MS, type AlertSeverity, type KafkaState } from '../model'

const SEVERITY: Record<AlertSeverity, { icon: string; label: string; cls: string }> = {
  critical: {
    icon: '⛔',
    label: 'Kritik',
    cls: 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-100',
  },
  warning: {
    icon: '⚠️',
    label: 'Ogohlantirish',
    cls: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100',
  },
  info: {
    icon: 'ℹ️',
    label: 'Ma’lumot',
    cls: 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-100',
  },
}

export function Summary({ state: s }: { state: KafkaState }) {
  const alerts = computeAlerts(s)
  const [open, setOpen] = useState<string | null>(null)

  const stats = [
    ['Yuborildi', s.totals.produced],
    ['O‘qildi', s.totals.consumed],
    ['Kirish', `${ratePerSecond(s, 'produced', 10, TICK_MS).toFixed(0)} msg/s`],
    ['Chiqish', `${ratePerSecond(s, 'consumed', 10, TICK_MS).toFixed(0)} msg/s`],
    ['Producer xatolari', s.totals.failed],
    ['Yo‘qolgan', s.totals.lost],
    ['Retention o‘chirdi', s.totals.expired],
  ] as const

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {stats.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-slate-500">{k}</dt>
            <dd className="font-mono text-lg tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex flex-wrap items-start gap-2" aria-live="polite">
        {alerts.length === 0 && <span className="text-xs text-emerald-600 dark:text-emerald-400">✓ Klaster sog‘lom</span>}
        {alerts.map((a) => {
          const sev = SEVERITY[a.severity]
          const expanded = open === a.id
          return (
            <button
              key={a.id}
              onClick={() => setOpen(expanded ? null : a.id)}
              className={`max-w-md rounded-md border px-2 py-1 text-left text-xs ${sev.cls}`}
              aria-expanded={expanded}
              title="Batafsil"
            >
              <span className="font-semibold">
                <span aria-hidden>{sev.icon}</span> <span className="sr-only">{sev.label}: </span>
                {a.title}
              </span>
              {expanded && <span className="mt-1 block font-normal opacity-90">{a.detail}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
