import { SimulationEngine } from '@/engine'
import { active, allocated, available, isK8sConfig, isK8sInput, k8sConfig, k8sModel, pickNode, TICKS_PER_SECOND, type K8sConfig, type K8sInput, type K8sState } from './model'
import { K8S_SCENARIOS } from './presets'

const sec = (s: number) => Math.round(s * TICKS_PER_SECOND)

function engine(config: Partial<K8sConfig>, script: [number, K8sInput][] = [], seed = 'k8s') {
  const cfg = k8sConfig(config)
  const e = new SimulationEngine(k8sModel, cfg, { seed })
  e.load(
    cfg,
    seed,
    script.map(([s, input]) => ({ tick: sec(s), input, scripted: true })),
  )
  return e
}

/** Har tick'dan keyin `check` chaqiriladi. */
function run(config: Partial<K8sConfig>, seconds: number, script: [number, K8sInput][] = [], check?: (s: K8sState, t: number) => void) {
  const e = engine(config, script)
  for (let i = 0; i < sec(seconds); i++) {
    e.step(1)
    check?.(e.state, e.tick)
  }
  return e
}

const errors = (s: K8sState) => s.totals.err

describe('kubernetes: scheduler', () => {
  it('never places a pod on a node without room for its requests', () => {
    const configs: Partial<K8sConfig>[] = [
      { cpuRequest: 700, replicas: 6 },
      { cpuRequest: 300, memRequest: 1500, replicas: 4 },
      { nodes: 2, cpuRequest: 900, replicas: 2, autoscaler: true, maxNodes: 4 },
    ]
    for (const cfg of configs) {
      run(
        cfg,
        40,
        [
          [2, { type: 'scale', replicas: 9 }],
          [10, { type: 'nodeDown' }],
          [20, { type: 'deploy', kind: 'ok' }],
          [30, { type: 'nodeUp' }],
        ],
        (s) => {
          for (const n of s.nodes) {
            const a = allocated(s, n.name)
            expect(a.cpu).toBeLessThanOrEqual(s.config.nodeCpu)
            expect(a.mem).toBeLessThanOrEqual(s.config.nodeMem)
          }
        },
      )
    }
  })

  it('leaves pods Pending with a reason when no single node fits, even if total free CPU would', () => {
    const e = run({ cpuRequest: 700, replicas: 6 }, 6, [[1, { type: 'scale', replicas: 8 }]])
    const s = e.state
    const pending = s.pods.filter((p) => p.phase === 'Pending')
    expect(pending).toHaveLength(2)
    expect(pending[0].reason).toMatch(/0\/3 node mos: 3 ta — CPU yetmaydi/)
    const free = s.nodes.reduce((a, n) => a + s.config.nodeCpu - allocated(s, n.name).cpu, 0)
    expect(free).toBeGreaterThan(700) // jami joy bor, lekin bo'lingan
    expect(pickNode(s)).toHaveProperty('reason')
  })

  it('spreads pods across the least allocated nodes', () => {
    const s = engine({ replicas: 6 }).state
    expect(s.nodes.map((n) => allocated(s, n.name).pods)).toEqual([2, 2, 2])
  })

  it('cluster autoscaler adds a node with a delay and the pending pods get scheduled', () => {
    const e = run({ cpuRequest: 700, replicas: 6, provision: 8 }, 30, [
      [1, { type: 'scale', replicas: 8 }],
      [5, { type: 'setAutoscaler', on: true }],
    ])
    const s = e.state
    expect(s.nodes).toHaveLength(4)
    expect(s.pods.filter((p) => p.phase === 'Pending')).toHaveLength(0)
    expect(active(s).filter(available)).toHaveLength(8)
    const added = e.log.find((l) => l.message.includes('so‘raldi'))!
    const ready = e.log.find((l) => l.message.includes('tayyor — Pending'))!
    expect((ready.tick - added.tick) / TICKS_PER_SECOND).toBeCloseTo(8, 0)
  })
})

