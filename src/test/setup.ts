import '@testing-library/jest-dom/vitest'
import { configure } from '@testing-library/react'

// Sahifalar lazy yuklanadi: CI'da birinchi import (Kafka + React Flow) parallel testlar ostida 1 s dan
// oshishi mumkin, shuning uchun findBy* kutish vaqti standart 1 s o'rniga 4 s.
configure({ asyncUtilTimeout: 4000 })

// React Flow jsdom'da ishlashi uchun
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver
