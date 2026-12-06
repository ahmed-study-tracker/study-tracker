/* Study tracker service worker. It shows the notifications the app pushes and
   opens the right page when one is tapped. iPhone delivers these only when the
   app is installed on the home screen, so the worker must live at /sw.js. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(d.title || 'عداد المذاكرة', {
    body: d.body || '',
    tag: d.tag || undefined,
    dir: 'rtl',
    lang: 'ar',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: d.url || '/' },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) {
      if (String(c.url).startsWith(self.location.origin)) {
        await c.focus();
        try { c.postMessage({ go: url }); } catch (e) {}
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
