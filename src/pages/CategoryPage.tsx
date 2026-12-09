import { byCategory, CATEGORY_LABELS, type VisualisationCategory } from '@/catalog/catalog'
import { VisualisationCard } from '@/pages/VisualisationCard'
import { PageHeader } from '@/ui/PageHeader'

const DESCRIPTIONS: Record<VisualisationCategory, string> = {
  system:
    'Taqsimlangan tizimlarni jonli simulyatsiya qiling: parametrlarni o‘zgartiring, nosozliklar qo‘shing va vaqtda orqaga qaytib natijani kuzating.',
  code: 'JavaScript kodini qadamma-qadam bajaring, xotira va chaqiruvlar stekini ko‘ring yoki kodni diagrammaga aylantiring.',
}

export function CategoryPage({ category }: { category: VisualisationCategory }) {
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={CATEGORY_LABELS[category]} description={DESCRIPTIONS[category]} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {byCategory(category).map((v) => (
          <VisualisationCard key={v.id} viz={v} />
        ))}
      </div>
    </div>
  )
}
