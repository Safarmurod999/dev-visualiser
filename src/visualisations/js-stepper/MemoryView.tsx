import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { FrameSnap, HeapSnap, SnapValue, TraceStep } from './interpreter/types'

/** O'zgaruvchi qiymati: primitivlar matn, havolalar esa heap'ga strelka chiqadigan nuqta. */
function Value({ v, src }: { v: SnapValue; src: string }) {
  switch (v.k) {
    case 'num':
      return <span className="text-sky-700 dark:text-sky-300">{String(v.v)}</span>
    case 'str':
      return <span className="text-emerald-700 dark:text-emerald-300">"{v.v}"</span>
    case 'bool':
      return <span className="text-violet-700 dark:text-violet-300">{String(v.v)}</span>
    case 'null':
      return <span className="text-slate-400">null</span>
    case 'undef':
      return <span className="text-slate-400">undefined</span>
    case 'ref':
      return (
        <span
          data-src={src}
          data-target={v.id}
          className="inline-block h-2.5 w-2.5 rounded-full bg-slate-700 align-middle dark:bg-slate-200"
          aria-label={`#${v.id} obyektga havola`}
        />
      )
  }
}

function FrameCard({ f, active, changed }: { f: FrameSnap; active: boolean; changed: Set<string> }) {
  return (
    <div
      className={`rounded-lg border bg-white text-xs dark:bg-slate-900 ${
        active ? 'border-sky-500 ring-2 ring-sky-400/40' : 'border-slate-200 dark:border-slate-700'
      }`}
    >
      <div className="flex items-center justify-between border-b border-slate-100 px-2.5 py-1.5 dark:border-slate-800">
        <span className="font-semibold">{f.name}</span>
        <span className="text-[10px] text-slate-400">{f.line}-qator</span>
      </div>
      <table className="w-full font-mono">
        <tbody>
          {f.vars.length === 0 && (
            <tr>
              <td className="px-2.5 py-1 text-slate-400">o‘zgaruvchi yo‘q</td>
            </tr>
          )}
          {f.vars.map((v) => (
            <tr key={v.name} className={changed.has(`${f.id}:${v.name}`) ? 'bg-amber-100/70 dark:bg-amber-900/30' : ''}>
              <td className="w-1/2 px-2.5 py-1 text-right text-slate-500">
                {v.constant && <span className="mr-1 text-[9px] text-slate-400">const</span>}
                {v.name}
              </td>
              <td className="px-2.5 py-1">
                <Value v={v.value} src={`f${f.id}:${v.name}`} />
              </td>
            </tr>
          ))}
          {f.returnValue && (
            <tr className="bg-sky-50 dark:bg-sky-900/30">
              <td className="px-2.5 py-1 text-right text-sky-700 dark:text-sky-300">↩ qaytaradi</td>
              <td className="px-2.5 py-1">
                <Value v={f.returnValue} src={`f${f.id}:return`} />
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

function HeapBox({ id, h }: { id: number; h: HeapSnap }) {
  let body: ReactNode
  if (h.kind === 'function') {
    body = <div className="px-2.5 py-1.5 font-mono text-violet-700 dark:text-violet-300">{h.label}</div>
  } else if (h.kind === 'array') {
    body = (
      <div className="flex flex-wrap p-1.5 font-mono">
        {h.items.length === 0 && <span className="px-1 text-slate-400">[ ]</span>}
        {h.items.map((v, i) => (
          <div key={i} className="flex min-w-9 flex-col items-center border border-slate-200 dark:border-slate-700">
            <span className="w-full border-b border-slate-100 text-center text-[9px] text-slate-400 dark:border-slate-800">{i}</span>
            <span className="px-1.5 py-0.5">
              <Value v={v} src={`h${id}:${i}`} />
            </span>
          </div>
        ))}
      </div>
    )
  } else {
    body = (
      <table className="font-mono">
        <tbody>
          {h.entries.length === 0 && (
            <tr>
              <td className="px-2.5 py-1 text-slate-400">{'{ }'}</td>
            </tr>
          )}
          {h.entries.map(([k, v]) => (
            <tr key={k}>
              <td className="px-2.5 py-0.5 text-right text-slate-500">{k}</td>
              <td className="px-2.5 py-0.5">
                <Value v={v} src={`h${id}:${k}`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    )
  }
  return (
    <div data-heap={id} className="w-fit rounded-lg border border-slate-300 bg-white text-xs shadow-sm dark:border-slate-600 dark:bg-slate-900">
      <div className="border-b border-slate-100 px-2.5 py-0.5 text-[10px] text-slate-400 dark:border-slate-800">
        {h.kind === 'array' ? 'massiv' : h.kind === 'function' ? 'funksiya' : 'obyekt'} #{id}
      </div>
      {body}
    </div>
  )
}

interface Arrow {
  key: string
  d: string
}

/** Stack (frame'lar) va heap (obyektlar), havolalar strelka bilan. */
export function MemoryView({ step, prev }: { step: TraceStep; prev?: TraceStep }) {
  const root = useRef<HTMLDivElement>(null)
  const [arrows, setArrows] = useState<Arrow[]>([])
  const [size, setSize] = useState({ w: 0, h: 0 })

  // O'zgargan o'zgaruvchilarni belgilash
  const changed = new Set<string>()
  if (prev) {
    const before = new Map(prev.frames.flatMap((f) => f.vars.map((v) => [`${f.id}:${v.name}`, JSON.stringify(v.value)] as const)))
    for (const f of step.frames) for (const v of f.vars) if (before.get(`${f.id}:${v.name}`) !== JSON.stringify(v.value)) changed.add(`${f.id}:${v.name}`)
  }

  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const measure = () => {
      const base = el.getBoundingClientRect()
      const out: Arrow[] = []
      el.querySelectorAll<HTMLElement>('[data-src]').forEach((src) => {
        const target = el.querySelector<HTMLElement>(`[data-heap="${src.dataset.target}"]`)
        if (!target) return
        const a = src.getBoundingClientRect()
        const b = target.getBoundingClientRect()
        const x1 = a.left + a.width / 2 - base.left
        const y1 = a.top + a.height / 2 - base.top
        const y2 = b.top + 10 - base.top
        let d: string
        if (a.right < b.left) {
          // Stack -> heap: chapdan o'ngga, qutining chap chetiga
          const x2 = b.left - base.left
          const dx = Math.max(30, Math.abs(x2 - x1) / 2)
          d = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2 - 2},${y2}`
        } else {
          // Heap -> heap: qutilar ustidan o'tmaslik uchun o'ng tomondan aylanib, o'ng chetiga
          const x2 = b.right - base.left
          const cx = Math.max(x1, x2) + 40 + Math.min(60, Math.abs(y2 - y1) / 4)
          d = `M${x1},${y1} C${cx},${y1} ${cx},${y2} ${x2 + 2},${y2}`
        }
        out.push({ key: src.dataset.src!, d })
      })
      setArrows(out)
      setSize({ w: el.scrollWidth, h: el.scrollHeight })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [step])

  const heapIds = Object.keys(step.heap)
    .map(Number)
    .sort((a, b) => a - b)

  return (
    <div ref={root} className="relative grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-10">
      <section>
        <h3 className="mb-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Call stack</h3>
        <div className="flex flex-col-reverse gap-2">
          {step.frames.map((f, i) => (
            <FrameCard key={f.id} f={f} active={i === step.frames.length - 1} changed={changed} />
          ))}
        </div>
      </section>
      <section>
        <h3 className="mb-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Heap</h3>
        <div className="flex flex-col items-start gap-3">
          {heapIds.length === 0 && <p className="text-xs text-slate-400">Hali obyekt yo‘q</p>}
          {heapIds.map((id) => (
            <HeapBox key={id} id={id} h={step.heap[id]} />
          ))}
        </div>
      </section>
      <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={size.w} height={size.h} aria-hidden>
        <defs>
          <marker id="mem-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" className="fill-slate-500 dark:fill-slate-300" />
          </marker>
        </defs>
        {arrows.map((a) => (
          <path key={a.key} d={a.d} fill="none" strokeWidth={1.5} className="stroke-slate-500 dark:stroke-slate-300" markerEnd="url(#mem-arrow)" />
        ))}
      </svg>
    </div>
  )
}
