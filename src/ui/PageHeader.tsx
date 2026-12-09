import type { ReactNode } from 'react'

/** Sahifalar uchun yagona sarlavha bloki: kichik yorliq, sarlavha, izoh va amallar. */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className = 'mb-8',
}: {
  eyebrow?: ReactNode
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <header className={`flex flex-wrap items-end gap-x-6 gap-y-3 ${className}`}>
      <div className="min-w-[min(100%,22rem)] flex-1">
        {eyebrow && <div className="mb-2 flex items-center gap-2 text-sm">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px] dark:text-white">{title}</h1>
        {description && <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}

export function SectionHeader({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-4">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {action}
    </div>
  )
}
