/* 27e-paywall.js — Diaspora VIP test (Alireza's order, 2026-12-16).
   Learners whose profile phone is a PAYABLE foreign number (North America,
   Europe, UK, AU/NZ, UAE — see PW_CC) and who are not VIP get a test
   paywall: only TODAY'S WORDS stay free. Every other view (past lessons,
   grammar, series, scenarios, chat, IELTS…) routes to the paywall, and
   inside today's lesson only the Words tab works — the quiz included is
   VIP-only. Iran numbers, other foreign numbers (e.g. Afghanistan),
   VIPs, teachers, admins and demo accounts are NOT in the test.
   Reversible: remove this file + the hooks in 06-router-chrome.js
   (pwBlockView branch + pwAfterShow call) and 24-events.js (quiz-start
   guard), then rebuild. */

var PW_CC = { '1': 1, '44': 1, '43': 1, '41': 1, '49': 1, '31': 1, '64': 1, '61': 1, '971': 1, '33': 1, '34': 1, '39': 1, '46': 1, '45': 1, '47': 1, '32': 1, '353': 1, '358': 1 };
var _pwVipAsked = false;

function pwDigits(p) {
  var d = String(p || '').replace(/\D/g, '');
  if (d.indexOf('00') === 0) d = d.slice(2);
  return d;
}
function pwPayable(phone, tz) {
  if (!phone) return false;
  if (vipIsIranPhone(phone)) return false;
  var d = pwDigits(phone);
  var core = d.charAt(0) === '0' ? d.slice(1) : d;
  if (core.indexOf('98') === 0) return false;   /* 0989… and other Iran formats */
  if (d.indexOf('09') === 0) return false;      /* Iran local mobile, any length */
  var pre = [d.slice(0, 3), d.slice(0, 2), d.slice(0, 1)];
  for (var i = 0; i < pre.length; i++) if (PW_CC[pre[i]]) return true;
  if (d.length === 10 && tz && String(tz).indexOf('America/') === 0) return true; /* NANP number without country code */
  return false;
}
function pwResolveVip() {
  if (_pwVipAsked || typeof sb === 'undefined' || !sb || !state.user || !state.user.id) return;
  _pwVipAsked = true;
  try {
    sb.from('profiles').select('is_vip').eq('id', state.user.id).single().then(function (r) {
      if (r && r.data) {
        state.user.isVip = !!r.data.is_vip;
        if (pwTestActive()) {
          document.body.classList.add('pw-test');
          var arg = state.lesson ? state.lesson.date : undefined;
          if (pwBlockView(state.view, arg)) show(state.view, arg);
          else if (state.view === 'home') pwMaybeNotice();
        }
      }
    }).catch(function () {});
  } catch (e) {}
}
function pwTestActive() {
  var u = state.user;
  if (!u || u.demo) return false;
  // Admins are exempt — EXCEPT the owner himself, who opted INTO the test
  // on 2026-12-16 to experience it first-hand (admin views stay free via
  // PW_FREE_VIEWS, so /manage access is unaffected).
  if (u.isAdmin && (u.email || '').toLowerCase() !== 'engi.alireza@gmail.com') return false;
  if (state.teacher) return false;
  if (u.isVip === true) return false;
  if (u.isVip === undefined) { pwResolveVip(); return false; }
  return pwPayable(u.phone, u.timezone);
}
/* 'teachers' + 'my-classes' free (Alireza 2026-12-18): the class promo bar
   sends learners to the teachers page; paying learners must be able to book. */
