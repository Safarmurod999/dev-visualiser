import { getVisualisation } from '@/catalog/catalog'
import { RELATED } from '@/catalog/related'
import { VISUALISATIONS } from '@/catalog/catalog'
import { LESSONS } from './lessons'
import { nextInPath, pathLessons, pathProgress, PATHS, pathsFor } from './paths'

describe('learning paths', () => {
  it('reference existing lessons and cover every lesson exactly once', () => {
    const ids = PATHS.flatMap((p) => p.lessons)
    expect(new Set(ids).size).toBe(ids.length)
    expect([...ids].sort()).toEqual(LESSONS.map((l) => l.id).sort())
    for (const p of PATHS) expect(pathLessons(p)).toHaveLength(p.lessons.length)
  })

  it('follow the roadmap grouping', () => {
    const byId = Object.fromEntries(PATHS.map((p) => [p.id, p.lessons.map((id) => LESSONS.find((l) => l.id === id)!.vizId)]))
    expect(byId['backend-basics']).toEqual(['http', 'dns', 'load-balancer', 'rate-limiter'])
    expect(byId.databases).toEqual(['postgres-tx', 'btree', 'replication', 'sharding'])
    expect(byId.reliability).toEqual(['resilience', 'raft', 'cdn'])
    expect(byId.infra).toEqual(['docker', 'kubernetes'])
  })

  it('computes the next lesson and progress', () => {
    const infra = PATHS.find((p) => p.id === 'infra')!
    expect(nextInPath(infra, 'docker-layers')?.id).toBe('kubernetes-basics')
    expect(nextInPath(infra, 'kubernetes-basics')).toBeUndefined()
    expect(pathsFor('dns-resolution').map((p) => p.id)).toEqual(['backend-basics'])
    const prog = pathProgress(infra, { 'docker-layers': true })
    expect(prog).toMatchObject({ done: 1, total: 2 })
    expect(prog.next?.id).toBe('kubernetes-basics')
    expect(pathProgress(infra, { 'docker-layers': true, 'kubernetes-basics': true }).next).toBeUndefined()
  })
})

describe('related visualisations', () => {
  it('link every available visualisation to other available ones', () => {
    for (const v of VISUALISATIONS.filter((x) => x.status === 'available')) {
      const links = RELATED[v.id]
      expect(links?.length, v.id).toBeGreaterThan(0)
      for (const r of links) {
        expect(r.id).not.toBe(v.id)
        expect(getVisualisation(r.id)?.status, `${v.id} → ${r.id}`).toBe('available')
      }
    }
    for (const id of Object.keys(RELATED)) expect(getVisualisation(id), id).toBeDefined()
  })
})
