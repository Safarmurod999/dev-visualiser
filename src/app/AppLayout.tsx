import { useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useUiStore } from '@/store/uiStore'
import { IconBook, IconCode, IconHome, IconMenu, IconMoon, IconServer, IconSun } from '@/ui/icons'

const NAV = [
  { to: '/', label: 'Bosh sahifa', end: true, Icon: IconHome },
  { to: '/systems', label: 'Tizim simulyatsiyalari', end: false, Icon: IconServer },
  { to: '/code', label: 'Kod vizualizatsiyasi', end: false, Icon: IconCode },
  { to: '/learn', label: 'Darslar', end: false, Icon: IconBook },
]

export function AppLayout() {
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const sidebarOpen = useUiStore((s) => s.sidebarOpen)
  const setSidebarOpen = useUiStore((s) => s.setSidebarOpen)
  const location = useLocation()
  const dark = theme === 'dark'

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])

  useEffect(() => {
    setSidebarOpen(false)
  }, [location.pathname, setSidebarOpen])

  return (
    <div className="flex h-full">
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-64 flex-col border-r border-slate-200/80 bg-white px-3 py-4 transition-transform md:static md:translate-x-0 dark:border-slate-800 dark:bg-slate-900/60 ${
          sidebarOpen ? 'translate-x-0 shadow-pop' : '-translate-x-full'
        }`}
      >
        <NavLink to="/" className="mb-6 flex items-center gap-2.5 rounded-lg px-2 py-1">
          <img src="/favicon.svg" alt="" className="h-8 w-8 rounded-lg shadow-xs" />
          <span className="flex flex-col leading-tight">
            <span className="text-[15px] font-semibold tracking-tight">Dev Visualiser</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Kod va tizimlarni ko‘ring</span>
          </span>
        </NavLink>
        <p className="eyebrow mb-2 px-3">Bo‘limlar</p>
        <nav aria-label="Asosiy navigatsiya" className="flex flex-col gap-0.5">
          {NAV.map(({ to, label, end, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-sky-50 text-sky-800 dark:bg-sky-500/10 dark:text-sky-200'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    size={17}
                    className={
                      isActive
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-slate-400 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300'
                    }
                  />
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
          Ilova oflayn ham ishlaydi. Holatni <span className="font-medium text-slate-700 dark:text-slate-200">Ulashish</span>{' '}
          tugmasi bilan havola qilib yuboring.
        </div>
      </aside>

      {sidebarOpen && (
        <button
          aria-label="Menyuni yopish"
          className="fixed inset-0 z-20 animate-fade-in bg-slate-950/40 backdrop-blur-[2px] md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b border-slate-200/80 bg-white/75 px-4 backdrop-blur-md md:px-6 dark:border-slate-800 dark:bg-slate-950/70">
          <button className="btn btn-ghost btn-icon md:hidden" aria-label="Menyuni ochish" onClick={() => setSidebarOpen(true)}>
            <IconMenu size={18} />
          </button>
          <div className="flex-1" />
          <button
            onClick={toggleTheme}
            className="btn btn-ghost gap-2 text-slate-600 dark:text-slate-300"
            aria-label={dark ? 'Yorug‘ rejimga o‘tish' : 'Qorong‘i rejimga o‘tish'}
            title={dark ? 'Yorug‘ rejim' : 'Qorong‘i rejim'}
          >
            {dark ? <IconSun size={17} /> : <IconMoon size={17} />}
            <span className="hidden sm:inline">{dark ? 'Yorug‘ rejim' : 'Qorong‘i rejim'}</span>
          </button>
        </header>
        <main className="flex-1 overflow-auto px-4 py-6 md:px-8 md:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
