import { Link } from 'react-router'
import { STATUS_LABELS, type VisualisationMeta } from '@/catalog/catalog'
import { IconArrowRight, IconCode, IconServer } from '@/ui/icons'

const STATUS_STYLES: Record<VisualisationMeta['status'], string> = {
  available: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20',
  'in-progress': 'bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20',
  planned: 'bg-slate-50 text-slate-600 ring-slate-500/20 dark:bg-slate-500/10 dark:text-slate-300 dark:ring-slate-400/20',
}

export function VisualisationCard({ viz }: { viz: VisualisationMeta }) {
  const Icon = viz.category === 'system' ? IconServer : IconCode
  return (
    <Link
      to={`/viz/${viz.id}`}
      className={`card group flex flex-col p-5 transition hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md dark:hover:border-sky-500/40 dark:hover:bg-slate-900 ${
        viz.status === 'planned' ? 'border-dashed bg-slate-50/60 shadow-none dark:bg-slate-900/30' : ''
      }`}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${
            viz.category === 'system'
              ? 'bg-sky-50 text-sky-600 ring-sky-600/15 dark:bg-sky-500/10 dark:text-sky-400 dark:ring-sky-400/20'
              : 'bg-violet-50 text-violet-600 ring-violet-600/15 dark:bg-violet-500/10 dark:text-violet-400 dark:ring-violet-400/20'
          }`}
        >
          <Icon size={18} />
        </span>
        {viz.status !== 'available' && (
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLES[viz.status]}`}>
            {STATUS_LABELS[viz.status]}
          </span>
        )}
      </div>
      <h3 className="mb-1.5 flex items-center gap-1.5 font-semibold tracking-tight group-hover:text-sky-700 dark:group-hover:text-sky-300">
        {viz.title}
        <IconArrowRight size={14} className="-translate-x-1 opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100" />
      </h3>
      <p className="mb-4 flex-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{viz.summary}</p>
      <div className="flex flex-wrap gap-1.5">
        {viz.tags.map((t) => (
          <span
            key={t}
            className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400"
          >
            {t}
          </span>
        ))}
      </div>
    </Link>
  )
}
