const CACHE = 'moxie-pwa-v2';
const CORE = ['/', '/manifest.webmanifest', '/moxie-logo.png', '/moxie-mark.png'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  const isNavigation = event.request.mode === 'navigate';
  const isStaticAsset = ['script', 'style', 'font', 'image', 'manifest'].includes(event.request.destination);
  if (!isNavigation && !isStaticAsset) return;
  event.respondWith(fetch(event.request).then(async response => {
    if (response.ok && response.type === 'basic') {
      const cache = await caches.open(CACHE);
      await cache.put(event.request, response.clone());
    }
    return response;
  }).catch(async () => {
    const cached = await caches.match(event.request);
    if (cached) return cached;
    return isNavigation ? (await caches.match('/')) || Response.error() : Response.error();
  }));
});
// The service worker can display standards-based Web Push payloads once a trusted
// push sender/VAPID subscription endpoint is configured for this deployment.
self.addEventListener('push', event => {
  let data = { title: 'Moxie', body: 'You have a new update.', url: '/' };
  try { if (event.data) data = { ...data, ...event.data.json() }; } catch { if (event.data) data.body = event.data.text(); }
  event.waitUntil(self.registration.showNotification(data.title, { body: data.body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url: data.url || '/' } }));
});
self.addEventListener('notificationclick', event => { event.notification.close(); const target = new URL(event.notification.data?.url || '/', self.location.origin).href; event.waitUntil(clients.matchAll({ type:'window', includeUncontrolled:true }).then(windows => { const match=windows.find(w=>w.url.startsWith(self.location.origin)); return match ? match.focus() : clients.openWindow(target); })); });
