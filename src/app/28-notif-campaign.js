/* ---------------- notification popup (Alireza, 2026-12-12; open-ended since 2026-12-13) ----------------
   Asks signed-in learners whose notifications are off to turn them on, with the same card and
   buttons as the Dec 12 campaign («چقدر خوب» / «دوست ندارم»). Reuses 09c-push.js promptPush and
   the modal shell; showing it also marks the soft prompt (01-scores-saved-sync.js) as asked.

   Who sees it (Alireza via Muse, 2026-12-13):
     - never after the learner has turned notifications on (a push_on event, on any device);
     - never after «دوست ندارم» (popup_no, or the campaign's notifcamp_no), on any device;
     - recovery: tapped «چقدر خوب» but no push_on came after it (the browser step failed) ->
       shown again on the next open, at most once a day; after 3 such taps, once a week;
     - everyone else (never saw it, or closed it without answering): at most once every 7 days;
     - only on a natural app open: the Home screen, once per app load, never mid-quiz, never over
       another popup, and only where the browser can still ask (permission 'default').
   The history comes from the learner's own app_events rows (readable under RLS e_select_visible),
   so it holds across devices; if they can't be read, nothing is shown. localStorage keeps a local
   copy in case an event insert is still in flight or was lost.

   Events: popup_shown {path}, popup_yes {path}, popup_no {path}, popup_recovered {}
     path = first | repeat | recovery;  popup_recovered = a recovery «چقدر خوب» that ended with
     notifications on. push_on from the popup carries src popup_<path>.
   The Dec 12-13 campaign logged notifcamp_show / notifcamp_yes / notifcamp_no: read as the same. */
var NC_LOCAL = 'muse_notifcamp2';           /* {s: last shown ms, n: 1 = said no} on this device */
var NC_OLD_LOCAL = 'muse_notifcamp_202612'; /* campaign flag: '1' = shown here on Dec 12-13 */
var NC_EVENTS = ['popup_shown', 'popup_yes', 'popup_no', 'notifcamp_show', 'notifcamp_yes', 'notifcamp_no', 'push_on'];
var NC_DAY = 864e5, NC_WEEK = 7 * 864e5;
var _ncStage = 0;    /* 0 = not checked this load, 1 = checking, 2 = due (path in _ncPath), 3 = done */
var _ncPath = null;

function notifCampLocal() {
  try { return JSON.parse(localStorage.getItem(NC_LOCAL) || '{}') || {}; } catch (e) { return {}; }
}
function notifCampSaveLocal(patch) {
  try {
    var o = notifCampLocal();
    for (var k in patch) o[k] = patch[k];
    localStorage.setItem(NC_LOCAL, JSON.stringify(o));
  } catch (e) {}
}

/* Is this a calm moment on a device that can still ask? */
function notifCampCalm() {
  if (!state.user || state.user.demo || typeof sb === 'undefined' || !sb) return false;
  if (state.view !== 'home') return false;                     /* natural open: Home, not a lesson */
  if (typeof pushReady !== 'function' || typeof pushSubscribed !== 'function') return false;
  if (!pushReady() || pushSubscribed()) return false;
  if (!('Notification' in window) || Notification.permission !== 'default') return false;
  var hdr = document.getElementById('app-header');
  if (hdr && hdr.classList.contains('hidden')) return false;  /* landing / onboarding gate */
  if (document.body.classList.contains('duo-playing')) return false;  /* never mid-quiz */
  return true;
}

/* Called after every view render (06-router-chrome.js show). */
function notifCampMaybe() {
  try {
    if (_ncStage === 1 || _ncStage === 3) return;
    if (!notifCampCalm()) return;
    if (_ncStage === 2) { notifCampTryShow(0); return; }
    _ncStage = 1;
    notifCampDecide().then(function (path) {
      if (!path) { _ncStage = 3; return; }
      _ncPath = path;
      _ncStage = 2;
      notifCampTryShow(0);
    }, function () { _ncStage = 3; });
  } catch (e) {}
}

