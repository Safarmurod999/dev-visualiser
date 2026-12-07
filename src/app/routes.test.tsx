import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { routes } from '@/app/routes'

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  return render(<RouterProvider router={router} />)
}

describe('routes', () => {
  it('renders the home page with catalog cards', () => {
    renderAt('/')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Kod va tizimlar')
    expect(screen.getByText('Apache Kafka')).toBeInTheDocument()
  })

  it('renders a visualisation placeholder', () => {
    renderAt('/viz/kafka')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Apache Kafka')
  })

  it('renders 404 for unknown visualisation', () => {
    renderAt('/viz/unknown')
    expect(screen.getByText('404')).toBeInTheDocument()
  })
})
