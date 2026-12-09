import { useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useUiStore } from '@/store/uiStore'

const NAV = [
  { to: '/', label: 'Bosh sahifa', end: true },
  { to: '/systems', label: 'Tizim simulyatsiyalari', end: false },
  { to: '/code', label: 'Kod vizualizatsiyasi', end: false },
  { to: '/learn', label: 'Darslar', end: false },
]

export function AppLayout() {
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const sidebarOpen = useUiStore((s) => s.sidebarOpen)
  const setSidebarOpen = useUiStore((s) => s.setSidebarOpen)
  const location = useLocation()

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
  }, [theme])

  useEffect(() => {
    setSidebarOpen(false)
  }, [location.pathname, setSidebarOpen])

  return (
    <div className="flex h-full">
      <aside
        className={`fixed inset-y-0 left-0 z-20 w-64 border-r border-slate-200 bg-white p-4 transition-transform md:static md:translate-x-0 dark:border-slate-800 dark:bg-slate-900 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <NavLink to="/" className="mb-6 flex items-center gap-2 px-2 text-lg font-semibold">
          <img src="/favicon.svg" alt="" className="h-7 w-7" />
          Dev Visualiser
        </NavLink>
        <nav aria-label="Asosiy navigatsiya" className="flex flex-col gap-1">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>

      {sidebarOpen && (
        <button
          aria-label="Menyuni yopish"
          className="fixed inset-0 z-10 bg-slate-900/40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-slate-200 bg-white/80 px-4 backdrop-blur dark:border-slate-800 dark:bg-slate-900/80">
          <button
            className="rounded-md px-2 py-1 text-sm md:hidden"
            aria-label="Menyuni ochish"
            onClick={() => setSidebarOpen(true)}
          >
            ☰
          </button>
          <div className="flex-1" />
          <button
            onClick={toggleTheme}
            className="rounded-md border border-slate-200 px-3 py-1 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? 'Yorug‘ rejim' : 'Qorong‘i rejim'}
          </button>
        </header>
        <main className="flex-1 overflow-auto p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
