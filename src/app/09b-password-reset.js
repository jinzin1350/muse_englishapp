/* ---------------- password reset by email (Claude, 2026-12-07, Alireza) ----------------
   Email sign-ups had no way back into their account if they forgot their password.
   Account emails now go out through Resend (Supabase custom SMTP, sender
   no-reply@museenglishapp.com; domain verified by Alireza on Dec 7).
   - #/forgot: email -> sb.auth.resetPasswordForEmail(email, { redirectTo: origin + '/?reset=1' }).
   - The email's link comes back as /?reset=1#access_token=…&type=recovery. supabase-js turns it
     into a session; 25-init.js sees PW_RESET_FLAG and shows renderNewPassword() instead of the
     app. updateUser({ password }) -> clean the URL -> enter the app.
   - Expired or used link (no session): back to #/forgot with a note.
   Google sign-ups have no password; the page says so.
   Events (after sign-in only, app_events needs a user): pw_reset_done. */
var PW_RESET_FLAG = (function () {
  try { return /[?&]reset=1(&|$)/.test(location.search) || /type=recovery/.test(location.hash); } catch (e) { return false; }
})();

function pwFa() { try { return uiLang() !== 'en'; } catch (e) { return true; } }
function pwT(f, e) { return pwFa() ? f : e; }
function pwWrap(inner) { return '<div class="pw-reset" data-fa-skip' + (pwFa() ? ' dir="rtl" lang="fa"' : '') + '>' + inner + '</div>'; }
function pwMsg(id, text, isErr) {
  var el = document.getElementById(id);
  if (el) { el.textContent = text || ''; el.className = isErr ? 'form-error' : 'form-note'; }
}

function renderForgot(v) {
  var expired = !!state.pwResetExpired;
  state.pwResetExpired = false;
  v.innerHTML = authShell(pwWrap(
    '<h1>' + pwT('رمزت رو فراموش کردی؟', 'Forgot your password?') + '</h1>' +
    '<p class="muted">' + pwT('ایمیلی که باهاش ثبت‌نام کردی رو بنویس. یه لینک برات می‌فرستیم که باهاش رمز تازه بذاری.',
      'Enter the email you signed up with. We’ll send you a link to set a new password.') + '</p>' +
    (expired ? '<p class="pw-alert">' + pwT('این لینک دیگه کار نمی‌کنه (یا قبلاً استفاده شده یا وقتش گذشته). یه لینک تازه بگیر.',
      'That link no longer works (it was already used or it expired). Ask for a new one.') + '</p>' : '') +
    '<form id="form-forgot" novalidate>' +
      '<div class="field"><label for="fp-email">' + pwT('ایمیل', 'Email') + '</label>' +
      '<input id="fp-email" type="email" dir="ltr" autocomplete="email" placeholder="you@example.com" required></div>' +
      '<div class="form-note" id="fp-msg" role="status"></div>' +
      '<button class="btn btn-block" type="submit" id="fp-submit">' + pwT('لینک تغییر رمز رو بفرست', 'Send me the link') + '</button>' +
    '</form>' +
    '<p class="pw-small">' + pwT('با گوگل ثبت‌نام کردی؟ رمز نداری؛ از صفحهٔ ورود با دکمهٔ «ادامه با گوگل» وارد شو.',
      'Signed up with Google? You have no password: use the Google button on the sign-in page.') + '</p>' +
    '<p class="auth-switch"><a class="link" href="#/signin">' + pwT('برگشت به ورود', 'Back to sign in') + '</a></p>'));
  var form = document.getElementById('form-forgot');
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    var email = (document.getElementById('fp-email').value || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { pwMsg('fp-msg', pwT('یه ایمیل درست بنویس.', 'Enter a valid email.'), true); return; }
    if (!sb) { pwMsg('fp-msg', pwT('سرویس ورود باز نشد. اینترنتت رو چک کن و دوباره امتحان کن.', 'The sign-in service didn’t load. Check your connection and try again.'), true); return; }
    var btn = document.getElementById('fp-submit');
    btn.disabled = true;
    pwMsg('fp-msg', pwT('در حال فرستادن…', 'Sending…'));
    try {
      var r = await sb.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/?reset=1' });
      if (r.error) throw r.error;
      form.outerHTML = '<div class="pw-done"><div class="pw-done-ico">📧</div><p>' +
        pwT('اگه با این ایمیل حساب داری، تا چند دقیقه یه ایمیل از <b>Muse English</b> برات میاد. روی لینکش بزن تا رمز تازه بذاری.',
          'If there’s an account with this email, an email from <b>Muse English</b> arrives in a few minutes. Tap its link to set a new password.') +
        '</p><p class="pw-small">' + pwT('ایمیل نیومد؟ پوشهٔ Spam رو هم نگاه کن.', 'Nothing yet? Check your Spam folder too.') + '</p></div>';
    } catch (err) {
      btn.disabled = false;
      var m = String((err && err.message) || '').toLowerCase();
      var rate = (err && err.status === 429) || m.indexOf('rate') >= 0 || m.indexOf('seconds') >= 0;
      pwMsg('fp-msg', rate ? pwT('چند دقیقه صبر کن و دوباره امتحان کن.', 'Please wait a few minutes and try again.')
        : pwT('فرستاده نشد. دوباره امتحان کن.', 'That didn’t work. Try again.'), true);
    }
  });
}

