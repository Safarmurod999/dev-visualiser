import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { IconCheck, IconChevronDown } from './icons'

export type SelectOption<T extends string | number> = {
  value: T
  label: string
  /** Qo'shimcha izoh (ro'yxatda kichik matn bilan ko'rinadi). */
  hint?: string
  disabled?: boolean
}

type Size = 'xs' | 'sm' | 'md'

const TRIGGER_SIZE: Record<Size, string> = {
  xs: 'h-6 rounded-md pl-2 pr-1 text-xs gap-1',
  sm: 'h-7 rounded-md pl-2.5 pr-1.5 text-xs gap-1.5',
  md: 'h-8 rounded-lg pl-3 pr-2 text-sm gap-2',
}

const MAX_LIST_HEIGHT = 288
const GAP = 4

/**
 * Brauzerning standart `<select>` o'rniga ishlatiladigan, mavzuga mos tanlash maydoni.
 *
 * WAI-ARIA "select-only combobox" naqshi: fokus tugmada qoladi, faol variant
 * `aria-activedescendant` orqali e'lon qilinadi. Klaviatura: ↑/↓, Home/End,
 * PageUp/PageDown, Enter/Space (tanlash), Esc (yopish), Tab, harflar bilan qidirish.
 * Ro'yxat portal orqali `body`ga chiziladi, shuning uchun `overflow: hidden`
 * konteynerlar (diagramma panellari) uni kesib qo'ymaydi.
 */
