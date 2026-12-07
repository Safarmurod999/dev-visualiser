import { perTick } from '../model'

/** Tick'dagi tezlikni soniyaga aylantirish. */
export const perSecond = (perTickValue: number) => perTickValue / perTick(1)

/** Xabar key'i bo'yicha rang: hot key (0) qizil, key'siz kulrang, qolganlari turli rangda. */
export function keyColor(key: number | null): string {
  if (key === null) return 'hsl(215 16% 60%)'
  if (key === 0) return 'hsl(350 85% 55%)'
  return `hsl(${(key * 47) % 360} 65% 55%)`
}

export const FLOW_COLORS = {
  produce: '#8b5cf6',
  consume: '#10b981',
  lagging: '#f59e0b',
  critical: '#f43f5e',
} as const

export function formatBytes(b: number): string {
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`
  return `${(b / 1024 / 1024).toFixed(1)} MB`
}