describe('kubernetes: rolling deploy', () => {
  const strategies: [number, number][] = [
    [1, 0],
    [1, 1],
    [2, 1],
    [0, 2],
    [3, 0],
  ]
  for (const [maxSurge, maxUnavailable] of strategies) {
    it(`respects maxSurge ${maxSurge} / maxUnavailable ${maxUnavailable} and finishes`, () => {
      const desired = 6
      let minAvail = Infinity
      let maxTotal = 0
      const e = run({ replicas: desired, rate: 240, maxSurge, maxUnavailable, nodes: 4 }, 60, [[2, { type: 'deploy', kind: 'ok' }]], (s) => {
        const act = active(s)
        minAvail = Math.min(minAvail, act.filter(available).length)
        maxTotal = Math.max(maxTotal, act.length)
      })
      expect(minAvail).toBeGreaterThanOrEqual(desired - maxUnavailable)
      expect(maxTotal).toBeLessThanOrEqual(desired + maxSurge)
      const s = e.state
      expect(active(s).every((p) => p.version === 2 && available(p))).toBe(true)
      expect(active(s)).toHaveLength(desired)
      expect(s.dep.rollout).toBeNull()
      expect(errors(s)).toBe(0)
    })
  }

  it('without a readiness probe traffic reaches pods that are still starting', () => {
    const sc = (readiness: boolean) => run({ replicas: 6, rate: 240, maxSurge: 1, maxUnavailable: 1, readiness, startup: 4 }, 30, [[2, { type: 'deploy', kind: 'ok' }]]).state
    expect(errors(sc(true))).toBe(0)
    expect(errors(sc(false))).toBeGreaterThan(200)
  })

  it('a broken version crash-loops with growing backoff, old pods keep serving, rollback restores', () => {
    const e = engine({ replicas: 6, rate: 240, maxSurge: 1, maxUnavailable: 1 }, [
      [2, { type: 'deploy', kind: 'broken' }],
      [40, { type: 'rollback' }],
    ])
    e.step(sec(39))
    const s = e.state
    const broken = active(s).filter((p) => p.version === 2)
    expect(broken.length).toBe(2)
    expect(broken.every((p) => p.restarts >= 3 && !available(p))).toBe(true)
    expect(active(s).filter((p) => p.version === 1 && available(p))).toHaveLength(5)
    expect(s.dep.stalled).toBe(true)
    expect(errors(s)).toBe(0)
    const waits = e.log.filter((l) => l.message.startsWith(broken[0].name)).map((l) => Number(/kutish (\d+) s/.exec(l.message)?.[1]))
    expect(waits.slice(0, 4)).toEqual([1, 2, 4, 8])
    e.step(sec(15))
    expect(active(e.state).every((p) => p.version === 1 && available(p))).toBe(true)
    expect(active(e.state)).toHaveLength(6)
  })

  it('a leaking version gets OOMKilled and restarted', () => {
    const e = run({ replicas: 3, maxSurge: 1, maxUnavailable: 1 }, 50, [[2, { type: 'deploy', kind: 'leak' }]])
    const oom = e.log.filter((l) => l.message.includes('OOMKilled'))
    expect(oom.length).toBeGreaterThanOrEqual(3)
    expect(Math.max(...e.state.pods.map((p) => p.mem))).toBeLessThanOrEqual(512)
    expect(e.state.pods.some((p) => p.restarts > 0)).toBe(true)
  })
})

