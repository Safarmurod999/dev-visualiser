import type { RouteObject } from 'react-router'
import { AppLayout } from '@/app/AppLayout'
import { CategoryPage } from '@/pages/CategoryPage'
import { HomePage } from '@/pages/HomePage'
import { LearnPage } from '@/pages/LearnPage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { VisualisationPage } from '@/pages/VisualisationPage'

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'systems', element: <CategoryPage category="system" /> },
      { path: 'code', element: <CategoryPage category="code" /> },
      { path: 'learn', element: <LearnPage /> },
      { path: 'viz/:id', element: <VisualisationPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
