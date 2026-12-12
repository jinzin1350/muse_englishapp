/* Teacher Class Marketplace — Phase 1 (2026-12-11, Alireza's decisions).
   Learner side: #/teachers (list), #/teachers/<id> (profile + booking),
   #/my-classes (my bookings). Prices are FIXED in CLASS_PRICES below and
   chosen by profile phone, exactly like vipAmount(): Iran phone -> Toman
   (manual payment via Support), anything else -> CAD via Stripe
   (functions/api/stripe-class-checkout.js; the webhook flips the order to
   paid and its bookings to booked). Platform commission is 25% — computed
   at payout time (Phase 2), shown only as info here.
   Copy is bilingual inline (FA for fa UI, EN otherwise), same pattern as
   the VIP page / scenarios. NEW LABELS in this file must be relayed to
   Alireza for Claude's fa-ui.js dictionary.
   The DB tables (class_orders / bookings / teacher_availability) come from
   teacher-marketplace-phase1.sql, run by Alireza separately — every query
   here degrades to a friendly «به‌زودی» state on error, never a crash.
   Styles: .tchm-* + .scnc-tch in css/main.css. */

var CLASS_COMMISSION = 0.25;
/* amount: IRR = Toman (integer), CAD = cents. */
var CLASS_PRODUCTS = {
  trial:  { sessions: 1, minutes: 15, irr: 50000,   cad: 500 },
  single: { sessions: 1, minutes: 50, irr: 350000,  cad: 2500 },
  pack4:  { sessions: 4, minutes: 50, irr: 1260000, cad: 9000 },
  pack8:  { sessions: 8, minutes: 50, irr: 2240000, cad: 16000 }
};
var CLASS_PRODUCT_ORDER = ['trial', 'single', 'pack4', 'pack8'];

function tchFa() { try { return uiLang() === 'fa'; } catch (e) { return false; } }
function tchT(en, fa) { return tchFa() ? fa : en; }
function tchIran() { return vipIsIranPhone(state.user && state.user.phone); }

function tchProductLabel(key) {
  switch (key) {
    case 'trial': return tchT('Trial session · 15 min', 'جلسه‌ی آشنایی · ۱۵ دقیقه');
    case 'pack4': return tchT('Pack of 4 classes · save 10%', 'پکیج ۴ جلسه‌ای · ۱۰٪ تخفیف');
    case 'pack8': return tchT('Pack of 8 classes · save 20%', 'پکیج ۸ جلسه‌ای · ۲۰٪ تخفیف');
    default: return tchT('Private class · 50 min', 'کلاس خصوصی · ۵۰ دقیقه');
  }
}
function tchFmtNum(n) {
  var s = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return tchFa() ? faNum(s) : s;
}
function tchPriceHTML(key) {
  var p = CLASS_PRODUCTS[key];
  if (!p) return '';
  if (tchIran()) return tchFmtNum(p.irr) + (tchFa() ? ' تومان' : ' Toman');
  var cad = p.cad / 100;
  var s = (cad % 1 === 0) ? String(cad) : cad.toFixed(2);
  return tchFa() ? ('CA$' + faNum(s)) : ('CA$' + s);
}
function tchPerSessionNote(key) {
  var p = CLASS_PRODUCTS[key];
  if (!p || p.sessions < 2) return '';
  var per = tchIran() ? Math.round(p.irr / p.sessions) : (p.cad / p.sessions / 100);
  var s = tchIran() ? tchFmtNum(per) + (tchFa() ? ' تومان' : ' Toman')
    : 'CA$' + (per % 1 === 0 ? String(per) : per.toFixed(2));
  return tchT('= ' + s + ' per class', '= هر جلسه ' + s);
}

/* ---------------- teachers data ---------------- */
var tchM = { teachers: null, sel: null, myOrders: null };

