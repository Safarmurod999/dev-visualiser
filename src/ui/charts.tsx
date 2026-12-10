import type { ReactNode } from 'react'
import { CHART_AXIS, CHART_TOOLTIP_STYLE, formatMs, PERCENTILE_SERIES, type ChartSeries } from './chartConfig'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

/**
 * Simulyatsiyalar uchun umumiy chiziqli grafik (bitta o'q, dataviz qoidalari bo'yicha).
 * Ranglar CSS o'zgaruvchilaridan: kategoriyalar uchun `--series-N`, foizliklar uchun `--pct-*`.
 */

export interface MetricChartProps<T extends { t: number }> {
  title: ReactNode
  subtitle?: ReactNode
  data: readonly T[]
  series: readonly ChartSeries[]
  /** Y qiymatini formatlash (tooltip va o'q uchun). */
  format?: (v: number) => string
  /** X o'qi (t) — soniyalarda. */
  xFormat?: (t: number) => string
  height?: number
  yDomain?: [number | 'auto', number | 'auto']
  /** Y o'qida faqat butun sonlar (masalan, pod'lar soni). */
  integer?: boolean
}

const defaultX = (t: number) => `${Math.round(t)}s`
const defaultY = (v: number) => (Math.abs(v) >= 100 ? Math.round(v).toString() : Number(v.toFixed(1)).toString())

export function MetricChart<T extends { t: number }>({
  title,
  subtitle,
  data,
  series,
  format = defaultY,
  xFormat = defaultX,
  height = 192,
  yDomain = [0, 'auto'],
  integer = false,
}: MetricChartProps<T>) {
  const last = data.slice(-5)
  // Recharts ma'lumotni muzlatadi (immer): simulyatsiya holatidagi massivni o'zgarmas qilib qo'ymasligi uchun nusxa
  const chartData = data.map((p) => ({ ...p }))
  return (
    <figure className="card p-4">
      <figcaption className="mb-2 text-sm font-semibold">
        {title}
        {subtitle && <span className="ml-2 text-xs font-normal text-slate-500">{subtitle}</span>}
      </figcaption>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 8, right: 24, bottom: 0, left: -12 }}>
            <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
            <XAxis dataKey="t" {...CHART_AXIS} type="number" domain={['dataMin', 'dataMax']} tickFormatter={xFormat} />
            <YAxis {...CHART_AXIS} domain={yDomain} tickFormatter={format} allowDecimals={!integer} />
            <Tooltip
              contentStyle={CHART_TOOLTIP_STYLE}
              labelFormatter={(v) => xFormat(Number(v))}
              formatter={(v) => format(Number(v))}
              isAnimationActive={false}
            />
            {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
            {series.map((s) => (
              <Line
                key={s.key}
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                strokeWidth={2}
                strokeDasharray={s.dashed ? '4 4' : undefined}
                dot={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {/* Ekran o'quvchilar uchun jadval ko'rinishi (oxirgi qiymatlar) */}
      <table className="sr-only">
        <caption>{title}: oxirgi qiymatlar</caption>
        <thead>
          <tr>
            <th>vaqt</th>
            {series.map((s) => (
              <th key={s.key}>{s.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {last.map((p) => (
            <tr key={p.t}>
              <td>{xFormat(p.t)}</td>
              {series.map((s) => {
                const v = (p as Record<string, unknown>)[s.key]
                return <td key={s.key}>{typeof v === 'number' ? format(v) : '—'}</td>
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}

export interface LatencyPoint {
  t: number
  p50: number
  p95: number
  p99: number
}

/** p50/p95/p99 kechikish grafigi (bitta rang, och → to'q). */
export function LatencyChart({ data, subtitle = 'oxirgi 60 s', height }: { data: readonly LatencyPoint[]; subtitle?: ReactNode; height?: number }) {
  return <MetricChart title="Kechikish" subtitle={subtitle} data={data} series={PERCENTILE_SERIES} format={formatMs} height={height} />
}
