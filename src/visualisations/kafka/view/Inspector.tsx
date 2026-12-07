import type { ReactNode } from 'react'
import { brokerDiskBytes, groupLag, logEndOffset, ownerOf, TICK_MS, type KafkaState } from '../model'
import { formatBytes, perSecond } from './colors'
import type { Selection } from './selection'

function Row({ k, v, tone }: { k: string; v: ReactNode; tone?: 'bad' | 'warn' }) {
  return (
    <div className="flex justify-between gap-3 border-b border-slate-100 py-1 text-xs last:border-0 dark:border-slate-800">
      <dt className="text-slate-500">{k}</dt>
      <dd className={`text-right font-mono ${tone === 'bad' ? 'text-rose-500' : tone === 'warn' ? 'text-amber-500' : ''}`}>{v}</dd>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-3">
      <h3 className="mb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{title}</h3>
      <dl>{children}</dl>
    </div>
  )
}

const Hint = ({ children }: { children: ReactNode }) => (
  <p className="mt-2 rounded-md bg-slate-50 p-2 text-xs leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">{children}</p>
)

export function Inspector({ state: s, selection }: { state: KafkaState; selection: Selection }) {
  if (!selection) {
    return (
      <div className="text-sm text-slate-500">
        <p className="mb-2 font-medium text-slate-700 dark:text-slate-200">Inspector</p>
        <p>Diagrammadagi producer, partition, broker yoki consumer’ni bosing: uning ichki holati shu yerda ko‘rinadi.</p>
        <Section title="Belgilar">
          <Row k="★" v="partition leader" />
          <Row k="och rang kataklar" v="HW’dan keyin (hali tasdiqlanmagan)" />
          <Row k="▲ yashil" v="guruhning commit offset’i" />
          <Row k="▲ sariq / qizil" v="oynadan orqada / retention o‘chirgan" />
          <Row k="qizil katak" v="hot key (key=0)" />
        </Section>
      </div>
    )
  }

  switch (selection.kind) {
    case 'producer': {
      const p = s.producers[selection.id]
      if (!p) return null
      return (
        <div>
          <h2 className="mb-2 font-semibold">Producer {p.config.id}</h2>
          <Section title="Sozlamalar">
            <Row k="topic" v={p.config.topic} />
            <Row k="tezlik" v={`${p.config.rate} msg/s`} />
            <Row k="acks" v={String(p.config.acks)} />
            <Row k="key rejimi" v={p.config.keyMode} />
            <Row k="xabar hajmi" v={formatBytes(p.config.messageSize)} />
            <Row k="max in-flight" v={p.config.maxInFlight} />
          </Section>
          <Section title="Holat">
            <Row k="yuborildi" v={p.sent} />
            <Row k="ack olindi" v={p.acked} />
            <Row k="xato" v={p.failed} tone={p.failed ? 'bad' : undefined} />
            <Row k="javob kutmoqda" v={p.pending.length} tone={p.blocked ? 'bad' : undefined} />
            <Row k="throttled" v={p.throttled} tone={p.throttled ? 'warn' : undefined} />
            {p.lastError && <Row k="oxirgi xato" v={p.lastError} tone="bad" />}
          </Section>
          <Hint>
            {p.config.acks === 'all'
              ? 'acks=all: xabar ISR’dagi barcha replikalarga yozilgandan keyin tasdiqlanadi. Eng xavfsiz, lekin sekinroq.'
              : p.config.acks === 1
                ? 'acks=1: faqat leader yozgach tasdiqlanadi. Leader yiqilsa tasdiqlangan xabarlar ham yo‘qolishi mumkin.'
                : 'acks=0: javob kutilmaydi. Eng tez, lekin yo‘qolgan xabardan xabar topilmaydi.'}
          </Hint>
        </div>
      )
    }

    case 'partition': {
      const p = s.partitions[selection.id]
      if (!p) return null
      const groups = Object.values(s.groups).filter((g) => g.config.topic === p.topic)
      return (
        <div>
          <h2 className="mb-2 font-semibold">Partition {p.id}</h2>
          <Section title="Replikatsiya">
            <Row k="leader" v={p.leader === null ? 'yo‘q (OFFLINE)' : `broker ${p.leader}`} tone={p.leader === null ? 'bad' : undefined} />
            <Row k="replikalar" v={p.replicas.join(', ')} />
            <Row k="ISR" v={p.isr.join(', ') || '—'} tone={p.isr.length < p.replicas.length ? 'warn' : undefined} />
            {p.replicas.map((r) => (
              <Row key={r} k={`LEO (broker ${r})`} v={p.leo[r]} />
            ))}
          </Section>
          <Section title="Log">
            <Row k="log start offset" v={p.logStartOffset} />
            <Row k="high watermark" v={p.highWatermark} />
            <Row k="log end offset" v={logEndOffset(p)} />
            <Row k="saqlangan xabarlar" v={p.messages.length} />
            <Row k="hajm" v={formatBytes(p.bytes)} />
          </Section>
          {groups.map((g) => (
            <Section key={g.config.id} title={`Guruh ${g.config.id}`}>
              <Row k="egasi" v={ownerOf(g, p.id) ?? '—'} />
              <Row k="pozitsiya" v={g.position[p.id] ?? '—'} />
              <Row k="commit" v={g.committed[p.id] ?? '—'} />
              <Row k="lag" v={groupLag(s, g)[p.id] ?? 0} />
            </Section>
          ))}
          <Hint>Consumer faqat high watermark’gacha o‘qiy oladi: undan keyingi xabarlar hali ISR’dagi barcha replikalarga yetib bormagan.</Hint>
        </div>
      )
    }

    case 'broker': {
      const b = s.brokers[selection.id]
      if (!b) return null
      const replicas = Object.values(s.partitions).filter((p) => p.replicas.includes(b.id))
      return (
        <div>
          <h2 className="mb-2 font-semibold">Broker {b.id}</h2>
          <Section title="Holat">
            <Row k="holat" v={!b.alive ? 'yiqilgan' : b.slow ? 'sekin' : 'tirik'} tone={!b.alive ? 'bad' : b.slow ? 'warn' : undefined} />
            <Row k="disk" v={formatBytes(brokerDiskBytes(s, b.id))} />
            <Row k="leader partition’lar" v={replicas.filter((p) => p.leader === b.id).length} />
            <Row k="replikalar" v={replicas.length} />
          </Section>
          <Section title="Replikalar">
            {replicas.map((p) => (
              <Row
                key={p.id}
                k={p.id}
                v={p.leader === b.id ? 'leader' : p.isr.includes(b.id) ? 'follower (ISR)' : 'follower (orqada)'}
                tone={!p.isr.includes(b.id) ? 'warn' : undefined}
              />
            ))}
          </Section>
        </div>
      )
    }

    case 'group': {
      const g = s.groups[selection.id]
      if (!g) return null
      const lag = groupLag(s, g)
      return (
        <div>
          <h2 className="mb-2 font-semibold">Consumer group {g.config.id}</h2>
          <Section title="Holat">
            <Row k="faza" v={g.phase} tone={g.phase === 'Rebalancing' ? 'warn' : undefined} />
            {g.rebalanceReason && <Row k="sabab" v={g.rebalanceReason} />}
            <Row k="generation" v={g.generation} />
            <Row k="rebalance’lar" v={g.rebalances} />
            <Row k="assignor" v={g.config.assignor} />
            <Row k="commit oralig‘i" v={`${(g.config.commitIntervalTicks * TICK_MS) / 1000} s`} />
            <Row k="o‘qildi" v={g.consumed} />
            <Row k="dublikatlar" v={g.duplicates} tone={g.duplicates ? 'warn' : undefined} />
            <Row k="o‘tkazib yuborildi" v={g.skipped} tone={g.skipped ? 'bad' : undefined} />
          </Section>
          <Section title="Lag (partition bo‘yicha)">
            {Object.entries(lag).map(([pid, l]) => (
              <Row key={pid} k={pid} v={l} tone={l > 500 ? 'bad' : l > 50 ? 'warn' : undefined} />
            ))}
          </Section>
          <Hint>Rebalance paytida (eager protokol) guruhdagi hamma consumer to‘xtaydi: shuning uchun tez-tez rebalance lag’ni oshiradi.</Hint>
        </div>
      )
    }

    case 'member': {
      const g = s.groups[selection.groupId]
      const m = g?.members.find((x) => x.id === selection.id)
      if (!g || !m) return <p className="text-sm text-slate-500">Bu consumer endi guruhda yo‘q.</p>
      return (
        <div>
          <h2 className="mb-2 font-semibold">Consumer {m.id}</h2>
          <Section title="Holat">
            <Row k="holat" v={!m.alive ? 'o‘lgan' : m.frozen ? 'muzlagan' : 'ishlayapti'} tone={!m.alive ? 'bad' : m.frozen ? 'warn' : undefined} />
            <Row k="tezlik" v={`${m.processingRate} msg/s`} />
            <Row k="partition’lar" v={m.assigned.join(', ') || '— (bo‘sh)'} tone={m.assigned.length ? undefined : 'warn'} />
            <Row k="o‘qildi" v={m.consumed} />
            {m.assigned.map((pid) => (
              <Row key={pid} k={`${pid} oqimi`} v={`${perSecond(s.flows[`c:${g.config.id}:${pid}`] ?? 0).toFixed(1)} msg/s`} />
            ))}
          </Section>
          {m.assigned.length === 0 && g.phase === 'Stable' && (
            <Hint>Bitta partition’ni guruhdagi faqat bitta consumer o‘qiy oladi. Consumer’lar partition’dan ko‘p bo‘lsa, ortiqchasi bo‘sh turadi.</Hint>
          )}
        </div>
      )
    }
  }
}
