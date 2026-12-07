import { useUiStore } from './uiStore'

describe('uiStore', () => {
  it('toggles theme', () => {
    useUiStore.setState({ theme: 'light' })
    useUiStore.getState().toggleTheme()
    expect(useUiStore.getState().theme).toBe('dark')
    useUiStore.getState().toggleTheme()
    expect(useUiStore.getState().theme).toBe('light')
  })
})