describe('kubernetes: HPA', () => {
  it('scales within bounds and waits for the stabilization window before scaling down', () => {
    const counts: number[] = []
    const e = run(
      { hpa: true, hpaMin: 2, hpaMax: 7, replicas: 3, rate: 120, stabilization: 15 },
      70,
      [
        [5, { type: 'setTraffic', rate: 900 }],
        [30, { type: 'setTraffic', rate: 60 }],
      ],
      (s) => counts.push(s.dep.replicas),
    )
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(2)
    expect(Math.max(...counts)).toBe(7)
    // 30 s da trafik tushdi: 15 s oyna ichida kamaymaydi
    expect(counts[sec(44)]).toBe(7)
    expect(e.state.dep.replicas).toBe(2)
  })

  it('reaches the CPU target after a spike', () => {
    const e = run({ hpa: true, hpaMin: 3, hpaMax: 10, replicas: 3, rate: 120 }, 30, [[5, { type: 'setTraffic', rate: 600, ramp: 1 }]])
    expect(e.state.dep.replicas).toBe(10)
    expect(e.state.now.util).toBeCloseTo(60, 0)
    expect(e.state.now.err).toBe(0)
  })

  it('clamps manual replicas into the HPA range when enabled', () => {
    const e = run({ replicas: 12, nodes: 4 }, 2, [[1, { type: 'setHpa', on: true, min: 2, max: 5 }]])
    expect(e.state.dep.replicas).toBeLessThanOrEqual(5)
  })
})

describe('kubernetes: chaos', () => {
  it('node failure: endpoints removed after detection, pods recreated elsewhere', () => {
    const e = engine({ replicas: 6, rate: 240 }, [[2, { type: 'nodeDown', node: 'node-1' }]])
    e.step(sec(1.5))
    expect(e.state.totals.err).toBe(0)
    e.step(sec(2))
    expect(e.state.now.err).toBeGreaterThan(0) // hali aniqlanmagan
    e.step(sec(2))
    expect(e.state.now.err).toBe(0) // endpoint'lardan chiqarildi
    e.step(sec(12))
    const s = e.state
    expect(s.pods.some((p) => p.node === 'node-1')).toBe(false)
    expect(active(s).filter(available)).toHaveLength(6)
  })

  it('liveness restarts a hung pod; without it the pod only leaves the Service', () => {
    const hung = (liveness: boolean) => run({ replicas: 3, liveness }, 8, [[1, { type: 'hangPod', pod: 'web-v1-1' }]]).state.pods.find((p) => p.name === 'web-v1-1')!
    const withLiveness = hung(true)
    expect(withLiveness.restarts).toBe(1)
    expect(withLiveness.hung).toBeNull()
    expect(available(withLiveness)).toBe(true)
    const without = hung(false)
    expect(without.restarts).toBe(0)
    expect(without.hung).not.toBeNull()
    expect(without.ready).toBe(false)
  })

  it('killing a pod makes the ReplicaSet create a new one', () => {
    const e = run({ replicas: 3 }, 8, [[1, { type: 'killPod', pod: 'web-v1-2' }]])
    expect(e.state.pods.map((p) => p.name)).not.toContain('web-v1-2')
    expect(active(e.state).filter(available)).toHaveLength(3)
  })
})

describe('kubernetes: scenarios and validation', () => {
  it('scenarios are valid and deterministic', () => {
    expect(new Set(K8S_SCENARIOS.map((s) => s.id)).size).toBe(K8S_SCENARIOS.length)
    for (const sc of K8S_SCENARIOS) {
      expect(isK8sConfig(sc.config)).toBe(true)
      for (const s of sc.script) expect(isK8sInput(s.input)).toBe(true)
      const a = new SimulationEngine(k8sModel, sc.config, { seed: sc.seed })
      a.load(sc.config, sc.seed, sc.script)
      a.step(sec(30))
      const b = new SimulationEngine(k8sModel, sc.config, { seed: sc.seed })
      b.load(sc.config, sc.seed, sc.script)
      b.step(sec(30))
      expect(a.state.history).toEqual(b.state.history)
    }
  })

  it('rejects invalid configs and inputs', () => {
    expect(isK8sConfig({ ...k8sConfig(), nodes: 0 })).toBe(false)
    expect(isK8sConfig({ ...k8sConfig(), readiness: 'yes' })).toBe(false)
    expect(isK8sInput({ type: 'deploy', kind: 'evil' })).toBe(false)
    expect(isK8sInput({ type: 'scale', replicas: 2.5 })).toBe(false)
    expect(isK8sInput({ type: 'rollback' })).toBe(true)
  })
})
