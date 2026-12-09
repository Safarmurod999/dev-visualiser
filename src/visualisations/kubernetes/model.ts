import type { SimContext, SimulationModel } from '@/engine'
import { pushHistory } from '@/sim/requests'

/**
 * Kubernetes (24-qadam). Bitta Deployment (`web`) bir nechta node'da:
 *  - scheduler Pending pod'ni resurs (requests) yetadigan node'lardan eng bo'shiga qo'yadi;
 *  - pod hayoti: Pending → ContainerCreating → Running (ilova `startup` soniyada ishga tushadi) → Terminating;
 *    yiqilsa CrashLoopBackOff (kutish 1, 2, 4, 8, 16 s);
 *  - readiness probe bo'lsa pod Service'ga ilova tayyor bo'lgandagina qo'shiladi, bo'lmasa konteyner
 *    ishga tushishi bilan; liveness probe osilib qolgan konteynerni qayta ishga tushiradi;
 *  - rolling deploy (`maxSurge`, `maxUnavailable`), rollback;
 *  - HPA CPU (requests'ga nisbatan) bo'yicha, kamaytirish stabilizatsiya oynasi bilan;
 *  - cluster autoscaler: joy topilmagan Pending pod bo'lsa kechikish bilan yangi node.
 * Trafik deterministik: Service so'rovlarni endpoint'lar orasida teng bo'ladi.
 * Vaqt siqilgan: hamma kechikishlar soniyalarda (haqiqatda o'nlab soniya yoki daqiqa).
 */

export const TICK_MS = 100
export const TICKS_PER_SECOND = 1000 / TICK_MS
const DT = TICK_MS / 1000
const SAMPLE_EVERY = 5 // 0.5 s
const HISTORY_POINTS = 240
const PULL_S = 1
const RESTART_S = 0.5
const GRACE_S = 1
const NODE_NOT_READY_S = 2
const EVICT_S = 5
const HPA_SYNC_TICKS = 10
const LIVENESS_FAIL_S = 3
const READINESS_FAIL_S = 1
const PENDING_SCALE_UP_S = 2
const NODE_SCALE_DOWN_S = 15
const PROGRESS_DEADLINE_S = 12
const BACKOFF_MAX_S = 16
export const BASE_MEM = 150
const BASE_LATENCY = 20
const HPA_TOLERANCE = 0.1

export type Phase = 'Pending' | 'ContainerCreating' | 'Running' | 'CrashLoopBackOff' | 'Terminating'
export type NodeStatus = 'Ready' | 'NotReady' | 'Provisioning'

export interface Version {
  id: number
  image: string
  /** Ilova ishga tushishi bilan yiqiladi. */
  broken: boolean
  /** Xotira oqishi, MB/s. */
  leak: number
}

export interface KNode {
  name: string
  status: NodeStatus
  /** Holat o'zgargan payt (s). */
  since: number
  /** Provisioning tugaydigan payt. */
  readyAt: number
  /** Bo'sh bo'lgan payt (autoscaler kamaytirishi uchun), null — bo'sh emas. */
  emptySince: number | null
}

export interface Pod {
  id: number
  name: string
  version: number
  node: string | null
  phase: Phase
  createdAt: number
  /** ContainerCreating, CrashLoopBackOff va Terminating tugaydigan payt. */
  until: number
  /** Ilova so'rovlarga javob bera boshlaydigan payt (Running'da). */
  appReadyAt: number
  /** Service endpoint'larida (Ready). */
  ready: boolean
  /** Osilib qolgan payt, null — sog'lom. */
  hung: number | null
  restarts: number
  /** Oxirgi qayta ishga tushish yoki Pending sababi. */
  reason: string
  /** Xotira, MB. */
  mem: number
  /** CPU, millicore. */
  cpu: number
  /** Xizmat qilingan so'rov/s. */
  served: number
}

