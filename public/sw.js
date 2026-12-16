const CACHE = 'moxie-pwa-v1';
const CORE = ['/', '/manifest.webmanifest', '/moxie-logo.png', '/moxie-mark.png'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).then(response => { const copy=response.clone(); caches.open(CACHE).then(cache=>cache.put(event.request,copy)); return response; }).catch(()=>caches.match(event.request).then(cached=>cached || caches.match('/'))));
});
// The service worker can display standards-based Web Push payloads once a trusted
// push sender/VAPID subscription endpoint is configured for this deployment.
self.addEventListener('push', event => {
  let data = { title: 'Moxie', body: 'You have a new update.', url: '/' };
  try { if (event.data) data = { ...data, ...event.data.json() }; } catch { if (event.data) data.body = event.data.text(); }
  event.waitUntil(self.registration.showNotification(data.title, { body: data.body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url: data.url || '/' } }));
});
self.addEventListener('notificationclick', event => { event.notification.close(); const target = new URL(event.notification.data?.url || '/', self.location.origin).href; event.waitUntil(clients.matchAll({ type:'window', includeUncontrolled:true }).then(windows => { const match=windows.find(w=>w.url.startsWith(self.location.origin)); return match ? match.focus() : clients.openWindow(target); })); });
