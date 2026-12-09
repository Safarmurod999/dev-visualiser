import { useState } from 'react'
import { Panel, Select, Slider } from '@/ui/controls'
import { fmtTtl, MAX_QUERIES, type DnsConfig } from '../model'
import { NAMES } from '../presets'

const GAPS = [
  { value: 0, label: 'darhol' },
  { value: 10, label: '10 s keyin' },
  { value: 60, label: '1 min keyin' },
  { value: 300, label: '5 min keyin' },
  { value: 3600, label: '1 soat keyin' },
]
const NAME_OPTIONS = NAMES.map((n) => ({ value: n, label: n }))

function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex items-center gap-2 text-xs" title={hint}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export function DnsControls({ config, onChange }: { config: DnsConfig; onChange: (patch: Partial<DnsConfig>) => void }) {
  const [name, setName] = useState(NAMES[0])
  const [gap, setGap] = useState(60)
  const c = config
  const last = c.queries.reduce((m, q) => Math.max(m, q.at), -Infinity)
  const www = c.records.find((r) => r.name === 'www.example.uz')
  const lat = (k: keyof DnsConfig['latency']) => (v: number) => onChange({ latency: { ...c.latency, [k]: v } })
  return (
    <div className="flex flex-col gap-3">
      <Panel title="So‘rov qo‘shish">
        <Select label="Nom" value={name} options={NAME_OPTIONS} onChange={setName} />
        <Select label="Qachon" value={gap} options={GAPS} onChange={setGap} />
        <div className="flex flex-wrap gap-1.5">
          <button
            className="btn btn-sm btn-primary"
            disabled={c.queries.length >= MAX_QUERIES}
            onClick={() => onChange({ queries: [...c.queries, { at: Number.isFinite(last) ? last + gap : 0, name }] })}
          >
            Qo‘shish
          </button>
          <button className="btn btn-sm btn-ghost" disabled={c.queries.length === 0} onClick={() => onChange({ queries: [] })}>
            So‘rovlarni tozalash
          </button>
        </div>
      </Panel>

      <Panel title="Keshlar">
        <Check label="Brauzer keshi" checked={c.browserCache} onChange={(v) => onChange({ browserCache: v })} />
        <Check label="OS keshi" checked={c.osCache} onChange={(v) => onChange({ osCache: v })} />
        {www && (
          <Slider
            label="www.example.uz TTL"
            value={www.ttl}
            min={10}
            max={3600}
            step={10}
            format={fmtTtl}
            onCommit={(v) => onChange({ records: c.records.map((r) => (r === www ? { ...r, ttl: v } : r)) })}
          />
        )}
        <Slider label="Negative cache (NXDOMAIN)" value={c.negativeTtl} min={0} max={3600} step={30} format={fmtTtl} onCommit={(v) => onChange({ negativeTtl: v })} />
      </Panel>

      <Panel title="Kechikish (RTT)">
        <Slider label="OS → resolver" value={c.latency.resolver} min={1} max={300} unit="ms" onCommit={lat('resolver')} />
        <Slider label="Root server" value={c.latency.root} min={1} max={300} unit="ms" onCommit={lat('root')} />
        <Slider label="TLD server" value={c.latency.tld} min={1} max={300} unit="ms" onCommit={lat('tld')} />
        <Slider label="Authoritative" value={c.latency.auth} min={1} max={500} unit="ms" onCommit={lat('auth')} />
      </Panel>
    </div>
  )
}
