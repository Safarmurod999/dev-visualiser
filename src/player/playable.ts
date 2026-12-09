/** Pleyer boshqara oladigan har qanday narsa: simulyatsiya dvigateli yoki tayyor trace. */
export interface Playable {
  readonly tick: number
  readonly maxTick: number
  /** true: oxiri bor (trace), oxiriga yetganda pleyer to'xtaydi. */
  readonly finite?: boolean
  step(n?: number): void
  seek(tick: number): void
  reset(): void
  subscribe(listener: () => void): () => void
  getVersion(): number
}
