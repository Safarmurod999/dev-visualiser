import type { SimContext, SimulationModel } from '@/engine'

/**
 * Dvigatelni namoyish qiluvchi oddiy model: producer navbatga ish qo'shadi,
 * worker'lar ularni qayta ishlaydi. Producer tezroq bo'lsa navbat o'sadi
 * (keyinchalik Kafka'dagi consumer lag'ning soddalashtirilgan ko'rinishi).
 */
export interface QueueConfig {
  /** Har tick'da yangi ish kelish ehtimoli (0..1). */
  arrivalRate: number
  /** Bitta ishni bajarish uchun o'rtacha tick. */
  serviceTime: number
  workers: number
  capacity: number
}

export interface Job {
  id: number
  createdAt: number
}

export interface Worker {
  id: number
  job: Job | null
}

export interface QueueState {
  config: QueueConfig
  queue: Job[]
  workers: Worker[]
  nextId: number
  produced: number
  processed: number
  dropped: number
  totalWait: number
  /** Oxirgi 200 tick uchun navbat uzunligi. */
  history: number[]
}

export type QueueInput =
  | { type: 'setArrivalRate'; value: number }
  | { type: 'setServiceTime'; value: number }
  | { type: 'setWorkers'; value: number }

export const DEFAULT_QUEUE_CONFIG: QueueConfig = {
  arrivalRate: 0.5,
  serviceTime: 4,
  workers: 2,
  capacity: 30,
}

const HISTORY = 200

const makeWorkers = (n: number, from = 0): Worker[] =>
  Array.from({ length: n }, (_, i) => ({ id: from + i, job: null }))

function assign(s: QueueState, ctx: SimContext) {
  for (const w of s.workers) {
    if (w.job || s.queue.length === 0) continue
    const job = s.queue.shift()!
    w.job = job
    s.totalWait += ctx.tick - job.createdAt
    const duration = Math.max(1, Math.round(ctx.rng.exponential(s.config.serviceTime)))
    ctx.schedule(duration, 'jobDone', { workerId: w.id, jobId: job.id })
  }
}

export const queueModel: SimulationModel<QueueState, QueueConfig, QueueInput> = {
  id: 'queue-demo',

  init: (config) => ({
    config,
    queue: [],
    workers: makeWorkers(config.workers),
    nextId: 1,
    produced: 0,
    processed: 0,
    dropped: 0,
    totalWait: 0,
    history: [],
  }),

  onTick: (s, ctx) => {
    if (ctx.rng.chance(s.config.arrivalRate)) {
      const job = { id: s.nextId++, createdAt: ctx.tick }
      s.produced++
      if (s.queue.length >= s.config.capacity) {
        s.dropped++
        ctx.log(`#${job.id} tashlab yuborildi: navbat to‘la`, 'error')
      } else {
        s.queue.push(job)
      }
    }
    assign(s, ctx)
    s.history.push(s.queue.length)
    if (s.history.length > HISTORY) s.history.shift()
    if (s.queue.length === Math.floor(s.config.capacity * 0.8)) {
      ctx.log(`Navbat 80% to‘ldi (${s.queue.length}/${s.config.capacity})`, 'warn')
    }
  },

  handleEvent: (s, e, ctx) => {
    if (e.type !== 'jobDone') return
    const { workerId, jobId } = e.payload as { workerId: number; jobId: number }
    const w = s.workers.find((x) => x.id === workerId)
    if (!w || w.job?.id !== jobId) return // worker o'chirilgan
    w.job = null
    s.processed++
    ctx.log(`Worker ${workerId} #${jobId} ni tugatdi`)
    assign(s, ctx)
  },

  handleInput: (s, input, ctx) => {
    switch (input.type) {
      case 'setArrivalRate':
        s.config.arrivalRate = input.value
        ctx.log(`Kelish tezligi: ${input.value}`)
        break
      case 'setServiceTime':
        s.config.serviceTime = input.value
        ctx.log(`Qayta ishlash vaqti: ${input.value} tick`)
        break
      case 'setWorkers': {
        const n = input.value
        if (n > s.workers.length) {
          const maxId = s.workers.reduce((m, w) => Math.max(m, w.id), -1)
          s.workers.push(...makeWorkers(n - s.workers.length, maxId + 1))
        } else {
          // Olib tashlanayotgan worker'ning ishi navbat boshiga qaytadi
          for (const w of s.workers.splice(n)) if (w.job) s.queue.unshift(w.job)
        }
        s.config.workers = n
        ctx.log(`Worker'lar soni: ${n}`)
        assign(s, ctx)
        break
      }
    }
  },
}
