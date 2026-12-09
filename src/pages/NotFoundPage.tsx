import { Link } from 'react-router'
import { IconArrowLeft } from '@/ui/icons'

export function NotFoundPage() {
  return (
    <div className="mx-auto max-w-md py-24 text-center">
      <p className="mb-3 font-mono text-sm font-medium text-sky-600 dark:text-sky-400">404</p>
      <h1 className="mb-2 text-3xl font-semibold tracking-tight">Sahifa topilmadi</h1>
      <p className="mb-8 text-slate-600 dark:text-slate-400">Bu manzil mavjud emas yoki ko‘chirilgan.</p>
      <Link to="/" className="btn btn-primary">
        <IconArrowLeft size={15} />
        Bosh sahifaga qaytish
      </Link>
    </div>
  )
}
