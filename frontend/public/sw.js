const CACHE = 'expense-tracker-v6'
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png']

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const response = await fetch('./precache-manifest.json', { cache: 'no-store' })
    if (!response.ok) throw new Error('Could not load the offline asset manifest.')
    const assets = await response.json()
    const cache = await caches.open(CACHE)
    await cache.addAll([...SHELL, ...assets])
  })())
})

self.addEventListener('message', (e) => {
  if (e.data?.type === 'SKIP_WAITING') e.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  const scope = new URL(self.registration.scope)
  if (e.request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return
  // Navigations: network first so deploys show up immediately, cache as offline fallback.
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('./index.html')))
    return
  }
  e.respondWith(
    caches.open(CACHE).then((cache) => cache.match(e.request)).then(
      (hit) =>
        hit ||
        fetch(e.request)
          .then((res) => {
            if (res.ok) e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, res.clone())))
            return res
          })
          .catch(() => new Response('Offline and this file is not cached.', { status: 503 }))
    )
  )
})