export interface K8sConfig {
  nodes: number
  /** Node'dagi ajratiladigan CPU (millicore) va xotira (MB). */
  nodeCpu: number
  nodeMem: number
  replicas: number
  cpuRequest: number
  cpuLimit: number
  memRequest: number
  memLimit: number
  /** Bitta so'rov/s uchun CPU, millicore. */
  cpuPerReq: number
  /** Ilova ishga tushish vaqti, s. */
  startup: number
  readiness: boolean
  liveness: boolean
  maxSurge: number
  maxUnavailable: number
  /** Kiruvchi trafik, so'rov/s. */
  rate: number
  hpa: boolean
  hpaMin: number
  hpaMax: number
  /** Maqsad CPU, requests'ga nisbatan %. */
  hpaTarget: number
  /** Kamaytirish stabilizatsiya oynasi, s. */
  stabilization: number
  autoscaler: boolean
  maxNodes: number
  /** Yangi node tayyor bo'lguncha, s. */
  provision: number
}

export type DeployKind = 'ok' | 'broken' | 'leak'

export type K8sInput =
  | { type: 'setTraffic'; rate: number; ramp?: number }
  | { type: 'scale'; replicas: number }
  | { type: 'setHpa'; on?: boolean; min?: number; max?: number; target?: number; stabilization?: number }
  | { type: 'setAutoscaler'; on?: boolean; maxNodes?: number }
  | { type: 'setProbes'; readiness?: boolean; liveness?: boolean }
  | { type: 'setStrategy'; maxSurge?: number; maxUnavailable?: number }
  | { type: 'deploy'; kind: DeployKind }
  | { type: 'rollback' }
  | { type: 'nodeDown'; node?: string }
  | { type: 'nodeUp'; node?: string }
  | { type: 'killPod'; pod?: string }
  | { type: 'hangPod'; pod?: string }

export interface HistoryPoint {
  t: number
  desired: number
  ready: number
  util: number
  target: number | null
  ok: number
  err: number
  pending: number
  notReady: number
}

export interface K8sState {
  config: K8sConfig
  nodes: KNode[]
  pods: Pod[]
  nextPod: number
  versions: Version[]
  dep: {
    version: number
    prev: number | null
    replicas: number
    /** Rollout boshlangan payt, null — rollout yo'q. */
    rollout: number | null
    lastProgress: number
    progressKey: string
    stalled: boolean
  }
  traffic: { rate: number; target: number; perSec: number }
  /** HPA tavsiyalari (stabilizatsiya oynasi uchun). */
  hpaRecs: { t: number; n: number }[]
  /** Hozirgi ko'rsatkichlar. */
  now: { ok: number; err: number; latency: number; util: number }
  totals: { ok: number; err: number }
  sample: { ok: number; err: number }
  history: HistoryPoint[]
}

// --- Yordamchilar ---

export const active = (s: K8sState) => s.pods.filter((p) => p.phase !== 'Terminating')
export const available = (p: Pod) => p.phase === 'Running' && p.ready
const nodeOf = (s: K8sState, p: Pod) => (p.node ? s.nodes.find((n) => n.name === p.node) : undefined)

/** Pod haqiqatan so'rovlarga javob bera oladimi. */
export function serving(s: K8sState, p: Pod, now: number): boolean {
  return p.phase === 'Running' && now >= p.appReadyAt && p.hung === null && nodeOf(s, p)?.status === 'Ready'
}

/** Node'ga band qilingan resurslar (requests bo'yicha; Terminating ham joy egallaydi). */
export function allocated(s: K8sState, node: string): { cpu: number; mem: number; pods: number } {
  const ps = s.pods.filter((p) => p.node === node)
  return { cpu: ps.length * s.config.cpuRequest, mem: ps.length * s.config.memRequest, pods: ps.length }
}

/**
 * Scheduler: filtrlash (node Ready, CPU va xotira requests'i sig'adi) + baholash (eng bo'sh node, LeastAllocated).
 * Mos node bo'lmasa sababini qaytaradi.
 */
