/* Trained — offline app shell, cache-first (this is a tiny static app, content rarely changes) */
var VERSION = 'trained-c30e41bf';
var ASSETS = ['./', 'index.html', 'styles.css', 'gym-sync.js', 'app.js', 'logic.js', 'habits.js', 'habits-ui.js', 'bigshoulders-900.woff2', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(VERSION).then(function (c) {
      // cache: 'reload' skips the HTTP cache so a new SW never precaches a stale file next to fresh ones
      return c.addAll(ASSETS.map(function (u) { return new Request(u, { cache: 'reload' }); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return /^trained-[0-9a-f]{8}$/.test(k) && k !== VERSION; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  if (!url.href.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(VERSION).then(async function (cache) {
    const hit = await cache.match(e.request);
    if (hit) return hit;
    try {
      return await fetch(e.request);
    } catch (err) {
      if (e.request.mode === 'navigate') return cache.match('index.html');
      throw err;
    }
  }));
});
