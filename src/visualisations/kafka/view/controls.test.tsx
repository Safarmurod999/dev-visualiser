import { act, fireEvent, render, screen } from '@testing-library/react'
import { SimulationEngine } from '@/engine'
import { DEFAULT_KAFKA_CONFIG, kafkaModel } from '../model'
import { ControlPanel } from './ControlPanel'
import { brokerDiskBars, lagSeries, partitionLagBars, throughputSeries } from './metrics'

const make = () => new SimulationEngine(kafkaModel, DEFAULT_KAFKA_CONFIG, { seed: 'ui' })

describe('ControlPanel', () => {
  it('adds a consumer through the stepper', () => {
    const e = make()
    render(<ControlPanel engine={e} />)
    fireEvent.click(screen.getByRole('button', { name: /Consumer’lar.*oshirish/ }))
    expect(e.state.groups.billing.members).toHaveLength(4)
    expect(e.state.groups.billing.phase).toBe('Rebalancing')
    expect(e.recordedInputs).toHaveLength(1)
  })

  it('changes acks via select', () => {
    const e = make()
    render(<ControlPanel engine={e} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Tasdiqlash' }))
    fireEvent.click(screen.getByRole('option', { name: 'acks=1' }))
    expect(e.state.producers['producer-1'].config.acks).toBe(1)
  })

  it('debounces slider changes into a single input', () => {
    vi.useFakeTimers()
    const e = make()
    render(<ControlPanel engine={e} />)
    const slider = screen.getAllByRole('slider', { name: 'Tezlik' })[0]
    fireEvent.change(slider, { target: { value: '100' } })
    fireEvent.change(slider, { target: { value: '200' } })
    fireEvent.change(slider, { target: { value: '300' } })
    expect(e.recordedInputs).toHaveLength(0)
    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(e.recordedInputs).toHaveLength(1)
    expect(e.state.producers['producer-1'].config.rate).toBe(300)
    vi.useRealTimers()
  })
})

describe('metrics series', () => {
  it('derives chart data from history', () => {
    const e = make()
    e.step(100)
    const tp = throughputSeries(e.state)
    expect(tp).toHaveLength(50)
    expect(tp.at(-1)?.produced).toBeGreaterThan(30)
    expect(lagSeries(e.state).at(-1)).toHaveProperty('billing')
    expect(partitionLagBars(e.state).map((b) => b.name)).toEqual(['P0', 'P1', 'P2', 'P3', 'P4', 'P5'])
    expect(brokerDiskBars(e.state).every((b) => b.mb > 0)).toBe(true)
  })
})
