import { SimulationEngine } from '@/engine'
import { FiniteEngine } from '@/player/finiteEngine'
import { DEFAULT_IGNORE, dockerModel, ignored, isDockerConfig, join, parseDockerfile, simulate, type DockerConfig, type DockerState } from './model'
import { DOCKER_SCENARIOS, MULTI_STAGE, RIGHT_ORDER, WRONG_ORDER } from './presets'

const build = (dockerfile: string, changes: DockerConfig['changes'], dockerignore = DEFAULT_IGNORE) => simulate({ dockerfile, dockerignore, changes })
const statuses = (tl: ReturnType<typeof build>, b: number) => tl.builds[b].steps.map((s) => s.status)

describe('docker: parser', () => {
  it('parses stages and instructions', () => {
    const r = parseDockerfile(MULTI_STAGE)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.stages.map((s) => s.name)).toEqual(['builder', '1'])
    expect(r.stages[1].instructions[1]).toMatchObject({ op: 'COPY', from: 'builder', sources: ['/app/dist'], dest: '/usr/share/nginx/html' })
  })

  it('reports clear errors with line numbers', () => {
    expect(parseDockerfile('FROM node:20\nCOPPY . .')).toEqual({ ok: false, error: { line: 2, message: expect.stringContaining('“COPY” demoqchimisiz') } })
    expect(parseDockerfile('# izoh\nRUN echo hi')).toMatchObject({ ok: false, error: { line: 2, message: expect.stringContaining('FROM bilan boshlanishi') } })
    expect(parseDockerfile('FROM node:20\nCOPY package.json')).toMatchObject({ ok: false, error: { line: 2, message: expect.stringContaining('ikki argument') } })
    expect(parseDockerfile('FROM node:20\nCOPY --from=nope /a /b')).toMatchObject({ ok: false, error: { line: 2, message: expect.stringContaining('bosqich yuqorida yo‘q') } })
    expect(parseDockerfile('FROM node:20\nWORKDIR app')).toMatchObject({ ok: false, error: { line: 2 } })
    expect(parseDockerfile('')).toMatchObject({ ok: false })
    expect(build('FROM node:20\nfrom x', []).parseError?.line).toBe(2)
  })

  it('joins paths and applies .dockerignore patterns', () => {
    expect(join('/app', '.')).toBe('/app')
    expect(join('/app', './src/')).toBe('/app/src')
    expect(join('/', 'app')).toBe('/app')
    const p = ['node_modules', '.git', '*.md']
    expect(ignored('node_modules', p)).toBe(true)
    expect(ignored('README.md', p)).toBe(true)
    expect(ignored('src/app.js', p)).toBe(false)
  })
})

describe('docker: layer cache', () => {
  it('everything after a changed layer is rebuilt (wrong order reruns npm ci)', () => {
    const tl = build(WRONG_ORDER, ['src'])
    expect(statuses(tl, 0).every((s) => s === 'built')).toBe(true)
    // FROM, WORKDIR keshdan; COPY . . o'zgardi → qolganlari qayta
    expect(statuses(tl, 1)).toEqual(['cached', 'cached', 'built', 'built', 'built', 'built'])
    expect(tl.builds[1].time).toBeGreaterThan(20)
  })

  it('right order keeps npm ci cached on a code change, reruns it on a dependency change', () => {
    const tl = build(RIGHT_ORDER, ['src', 'deps', 'none'])
    const npm = (b: number) => tl.builds[b].steps.find((s) => s.text.startsWith('RUN npm ci'))!.status
    expect(npm(1)).toBe('cached')
    expect(npm(2)).toBe('built')
    expect(tl.builds[1].time).toBeLessThan(2)
    expect(statuses(tl, 3).every((s) => s === 'cached')).toBe(true)
  })

  it('a base image update invalidates every layer', () => {
    const tl = build(RIGHT_ORDER, ['base'])
    expect(statuses(tl, 1).every((s) => s === 'built')).toBe(true)
  })

  it('multi-stage: the final image only contains the last stage', () => {
    const tl = build(MULTI_STAGE, ['src'])
    const b = tl.builds[0]
    expect(b.ok).toBe(true)
    const builderSize = b.steps.filter((s) => s.stage === 'builder').reduce((a, s) => a + s.size, 0)
    expect(b.imageMb).toBeLessThan(60)
    expect(builderSize / b.imageMb).toBeGreaterThan(20)
    // kod o'zgarsa: builder'da npm ci keshdan, build va COPY --from qayta
    const second = tl.builds[1].steps
    expect(second.find((s) => s.text === 'RUN npm ci')!.status).toBe('cached')
    expect(second.find((s) => s.text.startsWith('COPY --from'))!.status).toBe('built')
  })

  it('without .dockerignore the context and image grow and secrets leak', () => {
    const without = build(RIGHT_ORDER, ['readme'], '')
    const withIgnore = build(RIGHT_ORDER, ['readme'])
    expect(without.builds[0].contextMb).toBeGreaterThan(200)
    expect(withIgnore.builds[0].contextMb).toBeLessThan(1)
    expect(without.builds[0].imageMb - withIgnore.builds[0].imageMb).toBeGreaterThan(200)
    expect(without.builds[0].secrets).toContain('.env')
    expect(withIgnore.builds[0].secrets).toEqual([])
    // README o'zgarishi: ignore bilan COPY . . keshdan
    expect(withIgnore.builds[1].steps.find((s) => s.text === 'COPY . .')!.status).toBe('cached')
    expect(without.builds[1].steps.find((s) => s.text === 'COPY . .')!.status).toBe('built')
  })

  it('build errors are explained and stop the build', () => {
    const tl = build('FROM node:20-alpine\nWORKDIR /app\nRUN npm ci\nCOPY . .', [])
    const b = tl.builds[0]
    expect(b.ok).toBe(false)
    expect(b.errorLine).toBe(3)
    expect(b.error).toContain('package.json topilmadi')
    expect(b.steps.at(-1)!.status).toBe('error')
    const ignoredCopy = build('FROM node:20-alpine\nCOPY .env /app/', [])
    expect(ignoredCopy.builds[0].error).toContain('.dockerignore')
  })
})

describe('docker: engine and scenarios', () => {
  it('steps through every event', () => {
    const runner = new FiniteEngine(new SimulationEngine(dockerModel, DOCKER_SCENARIOS[0].config, { seed: 0 }), (s: Readonly<DockerState>) => s.done)
    const s = runner.state as DockerState
    expect(runner.maxTick).toBe(s.timeline.events.length)
    expect(s.timeline.events.filter((e) => e.kind === 'end')).toHaveLength(3)
  })

  it('has 5 valid scenarios with unique, in-range narrative ticks', () => {
    expect(DOCKER_SCENARIOS).toHaveLength(5)
    for (const sc of DOCKER_SCENARIOS) {
      expect(isDockerConfig(sc.config)).toBe(true)
      const tl = simulate(sc.config)
      expect(tl.ok).toBe(true)
      expect(tl.builds.every((b) => b.ok)).toBe(true)
      const ticks = sc.narrative.map((n) => n.tick)
      expect(new Set(ticks).size).toBe(ticks.length)
      for (const t of ticks) expect(t).toBeLessThanOrEqual(tl.events.length)
    }
    expect(isDockerConfig({ dockerfile: 'x', dockerignore: '', changes: ['oops'] })).toBe(false)
  })
})
