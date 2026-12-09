import { createContext, useContext, useEffect, useRef } from 'react'

/**
 * Vizualizatsiya va sahifa o'rtasidagi ko'prik: sahifa (ulashish, darslar) vizualizatsiya
 * holatini oladi (`capture`) va yuklaydi (`apply`). Holat — oddiy JSON obyekt.
 */
export interface VizAdapter {
  capture(): Record<string, unknown>
  apply(data: Record<string, unknown>): void
}

export interface VizBridge {
  /** Adapterni ro'yxatdan o'tkazadi; qaytgan funksiya uni olib tashlaydi. */
  register(adapter: VizAdapter): () => void
}

export const VizBridgeContext = createContext<VizBridge | null>(null)

/** Vizualizatsiya komponenti ichida chaqiriladi. Adapter har renderda yangilanishi mumkin. */
export function useVizAdapter(adapter: VizAdapter): void {
  const bridge = useContext(VizBridgeContext)
  const ref = useRef(adapter)
  useEffect(() => {
    ref.current = adapter
  })
  useEffect(() => {
    if (!bridge) return
    return bridge.register({
      capture: () => ref.current.capture(),
      apply: (d) => ref.current.apply(d),
    })
  }, [bridge])
}

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Ulashiladigan kod uzunligi chegarasi (URL juda uzun bo'lib ketmasin). */
export const MAX_SHARED_CODE = 20_000

/**
 * Kod asosidagi vizualizatsiyalar uchun: `{ sample }` yoki `{ code }` dan kodni tanlaydi.
 * Natija: yuklanadigan kod va (agar namuna bo'lsa) namuna id'si.
 */
export function resolveCode(
  d: Record<string, unknown>,
  samples: readonly { id: string; code: string }[],
): { code: string; sampleId: string | null } | null {
  if (typeof d.code === 'string') return { code: d.code.slice(0, MAX_SHARED_CODE), sampleId: null }
  const s = typeof d.sample === 'string' ? samples.find((x) => x.id === d.sample) : undefined
  return s ? { code: s.code, sampleId: s.id } : null
}

export const sharedTick = (d: Record<string, unknown>): number =>
  typeof d.t === 'number' && Number.isFinite(d.t) ? Math.max(0, Math.floor(d.t)) : 0
