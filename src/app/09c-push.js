/* ---------------- notifications: our own Web Push (Claude, 2026-12-12, Alireza's order) ----------------
   Replaces OneSignal for every new subscription. OneSignal's SDK still loads (00-core.js
   initOneSignal) for its old subscribers but nothing here asks it to subscribe anyone.

   Browser side:
     /push/sw.js                its own service worker, scope /push/ (never touches the OneSignal +
                                offline worker at /): shows the notification, confirms delivery and
                                taps to /api/push/ack (functions/api/push/ack.js, adds the country)
     push_subscribe (RPC)       saves the device's subscription (endpoint + keys + time zone)
   Server side: Supabase edge function `push` (supabase/functions/push), run by pg_cron every 15 min:
     lesson 08:00, streak 18:00, review 19:00 by the learner's own clock; welcome right after
     turning notifications on; admin broadcasts from /manage/push. SQL: supabase/push.sql.

   Learners who already allowed notifications (OneSignal era) are moved over silently on their
   next sign-in: the permission belongs to the site, so subscribing again shows no prompt.
   Events: push_on {via: button|silent|settings, src?}, push_fail {err, via, src?}, push_perm {perm, via, ms, src?},
   push_test,
   push_state (once a day per device). */

const PUSH_ON_LS = 'el_push_v2';          // '1' = this browser has our subscription
/* The VAPID public key also lives here, so a phone holding an old js/config.js still works
   (that happened on Alireza's phone on the first day). Same value as js/config.js. */
const PUSH_VAPID_KEY = (typeof APP_CONFIG !== 'undefined' && APP_CONFIG.PUSH_VAPID_PUBLIC_KEY) ||
  'BDbueGZLavEpK1YoJpReVVAFW1dJqXenTmO1RQf2S30Xy8Y0rIfd_BxrVOZGZEUamz6Rbt_uqDqFj5JiX5ZcYzY';
const PUSH_SYNC_LS = 'el_push_sync';      // '<user id>|<day>' = already synced today

function pushReady() {
  try {
    return !!(PUSH_VAPID_KEY && 'serviceWorker' in navigator &&
      'PushManager' in window && 'Notification' in window);
  } catch (e) { return false; }
}

/* What to say when this browser can't do push (an iPhone needs the app on the Home Screen first). */
function pushUnavailableText() {
  try {
    if (pwaIsIos() && !pwaIsStandalone()) {
      return 'On iPhone, add Muse English to your Home Screen first (Share → Add to Home Screen), then turn notifications on here.';
    }
  } catch (e) {}
  return 'This browser does not support notifications.';
}

function pushSubscribed() {
  try {
    return localStorage.getItem(PUSH_ON_LS) === '1' &&
      (typeof Notification === 'undefined' || Notification.permission === 'granted');
  } catch (e) { return false; }
}
function pushMarkOn(on) {
  state.pushOptedIn = !!on;
  try { if (on) localStorage.setItem(PUSH_ON_LS, '1'); else localStorage.removeItem(PUSH_ON_LS); } catch (e) {}
}

function pushB64ToBytes(s) {
  s = String(s).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function pushBytesToB64(buf) {
  const b = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function pushTimeout(p, ms, label) {
  return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error(label || 'timeout')); }, ms); })]);
}

let _pushRegP = null;
function pushRegistration() {
  if (!_pushRegP) {
    _pushRegP = navigator.serviceWorker.register('/push/sw.js', { scope: '/push/' }).then(function (reg) {
      if (reg.active) return reg;
      const w = reg.installing || reg.waiting;
      return new Promise(function (resolve) {
        if (!w) return resolve(reg);
        w.addEventListener('statechange', function () { if (w.state === 'activated') resolve(reg); });
      });
    });
    _pushRegP.catch(function () { _pushRegP = null; });
  }
  return _pushRegP;
}

/* This device's subscription with our key, made if missing. No prompt when permission is granted. */
async function pushDeviceSubscription() {
  const reg = await pushTimeout(pushRegistration(), 15000, 'sw-timeout');
  const key = PUSH_VAPID_KEY;
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    let cur = null;
    try { cur = sub.options && sub.options.applicationServerKey ? pushBytesToB64(sub.options.applicationServerKey) : null; } catch (e) {}
    if (cur && cur !== key) { try { await sub.unsubscribe(); } catch (e) {} sub = null; }
  }
  if (!sub) sub = await pushTimeout(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushB64ToBytes(key) }), 20000, 'subscribe-timeout');
  return sub;
}