/* Shown by 25-init.js when the app opens from the reset email's link with a session. */
function renderNewPassword(v) {
  v.innerHTML = authShell(pwWrap(
    '<h1>' + pwT('رمز تازه بذار', 'Set a new password') + '</h1>' +
    '<p class="muted">' + pwT('یه رمز تازه برای حسابت بنویس (حداقل ۶ حرف).', 'Choose a new password for your account (at least 6 characters).') + '</p>' +
    '<form id="form-newpass" novalidate>' +
      '<div class="field"><label for="np-pass">' + pwT('رمز تازه', 'New password') + '</label>' +
      '<div class="pw-wrap"><input id="np-pass" type="password" dir="ltr" autocomplete="new-password" placeholder="••••••••" required>' +
      '<button type="button" class="pw-toggle" data-action="pw-toggle" aria-label="' + pwT('نشون دادن رمز', 'Show password') + '">👁️</button></div></div>' +
      '<div class="field"><label for="np-pass2">' + pwT('دوباره همون رمز', 'Same password again') + '</label>' +
      '<input id="np-pass2" type="password" dir="ltr" autocomplete="new-password" placeholder="••••••••" required></div>' +
      '<div class="form-note" id="np-msg" role="status"></div>' +
      '<button class="btn btn-block" type="submit" id="np-submit">' + pwT('ذخیره و ورود', 'Save and continue') + '</button>' +
    '</form>'));
  document.getElementById('form-newpass').addEventListener('submit', async function (e) {
    e.preventDefault();
    var p1 = document.getElementById('np-pass').value, p2 = document.getElementById('np-pass2').value;
    if (p1.length < 6) { pwMsg('np-msg', pwT('رمز باید حداقل ۶ حرف باشه.', 'The password needs at least 6 characters.'), true); return; }
    if (p1 !== p2) { pwMsg('np-msg', pwT('دو تا رمز یکی نیستن.', 'The two passwords don’t match.'), true); return; }
    var btn = document.getElementById('np-submit');
    btn.disabled = true;
    pwMsg('np-msg', pwT('در حال ذخیره…', 'Saving…'));
    try {
      var r = await sb.auth.updateUser({ password: p1 });
      if (r.error) throw r.error;
      PW_RESET_FLAG = false;
      try { history.replaceState(null, '', '/'); } catch (err) {}
      pwMsg('np-msg', pwT('✓ رمزت عوض شد. داری وارد می‌شی…', '✓ Password changed. Signing you in…'));
      await enterApp();
      try { trackEvent('pw_reset_done', {}); } catch (err) {}
    } catch (err) {
      btn.disabled = false;
      var m = String((err && err.message) || '').toLowerCase();
      pwMsg('np-msg', m.indexOf('different') >= 0 ? pwT('این همون رمز قبلیه؛ یه رمز دیگه بنویس.', 'That’s your old password; choose a different one.')
        : m.indexOf('session') >= 0 || m.indexOf('expired') >= 0 ? pwT('لینک منقضی شده. از صفحهٔ «رمزت رو فراموش کردی؟» یه لینک تازه بگیر.', 'The link expired. Ask for a new one on the "Forgot your password?" page.')
        : pwT('ذخیره نشد. دوباره امتحان کن.', 'That didn’t save. Try again.'), true);
    }
  });
}
