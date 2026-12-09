import { byCategory, bySection, CATEGORY_LABELS, isAvailable, SECTION_LABELS, type VisualisationCategory } from '@/catalog/catalog'
import { VisualisationCard } from '@/pages/VisualisationCard'
import { PageHeader, SectionHeader } from '@/ui/PageHeader'

const DESCRIPTIONS: Record<VisualisationCategory, string> = {
  system:
    'Taqsimlangan tizimlarni jonli simulyatsiya qiling: parametrlarni o‘zgartiring, nosozliklar qo‘shing va vaqtda orqaga qaytib natijani kuzating.',
  code: 'JavaScript kodini qadamma-qadam bajaring, xotira va chaqiruvlar stekini ko‘ring yoki kodni diagrammaga aylantiring.',
}

function Grid({ items }: { items: ReturnType<typeof byCategory> }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((v) => (
        <VisualisationCard key={v.id} viz={v} />
      ))}
    </div>
  )
}

export function CategoryPage({ category }: { category: VisualisationCategory }) {
  const items = byCategory(category)
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={CATEGORY_LABELS[category]} description={DESCRIPTIONS[category]} />
      {category === 'system' ? (
        bySection(items).map(({ section, items: group }) => {
          const ready = group.filter(isAvailable).length
          return (
            <section key={section} className="mb-10" aria-labelledby={`section-${section}`}>
              <SectionHeader
                title={<span id={`section-${section}`}>{SECTION_LABELS[section]}</span>}
                action={
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {ready}/{group.length} tayyor
                  </span>
                }
              />
              {/* Tayyorlari oldin, rejadagilar keyin (roadmap tartibida) */}
              <Grid items={[...group].sort((a, b) => Number(isAvailable(b)) - Number(isAvailable(a)) || a.roadmapStep - b.roadmapStep)} />
            </section>
          )
        })
      ) : (
        <Grid items={items} />
      )}
    </div>
  )
}
