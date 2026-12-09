import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { SelectBox, type SelectOption } from './Select'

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
        className="w-full"
        style={{ '--progress': `${((local - props.min) / Math.max(props.max - props.min, 1e-9)) * 100}%` } as CSSProperties}
        aria-label={props.label}
      />
    </label>
  )
}

export function Select<T extends string | number>(props: {
  label: string
  value: T
  options: readonly SelectOption<T>[]
  onChange: (v: T) => void
}) {
  const labelId = useId()
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span id={labelId} className="shrink-0 text-slate-600 dark:text-slate-300">
        {props.label}
      </span>
      <SelectBox
        size="sm"
        aria-labelledby={labelId}
        value={props.value}
        options={props.options}
        onChange={props.onChange}
        className="min-w-0"
      />
    </div>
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
  const btn = 'btn btn-xs btn-icon text-sm leading-none'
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
        <span className="min-w-7 text-center font-mono font-medium tabular-nums">{props.value}</span>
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
    <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/40">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
        {actions}
      </div>
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  )
}
