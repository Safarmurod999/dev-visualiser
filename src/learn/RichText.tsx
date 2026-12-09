import type { ReactNode } from 'react'

/** Juda kichik matn renderer: paragraflar (bo'sh qator), **qalin** va `kod`. HTML ishlatilmaydi. */
export function RichText({ text, className = '' }: { text: string; className?: string }) {
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      {text.split(/\n{2,}/).map((p, i) => (
        <p key={i}>{inline(p)}</p>
      ))}
    </div>
  )
}

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /\*\*([^*]+)\*\*|`([^`]+)`/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[1] !== undefined) out.push(<strong key={m.index}>{m[1]}</strong>)
    else
      out.push(
        <code key={m.index} className="rounded bg-slate-100 px-1 font-mono text-[0.9em] dark:bg-slate-800">
          {m[2]}
        </code>,
      )
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
