import type { SimulationModel } from '@/engine'

/**
 * Chekli model: sahifa yuklanishi paketma-paket. `simulate()` butun vaqt chizig'ini oldindan
 * hisoblaydi (diskret hodisalar navbati), dvigatel esa har tick'da bitta xabarni "ochadi".
 *
 * Soddalashtirishlar: har xabar — bitta mantiqiy paket (javob qancha katta bo'lmasin);
 * barcha javoblar bitta umumiy kanal (bandwidth) orqali navbat bilan uzatiladi; slow start yo'q;
 * yo'qolgan paket RTO'dan keyin qayta yuboriladi, bir ulanishdagi keyingi paketlar esa
 * tartib (in-order delivery) tufayli uni kutadi — TCP darajasidagi head-of-line blocking.
 */

export type TlsMode = 'none' | 'tls12' | 'tls13'
export type HttpVersion = 'h1' | 'h2'

export interface HttpConfig {
  rttMs: number
  bandwidthMbps: number
  /** Har paketning yo'qolish ehtimoli, foizda. */
  lossPct: number
  tls: TlsMode
  http: HttpVersion
  /** HTTP/1.1 da bitta serverga parallel ulanishlar (brauzerlarda 6). */
  maxConns: number
  /** HTTP/1.1 keep-alive: o'chiq bo'lsa har so'rovdan keyin ulanish yopiladi. */
  keepAlive: boolean
  htmlKb: number
  /** HTML ichidan topiladigan resurslar (CSS, JS, rasmlar). */
  resources: number
  resourceKb: number
  serverMs: number
  /** Yo'qotishlar uchun deterministik seed. */
  seed: number
}

export type MsgKind = 'tcp' | 'tls' | 'request' | 'response' | 'lost' | 'close' | 'note'
export type Side = 'client' | 'server'

export interface Msg {
  /** Xabar qabul qilingan (yoki yo'qolgan) vaqt, ms. */
  at: number
  sent: number
  from: Side
  kind: MsgKind
  label: string
  /** 0 — ulanishga bog'liq bo'lmagan izoh. */
  conn: number
  /** Qaysi resursga tegishli (−1 — yo'q). */
  res: number
  retransmit: boolean
}

export type Phase = 'queue' | 'tcp' | 'tls' | 'wait' | 'download'

export interface Segment {
  phase: Phase
  from: number
  to: number
}

export interface Resource {
  id: number
  name: string
  kb: number
  discovered: number
  conn: number
  reqSent: number
  firstByte: number
  done: number
  segments: Segment[]
}

export interface ConnInfo {
  id: number
  start: number
  tcpDone: number
  ready: number
  /** Shu ulanishda bajarilgan so'rovlar. */
  used: number
  closedAt: number
}

export interface Timeline {
  msgs: Msg[]
  resources: Resource[]
  conns: ConnInfo[]
  total: number
  lost: number
  /** Yuklanishning necha RTT ga teng bo'lgani (taxminiy). */
  rtts: number
}

export interface HttpState {
  config: HttpConfig
  timeline: Timeline
  shown: number
  done: boolean
}

export const LIMITS = {
  rttMs: [10, 800],
  bandwidthMbps: [1, 200],
  lossPct: [0, 20],
  maxConns: [1, 6],
  htmlKb: [1, 500],
  resources: [0, 40],
  resourceKb: [1, 500],
  serverMs: [0, 300],
} as const

export const TLS_LABEL: Record<TlsMode, string> = { none: 'TLS yo‘q', tls12: 'TLS 1.2', tls13: 'TLS 1.3' }
export const HTTP_LABEL: Record<HttpVersion, string> = { h1: 'HTTP/1.1', h2: 'HTTP/2' }
export const PHASE_LABEL: Record<Phase, string> = {
  queue: 'Navbat',
  tcp: 'TCP ulanish',
  tls: 'TLS',
  wait: 'Kutish (TTFB)',
  download: 'Yuklab olish',
}

/** Birinchi so'rovgacha ketadigan to'liq aylanishlar: TCP 1 + TLS (1.3 → 1, 1.2 → 2). */
export function handshakeRtts(tls: TlsMode): number {
  return 1 + (tls === 'tls13' ? 1 : tls === 'tls12' ? 2 : 0)
}

/** Ma'lumot paketlari uchun qayta yuborish taymeri (Linux'dagi 200 ms minimumiga yaqin). */
export const rtoFor = (rttMs: number) => rttMs + 200
/** SYN va SYN-ACK uchun boshlang'ich RTO (RFC 6298). */
export const SYN_RTO = 1000

