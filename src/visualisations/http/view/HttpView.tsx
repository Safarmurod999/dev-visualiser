import { useState, type ReactNode } from 'react'
import { SimulationEngine } from '@/engine'
import { FiniteEngine } from '@/player/finiteEngine'
import { NarrativeBanner } from '@/player/NarrativeBanner'
import { PlayerControls } from '@/player/PlayerControls'
import { useEngine } from '@/player/useEngine'
import { usePlayer } from '@/player/usePlayer'
import { sharedTick, useVizAdapter } from '@/share/bridge'
import { SequenceDiagram, type SeqKind, type SeqMessage } from '@/ui/SequenceDiagram'
import { HTTP_LABEL, httpModel, isHttpConfig, nowOf, TLS_LABEL, type HttpConfig, type HttpState, type Msg } from '../model'
import { HTTP_SCENARIOS, type HttpScenario } from '../presets'
import { ComparePanel, HttpControls } from './Controls'
import { Waterfall } from './Waterfall'

const makeEngine = (cfg: HttpConfig) => new SimulationEngine(httpModel, cfg, { seed: 0 })
const WINDOW = 14

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="card px-3 py-2" title={hint}>
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className="font-mono text-lg font-semibold tabular-nums">{value}</div>
    </div>
  )
}

const fmt = (v: number) => (v >= 1000 ? `${Number((v / 1000).toFixed(2))} s` : `${Math.round(v)} ms`)

function toSeq(m: Msg): SeqMessage {
  const from = m.from
  const to = m.kind === 'note' ? m.from : m.from === 'client' ? 'server' : 'client'
  const kind: SeqKind = m.kind === 'note' ? 'note' : m.kind === 'lost' ? 'error' : m.from === 'client' ? 'request' : 'response'
  const conn = m.conn > 0 ? `#${m.conn} · ` : ''
  const label = m.kind === 'lost' ? `${m.label} — yo‘qoldi` : m.retransmit ? `${m.label} (qayta)` : m.label
  const detail = m.kind === 'note' ? undefined : m.kind === 'lost' ? `${conn}${Math.round(m.sent)} ms da yuborildi, yetib bormadi` : `${conn}${Math.round(m.sent)} → ${Math.round(m.at)} ms`
  return { from, to, label, kind, detail }
}

