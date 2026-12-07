import { idleConsumers, offlinePartitions, ratePerSecond, TICK_MS, totalLag, underReplicatedPartitions, type KafkaState } from '../model'

export function Summary({ state: s }: { state: KafkaState }) {
  const alerts: { tone: 'bad' | 'warn'; text: string }[] = []
  const offline = offlinePartitions(s)
  if (offline.length) alerts.push({ tone: 'bad', text: `Offline partition’lar: ${offline.join(', ')}` })
  const under = underReplicatedPartitions(s)
  if (under.length) alerts.push({ tone: 'warn', text: `Under-replicated: ${under.length} ta partition` })
  for (const g of Object.values(s.groups)) {
    if (g.phase === 'Rebalancing') alerts.push({ tone: 'warn', text: `${g.config.id}: rebalance ketmoqda` })
    const idle = idleConsumers(g)
    if (idle.length) alerts.push({ tone: 'warn', text: `${g.config.id}: ${idle.length} ta bo‘sh consumer` })
    const lag = totalLag(s, g)
    if (lag > 500) alerts.push({ tone: 'bad', text: `${g.config.id}: lag kritik (${lag})` })
  }
  for (const p of Object.values(s.producers)) if (p.blocked) alerts.push({ tone: 'bad', text: `${p.config.id} bloklangan` })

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
      <div className="mt-3 flex flex-wrap gap-2" aria-live="polite">
        {alerts.length === 0 && <span className="text-xs text-emerald-600 dark:text-emerald-400">✓ Klaster sog‘lom</span>}
        {alerts.map((a) => (
          <span
            key={a.text}
            className={`rounded-md px-2 py-1 text-xs font-medium ${
              a.tone === 'bad'
                ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
            }`}
          >
            {a.text}
          </span>
        ))}
      </div>
    </div>
  )
}