export function resourceName(i: number): string {
  if (i === 0) return '/index.html'
  if (i === 1) return '/style.css'
  if (i === 2) return '/app.js'
  return `/img/${i - 2}.webp`
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Conn extends ConnInfo {
  opening: boolean
  busy: boolean
  closed: boolean
  upLast: number
  downLast: number
}

const round = (v: number) => Math.round(v * 10) / 10

export function simulate(cfg: HttpConfig): Timeline {
  const rng = mulberry32(cfg.seed)
  const half = cfg.rttMs / 2
  const p = cfg.lossPct / 100
  const rto = rtoFor(cfg.rttMs)
  const msgs: (Msg & { seq: number })[] = []
  const queue: { time: number; seq: number; run: () => void }[] = []
  let seq = 0
  let lost = 0
  let linkFree = 0
  let total = 0
  const conns: Conn[] = []
  const pending: number[] = []
  const resources: Resource[] = [{ id: 0, name: resourceName(0), kb: cfg.htmlKb, discovered: 0, conn: 0, reqSent: 0, firstByte: 0, done: 0, segments: [] }]
  for (let i = 1; i <= cfg.resources; i++) resources.push({ id: i, name: resourceName(i), kb: cfg.resourceKb, discovered: -1, conn: 0, reqSent: 0, firstByte: 0, done: 0, segments: [] })

  const at = (time: number, run: () => void) => queue.push({ time, seq: seq++, run })
  const push = (m: Omit<Msg, 'retransmit'> & { retransmit?: boolean }) => msgs.push({ retransmit: false, ...m, at: round(m.at), sent: round(m.sent), seq: seq++ })

  /**
   * Paketni yuborish: yo'qolsa RTO'dan keyin qayta yuboriladi; bitta ulanish va yo'nalishda
   * paketlar tartib bilan yetkaziladi (oldingisi kelmaguncha keyingisi ilovaga berilmaydi).
   */
  const transmit = (
    c: Conn,
    from: Side,
    kind: MsgKind,
    label: string,
    t: number,
    opts: { rto?: number; txMs?: number; res?: number; lossy?: boolean },
    onArrive: (arrive: number, firstByte: number) => void,
  ) => {
    const tx = opts.txMs ?? 0
    const timeout = opts.rto ?? rto
    let send = t
    let attempts = 0
    while (opts.lossy !== false && p > 0 && attempts < 4 && rng() < p) {
      push({ at: send + tx + half, sent: send, from, kind: 'lost', label, conn: c.id, res: opts.res ?? -1 })
      lost++
      send += timeout
      attempts++
    }
    const key = from === 'client' ? 'upLast' : 'downLast'
    const prev = c[key]
    const arrive = Math.max(send + tx + half, prev)
    c[key] = arrive
    const firstByte = Math.min(arrive, Math.max(t + half, prev))
    push({ at: arrive, sent: send, from, kind, label, conn: c.id, res: opts.res ?? -1, retransmit: attempts > 0 })
    at(arrive, () => onArrive(arrive, firstByte))
  }

  const ready = (c: Conn, t: number) => {
    c.ready = t
    c.opening = false
    dispatch(t)
  }

  const openConn = (t: number) => {
    const c: Conn = { id: conns.length + 1, start: t, tcpDone: 0, ready: 0, used: 0, closedAt: -1, opening: true, busy: false, closed: false, upLast: 0, downLast: 0 }
    conns.push(c)
    transmit(c, 'client', 'tcp', 'SYN', t, { rto: SYN_RTO }, (a) => {
      transmit(c, 'server', 'tcp', 'SYN-ACK', a, { rto: SYN_RTO }, (b) => {
        c.tcpDone = b
        if (cfg.tls === 'none') {
          push({ at: b + half, sent: b, from: 'client', kind: 'tcp', label: 'ACK', conn: c.id, res: -1 })
          ready(c, b)
        } else if (cfg.tls === 'tls13') {
          transmit(c, 'client', 'tls', 'ACK + ClientHello (key_share)', b, {}, (d) => {
            transmit(c, 'server', 'tls', 'ServerHello, sertifikat, Finished', d, {}, (e) => ready(c, e))
          })
        } else {
          transmit(c, 'client', 'tls', 'ACK + ClientHello', b, {}, (d) => {
            transmit(c, 'server', 'tls', 'ServerHello, sertifikat, HelloDone', d, {}, (e) => {
              transmit(c, 'client', 'tls', 'ClientKeyExchange, Finished', e, {}, (f) => {
                transmit(c, 'server', 'tls', 'ChangeCipherSpec, Finished', f, {}, (g) => ready(c, g))
              })
            })
          })
        }
      })
    })
  }

  const close = (c: Conn, t: number) => {
    c.closed = true
    c.closedAt = t
    push({ at: t, sent: t - half, from: 'server', kind: 'close', label: 'FIN (Connection: close)', conn: c.id, res: -1 })
    push({ at: t + half, sent: t, from: 'client', kind: 'close', label: 'FIN + ACK', conn: c.id, res: -1 })
  }

  const request = (c: Conn, r: Resource, t: number) => {
    const first = c.used === 0
    c.used++
    c.busy = true
    r.conn = c.id
    r.reqSent = round(t)
    const clip = (phase: Phase, from: number, to: number) => {
      const a = Math.max(from, r.discovered)
      if (to > a) r.segments.push({ phase, from: round(a), to: round(to) })
    }
    if (first) {
      clip('queue', r.discovered, c.start)
      clip('tcp', c.start, c.tcpDone)
      if (cfg.tls !== 'none') clip('tls', c.tcpDone, c.ready)
      clip('queue', c.ready, t)
    } else clip('queue', r.discovered, t)

    const stream = cfg.http === 'h2' ? ` (oqim ${2 * r.id + 1})` : ''
    const finished = first && cfg.tls === 'tls13' ? 'Finished + ' : ''
    const verb = cfg.http === 'h2' ? 'HEADERS GET' : 'GET'
    transmit(c, 'client', 'request', `${finished}${verb} ${r.name}${stream}`, t, { res: r.id }, (arrive) => {
      at(arrive + cfg.serverMs, () => {
        const readyAt = arrive + cfg.serverMs
        const tx = (r.kb * 8) / cfg.bandwidthMbps
        const start = Math.max(readyAt, linkFree)
        linkFree = start + tx
        const label = cfg.http === 'h2' ? `DATA ${r.name}${stream} · ${r.kb} KB` : `200 OK ${r.name} · ${r.kb} KB`
        transmit(c, 'server', 'response', label, start, { txMs: tx, res: r.id }, (done, firstByte) => {
          r.firstByte = round(firstByte)
          r.done = round(done)
          clip('wait', t, firstByte)
          clip('download', firstByte, done)
          c.busy = false
          if (cfg.http === 'h1' && !cfg.keepAlive) close(c, done)
          if (r.id === 0 && resources.length > 1) {
            push({ at: done, sent: done, from: 'client', kind: 'note', label: `HTML o‘qildi: ${resources.length - 1} ta resurs topildi`, conn: 0, res: 0 })
            for (const x of resources.slice(1)) {
              x.discovered = round(done)
              pending.push(x.id)
            }
          }
          if (resources.every((x) => x.done > 0)) {
            total = done
            push({ at: done, sent: done, from: 'client', kind: 'note', label: `Sahifa yuklandi: ${Math.round(done)} ms`, conn: 0, res: -1 })
          }
          dispatch(done)
        })
      })
    })
  }

  const dispatch = (t: number) => {
    if (pending.length === 0) return
    if (cfg.http === 'h2') {
      const c = conns.find((x) => !x.closed)
      if (!c) return openConn(t)
      if (c.opening) return
      while (pending.length > 0) request(c, resources[pending.shift()!], t)
      return
    }
    for (const c of conns) {
      if (pending.length === 0) break
      if (!c.closed && !c.opening && !c.busy) request(c, resources[pending.shift()!], t)
    }
    let live = conns.filter((x) => !x.closed).length
    let opening = conns.filter((x) => !x.closed && x.opening).length
    while (pending.length > opening && live < cfg.maxConns) {
      openConn(t)
      live++
      opening++
    }
  }

  pending.push(0)
  dispatch(0)
  let guard = 0
  while (queue.length > 0 && guard++ < 20000) {
    let k = 0
    for (let i = 1; i < queue.length; i++) {
      const a = queue[i]
      const b = queue[k]
      if (a.time < b.time || (a.time === b.time && a.seq < b.seq)) k = i
    }
    const [ev] = queue.splice(k, 1)
    ev.run()
  }

  msgs.sort((a, b) => a.at - b.at || a.seq - b.seq)
  return {
    msgs: msgs.map(({ seq: _seq, ...m }) => m),
    resources,
    conns: conns.map(({ id, start, tcpDone, ready: r, used, closedAt }) => ({ id, start: round(start), tcpDone: round(tcpDone), ready: round(r), used, closedAt: round(closedAt) })),
    total: round(total),
    lost,
    rtts: Math.round((total / cfg.rttMs) * 10) / 10,
  }
}

export const httpModel: SimulationModel<HttpState, HttpConfig> = {
  id: 'http',
  init: (config) => {
    const cfg = structuredClone(config)
    const timeline = simulate(cfg)
    return { config: cfg, timeline, shown: 0, done: timeline.msgs.length === 0 }
  },
  onTick: (s) => {
    if (s.done) return
    s.shown++
    if (s.shown >= s.timeline.msgs.length) s.done = true
  },
}

/** Joriy vaqt: oxirgi ko'rsatilgan xabar vaqti. */
export function nowOf(s: Readonly<HttpState>): number {
  return s.shown > 0 ? s.timeline.msgs[s.shown - 1].at : 0
}

// --- Tekshiruv ---

const inRange = (v: unknown, [lo, hi]: readonly [number, number]) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi

export function isHttpConfig(v: unknown): v is HttpConfig {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  return (
    (Object.keys(LIMITS) as (keyof typeof LIMITS)[]).every((k) => inRange(o[k], LIMITS[k])) &&
    (o.tls === 'none' || o.tls === 'tls12' || o.tls === 'tls13') &&
    (o.http === 'h1' || o.http === 'h2') &&
    typeof o.keepAlive === 'boolean' &&
    Number.isInteger(o.seed)
  )
}
