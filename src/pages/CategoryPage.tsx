import { byCategory, CATEGORY_LABELS, type VisualisationCategory } from '@/catalog/catalog'
import { VisualisationCard } from '@/pages/VisualisationCard'

export function CategoryPage({ category }: { category: VisualisationCategory }) {
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="mb-6 text-2xl font-bold">{CATEGORY_LABELS[category]}</h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {byCategory(category).map((v) => (
          <VisualisationCard key={v.id} viz={v} />
        ))}
      </div>
    </div>
  )
}
