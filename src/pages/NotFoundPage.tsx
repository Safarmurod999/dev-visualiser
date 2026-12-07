import { Link } from 'react-router'

export function NotFoundPage() {
  return (
    <div className="mx-auto max-w-md py-20 text-center">
      <h1 className="mb-2 text-3xl font-bold">404</h1>
      <p className="mb-6 text-slate-600 dark:text-slate-400">Sahifa topilmadi.</p>
      <Link to="/" className="text-sky-700 hover:underline dark:text-sky-300">
        Bosh sahifaga qaytish
      </Link>
    </div>
  )
}