export function SelectBox<T extends string | number>({
  value,
  options,
  onChange,
  size = 'md',
  placeholder = 'Tanlang…',
  disabled,
  className = '',
  id,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: {
  value: T
  options: readonly SelectOption<T>[]
  onChange: (v: T) => void
  size?: Size
  placeholder?: string
  disabled?: boolean
  className?: string
  id?: string
  'aria-label'?: string
  'aria-labelledby'?: string
}) {
  const autoId = useId()
  const listId = `${autoId}-list`
  const optionId = (i: number) => `${autoId}-opt-${i}`
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [pos, setPos] = useState<{ top: number; left: number; minWidth: number; maxHeight: number; up: boolean } | null>(null)
  const typeahead = useRef({ text: '', timer: 0 as ReturnType<typeof setTimeout> | 0 })

  const selectedIndex = options.findIndex((o) => o.value === value)
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined

  const enabledIndex = useCallback(
    (from: number, dir: 1 | -1) => {
      for (let i = from; i >= 0 && i < options.length; i += dir) if (!options[i].disabled) return i
      return -1
    },
    [options],
  )

  const openList = (at?: number) => {
    if (disabled || options.length === 0) return
    setActive(at ?? (selectedIndex >= 0 ? selectedIndex : enabledIndex(0, 1)))
    setOpen(true)
  }
  const close = (focusTrigger = true) => {
    setOpen(false)
    if (focusTrigger) triggerRef.current?.focus()
  }
  const commit = (i: number) => {
    const opt = options[i]
    if (!opt || opt.disabled) return
    close()
    if (opt.value !== value) onChange(opt.value)
  }

  // --- Joylashuv: trigger ostida (joy bo'lmasa — ustida) ---
  const place = useCallback(() => {
    const el = triggerRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const below = window.innerHeight - r.bottom - GAP - 8
    const above = r.top - GAP - 8
    const up = below < Math.min(MAX_LIST_HEIGHT, 160) && above > below
    setPos({
      top: up ? r.top - GAP : r.bottom + GAP,
      left: Math.min(r.left, Math.max(8, window.innerWidth - Math.max(r.width, 160) - 8)),
      minWidth: r.width,
      maxHeight: Math.max(120, Math.min(MAX_LIST_HEIGHT, up ? above : below)),
      up,
    })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, place])

  // Tashqariga bosilganda yopish
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (triggerRef.current?.contains(t) || listRef.current?.contains(t)) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  // Faol variantni ko'rinadigan joyga aylantirish
  useEffect(() => {
    if (!open || active < 0) return
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [open, active, pos])

  useEffect(() => () => clearTimeout(typeahead.current.timer || undefined), [])

  const search = (ch: string) => {
    const ta = typeahead.current
    clearTimeout(ta.timer || undefined)
    ta.text += ch.toLowerCase()
    ta.timer = setTimeout(() => (ta.text = ''), 600)
    const start = open ? active : selectedIndex
    const n = options.length
    // Bir xil harf qayta bosilsa — keyingi mos variantga o'tadi
    const same = ta.text.split('').every((c) => c === ta.text[0])
    const query = same ? ta.text[0] : ta.text
    for (let k = same || ta.text.length === 1 ? 1 : 0; k <= n; k++) {
      const i = (((start < 0 ? 0 : start) + k) % n + n) % n
      const o = options[i]
      if (!o.disabled && o.label.toLowerCase().startsWith(query)) {
        if (open) setActive(i)
        else if (o.value !== value) onChange(o.value)
        return
      }
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    const last = options.length - 1
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault()
        if (e.key === 'ArrowUp' && !e.altKey) openList(selectedIndex >= 0 ? selectedIndex : enabledIndex(last, -1))
        else openList()
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault()
        openList(e.key === 'Home' ? enabledIndex(0, 1) : enabledIndex(last, -1))
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        search(e.key)
      }
      return
    }
    switch (e.key) {
      case 'ArrowDown': {
        e.preventDefault()
        const n = enabledIndex(active + 1, 1)
        if (n >= 0) setActive(n)
        break
      }
      case 'ArrowUp': {
        e.preventDefault()
        if (e.altKey) {
          commit(active)
          break
        }
        const n = enabledIndex(active - 1, -1)
        if (n >= 0) setActive(n)
        break
      }
      case 'Home':
        e.preventDefault()
        setActive(enabledIndex(0, 1))
        break
      case 'End':
        e.preventDefault()
        setActive(enabledIndex(last, -1))
        break
      case 'PageDown':
        e.preventDefault()
        setActive(enabledIndex(Math.min(last, active + 8), -1))
        break
      case 'PageUp':
        e.preventDefault()
        setActive(enabledIndex(Math.max(0, active - 8), 1))
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (e.key === ' ' && typeahead.current.text) search(' ')
        else commit(active)
        break
      case 'Escape':
        e.preventDefault()
        close()
        break
      case 'Tab':
        setOpen(false)
        break
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) search(e.key)
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        data-value={selected ? String(selected.value) : ''}
        disabled={disabled}
        onClick={() => (open ? close(false) : openList())}
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          // Fokus ro'yxat ichiga o'tmasa (masalan, Tab) yopamiz
          if (!listRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false)
        }}
        className={`group inline-flex max-w-full min-w-0 items-center justify-between border bg-white text-left font-medium text-slate-800 shadow-xs transition-colors select-none hover:border-slate-300 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-slate-600 ${
          open
            ? 'border-sky-500 ring-3 ring-sky-500/20 dark:border-sky-400'
            : 'border-slate-200 dark:border-slate-700'
        } ${TRIGGER_SIZE[size]} ${className}`}
      >
        <span className={`truncate ${selected ? '' : 'text-slate-400 dark:text-slate-500'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <IconChevronDown
          size={size === 'md' ? 16 : 14}
          className={`shrink-0 text-slate-400 transition-transform group-hover:text-slate-600 dark:group-hover:text-slate-300 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            style={
              pos
                ? {
                    top: pos.top,
                    left: pos.left,
                    minWidth: pos.minWidth,
                    maxHeight: pos.maxHeight,
                    transform: pos.up ? 'translateY(-100%)' : undefined,
                  }
                : { visibility: 'hidden' }
            }
            className="fixed z-50 max-w-[min(28rem,calc(100vw-16px))] animate-pop-in overflow-auto rounded-xl border border-slate-200 bg-white p-1 text-sm shadow-pop outline-none dark:border-slate-700 dark:bg-slate-900 dark:shadow-black/50"
            onMouseDown={(e) => e.preventDefault() /* fokus trigger'da qolsin */}
          >
            {options.map((o, i) => {
              const isSelected = i === selectedIndex
              return (
                <li
                  key={String(o.value)}
                  id={optionId(i)}
                  data-index={i}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={o.disabled || undefined}
                  onMouseMove={() => !o.disabled && active !== i && setActive(i)}
                  onClick={() => commit(i)}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg py-1.5 pr-2 pl-2 ${size === 'md' ? '' : 'text-xs'} ${
                    o.disabled
                      ? 'cursor-not-allowed opacity-40'
                      : i === active
                        ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white'
                        : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <IconCheck
                    size={14}
                    className={`shrink-0 text-sky-600 dark:text-sky-400 ${isSelected ? '' : 'invisible'}`}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={`truncate ${isSelected ? 'font-semibold' : ''}`}>{o.label}</span>
                    {o.hint && <span className="truncate text-xs text-slate-500 dark:text-slate-400">{o.hint}</span>}
                  </span>
                </li>
              )
            })}
          </ul>,
          document.body,
        )}
    </>
  )
}

/** Kod namunalarini tanlash (JS stepper, Event Loop, Code graph uchun umumiy). */
export function SampleSelect({
  samples,
  value,
  onChange,
}: {
  samples: readonly { id: string; title: string }[]
  value: string
  onChange: (id: string) => void
}) {
  const labelId = useId()
  const options: SelectOption<string>[] = samples.map((s) => ({ value: s.id, label: s.title }))
  if (value === '') options.unshift({ value: '', label: 'Ulashilgan kod', disabled: true })
  return (
    <div className="flex items-center gap-2 text-sm">
      <span id={labelId} className="text-slate-600 dark:text-slate-300">
        Namuna
      </span>
      <SelectBox aria-labelledby={labelId} value={value} options={options} onChange={onChange} className="min-w-56 sm:max-w-[22rem]" />
    </div>
  )
}
