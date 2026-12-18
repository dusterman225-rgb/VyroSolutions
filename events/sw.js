// VyqilEvents: lets phones install the app and receive phone alerts. It does not cache anything, so pages are always the newest version.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function () {});
self.addEventListener('push', function (e) {
  var d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = {}; }
  e.waitUntil(self.registration.showNotification(String(d.t || 'VyqilEvents').slice(0, 100), { body: String(d.b || '').slice(0, 200), icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: d.t ? d.t + '|' + (d.b || '') : undefined }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) { if ('focus' in list[i]) return list[i].focus(); }
    return self.clients.openWindow('/events/index.html');
  }));
});
