// Minimal service worker: lets phones offer "Install app". It does not cache anything, so pages are always the newest version.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function () {});
// Phone alerts: show the short alert the Vyqil alerts service sent. Staff alerts open the kitchen; customer "ready" alerts just show.
self.addEventListener('push', function (e) {
  var d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = {}; }
  e.waitUntil(self.registration.showNotification(String(d.t || 'Vyqil').slice(0, 100), { body: String(d.b || '').slice(0, 200), icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', requireInteraction: !d.u, data: { u: typeof d.u === 'string' && /^\/(restaurant|takeout|foodtruck)\/[A-Za-z0-9_.\-]*\.html$/.test(d.u) ? d.u : '' } }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = (e.notification.data && e.notification.data.u) || '';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) { if ('focus' in list[i]) { if (url && 'navigate' in list[i]) list[i].navigate(url); return list[i].focus(); } }
    return url ? self.clients.openWindow(url) : undefined;
  }));
});
