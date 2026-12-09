import { VISUALISATION_COMPONENTS } from '@/visualisations/registry'
import { byCategory, bySection, getVisualisation, SECTION_ORDER, VISUALISATIONS } from './catalog'

describe('catalog', () => {
  it('has unique ids', () => {
    const ids = VISUALISATIONS.map((v) => v.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('uses url-safe ids', () => {
    for (const v of VISUALISATIONS) expect(v.id).toMatch(/^[a-z0-9-]+$/)
  })

  it('finds by id and category', () => {
    expect(getVisualisation('kafka')?.category).toBe('system')
    expect(getVisualisation('nope')).toBeUndefined()
    expect(byCategory('code').every((v) => v.category === 'code')).toBe(true)
  })
})

describe('catalog sections and planned entries', () => {
  it('puts every system visualisation into a known section', () => {
    for (const v of byCategory('system')) expect(SECTION_ORDER).toContain(v.section)
    for (const v of byCategory('code')) expect(v.section).toBeUndefined()
  })

  it('groups by section in the declared order without losing entries', () => {
    const groups = bySection()
    expect(groups.map((g) => g.section)).toEqual(SECTION_ORDER.filter((s) => groups.some((g) => g.section === s)))
    expect(groups.reduce((n, g) => n + g.items.length, 0)).toBe(byCategory('system').length)
  })

  it('has a component exactly for the available entries', () => {
    for (const v of VISUALISATIONS) expect(Boolean(VISUALISATION_COMPONENTS[v.id]), v.id).toBe(v.status === 'available')
  })

  it('lists the 13 planned simulations of docs/ROADMAP_SYSTEMS.md (steps 12–24)', () => {
    const planned = VISUALISATIONS.filter((v) => v.status === 'planned')
    expect(planned.map((v) => v.roadmapStep).sort((a, b) => a - b)).toEqual(Array.from({ length: 13 }, (_, i) => 12 + i))
  })
})
