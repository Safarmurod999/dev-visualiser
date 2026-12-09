import { fireEvent, render, screen } from '@testing-library/react'
import { SequenceDiagram, type SeqMessage } from './SequenceDiagram'

const participants = [
  { id: 'c', label: 'Klient' },
  { id: 's', label: 'Server', sub: '10.0.0.1' },
]
const messages: SeqMessage[] = [
  { from: 'c', to: 's', label: 'SYN' },
  { from: 's', to: 'c', label: 'SYN-ACK', kind: 'response' },
  { from: 'c', to: 's', label: 'ACK', detail: '+1 RTT' },
]

describe('SequenceDiagram', () => {
  it('renders participants and messages', () => {
    render(<SequenceDiagram title="TCP" participants={participants} messages={messages} />)
    expect(screen.getByRole('img', { name: 'TCP' })).toBeInTheDocument()
    expect(screen.getAllByText('Klient').length).toBeGreaterThan(0)
    expect(screen.getByText('10.0.0.1')).toBeInTheDocument()
    expect(screen.getAllByText('SYN-ACK').length).toBeGreaterThan(0)
    expect(screen.getByText('+1 RTT')).toBeInTheDocument()
  })

  it('marks the current step and hides future ones when asked', () => {
    const { container } = render(<SequenceDiagram title="TCP" participants={participants} messages={messages} current={1} future="hide" />)
    expect(container.querySelectorAll('[data-seq-index]')).toHaveLength(2)
    expect(container.querySelector('[data-active]')?.getAttribute('data-seq-index')).toBe('1')
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Server → Klient: SYN-ACK')
  })

  it('dims future steps by default and reports clicks', () => {
    const onSelect = vi.fn()
    const { container } = render(<SequenceDiagram title="TCP" participants={participants} messages={messages} current={0} onSelect={onSelect} />)
    const third = container.querySelector('[data-seq-index="2"]')!
    expect(third.getAttribute('opacity')).toBe('0.25')
    fireEvent.click(third)
    expect(onSelect).toHaveBeenCalledWith(2)
  })
})
