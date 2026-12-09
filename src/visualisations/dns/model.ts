import type { SimulationModel } from '@/engine'

/**
 * Chekli model: DNS so'rovlari ketma-ketligi. `simulate()` butun vaqt chizig'ini oldindan hisoblaydi:
 * brauzer keshi → OS (stub resolver) keshi → rekursiv resolver keshi → root → TLD → authoritative.
 * Har kesh yozuvi o'z TTL'i bilan saqlanadi; quyi keshlar resolverdan **qolgan** TTL'ni oladi.
 * Dvigatel har tick'da bitta xabarni ochadi.
 */

export type RecordType = 'A' | 'CNAME'
export type CacheType = 'A' | 'CNAME' | 'NS' | 'NX'
export type Layer = 'browser' | 'os' | 'resolver'
export type Party = 'browser' | 'os' | 'resolver' | 'root' | 'tld' | 'auth'

export interface DnsRecord {
  name: string
  type: RecordType
  value: string
  /** Soniya. */
  ttl: number
}

export interface DnsChange {
  /** Soniya. */
  at: number
  name: string
  value: string
  ttl?: number
}

export interface DnsQuery {
  /** Soniya (simulyatsiya boshidan). */
  at: number
  name: string
}

export interface DnsConfig {
  records: DnsRecord[]
  changes: DnsChange[]
  queries: DnsQuery[]
  /** Boshqa klientlar avvalroq so'ragan nomlar: resolver keshida 30 s oldin paydo bo'lgan. */
  warm: string[]
  browserCache: boolean
  osCache: boolean
  /** Borib-kelish vaqtlari, ms. */
  latency: { os: number; resolver: number; root: number; tld: number; auth: number }
  /** Negative cache (NXDOMAIN) TTL — zonaning SOA minimum qiymati, s. */
  negativeTtl: number
  /** Brauzer DNS keshi TTL'dan qat'i nazar shuncha soniyadan oshmaydi (Chrome ~60 s). */
  browserMaxTtl: number
}

export type MsgKind = 'query' | 'answer' | 'referral' | 'nx' | 'hit' | 'miss' | 'note' | 'change'

export interface Msg {
  /** Kelgan vaqti, ms. */
  at: number
  from: Party
  to: Party
  kind: MsgKind
  label: string
  detail?: string
  /** Qaysi so'rovga tegishli (−1 — yo'q). */
  lookup: number
}

export interface CacheEntry {
  layer: Layer
  name: string
  type: CacheType
  value: string
  /** Saqlangandagi TTL, s. */
  ttl: number
  storedAt: number
  expiresAt: number
}

export type Source = Layer | 'auth'

export interface Lookup {
  name: string
  start: number
  end: number
  /** null — NXDOMAIN. */
  ips: string[] | null
  chain: string[]
  servedBy: Source
  /** Resolverdan tashqariga ketgan so'rovlar (root, TLD, authoritative). */
  upstream: number
  /** Javob shu paytdagi authoritative ma'lumotdan farq qiladi (eski kesh). */
  stale: boolean
}

export interface Timeline {
  msgs: Msg[]
  cache: CacheEntry[]
  lookups: Lookup[]
}

export interface DnsState {
  config: DnsConfig
  timeline: Timeline
  shown: number
  done: boolean
}

export const NS_TTL = { tld: 172_800, zone: 86_400 }
export const LAYER_LABEL: Record<Layer, string> = { browser: 'Brauzer', os: 'OS', resolver: 'Resolver' }
export const SOURCE_LABEL: Record<Source, string> = { browser: 'brauzer keshi', os: 'OS keshi', resolver: 'resolver keshi', auth: 'authoritative' }

/** `www.example.uz` → `example.uz` (soddalashtirish: zona — oxirgi ikki yorliq). */
export function zoneOf(name: string): string {
  return name.split('.').slice(-2).join('.')
}
export function tldOf(name: string): string {
  return name.split('.').slice(-1)[0]
}
export const nsOf = (zone: string) => `ns1.${zone}`
export const tldServer = (tld: string) => `a.dns.${tld}`