var PW_FREE_VIEWS = { home: 1, vip: 1, profile: 1, support: 1, landing: 1, signin: 1, signup: 1, forgot: 1, verify: 1, preview: 1, waiting: 1, admin: 1, 'admin-teacher': 1, teachers: 1, 'my-classes': 1 };
function pwBlockView(view, arg) {
  if (!pwTestActive()) return false;
  if (PW_FREE_VIEWS[view]) return false;
  if (view === 'lesson') return !(!arg || arg === todayStr());
  return true;
}
function pwCopy() {
  return vipFa() ? {
    title: '⏰ دوره‌ی رایگانت تموم شد',
    body: 'از امروز استفاده از همه‌ی بخش‌های اپ — کوییز، درس‌های قبلی، گرامر، سریال‌ها، سناریوها و چت — فقط با اشتراک وی‌آی‌پی ممکنه. فقط لغت‌های امروز رایگان می‌مونه.',
    price: 'اشتراک وی‌آی‌پی: ماهی ۶٫۹۹ دلار کانادا',
    cta: '👑 فعال‌کردن اشتراک وی‌آی‌پی',
    words: '📚 لغت‌های امروز (رایگان)',
    later: 'فعلاً فقط لغت‌های امروز',
    lockTitle: '🔒 این بخش مخصوص مشترک‌های وی‌آی‌پیه',
    lockBody: 'با اشتراک وی‌آی‌پی همه‌ی بخش‌های اپ برات باز می‌شه.'
  } : {
    title: '⏰ Your free period has ended',
    body: 'From today, everything in the app — quizzes, past lessons, grammar, series, scenarios and chat — is VIP-only. Only today’s words stay free.',
    price: 'VIP: CA$6.99/month',
    cta: '👑 Get VIP',
    words: '📚 Today’s words (free)',
    later: 'Just today’s words for now',
    lockTitle: '🔒 VIP only',
    lockBody: 'VIP unlocks every part of the app.'
  };
}
function renderPaywall(v) {
  var c = pwCopy();
  try { trackEvent('paywall_gate', { view: state.view }); } catch (e) {}
  v.innerHTML = '<div class="pw-wall">' +
    '<div class="pw-wall-ico">⏰</div>' +
    '<h2 class="pw-wall-title">' + c.title + '</h2>' +
    '<p class="pw-wall-body">' + c.body + '</p>' +
    '<p class="pw-wall-price">' + c.price + '</p>' +
    '<a class="pw-cta" href="#/vip" data-pw-cta="wall">' + c.cta + '</a>' +
    '<a class="pw-alt" href="#/lesson/' + todayStr() + '">' + c.words + '</a>' +
    '</div>';
}
function pwLockHTML(tab) {
  var c = pwCopy();
  return '<div class="pw-lock"><div class="pw-lock-ico">🔒</div>' +
    '<h3>' + c.lockTitle + '</h3><p>' + c.lockBody + '</p>' +
    '<a class="pw-cta" href="#/vip" data-pw-cta="tab-' + esc(tab || '') + '">' + c.cta + '</a></div>';
}
/* Inside today's lesson, only the Words tab stays usable in the test. */
var _pwOrigRenderLessonTab = renderLessonTab;
renderLessonTab = function (body) {
  if (pwTestActive() && state.lessonTab && state.lessonTab !== 'words') {
    body.innerHTML = pwLockHTML(state.lessonTab);
    try { trackEvent('paywall_gate', { view: 'lesson-tab:' + state.lessonTab }); } catch (e) {}
    return;
  }
  return _pwOrigRenderLessonTab(body);
};
function pwShowUpsell(src) {
  try { trackEvent('paywall_gate', { view: src }); } catch (e) {}
  pwShowModal(src);
}
function pwShowModal(src) {
  var c = pwCopy();
  var old = document.getElementById('pw-modal'); if (old) old.remove();
  var ov = document.createElement('div');
  ov.id = 'pw-modal'; ov.className = 'pw-modal-ov';
  ov.innerHTML = '<div class="pw-modal">' +
    '<h3 class="pw-modal-title">' + c.title + '</h3>' +
    '<p class="pw-modal-body">' + c.body + '</p>' +
    '<p class="pw-wall-price">' + c.price + '</p>' +
    '<a class="pw-cta" href="#/vip" data-pw-cta="modal">' + c.cta + '</a>' +
    '<button type="button" class="pw-alt pw-modal-close">' + c.later + '</button>' +
    '</div>';
  document.body.appendChild(ov);
  try { trackEvent('paywall_shown', { src: src || 'modal' }); } catch (e) {}
  ov.addEventListener('click', function (e) {
    if (e.target === ov || (e.target.classList && e.target.classList.contains('pw-modal-close'))) {
      ov.remove();
      try { trackEvent('paywall_dismiss', { src: src || 'modal' }); } catch (err) {}
    }
  });
}
function pwMaybeNotice() {
  var key = 'pw_notice_' + todayStr();
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch (e) {}
  pwShowModal('home');
}
function pwAfterShow(view) {
  var on = pwTestActive();
  try { document.body.classList.toggle('pw-test', on); } catch (e) {}
  if (on && view === 'home') pwMaybeNotice();
}
document.addEventListener('click', function (e) {
  var t = e.target && e.target.closest ? e.target.closest('[data-pw-cta]') : null;
  if (t) {
    try { trackEvent('paywall_cta', { src: t.getAttribute('data-pw-cta') }); } catch (err) {}
    var m = document.getElementById('pw-modal'); if (m) m.remove();
  }
});
