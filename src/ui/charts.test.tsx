import { render, screen } from '@testing-library/react'
import { formatMs } from './chartConfig'
import { LatencyChart } from './charts'

describe('charts', () => {
  it('formats milliseconds', () => {
    expect(formatMs(12.4)).toBe('12 ms')
    expect(formatMs(1500)).toBe('1.5 s')
  })

  it('renders an accessible table of the latest values', () => {
    const data = Array.from({ length: 8 }, (_, i) => ({ t: i, p50: 10, p95: 40, p99: 90 + i }))
    render(<LatencyChart data={data} />)
    expect(screen.getByText('Kechikish')).toBeInTheDocument()
    const rows = screen.getAllByRole('row')
    expect(rows).toHaveLength(6) // sarlavha + oxirgi 5
    expect(rows[5]).toHaveTextContent('97 ms')
  })
})
