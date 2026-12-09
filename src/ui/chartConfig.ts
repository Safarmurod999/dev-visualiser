/** Grafiklar uchun umumiy sozlamalar (komponentlar `charts.tsx` da). */

export const CHART_AXIS = { stroke: 'var(--chart-grid)', tick: { fill: 'var(--chart-text)', fontSize: 11 }, tickLine: false } as const

export const CHART_TOOLTIP_STYLE = {
  background: 'var(--chart-surface)',
  border: '1px solid var(--chart-grid)',
  borderRadius: 8,
  fontSize: 12,
} as const

export interface ChartSeries {
  key: string
  label: string
  color: string
  /** Uzuq chiziq (masalan, chegara yoki maqsad qiymati). */
  dashed?: boolean
}

export const PERCENTILE_SERIES: ChartSeries[] = [
  { key: 'p50', label: 'p50', color: 'var(--pct-50)' },
  { key: 'p95', label: 'p95', color: 'var(--pct-95)' },
  { key: 'p99', label: 'p99', color: 'var(--pct-99)' },
]

export const formatMs = (v: number) => (v >= 1000 ? `${Number((v / 1000).toFixed(1))} s` : `${Math.round(v)} ms`)

