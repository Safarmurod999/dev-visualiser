import { Suspense } from 'react'
import { Link, useParams } from 'react-router'
import { getVisualisation, STATUS_LABELS } from '@/catalog/catalog'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { VISUALISATION_COMPONENTS } from '@/visualisations/registry'

export function VisualisationPage() {
  const { id = '' } = useParams()
  const viz = getVisualisation(id)
  if (!viz) return <NotFoundPage />
  const Component = VISUALISATION_COMPONENTS[viz.id]

  return (
    <div className={`mx-auto ${Component ? 'max-w-7xl' : 'max-w-4xl'}`}>
      <Link
        to={viz.category === 'system' ? '/systems' : '/code'}
        className="text-sm text-sky-700 hover:underline dark:text-sky-300"
      >
        ← Orqaga
      </Link>
      <h1 className="mt-2 mb-2 text-2xl font-bold">{viz.title}</h1>
      <p className="mb-6 text-slate-600 dark:text-slate-400">{viz.summary}</p>
      {Component ? (
        <Suspense fallback={<p className="text-slate-500">Yuklanmoqda…</p>}>
          <Component key={viz.id} />
        </Suspense>
      ) : (
        <div className="flex h-80 flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 text-center text-slate-500 dark:border-slate-700">
          <p className="text-lg font-medium">{STATUS_LABELS[viz.status]}</p>
          <p className="text-sm">Bu vizualizatsiya roadmap’ning {viz.roadmapStep}-qadamida qo‘shiladi.</p>
        </div>
      )}
    </div>
  )
}
