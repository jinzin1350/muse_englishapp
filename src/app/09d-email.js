/* ---------------- email, learner side (Claude, 2026-12-13) ----------------
   Our own email system (supabase/email.sql, supabase/functions/email, functions/u.js):
   1) A link in one of our emails opens the app with ?e=<email_log id>. We report it once
      (email_click, works signed out) and take the parameter out of the address bar.
   2) Profile › Emails: one switch for the learning emails (email_my_pref / email_set_pref).
      Every email also has its own "stop these emails" link (/u). */

(function emailCaptureClick() {
  try {
    var q = new URLSearchParams(location.search);
    var id = q.get('e');
    if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return;
    q.delete('e');
    var rest = q.toString();
    history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
    var tries = 0;
    (function send() {
      if (typeof sb !== 'undefined' && sb) {
        sb.rpc('email_click', { p_id: id }).then(function () {}, function () {});
        try { trackEvent('email_click', {}); } catch (e) {}
        return;
      }
      if (++tries < 30) setTimeout(send, 500);
    })();
  } catch (e) {}
})();

function emailProfileSection(u) {
  if (!u || u.demo) return '';
  var fa = uiLang() === 'fa';
  var on = !(state.emailPref && state.emailPref.on === false);
  return pf2Section('✉️', fa ? 'ایمیل‌ها' : 'Emails',
    '<div class="pf2-card pf2-ctl"><div class="pf2-emailrow">' +
    '<span class="pf2-nmain"><b>' + (fa ? 'ایمیل‌های آموزشی' : 'Learning emails') + '</b>' +
    '<p class="muted" style="margin:.2rem 0 0">' + (fa
      ? 'خوش‌آمد، گزارش هفتگی، و یه یادآوری وقتی مدتی نیومدی. هیچ‌وقت بیشتر از چندتا در هفته.'
      : 'A welcome, your weekly report, and a reminder when you’ve been away. Never more than a few a week.') + '</p></span>' +
    '<label class="pf2-switch"><input type="checkbox" id="pf-email-on"' + (on ? ' checked' : '') + ' aria-label="' +
      (fa ? 'ایمیل‌های آموزشی' : 'Learning emails') + '"><span aria-hidden="true"></span></label>' +
    '</div><p class="muted pf2-emailmsg" id="pf-email-msg" role="status"></p></div>');
}

/* After the profile renders: show the saved choice and save changes. */
function emailWireProfile() {
  var box = document.getElementById('pf-email-on');
  if (!box || typeof sb === 'undefined' || !sb || !state.user || state.user.demo) return;
  var fa = uiLang() === 'fa';
  var msg = document.getElementById('pf-email-msg');
  var say = function (t) { if (msg) msg.textContent = t || ''; };
  sb.rpc('email_my_pref').then(function (r) {
    if (r.error || !r.data) return;
    state.emailPref = r.data;
    box.checked = r.data.on !== false;
    if (r.data.blocked) say(fa ? 'ایمیل‌ها به این آدرس نمی‌رسه، برای همین چیزی نمی‌فرستیم.' : 'Emails to this address don’t arrive, so we don’t send any.');
  }, function () {});
  box.addEventListener('change', function () {
    var want = box.checked;
    box.disabled = true;
    say('');
    sb.rpc('email_set_pref', { p_on: want }).then(function (r) {
      box.disabled = false;
      if (r.error) { box.checked = !want; say(fa ? 'ذخیره نشد. دوباره امتحان کن.' : 'Not saved. Try again.'); return; }
      state.emailPref = Object.assign({}, state.emailPref || {}, { on: want });
      say(want ? (fa ? 'روشن شد ✓' : 'On ✓') : (fa ? 'خاموش شد. دیگه ایمیل آموزشی نمی‌فرستیم.' : 'Off. We won’t send learning emails.'));
      try { trackEvent('email_pref', { on: want, via: 'profile' }); } catch (e) {}
    }, function () {
      box.disabled = false; box.checked = !want;
      say(fa ? 'ذخیره نشد. دوباره امتحان کن.' : 'Not saved. Try again.');
    });
  });
}
