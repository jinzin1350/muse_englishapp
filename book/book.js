/* Muse English — /book/ web class booking (2026-12-24, Alireza's order).
   A complete booking system on the website, mirroring the in-app
   checkout (src/app/28-teachers.js) rule for rule:
     - same public teacher list (founding + tier<=2 + the funnel/fake
       teachers while FAKE_TEACHERS_PUBLIC is on there — keep in sync)
     - prices resolved per field: class_pricing_teacher -> class_pricing
       -> built-in defaults; charged price = the DISPLAY teacher's price
     - funnel teachers book onto the funnel teacher (availability,
       order, booking), exactly like the app
     - currency by PROFILE PHONE only: Iran -> Toman manual payment via
       Support; otherwise CAD via /api/stripe-class-checkout
     - discount codes: validate_discount_code (read-only) at entry,
       redeem_discount_code after the order insert; a refused redeem
       restores the order to full price and aborts before payment —
       identical to the app. Until class-discount-codes.sql runs, the
       RPCs do not exist and every code simply reads as invalid.
     - pack credit: a paid pack with sessions left books the next
       session directly, like the app.
   Supabase goes through the same-origin /sb proxy (Iran-safe), with the
   app's public anon key; the session is shared with the app.
   The static HTML carries a build-time snapshot (window.BOOK_DATA);
   this script refreshes teachers + pricing live and re-renders. */
