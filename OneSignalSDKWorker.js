/* OneSignal web push service worker (v16). Keep this file at the site root.
   It also carries the app's PWA offline cache (OneSignal's documented
   custom-worker pattern): a single root-scope worker, so push keeps working. */
importScripts('https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js');

const CACHE = 'engapp-v4';
const CORE = [
  '/',
  '/index.html',
  '/manifest.json',
  '/css/main.css',
  '/js/main.js',
  '/js/config.js',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/media/podcast/btn-pause.webp',
  '/media/podcast/btn-play.webp',
  '/media/podcast/btn-x.webp',
  '/media/podcast/mascot-96.webp',
  '/media/podcast/note-96.webp'
];

self.addEventListener('install', function (e) {
  // Cache core files, but never let one bad file break worker installation
  // (a failed install would block OneSignal push subscription entirely).
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(CORE.map(function (url) {
        return c.add(url).catch(function () { /* ignore single-file failures */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(dropSeriesCopies).then(function () { return self.clients.claim(); })
  );
});

/* Episodes an older version of this worker may have stored: they belong to the
   page's own copy now, not to the offline cache. */
function dropSeriesCopies() {
  return caches.open(CACHE).then(function (c) {
    return c.keys().then(function (reqs) {
      return Promise.all(reqs.filter(function (r) {
        return new URL(r.url).pathname.indexOf('/media/series/') === 0;
      }).map(function (r) { return c.delete(r); }));
    });
  }).catch(function () {});
}

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; // leave CDN / Supabase / OneSignal alone
  /* 2026-12-07: full TV episodes (~11 MB, ~25 min) go straight to the network.
     Piping a long audio stream through this worker (clone + cache copy) ties
     playback to the worker's lifetime: when the browser stops the idle worker,
     the stream hangs until the player gives up and reconnects (10-20 s
     silences in Friends episodes). The page keeps its own copy of the file. */
  if (url.pathname.indexOf('/media/series/') === 0) return;
  e.respondWith(
    fetch(e.request).then(function (res) {
      /* Only whole responses are cacheable: a 206 (audio range) makes
         cache.put throw and leaves the copy stream hanging in memory. */
      if (res.status === 200) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { return c.put(e.request, copy); }).catch(function () {});
      }
      return res;
    }).catch(function () {
      return caches.match(e.request).then(function (hit) {
        return hit || caches.match('/index.html');
      });
    })
  );
});
