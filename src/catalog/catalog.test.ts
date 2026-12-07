import { byCategory, getVisualisation, VISUALISATIONS } from './catalog'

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
