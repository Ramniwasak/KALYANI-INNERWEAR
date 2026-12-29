// Opens the software without internet. The page itself is always asked from the site first, so an update shows at once.
const CACHE = 'kalyani-2'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  const keep = res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)) } return res }
  // Files in assets/ have a new name when they change, so a kept copy is never old.
  if (url.pathname.includes('/assets/')) e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(keep)))
  else e.respondWith(fetch(e.request).then(keep).catch(() => caches.match(e.request, { ignoreSearch: true })))
})
