/* Muse English push worker (2026-12-12).
   Registered with scope /push/ so it lives beside the OneSignal + offline worker at / and never
   touches page loads: it only receives pushes and handles taps on them.
   Each push is JSON {id, k, t, b, u, tag}; `id` is the push_log row, so the worker can confirm
   delivery and the tap to /api/push/ack (same origin, works where supabase.co is blocked). */

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

function ack(id, ev) {
  if (!id) return Promise.resolve();
  return fetch('/api/push/ack', {
    method: 'POST', keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: id, ev: ev })
  }).catch(function () {});
}

self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { t: 'Muse English', b: e.data ? e.data.text() : '' }; }
  var title = d.t || 'Muse English';
  var opts = {
    body: d.b || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-mascot-96.png',   // white mascot silhouette: Android tints it for the small icon
    tag: d.tag || 'muse',
    dir: 'rtl',
    lang: 'fa',
    data: { id: d.id || null, u: d.u || '/#/home' }
  };
  // lesson / streak / review share one slot (tag muse-daily): a newer one replaces an unread older one
  // and still alerts, so the tray never piles up but the evening reminder isn't silent
  if (opts.tag === 'muse-daily') opts.renotify = true;
  e.waitUntil(Promise.all([self.registration.showNotification(title, opts), ack(d.id, 'd')]));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var data = e.notification.data || {};
  var url = new URL(data.u || '/#/home', self.location.origin).href;
  e.waitUntil(Promise.all([
    ack(data.id, 'click'),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      // an open app window: bring it forward and let the app move to the right screen
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (new URL(c.url).origin === self.location.origin && 'focus' in c) {
          c.postMessage({ type: 'muse-push-open', url: url });
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  ]));
});