export function pickNode(s: K8sState): { node: string } | { reason: string } {
  const c = s.config
  let best: { node: string; score: number } | null = null
  let noCpu = 0
  let noMem = 0
  let notReady = 0
  for (const n of s.nodes) {
    if (n.status !== 'Ready') {
      notReady++
      continue
    }
    const a = allocated(s, n.name)
    const freeCpu = c.nodeCpu - a.cpu
    const freeMem = c.nodeMem - a.mem
    const okCpu = freeCpu >= c.cpuRequest
    const okMem = freeMem >= c.memRequest
    if (!okCpu) noCpu++
    if (!okMem) noMem++
    if (!okCpu || !okMem) continue
    const score = ((freeCpu - c.cpuRequest) / c.nodeCpu + (freeMem - c.memRequest) / c.nodeMem) / 2
    if (!best || score > best.score) best = { node: n.name, score }
  }
  if (best) return { node: best.node }
  const parts: string[] = []
  if (noCpu) parts.push(`${noCpu} ta — CPU yetmaydi`)
  if (noMem) parts.push(`${noMem} ta — xotira yetmaydi`)
  if (notReady) parts.push(`${notReady} ta — tayyor emas`)
  return { reason: `0/${s.nodes.length} node mos: ${parts.join(', ')}` }
}

const backoff = (restarts: number) => Math.min(BACKOFF_MAX_S, 2 ** Math.max(0, restarts - 1))

function createPod(s: K8sState, now: number) {
  const id = s.nextPod++
  s.pods.push({
    id,
    name: `web-v${s.dep.version}-${id}`,
    version: s.dep.version,
    node: null,
    phase: 'Pending',
    createdAt: now,
    until: 0,
    appReadyAt: 0,
    ready: false,
    hung: null,
    restarts: 0,
    reason: '',
    mem: 0,
    cpu: 0,
    served: 0,
  })
}

function terminate(p: Pod, now: number) {
  p.phase = 'Terminating'
  p.ready = false
  p.until = now + GRACE_S
}

/** ReplicaSet o'chiradigan tartib: avval joylashmagan, keyin tayyor bo'lmagan, keyin eng yangisi. */
function deletionOrder(a: Pod, b: Pod): number {
  const rank = (p: Pod) => (p.phase === 'Pending' ? 0 : !available(p) ? 1 : 2)
  return rank(a) - rank(b) || b.createdAt - a.createdAt || b.id - a.id
}

function restart(p: Pod, now: number, reason: string, ctx: SimContext, immediate = false) {
  p.restarts++
  p.reason = reason
  p.ready = false
  p.hung = null
  p.mem = 0
  p.cpu = 0
  if (immediate) {
    p.phase = 'ContainerCreating'
    p.until = now + RESTART_S
  } else {
    p.phase = 'CrashLoopBackOff'
    p.until = now + backoff(p.restarts)
  }
  ctx.log(`${p.name}: ${reason} — qayta ishga tushirish #${p.restarts}${immediate ? '' : `, kutish ${backoff(p.restarts)} s (CrashLoopBackOff)`}`, 'warn')
}

// --- Tick qismlari ---

function nodesTick(s: K8sState, now: number, ctx: SimContext) {
  for (const n of s.nodes) {
    if (n.status === 'Provisioning' && now >= n.readyAt) {
      n.status = 'Ready'
      n.since = now
      ctx.log(`Yangi node ${n.name} tayyor — Pending pod’lar joylashtiriladi`)
    }
    if (n.status === 'NotReady') {
      const down = now - n.since
      for (const p of s.pods) {
        if (p.node !== n.name) continue
        if (down >= NODE_NOT_READY_S && p.ready) p.ready = false
      }
      if (down >= EVICT_S) {
        const evicted = s.pods.filter((p) => p.node === n.name)
        if (evicted.length) {
          s.pods = s.pods.filter((p) => p.node !== n.name)
          ctx.log(`${n.name} javob bermayapti: ${evicted.length} ta pod chiqarildi, ReplicaSet o‘rniga yangilarini yaratadi`, 'warn')
        }
      }
    }
  }
}

