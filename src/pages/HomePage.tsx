import { Link } from 'react-router'
import { byCategory, CATEGORY_LABELS, type VisualisationCategory } from '@/catalog/catalog'
import { VisualisationCard } from '@/pages/VisualisationCard'

const SECTIONS: { category: VisualisationCategory; to: string }[] = [
  { category: 'system', to: '/systems' },
  { category: 'code', to: '/code' },
]

export function HomePage() {
  return (
    <div className="mx-auto max-w-6xl">
      <section className="mb-10 rounded-2xl bg-gradient-to-br from-sky-600 to-violet-600 p-8 text-white shadow-lg">
        <h1 className="mb-3 text-3xl font-bold">Kod va tizimlar qanday ishlashini ko‘ring</h1>
        <p className="max-w-2xl text-sky-50">
          Dev Visualiser: Kafka kabi tizimlarni jonli simulyatsiya qilish, turli holatlarni (lag, rebalance, broker
          yiqilishi) sinab ko‘rish va kodni qadamma-qadam vizualizatsiya qilish orqali o‘rganish vositasi.
        </p>
      </section>

      {SECTIONS.map(({ category, to }) => (
        <section key={category} className="mb-10">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-xl font-semibold">{CATEGORY_LABELS[category]}</h2>
            <Link to={to} className="text-sm text-sky-700 hover:underline dark:text-sky-300">
              Barchasi →
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {byCategory(category).map((v) => (
              <VisualisationCard key={v.id} viz={v} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
