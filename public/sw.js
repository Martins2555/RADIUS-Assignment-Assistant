// RADIUS service worker.
//   * Precaches a self-contained offline page plus the app shell entry and app icons.
//   * Cleans up old radius-shell-* caches on activate.
//   * Network-first for navigations (updates cached '/' online), then /offline.html,
//     then the cached '/' shell when offline.
//   * NEVER caches POST (or any non-GET) requests or /api/* routes — chats and uploads
//     must always go straight to the network when online.
const CACHE = 'radius-shell-v2'
const PRECACHE_URLS = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/logo.webp',
  '/logo.png',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-192.png',
  '/icon-maskable-512.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(CACHE)
        await Promise.all(PRECACHE_URLS.map((url) => cache.add(url).catch(() => null)))
      } catch (e) { /* cache unavailable — still allow install to complete */ }
      await self.skipWaiting()
    })()
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter((k) => k.startsWith('radius-shell-') && k !== CACHE)
          .map((k) => caches.delete(k))
      )
      await self.clients.claim()
    })()
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  // Never intercept or cache POST/other non-GET traffic.
  if (!req || req.method !== 'GET') return

  let url
  try { url = new URL(req.url) } catch (e) { return }
  if (url.origin !== self.location.origin) return

  // Never cache API responses (streaming answers, titles, memory, uploads, etc.).
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req)
          if (fresh && fresh.ok) {
            const type = String(fresh.headers.get('content-type') || '')
            if (type.includes('text/html')) {
              const cache = await caches.open(CACHE)
              await cache.put('/', fresh.clone())
            }
          }
          return fresh
        } catch (e) {
          // Offline: prefer the self-contained offline page, then the cached shell.
          const cache = await caches.open(CACHE)
          const offlinePage = (await cache.match('/offline.html')) || (await caches.match('/offline.html'))
          if (offlinePage) return offlinePage
          const cachedShell = (await cache.match('/')) || (await caches.match('/'))
          if (cachedShell) return cachedShell
          return new Response('<!doctype html><html><body style="font-family:sans-serif;background:#06070a;color:#f3f4f6;padding:32px">RADIUS is offline. Please reconnect to the internet and try again.</body></html>', {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          })
        }
      })()
    )
    return
  }

  // Static build assets & precached icons/manifest: cache-first fallback for offline
  // reopening of a cached shell. Everything else goes straight to network.
  if (url.pathname.startsWith('/assets/') || PRECACHE_URLS.includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(req)
        if (cached) return cached
        const fresh = await fetch(req)
        if (fresh && fresh.ok) {
          try {
            const cache = await caches.open(CACHE)
            await cache.put(req, fresh.clone())
          } catch (e) { /* ignore */ }
        }
        return fresh
      })()
    )
  }
})

// ---- Push notifications -----------------------------------------------------
// The server sends a small JSON payload: { title, body, tag, url }.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = { title: 'RADIUS', body: event.data ? event.data.text() : '' }
  }
  const title = data.title || 'RADIUS'
  event.waitUntil(
    (async () => {
      // If RADIUS is open and on screen, the person is already looking at it,
      // so skip the notification (answers are shown in the app itself).
      if (data.tag === 'radius-reply') {
        const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        if (open.some((c) => c.visibilityState === 'visible' && c.focused)) return
      }
      // The app and the server can both announce the same answer: buzz only once.
      const shown = await self.registration.getNotifications({ tag: data.tag || 'radius' })
      const repeat = data.tag === 'radius-reply' && shown.some((n) => n.data && n.data.url === data.url)
      await self.registration.showNotification(title, {
        body: data.body || '',
        icon: '/logo.png',
        badge: '/logo.png',
        tag: data.tag || 'radius',
        renotify: !repeat,
        data: { url: data.url || '/' },
      })
    })()
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of all) {
        if ('focus' in client) {
          await client.focus()
          client.postMessage({ type: 'radius-open', url })
          return
        }
      }
      if (self.clients.openWindow) await self.clients.openWindow(url)
    })()
  )
})