async function pushSave(sub) {
  const j = sub.toJSON();
  let tz = null;
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (e) {}
  const r = await sb.rpc('push_subscribe', {
    p_endpoint: j.endpoint, p_p256dh: j.keys && j.keys.p256dh, p_auth: j.keys && j.keys.auth,
    p_tz: tz, p_lang: uiLang(), p_ua: (navigator.userAgent || '').slice(0, 300)
  });
  if (r.error) throw new Error('save: ' + (r.error.message || r.error.code || 'error'));
  return r.data;
}

function pushErr(e) {
  return String((e && (e.name && e.name !== 'Error' ? e.name + ': ' : '') + (e.message || '')) || e || 'error').slice(0, 120);
}

/* Calls the edge function through the app's own /sb proxy (works in Iran). */
async function pushCall(action) {
  const s = await sb.auth.getSession();
  const token = s && s.data && s.data.session && s.data.session.access_token;
  if (!token) throw new Error('not signed in');
  const res = await fetch(APP_CONFIG.SUPABASE_URL + '/functions/v1/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token, 'apikey': APP_CONFIG.SUPABASE_ANON_KEY },
    body: JSON.stringify({ action: action })
  });
  let out = null;
  try { out = await res.json(); } catch (e) {}
  if (!res.ok) throw new Error((out && out.error) || ('HTTP ' + res.status));
  return out;
}

/* The browser's permission prompt, and what to do when it closes without an answer.
   2026-12-13: one line while the prompt is open, after «چقدر خوب» in the notification popup.
   2026-12-14 (Muse's report, Alireza's go): that line said "Allow at the bottom", but
     - Chrome's quiet prompt (most of our learners: of 17 popup prompts in 3 days, 15 ended 'default'
       and 2 'denied', 9 of the 'default' ones after 9–14 s) shows no Allow button and closes by
       itself after ~11 s;
     - on desktop the prompt sits at the top, under the address bar, and on Android it moves around.
   Now:
     1. while the prompt is open: a location-neutral line ("if your browser asks, tap Allow"), for
        at most 15 s (the quiet prompt closes at ~11 s; a real prompt still open after that is in
        plain sight anyway). It goes as soon as the prompt resolves, as before;
     2. when it closes without Allow ('default' or 'denied'): how to switch notifications on by hand
        on this device (the site icon next to the address, or the installed app's settings), with
        a close button, for 30 s; in Profile/Home the same text goes in the status line;
     3. from then on, if notifications get allowed in the settings, this device subscribes at once
        (pushWatchSettings), without waiting for the next app open. Event push_on {via: 'settings'}. */
