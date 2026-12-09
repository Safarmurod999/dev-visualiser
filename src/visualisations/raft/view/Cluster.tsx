import { currentLeader, ROLE_LABEL, TICK_MS, type Msg, type RaftState } from '../model'
import { C, nodePos, SIZE, termColor } from './geometry'

const NODE_R = 30

const MSG_STYLE: Record<Msg['type'], { color: string; label: string }> = {
  RV: { color: 'var(--series-4)', label: 'RequestVote' },
  RVR: { color: 'var(--series-4)', label: 'ovoz javobi' },
  AE: { color: 'var(--series-1)', label: 'AppendEntries' },
  AER: { color: 'var(--series-1)', label: 'javob' },
}

function arcPath(cx: number, cy: number, r: number, frac: number): string {
  const f = Math.max(0.001, Math.min(0.999, frac))
  const a0 = -Math.PI / 2
  const a1 = a0 + f * Math.PI * 2
  const [x0, y0] = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)]
  const [x1, y1] = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)]
  return `M ${x0} ${y0} A ${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${x1} ${y1}`
}

/** Tugunlar doira bo'ylab, timeout halqasi va uchayotgan xabarlar. */
export function Cluster({ s, tick, selected, onSelect }: { s: RaftState; tick: number; selected: number; onSelect: (i: number) => void }) {
  const now = tick * TICK_MS
  const n = s.nodes.length
  const leader = currentLeader(s)
  const split = new Set(s.nodes.map((x) => x.group)).size > 1
  return (
    <figure className="card flex min-w-0 flex-col items-center gap-2 p-3" aria-label="Raft klasteri">
      <figcaption className="flex w-full flex-wrap items-baseline justify-between gap-2 text-sm font-semibold">
        Klaster
        <span className="flex flex-wrap gap-3 text-[11px] font-normal text-slate-500">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: 'var(--series-4)' }} /> RequestVote
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: 'var(--series-1)' }} /> AppendEntries
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: 'var(--series-1)' }} /> javob
          </span>
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="w-full max-w-[460px]" role="img" aria-label={`${n} tugun, lider: ${leader >= 0 ? s.nodes[leader].name : 'yo‘q'}`}>
        {/* aloqa chiziqlari */}
        {s.nodes.map((a, i) =>
          s.nodes.map((b, j) => {
            if (j <= i) return null
            const [x1, y1] = nodePos(i, n)
            const [x2, y2] = nodePos(j, n)
            const cut = a.group !== b.group
            return (
              <line
                key={`${i}-${j}`}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={cut ? 'var(--series-8)' : 'var(--chart-grid)'}
                strokeWidth={1}
                strokeDasharray={cut ? '3 5' : undefined}
                opacity={cut ? 0.6 : 1}
              />
            )
          }),
        )}
        {/* xabarlar */}
        {s.messages.map((m) => {
          const span = Math.max(1, m.arriveAt - m.sentAt)
          const p = Math.max(0, Math.min(1, (now - m.sentAt) / span))
          if (m.lost && p > 0.55) return null
          const [x1, y1] = nodePos(m.from, n)
          const [x2, y2] = nodePos(m.to, n)
          const x = x1 + (x2 - x1) * p
          const y = y1 + (y2 - y1) * p
          const st = MSG_STYLE[m.type]
          const reply = m.type === 'RVR' || m.type === 'AER'
          const blocked = s.nodes[m.from]?.group !== s.nodes[m.to]?.group
          const big = m.type === 'AE' && m.entries.length > 0
          const r = big ? 7 : 5
          const ok = (m.type === 'RVR' && m.granted) || (m.type === 'AER' && m.success)
          return (
            <g key={m.id} opacity={m.lost || blocked ? 0.35 : 1}>
              <circle cx={x} cy={y} r={r} fill={reply ? 'var(--chart-surface)' : st.color} stroke={st.color} strokeWidth={reply ? 2.5 : 1.5} strokeDasharray={m.lost ? '2 2' : undefined} />
              {big && (
                <text x={x} y={y} textAnchor="middle" dominantBaseline="central" className="fill-white text-[9px] font-bold">
                  {m.entries.length}
                </text>
              )}
              {reply && ok && <circle cx={x} cy={y} r={2} fill={st.color} />}
            </g>
          )
        })}
        {/* tugunlar */}
        {s.nodes.map((node, i) => {
          const [x, y] = nodePos(i, n)
          const frac = node.role !== 'leader' && node.up ? Math.max(0, (node.electionDeadline - now) / node.electionTimeout) : 0
          const fill = !node.up ? 'var(--chart-grid)' : node.role === 'leader' ? termColor(node.term) : 'var(--chart-surface)'
          const stroke = node.role === 'candidate' ? termColor(node.term) : node.role === 'leader' ? termColor(node.term) : 'var(--chart-text)'
          return (
            <g key={node.name} onClick={() => onSelect(i)} className="cursor-pointer" role="button" aria-label={`${node.name}: ${ROLE_LABEL[node.role]}`}>
              {i === selected && <circle cx={x} cy={y} r={NODE_R + 14} fill="none" stroke="var(--chart-text)" strokeWidth={1} strokeDasharray="2 3" />}
              <circle cx={x} cy={y} r={NODE_R + 7} fill="none" stroke="var(--chart-grid)" strokeWidth={4} />
              {frac > 0 && <path d={arcPath(x, y, NODE_R + 7, frac)} fill="none" stroke="var(--chart-text)" strokeWidth={4} strokeLinecap="round" />}
              <circle cx={x} cy={y} r={NODE_R} fill={fill} stroke={stroke} strokeWidth={node.role === 'candidate' ? 4 : 2} strokeDasharray={node.up ? undefined : '4 3'} />
              <text x={x} y={y - 6} textAnchor="middle" className={`text-[14px] font-bold ${node.role === 'leader' && node.up ? 'fill-white' : 'fill-slate-800 dark:fill-slate-100'}`}>
                {node.name}
              </text>
              <text x={x} y={y + 10} textAnchor="middle" className={`text-[10px] ${node.role === 'leader' && node.up ? 'fill-white' : 'fill-slate-500'}`}>
                {node.up ? `term ${node.term}` : 'o‘chgan'}
              </text>
              <text x={x} y={y + NODE_R + 24} textAnchor="middle" className="fill-slate-600 text-[11px] font-medium dark:fill-slate-300">
                {node.up ? ROLE_LABEL[node.role] : ''}
                {node.role === 'candidate' && node.up ? ` ${node.votes.length}/${n}` : ''}
                {split ? ` · g${node.group + 1}` : ''}
              </text>
            </g>
          )
        })}
        <text x={C} y={C - 6} textAnchor="middle" className="fill-slate-500 text-[12px]">
          {leader >= 0 ? `Lider: ${s.nodes[leader].name}` : 'Lider yo‘q'}
        </text>
        <text x={C} y={C + 12} textAnchor="middle" className="fill-slate-400 text-[11px]">
          ko‘pchilik: {Math.floor(n / 2) + 1} / {n}
        </text>
      </svg>
      <p className="self-start text-[11px] text-slate-500">
        Tugun atrofidagi halqa — saylov timeout’igacha qolgan vaqt. Uzuq qizil chiziq — partition. Xabar ichidagi raqam — yozuvlar soni.
      </p>
    </figure>
  )
}