function reconcile(s: K8sState, now: number, ctx: SimContext) {
  const c = s.config
  const dep = s.dep
  const act = active(s)
  const cur = act.filter((p) => p.version === dep.version)
  const old = act.filter((p) => p.version !== dep.version)
  const desired = dep.replicas
  if (old.length === 0) {
    for (let i = cur.length; i < desired; i++) createPod(s, now)
    if (cur.length > desired) for (const p of [...cur].sort(deletionOrder).slice(0, cur.length - desired)) terminate(p, now)
  } else {
    const maxTotal = desired + c.maxSurge
    const minAvail = desired - c.maxUnavailable
    const toCreate = Math.min(maxTotal - act.length, desired - cur.length)
    for (let i = 0; i < toCreate; i++) createPod(s, now)
    // eski pod'larni kamaytirish: tayyor bo'lmaganlari bemalol, tayyorlari faqat maxUnavailable ruxsat bergancha
    let budget = act.filter(available).length - minAvail
    // yangi pod'lar desired'gacha yetmagan bo'lsa ham, jami desired'dan oshiq eskilarini olib tashlash mumkin
    for (const p of [...old].sort(deletionOrder)) {
      if (!available(p)) terminate(p, now)
      else if (budget > 0) {
        terminate(p, now)
        budget--
      }
    }
  }
  if (dep.rollout !== null) {
    const newAvail = active(s).filter((p) => p.version === dep.version && available(p)).length
    const oldLeft = active(s).filter((p) => p.version !== dep.version).length
    const key = `${newAvail}/${oldLeft}`
    if (key !== dep.progressKey) {
      dep.progressKey = key
      dep.lastProgress = now
    }
    if (oldLeft === 0 && newAvail >= desired) {
      ctx.log(`Rollout tugadi: ${desired} ta pod ${s.versions[dep.version - 1].image} da (${(now - dep.rollout).toFixed(1)} s)`)
      dep.rollout = null
      dep.stalled = false
    } else if (!dep.stalled && now - dep.lastProgress > PROGRESS_DEADLINE_S) {
      dep.stalled = true
      ctx.log(`Rollout to‘xtab qoldi (ProgressDeadlineExceeded): yangi pod’lar tayyor bo‘lmayapti`, 'error')
    }
  }
}

function podsTick(s: K8sState, now: number, ctx: SimContext) {
  const c = s.config
  for (const p of [...s.pods]) {
    const v = s.versions[p.version - 1]
    switch (p.phase) {
      case 'Terminating':
        if (now >= p.until) s.pods = s.pods.filter((x) => x !== p)
        break
      case 'Pending': {
        const r = pickNode(s)
        if ('node' in r) {
          p.node = r.node
          p.phase = 'ContainerCreating'
          p.until = now + PULL_S
          p.reason = ''
        } else if (p.reason !== r.reason) {
          if (!p.reason) ctx.log(`${p.name} Pending: ${r.reason}`, 'warn')
          p.reason = r.reason
        }
        break
      }
      case 'CrashLoopBackOff':
        if (now >= p.until) {
          p.phase = 'ContainerCreating'
          p.until = now + RESTART_S
        }
        break
      case 'ContainerCreating':
        if (nodeOf(s, p)?.status !== 'Ready') break
        if (now >= p.until) {
          p.phase = 'Running'
          p.appReadyAt = now + c.startup
          p.mem = BASE_MEM
          if (!c.readiness) p.ready = true
        }
        break
      case 'Running': {
        if (nodeOf(s, p)?.status !== 'Ready') break
        const started = now >= p.appReadyAt
        if (started && v.broken) {
          restart(p, now, 'Error: ilova ishga tushishda yiqildi (exit 1)', ctx)
          break
        }
        if (started && v.leak > 0) {
          p.mem += v.leak * DT
          if (p.mem > c.memLimit) {
            restart(p, now, `OOMKilled: xotira ${c.memLimit} MB limitdan oshdi`, ctx)
            break
          }
        }
        if (p.hung !== null) {
          if (c.liveness && now - p.hung >= LIVENESS_FAIL_S) {
            restart(p, now, 'Liveness probe javob olmadi', ctx, true)
            break
          }
          if (c.readiness && p.ready && now - p.hung >= READINESS_FAIL_S) {
            p.ready = false
            ctx.log(`${p.name}: readiness probe xato — Service’dan chiqarildi`, 'warn')
          }
        } else if (!p.ready && (c.readiness ? started : true)) p.ready = true
        break
      }
    }
  }
}

