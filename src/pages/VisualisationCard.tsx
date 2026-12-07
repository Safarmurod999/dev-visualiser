import { Link } from 'react-router'
import { STATUS_LABELS, type VisualisationMeta } from '@/catalog/catalog'

const STATUS_STYLES: Record<VisualisationMeta['status'], string> = {
  available: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  'in-progress': 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  planned: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
}

export function VisualisationCard({ viz }: { viz: VisualisationMeta }) {
  return (
    <Link
      to={`/viz/${viz.id}`}
      className="group flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-sky-700"
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <h3 className="font-semibold group-hover:text-sky-700 dark:group-hover:text-sky-300">{viz.title}</h3>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[viz.status]}`}>
          {STATUS_LABELS[viz.status]}
        </span>
      </div>
      <p className="mb-4 flex-1 text-sm text-slate-600 dark:text-slate-400">{viz.summary}</p>
      <div className="flex flex-wrap gap-1">
        {viz.tags.map((t) => (
          <span key={t} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
            {t}
          </span>
        ))}
      </div>
    </Link>
  )
}
