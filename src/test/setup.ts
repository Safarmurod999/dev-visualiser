import '@testing-library/jest-dom/vitest'

// React Flow jsdom'da ishlashi uchun
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver
