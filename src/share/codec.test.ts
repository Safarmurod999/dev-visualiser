import { buildShareUrl, decodeShare, encodeShare, readShareHash, ShareError } from './codec'

describe('share codec', () => {
  it('round-trips state, including unicode text', async () => {
    const data = { code: "console.log('Salom, dunyo — o‘zbekcha')", t: 12, nested: { a: [1, 2, 3] } }
    const encoded = await encodeShare('js-stepper', data)
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)
    const decoded = await decodeShare(encoded)
    expect(decoded).toEqual({ v: 1, viz: 'js-stepper', d: data })
  })

  it('compresses repetitive state', async () => {
    const big = { in: Array.from({ length: 200 }, (_, i) => ({ tick: i, input: { type: 'addConsumer', groupId: 'billing' } })) }
    const encoded = await encodeShare('kafka', big)
    expect(encoded.length).toBeLessThan(JSON.stringify(big).length / 4)
  })

  it('rejects broken or foreign payloads', async () => {
    await expect(decodeShare('not-a-valid-payload')).rejects.toBeInstanceOf(ShareError)
    const wrongShape = await encodeShare('x', 1)
    // to'g'ri shakl, lekin versiyani buzamiz
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 99, viz: 'kafka', d: {} }))
    const stream = new Response(bytes).body!.pipeThrough(new CompressionStream('deflate-raw'))
    const buf = new Uint8Array(await new Response(stream).arrayBuffer())
    const b64 = btoa(String.fromCharCode(...buf)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    await expect(decodeShare(b64)).rejects.toThrow(/v99/)
    await expect(decodeShare(wrongShape)).resolves.toMatchObject({ viz: 'x', d: 1 })
  })

  it('reads and builds the #s= hash', () => {
    expect(readShareHash('#s=abc_-1')).toBe('abc_-1')
    expect(readShareHash('#foo=1&s=xyz')).toBe('xyz')
    expect(readShareHash('#other')).toBeNull()
    expect(buildShareUrl('https://x.dev/viz/kafka?lesson=a&step=2&q=1#old', 'ENC')).toBe('https://x.dev/viz/kafka?q=1#s=ENC')
  })
})
