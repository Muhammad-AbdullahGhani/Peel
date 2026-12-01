// Keeps the app's own pages and files for quick starts. Photos and edits (/api) are never cached.
const C = 'peel-2';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n !== C).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api') || u.searchParams.has('key') || e.request.headers.has('range')) return;
  const keep = async (r) => { if (r.ok && r.type === 'basic') (await caches.open(C)).put(e.request, r.clone()); return r; };
  // Hashed files never change; everything else asks the server first and falls back to the copy.
  if (u.pathname.startsWith('/assets/')) e.respondWith(caches.match(e.request).then((m) => m || fetch(e.request).then(keep)));
  else e.respondWith(fetch(e.request).then(keep).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()));
});
