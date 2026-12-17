// Retires the old VyqilAssistant offline cache so the new Assistant loads fresh. It caches nothing.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (k) { return Promise.all(k.map(function (x) { return caches.delete(x); })); }).then(function () { return self.clients.claim(); }));
});