let _pushHintTimer = null;
function pushHintEl() {
  let el = document.getElementById('push-perm-hint');
  if (!el) {
    el = document.createElement('div');
    el.id = 'push-perm-hint';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('data-no-fa', '');   /* the Persian UI engine must leave it as written */
    document.body.appendChild(el);
  }
  el.setAttribute('dir', uiLang() === 'fa' ? 'rtl' : 'ltr');
  return el;
}
function pushPermHint(on) {
  try {
    clearTimeout(_pushHintTimer);
    let el = document.getElementById('push-perm-hint');
    if (!on) { if (el) el.remove(); return; }
    el = pushHintEl();
    el.className = '';
    el.textContent = uiLang() === 'fa' ? 'اگه مرورگر اجازه خواست، روی Allow بزن تا یادآوری‌ها فعال بشن'
                                       : 'If your browser asks, tap Allow to turn reminders on.';
    _pushHintTimer = setTimeout(function () { pushPermHint(false); }, 15000);
  } catch (e) {}
}
/* Where notifications are switched on by hand, on this device. */
function pushSettingsSteps(fa) {
  let standalone = false, ios = false;
  try { standalone = pwaIsStandalone(); ios = pwaIsIos(); } catch (e) {}
  const android = /android/i.test(navigator.userAgent || '');
  if (standalone && ios) return fa ? 'تنظیمات آیفون ← Notifications ← Muse English ← Allow Notifications رو روشن کن.'
                                   : 'Open iPhone Settings → Notifications → Muse English → turn on Allow Notifications.';
  if (standalone && android) return fa ? 'آیکون Muse English رو روی صفحه‌ی گوشی نگه دار ← App info ← Notifications رو روشن کن.'
                                       : 'Press and hold the Muse English icon on your phone → App info → turn Notifications on.';
  return fa ? 'روی آیکون قفل/تنظیمات کنار آدرس سایت بزن و Notifications رو روی Allow بذار.'
            : 'Tap the lock/settings icon next to the site address and set Notifications to Allow.';
}
function pushStepsText(perm) {
  const fa = uiLang() === 'fa';
  const lead = perm === 'denied'
    ? (fa ? 'یادآوری‌ها اینجا بسته‌ست. برای روشن کردنش: ' : 'Notifications are blocked here. To turn them on: ')
    : (fa ? 'پیام اجازه بسته شد؟ ' : 'Permission prompt gone? ');
  return lead + pushSettingsSteps(fa);
}
function pushPermSteps(perm) {
  try {
    clearTimeout(_pushHintTimer);
    const fa = uiLang() === 'fa';
    const el = pushHintEl();
    el.className = 'push-hint-steps';
    el.innerHTML = '<span class="push-hint-txt"></span><button type="button" class="push-hint-x" aria-label="' + (fa ? 'بستن' : 'Close') + '">×</button>';
    el.querySelector('.push-hint-txt').textContent = pushStepsText(perm);
    el.querySelector('.push-hint-x').addEventListener('click', function () { pushPermHint(false); });
    _pushHintTimer = setTimeout(function () { pushPermHint(false); }, 30000);
  } catch (e) {}
}

/* After the steps were shown: subscribe as soon as notifications are allowed by hand (the browser
   reports the change while the page is open; a return to the tab is checked too). */
let _pushWatch = null, _pushWatchBusy = false;
function pushWatchSettings(src) {
  if (_pushWatch) { _pushWatch.src = src || null; return; }
  _pushWatch = { src: src || null };
  const check = function () {
    try { if (typeof Notification !== 'undefined' && Notification.permission === 'granted') pushAfterSettings(); } catch (e) {}
  };
  try {
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'notifications' }).then(function (ps) {
        ps.addEventListener('change', check);
      }).catch(function () {});
    }
  } catch (e) {}
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') check(); });
  window.addEventListener('focus', check);
}
async function pushAfterSettings() {
  if (_pushWatchBusy || !_pushWatch || !state.user || state.user.demo || !pushReady() || pushSubscribed()) return;
  _pushWatchBusy = true;
  const src = _pushWatch.src;
  try {
    const sub = await pushDeviceSubscription();
    await pushSave(sub);
    pushMarkOn(true);
    try { localStorage.setItem(PUSH_SYNC_LS, state.user.id + '|' + todayStr()); } catch (e) {}
    trackEvent('push_on', src ? { via: 'settings', src: src } : { via: 'settings' });
    if (src === 'popup_recovery') { try { trackEvent('popup_recovered', { via: 'settings' }); } catch (e) {} }
    pushCall('welcome').catch(function () {});
    const el = pushHintEl();
    el.className = '';
    el.textContent = uiLang() === 'fa' ? '✓ یادآوری‌ها روشن شد' : '✓ Reminders are on';
    clearTimeout(_pushHintTimer);
    _pushHintTimer = setTimeout(function () { pushPermHint(false); }, 4000);
    if (state.view === 'home' || state.view === 'profile') { try { show(state.view); } catch (e) {} }
  } catch (e) {
    trackEvent('push_fail', src ? { err: pushErr(e), via: 'settings', src: src } : { err: pushErr(e), via: 'settings' });
  }
  _pushWatchBusy = false;
}

/* The "Enable notifications" buttons (Home card, Profile, the soft prompt's Yes, the notification
   popup). Only ever from a tap. src (optional) goes on push_on so activation can be split by where
   it came from (e.g. popup_first). Resolves true when this device ends up subscribed. */
