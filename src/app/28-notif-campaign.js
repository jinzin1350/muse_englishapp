/* ---------------- notification campaign popup (Alireza, 2026-12-12) ----------------
   Two-day campaign (until 2026-12-15 00:00 Toronto): a ONE-TIME popup on app
   open for every signed-in learner whose notifications are not on yet, so
   they enable them — instead of an inbox blast. Reuses the existing push
   stack (09c-push.js promptPush) and the existing modal shell; showing it
   also marks the soft prompt (01-scores-saved-sync.js) as asked, so nobody
   gets asked twice. After the window it never shows again. */
var NOTIFCAMP_KEY = 'muse_notifcamp_202612';
var NOTIFCAMP_END = Date.parse('2026-12-15T05:00:00Z'); /* Dec 15, 00:00 America/Toronto */
var _ncScheduled = false;

function notifCampMaybe() {
  try {
    if (_ncScheduled) return;
    if (Date.now() > NOTIFCAMP_END) return;
    if (!state.user || state.user.demo) return;
    if (localStorage.getItem(NOTIFCAMP_KEY) === '1') return;
    if (typeof pushReady !== 'function' || typeof pushSubscribed !== 'function') return;
    if (!pushReady() || pushSubscribed()) return;
    if (!('Notification' in window) || Notification.permission !== 'default') return;
    var hdr = document.getElementById('app-header');
    if (hdr && hdr.classList.contains('hidden')) return;      /* landing / onboarding gate */
    if (document.body.classList.contains('duo-playing')) return; /* never mid-quiz */
    _ncScheduled = true;
    notifCampTryShow(0);
  } catch (e) {}
}

function notifCampTryShow(tries) {
  setTimeout(function () {
    try {
      if (localStorage.getItem(NOTIFCAMP_KEY) === '1') return;
      if (document.getElementById('app-modal')) {           /* another modal is up — wait */
        if (tries < 4) notifCampTryShow(tries + 1);
        return;
      }
      if (document.body.classList.contains('duo-playing')) {
        if (tries < 4) notifCampTryShow(tries + 1);
        return;
      }
      localStorage.setItem(NOTIFCAMP_KEY, '1');
      try { localStorage.setItem(PUSH_SOFT_KEY, '1'); } catch (e) {}  /* don't ask twice */
      notifCampShow();
    } catch (e) {}
  }, tries === 0 ? 1500 : 2000);
}

function notifCampShow() {
  var fa = false;
  try { fa = uiLang() === 'fa'; } catch (e) {}
  var html = (fa ? '<div dir="rtl" style="text-align:right">' : '<div>') +
    '<div class="modal-ico">🔔</div>' +
    (fa
      ? '<h2>یادت می‌ندازیم!</h2>' +
        '<p class="muted">از امروز Muse English یادت می‌ندازه: درس صبح، استریک و مرور لغت‌ها</p>' +
        '<button class="btn btn-orange btn-block" id="nc-yes" style="padding:0.95rem 1rem;font-size:1.05rem;border-radius:14px;margin-top:0.8rem">چقدر خوب</button>' +
        '<button class="btn btn-block" id="nc-no" style="background:#FFF8EE;border:1.5px solid #EBD5B8;color:#8C5A28;font-weight:700;padding:0.9rem 1rem;font-size:1rem;border-radius:14px;margin-top:0.6rem;box-shadow:0 2px 8px rgba(160,110,40,.10);cursor:pointer">دوست ندارم</button></div>'
      : '<h2>We\u2019ll remind you!</h2>' +
        '<p class="muted">From today, Muse English reminds you about your morning lesson, your streak and your word reviews.</p>' +
        '<button class="btn btn-orange btn-block" id="nc-yes" style="padding:0.95rem 1rem;font-size:1.05rem;border-radius:14px;margin-top:0.8rem">How nice!</button>' +
        '<button class="btn btn-block" id="nc-no" style="background:#FFF8EE;border:1.5px solid #EBD5B8;color:#8C5A28;font-weight:700;padding:0.9rem 1rem;font-size:1rem;border-radius:14px;margin-top:0.6rem;box-shadow:0 2px 8px rgba(160,110,40,.10);cursor:pointer">I don’t want it</button></div>');
  var ov = showModal(html);
  try { trackEvent('notifcamp_show', {}); } catch (e) {}
  ov.querySelector('#nc-yes').addEventListener('click', function () {
    try { trackEvent('notifcamp_yes', {}); } catch (e) {}
    closeModal();
    promptPush(null);
  });
  ov.querySelector('#nc-no').addEventListener('click', function () {
    try { trackEvent('notifcamp_no', {}); } catch (e) {}
    closeModal();
  });
}
