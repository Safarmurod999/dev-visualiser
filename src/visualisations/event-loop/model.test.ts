import { createEventLoopRun } from './run'

function output(code: string) {
  const { player, error } = createEventLoopRun(code)
  if (error) throw new Error(error.message)
  player!.seek(player!.maxTick)
  expect(player!.state.done).toBe(true)
  return player!.state.console.map((c) => c.text)
}

describe('event loop order', () => {
  it('sync, microtask, then macrotask', () => {
    expect(
      output(`console.log('A')
setTimeout(() => console.log('B'), 0)
Promise.resolve().then(() => console.log('C'))
console.log('D')`),
    ).toEqual(['A', 'D', 'C', 'B'])
  })

  it('async/await resumes after sync code', () => {
    expect(
      output(`async function f() {
  console.log('1')
  await null
  console.log('3')
}
f()
console.log('2')`),
    ).toEqual(['1', '2', '3'])
  })

  it('drains all microtasks (including newly queued) before the next timer', () => {
    expect(
      output(`setTimeout(() => console.log('timeout'), 0)
Promise.resolve().then(() => {
  console.log('p1')
  queueMicrotask(() => console.log('micro in p1'))
}).then(() => console.log('p2'))`),
    ).toEqual(['p1', 'micro in p1', 'p2', 'timeout'])
  })

  it('orders timers by delay and handles microtasks inside timers', () => {
    expect(
      output(`setTimeout(() => console.log('t100'), 100)
setTimeout(() => {
  console.log('t10')
  Promise.resolve().then(() => console.log('micro after t10'))
}, 10)
setTimeout(() => console.log('t10b'), 10)`),
    ).toEqual(['t10', 'micro after t10', 't10b', 't100'])
  })

  it('new Promise executor runs synchronously; resolve via setTimeout', () => {
    expect(
      output(`const p = new Promise((resolve) => {
  console.log('executor')
  setTimeout(resolve, 50)
})
p.then(() => console.log('resolved'))
console.log('after')`),
    ).toEqual(['executor', 'after', 'resolved'])
  })

  it('await new Promise / await async function', () => {
    expect(
      output(`async function load() {
  console.log('load start')
  await delay(100)
  console.log('load end')
  return 1
}
async function main() {
  console.log('main start')
  await load()
  console.log('main end')
}
main().then(() => console.log('done'))
console.log('sync end')`),
    ).toEqual(['main start', 'load start', 'sync end', 'load end', 'main end', 'done'])
  })

  it('fetch().then(r => r.json()).then(...) chain and catch skipping', () => {
    expect(
      output(`fetch('/api').then((r) => r.json()).then(() => console.log('data'))
Promise.reject('x').then(() => console.log('never')).catch(() => console.log('caught'))
console.log('sync')`),
    ).toEqual(['sync', 'caught', 'data'])
  })

  it('blocking work delays a 0ms timer and advances the clock', () => {
    const { player } = createEventLoopRun(`setTimeout(() => console.log('late'), 0)
blockFor(500)
console.log('block done')`)
    player!.seek(player!.maxTick)
    expect(player!.state.console.map((c) => c.text)).toEqual(['block done', 'late'])
    expect(player!.state.nowMs).toBe(500)
  })

  it('throw in a then-callback rejects; uncaught throw is reported', () => {
    expect(
      output(`Promise.resolve().then(() => { throw new Error('boom') }).catch(() => console.log('handled'))
setTimeout(() => { throw new Error('oops') }, 0)`),
    ).toEqual(['handled', 'Uncaught Error: oops'])
  })

  it('reports unhandled rejections after microtasks drain', () => {
    const out = output(`Promise.reject('x').then(() => console.log('never'))\nconsole.log('sync')`)
    expect(out).toEqual(['sync', 'Uncaught (in promise) — .then() natijasi'])
  })

  it('requestAnimationFrame runs at the next frame', () => {
    expect(
      output(`requestAnimationFrame(() => console.log('raf'))
setTimeout(() => console.log('t0'), 0)
setTimeout(() => console.log('t50'), 50)`),
    ).toEqual(['t0', 'raf', 't50'])
  })

  it('rewinds deterministically', () => {
    const { player } = createEventLoopRun(`setTimeout(() => console.log('B'), 0)\nconsole.log('A')`)
    player!.seek(player!.maxTick)
    const end = JSON.stringify(player!.state.console)
    player!.seek(2)
    player!.seek(player!.maxTick)
    expect(JSON.stringify(player!.state.console)).toBe(end)
  })

  it('reports unsupported code with a line', () => {
    const { error } = createEventLoopRun(`for (let i = 0; i < 3; i++) {\n  setTimeout(() => console.log(i), 0)\n}`)
    expect(error?.line).toBe(1)
    expect(error?.message).toMatch(/qo‘llab-quvvatlanmaydi/)
  })
})

describe('samples', () => {
  it('all samples compile and finish', async () => {
    const { LOOP_SAMPLES } = await import('./samples')
    for (const s of LOOP_SAMPLES) {
      const { player, error } = createEventLoopRun(s.code)
      expect(error, s.id).toBeNull()
      expect(player!.truncated, s.id).toBe(false)
    }
  })
})
