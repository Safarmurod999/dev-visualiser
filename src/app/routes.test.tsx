import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { routes } from '@/app/routes'
import { useLearnStore } from '@/learn/learnStore'
import { encodeShare } from '@/share/codec'

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  return render(<RouterProvider router={router} />)
}

describe('routes', () => {
  it('renders the home page with catalog cards', () => {
    renderAt('/')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Kod va tizimlar')
    expect(screen.getByRole('heading', { name: 'Apache Kafka' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Darslar' })).toBeInTheDocument()
  })

  it('renders a visualisation placeholder', () => {
    renderAt('/viz/kafka')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Apache Kafka')
  })

  it('groups systems into sections and shows planned simulations', () => {
    renderAt('/systems')
    expect(screen.getByRole('heading', { name: 'Tarmoq' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Infratuzilma' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Nginx / load balancer' })).toBeInTheDocument()
  })

  it('shows every system simulation on the home page once nothing is planned', () => {
    renderAt('/')
    expect(screen.getByRole('heading', { name: 'Kubernetes' })).toBeInTheDocument()
    expect(screen.queryByText(/ta simulyatsiya rejada/)).not.toBeInTheDocument()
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
    fireEvent.click(await screen.findByRole('combobox', { name: 'Namuna' }))
    fireEvent.click(screen.getByRole('option', { name: 'Ikkilik qidiruv (while, return)' }))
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
    expect(screen.getByRole('combobox', { name: 'Turi' })).toHaveAttribute('data-value', 'direct')
    fireEvent.click(screen.getByRole('button', { name: /Topic: naqsh/ }))
    expect(screen.getByRole('combobox', { name: 'Turi' })).toHaveAttribute('data-value', 'topic')
  })

  it('redis renders the keyspace and charts', async () => {
    renderAt('/viz/redis')
    expect(await screen.findByRole('img', { name: 'Kesh holati' })).toBeInTheDocument()
    expect(screen.getByText('maxmemory-policy')).toBeInTheDocument()
  })

  it('load balancer renders controls and switches the algorithm', async () => {
    renderAt('/viz/load-balancer')
    const algo = await screen.findByRole('combobox', { name: 'Algoritm' })
    expect(algo).toHaveAttribute('data-value', 'round-robin')
    fireEvent.click(screen.getByRole('button', { name: 'ip_hash va issiq klient' }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Algoritm' })).toHaveAttribute('data-value', 'ip-hash'))
    expect(screen.getByText('Taqsimot')).toBeInTheDocument()
  })

  it('resilience renders the breaker diagram and policy controls', async () => {
    renderAt('/viz/resilience')
    expect(await screen.findByText('Circuit breaker: B→C')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Circuit breaker C ni himoya qiladi' }))
    await waitFor(() => expect(screen.getByRole('slider', { name: 'Xato chegarasi' })).toBeInTheDocument())
  })

  it('rate limiter renders lanes and switches scenarios', async () => {
    renderAt('/viz/rate-limiter')
    expect(await screen.findByRole('region', { name: '1-yo‘lak: Fixed window' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Taqsimlangan limit: lokal hisoblagich' }))
    await waitFor(() => expect(screen.getByText('Hisoblagich')).toBeInTheDocument())
  })

  it('postgres-tx renders the sequence and switches isolation', async () => {
    renderAt('/viz/postgres-tx')
    expect(await screen.findByRole('region', { name: 'Ketma-ketlik diagrammasi' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Serializable' }))
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Serializable' })).toHaveAttribute('aria-checked', 'true'))
    fireEvent.click(screen.getByRole('button', { name: '2-qadamni yuqoriga' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Asl tartib' })).toBeInTheDocument())
  })

  it('btree renders the tree and inserts a key', async () => {
    renderAt('/viz/btree')
    expect(await screen.findByRole('region', { name: 'B-tree' })).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: 'Kalit' }), { target: { value: '7' } })
    fireEvent.click(screen.getByRole('button', { name: 'Qo‘shish' }))
    await waitFor(() => expect(screen.getAllByText('INSERT 7').length).toBeGreaterThan(0))
    expect(screen.getByRole('region', { name: 'Seq scan va index scan' })).toBeInTheDocument()
  })

  it('replication renders the cluster and switches commit mode', async () => {
    renderAt('/viz/replication')
    expect(await screen.findByText('WAL pozitsiyalari (LSN)')).toBeInTheDocument()
    expect(screen.getAllByText('LIDER').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('radio', { name: 'Kvorum' }))
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Kvorum' })).toHaveAttribute('aria-checked', 'true'))
    expect(screen.getByRole('slider', { name: 'Kvorum (ANY k)' })).toBeInTheDocument()
  })

  it('sharding renders the ring and adds a node', async () => {
    renderAt('/viz/sharding')
    expect(await screen.findByRole('figure', { name: 'Hash halqasi' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Tugun qo‘shish' }))
    await waitFor(() => expect(screen.getAllByText(/E qo‘shildi/).length).toBeGreaterThan(0))
    fireEvent.click(screen.getByRole('radio', { name: 'Diapazon (range)' }))
    await waitFor(() => expect(screen.getByRole('figure', { name: 'ID diapazonlari' })).toBeInTheDocument())
  })

  it('raft renders the cluster and the logs', async () => {
    renderAt('/viz/raft')
    expect(await screen.findByRole('figure', { name: 'Raft klasteri' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Loglar' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'S2' }))
    await waitFor(() => expect(screen.getByRole('tab', { name: 'S2' })).toHaveAttribute('aria-selected', 'true'))
  })

  it('http renders the packets and the waterfall', async () => {
    renderAt('/viz/http')
    expect(await screen.findByRole('region', { name: 'Waterfall' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Brauzer va server orasidagi paketlar' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'HTTP/2' }))
    await waitFor(() => expect(screen.getByRole('radio', { name: 'HTTP/2' })).toHaveAttribute('aria-checked', 'true'))
    expect(screen.getByText('/index.html')).toBeInTheDocument()
  })

  it('dns renders the chain and the caches', async () => {
    renderAt('/viz/dns')
    expect(await screen.findByRole('region', { name: 'Resolver keshi' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'DNS so‘rovlari zanjiri' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Qo‘shish' }))
    await waitFor(() => expect(screen.getByRole('region', { name: 'So‘rovlar tarixi' })).toHaveTextContent('www.example.uz'))
  })

  it('cdn renders the regions and toggles the shield', async () => {
    renderAt('/viz/cdn')
    expect(await screen.findByRole('figure', { name: 'CDN sxemasi' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Toshkent edge' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Origin shield' }))
    await waitFor(() => expect(screen.getByRole('group', { name: 'Origin shield' })).toBeInTheDocument())
  })

  it('docker renders the Dockerfile and the layer stack', async () => {
    renderAt('/viz/docker')
    expect(await screen.findByRole('region', { name: 'Qatlamlar' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Dockerfile' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Build qo‘shish' }))
    await waitFor(() => expect(screen.getByRole('region', { name: 'Build’lar' })).toHaveTextContent('2'))
  })

  it('links to related visualisations', async () => {
    renderAt('/viz/dns')
    const related = await screen.findByRole('region', { name: 'Bog‘liq mavzular' })
    expect(within(related).getByRole('link', { name: /CDN/ })).toHaveAttribute('href', '/viz/cdn')
  })

  it('kubernetes renders the nodes and opens pod details', async () => {
    renderAt('/viz/kubernetes')
    expect(await screen.findByRole('figure', { name: 'Klaster' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'node-1' })).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: /v1-1/ })[0])
    await waitFor(() => expect(screen.getByRole('region', { name: 'Pod tafsiloti' })).toHaveTextContent('node-1'))
  })
})

describe('learning and sharing', () => {
  afterEach(() => {
    window.location.hash = ''
    useLearnStore.setState({ answers: {}, completed: {} })
  })

  it('lists learning paths and lessons on /learn', () => {
    useLearnStore.setState({ completed: { 'docker-layers': true } })
    renderAt('/learn')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Darslar')
    const infra = screen.getByRole('region', { name: 'Yo‘l: Infra' })
    expect(infra).toHaveTextContent('1/2 dars')
    expect(within(infra).getByRole('link', { name: /Davom ettirish/ })).toHaveAttribute('href', '/viz/kubernetes?lesson=kubernetes-basics')
    expect(screen.getAllByText('Kafka asoslari: partition, consumer group va lag').length).toBeGreaterThan(0)
  })

  it('runs a lesson: loads step state, answers a quiz and moves on', async () => {
    renderAt('/viz/rabbitmq?lesson=rabbitmq-routing')
    expect(await screen.findByRole('region', { name: 'Dars' })).toBeInTheDocument()
    // 1-qadam "direct" ssenariysini yuklaydi
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Direct exchange: kalit bo‘yicha yo‘naltirish' })).toHaveAttribute('aria-pressed', 'true'),
    )
    fireEvent.click(screen.getByRole('radio', { name: /Unroutable/ }))
    expect(await screen.findByText('To‘g‘ri!')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Keyingi →' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Fanout: hammaga tarqatish (pub/sub)' })).toHaveAttribute('aria-pressed', 'true'),
    )
    expect(screen.getByText('Savollar: 1/3 · 2/5 qadam')).toBeInTheDocument()
  })

  it('restores shared code and position from the #s= link', async () => {
    const code = 'let x = 1\nx = x + 41\nconsole.log(x)\n'
    window.location.hash = `#s=${await encodeShare('js-stepper', { code, t: 2 })}`
    renderAt('/viz/js-stepper')
    expect(await screen.findByText('Ulashilgan holat yuklandi.')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Namuna' })).toHaveTextContent('Ulashilgan kod')
    expect(screen.getByText(/^2 \/ \d+ qadam$/)).toBeInTheDocument()
  })

  it('reports a link for another visualisation', async () => {
    window.location.hash = `#s=${await encodeShare('redis', { sc: 'hot-key' })}`
    renderAt('/viz/kafka')
    expect(await screen.findByRole('alert')).toHaveTextContent('boshqa vizualizatsiyaga')
  })
})