/* Which path this learner is on right now, or null = don't show. */
async function notifCampDecide() {
  var r = await sb.from('app_events').select('event,created_at')
    .eq('user_id', state.user.id).in('event', NC_EVENTS)
    .order('created_at', { ascending: false }).limit(300);
  if (r.error) return null;                 /* no history = no risk of asking someone who said no */
  var lastShown = 0, lastYes = 0, yesCount = 0, on = false, no = false;
  (r.data || []).forEach(function (x) {
    var t = Date.parse(x.created_at) || 0;
    if (x.event === 'push_on') on = true;
    else if (x.event === 'popup_no' || x.event === 'notifcamp_no') no = true;
    else if (x.event === 'popup_yes' || x.event === 'notifcamp_yes') { yesCount++; if (t > lastYes) lastYes = t; }
    else if (t > lastShown) lastShown = t;   /* popup_shown / notifcamp_show */
  });
  var loc = notifCampLocal();
  if (loc.n) no = true;
  if (loc.s > lastShown) lastShown = loc.s;
  try { if (!lastShown && localStorage.getItem(NC_OLD_LOCAL) === '1') lastShown = Date.parse('2026-12-12T18:00:00Z'); } catch (e) {}
  if (no || on) return null;
  var since = Date.now() - lastShown;
  if (yesCount) return since >= (yesCount < 3 ? NC_DAY : NC_WEEK) ? 'recovery' : null;
  if (!lastShown) return 'first';
  return since >= NC_WEEK ? 'repeat' : null;
}

function notifCampTryShow(tries) {
  setTimeout(function () {
    try {
      if (_ncStage !== 2) return;
      if (!notifCampCalm()) return;                        /* left Home or started a quiz: next Home render */
      if (document.getElementById('app-modal')) {           /* another popup is up — wait */
        if (tries < 4) notifCampTryShow(tries + 1);
        return;
      }
      _ncStage = 3;
      notifCampSaveLocal({ s: Date.now() });
      try { localStorage.setItem(PUSH_SOFT_KEY, '1'); } catch (e) {}  /* don't ask twice */
      notifCampShow(_ncPath);
    } catch (e) {}
  }, tries === 0 ? 1500 : 2000);
}

function notifCampShow(path) {
  var fa = false;
  try { fa = uiLang() === 'fa'; } catch (e) {}
  var html = (fa ? '<div dir="rtl" style="text-align:right">' : '<div>') +
    '<div class="modal-ico">🔔</div>' +
    (fa
      ? '<h2>یادت می‌ندازیم!</h2>' +
        '<p class="muted">از امروز Muse English یادت می‌ندازه: درس صبح، استریک و مرور لغت‌ها</p>' +
        '<button class="btn btn-orange btn-block" id="nc-yes" style="padding:0.95rem 1rem;font-size:1.05rem;border-radius:14px;margin-top:0.8rem">چقدر خوب</button>' +
        '<button class="btn btn-block" id="nc-no" style="background:#FFF8EE;border:1.5px solid #EBD5B8;color:#8C5A28;font-weight:700;padding:0.9rem 1rem;font-size:1rem;border-radius:14px;margin-top:0.6rem;box-shadow:0 2px 8px rgba(160,110,40,.10);cursor:pointer">دوست ندارم</button></div>'
      : '<h2>We’ll remind you!</h2>' +
        '<p class="muted">From today, Muse English reminds you about your morning lesson, your streak and your word reviews.</p>' +
        '<button class="btn btn-orange btn-block" id="nc-yes" style="padding:0.95rem 1rem;font-size:1.05rem;border-radius:14px;margin-top:0.8rem">How nice!</button>' +
        '<button class="btn btn-block" id="nc-no" style="background:#FFF8EE;border:1.5px solid #EBD5B8;color:#8C5A28;font-weight:700;padding:0.9rem 1rem;font-size:1rem;border-radius:14px;margin-top:0.6rem;box-shadow:0 2px 8px rgba(160,110,40,.10);cursor:pointer">I don’t want it</button></div>');
  var ov = showModal(html);
  try { trackEvent('popup_shown', { path: path }); } catch (e) {}
  ov.querySelector('#nc-yes').addEventListener('click', function () {
    try { trackEvent('popup_yes', { path: path }); } catch (e) {}
    closeModal();
    Promise.resolve(promptPush(null, 'popup_' + path)).then(function (ok) {
      if (ok && path === 'recovery') { try { trackEvent('popup_recovered', {}); } catch (e) {} }
    }, function () {});
  });
  ov.querySelector('#nc-no').addEventListener('click', function () {
    notifCampSaveLocal({ n: 1 });
    try { trackEvent('popup_no', { path: path }); } catch (e) {}
    closeModal();
  });
}
