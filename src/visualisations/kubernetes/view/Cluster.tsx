import { allocated, available, serving, type K8sState, type KNode, type Phase, type Pod } from '../model'

const PHASE: Record<Phase, { label: string; cls: string }> = {
  Pending: { label: 'Pending', cls: 'border-dashed border-slate-400 bg-white text-slate-600 dark:border-slate-500 dark:bg-slate-900 dark:text-slate-300' },
  ContainerCreating: { label: 'Creating', cls: 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-500/50 dark:bg-sky-500/10 dark:text-sky-200' },
  Running: { label: 'Running', cls: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-500/50 dark:bg-emerald-500/10 dark:text-emerald-200' },
  CrashLoopBackOff: { label: 'CrashLoop', cls: 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-500/50 dark:bg-rose-500/10 dark:text-rose-200' },
  Terminating: { label: 'Terminating', cls: 'border-slate-300 bg-slate-100 text-slate-500 opacity-70 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-400' },
}

/** Pod holati qisqacha (rang bilan birga matn ham). */
function podStatus(s: K8sState, p: Pod, now: number): { label: string; cls: string } {
  if (p.phase === 'Running' && !p.ready) {
    const hung = p.hung !== null
    return {
      label: hung ? 'Osilgan' : now < p.appReadyAt ? 'Yuklanmoqda' : 'Ready emas',
      cls: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-200',
    }
  }
  if (p.phase === 'Running' && p.ready && !serving(s, p, now)) {
    return { label: p.hung !== null ? 'Osilgan!' : 'Javob yo‘q!', cls: 'border-rose-400 bg-amber-50 text-rose-800 dark:border-rose-500/60 dark:bg-amber-500/10 dark:text-rose-200' }
  }
  return PHASE[p.phase]
}

function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = Math.min(100, (value / max) * 100)
  return (
    <div className="flex items-center gap-2 text-[10px] text-slate-500">
      <span className="w-8 shrink-0">{label}</span>
      <span className="h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800">
        <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: pct > 85 ? 'var(--series-2)' : 'var(--series-1)' }} />
      </span>
      <span className="w-20 shrink-0 text-right font-mono tabular-nums">
        {value}/{max}
      </span>
    </div>
  )
}

