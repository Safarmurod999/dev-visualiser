import type { ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { LAG_CRITICAL, type KafkaState } from '../model'
import { brokerDiskBars, lagSeries, latencySeries, partitionLagBars, seriesColor, throughputSeries, type SeriesPoint } from './metrics'

const AXIS = { stroke: 'var(--chart-grid)', tick: { fill: 'var(--chart-text)', fontSize: 11 }, tickLine: false } as const
const TOOLTIP = {
  contentStyle: {
    background: 'var(--chart-surface)',
    border: '1px solid var(--chart-grid)',
    borderRadius: 8,
    fontSize: 12,
  },
  labelStyle: { color: 'var(--chart-text)' },
  isAnimationActive: false,
} as const

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <figure className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <figcaption className="mb-2">
        <span className="text-sm font-semibold">{title}</span>
        {subtitle && <span className="ml-2 text-xs text-slate-500">{subtitle}</span>}
      </figcaption>
      <div className="h-48">{children}</div>
    </figure>
  )
}

interface SeriesDef {
  key: string
  name: string
}

/** Oxirgi nuqtaga qiymat yozish (to'g'ridan-to'g'ri label, faqat oxirida). */
function endLabel(data: SeriesPoint[], key: string, unit: string) {
  const EndLabel = (props: { x?: number | string; y?: number | string; index?: number }) => {
    if (props.index !== data.length - 1) return null
    const v = data[data.length - 1]?.[key]
    if (v === null || v === undefined) return null
    return (
      <text x={Number(props.x) + 6} y={Number(props.y) + 4} fontSize={11} fill="var(--chart-text)">
        {Math.round(v)}
        {unit}
      </text>
    )
  }
  return EndLabel
}

function TimeLines({ data, series, unit }: { data: SeriesPoint[]; series: SeriesDef[]; unit: string }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 44, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis dataKey="t" {...AXIS} tickFormatter={(v: number) => `${Math.round(v)}s`} minTickGap={40} />
        <YAxis {...AXIS} width={44} allowDecimals={false} />
        <Tooltip {...TOOLTIP} labelFormatter={(v) => `${v} s`} formatter={(v) => (typeof v === 'number' ? `${Math.round(v)} ${unit}` : v)} />
        {series.length > 1 && <Legend iconType="plainline" wrapperStyle={{ fontSize: 11, color: 'var(--chart-text)' }} />}
        {series.map((sr, i) => (
          <Line
            key={sr.key}
            dataKey={sr.key}
            name={sr.name}
            stroke={seriesColor(i)}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, stroke: 'var(--chart-surface)', strokeWidth: 2 }}
            isAnimationActive={false}
            connectNulls
            label={endLabel(data, sr.key, '')}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  )
}

export function MetricsCharts({ state }: { state: KafkaState }) {
  const groups = Object.keys(state.groups)
  const partitionLag = partitionLagBars(state)
  const disk = brokerDiskBars(state)
  const latency = latencySeries(state)

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <Card title="Throughput" subtitle="msg/s">
        <TimeLines
          data={throughputSeries(state)}
          unit="msg/s"
          series={[
            { key: 'produced', name: 'Yozildi' },
            { key: 'consumed', name: 'O‘qildi' },
          ]}
        />
      </Card>
      <Card title="Consumer lag" subtitle={groups.length === 1 ? `guruh: ${groups[0]}, xabar` : 'xabar'}>
        <TimeLines data={lagSeries(state)} unit="xabar" series={groups.map((g) => ({ key: g, name: g }))} />
      </Card>
      <Card title="Producer ack kechikishi" subtitle="ms">
        <TimeLines data={latency} unit="ms" series={[{ key: 'ack', name: 'Producer ack' }]} />
      </Card>
      <Card title="Yozish → o‘qish kechikishi" subtitle="ms, lag bilan o‘sadi">
        <TimeLines data={latency} unit="ms" series={[{ key: 'e2e', name: 'End-to-end' }]} />
      </Card>
      <Card title="Partition bo‘yicha lag" subtitle={`hozir · ${LAG_CRITICAL}+ kritik`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={partitionLag} margin={{ top: 16, right: 8, bottom: 0, left: 0 }} barCategoryGap={4}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="name" {...AXIS} />
            <YAxis {...AXIS} width={44} allowDecimals={false} />
            <Tooltip {...TOOLTIP} cursor={{ fill: 'var(--chart-grid)', opacity: 0.4 }} formatter={(v) => [`${v} xabar`, 'lag']} />
            <Bar dataKey="lag" fill={seriesColor(0)} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              <LabelList dataKey="lag" position="top" fontSize={11} fill="var(--chart-text)" />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </Card>
      <Card title="Broker diski" subtitle="MB (yiqilgan broker yangilanmaydi)">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={disk} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="name" {...AXIS} />
            <YAxis {...AXIS} width={44} />
            <Tooltip {...TOOLTIP} cursor={{ fill: 'var(--chart-grid)', opacity: 0.4 }} formatter={(v) => [`${v} MB`, 'disk']} />
            <Bar dataKey="mb" fill={seriesColor(0)} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              <LabelList dataKey="mb" position="top" fontSize={11} fill="var(--chart-text)" />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </Card>
    </div>
  )
}
