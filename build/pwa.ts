import { createHash } from 'node:crypto'
import type { Plugin } from 'vite'

/**
 * Kichik PWA plagini (qo'shimcha kutubxonasiz): build oxirida `sw.js` yaratadi.
 * Service worker barcha build fayllarini (JS chunk'lar, CSS, ikonalar) oldindan keshlaydi,
 * shuning uchun bir marta ochilgandan keyin ilova to'liq oflayn ishlaydi.
 * Kesh nomi fayllar ro'yxatining xeshidan olinadi: yangi deploy — yangi kesh.
 */
export function pwa(): Plugin {
  return {
    name: 'dev-visualiser:pwa',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle)
        .filter((f) => !f.endsWith('.map') && f !== 'sw.js')
        .sort()
      const publicFiles = ['favicon.svg', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png']
      const precache = ['/', ...[...files, ...publicFiles].map((f) => `/${f}`)]
      const version = createHash('sha256').update(precache.join('\n')).digest('hex').slice(0, 12)
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorker(version, [...new Set(precache)]) })
    },
  }
}

function serviceWorker(version: string, precache: string[]): string {
  return `// Avtomatik yaratilgan (build/pwa.ts). Qo'lda tahrirlamang.
const CACHE = 'dev-visualiser-${version}'
const PRECACHE = ${JSON.stringify(precache)}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('dev-visualiser-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // Sahifa navigatsiyasi: avval tarmoq (yangi versiya), bo'lmasa keshdagi index (SPA marshrutlari)
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put('/', copy))
          return res
        })
        .catch(() => caches.match('/', { cacheName: CACHE, ignoreVary: true })),
    )
    return
  }

  // Statik fayllar (xeshlangan nomli): avval kesh
  event.respondWith(
    caches.match(req, { cacheName: CACHE, ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(req, copy))
          }
          return res
        }),
    ),
  )
})
`
}
