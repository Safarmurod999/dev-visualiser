import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * Slider: harakatlantirilayotganda faqat ko'rinish yangilanadi, qiymat esa
 * to'xtagandan keyin (debounce) yuboriladi. Shunda simulyatsiyaga har piksel
 * uchun alohida input yozilmaydi.
 */
export function Slider(props: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  format?: (v: number) => string
  onCommit: (v: number) => void
  delay?: number
}) {
  const { value, onCommit, delay = 200 } = props
  // null = foydalanuvchi hozir surmayapti, tashqi qiymat ko'rsatiladi
  const [draft, setDraft] = useState<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const local = draft ?? value

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const change = (v: number) => {
    setDraft(v)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      setDraft(null)
      if (v !== value) onCommit(v)
    }, delay)
  }

  const shown = props.format ? props.format(local) : `${local}${props.unit ? ` ${props.unit}` : ''}`
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="flex justify-between gap-2">
        <span className="text-slate-600 dark:text-slate-300">{props.label}</span>
        <span className="font-mono tabular-nums">{shown}</span>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        value={local}
        onChange={(e) => change(Number(e.target.value))}
        className="accent-sky-600"
        aria-label={props.label}
      />
    </label>
  )
}

export function Select<T extends string | number>(props: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs">
      <span className="text-slate-600 dark:text-slate-300">{props.label}</span>
      <select
        value={String(props.value)}
        onChange={(e) => {
          const opt = props.options.find((o) => String(o.value) === e.target.value)
          if (opt) props.onChange(opt.value)
        }}
        className="rounded-md border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
        aria-label={props.label}
      >
        {props.options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}

export function Stepper(props: {
  label: string
  value: number
  min?: number
  max?: number
  onDec?: () => void
  onInc?: () => void
  hint?: string
}) {
  const btn =
    'h-6 w-6 rounded border border-slate-200 text-sm leading-none hover:bg-slate-100 disabled:opacity-30 dark:border-slate-700 dark:hover:bg-slate-800'
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-slate-600 dark:text-slate-300" title={props.hint}>
        {props.label}
      </span>
      <span className="flex items-center gap-1.5">
        <button
          className={btn}
          onClick={props.onDec}
          disabled={!props.onDec || (props.min !== undefined && props.value <= props.min)}
          aria-label={`${props.label}: kamaytirish`}
        >
          −
        </button>
        <span className="w-6 text-center font-mono tabular-nums">{props.value}</span>
        <button
          className={btn}
          onClick={props.onInc}
          disabled={!props.onInc || (props.max !== undefined && props.value >= props.max)}
          aria-label={`${props.label}: oshirish`}
        >
          +
        </button>
      </span>
    </div>
  )
}

export function Panel({ title, children, actions }: { title: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {actions}
      </div>
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  )
}