export default function HttpView() {
  const [sc, setSc] = useState<HttpScenario | null>(HTTP_SCENARIOS[0])
  const [config, setConfig] = useState<HttpConfig>(HTTP_SCENARIOS[0].config)
  const [runner] = useState(() => new FiniteEngine(makeEngine(HTTP_SCENARIOS[0].config), (s: Readonly<HttpState>) => s.done))
  useEngine(runner)
  const player = usePlayer(runner, { ticksPerSecond: 2.5 })

  const reload = (next: HttpScenario | null, cfg: HttpConfig, seekTo = 0) => {
    player.pause()
    setSc(next)
    setConfig(cfg)
    runner.load(makeEngine(cfg))
    runner.seek(Math.min(seekTo, runner.maxTick))
  }
  // sozlama o'zgarsa — butun natija darhol ko'rinadi, qayta o'ynatish mumkin
  const change = (patch: Partial<HttpConfig>) => reload(null, { ...config, ...patch }, Number.MAX_SAFE_INTEGER)

  useVizAdapter({
    capture: () => {
      const d: Record<string, unknown> = { t: runner.tick, sc: sc?.id ?? null }
      if (!sc || sc.config !== config) d.cfg = config
      return d
    },
    apply: (d) => {
      const base = HTTP_SCENARIOS.find((x) => x.id === d.sc) ?? null
      if (isHttpConfig(d.cfg)) reload(null, { ...d.cfg }, sharedTick(d))
      else reload(base ?? HTTP_SCENARIOS[0], (base ?? HTTP_SCENARIOS[0]).config, sharedTick(d))
      if (d.play === true) player.play()
    },
  })

  const s = runner.state as HttpState
  const tl = s.timeline
  const now = nowOf(s)
  const cur = s.shown - 1
  const start = Math.max(0, Math.min(cur - (WINDOW - 4), tl.msgs.length - WINDOW))
  const windowMsgs = tl.msgs.slice(start, start + WINDOW).map(toSeq)
  const shownMsgs = tl.msgs.slice(0, s.shown)
  const lostSoFar = shownMsgs.filter((m) => m.kind === 'lost').length
  const connsSoFar = new Set(shownMsgs.filter((m) => m.conn > 0).map((m) => m.conn)).size
  const doneRes = tl.resources.filter((r) => r.done > 0 && r.done <= now).length

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ssenariylar">
        {HTTP_SCENARIOS.map((x) => (
          <button key={x.id} aria-pressed={x.id === sc?.id} title={x.summary} onClick={() => reload(x, x.config)} className="chip">
            {x.title}
          </button>
        ))}
      </div>
      <PlayerControls engine={runner} player={player} unit="paket" />
      <NarrativeBanner scenario={sc && sc.config === config ? sc : null} tick={runner.tick} onSeek={(x) => runner.seek(x)} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Vaqt" value={fmt(now)} hint="Oxirgi ko‘rsatilgan paket kelgan vaqt" />
        <Stat label="Sahifa yuklanishi" value={s.done ? fmt(tl.total) : '…'} hint="Oxirgi resurs kelgan vaqt (to‘liq simulyatsiya)" />
        <Stat label="RTT’lar" value={s.done ? tl.rtts : '…'} hint={`Yuklanish ÷ RTT (${config.rttMs} ms)`} />
        <Stat label="Resurslar" value={`${doneRes} / ${tl.resources.length}`} />
        <Stat label="Ulanishlar" value={`${connsSoFar} / ${tl.conns.length}`} hint="Ochilgan TCP ulanishlar" />
        <Stat label="Yo‘qolgan paketlar" value={`${lostSoFar} / ${tl.lost}`} />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-4">
          <section className="card flex flex-col gap-2 p-4" aria-label="Ketma-ketlik diagrammasi">
            <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h3 className="text-sm font-semibold">Paketlar</h3>
              <span className="text-xs text-slate-500">
                {HTTP_LABEL[config.http]} · {TLS_LABEL[config.tls]} · RTT {config.rttMs} ms
              </span>
              <span className="ml-auto font-mono text-[11px] text-slate-500 tabular-nums">
                {tl.msgs.length === 0 ? '' : `${start + 1}–${Math.min(start + WINDOW, tl.msgs.length)} / ${tl.msgs.length}`}
              </span>
            </header>
            {s.shown === 0 && <p className="text-xs text-slate-500">Hali hech narsa yuborilmagan. “Play” ni bosing yoki qadamlab yuring.</p>}
            <SequenceDiagram
              title="Brauzer va server orasidagi paketlar"
              participants={[
                { id: 'client', label: 'Brauzer', sub: 'klient' },
                { id: 'server', label: 'Server', sub: 'example.uz:443' },
              ]}
              messages={windowMsgs}
              current={cur - start}
              future="hide"
              colWidth={300}
              onSelect={(i) => runner.seek(start + i + 1)}
            />
          </section>

          <section className="card flex flex-col gap-2 p-4" aria-label="Waterfall">
            <header className="flex flex-wrap items-baseline gap-x-3">
              <h3 className="text-sm font-semibold">Sahifa yuklanishi (waterfall)</h3>
              <span className="text-xs text-slate-500">Har qator — bitta resurs, ustiga olib boring — bosqichlar vaqti</span>
            </header>
            <Waterfall resources={tl.resources} total={tl.total} now={s.done ? tl.total : now} rttMs={config.rttMs} />
          </section>
        </div>

        <div className="flex flex-col gap-3">
          <HttpControls config={config} onChange={change} />
          <ComparePanel config={config} onOpen={change} />
        </div>
      </div>
    </div>
  )
}
