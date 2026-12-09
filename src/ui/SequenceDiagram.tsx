/**
 * Ketma-ketlik diagrammasi (sequence diagram): ishtirokchilar ustunlarda, xabarlar vaqt
 * bo'yicha yuqoridan pastga. Chekli simulyatsiyalar (TCP/TLS, DNS, tranzaksiyalar) uchun:
 * `current` — joriy qadam, undan keyingilari xira yoki yashirin.
 */

export interface SeqParticipant {
  id: string
  label: string
  /** Ikkinchi qator (masalan, IP yoki rol). */
  sub?: string
}

export type SeqKind = 'request' | 'response' | 'error' | 'note'

export interface SeqMessage {
  from: string
  /** `note` uchun `to` = `from` bo'lishi mumkin (ishtirokchi ustidagi izoh). */
  to: string
  label: string
  kind?: SeqKind
  /** Xabar ostidagi kichik matn (masalan, "+1 RTT", "TTL 300 s"). */
  detail?: string
}

export interface SequenceDiagramProps {
  participants: readonly SeqParticipant[]
  messages: readonly SeqMessage[]
  /** Joriy xabar indeksi; berilmasa hammasi oddiy ko'rinadi. */
  current?: number
  /** Joriy qadamdan keyingi xabarlar: xira yoki umuman ko'rinmaydi. */
  future?: 'dim' | 'hide'
  onSelect?: (index: number) => void
  /** Ustun kengligi (uzun yorliqlar uchun kengroq). Sukut bo'yicha 170. */
  colWidth?: number
  /** Ekran o'quvchilar uchun qisqa nom. */
  title: string
}

const DEFAULT_COL = 170
const PAD_X = 24
const HEAD_H = 46
const ROW = 46
const BOTTOM = 18

const STROKE: Record<SeqKind, string> = {
  request: 'stroke-slate-500 dark:stroke-slate-400',
  response: 'stroke-slate-500 dark:stroke-slate-400',
  error: 'stroke-rose-500',
  note: 'stroke-amber-500',
}

export function SequenceDiagram({ participants, messages, current, future = 'dim', onSelect, colWidth = DEFAULT_COL, title }: SequenceDiagramProps) {
  const COL = colWidth
  const index = new Map(participants.map((p, i) => [p.id, i]))
  const x = (id: string) => PAD_X + (index.get(id) ?? 0) * COL + COL / 2
  const width = PAD_X * 2 + participants.length * COL
  const height = HEAD_H + 16 + messages.length * ROW + BOTTOM
  const visible = (i: number) => current === undefined || i <= current || future === 'dim'

  return (
    <div className="overflow-x-auto">
      <svg
        role="img"
        aria-label={title}
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        style={{ minWidth: Math.min(width, 520), maxWidth: width }}
        className="block select-none"
      >
        <defs>
          {(['muted', 'active', 'error'] as const).map((k) => (
            <marker key={k} id={`seq-arrow-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path
                d="M0,0 L10,5 L0,10 z"
                className={k === 'active' ? 'fill-sky-600 dark:fill-sky-400' : k === 'error' ? 'fill-rose-500' : 'fill-slate-500 dark:fill-slate-400'}
              />
            </marker>
          ))}
        </defs>

        {participants.map((p) => {
          const cx = x(p.id)
          return (
            <g key={p.id}>
              <line x1={cx} x2={cx} y1={HEAD_H} y2={height - 4} strokeDasharray="4 4" className="stroke-slate-300 dark:stroke-slate-700" />
              <rect x={cx - COL / 2 + 12} y={4} width={COL - 24} height={HEAD_H - 8} rx={8} className="fill-white stroke-slate-300 dark:fill-slate-900 dark:stroke-slate-700" />
              <text x={cx} y={p.sub ? 22 : 29} textAnchor="middle" className="fill-slate-800 text-[13px] font-semibold dark:fill-slate-100">
                {p.label}
              </text>
              {p.sub && (
                <text x={cx} y={36} textAnchor="middle" className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
                  {p.sub}
                </text>
              )}
            </g>
          )
        })}

        {messages.map((m, i) => {
          if (!visible(i)) return null
          const kind = m.kind ?? 'request'
          const y = HEAD_H + 16 + i * ROW + ROW / 2 + 4
          const active = current === i
          const dim = current !== undefined && i > current
          const x1 = x(m.from)
          const x2 = x(m.to)
          const self = x1 === x2
          const mid = self ? x1 + 8 : (x1 + x2) / 2
          const strokeCls = active ? 'stroke-sky-600 dark:stroke-sky-400' : STROKE[kind]
          const marker = active ? 'active' : kind === 'error' ? 'error' : 'muted'
          return (
            <g
              key={i}
              data-seq-index={i}
              data-active={active || undefined}
              opacity={dim ? 0.25 : 1}
              onClick={onSelect ? () => onSelect(i) : undefined}
              className={onSelect ? 'cursor-pointer' : undefined}
            >
              {/* Bosish uchun kattaroq maydon */}
              {onSelect && <rect x={Math.min(x1, x2) - 8} y={y - ROW / 2} width={Math.abs(x2 - x1) + 16 + (self ? 60 : 0)} height={ROW} fill="transparent" />}
              {active && <rect x={PAD_X / 2} y={y - ROW / 2 + 3} width={width - PAD_X} height={ROW - 6} rx={6} className="fill-sky-500/10" />}
              {kind === 'note' ? (
                <rect
                  x={Math.min(x1, x2) - 10}
                  y={y - 13}
                  width={Math.max(Math.abs(x2 - x1) + 20, 140, m.label.length * 6.6 + 16)}
                  height={26}
                  rx={5}
                  className="fill-amber-50 stroke-amber-400 dark:fill-amber-500/10 dark:stroke-amber-500/50"
                />
              ) : self ? (
                <path
                  d={`M${x1},${y - 6} h40 v14 h-40`}
                  fill="none"
                  strokeWidth={active ? 2.5 : 1.5}
                  className={strokeCls}
                  markerEnd={`url(#seq-arrow-${marker})`}
                />
              ) : (
                <line
                  x1={x1}
                  x2={x2 + (x2 > x1 ? -2 : 2)}
                  y1={y}
                  y2={y}
                  strokeWidth={active ? 2.5 : 1.5}
                  strokeDasharray={kind === 'response' ? '6 4' : undefined}
                  className={strokeCls}
                  markerEnd={`url(#seq-arrow-${marker})`}
                />
              )}
              <text
                x={kind === 'note' ? Math.min(x1, x2) - 2 : self ? x1 + 48 : mid}
                y={kind === 'note' ? y + 4 : self ? y + 2 : y - 6}
                textAnchor={kind === 'note' || self ? 'start' : 'middle'}
                className={`text-[12px] ${active ? 'fill-sky-800 font-semibold dark:fill-sky-200' : kind === 'error' ? 'fill-rose-700 dark:fill-rose-300' : 'fill-slate-700 dark:fill-slate-200'}`}
              >
                {m.label}
              </text>
              {m.detail && kind !== 'note' && (
                <text x={self ? x1 + 48 : mid} y={self ? y + 15 : y + 14} textAnchor={self ? 'start' : 'middle'} className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
                  {m.detail}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      <ol className="sr-only">
        {messages.map((m, i) =>
          visible(i) ? (
            <li key={i} aria-current={current === i ? 'step' : undefined}>
              {participants[index.get(m.from) ?? 0]?.label} → {participants[index.get(m.to) ?? 0]?.label}: {m.label}
              {m.detail ? ` (${m.detail})` : ''}
            </li>
          ) : null,
        )}
      </ol>
    </div>
  )
}
