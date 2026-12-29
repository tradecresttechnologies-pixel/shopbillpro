/* ShopBillPro Admin service worker — offline shell only.
   NEVER caches admin data, API responses, auth or HTML pages with live
   data (stale-admin-data risk). Caches only static shell assets +
   offline page. Navigations are network-first; offline -> offline page. */
const CACHE = 'sbp-admin-shell-v1';
const SHELL = [
  '/admin-offline.html',
  '/admin-manifest.json',
  '/lib/admin-shell.css',
  '/lib/admin-shell.js',
  '/lib/admin-pwa.js',
  '/icons/admin-icon-192x192.png',
  '/icons/admin-icon-512x512.png'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('sbp-admin-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // API/data: network only
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/admin-offline.html')));
    return;
  }
  if (SHELL.includes(url.pathname)) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
  }
});
/* Push-ready structure: handlers exist so a future VAPID backend can send
   real notifications. No subscription is created and no fake push is
   shown until that backend + keys are configured (see lib/admin-pwa.js). */
self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch (_) {}
  if (!data.title) return;
  e.waitUntil(self.registration.showNotification(data.title, {
    body: data.body || '', icon: '/icons/admin-icon-192x192.png',
    badge: '/icons/admin-icon-192x192.png', data: { url: data.url || '/admin-dashboard.html' }
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/admin-dashboard.html';
  e.waitUntil(clients.matchAll({ type: 'window' }).then((list) => {
    for (const c of list) { if (c.url.includes('/admin-')) { c.navigate(url); return c.focus(); } }
    return clients.openWindow(url);
  }));
});