function PodCard({ s, p, now, selected, onSelect }: { s: K8sState; p: Pod; now: number; selected: boolean; onSelect: (name: string) => void }) {
  const st = podStatus(s, p, now)
  const ver = s.versions[p.version - 1]
  return (
    <button
      type="button"
      onClick={() => onSelect(p.name)}
      aria-pressed={selected}
      title={p.reason || undefined}
      className={`flex w-[6.75rem] flex-col items-start gap-0.5 rounded-md border px-1.5 py-1 text-left text-[10px] leading-tight ${st.cls} ${selected ? 'ring-2 ring-sky-500' : ''}`}
    >
      <span className="flex w-full items-center justify-between gap-1">
        <span className="truncate font-mono font-semibold">{p.name.replace(/^web-/, '')}</span>
        {available(p) && <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" aria-label="Service’da" />}
      </span>
      <span className="font-medium">{st.label}</span>
      <span className="flex w-full justify-between font-mono text-[9px] opacity-80">
        <span>{ver.image.replace('web:', 'v')}</span>
        {p.restarts > 0 && <span>↻{p.restarts}</span>}
        {p.phase === 'Running' && <span>{Math.round(p.mem)}MB</span>}
      </span>
    </button>
  )
}

const NODE_STATUS: Record<KNode['status'], { label: string; cls: string }> = {
  Ready: { label: 'Ready', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  NotReady: { label: 'NotReady', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300' },
  Provisioning: { label: 'Yaratilmoqda', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300' },
}

export function Cluster({ s, now, selected, onSelect }: { s: K8sState; now: number; selected: string | null; onSelect: (name: string) => void }) {
  const c = s.config
  const pending = s.pods.filter((p) => p.phase === 'Pending')
  const eps = s.pods.filter(available)
  return (
    <figure className="card flex flex-col gap-3 p-4" aria-label="Klaster">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800/50" role="group" aria-label="Service">
        <span className="font-semibold">Service web</span>
        <span className="text-slate-500">
          {Math.round(s.traffic.rate)} so‘rov/s → <span className="font-mono">{eps.length}</span> endpoint
        </span>
        <span className="text-slate-500">
          Deployment: <span className="font-mono">{s.versions[s.dep.version - 1].image}</span>, replicas <span className="font-mono">{s.dep.replicas}</span>
          {s.dep.rollout !== null && <span className={s.dep.stalled ? 'text-rose-600 dark:text-rose-400' : 'text-sky-700 dark:text-sky-300'}> · {s.dep.stalled ? 'rollout to‘xtadi' : 'rollout davom etmoqda'}</span>}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {s.nodes.map((n) => {
          const a = allocated(s, n.name)
          const pods = s.pods.filter((p) => p.node === n.name)
          const st = NODE_STATUS[n.status]
          return (
            <section key={n.name} role="group" aria-label={n.name} className={`flex min-w-0 flex-col gap-2 rounded-lg border p-2.5 ${n.status === 'NotReady' ? 'border-rose-300 bg-rose-50/40 dark:border-rose-500/40 dark:bg-rose-500/5' : 'border-slate-200 dark:border-slate-700'}`}>
              <header className="flex items-center gap-2 text-xs">
                <span className="font-mono font-semibold">{n.name}</span>
                <span className={`rounded px-1.5 text-[10px] font-semibold ${st.cls}`}>
                  {st.label}
                  {n.status === 'Provisioning' && ` ${Math.max(0, Math.ceil(n.readyAt - now))} s`}
                </span>
                <span className="ml-auto text-[10px] text-slate-500">{a.pods} pod</span>
              </header>
              <Bar label="CPU" value={a.cpu} max={c.nodeCpu} />
              <Bar label="RAM" value={a.mem} max={c.nodeMem} />
              <div className="flex min-h-14 flex-wrap content-start gap-1.5">
                {pods.map((p) => (
                  <PodCard key={p.id} s={s} p={p} now={now} selected={selected === p.name} onSelect={onSelect} />
                ))}
              </div>
            </section>
          )
        })}
      </div>

      <section role="group" aria-label="Pending pod’lar" className="flex flex-col gap-1.5">
        <h4 className="text-xs font-semibold">
          Rejalashtirilmagan (Pending) <span className="font-normal text-slate-500">· {pending.length}</span>
        </h4>
        {pending.length === 0 ? (
          <p className="text-[11px] text-slate-500">Hamma pod node’ga joylashgan.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {pending.map((p) => (
              <PodCard key={p.id} s={s} p={p} now={now} selected={selected === p.name} onSelect={onSelect} />
            ))}
          </div>
        )}
      </section>
      <figcaption className="text-[11px] text-slate-500">CPU va RAM chiziqlari — requests bo‘yicha band qilingan joy (haqiqiy ishlatish emas). Yashil nuqta — pod Service’da. Pod’ni bosib tafsilotini ko‘ring.</figcaption>
    </figure>
  )
}

export function PodDetails({ s, name, now }: { s: K8sState; name: string; now: number }) {
  const p = s.pods.find((x) => x.name === name)
  if (!p) return <p className="text-xs text-slate-500">{name} endi yo‘q (o‘chirilgan).</p>
  const c = s.config
  const st = podStatus(s, p, now)
  const rows: [string, string][] = [
    ['Holat', `${p.phase}${p.phase === 'Running' ? ` · ${st.label}` : ''}`],
    ['Node', p.node ?? '—'],
    ['Image', s.versions[p.version - 1].image],
    ['Service’da', available(p) ? 'ha' : 'yo‘q'],
    ['Restarts', String(p.restarts)],
    ['CPU', `${Math.round(p.cpu)}m / request ${c.cpuRequest}m / limit ${c.cpuLimit}m`],
    ['Xotira', p.phase === 'Running' ? `${Math.round(p.mem)} MB / limit ${c.memLimit} MB` : '—'],
  ]
  if (p.phase === 'CrashLoopBackOff') rows.push(['Qayta ishga tushish', `${Math.max(0, p.until - now).toFixed(1)} s dan keyin`])
  return (
    <section className="card p-4" aria-label="Pod tafsiloti">
      <h3 className="mb-2 font-mono text-sm font-semibold">{p.name}</h3>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-slate-500">{k}</dt>
            <dd className="font-mono">{v}</dd>
          </div>
        ))}
        {p.reason && (
          <div className="contents">
            <dt className="text-slate-500">{p.phase === 'Pending' ? 'Sabab' : 'Oxirgi sabab'}</dt>
            <dd className="text-rose-700 dark:text-rose-300">{p.reason}</dd>
          </div>
        )}
      </dl>
    </section>
  )
}