function hpaTick(s: K8sState, now: number, ctx: SimContext) {
  const c = s.config
  const avail = active(s).filter(available)
  if (avail.length === 0) return
  const cpu = avail.reduce((a, p) => a + p.cpu, 0)
  const util = (cpu / (avail.length * c.cpuRequest)) * 100
  const current = s.dep.replicas
  let rec = current
  if (Math.abs(util / c.hpaTarget - 1) > HPA_TOLERANCE) rec = Math.ceil(cpu / ((c.hpaTarget / 100) * c.cpuRequest))
  rec = Math.max(c.hpaMin, Math.min(c.hpaMax, rec))
  s.hpaRecs.push({ t: now, n: rec })
  s.hpaRecs = s.hpaRecs.filter((r) => r.t > now - c.stabilization)
  // ko'paytirish darhol, kamaytirish — oyna ichidagi eng katta tavsiyagacha
  const next = rec >= current ? rec : Math.min(current, Math.max(...s.hpaRecs.map((r) => r.n)))
  if (next !== current) {
    s.dep.replicas = next
    ctx.log(`HPA: CPU ${Math.round(util)}% (maqsad ${c.hpaTarget}%) → replikalar ${current} → ${next}`)
  }
}

function autoscalerTick(s: K8sState, now: number, ctx: SimContext) {
  const c = s.config
  const waiting = s.pods.some((p) => p.phase === 'Pending' && now - p.createdAt >= PENDING_SCALE_UP_S)
  const fits = c.cpuRequest <= c.nodeCpu && c.memRequest <= c.nodeMem
  if (waiting && fits && !s.nodes.some((n) => n.status === 'Provisioning') && s.nodes.length < c.maxNodes) {
    const name = nextNodeName(s)
    s.nodes.push({ name, status: 'Provisioning', since: now, readyAt: now + c.provision, emptySince: null })
    ctx.log(`Cluster autoscaler: Pending pod’lar uchun yangi node ${name} so‘raldi (~${c.provision} s)`)
  }
  for (const n of s.nodes) {
    if (n.status !== 'Ready') continue
    const empty = !s.pods.some((p) => p.node === n.name)
    if (!empty) n.emptySince = null
    else if (n.emptySince === null) n.emptySince = now
    else if (now - n.emptySince >= NODE_SCALE_DOWN_S && s.nodes.length > c.nodes) {
      s.nodes = s.nodes.filter((x) => x !== n)
      ctx.log(`Cluster autoscaler: ${n.name} ${NODE_SCALE_DOWN_S} s bo‘sh turdi — o‘chirildi`)
      return
    }
  }
}

function trafficTick(s: K8sState, now: number) {
  const c = s.config
  const tr = s.traffic
  if (tr.rate !== tr.target) {
    const step = tr.perSec * DT
    tr.rate = Math.abs(tr.target - tr.rate) <= step ? tr.target : tr.rate + Math.sign(tr.target - tr.rate) * step
  }
  for (const p of s.pods) {
    p.cpu = 0
    p.served = 0
  }
  const eps = s.pods.filter(available)
  const cap = c.cpuLimit / c.cpuPerReq
  let err = eps.length === 0 ? tr.rate : 0
  let ok = 0
  let latW = 0
  const per = eps.length ? tr.rate / eps.length : 0
  for (const p of eps) {
    if (!serving(s, p, now)) {
      err += per
      continue
    }
    const served = Math.min(per, cap)
    p.served = served
    p.cpu = served * c.cpuPerReq
    err += per - served
    ok += served
    latW += served * (BASE_LATENCY / (1 - Math.min(0.95, served / cap)))
  }
  const avail = active(s).filter(available)
  s.now = {
    ok,
    err,
    latency: ok > 0 ? latW / ok : 0,
    util: avail.length ? (avail.reduce((a, p) => a + p.cpu, 0) / (avail.length * c.cpuRequest)) * 100 : 0,
  }
  s.totals.ok += ok * DT
  s.totals.err += err * DT
  s.sample.ok += ok * DT
  s.sample.err += err * DT
}