function tchNormalizeTeacher(t) {
  return {
    id: t.id || null, user_id: t.user_id || null, ref_code: t.ref_code || '',
    display_name: t.display_name || '', photo_url: t.photo_url || '',
    bio: t.bio || '', specialty: t.specialty || '',
    experience_years: (t.experience_years === undefined ? null : t.experience_years),
    student_count: (t.student_count === undefined ? null : t.student_count)
  };
}
async function tchLoadTeachers() {
  if (tchM.teachers) return tchM.teachers;
  var list = null;
  if (sb) {
    try {
      var r = await sb.from('teachers')
        .select('id,user_id,ref_code,display_name,photo_url,bio,specialty,experience_years,status')
        .eq('status', 'approved').order('display_name', { ascending: true });
      if (!r.error && r.data) list = r.data;
    } catch (e) {}
    if (!list) {
      try {
        var r2 = await sb.from('teachers')
          .select('id,user_id,ref_code,display_name,photo_url,bio,experience_years,status')
          .eq('status', 'approved').order('display_name', { ascending: true });
        if (!r2.error && r2.data) list = r2.data;
      } catch (e) {}
    }
    if (!list) {
      /* Fall back to the choose-teacher offer RPC; enrich with ids by ref_code. */
      try {
        var r3 = await sb.rpc('approved_teachers_for_offer');
        if (!r3.error && r3.data && r3.data.length) {
          list = r3.data;
          try {
            var codes = list.map(function (t) { return t.ref_code; }).filter(Boolean);
            if (codes.length) {
              var r4 = await sb.from('teachers').select('id,ref_code').in('ref_code', codes);
              if (!r4.error && r4.data) {
                var byCode = {};
                r4.data.forEach(function (x) { byCode[x.ref_code] = x.id; });
                list.forEach(function (t) { if (!t.id && byCode[t.ref_code]) t.id = byCode[t.ref_code]; });
              }
            }
          } catch (e) {}
        }
      } catch (e) {}
    }
  }
  list = (list || []).map(tchNormalizeTeacher).filter(function (t) { return t.id || t.ref_code; });
  /* Marketplace launch (Alireza, 2026-12-11): only Mehrad and Hamid sell classes for now. */
  list = list.filter(function (t) { return t.ref_code === 'mehrad' || t.ref_code === 'hamid-mollazadeh'; });
  /* Mehrad is pinned first (the founding teacher), then by name. */
  list.sort(function (a, b) {
    var am = a.ref_code === 'mehrad' ? 0 : 1, bm = b.ref_code === 'mehrad' ? 0 : 1;
    if (am !== bm) return am - bm;
    return String(a.display_name).localeCompare(String(b.display_name));
  });
  tchM.teachers = list;
  return list;
}
function tchTeacherKey(t) { return t.id || t.ref_code; }
function tchFindTeacher(key) {
  var list = tchM.teachers || [];
  for (var i = 0; i < list.length; i++) if (tchTeacherKey(list[i]) === key || list[i].ref_code === key) return list[i];
  return null;
}
function tchPhotoHTML(t, cls) {
  var ini = (t.display_name || '?').trim().charAt(0).toUpperCase();
  if (t.photo_url) return '<img class="' + cls + '" src="' + esc(t.photo_url) + '" alt="' + esc(t.display_name || '') + '" loading="lazy" onerror="var d=document.createElement(\'div\');d.className=\'' + cls + ' tchm-initial\';d.textContent=\'' + ini.replace(/['\\]/g, '') + '\';this.replaceWith(d)">';
  return '<div class="' + cls + ' tchm-initial">' + esc(ini) + '</div>';
}

/* ---------------- availability / slots ---------------- */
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
/* Wall-clock time in tz -> UTC epoch ms (iterative offset solve). */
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
/* Free slot start times (ISO strings) for the next `days` days. */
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
async function tchLoadAvail(teacherId) {
  try {
    var r = await sb.from('teacher_availability').select('*')
      .eq('teacher_id', teacherId).eq('active', true);
    if (r.error) return { rows: null, err: true };
    return { rows: r.data || [], err: false };
  } catch (e) { return { rows: null, err: true }; }
}
async function tchLoadTaken(teacherId) {
  try {
    var from = new Date(Date.now() - 3600000).toISOString();
    var to = new Date(Date.now() + 16 * 86400000).toISOString();
    var r = await sb.from('bookings').select('starts_at,duration_min')
      .eq('teacher_id', teacherId).in('status', ['pending_payment', 'booked'])
      .gte('starts_at', from).lte('starts_at', to);
    if (r.error) return [];
    return r.data || [];
  } catch (e) { return []; }
}
function tchDayKey(iso) {
  var d = new Date(iso);
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}
function tchDayLabel(iso) {
  var d = new Date(iso);
  try {
    return d.toLocaleDateString(tchFa() ? 'fa-IR' : 'en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
  } catch (e) { return d.toDateString(); }
}
function tchTimeLabel(iso) {
  var d = new Date(iso);
  try {
    return d.toLocaleTimeString(tchFa() ? 'fa-IR' : 'en-CA', { hour: '2-digit', minute: '2-digit' });
  } catch (e) { return d.toLocaleTimeString(); }
}
function tchWhenLabel(iso) { return tchDayLabel(iso) + ' · ' + tchTimeLabel(iso); }

/* ---------------- #/teachers list ---------------- */
function tchSoonHTML() {
  return '<div class="empty" style="margin-top:2rem">' +
    esc(tchT('Class booking opens very soon — stay tuned! 🎓', 'رزرو کلاس خیلی زود فعال می‌شه — منتظر باش! 🎓')) + '</div>';
}
async function renderTeachersMarket(v, arg) {
  if (arg) { renderTeacherProfile(v, arg); return; }
  v.innerHTML = '<h1>' + esc(tchT('Private classes with a teacher', 'کلاس خصوصی با معلم')) + '</h1>' +
    '<p class="muted">' + esc(tchT('Pick a teacher, choose a time, and meet online. Your first session can be a short, cheap trial.',
      'معلمت رو انتخاب کن، ساعت رو بردار و آنلاین کلاس داشته باش. جلسه‌ی اول می‌تونه یه آشنایی کوتاه و ارزون باشه.')) + '</p>' +
    '<div id="tchm-list"><div class="empty">…</div></div>';
  trackEvent('class_list_view', {});
  var list = await tchLoadTeachers();
  var host = v.querySelector('#tchm-list');
  if (!host) return;
  if (!list.length) { host.innerHTML = tchSoonHTML(); return; }
  /* Next-opening hint per teacher (availability + real bookings). */
  var hints = {};
  try {
    var ids = list.map(function (t) { return t.id; }).filter(Boolean);
    if (ids.length && sb) {
      var av = await sb.from('teacher_availability').select('*').in('teacher_id', ids).eq('active', true);
      if (!av.error) {
        var tk = await sb.from('bookings').select('teacher_id,starts_at,duration_min')
          .in('teacher_id', ids).in('status', ['pending_payment', 'booked'])
          .gte('starts_at', new Date().toISOString())
          .lte('starts_at', new Date(Date.now() + 16 * 86400000).toISOString());
        var takenBy = {};
        (tk.error ? [] : (tk.data || [])).forEach(function (b) {
          (takenBy[b.teacher_id] = takenBy[b.teacher_id] || []).push(b);
        });
        list.forEach(function (t) {
          var rows = (av.data || []).filter(function (r) { return r.teacher_id === t.id; });
          var slots = tchGenSlots(rows, takenBy[t.id] || [], 50, 14);
          if (slots.length) hints[t.id] = slots[0];
        });
      }
    }
  } catch (e) {}
  host.innerHTML = list.map(function (t) {
    var sub = t.specialty ? esc(t.specialty) : (t.bio ? esc(t.bio) : '');
    var meta = '';
    if (t.experience_years) meta += '<span>🎓 ' + esc(tchT(String(t.experience_years) + ' years of teaching', String(t.experience_years) + ' سال سابقه تدریس')) + '</span>';
    if (t.student_count) meta += '<span>👥 ' + esc(tchT(String(t.student_count) + ' learners', String(t.student_count) + ' زبان‌آموز')) + '</span>';
    var hint = hints[t.id]
      ? '<div class="tchm-hint">🗓 ' + esc(tchT('Next opening: ', 'اولین وقت خالی: ')) + esc(tchWhenLabel(hints[t.id])) + '</div>' : '';
    return '<a class="tchm-card" href="#/teachers/' + esc(tchTeacherKey(t)) + '">' +
      tchPhotoHTML(t, 'tchm-ava') +
      '<span class="tchm-info"><b class="tchm-name">' + esc(t.display_name || '') + '</b>' +
      (sub ? '<span class="tchm-sub">' + sub + '</span>' : '') +
      (meta ? '<span class="tchm-meta">' + meta + '</span>' : '') + hint +
      '<span class="tchm-from">' + esc(tchT('Trial from ', 'آشنایی از ')) + tchPriceHTML('trial') + '</span></span>' +
      '<span class="tchm-go" aria-hidden="true">›</span></a>';
  }).join('') +
  '<p class="muted" style="text-align:center;margin-top:1rem"><a class="link" href="#/my-classes">' +
    esc(tchT('My classes', 'کلاس‌های من')) + '</a></p>' +
  '<div class="card plain" style="margin-top:1rem">' +
    '<div style="font-weight:700;margin-bottom:0.4rem">💬 ' + esc(tchT('Questions about classes?', 'درباره‌ی کلاس‌ها سؤالی داری؟')) + '</div>' +
    '<p class="muted" style="margin-top:0">' + esc(tchT('Ask here — support replies right here in the app.', 'همین‌جا بپرس؛ پشتیبانی توی خود اپ جواب می‌ده.')) + '</p>' +
    '<textarea id="tchm-sup-input" dir="auto" rows="3" maxlength="2000" style="width:100%;box-sizing:border-box" placeholder="' + esc(tchT('Write your question…', 'سؤالت رو بنویس…')) + '"></textarea>' +
    '<div class="form-error" id="tchm-sup-error" role="alert"></div>' +
    '<button class="btn btn-orange btn-block" id="tchm-sup-send">' + esc(tchT('Send to support', 'ارسال به پشتیبانی')) + '</button>' +
    '<div id="tchm-sup-done"></div></div>';
  var supBtn = v.querySelector('#tchm-sup-send');
  if (supBtn) supBtn.addEventListener('click', async function () {
    var inp = v.querySelector('#tchm-sup-input');
    var err = v.querySelector('#tchm-sup-error');
    var body = ((inp && inp.value) || '').trim();
    if (!body) { if (err) err.textContent = tchT('Write your question first.', 'اول سؤالت رو بنویس.'); return; }
    supBtn.disabled = true;
    var ok = false;
    try { var rr = await sb.rpc('send_support_message', { p_body: body }); ok = !rr.error && rr.data === true; } catch (e) { ok = false; }
    if (ok) {
      var done = v.querySelector('#tchm-sup-done');
      if (done) done.innerHTML = '<p style="margin:0.8rem 0 0">✅ ' + esc(tchT('Sent! The reply will appear in Support.', 'رسید! جواب توی بخش پشتیبانی میاد.')) +
        ' <a class="link" href="#/support">' + esc(tchT('Open Support', 'رفتن به پشتیبانی')) + '</a></p>';
      if (inp) inp.value = '';
      if (err) err.textContent = '';
      if (typeof paintSupportBadges === 'function') paintSupportBadges();
    } else {
      if (err) err.textContent = tchT('Could not send — check your connection and try again.', 'ارسال نشد؛ اتصالت رو چک کن و دوباره تلاش کن.');
    }
    supBtn.disabled = false;
  });
}

/* ---------------- #/teachers/<id> profile + booking ---------------- */
async function tchMyOrdersFor(teacherId) {
  try {
    var r = await sb.from('class_orders').select('*')
      .eq('learner_id', state.user.id).eq('teacher_id', teacherId)
      .order('created_at', { ascending: false });
    if (r.error) return [];
    return r.data || [];
  } catch (e) { return []; }
}
async function renderTeacherProfile(v, key) {
  v.innerHTML = '<div class="empty">…</div>';
  var list = await tchLoadTeachers();
  var t = tchFindTeacher(key);
  if (!t) { v.innerHTML = '<a class="link" href="#/teachers">‹ ' + esc(tchT('All teachers', 'همه‌ی معلم‌ها')) + '</a>' + tchSoonHTML(); return; }
  trackEvent('class_teacher_view', { teacher: t.ref_code || t.id });
  /* Package credit with this teacher? */
  var orders = (sb && state.user && !state.user.demo) ? await tchMyOrdersFor(t.id) : [];
  var credit = null;
  orders.forEach(function (o) {
    /* Only packs yield rebook credit — a cancelled single/trial is a
       refund case (Support), not a reusable session. */
    if (!credit && o.status === 'paid' && (o.sessions_total || 0) > 1 && (o.sessions_used || 0) < (o.sessions_total || 0)) credit = o;
  });
  tchM.sel = { teacherId: t.id, product: credit ? 'package' : 'single', orderId: credit ? credit.id : null, day: null, slot: null, slots: [] };
  var sub = t.specialty ? esc(t.specialty) : '';
  v.innerHTML =
    '<a class="link" href="#/teachers">‹ ' + esc(tchT('All teachers', 'همه‌ی معلم‌ها')) + '</a>' +
    '<div class="card tchm-head">' + tchPhotoHTML(t, 'tchm-photo') +
      '<div><h1 style="margin:.1rem 0">' + esc(t.display_name || '') + '</h1>' +
      (sub ? '<div class="tchm-sub">' + sub + '</div>' : '') +
      (t.experience_years ? '<div class="muted">🎓 ' + esc(tchT(String(t.experience_years) + ' years of teaching', String(t.experience_years) + ' سال سابقه تدریس')) + '</div>' : '') +
      (t.bio ? '<p class="tchm-bio">' + esc(t.bio) + '</p>' : '') +
      '</div></div>' +
    (credit ? '<div class="card tchm-credit">🎟 ' + esc(tchT(
        'You have ' + ((credit.sessions_total || 0) - (credit.sessions_used || 0)) + ' class(es) left in your pack with this teacher — pick a time below to book the next one.',
        'از پکیجت با این معلم ' + faNum(String((credit.sessions_total || 0) - (credit.sessions_used || 0))) + ' جلسه مونده — پایین یه ساعت انتخاب کن و جلسه‌ی بعد رو رزرو کن.')) + '</div>' : '') +
    '<div class="section-title"><h2>' + esc(tchT('Choose your class', 'کلاست رو انتخاب کن')) + '</h2></div>' +
    '<div id="tchm-products">' +
    (credit
      ? '<button class="tchm-prod on" data-prod="package"><b>' + esc(tchT('Next pack session · 50 min', 'جلسه‌ی بعدی پکیج · ۵۰ دقیقه')) + '</b><span>' + esc(tchT('Already paid', 'پرداخت شده')) + '</span></button>'
      : CLASS_PRODUCT_ORDER.map(function (k) {
          return '<button class="tchm-prod' + (tchM.sel.product === k ? ' on' : '') + '" data-prod="' + k + '"><b>' +
            esc(tchProductLabel(k)) + '</b><span>' + tchPriceHTML(k) + '</span>' +
            (tchPerSessionNote(k) ? '<small>' + esc(tchPerSessionNote(k)) + '</small>' : '') + '</button>';
        }).join('')) +
    '</div>' +
    '<div class="section-title"><h2>' + esc(tchT('Pick a time', 'ساعت رو انتخاب کن')) + '</h2></div>' +
    '<p class="muted" style="margin-top:0">' + esc(tchT('Times are shown in your timezone.', 'ساعت‌ها به وقت خودت نشون داده می‌شن.')) + '</p>' +
    '<div id="tchm-sched"><div class="empty">…</div></div>' +
    '<div id="tchm-result"></div>';
  v.querySelectorAll('[data-prod]').forEach(function (b) {
    b.addEventListener('click', function () {
      tchM.sel.product = b.getAttribute('data-prod');
      tchM.sel.slot = null; tchM.sel.day = null;
      v.querySelectorAll('[data-prod]').forEach(function (x) { x.classList.toggle('on', x === b); });
      tchPaintSched(v, t);
    });
  });
  tchPaintSched(v, t);
}
async function tchPaintSched(v, t) {
  var host = v.querySelector('#tchm-sched');
  if (!host) return;
  host.innerHTML = '<div class="empty">…</div>';
  var prod = CLASS_PRODUCTS[tchM.sel.product] || { minutes: 50 };
  var av = await tchLoadAvail(t.id);
  if (av.err) { host.innerHTML = tchSoonHTML(); return; }
  var taken = await tchLoadTaken(t.id);
  var slots = tchGenSlots(av.rows, taken, prod.minutes, 14);
  tchM.sel.slots = slots;
  if (!slots.length) {
    host.innerHTML = '<div class="empty">' + esc(tchT('This teacher has no open times in the next two weeks. Check again soon!',
      'این معلم توی دو هفته‌ی آینده وقت خالی نداره. به‌زودی دوباره سر بزن!')) + '</div>';
    return;
  }
  var days = [];
  var byDay = {};
  slots.forEach(function (iso) {
    var k = tchDayKey(iso);
    if (!byDay[k]) { byDay[k] = []; days.push(k); }
    byDay[k].push(iso);
  });
  if (!tchM.sel.day || !byDay[tchM.sel.day]) tchM.sel.day = days[0];
  host.innerHTML =
    '<div class="tchm-days">' + days.map(function (k) {
      return '<button class="tchm-day' + (tchM.sel.day === k ? ' on' : '') + '" data-day="' + k + '">' + esc(tchDayLabel(byDay[k][0])) + '</button>';
    }).join('') + '</div>' +
    '<div class="tchm-times">' + byDay[tchM.sel.day].map(function (iso) {
      return '<button class="tchm-time' + (tchM.sel.slot === iso ? ' on' : '') + '" data-slot="' + iso + '">' + esc(tchTimeLabel(iso)) + '</button>';
    }).join('') + '</div>' +
    '<button class="btn btn-orange btn-block" id="tchm-book" style="margin-top:1rem"' + (tchM.sel.slot ? '' : ' disabled') + '>' +
      esc(tchM.sel.orderId ? tchT('Book this session', 'رزرو این جلسه') : tchT('Continue to payment', 'ادامه و پرداخت')) + '</button>' +
    '<p class="muted" style="text-align:center;margin-top:.6rem;font-size:.88rem">' +
      esc(tchT('Free cancellation or reschedule up to 48 hours before the class.',
        'تا ۴۸ ساعت قبل از کلاس، لغو یا جابه‌جایی رایگانه.')) + '</p>';
  host.querySelectorAll('[data-day]').forEach(function (b) {
    b.addEventListener('click', function () { tchM.sel.day = b.getAttribute('data-day'); tchM.sel.slot = null; tchPaintSched(v, t); });
  });
  host.querySelectorAll('[data-slot]').forEach(function (b) {
    b.addEventListener('click', function () {
      tchM.sel.slot = b.getAttribute('data-slot');
      host.querySelectorAll('[data-slot]').forEach(function (x) { x.classList.toggle('on', x === b); });
      var bk = host.querySelector('#tchm-book');
      if (bk) bk.disabled = false;
    });
  });
  var bk = host.querySelector('#tchm-book');
  if (bk) bk.addEventListener('click', function () { tchDoCheckout(v, t); });
}
function tchResultHTML(v, html) {
  var r = v.querySelector('#tchm-result');
  if (r) { r.innerHTML = html; r.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
}
async function tchBumpSessions(orderId, delta) {
  try {
    var r = await sb.from('class_orders').select('sessions_used').eq('id', orderId).single();
    if (r.error || !r.data) return;
    var next = Math.max(0, (r.data.sessions_used || 0) + delta);
    await sb.from('class_orders').update({ sessions_used: next }).eq('id', orderId);
  } catch (e) {}
}
async function tchDoCheckout(v, t) {
  var sel = tchM.sel;
  var res = v.querySelector('#tchm-result');
  if (!sb || !state.user || state.user.demo) {
    tchResultHTML(v, '<div class="form-error">' + esc(tchT('Sign in with your account to book a class.', 'برای رزرو کلاس با حسابت وارد شو.')) + '</div>');
    return;
  }
  if (!sel.slot) return;
  var bk = v.querySelector('#tchm-book');
  if (bk) { bk.disabled = true; bk.textContent = tchT('Booking…', 'در حال رزرو…'); }
  try {
    /* Package credit: book directly against the paid order. */
    if (sel.orderId) {
      var chk = await sb.from('class_orders').select('sessions_used,sessions_total,status').eq('id', sel.orderId).single();
      if (chk.error || !chk.data || chk.data.status !== 'paid' || (chk.data.sessions_used || 0) >= (chk.data.sessions_total || 0)) {
        throw new Error('credit');
      }
      var ins = await sb.from('bookings').insert({
        order_id: sel.orderId, teacher_id: t.id, learner_id: state.user.id,
        starts_at: sel.slot, duration_min: 50, kind: 'package', status: 'booked'
      });
      if (ins.error) throw ins.error;
      await tchBumpSessions(sel.orderId, +1);
      trackEvent('class_booking_created', { product: 'package', method: 'credit' });
      tchResultHTML(v, '<div class="card tchm-ok">✅ ' + esc(tchT('Booked! Your class is on ', 'رزرو شد! کلاست ')) +
        '<b>' + esc(tchWhenLabel(sel.slot)) + '</b>' +
        esc(tchT('. The meeting link will appear in My classes before the session.', ' ـه. لینک جلسه قبل از شروع توی «کلاس‌های من» میاد.')) +
        '<br><a class="btn btn-orange btn-block" href="#/my-classes" style="margin-top:.8rem">' + esc(tchT('My classes', 'کلاس‌های من')) + '</a></div>');
      return;
    }
    var prod = CLASS_PRODUCTS[sel.product];
    var iran = tchIran();
    var orderIns = await sb.from('class_orders').insert({
      learner_id: state.user.id, teacher_id: t.id, product: sel.product,
      amount: iran ? prod.irr : prod.cad, currency: iran ? 'IRR' : 'CAD',
      method: iran ? 'manual' : 'stripe', status: 'pending',
      sessions_total: prod.sessions, sessions_used: 1
    }).select().single();
    if (orderIns.error || !orderIns.data) throw orderIns.error || new Error('order');
    var order = orderIns.data;
    var kind = sel.product === 'trial' ? 'trial' : (prod.sessions > 1 ? 'package' : 'single');
    var bIns = await sb.from('bookings').insert({
      order_id: order.id, teacher_id: t.id, learner_id: state.user.id,
      starts_at: sel.slot, duration_min: prod.minutes, kind: kind, status: 'pending_payment'
    });
    if (bIns.error) throw bIns.error;
    trackEvent('class_order_created', { product: sel.product, method: iran ? 'manual' : 'stripe' });
    if (iran) {
      tchResultHTML(v, '<div class="card tchm-ok">✅ ' + esc(tchT('Your spot is saved for ', 'جات برای ')) +
        '<b>' + esc(tchWhenLabel(sel.slot)) + '</b>' +
        esc(tchT('. To pay in Toman, message Support and mention this class — once they confirm your payment, the booking is final.',
          ' ذخیره شد. برای پرداخت تومان، از ساپورت پیام بده و این کلاس رو بگو — وقتی پرداختت تأیید بشه، رزرو نهایی می‌شه.')) +
        '<br><a class="btn btn-orange btn-block" href="#/support" style="margin-top:.8rem">' + esc(tchT('Message Support to pay', 'پیام به ساپورت برای پرداخت')) + '</a>' +
        '<a class="btn btn-ghost btn-block" href="#/my-classes" style="margin-top:.5rem">' + esc(tchT('My classes', 'کلاس‌های من')) + '</a></div>');
      return;
    }
    /* CAD: hand off to Stripe Checkout (same pattern as VIP). */
    if (res) res.innerHTML = '<div class="empty">' + esc(tchT('Connecting to the payment page…', 'در حال اتصال به درگاه پرداخت…')) + '</div>';
    var sess = await sb.auth.getSession();
    var tok = (sess && sess.data && sess.data.session && sess.data.session.access_token) || '';
    var r = await fetch('/api/stripe-class-checkout', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_id: order.id })
    });
    var d = await r.json().catch(function () { return {}; });
    if (r.ok && d.url) { location.href = d.url; return; }
    tchResultHTML(v, '<div class="card tchm-ok">⚠️ ' + esc(tchT(
      'Your spot is saved, but the payment page could not open. You can finish paying from My classes, or message Support.',
      'جات ذخیره شد، ولی صفحه‌ی پرداخت باز نشد. می‌تونی از «کلاس‌های من» پرداخت رو کامل کنی یا به ساپورت پیام بدی.')) +
      '<br><a class="btn btn-orange btn-block" href="#/my-classes" style="margin-top:.8rem">' + esc(tchT('My classes', 'کلاس‌های من')) + '</a></div>');
  } catch (e) {
    if (bk) { bk.disabled = false; bk.textContent = tchT('Try again', 'تلاش دوباره'); }
    tchResultHTML(v, '<div class="form-error">' + esc(tchT('Booking failed — please try again.', 'رزرو انجام نشد — دوباره تلاش کن.')) + '</div>');
  }
}

/* ---------------- #/my-classes ---------------- */
function tchStatusLabel(s) {
  switch (s) {
    case 'booked': return tchT('Booked', 'رزرو شده');
    case 'pending_payment': return tchT('Waiting for payment', 'در انتظار پرداخت');
    case 'done': return tchT('Done', 'برگزار شده');
    case 'cancelled': return tchT('Cancelled', 'لغو شده');
    case 'learner_noshow': return tchT('Missed', 'غیبت');
    case 'teacher_noshow': return tchT('Teacher missed', 'غیبت معلم');
    default: return s || '';
  }
}
async function renderMyClasses(v) {
  v.innerHTML = '<h1>' + esc(tchT('My classes', 'کلاس‌های من')) + '</h1><div id="tchm-mine"><div class="empty">…</div></div>';
  var host = v.querySelector('#tchm-mine');
  if (!sb || !state.user || state.user.demo) { host.innerHTML = tchSoonHTML(); return; }
  var bkRes, orRes;
  try {
    bkRes = await sb.from('bookings').select('*').eq('learner_id', state.user.id)
      .order('starts_at', { ascending: true });
    if (bkRes.error) throw bkRes.error;
    orRes = await sb.from('class_orders').select('*').eq('learner_id', state.user.id)
      .order('created_at', { ascending: false });
    if (orRes.error) throw orRes.error;
  } catch (e) { host.innerHTML = tchSoonHTML(); return; }
  var bookings = bkRes.data || [];
  var orders = orRes.data || [];
  var teachers = await tchLoadTeachers();
  var tName = {};
  teachers.forEach(function (t) { tName[t.id] = t.display_name; });
  var now = Date.now();
  var upcoming = bookings.filter(function (b) {
    return (b.status === 'booked' || b.status === 'pending_payment') && new Date(b.starts_at).getTime() > now - 3600000;
  });
  var past = bookings.filter(function (b) { return upcoming.indexOf(b) === -1; }).slice(-10).reverse();
  var credits = orders.filter(function (o) {
    return o.status === 'paid' && (o.sessions_total || 0) > 1 && (o.sessions_used || 0) < (o.sessions_total || 0);
  });
  var orderById = {};
  orders.forEach(function (o) { orderById[o.id] = o; });
  function rowHTML(b) {
    var canCancel = (b.status === 'booked' || b.status === 'pending_payment') &&
      (new Date(b.starts_at).getTime() - now > 48 * 3600000);
    var ord = b.order_id ? orderById[b.order_id] : null;
    var canPay = b.status === 'pending_payment' && ord && ord.method === 'stripe' && ord.status === 'pending';
    return '<div class="card tchm-bk">' +
      '<div class="tchm-bk-main"><b>' + esc(tName[b.teacher_id] || '') + '</b>' +
      '<span class="muted">' + esc(tchProductLabel(b.kind === 'package' ? 'single' : b.kind)) + ' · ' + esc(tchWhenLabel(b.starts_at)) + '</span>' +
      '<span class="tchm-status tchm-st-' + esc(b.status) + '">' + esc(tchStatusLabel(b.status)) + '</span></div>' +
      (b.meet_url && b.status === 'booked' ? '<a class="btn btn-orange btn-block" href="' + esc(b.meet_url) + '" target="_blank" rel="noopener" style="margin-top:.6rem">' + esc(tchT('Join the class', 'ورود به کلاس')) + '</a>' : '') +
      (canPay ? '<button class="btn btn-orange btn-block" data-tchm-pay="' + esc(ord.id) + '" style="margin-top:.6rem">' + esc(tchT('Pay now', 'پرداخت')) + '</button>' : '') +
      (canCancel ? '<button class="btn btn-ghost btn-block" data-tchm-cancel="' + esc(b.id) + '" style="margin-top:.5rem">' + esc(tchT('Cancel (free, 48h+)', 'لغو کلاس (رایگان، ۴۸ ساعت قبل)')) + '</button>' : '') +
      '</div>';
  }
  var html = '';
  if (credits.length) {
    html += '<div class="section-title"><h2>' + esc(tchT('Your packs', 'پکیج‌های تو')) + '</h2></div>' + credits.map(function (o) {
      var left = (o.sessions_total || 0) - (o.sessions_used || 0);
      return '<div class="card tchm-credit">🎟 ' + esc(tchT(
        left + ' of ' + (o.sessions_total || 0) + ' classes left with ',
        faNum(String(left)) + ' از ' + faNum(String(o.sessions_total || 0)) + ' جلسه با ')) +
        esc(tName[o.teacher_id] || '') + esc(tchT('', ' مونده')) +
        '<a class="btn btn-orange btn-block" href="#/teachers/' + esc(o.teacher_id) + '" style="margin-top:.6rem">' +
        esc(tchT('Book the next session', 'رزرو جلسه‌ی بعدی')) + '</a></div>';
    }).join('');
  }
  html += '<div class="section-title"><h2>' + esc(tchT('Upcoming', 'پیش رو')) + '</h2></div>';
  html += upcoming.length ? upcoming.map(rowHTML).join('')
    : '<div class="empty">' + esc(tchT('No upcoming classes yet.', 'هنوز کلاسی نداری.')) +
      '<br><a class="btn btn-orange" href="#/teachers" style="margin-top:.8rem">' + esc(tchT('Find a teacher', 'پیدا کردن معلم')) + '</a></div>';
  if (past.length) {
    html += '<div class="section-title"><h2>' + esc(tchT('Past', 'قبلی‌ها')) + '</h2></div>' + past.map(rowHTML).join('');
  }
  host.innerHTML = html;
  host.querySelectorAll('[data-tchm-pay]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var oid = btn.getAttribute('data-tchm-pay');
      btn.disabled = true; btn.textContent = tchT('Connecting to the payment page…', 'در حال اتصال به درگاه پرداخت…');
      try {
        var sess = await sb.auth.getSession();
        var tok = (sess && sess.data && sess.data.session && sess.data.session.access_token) || '';
        var r = await fetch('/api/stripe-class-checkout', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
          body: JSON.stringify({ order_id: oid })
        });
        var d = await r.json().catch(function () { return {}; });
        if (r.ok && d.url) { location.href = d.url; return; }
        throw new Error('checkout');
      } catch (e) {
        btn.disabled = false;
        btn.textContent = tchT('Payment page unavailable — message Support', 'درگاه پرداخت در دسترس نیست — به ساپورت پیام بده');
      }
    });
  });
  host.querySelectorAll('[data-tchm-cancel]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var id = btn.getAttribute('data-tchm-cancel');
      var b = bookings.filter(function (x) { return x.id === id; })[0];
      if (!b) return;
      btn.disabled = true; btn.textContent = tchT('Cancelling…', 'در حال لغو…');
      try {
        var up = await sb.from('bookings').update({ status: 'cancelled' }).eq('id', id);
        if (up.error) throw up.error;
        if (b.order_id && b.kind === 'package') await tchBumpSessions(b.order_id, -1);
        trackEvent('class_booking_cancelled', {});
        renderMyClasses(v);
      } catch (e) {
        btn.disabled = false;
        btn.textContent = tchT('Cancel failed — try again', 'لغو نشد — دوباره تلاش کن');
      }
    });
  });
}

/* Home course card — same Course Discovery pattern as the scenario and
   series cards (headline only, art panel, wave, round arrow). */
function teacherClassCardHTML() {
  return '<a class="scnc scnc-tch" href="#/teachers">' +
    '<span class="scnc-art"><img src="media/teachers/mascot-graduate.png" alt="" loading="lazy"></span>' +
    '<span class="scnc-txt"><b class="scnc-t" dir="rtl" lang="fa">🎓 کلاس خصوصی با معلم</b></span>' +
    '<span class="scnc-go" aria-hidden="true">' + SCNC_GO + '</span>' + SCNC_WAVE + '</a>';
}