async function promptPush(btn, src) {
  const statusEl = document.getElementById('push-status');
  const setStatus = function (t) { if (statusEl) statusEl.textContent = t; };
  const resetBtn = function () { if (btn) { btn.disabled = false; btn.textContent = 'Enable notifications'; } };
  if (!state.user || state.user.demo) return false;
  if (!pushReady()) { setStatus(pushUnavailableText()); return false; }
  if (btn) { btn.disabled = true; btn.textContent = 'Enabling…'; }
  if (Notification.permission !== 'granted') {
    setStatus('Waiting for the browser permission prompt…');
    /* push_perm: how the browser prompt ended when it wasn't Allow (default = closed without
       choosing, denied = Block, pending = still open / hidden after 20 s, e.g. Chrome's quiet chip).
       Without it a tap that ends here leaves no trace (2026-12-12: 3 of 6 campaign Yes taps). */
    const t0 = Date.now();
    const via = btn ? 'button' : (statusEl ? 'page' : 'popup');
    const pmeta = function (perm) { const m = { perm: perm, via: via, ms: Date.now() - t0 }; if (src) m.src = src; return m; };
    const pend = setTimeout(function () { trackEvent('push_perm', pmeta('pending')); }, 20000);
    const hint = !!(src && String(src).indexOf('popup_') === 0);   /* taps from the notification popup */
    if (hint) pushPermHint(true);
    let perm = null;
    try { perm = await Notification.requestPermission(); } catch (e) { perm = 'error'; }
    clearTimeout(pend);
    if (hint) pushPermHint(false);
    if (perm !== 'granted' && Notification.permission !== 'granted') {
      const end = perm === 'denied' || Notification.permission === 'denied' ? 'denied' : (perm || Notification.permission);
      trackEvent('push_perm', pmeta(end));
      /* closed without Allow: show how to switch it on by hand (pill, or the status line on
         Profile/Home), and subscribe by itself if it gets allowed in the settings */
      if (end === 'default' || end === 'denied') {
        if (statusEl) setStatus(pushStepsText(end)); else pushPermSteps(end);
        pushWatchSettings(src);
      } else setStatus('Permission was not granted. Tap Enable again and choose Allow.');
      resetBtn();
      return false;
    }
  }
  setStatus('Permission granted — registering this device…');
  try {
    const sub = await pushDeviceSubscription();
    await pushSave(sub);
    pushMarkOn(true);
    try { localStorage.setItem(PUSH_SYNC_LS, state.user.id + '|' + todayStr()); } catch (e) {}
    setStatus('✓ Notifications are on. You’ll get reminders for your daily lesson, your streak and your word review.');
    if (btn) btn.style.display = 'none';
    trackEvent('push_on', src ? { via: 'button', src: src } : { via: 'button' });
    pushCall('welcome').catch(function () {});
    return true;
  } catch (e) {
    const err = pushErr(e);
    trackEvent('push_fail', src ? { err: err, via: 'button', src: src } : { err: err, via: 'button' });
    setStatus('This device couldn’t register for notifications. Check your connection and try again.' + ' [' + err + ']');
    resetBtn();
    return false;
  }
}

/* Profile: "Send a test notification". */
async function pushTest(btn) {
  const statusEl = document.getElementById('push-status');
  if (btn) btn.disabled = true;
  try {
    const r = await pushCall('test');
    trackEvent('push_test', { sent: r && r.sent, ok: r && r.ok });
    if (statusEl) statusEl.textContent = r && r.ok ? '✓ Sent. It should appear in a few seconds.' : 'Nothing was sent — turn notifications on again on this device.';
    if (r && !r.ok) pushMarkOn(false);
  } catch (e) {
    if (statusEl) statusEl.textContent = 'Couldn’t send the test. Try again in a minute.';
  }
  if (btn) setTimeout(function () { btn.disabled = false; }, 4000);
}

/* After sign-in (identifyPushUser): if this browser already allows notifications, make sure our
   subscription exists and belongs to this learner. Once a day; silent; never prompts. */
/* Once a day per device: what this device can do (permission, support, which system it is on), so
   the admin can see why a learner gets no notifications. Event push_state. */