function nextNodeName(s: K8sState): string {
  for (let i = 1; ; i++) {
    const name = `node-${i}`
    if (!s.nodes.some((n) => n.name === name)) return name
  }
}

function findPod(s: K8sState, name: string | undefined): Pod | undefined {
  if (name) return s.pods.find((p) => p.name === name && p.phase !== 'Terminating')
  return s.pods.find((p) => p.phase === 'Running' && p.hung === null && p.ready) ?? s.pods.find((p) => p.phase === 'Running')
}

export const k8sModel: SimulationModel<K8sState, K8sConfig, K8sInput> = {
  id: 'kubernetes',
  init: (config) => {
    const cfg = structuredClone(config)
    const s: K8sState = {
      config: cfg,
      nodes: Array.from({ length: cfg.nodes }, (_, i) => ({ name: `node-${i + 1}`, status: 'Ready' as NodeStatus, since: 0, readyAt: 0, emptySince: null })),
      pods: [],
      nextPod: 1,
      versions: [{ id: 1, image: 'web:1.0', broken: false, leak: 0 }],
      dep: { version: 1, prev: null, replicas: cfg.hpa ? Math.max(cfg.hpaMin, Math.min(cfg.hpaMax, cfg.replicas)) : cfg.replicas, rollout: null, lastProgress: 0, progressKey: '', stalled: false },
      traffic: { rate: cfg.rate, target: cfg.rate, perSec: 0 },
      hpaRecs: [],
      now: { ok: 0, err: 0, latency: 0, util: 0 },
      totals: { ok: 0, err: 0 },
      sample: { ok: 0, err: 0 },
      history: [],
    }
    // Boshlang'ich holat: pod'lar allaqachon ishlab turibdi
    for (let i = 0; i < s.dep.replicas; i++) {
      createPod(s, 0)
      const p = s.pods[s.pods.length - 1]
      const r = pickNode(s)
      if ('node' in r) {
        p.node = r.node
        p.phase = 'Running'
        p.ready = true
        p.mem = BASE_MEM
      }
    }
    return s
  },

  onTick: (s, ctx) => {
    const now = ctx.tick * DT
    nodesTick(s, now, ctx)
    reconcile(s, now, ctx)
    podsTick(s, now, ctx)
    if (s.config.autoscaler) autoscalerTick(s, now, ctx)
    trafficTick(s, now)
    if (s.config.hpa && (ctx.tick + 1) % HPA_SYNC_TICKS === 0) hpaTick(s, now, ctx)

    if ((ctx.tick + 1) % SAMPLE_EVERY === 0) {
      const k = 1 / (SAMPLE_EVERY * DT)
      const act = active(s)
      pushHistory(
        s.history,
        {
          t: Math.round((ctx.tick + 1) * DT * 10) / 10,
          desired: s.dep.replicas,
          ready: act.filter(available).length,
          util: Math.round(s.now.util),
          target: s.config.hpa ? s.config.hpaTarget : null,
          ok: Math.round(s.sample.ok * k),
          err: Math.round(s.sample.err * k),
          pending: act.filter((p) => p.phase === 'Pending').length,
          notReady: act.filter((p) => p.phase !== 'Pending' && !available(p)).length,
        },
        HISTORY_POINTS,
      )
      s.sample = { ok: 0, err: 0 }
    }
  },

  handleInput: (s, input, ctx) => {
    const c = s.config
    const now = ctx.tick * DT
    switch (input.type) {
      case 'setTraffic':
        s.traffic.target = input.rate
        if (input.ramp && input.ramp > 0) s.traffic.perSec = Math.abs(input.rate - s.traffic.rate) / input.ramp
        else s.traffic.rate = input.rate
        c.rate = input.rate
        ctx.log(`Trafik: ${input.rate} so‘rov/s${input.ramp ? ` (${input.ramp} s ichida)` : ''}`)
        return
      case 'scale':
        s.dep.replicas = input.replicas
        c.replicas = input.replicas
        ctx.log(`kubectl scale --replicas=${input.replicas}${c.hpa ? ' (HPA yoqilgan — u buni o‘zgartirishi mumkin)' : ''}`)
        return
      case 'setHpa':
        if (input.on !== undefined) c.hpa = input.on
        if (input.min !== undefined) c.hpaMin = input.min
        if (input.max !== undefined) c.hpaMax = input.max
        if (input.target !== undefined) c.hpaTarget = input.target
        if (input.stabilization !== undefined) c.stabilization = input.stabilization
        if (c.hpaMax < c.hpaMin) c.hpaMax = c.hpaMin
        if (c.hpa) s.dep.replicas = Math.max(c.hpaMin, Math.min(c.hpaMax, s.dep.replicas))
        else s.hpaRecs = []
        ctx.log(c.hpa ? `HPA: ${c.hpaMin}–${c.hpaMax} replika, maqsad CPU ${c.hpaTarget}%, kamaytirish oynasi ${c.stabilization} s` : 'HPA o‘chirildi')
        return
      case 'setAutoscaler':
        if (input.on !== undefined) c.autoscaler = input.on
        if (input.maxNodes !== undefined) c.maxNodes = input.maxNodes
        ctx.log(c.autoscaler ? `Cluster autoscaler yoqildi (ko‘pi bilan ${c.maxNodes} node)` : 'Cluster autoscaler o‘chirildi')
        return
      case 'setProbes':
        if (input.readiness !== undefined) c.readiness = input.readiness
        if (input.liveness !== undefined) c.liveness = input.liveness
        ctx.log(`Probe’lar: readiness ${c.readiness ? 'bor' : 'yo‘q'}, liveness ${c.liveness ? 'bor' : 'yo‘q'}`, c.readiness ? 'info' : 'warn')
        return
      case 'setStrategy':
        if (input.maxSurge !== undefined) c.maxSurge = input.maxSurge
        if (input.maxUnavailable !== undefined) c.maxUnavailable = input.maxUnavailable
        if (c.maxSurge === 0 && c.maxUnavailable === 0) c.maxSurge = 1
        ctx.log(`RollingUpdate: maxSurge ${c.maxSurge}, maxUnavailable ${c.maxUnavailable}`)
        return
      case 'deploy': {
        const id = s.versions.length + 1
        const v: Version = { id, image: `web:1.${id - 1}`, broken: input.kind === 'broken', leak: input.kind === 'leak' ? 20 : 0 }
        s.versions.push(v)
        s.dep.prev = s.dep.version
        s.dep.version = id
        s.dep.rollout = now
        s.dep.lastProgress = now
        s.dep.progressKey = ''
        s.dep.stalled = false
        ctx.log(`kubectl set image: ${v.image}${v.broken ? ' (buzuq versiya)' : v.leak ? ' (xotira oqadi)' : ''} — rolling deploy boshlandi`)
        return
      }
      case 'rollback': {
        if (s.dep.prev === null) return
        const to = s.dep.prev
        s.dep.prev = s.dep.version
        s.dep.version = to
        s.dep.rollout = now
        s.dep.lastProgress = now
        s.dep.progressKey = ''
        s.dep.stalled = false
        ctx.log(`kubectl rollout undo → ${s.versions[to - 1].image}`, 'warn')
        return
      }
      case 'nodeDown': {
        const ready = s.nodes.filter((n) => n.status === 'Ready')
        const n = input.node
          ? ready.find((x) => x.name === input.node)
          : [...ready].sort((a, b) => allocated(s, b.name).pods - allocated(s, a.name).pods || a.name.localeCompare(b.name))[0]
        if (!n) return
        n.status = 'NotReady'
        n.since = now
        ctx.log(`${n.name} yiqildi (NotReady): undagi pod’lar javob bermaydi`, 'error')
        return
      }
      case 'nodeUp': {
        const n = s.nodes.find((x) => x.status === 'NotReady' && (!input.node || x.name === input.node))
        if (!n) return
        n.status = 'Ready'
        n.since = now
        n.emptySince = null
        ctx.log(`${n.name} qaytdi (Ready)`)
        return
      }
      case 'killPod': {
        const p = findPod(s, input.pod)
        if (!p) return
        terminate(p, now)
        ctx.log(`${p.name} o‘chirildi (kubectl delete pod) — ReplicaSet o‘rniga yangisini yaratadi`, 'warn')
        return
      }
      case 'hangPod': {
        const p = findPod(s, input.pod)
        if (!p || p.phase !== 'Running') return
        p.hung = now
        ctx.log(`${p.name} osilib qoldi: jarayon tirik, lekin so‘rovlarga javob bermaydi`, 'warn')
        return
      }
    }
  },
}

