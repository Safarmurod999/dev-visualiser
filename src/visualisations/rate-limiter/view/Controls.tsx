import type { SimulationEngine } from '@/engine'
import { Panel, Select, Slider } from '@/ui/controls'
import { ALGO_LABEL, ALGOS, MAX_LANES, type CounterMode, type KeyBy, type LaneConfig, type RateLimiterConfig, type RateLimiterInput, type RateLimiterState } from '../model'
import { LANE_COLORS } from './colors'

type Engine = SimulationEngine<RateLimiterState, RateLimiterConfig, RateLimiterInput>

const ALGO_OPTIONS = ALGOS.map((a) => ({ value: a, label: ALGO_LABEL[a] }))
const KEY_OPTIONS: { value: KeyBy; label: string }[] = [
  { value: 'global', label: 'umumiy' },
  { value: 'client', label: 'har klientga' },
]
const COUNTER_OPTIONS: { value: CounterMode; label: string }[] = [
  { value: 'shared', label: 'umumiy (Redis)' },
  { value: 'local', label: 'lokal' },
  { value: 'split', label: 'bo‘lingan' },
]
const PATTERN_OPTIONS: { value: 'steady' | 'onoff'; label: string }[] = [
  { value: 'steady', label: 'tekis' },
  { value: 'onoff', label: 'to‘lqinli' },
]
const ms = (v: number) => (v >= 1000 ? `${Number((v / 1000).toFixed(2))} s` : `${v} ms`)

export function RlControls({ engine, laneIdx, onLane }: { engine: Engine; laneIdx: number; onLane: (i: number) => void }) {
  const s = engine.state
  const send = (i: RateLimiterInput) => engine.dispatch(i)
  const t = s.config.traffic
  const count = s.config.lanes.length
  const idx = Math.min(laneIdx, count - 1)
  const l = s.config.lanes[idx]
  const setL = (patch: Partial<LaneConfig>) => send({ type: 'setLane', lane: idx, patch })

  return (
    <div className="flex flex-col gap-3">
      <Panel title="Trafik">
        <Slider label="So‘rovlar" value={t.rate} min={0} max={60} unit="r/s" onCommit={(v) => send({ type: 'setTraffic', patch: { rate: v } })} />
        <Select label="Shakl" value={t.pattern} options={PATTERN_OPTIONS} onChange={(v) => send({ type: 'setTraffic', patch: { pattern: v } })} />
        <Slider label="Klientlar" value={t.clients} min={1} max={6} onCommit={(v) => send({ type: 'setTraffic', patch: { clients: v } })} />
        {t.clients > 1 && (
          <Slider
            label="0-klient ulushi"
            value={Math.round(t.hotShare * 100)}
            min={0}
            max={90}
            step={5}
            format={(v) => (v === 0 ? 'teng' : `${v}%`)}
            onCommit={(v) => send({ type: 'setTraffic', patch: { hotShare: v / 100 } })}
          />
        )}
        <Slider label="API instance’lar" value={t.instances} min={1} max={5} onCommit={(v) => send({ type: 'setTraffic', patch: { instances: v } })} />
        <div className="flex flex-wrap gap-1.5">
          <button className="btn btn-sm" onClick={() => send({ type: 'burst', count: 10, spreadMs: 100 })}>
            Portlash: 10 ta
          </button>
          <button className="btn btn-sm" onClick={() => send({ type: 'burst', count: 25, spreadMs: 200 })}>
            Portlash: 25 ta
          </button>
        </div>
      </Panel>

      <Panel
        title="Algoritm"
        actions={
          <div className="flex items-center gap-1.5">
            <div className="segmented" role="tablist" aria-label="Yo‘lak">
              {s.config.lanes.map((_, i) => (
                <button key={i} role="tab" aria-selected={idx === i} onClick={() => onLane(i)}>
                  <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: LANE_COLORS[i] }} />
                  {i + 1}
                </button>
              ))}
            </div>
            <button className="btn btn-xs btn-icon" aria-label="Yo‘lak qo‘shish" title="Yo‘lak qo‘shish" disabled={count >= MAX_LANES} onClick={() => send({ type: 'setLaneCount', count: count + 1 })}>
              +
            </button>
            <button
              className="btn btn-xs btn-icon"
              aria-label="Oxirgi yo‘lakni olib tashlash"
              title="Oxirgi yo‘lakni olib tashlash"
              disabled={count <= 1}
              onClick={() => {
                send({ type: 'setLaneCount', count: count - 1 })
                if (idx >= count - 1) onLane(count - 2)
              }}
            >
              −
            </button>
          </div>
        }
      >
        <Select label="Turi" value={l.algo} options={ALGO_OPTIONS} onChange={(v) => setL({ algo: v })} />
        <Slider label="Limit" value={l.limit} min={1} max={50} unit="so‘rov" onCommit={(v) => setL({ limit: v })} />
        <Slider label="Oyna" value={l.windowMs} min={250} max={5000} step={250} format={ms} onCommit={(v) => setL({ windowMs: v })} />
        {(l.algo === 'token-bucket' || l.algo === 'leaky-bucket') && (
          <Slider
            label={l.algo === 'token-bucket' ? 'Sig‘im (burst)' : 'Navbat hajmi'}
            value={l.capacity}
            min={l.algo === 'token-bucket' ? 1 : 0}
            max={50}
            onCommit={(v) => setL({ capacity: v })}
          />
        )}
        <Select label="Kalit" value={l.keyBy} options={KEY_OPTIONS} onChange={(v) => setL({ keyBy: v })} />
        {t.instances > 1 && <Select label="Hisoblagich" value={l.counter} options={COUNTER_OPTIONS} onChange={(v) => setL({ counter: v })} />}
        <p className="text-[11px] leading-snug text-slate-500">{ALGO_HINT[l.algo]}</p>
      </Panel>
    </div>
  )
}

const ALGO_HINT: Record<LaneConfig['algo'], string> = {
  'token-bucket': 'Tokenlar limit/oyna tezligida to‘ladi, sig‘imgacha yig‘iladi. Har so‘rov bitta token oladi. Qisqa portlashga ruxsat beradi.',
  'leaky-bucket': 'So‘rovlar navbatga tushadi va bir xil oraliqda chiqadi. Chiqish tekis, lekin navbatdagilar kutadi. Navbat to‘lsa — rad.',
  'fixed-window': 'Har oyna (masalan, har soniya) uchun bitta hisoblagich. Sodda, lekin oyna chegarasida 2 baravar portlash mumkin.',
  'sliding-log': 'Har o‘tgan so‘rov vaqti saqlanadi; oxirgi oynadagilar soni sanaladi. Aniq, lekin xotira ko‘p.',
  'sliding-counter': 'Joriy va oldingi oyna hisoblagichlari: oldingisi qolgan ulush bilan tortiladi. Arzon va yetarlicha aniq.',
}
