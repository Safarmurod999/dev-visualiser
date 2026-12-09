import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SimulationEngine } from '@/engine'
import { DEFAULT_KAFKA_CONFIG, kafkaModel } from '../model'
import { getKafkaScenario, parseKafkaScenario, snapshotScenario } from '../scenarios'
import { ChaosPanel } from './ChaosPanel'
import { NarrativeBanner } from '@/player/NarrativeBanner'
import { ScenarioPanel } from './ScenarioPanel'

const make = () => new SimulationEngine(kafkaModel, DEFAULT_KAFKA_CONFIG, { seed: 'ui' })

describe('ChaosPanel', () => {
  it('kills and restarts a broker', () => {
    const e = make()
    const { rerender } = render(<ChaosPanel engine={e} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Yiqitish' })[0])
    expect(e.state.brokers[0].alive).toBe(false)
    rerender(<ChaosPanel engine={e} />)
    fireEvent.click(screen.getByRole('button', { name: 'Qayta ishga tushirish' }))
    expect(e.state.brokers[0].alive).toBe(true)
  })

  it('injects a poison message and a burst', () => {
    const e = make()
    render(<ChaosPanel engine={e} />)
    fireEvent.click(screen.getByRole('button', { name: 'Poison xabar yuborish' }))
    fireEvent.click(screen.getByRole('button', { name: /Trafik portlashi/ }))
    expect(e.state.producers['producer-1'].poisonQueued).toBe(1)
    expect(e.state.producers['producer-1'].burstFactor).toBe(5)
  })
})

describe('ScenarioPanel', () => {
  beforeEach(() => localStorage.clear())

  it('loads a preset scenario', () => {
    const e = make()
    const onLoad = vi.fn()
    render(<ScenarioPanel engine={e} current={null} onLoad={onLoad} />)
    fireEvent.click(screen.getByText('Hot partition'))
    expect(onLoad).toHaveBeenCalledWith(expect.objectContaining({ id: 'hot-partition' }))
  })

  it('saves the current run to localStorage', () => {
    const e = make()
    e.step(10)
    e.dispatch({ type: 'killBroker', brokerId: 2 })
    render(<ScenarioPanel engine={e} current={null} onLoad={() => {}} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Ssenariy nomi' }), { target: { value: 'Mening testim' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    expect(screen.getByText('Mening testim')).toBeInTheDocument()
    expect(localStorage.getItem('dev-visualiser:kafka:scenarios')).toContain('killBroker')
  })

  it('reports an invalid import', async () => {
    render(<ScenarioPanel engine={make()} current={null} onLoad={() => {}} />)
    const file = new File(['{"format":"nope"}'], 'bad.json', { type: 'application/json' })
    fireEvent.change(screen.getByLabelText('Ssenariy fayli'), { target: { files: [file] } })
    await waitFor(() => expect(screen.getByText(/Import xatosi/)).toBeInTheDocument())
  })
})

describe('snapshotScenario', () => {
  it('replays a recorded run identically', () => {
    const e = make()
    e.step(30)
    e.dispatch({ type: 'killBroker', brokerId: 0 })
    e.dispatch({ type: 'addConsumer', groupId: 'billing' })
    e.step(50)
    const sc = parseKafkaScenario(JSON.stringify(snapshotScenario(e, null, 'Test')), DEFAULT_KAFKA_CONFIG)
    const replay = make()
    replay.load(sc.config, sc.seed, sc.script)
    replay.step(80)
    expect(replay.state).toEqual(e.state)
  })
})

describe('NarrativeBanner', () => {
  it('shows the note for the current tick and jumps between notes', () => {
    const sc = getKafkaScenario('broker-failure')!
    const onSeek = vi.fn()
    render(<NarrativeBanner scenario={sc} tick={90} onSeek={onSeek} />)
    expect(screen.getByText(/Broker 0 yiqildi/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '1-izohga o‘tish' }))
    expect(onSeek).toHaveBeenCalledWith(0)
  })
})
