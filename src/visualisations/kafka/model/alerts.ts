import { groupLag } from './model'
import { idleConsumers, offlinePartitions, underReplicatedPartitions } from './selectors'
import type { KafkaState } from './types'

export type AlertSeverity = 'critical' | 'warning' | 'info'

export interface Alert {
  id: string
  severity: AlertSeverity
  title: string
  /** Nima uchun bo'lyapti va nima qilish mumkin. */
  detail: string
}

export const LAG_CRITICAL = 500
export const LAG_WARN = 50
/** Lag o'sishini aniqlash uchun oyna (tick). */
const TREND_WINDOW = 50

const ORDER: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 }

/** Klaster holatidan ogohlantirishlar ro'yxati (eng jiddiysi birinchi). */
export function computeAlerts(s: KafkaState): Alert[] {
  const out: Alert[] = []

  const offline = offlinePartitions(s)
  if (offline.length) {
    out.push({
      id: 'offline',
      severity: 'critical',
      title: `Offline partition’lar: ${offline.join(', ')}`,
      detail: 'ISR’da tirik replika qolmadi: bu partition’larga yozib ham, o‘qib ham bo‘lmaydi. Broker’ni qayta ishga tushiring.',
    })
  }

  const under = underReplicatedPartitions(s)
  if (under.length) {
    out.push({
      id: 'under-replicated',
      severity: 'warning',
      title: `Under-replicated: ${under.length} ta partition`,
      detail: `ISR to‘liq emas. Yana broker yiqilsa, min.insync.replicas=${s.config.minInsyncReplicas} bo‘lgani uchun acks=all yozuvlar to‘xtashi mumkin.`,
    })
  }

  for (const g of Object.values(s.groups)) {
    const id = g.config.id
    if (g.phase === 'Rebalancing') {
      out.push({
        id: `rebalance:${id}`,
        severity: 'warning',
        title: `${id}: rebalance (${g.rebalanceReason ?? ''})`,
        detail: 'Eager rebalance paytida guruhdagi barcha consumer’lar o‘qishni to‘xtatadi, lag vaqtincha o‘sadi.',
      })
    }
    const idle = idleConsumers(g)
    if (idle.length) {
      out.push({
        id: `idle:${id}`,
        severity: 'info',
        title: `${id}: ${idle.length} ta consumer bo‘sh`,
        detail: 'Consumer’lar partition’lardan ko‘p. Bitta partition’ni guruhda faqat bitta consumer o‘qiydi: parallellikni oshirish uchun partition qo‘shing.',
      })
    }

    const lag = Object.values(groupLag(s, g)).reduce((a, b) => a + b, 0)
    const past = s.history.length > TREND_WINDOW ? s.history[s.history.length - 1 - TREND_WINDOW].lag[id] ?? 0 : null
    if (lag >= LAG_CRITICAL) {
      out.push({
        id: `lag:${id}`,
        severity: 'critical',
        title: `${id}: lag kritik (${lag})`,
        detail:
          'Consumer’lar producer’larga ulgurmayapti. Consumer qo‘shing (partition sonigacha), qayta ishlash tezligini oshiring yoki producer tezligini kamaytiring.',
      })
    } else if (past !== null && lag >= LAG_WARN && lag > past * 1.5) {
      out.push({
        id: `lag:${id}`,
        severity: 'warning',
        title: `${id}: lag o‘smoqda (${past} → ${lag})`,
        detail: 'Kirish oqimi chiqishdan tez. Shunday davom etsa lag kritik darajaga yetadi.',
      })
    }
    if (g.skipped > 0) {
      out.push({
        id: `skipped:${id}`,
        severity: 'critical',
        title: `${id}: ${g.skipped} ta xabar o‘qilmay o‘chib ketdi`,
        detail: 'Lag retention chegarasidan oshdi va Kafka eski xabarlarni o‘chirdi. Retention’ni oshiring yoki lag’ni kamaytiring.',
      })
    }
    if (g.duplicates > 0) {
      out.push({
        id: `dup:${id}`,
        severity: 'info',
        title: `${id}: ${g.duplicates} ta xabar qayta o‘qildi`,
        detail: 'At-least-once: commit qilinmagan offset’lar rebalance’dan keyin qayta o‘qiladi. Qayta ishlash idempotent bo‘lishi kerak.',
      })
    }
  }

  for (const p of Object.values(s.producers)) {
    if (p.blocked) {
      out.push({
        id: `blocked:${p.config.id}`,
        severity: 'critical',
        title: `${p.config.id} bloklandi`,
        detail: `${p.pending.length} ta xabar javob kutmoqda (max.in.flight=${p.config.maxInFlight}). Replikatsiya yoki broker sekin.`,
      })
    } else if (p.lastError && p.failed > 0) {
      out.push({
        id: `errors:${p.config.id}`,
        severity: 'warning',
        title: `${p.config.id}: ${p.failed} ta xato`,
        detail: `Oxirgi xato: ${p.lastError}`,
      })
    }
  }

  if (s.totals.lost > 0) {
    out.push({
      id: 'lost',
      severity: 'critical',
      title: `${s.totals.lost} ta xabar yo‘qoldi`,
      detail: 'Leader almashganda yangi leader olmagan xabarlar kesib tashlandi. acks=1 bilan bunday xabarlar producer’ga tasdiqlangan bo‘lishi mumkin.',
    })
  }

  // Hot partition: bitta partition topic oqimining yarmidan ko'pini olyapti
  for (const [name, topic] of Object.entries(s.topics)) {
    if (topic.partitions.length < 3) continue
    const perPartition = topic.partitions.map((pid) =>
      Object.entries(s.flows)
        .filter(([k]) => k.startsWith('p:') && k.endsWith(`>${pid}`))
        .reduce((a, [, v]) => a + v, 0),
    )
    const total = perPartition.reduce((a, b) => a + b, 0)
    const max = Math.max(...perPartition)
    if (total > 0.5 && max / total > 0.5) {
      const idx = perPartition.indexOf(max)
      out.push({
        id: `hot:${name}`,
        severity: 'warning',
        title: `Hot partition: ${topic.partitions[idx]} (${Math.round((max / total) * 100)}%)`,
        detail: 'Bitta key yukning katta qismini oladi: shu partition’ni o‘qiydigan bitta consumer tor joyga aylanadi.',
      })
    }
  }

  return out.sort((a, b) => ORDER[a.severity] - ORDER[b.severity])
}
