/**
 * Ulashish havolasi uchun holatni siqish: JSON → deflate-raw → base64url.
 * Brauzerning o'z CompressionStream API'si ishlatiladi (qo'shimcha kutubxonasiz).
 */

export const SHARE_VERSION = 1

export interface SharePayload {
  v: number
  /** Vizualizatsiya id'si (katalogdagi). */
  viz: string
  /** Vizualizatsiyaga xos holat. */
  d: unknown
}

export class ShareError extends Error {}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(bytes as BodyInit).body!.pipeThrough(stream)
  return new Uint8Array(await new Response(out).arrayBuffer())
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

export async function encodeShare(viz: string, data: unknown): Promise<string> {
  const payload: SharePayload = { v: SHARE_VERSION, viz, d: data }
  const json = new TextEncoder().encode(JSON.stringify(payload))
  return toBase64Url(await pipe(json, new CompressionStream('deflate-raw')))
}

export async function decodeShare(text: string): Promise<SharePayload> {
  let parsed: unknown
  try {
    const bytes = await pipe(fromBase64Url(text), new DecompressionStream('deflate-raw'))
    parsed = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new ShareError('Havola buzilgan: holatni o‘qib bo‘lmadi.')
  }
  const p = parsed as Partial<SharePayload> | null
  if (!p || typeof p !== 'object' || typeof p.viz !== 'string' || !('d' in p)) {
    throw new ShareError('Havolada vizualizatsiya holati topilmadi.')
  }
  if (p.v !== SHARE_VERSION) throw new ShareError(`Havola formati (v${String(p.v)}) qo‘llab-quvvatlanmaydi.`)
  return p as SharePayload
}

/** `#s=...` ko'rinishidagi hash'dan siqilgan qismni ajratish. */
export function readShareHash(hash: string): string | null {
  const m = /(?:^#|&)s=([A-Za-z0-9_-]+)/.exec(hash)
  return m ? m[1] : null
}

export function buildShareUrl(base: string, encoded: string): string {
  const url = new URL(base)
  url.hash = `s=${encoded}`
  url.searchParams.delete('lesson')
  url.searchParams.delete('step')
  return url.toString()
}
