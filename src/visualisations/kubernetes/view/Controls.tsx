import type { SimulationEngine } from '@/engine'
import { Panel, Slider, Stepper } from '@/ui/controls'
import type { K8sConfig, K8sInput, K8sState } from '../model'

type Engine = SimulationEngine<K8sState, K8sConfig, K8sInput>

function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex items-center gap-2 text-xs" title={hint}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export function K8sControls({ engine }: { engine: Engine }) {
  const s = engine.state
  const c = s.config
  const send = (i: K8sInput) => engine.dispatch(i)
  const ready = s.nodes.filter((n) => n.status === 'Ready')
  const down = s.nodes.find((n) => n.status === 'NotReady')
  return (
    <div className="flex flex-col gap-3">
      <Panel title="Deployment">
        <Stepper
          label="Replikalar"
          value={s.dep.replicas}
          min={0}
          max={20}
          onDec={() => send({ type: 'scale', replicas: s.dep.replicas - 1 })}
          onInc={() => send({ type: 'scale', replicas: s.dep.replicas + 1 })}
          hint={c.hpa ? 'HPA yoqilgan: u replikalarni o‘zi boshqaradi' : undefined}
        />
        <Check label="Readiness probe" checked={c.readiness} onChange={(v) => send({ type: 'setProbes', readiness: v })} hint="Pod ilova tayyor bo‘lgandagina Service’ga qo‘shiladi" />
        <Check label="Liveness probe" checked={c.liveness} onChange={(v) => send({ type: 'setProbes', liveness: v })} hint="Osilib qolgan konteyner qayta ishga tushiriladi" />
        <Stepper label="maxSurge" value={c.maxSurge} min={0} max={5} onDec={() => send({ type: 'setStrategy', maxSurge: c.maxSurge - 1 })} onInc={() => send({ type: 'setStrategy', maxSurge: c.maxSurge + 1 })} hint="Rollout paytida desired’dan ortiq nechta pod bo‘lishi mumkin" />
        <Stepper label="maxUnavailable" value={c.maxUnavailable} min={0} max={5} onDec={() => send({ type: 'setStrategy', maxUnavailable: c.maxUnavailable - 1 })} onInc={() => send({ type: 'setStrategy', maxUnavailable: c.maxUnavailable + 1 })} hint="Rollout paytida nechta pod tayyor bo‘lmasligi mumkin" />
        <div className="flex flex-wrap gap-1.5">
          <button className="btn btn-sm btn-primary" onClick={() => send({ type: 'deploy', kind: 'ok' })}>
            Yangi versiya
          </button>
          <button className="btn btn-sm" onClick={() => send({ type: 'deploy', kind: 'broken' })} title="Ilova ishga tushishi bilan yiqiladi">
            Buzuq versiya
          </button>
          <button className="btn btn-sm" onClick={() => send({ type: 'deploy', kind: 'leak' })} title="Xotira +20 MB/s oqadi">
            Xotira oqishi
          </button>
          <button className="btn btn-sm btn-ghost" disabled={s.dep.prev === null} onClick={() => send({ type: 'rollback' })}>
            Rollback
          </button>
        </div>
      </Panel>

      <Panel title="Autoscaling">
        <Check label="HPA (CPU bo‘yicha)" checked={c.hpa} onChange={(v) => send({ type: 'setHpa', on: v })} />
        {c.hpa && (
          <>
            <Slider label="Maqsad CPU" value={c.hpaTarget} min={20} max={100} step={5} unit="%" onCommit={(v) => send({ type: 'setHpa', target: v })} />
            <Stepper label="Min replika" value={c.hpaMin} min={1} max={c.hpaMax} onDec={() => send({ type: 'setHpa', min: c.hpaMin - 1 })} onInc={() => send({ type: 'setHpa', min: c.hpaMin + 1 })} />
            <Stepper label="Max replika" value={c.hpaMax} min={c.hpaMin} max={20} onDec={() => send({ type: 'setHpa', max: c.hpaMax - 1 })} onInc={() => send({ type: 'setHpa', max: c.hpaMax + 1 })} />
            <Slider label="Kamaytirish oynasi" value={c.stabilization} min={0} max={60} unit="s" onCommit={(v) => send({ type: 'setHpa', stabilization: v })} />
          </>
        )}
        <Check label="Cluster autoscaler" checked={c.autoscaler} onChange={(v) => send({ type: 'setAutoscaler', on: v })} hint={`Pending pod’lar uchun yangi node (~${c.provision} s), ko‘pi bilan ${c.maxNodes} ta`} />
      </Panel>

      <Panel title="Trafik">
        <Slider label="So‘rovlar" value={c.rate} min={0} max={1200} step={20} unit="so‘rov/s" onCommit={(v) => send({ type: 'setTraffic', rate: v, ramp: 2 })} />
        <p className="text-[11px] leading-snug text-slate-500">
          Har pod {c.cpuPerReq}m CPU / so‘rov/s; limit {c.cpuLimit}m → ko‘pi bilan {Math.round(c.cpuLimit / c.cpuPerReq)} so‘rov/s.
        </p>
      </Panel>

      <Panel title="Chaos">
        <div className="flex flex-wrap gap-1.5">
          <button className="btn btn-sm btn-danger" disabled={ready.length === 0} onClick={() => send({ type: 'nodeDown' })} title="Eng ko‘p pod’li node">
            Node’ni yiqitish
          </button>
          <button className="btn btn-sm" disabled={!down} onClick={() => send({ type: 'nodeUp' })}>
            Node’ni tiklash
          </button>
          <button className="btn btn-sm" onClick={() => send({ type: 'killPod' })}>
            Pod’ni o‘ldirish
          </button>
          <button className="btn btn-sm" onClick={() => send({ type: 'hangPod' })} title="Jarayon tirik, lekin javob bermaydi">
            Pod osilib qolsin
          </button>
        </div>
      </Panel>
    </div>
  )
}
