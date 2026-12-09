import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { SelectBox, type SelectOption } from './Select'

const OPTIONS: SelectOption<string>[] = [
  { value: 'apple', label: 'Apple' },
  { value: 'banana', label: 'Banana' },
  { value: 'blueberry', label: 'Blueberry', disabled: true },
  { value: 'cherry', label: 'Cherry' },
]

function Harness({ onChange }: { onChange?: (v: string) => void }) {
  const [v, setV] = useState('apple')
  return (
    <SelectBox
      aria-label="Meva"
      value={v}
      options={OPTIONS}
      onChange={(x) => {
        setV(x)
        onChange?.(x)
      }}
    />
  )
}

const trigger = () => screen.getByRole('combobox', { name: 'Meva' })

describe('SelectBox', () => {
  it('renders the selected label and opens a listbox on click', () => {
    render(<Harness />)
    expect(trigger()).toHaveTextContent('Apple')
    expect(trigger()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger())
    expect(trigger()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Apple' })).toHaveAttribute('aria-selected', 'true')
  })

  it('selects with the mouse and closes', () => {
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    fireEvent.click(trigger())
    fireEvent.click(screen.getByRole('option', { name: 'Cherry' }))
    expect(onChange).toHaveBeenCalledWith('cherry')
    expect(trigger()).toHaveAttribute('data-value', 'cherry')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('supports arrow keys, skips disabled options and commits with Enter', () => {
    render(<Harness />)
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' })
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' }) // banana
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' }) // blueberry o'tkazib yuboriladi → cherry
    const active = trigger().getAttribute('aria-activedescendant')
    expect(document.getElementById(active!)).toHaveTextContent('Cherry')
    fireEvent.keyDown(trigger(), { key: 'Enter' })
    expect(trigger()).toHaveAttribute('data-value', 'cherry')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('Home/End jump and Escape closes without changing', () => {
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    fireEvent.keyDown(trigger(), { key: 'Enter' })
    fireEvent.keyDown(trigger(), { key: 'End' })
    expect(document.getElementById(trigger().getAttribute('aria-activedescendant')!)).toHaveTextContent('Cherry')
    fireEvent.keyDown(trigger(), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('type-ahead selects matching option while closed', () => {
    render(<Harness />)
    fireEvent.keyDown(trigger(), { key: 'c' })
    expect(trigger()).toHaveAttribute('data-value', 'cherry')
  })

  it('closes when clicking outside', () => {
    render(<Harness />)
    fireEvent.click(trigger())
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })
})