// --- Standart sozlamalar ---

export const k8sConfig = (o: Partial<K8sConfig> = {}): K8sConfig => ({
  nodes: 3,
  nodeCpu: 2000,
  nodeMem: 4096,
  replicas: 3,
  cpuRequest: 500,
  cpuLimit: 750,
  memRequest: 256,
  memLimit: 512,
  cpuPerReq: 5,
  startup: 3,
  readiness: true,
  liveness: true,
  maxSurge: 1,
  maxUnavailable: 0,
  rate: 120,
  hpa: false,
  hpaMin: 2,
  hpaMax: 10,
  hpaTarget: 60,
  stabilization: 15,
  autoscaler: false,
  maxNodes: 5,
  provision: 8,
  ...o,
})

export const DEFAULT_K8S_CONFIG = k8sConfig()

// --- Tekshiruv ---

const num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const int = (v: unknown, min: number, max: number) => num(v, min, max) && Number.isInteger(v)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const bool = (v: unknown) => typeof v === 'boolean'
const opt = (v: unknown, f: (v: unknown) => boolean) => v === undefined || f(v)

export function isK8sConfig(c: unknown): c is K8sConfig {
  return (
    isObj(c) &&
    int(c.nodes, 1, 8) &&
    int(c.nodeCpu, 500, 16000) &&
    int(c.nodeMem, 512, 65536) &&
    int(c.replicas, 0, 30) &&
    int(c.cpuRequest, 50, 4000) &&
    int(c.cpuLimit, 50, 8000) &&
    int(c.memRequest, 32, 8192) &&
    int(c.memLimit, 64, 16384) &&
    num(c.cpuPerReq, 0.1, 100) &&
    num(c.startup, 0, 60) &&
    bool(c.readiness) &&
    bool(c.liveness) &&
    int(c.maxSurge, 0, 10) &&
    int(c.maxUnavailable, 0, 10) &&
    num(c.rate, 0, 5000) &&
    bool(c.hpa) &&
    int(c.hpaMin, 1, 30) &&
    int(c.hpaMax, 1, 30) &&
    int(c.hpaTarget, 10, 100) &&
    num(c.stabilization, 0, 120) &&
    bool(c.autoscaler) &&
    int(c.maxNodes, 1, 8) &&
    num(c.provision, 0, 60)
  )
}

