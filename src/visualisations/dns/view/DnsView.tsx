import { useState, type ReactNode } from 'react'
import { SimulationEngine } from '@/engine'
import { FiniteEngine } from '@/player/finiteEngine'
import { NarrativeBanner } from '@/player/NarrativeBanner'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { sharedTick, useVizAdapter } from '@/share/bridge'
import { SequenceDiagram, type SeqKind, type SeqMessage } from '@/ui/SequenceDiagram'
import { dnsModel, fmtTime, isDnsConfig, nowOf, SOURCE_LABEL, type DnsConfig, type DnsState, type Msg } from '../model'
import { DNS_SCENARIOS, type DnsScenario } from '../presets'
import { Caches, Lookups } from './Caches'
import { DnsControls } from './Controls'

const makeEngine = (cfg: DnsConfig) => new SimulationEngine(dnsModel, cfg, { seed: 0 })
const WINDOW = 14

const PARTICIPANTS = [
  { id: 'browser', label: 'Brauzer' },
  { id: 'os', label: 'OS', sub: 'stub resolver' },
  { id: 'resolver', label: 'Resolver', sub: 'rekursiv' },
  { id: 'root', label: 'Root', sub: '.' },
  { id: 'tld', label: 'TLD', sub: '.uz, .net' },
  { id: 'auth', label: 'Authoritative', sub: 'ns1.<zona>' },
]

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="card px-3 py-2" title={hint}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className="truncate font-mono text-lg font-semibold tabular-nums">{value}</div>
    </div>
  )
}

function toSeq(m: Msg): SeqMessage {
  if (m.kind === 'change') return { from: 'tld', to: 'auth', label: m.label, kind: 'note' }
  const self = m.from === m.to
  const kind: SeqKind = self ? 'note' : m.kind === 'nx' ? 'error' : m.kind === 'query' ? 'request' : 'response'
  return { from: m.from, to: m.to, label: m.label, kind, detail: self ? undefined : m.detail ? `${m.detail} · ${fmtTime(m.at)}` : fmtTime(m.at) }
}

export default function DnsView() {
  const [sc, setSc] = useState<DnsScenario | null>(DNS_SCENARIOS[0])
  const [config, setConfig] = useState<DnsConfig>(DNS_SCENARIOS[0].config)
  const [runner] = useState(() => new FiniteEngine(makeEngine(DNS_SCENARIOS[0].config), (s: Readonly<DnsState>) => s.done))
  useEngine(runner)
  const player = usePlayer(runner, { ticksPerSecond: 2 })

  const reload = (next: DnsScenario | null, cfg: DnsConfig, seekTo = 0) => {
    player.pause()
    setSc(next)
    setConfig(cfg)
    runner.load(makeEngine(cfg))
    runner.seek(Math.min(seekTo, runner.maxTick))
  }
  const change = (patch: Partial<DnsConfig>) => reload(null, { ...config, ...patch }, Number.MAX_SAFE_INTEGER)

  useVizAdapter({
    capture: () => {
      const d: Record<string, unknown> = { t: runner.tick, sc: sc?.id ?? null }
      if (!sc || sc.config !== config) d.cfg = config
      return d
    },
    apply: (d) => {
      const base = DNS_SCENARIOS.find((x) => x.id === d.sc) ?? null
      if (isDnsConfig(d.cfg)) reload(null, structuredClone(d.cfg), sharedTick(d))
      else reload(base ?? DNS_SCENARIOS[0], (base ?? DNS_SCENARIOS[0]).config, sharedTick(d))
      if (d.play === true) player.play()
    },
  })

  const s = runner.state as DnsState
  const tl = s.timeline
  const now = nowOf(s)
  const cur = s.shown - 1
  const start = Math.max(0, Math.min(cur - (WINDOW - 4), tl.msgs.length - WINDOW))
  const windowMsgs = tl.msgs.slice(start, start + WINDOW).map(toSeq)
  const curLookup = cur >= 0 ? tl.lookups[tl.msgs[cur].lookup] : undefined
  const seen = tl.lookups.filter((l) => l.end <= now && s.shown > 0)
  const hits = seen.filter((l) => l.servedBy !== 'auth').length
  const upstream = tl.msgs.slice(0, s.shown).filter((m) => m.from === 'resolver' && m.kind === 'query').length

  const seekLookup = (i: number) => {
    const idx = tl.msgs.findIndex((m) => m.lookup === i && m.kind === 'note')
    if (idx >= 0) runner.seek(idx + 1)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {DNS_SCENARIOS.map((x) => (
          <button key={x.id} aria-pressed={x.id === sc?.id} title={x.summary} onClick={() => reload(x, x.config)} className="chip">
            {x.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={runner} player={player} unit="xabar" />
      <NarrativeBanner scenario={sc && sc.config === config ? sc : null} tick={runner.tick} onSeek={(x) => runner.seek(x)} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Vaqt" value={fmtTime(now)} hint="Simulyatsiya soati" />
        <Stat label="Joriy so‘rov" value={curLookup ? curLookup.name : '—'} hint={curLookup?.name} />
        <Stat label="Javob vaqti" value={curLookup && curLookup.end <= now ? `${Math.round(curLookup.end - curLookup.start)} ms` : '…'} />
        <Stat label="Kim javob berdi" value={curLookup && curLookup.end <= now ? SOURCE_LABEL[curLookup.servedBy] : '…'} />
        <Stat label="Keshdan" value={`${hits} / ${seen.length}`} hint="Tashqi serverlarga chiqmasdan javob berilgan so‘rovlar" />
        <Stat label="Tashqi so‘rovlar" value={upstream} hint="Resolverdan root, TLD va authoritative’ga ketgan so‘rovlar" />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-4">
          <section className="card flex flex-col gap-2 p-4" aria-label="Ketma-ketlik diagrammasi">
            <header className="flex flex-wrap items-baseline gap-x-3">
              <h3 className="text-sm font-semibold">DNS xabarlari</h3>
              <span className="ml-auto font-mono text-[11px] text-slate-500 tabular-nums">
                {tl.msgs.length === 0 ? '' : `${start + 1}–${Math.min(start + WINDOW, tl.msgs.length)} / ${tl.msgs.length}`}
              </span>
            </header>
            {tl.msgs.length === 0 && <p className="text-xs text-slate-500">So‘rov yo‘q. O‘ngdagi panel orqali qo‘shing.</p>}
            {tl.msgs.length > 0 && s.shown === 0 && <p className="text-xs text-slate-500">“Ijro” ni bosing yoki qadamlab yuring.</p>}
            <SequenceDiagram
              title="DNS so‘rovlari zanjiri"
              participants={PARTICIPANTS}
              messages={windowMsgs}
              current={cur - start}
              future="hide"
              colWidth={150}
              onSelect={(i) => runner.seek(start + i + 1)}
            />
          </section>
          <Caches cache={tl.cache} now={now} />
          <Lookups lookups={tl.lookups} now={s.shown > 0 ? now : -1} onSeek={seekLookup} />
        </div>
        <DnsControls config={config} onChange={change} />
      </div>
    </div>
  )
}
