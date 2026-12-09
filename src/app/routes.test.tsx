import { fireEvent, render, screen } from '@testing-library/react'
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

describe('queue demo page', () => {
  it('renders the player and steps the simulation', async () => {
    const { findByRole, getByTitle, getByText } = renderAt('/viz/queue-demo')
    const play = await findByRole('button', { name: 'Ijro' })
    expect(play).toBeInTheDocument()
    getByTitle('Bir qadam oldinga').click()
    expect(await screen.findByText('1 / 1 tick')).toBeInTheDocument()
    expect(getByText('Parametrlar')).toBeInTheDocument()
  })
})

describe('kafka page', () => {
  it('renders the cluster summary and inspector', async () => {
    renderAt('/viz/kafka')
    expect(await screen.findByText('Klaster sog‘lom', { exact: false })).toBeInTheDocument()
    expect(screen.getByText('Inspector')).toBeInTheDocument()
  })
})

describe('js stepper page', () => {
  it('runs the default sample and steps through it', async () => {
    renderAt('/viz/js-stepper')
    expect(await screen.findByLabelText('Namuna')).toBeInTheDocument()
    expect(screen.getAllByText('Call stack', { exact: false }).length).toBeGreaterThan(0)
    screen.getByTitle('Bir qadam oldinga').click()
    expect(await screen.findByText(/^1 \/ \d+ qadam$/)).toBeInTheDocument()
  })
})

describe('code graph page', () => {
  it('renders the flowchart, function chips and the call graph tab', async () => {
    renderAt('/viz/code-graph')
    const select = await screen.findByLabelText('Namuna')
    fireEvent.change(select, { target: { value: 'binary-search' } })
    expect(await screen.findByRole('button', { name: 'ƒ binarySearch' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Call graph' }))
    expect(screen.getByRole('tab', { name: 'Call graph' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText(/O‘rnatilgan funksiyalarni/)).toBeInTheDocument()
  })
})

describe('step 9 pages', () => {
  it('event loop runs the default sample to the end', async () => {
    renderAt('/viz/event-loop')
    expect(await screen.findByLabelText('Namuna')).toBeInTheDocument()
    expect(screen.getByText('Microtask navbati')).toBeInTheDocument()
    fireEvent.click(screen.getByTitle('Bir qadam oldinga'))
    expect(await screen.findByText(/^1 \/ \d+ qadam$/)).toBeInTheDocument()
  })

  it('rabbitmq renders scenarios and controls', async () => {
    renderAt('/viz/rabbitmq')
    expect(await screen.findByRole('button', { name: /Topic: naqsh/ })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Turi' })).toHaveValue('direct')
    fireEvent.click(screen.getByRole('button', { name: /Topic: naqsh/ }))
    expect(screen.getByRole('combobox', { name: 'Turi' })).toHaveValue('topic')
  })

  it('redis renders the keyspace and charts', async () => {
    renderAt('/viz/redis')
    expect(await screen.findByRole('img', { name: 'Kesh holati' })).toBeInTheDocument()
    expect(screen.getByText('maxmemory-policy')).toBeInTheDocument()
  })
})