export function isK8sInput(i: unknown): i is K8sInput {
  if (!isObj(i)) return false
  const name = (v: unknown) => typeof v === 'string' && v.length < 40
  switch (i.type) {
    case 'setTraffic':
      return num(i.rate, 0, 5000) && opt(i.ramp, (v) => num(v, 0, 120))
    case 'scale':
      return int(i.replicas, 0, 30)
    case 'setHpa':
      return opt(i.on, bool) && opt(i.min, (v) => int(v, 1, 30)) && opt(i.max, (v) => int(v, 1, 30)) && opt(i.target, (v) => int(v, 10, 100)) && opt(i.stabilization, (v) => num(v, 0, 120))
    case 'setAutoscaler':
      return opt(i.on, bool) && opt(i.maxNodes, (v) => int(v, 1, 8))
    case 'setProbes':
      return opt(i.readiness, bool) && opt(i.liveness, bool)
    case 'setStrategy':
      return opt(i.maxSurge, (v) => int(v, 0, 10)) && opt(i.maxUnavailable, (v) => int(v, 0, 10))
    case 'deploy':
      return i.kind === 'ok' || i.kind === 'broken' || i.kind === 'leak'
    case 'rollback':
      return true
    case 'nodeDown':
    case 'nodeUp':
      return opt(i.node, name)
    case 'killPod':
    case 'hangPod':
      return opt(i.pod, name)
    default:
      return false
  }
}
