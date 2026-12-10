import { Link } from 'react-router'
import { byCategory, CATEGORY_LABELS, isAvailable, type VisualisationCategory } from '@/catalog/catalog'
import { LESSONS } from '@/learn/lessons'
import { LessonCard } from '@/pages/LearnPage'
import { HeroIllustration } from '@/pages/HeroIllustration'
import { VisualisationCard } from '@/pages/VisualisationCard'
import { IconArrowRight, IconGraduation, IconServer } from '@/ui/icons'
import { SectionHeader } from '@/ui/PageHeader'

const SECTIONS: { category: VisualisationCategory; to: string }[] = [
  { category: 'system', to: '/systems' },
  { category: 'code', to: '/code' },
]

function SeeAll({ to }: { to: string }) {
  return (
    <Link
      to={to}
      className="group inline-flex items-center gap-1 text-sm font-medium text-sky-700 hover:text-sky-900 dark:text-sky-400 dark:hover:text-sky-300"
    >
      Barchasi
      <IconArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
    </Link>
  )
}

export function HomePage() {
  const systems = byCategory('system').filter(isAvailable).length
  const code = byCategory('code').filter(isAvailable).length
  const planned = byCategory('system').filter((v) => !isAvailable(v)).length
  return (
    <div className="mx-auto max-w-6xl">
      <section className="relative mb-12 overflow-hidden rounded-2xl border border-slate-200/80 bg-white px-6 py-10 shadow-card sm:px-10 sm:py-12 dark:border-slate-800 dark:bg-slate-900/70 dark:shadow-none">
        {/* Bezak: nuqtali to'r va yumshoq rangli dog'lar */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 [background-image:radial-gradient(var(--color-slate-300)_1px,transparent_1px)] [background-size:20px_20px] [mask-image:linear-gradient(to_left,black,transparent_70%)] opacity-70 dark:[background-image:radial-gradient(var(--color-slate-700)_1px,transparent_1px)]"
        />
        <div aria-hidden="true" className="pointer-events-none absolute -top-24 -right-16 h-72 w-72 rounded-full bg-sky-400/25 blur-3xl dark:bg-sky-500/20" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 right-40 h-64 w-64 rounded-full bg-violet-400/20 blur-3xl dark:bg-violet-500/15" />

        <HeroIllustration className="pointer-events-none absolute top-1/2 right-6 hidden w-[380px] -translate-y-1/2 drop-shadow-sm lg:block xl:right-12 xl:w-[420px]" />
        <div className="relative max-w-xl xl:max-w-2xl">
          <span className="mb-4 inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-800 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
            Interaktiv o‘quv vositasi
          </span>
          <h1 className="mb-4 text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
            Kod va tizimlar qanday ishlashini{' '}
            <span className="bg-gradient-to-r from-sky-600 to-violet-600 bg-clip-text text-transparent dark:from-sky-400 dark:to-violet-400">
              o‘z ko‘zingiz bilan
            </span>{' '}
            ko‘ring
          </h1>
          <p className="max-w-xl text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">
            Kafka, PostgreSQL, Raft, CDN va Kubernetes kabi tizimlarni jonli simulyatsiya qiling, nosozliklarni (lag, node
            yiqilishi, kesh bo‘shashi) sinab ko‘ring va JavaScript kodini qadamma-qadam kuzating.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to="/learn" className="btn btn-primary h-10 px-4">
              <IconGraduation size={17} />
              Darslardan boshlash
            </Link>
            <Link to="/systems" className="btn h-10 px-4">
              <IconServer size={16} />
              Simulyatsiyalar
            </Link>
          </div>
          <dl className="mt-8 flex flex-wrap gap-x-8 gap-y-3 text-sm">
            {[
              [systems, 'tizim simulyatsiyasi'],
              [code, 'kod vizualizatsiyasi'],
              [LESSONS.length, 'interaktiv dars'],
            ].map(([n, label]) => (
              <div key={label} className="flex items-baseline gap-2">
                <dt className="sr-only">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">{n}</dd>
                <span className="text-slate-500 dark:text-slate-400">{label}</span>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="mb-12">
        <SectionHeader title="Darslar" action={<SeeAll to="/learn" />} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {LESSONS.slice(0, 3).map((l) => (
            <LessonCard key={l.id} lesson={l} />
          ))}
        </div>
      </section>

      {SECTIONS.map(({ category, to }) => (
        <section key={category} className="mb-12">
          <SectionHeader title={CATEGORY_LABELS[category]} action={<SeeAll to={to} />} />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {byCategory(category)
              .filter(isAvailable)
              .map((v) => (
                <VisualisationCard key={v.id} viz={v} />
              ))}
          </div>
          {category === 'system' && planned > 0 && (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              Yana {planned} ta simulyatsiya rejada: Nginx, PostgreSQL, Raft, Kubernetes va boshqalar.{' '}
              <Link to={to} className="font-medium text-sky-700 hover:text-sky-900 dark:text-sky-400 dark:hover:text-sky-300">
                Ro‘yxatni ko‘rish
              </Link>
            </p>
          )}
        </section>
      ))}
    </div>
  )
}