(function () {
  'use strict';
  var SB_URL = 'https://museenglishapp.com/sb';
  var ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh4a3hvd2pibmJmeXFpaWZ1eWRuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA3NDM5MzQsImV4cCI6MjEwNjMxOTkzNH0.M0fviKDLncJomoldPABR5BDhQjLIdM8WowfoT-FA8ik';

  /* ---- shared rules, ported from src/app/28-teachers.js + 27a-vip.js ---- */
  var FAKE_TEACHERS_PUBLIC = true; /* mirror of 28-teachers.js — keep in sync */
  var FOUNDING = { 'mehrad': 1, 'hamid-mollazadeh': 1 };
  var CLASS_PRODUCTS = {
    trial:  { sessions: 1, minutes: 15, irr: 50000,   cad: 500 },
    single: { sessions: 1, minutes: 50, irr: 350000,  cad: 2500 },
    pack4:  { sessions: 4, minutes: 50, irr: 1260000, cad: 9000 },
    pack8:  { sessions: 8, minutes: 50, irr: 2240000, cad: 16000 }
  };
  var PRODUCT_ORDER = ['trial', 'single', 'pack4', 'pack8'];
  var PRODUCT_LABELS = {
    trial: 'جلسه‌ی آشنایی - ۱۵ دقیقه',
    single: 'کلاس خصوصی - ۵۰ دقیقه',
    pack4: 'پکیج ۴ جلسه‌ای - ۱۰٪ تخفیف',
    pack8: 'پکیج ۸ جلسه‌ای - ۲۰٪ تخفیف'
  };
  var TCH_STATS = {
    'mehrad': { students: 420, satisfaction: 95 },
    'hamid-mollazadeh': { students: 150, satisfaction: 98 }
  };

  function isIranPhone(phone) {
    if (!phone) return false;
    var p = String(phone)
      .replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); })
      .replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); })
      .replace(/[\s\-()]/g, '');
    if (p.indexOf('+98') === 0 || p.indexOf('0098') === 0) return true;
    if (/^09\d{9}$/.test(p)) return true;
    if (/^989\d{9}$/.test(p)) return true;
    return false;
  }
  function normalizePhone(raw) { return (raw || '').replace(/[\s\-()]/g, ''); }
  function validPhone(raw) { return /^\+?\d{7,15}$/.test(normalizePhone(raw)); }

  var FA = '۰۱۲۳۴۵۶۷۸۹';
  function faNum(n) {
    var s = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
    return s.replace(/[0-9]/g, function (d) { return FA[+d]; });
  }
  function faInt(n) { return String(n).replace(/[0-9]/g, function (d) { return FA[+d]; }); }
  function fmtToman(irr) { return faNum(irr) + ' تومان'; }
  function fmtCad(cents) {
    var v = cents / 100;
    var s = (v % 1 === 0) ? String(v) : v.toFixed(2);
    return 'CA$' + s;
  }
  function fmtMoney(irr, cad) { return iran() ? fmtToman(irr) : fmtCad(cad); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---- slot generation, ported verbatim from 28-teachers.js ---- */
  function tchWallParts(d, tz) {
    try {
      var parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, weekday: 'short', year: 'numeric', month: '2-digit',
        day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
      }).formatToParts(d);
      var o = {};
      parts.forEach(function (p) { o[p.type] = p.value; });
      var wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[o.weekday];
      return { y: +o.year, mo: +o.month, d: +o.day, hh: (+o.hour) % 24, mm: +o.minute, wd: wd };
    } catch (e) { return null; }
  }
  function tchWallToUtc(y, mo, d, hh, mm, tz) {
    var target = Date.UTC(y, mo - 1, d, hh, mm);
    var guess = target;
    for (var i = 0; i < 3; i++) {
      var w = tchWallParts(new Date(guess), tz);
      if (!w) return target;
      var diff = Date.UTC(w.y, w.mo - 1, w.d, w.hh, w.mm) - guess;
      if (diff === 0) break;
      guess = target - diff;
    }
    return guess;
  }
  function tchConflicts(startMs, minutes, taken) {
    var end = startMs + minutes * 60000;
    for (var i = 0; i < taken.length; i++) {
      var bs = new Date(taken[i].starts_at).getTime();
      var be = bs + (taken[i].duration_min || 50) * 60000;
      if (startMs < be && bs < end) return true;
    }
    return false;
  }
  function tchGenSlots(availRows, taken, minutes, days) {
    var seen = {}, out = [];
    var now = Date.now();
    var horizon = now + days * 86400000 + 86400000;
    (availRows || []).forEach(function (r) {
      if (r.active === false) return;
      var tz = r.timezone || 'America/Toronto';
      var sp = String(r.start_time || '').split(':'), ep = String(r.end_time || '').split(':');
      var startMin = (+sp[0] || 0) * 60 + (+sp[1] || 0);
      var endMin = (+ep[0] || 0) * 60 + (+ep[1] || 0);
      if (endMin <= startMin) return;
      for (var off = 0; off <= days; off++) {
        var w = tchWallParts(new Date(now + off * 86400000), tz);
        if (!w || w.wd !== r.weekday) continue;
        for (var m = startMin; m + minutes <= endMin; m += minutes) {
          var utc = tchWallToUtc(w.y, w.mo, w.d, Math.floor(m / 60), m % 60, tz);
          if (utc < now + 30 * 60000 || utc > horizon) continue;
          if (tchConflicts(utc, minutes, taken)) continue;
          var iso = new Date(utc).toISOString();
          if (!seen[iso]) { seen[iso] = 1; out.push(iso); }
        }
      }
    });
    return out.sort();
  }
  function dayKey(iso) {
    var d = new Date(iso);
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function iran() { return isIranPhone(S.profile && S.profile.phone); }
  function dayLabel(iso) {
    var d = new Date(iso), ir = iran();
    try {
      var o = { weekday: 'short', month: 'short', day: 'numeric' };
      if (ir) o.timeZone = 'Asia/Tehran';
      return d.toLocaleDateString(ir ? 'fa-IR' : 'en-CA', o);
    } catch (e) { return d.toDateString(); }
  }
  function timeLabel(iso) {
    var d = new Date(iso), ir = iran();
    try {
      var o = { hour: '2-digit', minute: '2-digit' };
      if (ir) o.timeZone = 'Asia/Tehran';
      return d.toLocaleTimeString(ir ? 'fa-IR' : 'en-CA', o);
    } catch (e) { return d.toLocaleTimeString(); }
  }
  function whenLabel(iso) { return dayLabel(iso) + ' · ' + timeLabel(iso); }

  /* ---- state ---- */
  var S = {
    sb: null, user: null, profile: null,
    teachers: [], priceCfg: null, priceByTeacher: {},
    sel: { teacher: null, product: 'single', slot: null, discount: null, credit: null },
    pendingAuth: null /* {email, name, phone} while the OTP step is open */
  };
  function $(id) { return document.getElementById(id); }
  function effectiveTeacher(t) {
    if (FAKE_TEACHERS_PUBLIC && t && t.funnel_ref_code) {
      for (var i = 0; i < S.teachers.length; i++) {
        if (S.teachers[i].ref_code === t.funnel_ref_code && S.teachers[i] !== t) return S.teachers[i];
      }
    }
    return t;
  }
  function priceRowMap(r) {
    function num(x) { return x == null ? null : +x; }
    return {
      trial:  { irr: num(r.trial_irr),  cad: num(r.trial_cad) },
      single: { irr: num(r.single_irr), cad: num(r.single_cad) },
      pack4:  { irr: num(r.pack4_irr),  cad: num(r.pack4_cad) },
      pack8:  { irr: num(r.pack8_irr),  cad: num(r.pack8_cad) }
    };
  }
  function amt(key, teacherId) {
    var d = CLASS_PRODUCTS[key] || {};
    var tc = teacherId && S.priceByTeacher[teacherId];
    var t = (tc && tc[key]) || null;
    var g = (S.priceCfg && S.priceCfg[key]) || null;
    function pick(field, def) {
      if (t && t[field] != null) return t[field];
      if (g && g[field] != null) return g[field];
      return def || 0;
    }
    return { irr: pick('irr', d.irr), cad: pick('cad', d.cad) };
  }
  /* Snapshot teachers arrive with prices pre-resolved by the generator;
     fold them into the same maps amt() reads. */
  function seedFromSnapshot() {
    var data = window.BOOK_DATA || {};
    S.teachers = (data.teachers || []).map(function (t) {
      if (t.prices) S.priceByTeacher[t.id] = t.prices;
      return t;
    });
  }
  function normalizeTeacher(t) {
    return {
      id: t.id || null, ref_code: t.ref_code || '',
      display_name: t.display_name || '', photo_url: proxied(t.photo_url || ''),
      bio: t.bio || '', specialty: t.specialty || '',
      experience_years: (t.experience_years === undefined ? null : t.experience_years),
      tier: (t.tier === undefined || t.tier === null) ? null : +t.tier,
      funnel_ref_code: t.funnel_ref_code || '',
      stars: (t.onboarding && t.onboarding.stars) ? +t.onboarding.stars : null
    };
  }
  function proxied(u) {
    return u ? u.replace('https://hxkxowjbnbfyqiifuydn.supabase.co', SB_URL) : u;
  }
  async function refreshData() {
    if (!S.sb) return;
    try {
      var r = await S.sb.from('teachers')
        .select('id,user_id,ref_code,display_name,photo_url,bio,specialty,experience_years,status,tier,funnel_ref_code,onboarding')
        .eq('status', 'approved').order('display_name', { ascending: true });
      if (r.error || !r.data) return;
      var list = r.data.map(normalizeTeacher).filter(function (t) {
        if (!t.id) return false;
        if (FOUNDING[t.ref_code]) return true;
        if (FAKE_TEACHERS_PUBLIC && t.funnel_ref_code) return true;
        return t.tier !== null && t.tier <= 2;
      });
      list.sort(function (a, b) {
        var am = a.ref_code === 'mehrad' ? 0 : 1, bm = b.ref_code === 'mehrad' ? 0 : 1;
        if (am !== bm) return am - bm;
        return String(a.display_name).localeCompare(String(b.display_name));
      });
      var selRef = S.sel.teacher && S.sel.teacher.ref_code;
      S.teachers = list;
      if (selRef) {
        for (var i = 0; i < list.length; i++) if (list[i].ref_code === selRef) S.sel.teacher = list[i];
      }
    } catch (e) { return; }
    try {
      var p1 = await S.sb.from('class_pricing').select('*').eq('id', 1).maybeSingle();
      if (!p1.error && p1.data) S.priceCfg = priceRowMap(p1.data);
      var p2 = await S.sb.from('class_pricing_teacher').select('*');
      if (!p2.error && p2.data) p2.data.forEach(function (row) {
        if (row.teacher_id) S.priceByTeacher[row.teacher_id] = priceRowMap(row);
      });
    } catch (e) {}
    renderCards();
    if (S.sel.teacher) { renderProducts(); paintSummary(); }
  }

  /* ---- rendering: teacher cards ---- */
  function starsHTML(t) {
    var n = t && t.stars;
    if (!n || n < 1) return '';
    n = Math.min(3, Math.round(n));
    var s = '';
    for (var i = 0; i < 3; i++) s += i < n ? '★' : '☆';
    return '<span class="bk-stars" aria-hidden="true">' + s + '</span>';
  }
  function cardHTML(t) {
    var ini = (t.display_name || '?').trim().charAt(0).toUpperCase();
    var photo = t.photo_url
      ? '<img class="bk-ava" src="' + esc(t.photo_url) + '" alt="' + esc(t.display_name) + '" loading="lazy">'
      : '<div class="bk-ava bk-ini">' + esc(ini) + '</div>';
    var st = TCH_STATS[t.ref_code || ''];
    var rows = PRODUCT_ORDER.map(function (k) {
      var p = amt(k, t.id);
      var mins = k === 'trial' ? '۱۵ دقیقه' : (CLASS_PRODUCTS[k].sessions > 1
        ? faInt(CLASS_PRODUCTS[k].sessions) + ' × ۵۰ دقیقه' : '۵۰ دقیقه');
      var label = k === 'trial' ? 'جلسه‌ی آشنایی' : k === 'single' ? 'کلاس خصوصی'
        : k === 'pack4' ? 'پکیج ۴ جلسه‌ای' : 'پکیج ۸ جلسه‌ای';
      return '<div class="bk-price-row"><span>' + label + ' <small>(' + mins + ')</small></span>' +
        '<span class="bk-price"><b>' + fmtToman(p.irr) + '</b> <small dir="ltr">' + fmtCad(p.cad) + '</small></span></div>';
    }).join('');
    return '<article class="bk-card" data-ref="' + esc(t.ref_code) + '">' +
      '<div class="bk-card-head">' + photo + '<div class="bk-card-id"><h3>' + esc(t.display_name) + '</h3>' +
      starsHTML(t) +
      (t.specialty ? '<div class="bk-spec">' + esc(t.specialty) + '</div>' : '') +
      (t.experience_years ? '<div class="bk-exp">🎓 ' + faInt(t.experience_years) + ' سال سابقه تدریس</div>' : '') +
      '</div></div>' +
      (st ? '<div class="bk-stats">👥 ' + faNum(st.students) + ' زبان‌آموز · ⭐ ' + faInt(st.satisfaction) + '٪ رضایت</div>' : '') +
      (t.bio ? '<p class="bk-bio">' + esc(t.bio) + '</p>' : '') +
      '<div class="bk-prices">' + rows + '</div>' +
      '<button class="bk-book-btn" data-book="' + esc(t.ref_code) + '">رزرو کلاس</button></article>';
  }
  function renderCards() {
    var grid = $('bk-grid');
    if (!grid || !S.teachers.length) return;
    grid.innerHTML = S.teachers.map(cardHTML).join('');
    grid.querySelectorAll('[data-book]').forEach(function (b) {
      b.addEventListener('click', function () { selectTeacher(b.getAttribute('data-book')); });
    });
  }
  function findTeacher(ref) {
    for (var i = 0; i < S.teachers.length; i++) {
      if (S.teachers[i].ref_code === ref || S.teachers[i].id === ref) return S.teachers[i];
    }
    return null;
  }
  function selectTeacher(ref) {
    var t = findTeacher(ref);
    if (!t) return;
    S.sel.teacher = t;
    S.sel.slot = null;
    S.sel.discount = null;
    var dc = $('bk-disc-code'); if (dc) dc.value = '';
    var dm = $('bk-disc-msg'); if (dm) { dm.textContent = ''; dm.className = 'disc-msg'; }
    var panel = $('book-panel');
    panel.hidden = false;
    $('done-panel').hidden = true;
    var ini = (t.display_name || '?').trim().charAt(0).toUpperCase();
    $('bk-sel').innerHTML =
      (t.photo_url ? '<img class="bk-ava" src="' + esc(t.photo_url) + '" alt="">' : '<div class="bk-ava bk-ini">' + esc(ini) + '</div>') +
      '<div><b>' + esc(t.display_name) + '</b>' + starsHTML(t) +
      (t.specialty ? '<div class="muted">' + esc(t.specialty) + '</div>' : '') + '</div>';
    checkCredit().then(function () { renderProducts(); paintSummary(); });
    loadSlots();
    paintSummary();
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ---- products + pack credit (mirrors the app profile page) ---- */
  async function checkCredit() {
    S.sel.credit = null;
    if (!S.sb || !S.user || !S.sel.teacher) return;
    var et = effectiveTeacher(S.sel.teacher);
    try {
      var r = await S.sb.from('class_orders').select('*')
        .eq('learner_id', S.user.id).eq('teacher_id', et.id)
        .order('created_at', { ascending: false });
      if (r.error || !r.data) return;
      for (var i = 0; i < r.data.length; i++) {
        var o = r.data[i];
        if (o.status === 'paid' && (o.sessions_total || 0) > 1 && (o.sessions_used || 0) < (o.sessions_total || 0)) {
          S.sel.credit = o; break;
        }
      }
    } catch (e) {}
  }
  function renderProducts() {
    var host = $('bk-products');
    var t = S.sel.teacher;
    if (!host || !t) return;
    if (S.sel.credit) {
      var left = (S.sel.credit.sessions_total || 0) - (S.sel.credit.sessions_used || 0);
      S.sel.product = 'package';
      host.innerHTML = '<button class="prod on" data-prod="package"><span><b>جلسه‌ی بعدی پکیج - ۵۰ دقیقه</b>' +
        '<small>از پکیجت ' + faInt(left) + ' جلسه مونده</small></span>' +
        '<span class="prod-price">پرداخت شده</span></button>' +
        '<p class="note">می‌خوای یه پکیج تازه بخری؟ اول جلسه‌های مونده رو استفاده کن.</p>';
      return;
    }
    if (S.sel.product === 'package') S.sel.product = 'single';
    host.innerHTML = PRODUCT_ORDER.map(function (k) {
      var p = amt(k, t.id);
      var per = '';
      if (CLASS_PRODUCTS[k].sessions > 1) {
        per = '<small>هر جلسه = ' + fmtMoney(Math.round(p.irr / CLASS_PRODUCTS[k].sessions), Math.round(p.cad / CLASS_PRODUCTS[k].sessions)) + '</small>';
      }
      return '<button class="prod' + (S.sel.product === k ? ' on' : '') + '" data-prod="' + k + '">' +
        '<span><b>' + PRODUCT_LABELS[k] + '</b>' + per + '</span>' +
        '<span class="prod-price">' + fmtToman(p.irr) + '<small dir="ltr">' + fmtCad(p.cad) + '</small></span></button>';
    }).join('');
    host.querySelectorAll('[data-prod]').forEach(function (b) {
      b.addEventListener('click', function () {
        S.sel.product = b.getAttribute('data-prod');
        S.sel.slot = null;
        renderProducts();
        loadSlots();
        paintSummary();
      });
    });
  }

  /* ---- auth ---- */
  function authMsg(txt, isErr) {
    var m = $('bk-auth-msg');
    if (m) { m.textContent = txt || ''; m.className = isErr ? 'form-error' : 'disc-msg ok'; }
  }
  function renderAuth() {
    var host = $('bk-auth');
    if (!host) return;
    if (S.user) {
      var phone = (S.profile && S.profile.phone) || '';
      host.innerHTML = '<div class="auth-ok">✅ وارد شدی: <b dir="ltr">' + esc(S.user.email || '') + '</b>' +
        (phone ? '<br>شماره موبایل: <b dir="ltr">' + esc(phone) + '</b>' : '') +
        '<br><button type="button" class="button small" id="bk-signout">خروج از حساب</button></div>' +
        (phone ? '' : '<div class="field" style="margin-top:10px"><label for="bk-phone2">شماره موبایل (برای مشخص شدن نوع پرداخت)</label>' +
          '<input id="bk-phone2" type="tel" dir="ltr" autocomplete="tel" placeholder="+98 …">' +
          '<button type="button" class="button primary small" id="bk-phone2-save" style="margin-top:6px">ذخیره شماره</button></div>') +
        '<div class="form-error" id="bk-auth-msg" role="alert"></div>';
      $('bk-signout').addEventListener('click', async function () {
        try { await S.sb.auth.signOut(); } catch (e) {}
        S.user = null; S.profile = null; S.sel.credit = null; S.sel.slot = null;
        renderAuth(); renderProducts(); loadSlots(); paintSummary();
      });
      var save2 = $('bk-phone2-save');
      if (save2) save2.addEventListener('click', async function () {
        var v = normalizePhone(($('bk-phone2').value || ''));
        if (!validPhone(v)) { authMsg('شماره موبایل معتبر نیست.', true); return; }
        var ok = await savePhone(v);
        if (ok) { renderAuth(); loadSlots(); paintSummary(); }
        else authMsg('ذخیره نشد؛ دوباره تلاش کن.', true);
      });
      return;
    }
    if (S.pendingAuth) {
      host.innerHTML =
        '<p>یه کد ۶ رقمی به ایمیلت فرستادیم: <b dir="ltr">' + esc(S.pendingAuth.email) + '</b></p>' +
        '<div class="field"><label for="bk-otp">کد تأیید</label>' +
        '<input id="bk-otp" type="text" inputmode="numeric" autocomplete="one-time-code" dir="ltr" maxlength="10" placeholder="••••••"></div>' +
        '<button type="button" class="button primary" id="bk-verify">تأیید و ادامه</button> ' +
        '<button type="button" class="button ghost" id="bk-resend">ارسال دوباره کد</button>' +
        '<div class="form-error" id="bk-auth-msg" role="alert"></div>';
      $('bk-verify').addEventListener('click', verifyOtp);
      $('bk-resend').addEventListener('click', async function () {
        this.disabled = true;
        try { await S.sb.auth.resend({ type: 'signup', email: S.pendingAuth.email }); } catch (e) {}
        authMsg('یه کد تازه فرستادیم؛ فقط آخرین کد کار می‌کنه.');
        var b = this; setTimeout(function () { b.disabled = false; }, 60000);
      });
      return;
    }
    host.innerHTML =
      '<div class="tabs"><button type="button" class="tab on" id="bk-tab-su">ثبت‌نام</button>' +
      '<button type="button" class="tab" id="bk-tab-si">ورود (حساب دارم)</button></div>' +
      '<div id="bk-su">' +
      '<div class="field"><label for="bk-name">نام و نام خانوادگی</label><input id="bk-name" autocomplete="name" placeholder="نام کامل"></div>' +
      '<div class="field"><label for="bk-phone">شماره موبایل</label><input id="bk-phone" type="tel" dir="ltr" autocomplete="tel" placeholder="+98 912 345 6789"></div>' +
      '<div class="field"><label for="bk-email">ایمیل</label><input id="bk-email" type="email" dir="ltr" autocomplete="email" placeholder="name@example.com"></div>' +
      '<div class="field"><label for="bk-pass">رمز عبور (حداقل ۶ حرف)</label><input id="bk-pass" type="password" dir="ltr" autocomplete="new-password"></div>' +
      '<button type="button" class="button primary" id="bk-signup">ساخت حساب</button></div>' +
      '<div id="bk-si" hidden>' +
      '<div class="field"><label for="bk-email2">ایمیل</label><input id="bk-email2" type="email" dir="ltr" autocomplete="email"></div>' +
      '<div class="field"><label for="bk-pass2">رمز عبور</label><input id="bk-pass2" type="password" dir="ltr" autocomplete="current-password"></div>' +
      '<button type="button" class="button primary" id="bk-signin">ورود</button></div>' +
      '<div class="form-error" id="bk-auth-msg" role="alert"></div>';
    $('bk-tab-su').addEventListener('click', function () {
      $('bk-tab-su').classList.add('on'); $('bk-tab-si').classList.remove('on');
      $('bk-su').hidden = false; $('bk-si').hidden = true;
    });
    $('bk-tab-si').addEventListener('click', function () {
      $('bk-tab-si').classList.add('on'); $('bk-tab-su').classList.remove('on');
      $('bk-si').hidden = false; $('bk-su').hidden = true;
    });
    $('bk-signup').addEventListener('click', doSignup);
    $('bk-signin').addEventListener('click', doSignin);
  }
  async function savePhone(phone) {
    try {
      var r = await S.sb.rpc('set_phone', { p_phone: phone });
      if (!r.error && r.data === true) {
        if (!S.profile) S.profile = {};
        S.profile.phone = phone;
        return true;
      }
    } catch (e) {}
    return false;
  }
  async function tryNickname(name) {
    /* profiles.display_name is set through the app's nickname rules
       (3-20 chars, A-Z 0-9 _ -). A name that does not fit stays in the
       auth metadata; the app asks for a nickname on first open, exactly
       like a normal signup. */
    try {
      var nick = String(name || '').trim().replace(/\s+/g, '_');
      if (!/^[A-Za-z0-9_-]{3,20}$/.test(nick)) return;
      await S.sb.rpc('set_nickname', { nick: nick });
    } catch (e) {}
  }
  async function afterAuth(name, phone) {
    try {
      var u = await S.sb.auth.getUser();
      S.user = (u && u.data && u.data.user) || S.user;
    } catch (e) {}
    if (phone) { await savePhone(phone); await tryNickname(name); }
    await loadProfile();
    renderAuth();
    await checkCredit();
    renderProducts();
    loadSlots();
    paintSummary();
  }
  async function loadProfile() {
    if (!S.sb || !S.user) { S.profile = null; return; }
    try {
      var r = await S.sb.from('profiles').select('phone,display_name').eq('id', S.user.id).single();
      if (!r.error && r.data) S.profile = r.data;
    } catch (e) {}
    if (!S.profile) S.profile = {};
  }
  async function doSignup() {
    var name = ($('bk-name').value || '').trim();
    var phone = normalizePhone($('bk-phone').value || '');
    var email = ($('bk-email').value || '').trim();
    var pass = $('bk-pass').value || '';
    if (!name) { authMsg('نامت رو بنویس.', true); return; }
    if (!validPhone(phone)) { authMsg('شماره موبایل معتبر نیست.', true); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { authMsg('ایمیل معتبر نیست.', true); return; }
    if (pass.length < 6) { authMsg('رمز باید حداقل ۶ حرف باشه.', true); return; }
    var btn = $('bk-signup'); btn.disabled = true; btn.textContent = 'در حال ساخت حساب…';
    try {
      var r = await S.sb.auth.signUp({
        email: email, password: pass,
        options: {
          emailRedirectTo: window.location.origin + '/book/',
          data: { display_name: name, full_name: name, phone: phone }
        }
      });
      if (r.error) throw r.error;
      var d = r.data || {};
      if (d.user && Array.isArray(d.user.identities) && d.user.identities.length === 0) {
        authMsg('این ایمیل قبلاً ثبت‌نام شده؛ از زبانه‌ی «ورود» وارد شو.', true);
        btn.disabled = false; btn.textContent = 'ساخت حساب';
        return;
      }
      S.pendingAuth = { email: email, name: name, phone: phone };
      if (d.session) { S.user = d.user; S.pendingAuth = null; await afterAuth(name, phone); return; }
      renderAuth(); /* OTP step */
    } catch (e) {
      authMsg((e && e.message) || 'ثبت‌نام نشد؛ دوباره تلاش کن.', true);
      btn.disabled = false; btn.textContent = 'ساخت حساب';
    }
  }
  async function doSignin() {
    var email = ($('bk-email2').value || '').trim();
    var pass = $('bk-pass2').value || '';
    if (!email || !pass) { authMsg('ایمیل و رمز رو بنویس.', true); return; }
    var btn = $('bk-signin'); btn.disabled = true; btn.textContent = 'در حال ورود…';
    try {
      var r = await S.sb.auth.signInWithPassword({ email: email, password: pass });
      if (r.error) {
        if (r.error.code === 'email_not_confirmed' || /not confirmed/i.test(r.error.message || '')) {
          S.pendingAuth = { email: email, name: '', phone: '' };
          try { await S.sb.auth.resend({ type: 'signup', email: email }); } catch (e) {}
          renderAuth();
          authMsg('ایمیلت هنوز تأیید نشده؛ یه کد تازه برات فرستادیم.');
          return;
        }
        throw r.error;
      }
      S.user = r.data.user;
      await afterAuth('', '');
    } catch (e) {
      authMsg('ورود نشد — ایمیل یا رمز اشتباهه، یا حسابت ساخته نشده.', true);
      btn.disabled = false; btn.textContent = 'ورود';
    }
  }
  async function verifyOtp() {
    var p = S.pendingAuth;
    if (!p) return;
    var code = ($('bk-otp').value || '').replace(/[۰-۹]/g, function (c) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(c); })
      .replace(/[٠-٩]/g, function (c) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(c); }).replace(/[^0-9]/g, '');
    if (code.length < 6) { authMsg('کد ۶ رقمی رو کامل بنویس.', true); return; }
    var btn = $('bk-verify'); btn.disabled = true; btn.textContent = 'در حال بررسی…';
    try {
      var r = await S.sb.auth.verifyOtp({ email: p.email, token: code, type: 'email' });
      if (r.error) throw r.error;
      if (!r.data || !r.data.session) throw new Error('no session');
      S.user = r.data.user;
      var name = p.name, phone = p.phone;
      S.pendingAuth = null;
      await afterAuth(name, phone);
    } catch (e) {
      authMsg('این کد درست نیست یا وقتش گذشته. دوباره نگاه کن، یا یه کد تازه بگیر.', true);
      btn.disabled = false; btn.textContent = 'تأیید و ادامه';
    }
  }

  /* ---- slots ---- */
  async function loadSlots() {
    var host = $('bk-slots');
    if (!host || !S.sel.teacher) return;
    if (!S.user) {
      host.innerHTML = '<p class="muted">اول وارد حسابت شو تا ساعت‌های خالی رو ببینی.</p>';
      return;
    }
    host.innerHTML = '<p class="muted">در حال بارگذاری ساعت‌ها…</p>';
    var t = S.sel.teacher;
    var et = effectiveTeacher(t);
    var prod = CLASS_PRODUCTS[S.sel.product] || { minutes: 50 };
    var minutes = S.sel.product === 'package' ? 50 : prod.minutes;
    var avRows = null;
    try {
      var av = await S.sb.from('teacher_availability').select('*').eq('teacher_id', et.id).eq('active', true);
      if (!av.error) avRows = av.data || [];
    } catch (e) {}
    if (!avRows) {
      host.innerHTML = '<p class="muted">ساعت‌ها لود نشدن؛ صفحه رو تازه کن و دوباره تلاش کن.</p>';
      return;
    }
    var taken = [];
    try {
      var from = new Date(Date.now() - 3600000).toISOString();
      var to = new Date(Date.now() + 16 * 86400000).toISOString();
      var tk = await S.sb.from('bookings').select('starts_at,duration_min')
        .eq('teacher_id', et.id).in('status', ['pending_payment', 'booked'])
        .gte('starts_at', from).lte('starts_at', to);
      if (!tk.error) taken = tk.data || [];
    } catch (e) {}
    var slots = tchGenSlots(avRows, taken, minutes, 14);
    if (!slots.length) {
      host.innerHTML = '<p class="muted">این معلم توی دو هفته‌ی آینده وقت خالی نداره. به‌زودی دوباره سر بزن!</p>';
      return;
    }
    var days = [], byDay = {};
    slots.forEach(function (iso) {
      var k = dayKey(iso);
      if (!byDay[k]) { byDay[k] = []; days.push(k); }
      byDay[k].push(iso);
    });
    var todayK = dayKey(new Date().toISOString());
    var tomorrowK = dayKey(new Date(Date.now() + 86400000).toISOString());
    host.innerHTML = days.map(function (k) {
      var rel = k === todayK ? 'امروز · ' : (k === tomorrowK ? 'فردا · ' : '');
      return '<div class="bk-day"><div class="bk-day-h">' + esc(rel + dayLabel(byDay[k][0])) + '</div>' +
        '<div class="bk-times">' + byDay[k].map(function (iso) {
          return '<button type="button" class="bk-time' + (S.sel.slot === iso ? ' on' : '') + '" data-slot="' + iso + '">' + esc(timeLabel(iso)) + '</button>';
        }).join('') + '</div></div>';
    }).join('') +
    '<p class="note">' + (iran() ? 'ساعت‌ها به وقت تهران نشون داده می‌شن.' : 'ساعت‌ها به وقت خودت نشون داده می‌شن.') + '</p>';
    host.querySelectorAll('[data-slot]').forEach(function (b) {
      b.addEventListener('click', function () {
        S.sel.slot = b.getAttribute('data-slot');
        host.querySelectorAll('[data-slot]').forEach(function (x) { x.classList.toggle('on', x === b); });
        paintSummary();
      });
    });
  }

  /* ---- discount codes (identical flow to the app) ---- */
  async function discountValidate(teacherId, code) {
    if (!S.sb || !teacherId || !code) return null;
    try {
      var r = await S.sb.rpc('validate_discount_code', { p_teacher_id: teacherId, p_code: code });
      if (r.error || r.data == null) return null;
      var pct = parseInt(r.data, 10);
      return (pct >= 1 && pct <= 100) ? pct : null;
    } catch (e) { return null; }
  }
  async function discountRedeem(orderId, teacherId, code) {
    try {
      var r = await S.sb.rpc('redeem_discount_code', { p_order_id: orderId, p_teacher_id: teacherId, p_code: code });
      if (r.error || !r.data) return { ok: false, rpcError: true };
      return { ok: !!r.data.ok, rpcError: false };
    } catch (e) { return { ok: false, rpcError: true }; }
  }
  async function discountUndo(order) {
    try {
      await S.sb.from('class_orders').update({
        amount: (order.amount || 0) + (order.discount_amount || 0),
        discount_code: null, discount_percent: null, discount_amount: null
      }).eq('id', order.id);
    } catch (e) {}
  }
  function discSplit(pair, percent) {
    var oi = Math.round((pair.irr || 0) * percent / 100);
    var oc = Math.round((pair.cad || 0) * percent / 100);
    return { off: { irr: oi, cad: oc }, fin: { irr: (pair.irr || 0) - oi, cad: (pair.cad || 0) - oc } };
  }
  function discOrderAmounts(pair, percent) {
    var s = discSplit(pair, percent);
    return iran() ? { amount: s.fin.irr, discount_amount: s.off.irr }
                  : { amount: s.fin.cad, discount_amount: s.off.cad };
  }
  function wireDiscount() {
    var btn = $('bk-disc-apply');
    if (!btn) return;
    btn.addEventListener('click', async function () {
      var t = S.sel.teacher;
      var code = (($('bk-disc-code').value || '').trim());
      var msg = $('bk-disc-msg');
      if (!t) { msg.className = 'disc-msg err'; msg.textContent = 'اول یه معلم انتخاب کن.'; return; }
      if (!code) return;
      btn.disabled = true;
      msg.className = 'disc-msg'; msg.textContent = 'در حال بررسی…';
      var pct = await discountValidate(t.id, code);
      btn.disabled = false;
      if (pct) {
        S.sel.discount = { code: code, percent: pct };
        msg.className = 'disc-msg ok';
        msg.textContent = '✅ کد تخفیف اعمال شد: ' + faInt(pct) + '٪ تخفیف';
      } else {
        S.sel.discount = null;
        msg.className = 'disc-msg err';
        msg.textContent = 'این کد تخفیف معتبر نیست.';
      }
      paintSummary();
    });
  }

  /* ---- summary + submit state ---- */
  function paintSummary() {
    var host = $('bk-sum');
    var btn = $('bk-submit');
    var t = S.sel.teacher;
    if (!host || !t) return;
    if (S.sel.credit) {
      host.innerHTML =
        '<div class="sum-row"><span>معلم</span><b>' + esc(t.display_name) + '</b></div>' +
        '<div class="sum-row"><span>نوع کلاس</span><b>جلسه‌ی بعدی پکیج</b></div>' +
        (S.sel.slot ? '<div class="sum-row"><span>زمان</span><b>' + esc(whenLabel(S.sel.slot)) + '</b></div>' : '') +
        '<div class="sum-row fin"><span>مبلغ قابل پرداخت</span><b>پرداخت شده</b></div>';
    } else {
      var pair = amt(S.sel.product, t.id);
      var html =
        '<div class="sum-row"><span>معلم</span><b>' + esc(t.display_name) + '</b></div>' +
        '<div class="sum-row"><span>نوع کلاس</span><b>' + PRODUCT_LABELS[S.sel.product] + '</b></div>' +
        (S.sel.slot ? '<div class="sum-row"><span>زمان</span><b>' + esc(whenLabel(S.sel.slot)) + '</b></div>' : '');
      if (S.sel.discount) {
        var s = discSplit(pair, S.sel.discount.percent);
        html += '<div class="sum-row"><span>قیمت</span><b>' + fmtMoney(pair.irr, pair.cad) + '</b></div>' +
          '<div class="sum-row off"><span>تخفیف (' + faInt(S.sel.discount.percent) + '٪)</span><b>− ' + fmtMoney(s.off.irr, s.off.cad) + '</b></div>' +
          '<div class="sum-row fin"><span>مبلغ قابل پرداخت</span><b>' + fmtMoney(s.fin.irr, s.fin.cad) + '</b></div>';
      } else {
        html += '<div class="sum-row fin"><span>مبلغ قابل پرداخت</span><b>' + fmtMoney(pair.irr, pair.cad) + '</b></div>';
      }
      if (!S.user || !(S.profile && S.profile.phone)) {
        html += '<p class="note">نوع پرداخت (تومان یا دلار) بعد از ورود، بر اساس شماره موبایلت مشخص می‌شه.</p>';
      }
      host.innerHTML = html;
    }
    var ready = !!(S.sel.slot && S.user && S.profile && S.profile.phone);
    btn.disabled = !ready;
    btn.textContent = S.sel.credit ? 'ثبت رزرو جلسه‌ی بعدی'
      : (!S.user ? 'اول وارد حسابت شو'
      : (!(S.profile && S.profile.phone) ? 'اول شماره موبایلت رو ذخیره کن'
      : (!S.sel.slot ? 'اول یه ساعت انتخاب کن'
      : (iran() ? 'ثبت رزرو' : 'ثبت رزرو و پرداخت'))));
  }

  /* ---- checkout (port of tchDoCheckout) ---- */
  async function bumpSessions(orderId, delta) {
    try {
      var r = await S.sb.from('class_orders').select('sessions_used').eq('id', orderId).single();
      if (r.error || !r.data) return;
      var next = Math.max(0, (r.data.sessions_used || 0) + delta);
      await S.sb.from('class_orders').update({ sessions_used: next }).eq('id', orderId);
    } catch (e) {}
  }
  async function meetSync(bookingId) {
    if (!bookingId) return;
    try {
      var sess = await S.sb.auth.getSession();
      var tok = (sess && sess.data && sess.data.session && sess.data.session.access_token) || '';
      if (!tok) return;
      await fetch('/api/meet-booking', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
        body: JSON.stringify({ booking_id: bookingId, action: 'ensure' })
      });
    } catch (e) {}
  }
  function showDone(kind, lines) {
    var panel = $('done-panel');
    $('book-panel').hidden = true;
    panel.hidden = false;
    var title = kind === 'cancelled' ? 'پرداخت کامل نشد'
      : kind === 'stripe-failed' ? 'رزروت ذخیره شد'
      : '✅ رزروت ثبت شد';
    var body = '';
    if (kind === 'manual') {
      body = '<p>برای پرداخت تومان، اپ Muse English رو باز کن و از بخش <b>پشتیبانی</b> پیام بده و این کلاس رو بگو — وقتی پرداختت تأیید بشه، رزرو نهایی می‌شه.</p>';
    } else if (kind === 'paid') {
      body = '<p>پرداختت انجام شد و کلاست رزروه. لینک جلسه قبل از شروع توی اپ، بخش «کلاس‌های من» میاد.</p>';
    } else if (kind === 'credit') {
      body = '<p>جلسه‌ی بعدی پکیجت رزرو شد. لینک جلسه قبل از شروع توی اپ، بخش «کلاس‌های من» میاد.</p>';
    } else if (kind === 'stripe-failed') {
      body = '<p>جات ذخیره شد، ولی صفحه‌ی پرداخت باز نشد. می‌تونی از اپ، بخش «کلاس‌های من» پرداخت رو کامل کنی یا به پشتیبانی پیام بدی.</p>';
    } else if (kind === 'cancelled') {
      body = '<p>جات هنوز ذخیره‌ست. می‌تونی از اپ، بخش «کلاس‌های من» پرداخت رو کامل کنی.</p>';
    }
    panel.innerHTML = '<div class="done-box"><div class="big-ico">' + (kind === 'cancelled' ? '⚠️' : '🎉') + '</div>' +
      '<h2>' + title + '</h2>' + body +
      (lines ? '<div class="sum">' + lines + '</div>' : '') +
      '<div class="done-actions"><a class="button primary" href="/install">نصب اپ برای دیدن کلاس‌ها</a>' +
      '<a class="button" href="/">باز کردن اپ</a></div></div>';
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function summaryLines(teacherName, productLabel, slotIso) {
    return '<div class="sum-row"><span>معلم</span><b>' + esc(teacherName) + '</b></div>' +
      '<div class="sum-row"><span>نوع کلاس</span><b>' + esc(productLabel) + '</b></div>' +
      (slotIso ? '<div class="sum-row"><span>زمان</span><b>' + esc(whenLabel(slotIso)) + '</b></div>' : '');
  }
  async function doCheckout() {
    var err = $('bk-error');
    err.textContent = '';
    var t = S.sel.teacher;
    if (!t || !S.sel.slot || !S.user) return;
    var btn = $('bk-submit');
    btn.disabled = true; btn.textContent = 'در حال رزرو…';
    var et = effectiveTeacher(t);
    try {
      /* Pack credit: book directly against the paid order. */
      if (S.sel.credit) {
        var o = S.sel.credit;
        var chk = await S.sb.from('class_orders').select('sessions_used,sessions_total,status').eq('id', o.id).single();
        if (chk.error || !chk.data || chk.data.status !== 'paid' || (chk.data.sessions_used || 0) >= (chk.data.sessions_total || 0)) {
          throw new Error('credit');
        }
        var ins = await S.sb.from('bookings').insert({
          order_id: o.id, teacher_id: et.id, learner_id: S.user.id,
          starts_at: S.sel.slot, duration_min: 50, kind: 'package', status: 'booked'
        }).select('id').single();
        if (ins.error) throw ins.error;
        await bumpSessions(o.id, +1);
        meetSync(ins.data && ins.data.id);
        showDone('credit', summaryLines(t.display_name, 'جلسه‌ی بعدی پکیج', S.sel.slot));
        return;
      }
      var prod = CLASS_PRODUCTS[S.sel.product];
      var ir = iran();
      var fullPair = amt(S.sel.product, t.id);
      var disc = S.sel.discount || null;
      var amounts = disc ? discOrderAmounts(fullPair, disc.percent)
        : { amount: ir ? fullPair.irr : fullPair.cad, discount_amount: 0 };
      var orderRow = {
        learner_id: S.user.id, teacher_id: et.id, product: S.sel.product,
        amount: amounts.amount, currency: ir ? 'IRR' : 'CAD',
        method: ir ? 'manual' : 'stripe', status: 'pending',
        sessions_total: prod.sessions, sessions_used: 1
      };
      if (disc) {
        orderRow.discount_code = disc.code;
        orderRow.discount_percent = disc.percent;
        orderRow.discount_amount = amounts.discount_amount;
      }
      var orderIns = await S.sb.from('class_orders').insert(orderRow).select().single();
      if (orderIns.error || !orderIns.data) throw orderIns.error || new Error('order');
      var order = orderIns.data;
      if (disc) {
        var rd = await discountRedeem(order.id, t.id, disc.code);
        if (!rd.ok) {
          if (rd.rpcError) await discountUndo(order);
          S.sel.discount = null;
          paintSummary();
          err.textContent = 'این کد تخفیف دیگه قابل استفاده نیست. دوباره تلاش کن.';
          btn.disabled = false; btn.textContent = 'ثبت رزرو';
          return;
        }
      }
      var kind = S.sel.product === 'trial' ? 'trial' : (prod.sessions > 1 ? 'package' : 'single');
      var bIns = await S.sb.from('bookings').insert({
        order_id: order.id, teacher_id: et.id, learner_id: S.user.id,
        starts_at: S.sel.slot, duration_min: prod.minutes, kind: kind, status: 'pending_payment'
      });
      if (bIns.error) throw bIns.error;
      /* 100% code: the total is 0 — the checkout function activates the
         order as paid server-side and returns the usual success URL, so
         no Stripe session and no "message Support to pay". On failure we
         fall through to the normal branches below. */
      if (!(amounts.amount > 0)) {
        try { sessionStorage.setItem('book_last', JSON.stringify({
          teacher: t.display_name, product: PRODUCT_LABELS[S.sel.product], slot: S.sel.slot })); } catch (e) {}
        var fsess = await S.sb.auth.getSession();
        var ftok = (fsess && fsess.data && fsess.data.session && fsess.data.session.access_token) || '';
        var fr = await fetch('/api/stripe-class-checkout', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + ftok, 'Content-Type': 'application/json' },
          body: JSON.stringify({ order_id: order.id, return_to: 'book' })
        });
        var fd = await fr.json().catch(function () { return {}; });
        if (fr.ok && fd.free && fd.url) { location.href = fd.url; return; }
      }
      if (ir) {
        showDone('manual', summaryLines(t.display_name, PRODUCT_LABELS[S.sel.product], S.sel.slot));
        return;
      }
      /* CAD: hand off to Stripe Checkout, returning to /book/. */
      try { sessionStorage.setItem('book_last', JSON.stringify({
        teacher: t.display_name, product: PRODUCT_LABELS[S.sel.product], slot: S.sel.slot })); } catch (e) {}
      var sess = await S.sb.auth.getSession();
      var tok = (sess && sess.data && sess.data.session && sess.data.session.access_token) || '';
      var r = await fetch('/api/stripe-class-checkout', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_id: order.id, return_to: 'book' })
      });
      var d = await r.json().catch(function () { return {}; });
      if (r.ok && d.url) { location.href = d.url; return; }
      showDone('stripe-failed', summaryLines(t.display_name, PRODUCT_LABELS[S.sel.product], S.sel.slot));
    } catch (e) {
      btn.disabled = false; btn.textContent = 'تلاش دوباره';
      err.textContent = 'رزرو انجام نشد — دوباره تلاش کن.';
    }
  }

  /* ---- Stripe return (?paid=1 / ?cancelled=1) ---- */
  async function handleReturn() {
    var q = new URLSearchParams(location.search);
    var paid = q.get('paid') === '1';
    var cancelled = q.get('cancelled') === '1';
    if (!paid && !cancelled) return false;
    var last = null;
    try { last = JSON.parse(sessionStorage.getItem('book_last') || 'null'); } catch (e) {}
    var lines = last ? summaryLines(last.teacher, last.product, last.slot) : '';
    var oid = q.get('order_id');
    if (paid && oid && S.user) {
      try {
        var or = await S.sb.from('class_orders').select('id,product,teacher_id,status').eq('id', oid).single();
        if (!or.error && or.data) {
          var bk = await S.sb.from('bookings').select('starts_at').eq('order_id', oid)
            .order('starts_at', { ascending: true }).limit(1);
          var tn = '';
          for (var i = 0; i < S.teachers.length; i++) {
            if (S.teachers[i].id === or.data.teacher_id) tn = S.teachers[i].display_name;
          }
          var slotIso = (bk.data && bk.data[0]) ? bk.data[0].starts_at : (last && last.slot);
          lines = summaryLines(tn || (last && last.teacher) || '', PRODUCT_LABELS[or.data.product] || (last && last.product) || '', slotIso);
        }
      } catch (e) {}
    }
    showDone(paid ? 'paid' : 'cancelled', lines);
    return true;
  }

  /* ---- init ---- */
  function init() {
    seedFromSnapshot();
    renderCards();
    renderAuth();
    wireDiscount();
    $('bk-submit').addEventListener('click', doCheckout);
    if (!window.supabase) {
      var ah = $('bk-auth');
      if (ah) ah.innerHTML = '<p class="muted">سرویس رزرو لود نشد؛ صفحه رو تازه کن.</p>';
      handleReturnSoft();
      return;
    }
    S.sb = window.supabase.createClient(SB_URL, ANON_KEY);
    (async function () {
      try {
        var sess = await S.sb.auth.getSession();
        var session = sess && sess.data && sess.data.session;
        if (session) {
          S.user = session.user;
          await loadProfile();
          renderAuth();
        }
      } catch (e) {}
      await refreshData();
      await handleReturn();
    })();
  }
  function handleReturnSoft() {
    var q = new URLSearchParams(location.search);
    if (q.get('paid') === '1' || q.get('cancelled') === '1') {
      showDone(q.get('paid') === '1' ? 'paid' : 'cancelled', '');
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