export function fmtTime(ms: number): string {
  const s = Math.round(ms / 1000)
  if (Math.abs(ms) < 1000) return `${Math.round(ms)} ms`
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  return s % 60 === 0 ? `${m} min` : `${m} min ${s % 60} s`
}

export function fmtTtl(s: number): string {
  if (s >= 3600) {
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    return `${h} soat${m ? ` ${m} min` : ''}`
  }
  if (s >= 60) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`
  return `${s} s`
}

/** `t` paytda kesh qatlamida yashayotgan yozuv (eng oxirgi saqlangani). */
export function cached(cache: readonly CacheEntry[], layer: Layer, name: string, type: CacheType, t: number): CacheEntry | null {
  for (let i = cache.length - 1; i >= 0; i--) {
    const e = cache[i]
    if (e.layer === layer && e.name === name && e.type === type && e.storedAt <= t) return e.expiresAt > t ? e : null
  }
  return null
}

/** Har (qatlam, nom, tur) uchun `t` paytdagi oxirgi yozuv — muddati tugagani ham. */
export function cacheView(cache: readonly CacheEntry[], t: number): CacheEntry[] {
  const seen = new Map<string, CacheEntry>()
  for (const e of cache) if (e.storedAt <= t) seen.set(`${e.layer}|${e.name}|${e.type}`, e)
  return [...seen.values()]
}

export const remainingTtl = (e: CacheEntry, t: number) => Math.max(0, Math.ceil((e.expiresAt - t) / 1000))

interface Answer {
  /** CNAME va A yozuvlari, qolgan TTL bilan. */
  recs: { name: string; type: RecordType; value: string; ttl: number }[]
  nx: boolean
  nxTtl: number
}

export function simulate(cfg: DnsConfig): Timeline {
  const msgs: (Msg & { seq: number })[] = []
  const cache: CacheEntry[] = []
  const lookups: Lookup[] = []
  let seq = 0
  let lookupIdx = -1
  let silent = false
  const records = cfg.records.map((r) => ({ ...r }))
  const changes = [...cfg.changes].sort((a, b) => a.at - b.at)
  let nextChange = 0

  const push = (m: Omit<Msg, 'lookup'>) => {
    if (!silent) msgs.push({ ...m, at: Math.round(m.at * 10) / 10, lookup: lookupIdx, seq: seq++ })
  }
  const store = (layer: Layer, name: string, type: CacheType, value: string, ttl: number, t: number) => {
    if (ttl <= 0) return
    cache.push({ layer, name, type, value, ttl, storedAt: t, expiresAt: t + ttl * 1000 })
  }
  const applyChanges = (t: number) => {
    while (nextChange < changes.length && changes[nextChange].at * 1000 <= t) {
      const c = changes[nextChange++]
      const r = records.find((x) => x.name === c.name)
      if (r) {
        r.value = c.value
        if (c.ttl !== undefined) r.ttl = c.ttl
      } else records.push({ name: c.name, type: 'A', value: c.value, ttl: c.ttl ?? 300 })
      push({ at: c.at * 1000, from: 'auth', to: 'auth', kind: 'change', label: `Admin: ${c.name} → ${c.value}${c.ttl !== undefined ? ` (TTL ${c.ttl} s)` : ''}` })
    }
  }

  /** Kesh qatlamidan to'liq javob (CNAME zanjiri bo'ylab) — biror bo'g'in yo'q bo'lsa null. */
  const fromCache = (layer: Layer, name: string, t: number): Answer | null => {
    const recs: Answer['recs'] = []
    let cur = name
    for (let i = 0; i < 8; i++) {
      const nx = cached(cache, layer, cur, 'NX', t)
      if (nx) return { recs, nx: true, nxTtl: remainingTtl(nx, t) }
      const a = cached(cache, layer, cur, 'A', t)
      if (a) {
        recs.push({ name: cur, type: 'A', value: a.value, ttl: remainingTtl(a, t) })
        return { recs, nx: false, nxTtl: 0 }
      }
      const c = cached(cache, layer, cur, 'CNAME', t)
      if (!c) return null
      recs.push({ name: cur, type: 'CNAME', value: c.value, ttl: remainingTtl(c, t) })
      cur = c.value
    }
    return null
  }

  const storeAnswer = (layer: Layer, ans: Answer, name: string, t: number, cap = Infinity) => {
    for (const r of ans.recs) store(layer, r.name, r.type, r.value, Math.min(r.ttl, cap), t)
    if (ans.nx) store(layer, ans.recs.length ? ans.recs[ans.recs.length - 1].value : name, 'NX', 'NXDOMAIN', Math.min(ans.nxTtl, cap), t)
  }

  const describe = (ans: Answer) => {
    const parts = ans.recs.map((r) => (r.type === 'CNAME' ? `CNAME ${r.value}` : `A ${r.value}`))
    if (ans.nx) parts.push('NXDOMAIN')
    return parts.join(' → ')
  }
  const ttlNote = (ans: Answer) => {
    const t = ans.recs.map((r) => r.ttl)
    if (ans.nx) t.push(ans.nxTtl)
    return `TTL ${Math.min(...t)} s`
  }

  /** Resolverning iterativ ishi; `t` — boshlanish, qaytaradi javob va tugash vaqti. */
  const iterate = (name: string, t0: number, stats: { upstream: number }): { ans: Answer; t: number } => {
    let t = t0
    const ans: Answer = { recs: [], nx: false, nxTtl: 0 }
    let cur = name
    for (let depth = 0; depth < 8; depth++) {
      // resolver keshi: shu nom bo'yicha qism-javob
      const part = fromCache('resolver', cur, t)
      if (part) {
        ans.recs.push(...part.recs)
        ans.nx = part.nx
        ans.nxTtl = part.nxTtl
        return { ans, t }
      }
      const c = cached(cache, 'resolver', cur, 'CNAME', t)
      if (c) {
        ans.recs.push({ name: cur, type: 'CNAME', value: c.value, ttl: remainingTtl(c, t) })
        cur = c.value
        continue
      }
      const zone = zoneOf(cur)
      const tld = tldOf(cur)
      const L = cfg.latency
      if (!cached(cache, 'resolver', zone, 'NS', t)) {
        if (!cached(cache, 'resolver', tld, 'NS', t)) {
          stats.upstream++
          push({ at: t + L.root / 2, from: 'resolver', to: 'root', kind: 'query', label: `A? ${cur}`, detail: 'root server (.)' })
          t += L.root
          push({ at: t, from: 'root', to: 'resolver', kind: 'referral', label: `Bilmayman: .${tld} → ${tldServer(tld)}`, detail: `NS, TTL ${fmtTtl(NS_TTL.tld)}` })
          store('resolver', tld, 'NS', tldServer(tld), NS_TTL.tld, t)
        }
        stats.upstream++
        push({ at: t + L.tld / 2, from: 'resolver', to: 'tld', kind: 'query', label: `A? ${cur}`, detail: tldServer(tld) })
        t += L.tld
        const exists = records.some((r) => zoneOf(r.name) === zone)
        if (!exists) {
          push({ at: t, from: 'tld', to: 'resolver', kind: 'nx', label: `NXDOMAIN: ${zone} ro‘yxatda yo‘q`, detail: `TTL ${cfg.negativeTtl} s` })
          ans.nx = true
          ans.nxTtl = cfg.negativeTtl
          store('resolver', cur, 'NX', 'NXDOMAIN', cfg.negativeTtl, t)
          return { ans, t }
        }
        push({ at: t, from: 'tld', to: 'resolver', kind: 'referral', label: `${zone} → ${nsOf(zone)}`, detail: `NS, TTL ${fmtTtl(NS_TTL.zone)}` })
        store('resolver', zone, 'NS', nsOf(zone), NS_TTL.zone, t)
      }
      stats.upstream++
      push({ at: t + L.auth / 2, from: 'resolver', to: 'auth', kind: 'query', label: `A? ${cur}`, detail: nsOf(zone) })
      t += L.auth
      // authoritative javobi: bir zonadagi CNAME zanjirini bitta javobda beradi
      const got: Answer['recs'] = []
      let nx = false
      let n = cur
      for (let k = 0; k < 8; k++) {
        const r = records.find((x) => x.name === n)
        if (!r) {
          nx = true
          break
        }
        got.push({ name: r.name, type: r.type, value: r.value, ttl: r.ttl })
        if (r.type === 'A' || zoneOf(r.value) !== zone) break
        n = r.value
      }
      const reply: Answer = { recs: got, nx, nxTtl: nx ? cfg.negativeTtl : 0 }
      push({ at: t, from: 'auth', to: 'resolver', kind: nx ? 'nx' : 'answer', label: describe(reply), detail: `${nsOf(zone)} · ${ttlNote(reply)}` })
      storeAnswer('resolver', reply, cur, t)
      ans.recs.push(...got)
      if (nx) {
        ans.nx = true
        ans.nxTtl = cfg.negativeTtl
        return { ans, t }
      }
      const last = got[got.length - 1]
      if (last.type === 'A') return { ans, t }
      cur = last.value // CNAME boshqa zonaga — iteratsiya davom etadi
    }
    return { ans, t }
  }

  const truth = (name: string): string[] | null => {
    const out: string[] = []
    let n = name
    for (let k = 0; k < 8; k++) {
      const r = records.find((x) => x.name === n)
      if (!r) return null
      if (r.type === 'A') {
        out.push(r.value)
        return out
      }
      n = r.value
    }
    return null
  }
  const finalIps = (ans: Answer) => (ans.nx ? null : ans.recs.filter((r) => r.type === 'A').map((r) => r.value))

  // boshqa klientlar avvalroq so'ragan nomlar
  silent = true
  for (const name of cfg.warm) iterate(name, -30_000, { upstream: 0 })
  silent = false

  let clock = 0
  const queries = [...cfg.queries].sort((a, b) => a.at - b.at)
  for (const q of queries) {
    let t = Math.max(q.at * 1000, clock)
    applyChanges(t)
    lookupIdx = lookups.length
    const stats = { upstream: 0 }
    const start = t
    const L = cfg.latency
    let ans: Answer | null = null
    let servedBy: Source = 'auth'

    const fromBrowser = cfg.browserCache ? fromCache('browser', q.name, t) : null
    push({ at: t, from: 'browser', to: 'browser', kind: fromBrowser ? 'hit' : 'miss', label: `${fmtTime(t)}: ${q.name} — brauzer keshi: ${fromBrowser ? 'bor' : cfg.browserCache ? 'yo‘q' : 'o‘chiq'}` })
    if (fromBrowser) {
      ans = fromBrowser
      servedBy = 'browser'
    } else {
      push({ at: t + L.os / 2, from: 'browser', to: 'os', kind: 'query', label: `getaddrinfo("${q.name}")` })
      const fromOs = cfg.osCache ? fromCache('os', q.name, t + L.os / 2) : null
      if (fromOs) {
        t += L.os
        push({ at: t, from: 'os', to: 'browser', kind: 'hit', label: `OS keshidan: ${describe(fromOs)}`, detail: ttlNote(fromOs) })
        ans = fromOs
        servedBy = 'os'
      } else {
        push({ at: t + L.os / 2 + L.resolver / 2, from: 'os', to: 'resolver', kind: 'query', label: `A? ${q.name}`, detail: cfg.osCache ? 'OS keshida yo‘q' : 'OS keshi o‘chiq' })
        t += L.os / 2 + L.resolver / 2
        const hit = fromCache('resolver', q.name, t)
        let res: { ans: Answer; t: number }
        if (hit) {
          res = { ans: hit, t }
          servedBy = 'resolver'
        } else {
          push({ at: t, from: 'resolver', to: 'resolver', kind: 'miss', label: 'Resolver keshida to‘liq javob yo‘q' })
          res = iterate(q.name, t, stats)
          servedBy = stats.upstream > 0 ? 'auth' : 'resolver'
        }
        ans = res.ans
        t = res.t + L.resolver / 2
        push({ at: t, from: 'resolver', to: 'os', kind: ans.nx ? 'nx' : servedBy === 'resolver' ? 'hit' : 'answer', label: describe(ans), detail: `${servedBy === 'resolver' ? 'keshdan · ' : ''}${ttlNote(ans)}` })
        if (cfg.osCache) storeAnswer('os', ans, q.name, t)
        t += L.os / 2
        push({ at: t, from: 'os', to: 'browser', kind: ans.nx ? 'nx' : 'answer', label: ans.nx ? 'NXDOMAIN' : finalIps(ans)!.join(', ') })
      }
      if (cfg.browserCache) storeAnswer('browser', ans, q.name, t, cfg.browserMaxTtl)
    }
    const ips = finalIps(ans)
    const real = truth(q.name)
    const stale = JSON.stringify(ips) !== JSON.stringify(real)
    lookups.push({ name: q.name, start, end: t, ips, chain: ans.recs.map((r) => r.name), servedBy, upstream: stats.upstream, stale })
    push({
      at: t,
      from: 'browser',
      to: 'browser',
      kind: 'note',
      label: ips ? `${ips.join(', ')} — ${fmtTime(t - start)}${stale ? ' (eski manzil!)' : ''}` : `Sayt topilmadi — ${fmtTime(t - start)}`,
    })
    clock = t
  }
  lookupIdx = -1
  applyChanges(Infinity)

  msgs.sort((a, b) => a.at - b.at || a.seq - b.seq)
  return { msgs: msgs.map(({ seq: _s, ...m }) => m), cache, lookups }
}

export const dnsModel: SimulationModel<DnsState, DnsConfig> = {
  id: 'dns',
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

export function nowOf(s: Readonly<DnsState>): number {
  return s.shown > 0 ? s.timeline.msgs[s.shown - 1].at : 0
}

// --- Tekshiruv ---

export const MAX_QUERIES = 30
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isName = (v: unknown) => typeof v === 'string' && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v) && v.length <= 80
const isNum = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi

export function isDnsConfig(v: unknown): v is DnsConfig {
  if (!isObj(v)) return false
  const L = v.latency
  return (
    Array.isArray(v.records) &&
    v.records.length <= 20 &&
    v.records.every((r) => isObj(r) && isName(r.name) && (r.type === 'A' || r.type === 'CNAME') && typeof r.value === 'string' && r.value.length <= 80 && isNum(r.ttl, 1, 604_800)) &&
    Array.isArray(v.changes) &&
    v.changes.length <= 10 &&
    v.changes.every((c) => isObj(c) && isNum(c.at, 0, 86_400) && isName(c.name) && typeof c.value === 'string' && (c.ttl === undefined || isNum(c.ttl, 1, 604_800))) &&
    Array.isArray(v.queries) &&
    v.queries.length <= MAX_QUERIES &&
    v.queries.every((q) => isObj(q) && isNum(q.at, 0, 86_400) && isName(q.name)) &&
    Array.isArray(v.warm) &&
    v.warm.length <= 10 &&
    v.warm.every(isName) &&
    typeof v.browserCache === 'boolean' &&
    typeof v.osCache === 'boolean' &&
    isObj(L) &&
    (['os', 'resolver', 'root', 'tld', 'auth'] as const).every((k) => isNum(L[k], 0, 1000)) &&
    isNum(v.negativeTtl, 0, 86_400) &&
    isNum(v.browserMaxTtl, 0, 86_400)
  )
}