function pushLogState() {
  try {
    if (!state.user || state.user.demo) return;
    const mark = state.user.id + '|' + todayStr();
    if (localStorage.getItem('el_push_state2') === mark) return;
    localStorage.setItem('el_push_state2', mark);
    trackEvent('push_state', {
      perm: typeof Notification === 'undefined' ? 'none' : Notification.permission,
      ready: pushReady() ? 1 : 0,
      cfg: typeof APP_CONFIG !== 'undefined' && APP_CONFIG.PUSH_VAPID_PUBLIC_KEY ? 1 : 0,   // js/config.js has the key
      sw: 'serviceWorker' in navigator ? 1 : 0,
      pm: 'PushManager' in window ? 1 : 0,
      ours: pushSubscribed() ? 1 : 0,
      onesignal: localStorage.getItem('el_push_opted_in') === '1' ? 1 : 0,
      standalone: pwaIsStandalone() ? 1 : 0
    });
  } catch (e) {}
}

async function pushSyncSilent() {
  try {
    pushLogState();
    if (!pushReady() || !state.user || state.user.demo || !sb) return;
    if (Notification.permission !== 'granted') { if (pushSubscribed() || localStorage.getItem(PUSH_ON_LS)) pushMarkOn(false); return; }
    const mark = state.user.id + '|' + todayStr();
    if (localStorage.getItem(PUSH_SYNC_LS) === mark) return;
    localStorage.setItem(PUSH_SYNC_LS, mark);          // one try a day, success or not
    const had = pushSubscribed();
    const sub = await pushDeviceSubscription();
    await pushSave(sub);
    pushMarkOn(true);
    if (!had) {
      trackEvent('push_on', { via: 'silent' });
      if (state.view === 'home' || state.view === 'profile') { try { show(state.view); } catch (e) {} }
    }
  } catch (e) {
    trackEvent('push_fail', { err: pushErr(e), via: 'silent' });
  }
}

/* Boot: keep the local flag honest (permission can be revoked in browser settings). */
function syncPushState() {
  try {   // let an updated push worker (new icon, new handling) take over without waiting a day
    if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistration) {
      navigator.serviceWorker.getRegistration('/push/').then(function (r) { if (r) r.update().catch(function () {}); }).catch(function () {});
    }
  } catch (e) {}
  try {
    if (typeof Notification !== 'undefined' && Notification.permission !== 'granted' && localStorage.getItem(PUSH_ON_LS)) pushMarkOn(false);
    else state.pushOptedIn = pushSubscribed();
  } catch (e) {}
}

/* Sign-in / level change: OneSignal identity for its old subscribers, then our silent sync. */
function identifyPushUser(userId, email, level) {
  try {
    if (oneSignalReady()) {
      window.OneSignalDeferred.push(async function (OneSignal) {
        try {
          await OneSignal.login(userId);
          await OneSignal.User.addTags({ level: level || 'pending', email: email || '' });
        } catch (e) { /* push optional */ }
      });
    }
  } catch (e) { /* push optional */ }
  setTimeout(function () { pushSyncSilent(); }, 2500);
}

/* Before sign-out (needs the session): this device stops getting this learner's reminders. */
async function pushBeforeLogout() {
  try {
    if (!pushReady() || !sb || !state.user || state.user.demo) return;
    const reg = await navigator.serviceWorker.getRegistration('/push/');
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) await pushTimeout(sb.rpc('push_unsubscribe', { p_endpoint: sub.endpoint }), 2500, 'unsub-timeout');
  } catch (e) {}
}

function logoutPushUser() {
  pushMarkOn(false);
  try { localStorage.removeItem(PUSH_SYNC_LS); } catch (e) {}
  try {
    if (!oneSignalReady()) return;
    window.OneSignalDeferred.push(async function (OneSignal) {
      try { await OneSignal.logout(); } catch (e) {}
    });
  } catch (e) {}
}

/* A tap on a notification while the app is already open: the worker asks the page to go there. */
try {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', function (e) {
      const d = e.data || {};
      if (d.type !== 'muse-push-open' || !d.url) return;
      try {
        const u = new URL(d.url, location.origin);
        if (u.origin === location.origin && u.hash) location.hash = u.hash;
      } catch (err) {}
    });
  }
} catch (e) {}
