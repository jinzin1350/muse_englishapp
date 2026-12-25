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

/* Editable prices (Alireza, 2026-12-11): the admin edits prices in the
   portal (Classes -> Admin — class prices); they live in the class_pricing
   table (single row id=1; see class-pricing.sql, run by Alireza).
   CLASS_PRODUCTS above stays the fallback until the row loads, and
   forever if the table does not exist yet. Sessions/minutes never change. */
var tchPriceCfg = null;
var tchPriceByTeacher = {};
var tchPricePromise = null;
function tchAmt(key, teacherId) {
  var d = CLASS_PRODUCTS[key] || {};
  var tc = teacherId && tchPriceByTeacher[teacherId];
  var t = (tc && tc[key]) || null;
  var g = (tchPriceCfg && tchPriceCfg[key]) || null;
  /* Per-field resolution (2026-12-24): each currency falls back on its
     own — teacher's value (admin-set for CA$) -> global -> built-in
     default — so a teacher row that sets only Toman still shows the
     admin/global dollar price instead of the stale built-in one. */
  function pick(field, def) {
    if (t && t[field] != null) return t[field];
    if (g && g[field] != null) return g[field];
    return def || 0;
  }
  return { irr: pick('irr', d.irr), cad: pick('cad', d.cad) };
}
function tchPriceRowMap(r) {
  function num(x) { return x == null ? null : +x; }
  return {
    trial:  { irr: num(r.trial_irr),  cad: num(r.trial_cad) },
    single: { irr: num(r.single_irr), cad: num(r.single_cad) },
    pack4:  { irr: num(r.pack4_irr),  cad: num(r.pack4_cad) },
    pack8:  { irr: num(r.pack8_irr),  cad: num(r.pack8_cad) }
  };
}
function tchLoadPricing() {
  if (tchPricePromise) return tchPricePromise;
  tchPricePromise = (async function () {
    if (!sb) return;
    try {
      var r = await sb.from('class_pricing').select('*').eq('id', 1).maybeSingle();
      if (!r.error && r.data) tchPriceCfg = tchPriceRowMap(r.data);
    } catch (e) {}
    try {
      var r2 = await sb.from('class_pricing_teacher').select('*');
      if (!r2.error && r2.data) r2.data.forEach(function (row) {
        if (row.teacher_id) tchPriceByTeacher[row.teacher_id] = tchPriceRowMap(row);
      });
    } catch (e) {}
  })();
  return tchPricePromise;
}

function tchFa() { try { return uiLang() === 'fa'; } catch (e) { return false; } }
function tchT(en, fa) { return tchFa() ? fa : en; }
function tchIran() { return vipIsIranPhone(state.user && state.user.phone); }

function tchProductLabel(key) {
  switch (key) {
    case 'trial': return tchT('Trial session - 15 min', 'جلسه‌ی آشنایی - ۱۵ دقیقه');
    case 'pack4': return tchT('Pack of 4 classes - save 10%', 'پکیج ۴ جلسه‌ای - ۱۰٪ تخفیف');
    case 'pack8': return tchT('Pack of 8 classes - save 20%', 'پکیج ۸ جلسه‌ای - ۲۰٪ تخفیف');
    default: return tchT('Private class - 50 min', 'کلاس خصوصی - ۵۰ دقیقه');
  }
}
function tchFmtNum(n) {
  var s = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return tchFa() ? faNum(s) : s;
}
function tchPriceHTML(key, teacherId) {
  var p = tchAmt(key, teacherId);
  if (!p.irr && !p.cad) return '';
  if (tchIran()) return tchFmtNum(p.irr) + (tchFa() ? ' تومان' : ' Toman');
  var cad = p.cad / 100;
  var s = (cad % 1 === 0) ? String(cad) : cad.toFixed(2);
  return tchFa() ? ('CA$' + faNum(s)) : ('CA$' + s);
}
function tchPerSessionNote(key, teacherId) {
  var d = CLASS_PRODUCTS[key];
  if (!d || d.sessions < 2) return '';
  var p = tchAmt(key, teacherId);
  var per = tchIran() ? Math.round(p.irr / d.sessions) : (p.cad / d.sessions / 100);
  var s = tchIran() ? tchFmtNum(per) + (tchFa() ? ' تومان' : ' Toman')
    : 'CA$' + (per % 1 === 0 ? String(per) : per.toFixed(2));
  return tchT(s + ' per class', 'هر جلسه = ' + s);
}

function tchFromPrice(t) {
  var p = tchAmt('pack8', t && t.id);
  if (tchIran()) return { amt: tchFmtNum((p.irr || 0) / 8), unit: tchFa() ? 'تومان' : 'Toman' };
  var per = (p.cad || 0) / 8 / 100;
  var s = (per % 1 === 0) ? String(per) : per.toFixed(2);
  return { amt: 'CA$' + (tchFa() ? faNum(s) : s), unit: '' };
}

/* Display stats Alireza set for the launch (2026-12-11): Mehrad's student
   count is his real linked-learner count (420 on 2026-12-11); the
   satisfaction percentages and Hamid's count are his dictated launch numbers. */
var TCH_STATS = {
  'mehrad': { students: 420, satisfaction: 95 },
  'hamid-mollazadeh': { students: 150, satisfaction: 98 }
};
function tchStatsLine(t) {
  var s = TCH_STATS[t.ref_code || ''];
  if (!s) return '';
  return tchT('👥 ' + tchFmtNum(s.students) + ' learners · ⭐ ' + s.satisfaction + '% satisfaction',
    '👥 ' + tchFmtNum(s.students) + ' زبان‌آموز · ⭐ ' + faNum(String(s.satisfaction)) + '٪ رضایت');
}
function tchStatsCardHTML(t) {
  var s = TCH_STATS[t.ref_code || ''];
  if (!s) return '';
  return '<span class="tchm2-line">👥 ' + esc(tchT(tchFmtNum(s.students) + ' learners', tchFmtNum(s.students) + ' زبان‌آموز')) + '</span>' +
    '<span class="tchm2-line">⭐ ' + esc(tchT(s.satisfaction + '% satisfaction', faNum(String(s.satisfaction)) + '٪ رضایت')) + '</span>';
}

/* ---------------- teachers data ---------------- */
var tchM = { teachers: null, sel: null, myOrders: null };

function tchNormalizeTeacher(t) {
  return {
    id: t.id || null, user_id: t.user_id || null, ref_code: t.ref_code || '',
    display_name: t.display_name || '', photo_url: t.photo_url || '',
    bio: t.bio || '', specialty: t.specialty || '',
    experience_years: (t.experience_years === undefined ? null : t.experience_years),
    student_count: (t.student_count === undefined ? null : t.student_count),
    /* Teacher tier (teacher-onboarding.sql, 2026-12-19): 1 = highest.
       null until the migration runs — the seller gate then falls back to
       the founding-only rule below. */
    tier: (t.tier === undefined || t.tier === null) ? null : +t.tier,
    /* Funnel target (the fake/AI teachers of 2026-10-09): bookings made
       from this teacher's card land on the funnel teacher — see
       tchEffectiveTeacher(). */
    funnel_ref_code: t.funnel_ref_code || '',
    /* Display stars (Alireza, 2026-12-24): set by admin in
       teachers.onboarding.stars; null = no stars rendered. */
    stars: (t.onboarding && t.onboarding.stars) ? +t.onboarding.stars : null
  };
}
/* موقت — دستور علیرضا 2026-12-24: the fake/AI teachers (the 2026-10-09
   choose-teacher cast, funnel_ref_code set) TEMPORARILY appear in the
   public class list with prices and stars. Flip to false to hide them
   again — their tier stays 3 and the onboarding ladder is untouched. */
var FAKE_TEACHERS_PUBLIC = true;
async function tchLoadTeachers() {
  if (tchM.teachers) return tchM.teachers;
  var list = null;
  if (sb) {
    try {
      var r = await sb.from('teachers')
        .select('id,user_id,ref_code,display_name,photo_url,bio,specialty,experience_years,status,tier,funnel_ref_code,onboarding')
        .eq('status', 'approved').order('display_name', { ascending: true });
      if (!r.error && r.data) list = r.data;
    } catch (e) {}
    if (!list) {
      try {
        var r2 = await sb.from('teachers')
          .select('id,user_id,ref_code,display_name,photo_url,bio,experience_years,status,tier,funnel_ref_code,onboarding')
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
  /* Seller gate. Marketplace launch (Alireza, 2026-12-11): only Mehrad and
     Hamid sold classes. Teacher tiers (Alireza, 2026-12-19): the founding
     two stay bookable forever; every NEW teacher joins this public list at
     Grade 2 (15+ teaching hours in the app — teachers.tier <= 2, kept fresh
     by refresh_my_teacher_tier()). Grade 3 teachers teach their own referred
     students but are not publicly bookable. Until teacher-onboarding.sql
     runs, tier is null and the founding-only launch rule applies unchanged. */
  var TCH_FOUNDING = { 'mehrad': 1, 'hamid-mollazadeh': 1 };
  list = list.filter(function (t) {
    if (TCH_FOUNDING[t.ref_code]) return true;
    if (FAKE_TEACHERS_PUBLIC && t.funnel_ref_code) return true;
    return t.tier !== null && t.tier <= 2;
  });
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
/* Booking funnel (Alireza, 2026-12-24): a fake/AI teacher's card shows
   its OWN prices, but the booking itself — availability, credit, order,
   booking — belongs to the funnel teacher (funnel_ref_code; today always
   Mehrad), exactly like the choose-teacher funnel. With
   FAKE_TEACHERS_PUBLIC off, or no funnel set, this is the teacher itself. */
function tchEffectiveTeacher(t) {
  if (FAKE_TEACHERS_PUBLIC && t && t.funnel_ref_code) {
    var tgt = tchFindTeacher(t.funnel_ref_code);
    if (tgt && tgt !== t) return tgt;
  }
  return t;
}
/* Gold stars from teachers.onboarding.stars (admin-set): ★ per star,
   ☆ for the rest up to 3. No value = nothing rendered. */
function tchStarsHTML(t) {
  var n = t && t.stars;
  if (!n || n < 1) return '';
  n = Math.min(3, Math.round(n));
  var s = '';
  for (var i = 0; i < 3; i++) s += i < n ? '★' : '☆';
  return '<span class="tchm-stars" aria-hidden="true">' + s + '</span>';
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
/* Date/time display follows the learner's REGION (profile phone), per
   Alireza 2026-12-12: Iranian users see Jalali dates in Tehran time;
   everyone else sees Gregorian dates in their own device timezone
   (slot instants are absolute, so foreign times are true conversions). */
function tchRegionIran() { try { return tchIran(); } catch (e) { return false; } }
function tchDayLabel(iso) {
  var d = new Date(iso);
  var iran = tchRegionIran();
  try {
    var o = { weekday: 'short', month: 'short', day: 'numeric' };
    if (iran) o.timeZone = 'Asia/Tehran';
    return d.toLocaleDateString(iran ? 'fa-IR' : 'en-CA', o);
  } catch (e) { return d.toDateString(); }
}
function tchTimeLabel(iso) {
  var d = new Date(iso);
  var iran = tchRegionIran();
  try {
    var o = { hour: '2-digit', minute: '2-digit' };
    if (iran) o.timeZone = 'Asia/Tehran';
    return d.toLocaleTimeString(iran ? 'fa-IR' : 'en-CA', o);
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
  var fa = tchFa();
  var icoPeople = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m7-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8m8 4a4 4 0 0 1 4 4v2m-3-18a4 4 0 0 1 0 8"/></svg>';
  var icoVideo = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="14" height="14" rx="3"/><path d="m16 10 6-4v12l-6-4"/></svg>';
  var icoCal = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/></svg>';
  var icoPlay = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
  var icoCalSm = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/></svg>';
  var seeAll = esc(tchT('See all', 'مشاهده همه')) + (fa ? ' ‹' : ' ›');
  v.innerHTML =
    '<div class="tchm3-hero">' +
      '<img class="tchm3-hero-img" src="/media/teachers-hero2.webp" alt="" loading="lazy">' +
      '<div class="tchm3-hero-txt">' +
        '<h1 class="tchm3-title"><span>' + esc(tchT('Online classes', 'کلاس‌های آنلاین')) + '</span><span class="tchm3-play">' + icoPlay + '</span></h1>' +
        '<p class="tchm3-sub">' + esc(tchT('Learn English faster with the best professional teachers', 'با بهترین معلمان حرفه‌ای، انگلیسی را سریع‌تر یاد بگیرید')) + '</p>' +
      '</div>' +
    '</div>' +
    '<div class="tchm3-feats">' +
      '<div class="tchm3-feat f-cal">' + icoCal + esc(tchT('Pick your time', 'زمان دلخواه')) + '</div>' +
      '<div class="tchm3-feat f-vid">' + icoVideo + esc(tchT('Live & online', 'آنلاین و زنده')) + '</div>' +
      '<div class="tchm3-feat f-ppl">' + icoPeople + esc(tchT('Professional teachers', 'معلمان حرفه‌ای')) + '</div>' +
    '</div>' +
    '<div class="tchm3-mode" role="tablist">' +
      '<button class="tchm3-modebtn on" data-tchmode="private">' + esc(tchT('Private', 'خصوصی')) + '</button>' +
      '<button class="tchm3-modebtn" data-tchmode="group">' + esc(tchT('Semi-private', 'نیمه‌خصوصی')) + '</button></div>' +
    '<div class="tchm3-sec" id="tchm-sec-teachers"><h2>' + esc(tchT('Private classes', 'کلاس‌های خصوصی')) + '</h2>' +
      '<a class="tchm3-all" href="#/teachers">' + seeAll + '</a></div>' +
    '<div id="tchm-list"><div class="empty">…</div></div>' +
    '<div id="tchm-groups" hidden></div>' +
    '<a class="tchm3-vip" href="#/vip">' +
      '<span class="tchm3-vip-txt"><span class="tchm3-vip-pill">👑 Muse VIP</span>' +
      '<p>' + esc(tchT('Access to the best teachers, more time slots and special features', 'دسترسی به بهترین معلمان، زمان‌های بیشتر و امکانات ویژه')) + '</p></span>' +
      '<img class="tchm3-vip-crown" src="/media/teachers/vip-crown.webp" alt="" loading="lazy">' +
      '<span class="tchm3-vip-go" aria-hidden="true">›</span></a>' +
    '<div class="tchm3-sec"><h2>' + esc(tchT('My classes', 'کلاس‌های من')) + '</h2>' +
      '<a class="tchm3-all" href="#/my-classes">' + seeAll + '</a></div>' +
    '<div id="tchm-mine-mini"><div class="empty">…</div></div>' +
    '<div class="tchm2-sup" id="tchm-sup-card" role="button" tabindex="0">' +
      '<span class="tchm2-sup-ico">💬</span>' +
      '<span class="tchm2-sup-txt"><b>' + esc(tchT('Have a question?', 'سوال داری؟')) + '</b>' +
      '<small>' + esc(tchT('Our support team is ready to help you', 'تیم پشتیبانی آماده پاسخگویی به توست')) + '</small></span>' +
      '<span class="tchm2-sup-go" aria-hidden="true">›</span></div>' +
    '<div class="card plain" id="tchm-sup-form" hidden style="margin-top:.6rem">' +
      '<textarea id="tchm-sup-input" dir="auto" rows="3" maxlength="2000" style="width:100%;box-sizing:border-box" placeholder="' + esc(tchT('Write your question…', 'سؤالت رو بنویس…')) + '"></textarea>' +
      '<div class="form-error" id="tchm-sup-error" role="alert"></div>' +
      '<button class="btn btn-orange btn-block" id="tchm-sup-send">' + esc(tchT('Send to support', 'ارسال به پشتیبانی')) + '</button>' +
      '<div id="tchm-sup-done"></div></div>';
  trackEvent('class_list_view', {});
  /* Support card: tap to reveal the ask form (sends into Support). */
  var supCard = v.querySelector('#tchm-sup-card');
  var supForm = v.querySelector('#tchm-sup-form');
  function supOpen() {
    if (supForm) { supForm.hidden = false; var i = v.querySelector('#tchm-sup-input'); if (i) i.focus(); }
  }
  if (supCard) {
    supCard.addEventListener('click', supOpen);
    supCard.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); supOpen(); } });
  }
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
  /* Teacher cards. */
  await tchLoadPricing();
  var list = await tchLoadTeachers();
  var host = v.querySelector('#tchm-list');
  if (!host) return;
  if (!list.length) { host.innerHTML = tchSoonHTML(); }
  else {
    /* Next-opening hint per teacher (availability + real bookings).
       Funneled (fake) teachers show the funnel teacher's openings. */
    var hints = {};
    try {
      var ids = list.map(function (t) { return tchEffectiveTeacher(t).id; }).filter(Boolean);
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
            var et = tchEffectiveTeacher(t);
            var rows = (av.data || []).filter(function (r) { return r.teacher_id === et.id; });
            var slots = tchGenSlots(rows, takenBy[et.id] || [], 50, 14);
            if (slots.length) hints[t.id] = slots[0];
          });
        }
      }
    } catch (e) {}
    host.innerHTML = list.map(function (t) {
      var fp = tchFromPrice(t);
      return '<a class="tchm3-card" href="#/teachers/' + esc(tchTeacherKey(t)) + '">' +
        '<span class="tchm3-main">' +
        '<span class="tchm3-ava-wrap">' + tchPhotoHTML(t, 'tchm3-ava') + '<span class="tchm3-dot"></span></span>' +
        '<span class="tchm3-info"><b class="tchm3-name">' + esc(t.display_name || '') + '</b>' +
        (t.experience_years ? '<span class="tchm3-line">🎓 ' + esc(tchT(String(t.experience_years) + ' years of teaching', String(t.experience_years) + ' سال سابقه تدریس')) + '</span>' : '') +
        tchStatsCardHTML(t) +
        tchStarsHTML(t) +
        '</span>' +
        '<span class="tchm3-price"><small>' + esc(tchT('From, per session', 'از هر جلسه')) + '</small><b>' + esc(fp.amt) + '</b>' + (fp.unit ? '<span>' + esc(fp.unit) + '</span>' : '') + '</span>' +
        '<span class="tchm3-go" aria-hidden="true">›</span></span>' +
        (hints[t.id] ? '<span class="tchm3-avail">' + icoCalSm + esc(tchT('Next opening: ', 'اولین وقت خالی: ')) + esc(tchDayLabel(hints[t.id])) + esc(fa ? '، ' : ' · ') + esc(tchTimeLabel(hints[t.id])) + '</span>' : '') +
        '<span class="tchm3-chatbtn" data-tchat="' + esc(t.ref_code) + '">💬 ' + esc(tchT('Chat with the teacher', 'چت با استاد')) + '</span>' +
        '</a>';
    }).join('');
    /* Chat-with-teacher buttons: they sit INSIDE the card link, so they must
       not open the profile — they go to the AI teacher chat instead. */
    host.querySelectorAll('[data-tchat]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        location.hash = '#/teacher-chat/' + el.getAttribute('data-tchat');
      });
    });
  }
  /* My classes (mini): next up to 2 upcoming, else the empty state. */
  var mini = v.querySelector('#tchm-mine-mini');
  if (mini) {
    var mineEmptyHTML = '<div class="card tchm2-mine-empty">' +
      '<div class="tchm2-mine-row1"><span class="tchm2-mine-ico">' + icoCal + '</span>' +
      '<span class="tchm2-mine-txt"><b>' + esc(tchT('No classes booked yet', 'هیچ کلاسی ثبت نشده است')) + '</b>' +
      '<span class="muted">' + esc(tchT('Book your first class right now', 'همین حالا اولین کلاس خود را رزرو کنید')) + '</span></span></div>' +
      '<button class="btn btn-orange btn-block" id="tchm-book-new" style="margin-top:.8rem">+ ' + esc(tchT('Book a new class', 'رزرو کلاس جدید')) + '</button></div>';
    var wireBookNew = function () {
      var bn = v.querySelector('#tchm-book-new');
      if (bn) bn.addEventListener('click', function () {
        var l = v.querySelector('#tchm-list');
        if (l) l.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    };
    var ups = null;
    if (sb && state.user && !state.user.demo) {
      try {
        var br = await sb.from('bookings').select('*').eq('learner_id', state.user.id)
          .in('status', ['booked', 'pending_payment'])
          .gte('starts_at', new Date(Date.now() - 3600000).toISOString())
          .order('starts_at', { ascending: true }).limit(2);
        if (!br.error) ups = br.data || [];
      } catch (e) {}
    }
    if (ups && ups.length) {
      var tName = {};
      list.forEach(function (t) { tName[t.id] = t.display_name; });
      mini.innerHTML = ups.map(function (b) {
        return '<div class="card tchm2-mine-row"><b>' + esc(tName[b.teacher_id] || '') + '</b>' +
          '<span class="muted">' + esc(tchWhenLabel(b.starts_at)) + '</span>' +
          '<span class="tchm-status tchm-st-' + esc(b.status) + '">' + esc(tchStatusLabel(b.status)) + '</span></div>';
      }).join('');
    } else { mini.innerHTML = mineEmptyHTML; wireBookNew(); }
  }
  /* Private | Semi-private mode toggle — two headed sections, one per
     mode (semi-private: src/app/27f-group-classes.js). */
  var modeBtns = v.querySelectorAll('[data-tchmode]');
  modeBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      var mode = b.getAttribute('data-tchmode');
      modeBtns.forEach(function (x) { x.classList.toggle('on', x === b); });
      var gl = v.querySelector('#tchm-groups');
      var tl = v.querySelector('#tchm-list');
      var sec = v.querySelector('#tchm-sec-teachers');
      if (mode === 'group') {
        if (tl) tl.hidden = true;
        if (sec) sec.hidden = true;
        if (gl) { gl.hidden = false; grpRenderGroups(v); }
      } else {
        if (tl) tl.hidden = false;
        if (sec) sec.hidden = false;
        if (gl) gl.hidden = true;
      }
    });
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
/* Student testimonials slider (Alireza 2026-12-12): under the teacher card,
   before "Choose your class" — auto-sliding boxes of past students' words. */
var TCH_REVIEWS = {
  'hamid-mollazadeh': [
    { n: 'سارا محمدی', fa: 'بیست ساله درس می‌ده و واقعاً معلومه! هر اشتباه تلفظی رو همون لحظه، با حوصله درست می‌کنه.', en: 'You can tell he has taught for twenty years. He patiently fixes every pronunciation mistake on the spot.' },
    { n: 'امیر رضایی', fa: 'من از صفر شروع کردم؛ بعد از سه ماه تونستم سر کارم انگلیسی صحبت کنم.', en: 'I started from zero; after three months I could speak English at work.' },
    { n: 'نگار کریمی', fa: 'کلاس‌هاش اصلاً خسته‌کننده نیست، همش مکالمه و تمرین واقعیه. بهترین معلمی که داشتم.', en: 'His classes are never boring — all real conversation and practice. The best teacher I have had.' },
    { n: 'رضا احمدی', fa: 'برای آیلتس آماده‌م کرد و نمره‌م از ۵.۵ رسید به ۷. روش تدریسش خیلی دقیقه.', en: 'He prepared me for IELTS and my score went from 5.5 to 7. His method is very precise.' },
    { n: 'مریم حسینی', fa: 'خیلی صبور و حرفه‌ایه؛ هر جلسه یه قدم واقعی به جلو حس می‌کنی.', en: 'So patient and professional — every session feels like a real step forward.' },
    { n: 'علی صادقی', fa: 'گرامری که سال‌ها باهاش مشکل داشتم رو توی چند جلسه جوری گفت که بالاخره فهمیدم.', en: 'Grammar I had struggled with for years finally clicked in just a few sessions.' }
  ],
  'mehrad': [
    { n: 'زهرا احمدی', fa: 'آقای مهراد انقدر خوب توضیح می‌ده که سخت‌ترین گرامرها هم ساده می‌شن.', en: 'Mehrad explains so well that even the hardest grammar feels simple.' },
    { n: 'محمد رضایی', fa: 'از جلسه‌ی اول استرسم ریخت؛ مکالمه‌م توی دو ماه کاملاً عوض شد.', en: 'From the very first session my stress was gone; my speaking completely changed in two months.' },
    { n: 'فاطمه کریمی', fa: 'برنامه‌ش دقیقه، بازخوردش صادقانه‌ست و همیشه انگیزه می‌ده ادامه بدی.', en: 'His plan is precise, his feedback honest, and he always keeps you motivated.' },
    { n: 'حسین موسوی', fa: 'برای مصاحبه‌ی کاری آماده‌م کرد و همون شغل رو گرفتم!', en: 'He prepared me for a job interview — and I got the job!' },
    { n: 'الناز شریفی', fa: 'حوصله و انرژی‌ش فوق‌العاده‌ست؛ هر کلاس پر از تمرین و خنده‌ست.', en: 'His patience and energy are amazing; every class is full of practice and laughter.' },
    { n: 'دانیال مرادی', fa: 'تلفظم رو از پایه درست کرد؛ الان راحت فیلم بدون زیرنویس می‌بینم.', en: 'He fixed my pronunciation from the ground up; now I easily watch films without subtitles.' }
  ]
};
function tchReviewsHTML(t) {
  var list = TCH_REVIEWS[t.ref_code] || [];
  if (!list.length) return '';
  var fa = tchFa();
  var card = function (r) {
    return '<div class="tchr-card"><div class="tchr-stars">★★★★★</div>' +
      '<p class="tchr-text">' + esc(fa ? r.fa : r.en) + '</p>' +
      '<div class="tchr-name">' + esc(r.n) + '</div></div>';
  };
  var cards = list.map(card).join('');
  return '<div class="tchr-sec"><h2 class="tchm2-bigtitle">' + esc(tchT('What students say', 'حرف‌های شاگردها')) + '</h2>' +
    '<div class="tchr-viewport"><div class="tchr-track">' + cards + cards + '</div></div></div>';
}
async function renderTeacherProfile(v, key) {
  v.innerHTML = '<div class="empty">…</div>';
  await tchLoadPricing();
  var list = await tchLoadTeachers();
  var t = tchFindTeacher(key);
  if (!t) { v.innerHTML = '<a class="tchm2-back" href="#/teachers">‹ ' + esc(tchT('All teachers', 'همه‌ی معلم‌ها')) + '</a>' + tchSoonHTML(); return; }
  trackEvent('class_teacher_view', { teacher: t.ref_code || t.id });
  /* Package credit with this teacher? For a funneled (fake) teacher the
     credit lives on the funnel teacher's orders — see tchEffectiveTeacher. */
  var orders = (sb && state.user && !state.user.demo) ? await tchMyOrdersFor(tchEffectiveTeacher(t).id) : [];
  var credit = null;
  orders.forEach(function (o) {
    /* Only packs yield rebook credit — a cancelled single/trial is a
       refund case (Support), not a reusable session. */
    if (!credit && o.status === 'paid' && (o.sessions_total || 0) > 1 && (o.sessions_used || 0) < (o.sessions_total || 0)) credit = o;
  });
  tchM.sel = { teacherId: t.id, product: credit ? 'package' : 'single', orderId: credit ? credit.id : null, day: null, slot: null, slots: [] };
  var sub = t.specialty ? esc(t.specialty) : '';
  v.innerHTML =
    '<a class="tchm2-back" href="#/teachers">‹ ' + esc(tchT('All teachers', 'همه‌ی معلم‌ها')) + '</a>' +
    '<div class="tchm2-head">' + tchPhotoHTML(t, 'tchm2-photo') +
      '<div class="tchm2-head-info"><h1 class="tchm2-head-name">' + esc(t.display_name || '') + '</h1>' +
      (sub ? '<div class="tchm-sub">' + sub + '</div>' : '') +
      (t.experience_years ? '<div class="muted">🎓 ' + esc(tchT(String(t.experience_years) + ' years of teaching', String(t.experience_years) + ' سال سابقه تدریس')) + '</div>' : '') +
      tchStatsCardHTML(t) +
      tchStarsHTML(t) +
      (t.bio ? '<p class="tchm-bio">' + esc(t.bio) + '</p>' : '') +
      '</div></div>' +
    '<button class="btn btn-orange btn-block" id="tch-chat-btn" style="margin:.9rem 0">💬 ' + esc(tchT('Chat with the teacher', 'چت با استاد')) + '</button>' +
    tchReviewsHTML(t) +
    (credit ? '<div class="card tchm-credit">🎟 ' + esc(tchT(
        'You have ' + ((credit.sessions_total || 0) - (credit.sessions_used || 0)) + ' class(es) left in your pack with this teacher — pick a time below to book the next one.',
        'از پکیجت با این معلم ' + faNum(String((credit.sessions_total || 0) - (credit.sessions_used || 0))) + ' جلسه مونده — پایین یه ساعت انتخاب کن و جلسه‌ی بعد رو رزرو کن.')) + '</div>' : '') +
    '<h2 class="tchm2-bigtitle">' + esc(tchT('Private classes', 'کلاس‌های خصوصی')) + '</h2>' +
    '<div id="tchm-products">' +
    (credit
      ? '<button class="tchm2-prod on" data-prod="package"><span class="tchm2-radio" aria-hidden="true">✓</span><span class="tchm2-prod-main"><b>' + esc(tchT('Next pack session - 50 min', 'جلسه‌ی بعدی پکیج - ۵۰ دقیقه')) + '</b><small>' + esc(tchT('Already paid', 'پرداخت شده')) + '</small></span><span class="tchm2-prod-price">' + esc(tchT('Paid', 'پرداخت شده')) + '</span></button>'
      : CLASS_PRODUCT_ORDER.map(function (k) {
          return '<button class="tchm2-prod' + (tchM.sel.product === k ? ' on' : '') + '" data-prod="' + k + '"><span class="tchm2-radio" aria-hidden="true">✓</span><span class="tchm2-prod-main"><b>' +
            esc(tchProductLabel(k)) + '</b>' +
            (tchPerSessionNote(k, t.id) ? '<small>' + esc(tchPerSessionNote(k, t.id)) + '</small>' : '') + '</span><span class="tchm2-prod-price">' + tchPriceHTML(k, t.id) + '</span></button>';
        }).join('')) +
    '</div>' +
    '<div class="tchm2-sec"><h2>' + esc(tchT('Pick a time', 'ساعت رو انتخاب کن')) + '</h2></div>' +
    '<p class="muted" style="margin-top:0">' + esc(tchT('Times are shown in your timezone.', 'ساعت‌ها به وقت خودت نشون داده می‌شن.')) + '</p>' +
    '<div id="tchm-sched"><div class="empty">…</div></div>' +
    '<div id="tchm-result"></div>' +
    /* Semi-private classes are a separate section AFTER the whole
       private booking flow, with their own heading (27f renders into
       this host only when this teacher has an open group). */
    '<div id="tchm-tgroups" hidden></div>';
  var tchChatBtn = v.querySelector('#tch-chat-btn');
  if (tchChatBtn) tchChatBtn.addEventListener('click', function () {
    location.hash = '#/teacher-chat/' + (t.ref_code || tchTeacherKey(t));
  });
  v.querySelectorAll('[data-prod]').forEach(function (b) {
    b.addEventListener('click', function () {
      tchM.sel.product = b.getAttribute('data-prod');
      tchM.sel.slot = null; tchM.sel.day = null;
      v.querySelectorAll('[data-prod]').forEach(function (x) { x.classList.toggle('on', x === b); });
      tchPaintSched(v, t);
    });
  });
  tchPaintSched(v, t);
  /* This teacher's open semi-private classes, in their own section below
     the private booking flow (src/app/27f-group-classes.js — renders
     nothing when there are none). */
  grpRenderTeacherGroups(v, t);
}
async function tchPaintSched(v, t) {
  var host = v.querySelector('#tchm-sched');
  if (!host) return;
  host.innerHTML = '<div class="empty">…</div>';
  var prod = CLASS_PRODUCTS[tchM.sel.product] || { minutes: 50 };
  /* Funneled (fake) teachers book against the funnel teacher's calendar. */
  var et = tchEffectiveTeacher(t);
  var av = await tchLoadAvail(et.id);
  if (av.err) { host.innerHTML = tchSoonHTML(); return; }
  var taken = await tchLoadTaken(et.id);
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
  /* One grouped list: every day that has open times, with its times right
     under it — a single tap on a time picks day + time together (the old
     two-step day-row/time-row picker was not user-friendly, Alireza
     2026-12-12). */
  var todayK = tchDayKey(new Date().toISOString());
  var tomorrowK = tchDayKey(new Date(Date.now() + 86400000).toISOString());
  function tchDayTitle(k, firstIso) {
    var rel = k === todayK ? tchT('Today', 'امروز') : (k === tomorrowK ? tchT('Tomorrow', 'فردا') : '');
    var lbl = tchDayLabel(firstIso);
    return rel ? (rel + ' · ' + lbl) : lbl;
  }
  function tchBookLabel() {
    if (!tchM.sel.slot) return '📅 ' + tchT('First pick a time above', 'اول یه ساعت انتخاب کن');
    return '📅 ' + tchT('Book this class', 'رزرو این کلاس') + ' — ' + tchWhenLabel(tchM.sel.slot);
  }
  host.innerHTML =
    '<div class="tchm-days2">' + days.map(function (k) {
      return '<div class="tchm-day2' + (tchM.sel.slot && byDay[k].indexOf(tchM.sel.slot) >= 0 ? ' has-on' : '') + '">' +
        '<div class="tchm-day2-h">' + esc(tchDayTitle(k, byDay[k][0])) + '</div>' +
        '<div class="tchm-times">' + byDay[k].map(function (iso) {
          return '<button class="tchm-time' + (tchM.sel.slot === iso ? ' on' : '') + '" data-slot="' + iso + '">' + esc(tchTimeLabel(iso)) + '</button>';
        }).join('') + '</div></div>';
    }).join('') + '</div>' +
    /* Discount code entry (not for package-credit rebooks — those are
       already paid). Validated against the DISPLAY teacher; see the
       discount helpers above tchDoCheckout. */
    (tchM.sel.orderId ? '' :
    '<div class="disc-box" dir="' + (tchFa() ? 'rtl' : 'ltr') + '">' +
      '<div class="disc-row"><input type="text" id="tchm-disc-code" autocomplete="off" placeholder="' + esc(tchT('Discount code', 'کد تخفیف')) + '"' + (tchM.sel.discount ? ' value="' + esc(tchM.sel.discount.code) + '"' : '') + '>' +
      '<button type="button" class="btn btn-ghost" id="tchm-disc-apply">' + esc(tchT('Apply', 'اعمال')) + '</button></div>' +
      '<div class="disc-msg" id="tchm-disc-msg"></div>' +
      '<div class="disc-sum" id="tchm-disc-sum"></div>' +
    '</div>') +
    '<button class="btn btn-orange btn-block tchm2-book" id="tchm-book" style="margin-top:1rem"' + (tchM.sel.slot ? '' : ' disabled') + '>' + esc(tchBookLabel()) + '</button>' +
    '<p class="muted" style="text-align:center;margin-top:.6rem;font-size:.88rem">' +
      esc(tchT('Free cancellation or reschedule up to 48 hours before the class.',
        'تا ۴۸ ساعت قبل از کلاس، لغو یا جابه‌جایی رایگانه.')) + '</p>';
  host.querySelectorAll('[data-slot]').forEach(function (b) {
    b.addEventListener('click', function () {
      tchM.sel.slot = b.getAttribute('data-slot');
      tchM.sel.day = tchDayKey(tchM.sel.slot);
      host.querySelectorAll('[data-slot]').forEach(function (x) { x.classList.toggle('on', x === b); });
      host.querySelectorAll('.tchm-day2').forEach(function (sec) {
        sec.classList.toggle('has-on', !!sec.querySelector('[data-slot].on'));
      });
      var bk = host.querySelector('#tchm-book');
      if (bk) { bk.disabled = false; bk.innerHTML = esc(tchBookLabel()); }
    });
  });
  var bk = host.querySelector('#tchm-book');
  if (bk) bk.addEventListener('click', function () { tchDoCheckout(v, t); });
  /* Discount code: paint the applied state (it survives product switches,
     since tchPaintSched re-renders) and wire the Apply button. */
  function tchPaintDisc() {
    var sumEl = host.querySelector('#tchm-disc-sum');
    var msgEl = host.querySelector('#tchm-disc-msg');
    if (!sumEl) return;
    if (tchM.sel.discount) {
      sumEl.innerHTML = tchDiscSummaryHTML(tchAmt(tchM.sel.product, t.id), tchM.sel.discount);
      if (msgEl) {
        msgEl.className = 'disc-msg ok';
        msgEl.textContent = '✅ ' + tchT('Discount code applied: ' + tchM.sel.discount.percent + '% off',
          'کد تخفیف اعمال شد: ' + faNum(String(tchM.sel.discount.percent)) + '٪ تخفیف');
      }
    } else { sumEl.innerHTML = ''; }
  }
  var dApply = host.querySelector('#tchm-disc-apply');
  if (dApply) dApply.addEventListener('click', async function () {
    var inp = host.querySelector('#tchm-disc-code');
    var msgEl = host.querySelector('#tchm-disc-msg');
    var code = inp ? (inp.value || '').trim() : '';
    if (!code) return;
    dApply.disabled = true;
    if (msgEl) { msgEl.className = 'disc-msg'; msgEl.textContent = tchT('Checking…', 'در حال بررسی…'); }
    var pct = await tchDiscountValidate(t.id, code);
    dApply.disabled = false;
    if (pct) {
      tchM.sel.discount = { code: code, percent: pct };
      tchPaintDisc();
    } else {
      tchM.sel.discount = null;
      tchPaintDisc();
      if (msgEl) { msgEl.className = 'disc-msg err'; msgEl.textContent = tchT('This discount code is not valid.', 'این کد تخفیف معتبر نیست.'); }
    }
  });
  tchPaintDisc();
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
/* Google Meet (2026-12-19): ask the server to create ('ensure') or end
   ('cancel') the meeting space for a booking. Fire-and-forget — the
   endpoint stays dark (503) until the Workspace secrets land, and the
   /api/meet-sync watcher backfills any booking whose link is missing,
   so a failed call here loses nothing. */
async function tchMeetSync(bookingId, action) {
  if (!bookingId || !sb || !state.user) return;
  try {
    var sess = await sb.auth.getSession();
    var tok = (sess && sess.data && sess.data.session && sess.data.session.access_token) || '';
    if (!tok) return;
    await fetch('/api/meet-booking', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ booking_id: bookingId, action: action || 'ensure' })
    });
  } catch (e) {}
}
/* ---------------- discount codes (Alireza, 2026-12-24) ----------------
   Percent codes per teacher, created by the admin in the portal
   (class_discount_codes + validate/redeem RPCs — class-discount-codes.sql,
   run by Alireza). Until that SQL runs the RPCs do not exist: validation
   reports every code as not valid and checkout is completely unaffected.
   Flow: the learner applies a code -> validate_discount_code (read-only,
   burns nothing) -> the discount is priced into the order row at insert
   -> right after the insert, redeem_discount_code atomically re-checks
   the code and counts the use. If redeem refuses, it restores the order
   to full price itself and checkout aborts before any payment step.
   Codes are validated/redeemed against the DISPLAY teacher (the card
   that was booked — the funnel/fake teachers included); the order
   itself belongs to the funnel teacher, exactly as before. */
async function tchDiscountValidate(teacherId, code) {
  if (!sb || !teacherId || !code) return null;
  try {
    var r = await sb.rpc('validate_discount_code', { p_teacher_id: teacherId, p_code: code });
    if (r.error || r.data == null) return null;
    var pct = parseInt(r.data, 10);
    return (pct >= 1 && pct <= 100) ? pct : null;
  } catch (e) { return null; }
}
async function tchDiscountRedeem(orderId, teacherId, code) {
  try {
    var r = await sb.rpc('redeem_discount_code', { p_order_id: orderId, p_teacher_id: teacherId, p_code: code });
    if (r.error || !r.data) return { ok: false, rpcError: true };
    return { ok: !!r.data.ok, rpcError: false };
  } catch (e) { return { ok: false, rpcError: true }; }
}
/* Fallback restore — only for the (practically impossible) case where
   validation succeeded but redeem is unreachable: put the order back to
   full price from the client before checkout aborts. */
async function tchDiscountUndo(order) {
  try {
    await sb.from('class_orders').update({
      amount: (order.amount || 0) + (order.discount_amount || 0),
      discount_code: null, discount_percent: null, discount_amount: null
    }).eq('id', order.id);
  } catch (e) {}
}
/* Zero-total orders (a 100% code — discount-codes-100.sql): nothing to
   charge, so no Stripe session and no "message Support to pay". The
   checkout function recognises a pending order whose amount is 0 and
   activates it server-side exactly like the Stripe webhook does (order
   -> paid, its bookings -> booked), returning { free: true, url }. Used
   by the private checkout here and the group buy in 27f-group-classes.js. */
async function tchFreeActivate(orderId) {
  try {
    var sess = await sb.auth.getSession();
    var tok = (sess && sess.data && sess.data.session && sess.data.session.access_token) || '';
    var r = await fetch('/api/stripe-class-checkout', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_id: orderId })
    });
    var d = await r.json().catch(function () { return {}; });
    return { ok: !!(r.ok && d.free), url: d.url || '' };
  } catch (e) { return { ok: false, url: '' }; }
}
/* Split a {irr, cad} price pair by a percent code. */
function tchDiscSplit(pair, percent) {
  var oi = Math.round((pair.irr || 0) * percent / 100);
  var oc = Math.round((pair.cad || 0) * percent / 100);
  return { off: { irr: oi, cad: oc }, fin: { irr: (pair.irr || 0) - oi, cad: (pair.cad || 0) - oc } };
}
/* The charged amount + the discount amount, in the order's currency. */
function tchDiscOrderAmounts(pair, percent) {
  var s = tchDiscSplit(pair, percent);
  return tchIran()
    ? { amount: s.fin.irr, discount_amount: s.off.irr }
    : { amount: s.fin.cad, discount_amount: s.off.cad };
}
/* Original / discount / final lines, in the learner's currency. */
function tchDiscSummaryHTML(pair, disc) {
  if (!disc) return '';
  var s = tchDiscSplit(pair, disc.percent);
  function row(label, p, cls) {
    return '<div class="disc-sum-row' + (cls ? ' ' + cls : '') + '"><span>' + esc(label) + '</span><b><bdi>' + esc(grpFmtMoney(p.irr, p.cad)) + '</bdi></b></div>';
  }
  return row(tchT('Price', 'قیمت'), pair, '') +
    row(tchT('Discount (' + disc.percent + '% off)', 'تخفیف (' + faNum(String(disc.percent)) + '٪)'), s.off, 'off') +
    row(tchT('Total to pay', 'مبلغ قابل پرداخت'), s.fin, 'fin');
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
  /* Funnel: the order + booking belong to the funnel teacher (Mehrad for
     the fake/AI teachers); the CHARGED amount stays the price shown on
     the card the learner tapped — tchAmt(..., t.id) below. */
  var et = tchEffectiveTeacher(t);
  try {
    /* Package credit: book directly against the paid order. */
    if (sel.orderId) {
      var chk = await sb.from('class_orders').select('sessions_used,sessions_total,status').eq('id', sel.orderId).single();
      if (chk.error || !chk.data || chk.data.status !== 'paid' || (chk.data.sessions_used || 0) >= (chk.data.sessions_total || 0)) {
        throw new Error('credit');
      }
      var ins = await sb.from('bookings').insert({
        order_id: sel.orderId, teacher_id: et.id, learner_id: state.user.id,
        starts_at: sel.slot, duration_min: 50, kind: 'package', status: 'booked'
      }).select('id').single();
      if (ins.error) throw ins.error;
      await tchBumpSessions(sel.orderId, +1);
      tchMeetSync(ins.data && ins.data.id, 'ensure');
      trackEvent('class_booking_created', { product: 'package', method: 'credit' });
      tchResultHTML(v, '<div class="card tchm-ok">✅ ' + esc(tchT('Booked! Your class is on ', 'رزرو شد! کلاست ')) +
        '<b>' + esc(tchWhenLabel(sel.slot)) + '</b>' +
        esc(tchT('. The meeting link will appear in My classes before the session.', ' ـه. لینک جلسه قبل از شروع توی «کلاس‌های من» میاد.')) +
        '<br><a class="btn btn-orange btn-block" href="#/my-classes" style="margin-top:.8rem">' + esc(tchT('My classes', 'کلاس‌های من')) + '</a></div>');
      return;
    }
    var prod = CLASS_PRODUCTS[sel.product];
    var iran = tchIran();
    /* Discount: priced off the DISPLAY teacher's price (t.id), like the
       amount always was; the order's teacher stays the funnel teacher. */
    var fullPair = tchAmt(sel.product, t.id);
    var disc = sel.discount || null;
    var amounts = disc ? tchDiscOrderAmounts(fullPair, disc.percent)
      : { amount: iran ? fullPair.irr : fullPair.cad, discount_amount: 0 };
    var orderRow = {
      learner_id: state.user.id, teacher_id: et.id, product: sel.product,
      amount: amounts.amount, currency: iran ? 'IRR' : 'CAD',
      method: iran ? 'manual' : 'stripe', status: 'pending',
      sessions_total: prod.sessions, sessions_used: 1
    };
    if (disc) {
      orderRow.discount_code = disc.code;
      orderRow.discount_percent = disc.percent;
      orderRow.discount_amount = amounts.discount_amount;
    }
    var orderIns = await sb.from('class_orders').insert(orderRow).select().single();
    if (orderIns.error || !orderIns.data) throw orderIns.error || new Error('order');
    var order = orderIns.data;
    /* Redeem the code now that the order exists: a refusal has already
       restored the order to full price, and checkout stops here — before
       the booking insert and before any payment step. */
    if (disc) {
      var rd = await tchDiscountRedeem(order.id, t.id, disc.code);
      if (!rd.ok) {
        if (rd.rpcError) await tchDiscountUndo(order);
        sel.discount = null;
        await tchPaintSched(v, t);
        tchResultHTML(v, '<div class="form-error">' + esc(tchT('This discount code can no longer be used. Please try again.', 'این کد تخفیف دیگه قابل استفاده نیست. دوباره تلاش کن.')) + '</div>');
        return;
      }
    }
    var kind = sel.product === 'trial' ? 'trial' : (prod.sessions > 1 ? 'package' : 'single');
    var bIns = await sb.from('bookings').insert({
      order_id: order.id, teacher_id: et.id, learner_id: state.user.id,
      starts_at: sel.slot, duration_min: prod.minutes, kind: kind, status: 'pending_payment'
    });
    if (bIns.error) throw bIns.error;
    trackEvent('class_order_created', { product: sel.product, method: iran ? 'manual' : 'stripe' });
    /* 100% code: the total is 0 — activate the order as a free booking
       instead of asking for a payment that does not exist. On failure we
       fall through to the normal branches (the order stays pending and
       can be finished from My classes). */
    if (!(amounts.amount > 0)) {
      var fa = await tchFreeActivate(order.id);
      if (fa.ok) {
        trackEvent('class_free_order', { product: sel.product });
        tchResultHTML(v, '<div class="card tchm-ok">✅ ' + esc(tchT('Booked! Your class is on ', 'رزرو شد! کلاست ')) +
          '<b>' + esc(tchWhenLabel(sel.slot)) + '</b>' +
          esc(tchT('. The meeting link will appear in My classes before the session.', ' ـه. لینک جلسه قبل از شروع توی «کلاس‌های من» میاد.')) +
          '<br><a class="btn btn-orange btn-block" href="#/my-classes" style="margin-top:.8rem">' + esc(tchT('My classes', 'کلاس‌های من')) + '</a></div>');
        return;
      }
    }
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
  /* Session transcripts (Google Meet, 2026-12-19): the server watcher
     stores the finished class transcript in class_session_transcripts.
     Feature-detected — until google-meet-classes.sql runs, the query
     errors and past classes render exactly as before. */
  var transcripts = {};
  try {
    var pastIds = bookings.filter(function (b) { return new Date(b.starts_at).getTime() < now; })
      .map(function (b) { return b.id; });
    if (pastIds.length) {
      var trRes = await sb.from('class_session_transcripts').select('booking_id,transcript')
        .in('booking_id', pastIds);
      if (!trRes.error && trRes.data) trRes.data.forEach(function (r) {
        if (r.transcript) transcripts[r.booking_id] = r.transcript;
      });
    }
  } catch (e) {}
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
      (transcripts[b.id] ? '<button class="btn btn-ghost btn-block" data-tchm-transcript="' + esc(b.id) + '" style="margin-top:.5rem">' + esc(tchT('Session transcript', 'متن جلسه')) + '</button>' +
        '<div class="tchm-transcript" id="tchm-tr-' + esc(b.id) + '" hidden style="margin-top:.5rem;white-space:pre-wrap;text-align:start;max-height:300px;overflow:auto;font-size:.9rem;line-height:1.7">' + esc(transcripts[b.id]) + '</div>' : '') +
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
  html += '<div id="tchm-mygroups"></div>';
  host.innerHTML = html;
  /* Group classes section (src/app/27f-group-classes.js) — renders only
     when the learner actually has group seats. */
  try { await grpPaintMyGroups(v); } catch (e) {}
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
  host.querySelectorAll('[data-tchm-transcript]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var box = host.querySelector('#tchm-tr-' + btn.getAttribute('data-tchm-transcript'));
      if (box) box.hidden = !box.hidden;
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
        tchMeetSync(id, 'cancel');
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

/* ---------------- global class promo bar (#class-promo in index.html) ----------------
   Always visible while signed in (Alireza 2026-12-12: no dismiss button —
   the bar must always be there so learners see it). Copy is benefit text
   with NO price (Alireza 2026-12-12: a number is not attractive up here).
   Painted from show() in 06-router-chrome.js.
   CONTEXT-AWARE COPY (Alireza 2026-12-18): the line follows what the learner
   just did, and the button invites a try (the 15-min trial session) instead
   of a commitment. Variants, first match wins:
     'done'    — today's lesson is done (words + quiz) and the learner is on
                 Home or the lesson
     'streak'  — an unbroken run of 3+ study days (shows the real number)
     'done'    — today's lesson is done (any other view)
     'default' — invite to a trial session
   No discount or refund is promised: none exists yet. */
var CP_MIN_STREAK = 3;
/* Unbroken run of streak days (words + quiz) ending today, or yesterday when
   today is not done yet. Uses the device's lesson progress (synced across
   devices via user_kv) and the local streak record, whichever is longer, so
   a consumed streak freeze still counts. 0 when the run is broken. */
function cpStreakDays() {
  var dates = {};
  try { dates = getStreakDayDates() || {}; } catch (e) {}
  var d = new Date();
  if (!dates[fmtDate(d)]) d.setDate(d.getDate() - 1);
  var run = 0;
  while (dates[fmtDate(d)] && run < 3650) { run++; d.setDate(d.getDate() - 1); }
  try {
    var s = getStreakLocal() || {};
    var y = new Date(); y.setDate(y.getDate() - 1);
    if (s.last_streak_date === todayStr() || s.last_streak_date === fmtDate(y)) {
      run = Math.max(run, s.current_streak || 0);
    }
  } catch (e) {}
  return run;
}
function cpTodayDone() {
  try { var p = getDayProgress(todayStr()); return !!(p && p.words && p.quiz); }
  catch (e) { return false; }
}
function classPromoCopy() {
  var done = cpTodayDone();
  var streak = cpStreakDays();
  var view = (state && state.view) || '';
  var mins = (CLASS_PRODUCTS.trial && CLASS_PRODUCTS.trial.minutes) || 15;
  var faMins = faNum(String(mins));
  var variant = 'default';
  if (done && (view === 'home' || view === 'lesson')) variant = 'done';
  else if (streak >= CP_MIN_STREAK) variant = 'streak';
  else if (done) variant = 'done';
  var txt;
  if (variant === 'done') {
    txt = tchT("Today's lesson done! Now speak out loud with a real teacher for " + mins + ' minutes',
      'امروزو خوندی 👏 حالا ' + faMins + ' دقیقه با یه معلم واقعی بلند حرف بزن');
  } else if (variant === 'streak') {
    txt = tchT(streak + ' days in a row! Time to actually speak with a real teacher',
      faNum(String(streak)) + ' روزه پشت هم داری می‌خونی. وقتشه یه بار واقعی حرف بزنی');
  } else {
    txt = tchT('A ' + mins + '-minute session with a real teacher — see if it helps you',
      'یه جلسه‌ی ' + faMins + ' دقیقه‌ای با یه معلم واقعی؛ ببین به کارت میاد یا نه');
  }
  return { variant: variant, txt: txt, streak: streak };
}
/* One-time motion on the bar (Alireza 2026-12-18): the button shines once
   on the first paint of a visit (per browser tab session), and the bar
   bounces once when its message changes (e.g. right after today's lesson is
   finished). CSS in css/main.css (.cp-shine / .cp-bump) turns both off for
   prefers-reduced-motion. */
var cpLastKey = null;
function classPromoMotion(bar, c) {
  try {
    var cta = bar.querySelector('.cp-cta');
    var seen = false;
    try { seen = sessionStorage.getItem('cp_shine_seen') === '1'; } catch (e) {}
    if (cta && !seen) {
      cta.classList.add('cp-shine');
      try { sessionStorage.setItem('cp_shine_seen', '1'); } catch (e) {}
    }
    var key = c.variant + '|' + (c.variant === 'streak' ? c.streak : '');
    if (cpLastKey !== null && cpLastKey !== key) {
      bar.classList.remove('cp-bump');
      void bar.offsetWidth;  /* restart the animation */
      bar.classList.add('cp-bump');
      bar.addEventListener('animationend', function done(e) {
        if (e.target !== bar) return;
        bar.classList.remove('cp-bump');
        bar.removeEventListener('animationend', done);
      });
    }
    cpLastKey = key;
  } catch (e) {}
}
function classPromoSync() {
  classPromoPaint();
}
function classPromoPaint() {
  var bar = document.getElementById('class-promo');
  if (!bar) return;
  var show = false;
  try { show = !!(state && state.user); } catch (e) { show = false; }
  var hdr = document.getElementById('app-header');
  if (show && hdr && hdr.classList.contains('hidden')) show = false;
  if (!show) { bar.classList.add('hidden'); return; }
  var fa = tchFa();
  var c = classPromoCopy();
  bar.setAttribute('dir', fa ? 'rtl' : 'ltr');
  bar.dataset.variant = c.variant;
  bar.innerHTML = '<span class="cp-ico" aria-hidden="true">🎓</span>' +
    '<span class="cp-txt">' + esc(c.txt) + '</span>' +
    '<span class="cp-cta">' + esc(tchT('Try a session', 'یه جلسه امتحان کن')) + (fa ? ' ‹' : ' ›') + '</span>';
  bar.classList.remove('hidden');
  classPromoMotion(bar, c);
  if (!bar.dataset.wired) {
    bar.dataset.wired = '1';
    bar.addEventListener('click', function () {
      try { trackEvent('class_promo_tap', { variant: bar.dataset.variant || '' }); } catch (e) {}
    });
  }
}


/* ---------------- #/teacher-chat/<ref> REAL teacher chat ----------------
   (Alireza, 2026-12-18 — replaces the AI persona chat of 2026-12-17; the
   DeepSeek function functions/api/teacher-chat.js was deleted with this
   change.) The learner messages the ACTUAL teacher: rows live in
   teacher_chat_messages (teacher-chat-real.sql, run by Alireza) and the
   teacher reads and replies from the portal's Student Chats section
   (src/staff/27-teacher-chats.js), with text or a voice message. No AI,
   no artificial delay, no typing indicator. History is server-side, so
   it survives device changes. The seeded greeting below is a LOCAL
   pseudo-message only — it is never inserted into the DB.
   Pre-SQL fallback: if the table does not exist yet, the view shows a
   friendly "being activated" notice and sending is disabled — it NEVER
   falls back to the old AI.
   Layout: the 6ce5c9d frame — .tcc-wrap is a flex column whose height
   tccFit() clamps to the tab bar's top edge / the visual viewport's
   bottom edge, so only .tcc-msgs scrolls and the input row never moves. */
function tccGreeting(t) {
  if (t.ref_code === 'hamid-mollazadeh') return tchT(
    "Hi 👋 I'm Hamid. How can I help you? I might reply a bit late sometimes — wait for my reply.",
    'سلام 👋 من حمیدم. چجوری می‌تونم کمکت کنم؟ ممکنه بعضی وقتا با تأخیر جواب بدم، منتظر جوابم باش.');
  return tchT(
    "Hi 👋 I'm Mehrad. How can I help you? I might reply a bit late sometimes — wait for my reply.",
    'سلام 👋 من مهرادم. چجوری می‌تونم کمکت کنم؟ ممکنه بعضی وقتا با تأخیر جواب بدم، منتظر جوابم باش.');
}
function tccTableMissing(err) {
  if (!err) return false;
  if (err.code === 'PGRST205') return true;
  var msg = String(err.message || '');
  return msg.indexOf('teacher_chat_messages') >= 0 &&
    (msg.indexOf('schema cache') >= 0 || msg.indexOf('does not exist') >= 0);
}
function tccFmtSecs(s) {
  s = Math.max(0, Math.round(+s || 0));
  return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
}
/* One shared Audio element for teacher voice messages: starting a bubble
   pauses whatever else was playing (same spirit as shadowing/podcast). */
var tccAudio = null, tccAudioBtn = null;
function tccVoiceResetBtn() {
  if (tccAudioBtn) {
    tccAudioBtn.textContent = '▶';
    var f = tccAudioBtn.parentElement && tccAudioBtn.parentElement.querySelector('.tcc-vfill');
    if (f) f.style.width = '0%';
    tccAudioBtn = null;
  }
}
function tccStopVoice() {
  if (tccAudio) { try { tccAudio.pause(); } catch (e) {} }
  tccVoiceResetBtn();
}
function tccVoiceToggle(btn) {
  var url = btn.getAttribute('data-tcc-voice');
  if (!url) return;
  if (tccAudio && tccAudioBtn === btn) {
    if (!tccAudio.paused) { tccStopVoice(); return; }
    tccAudio.play().catch(function () {});
    btn.textContent = '⏸';
    return;
  }
  tccStopVoice();
  tccAudio = new Audio(url);
  tccAudioBtn = btn;
  btn.textContent = '⏸';
  var bub = btn.parentElement;
  var fill = bub ? bub.querySelector('.tcc-vfill') : null;
  var dur = bub ? bub.querySelector('.tcc-vdur') : null;
  var knownSecs = +(btn.getAttribute('data-secs') || 0);
  tccAudio.addEventListener('loadedmetadata', function () {
    if (dur && isFinite(tccAudio.duration) && tccAudio.duration > 0) {
      dur.textContent = tccFmtSecs(knownSecs || tccAudio.duration);
    }
  });
  tccAudio.addEventListener('timeupdate', function () {
    if (fill && isFinite(tccAudio.duration) && tccAudio.duration > 0) {
      fill.style.width = Math.min(100, (tccAudio.currentTime / tccAudio.duration) * 100) + '%';
    }
  });
  tccAudio.addEventListener('ended', function () { tccVoiceResetBtn(); });
  tccAudio.play().catch(function () { tccVoiceResetBtn(); });
}
function tccRowHTML(m) {
  var mine = m.sender === 'learner';
  if (m.kind === 'voice') {
    return '<div class="tcc-row' + (mine ? ' me' : '') + '"><div class="tcc-bub ' + (mine ? 'me' : 'tch') + ' tcc-voice">' +
      '<button type="button" class="tcc-vplay" data-tcc-voice="' + esc(m.audio_url || '') + '" data-secs="' + (+m.audio_secs || 0) + '" aria-label="Voice message">▶</button>' +
      '<span class="tcc-vtrack"><span class="tcc-vfill"></span></span>' +
      '<span class="tcc-vdur">' + (m.audio_secs ? tccFmtSecs(m.audio_secs) : '--:--') + '</span>' +
      '</div></div>';
  }
  return '<div class="tcc-row' + (mine ? ' me' : '') + '"><div class="tcc-bub ' + (mine ? 'me' : 'tch') + '" dir="auto">' +
    esc(m.body || '').replace(/\n/g, '<br>') + '</div></div>';
}
function tccGreetingRowHTML(t) {
  return '<div class="tcc-row"><div class="tcc-bub tch" dir="auto">' +
    esc(tccGreeting(t)).replace(/\n/g, '<br>') + '</div></div>';
}
async function renderTeacherChat(v, key) {
  v.innerHTML = '<div class="empty">…</div>';
  var list = await tchLoadTeachers();
  var t = tchFindTeacher(key);
  if (!t) {
    v.innerHTML = '<a class="tchm2-back" href="#/teachers">‹ ' + esc(tchT('All teachers', 'همه‌ی معلم‌ها')) + '</a>' +
      '<div class="empty" style="margin-top:2rem">' + esc(tchT('Teacher not found.', 'این معلم پیدا نشد.')) + '</div>';
    return;
  }
  var tkey = t.ref_code || tchTeacherKey(t);
  trackEvent('teacher_chat_open', { teacher: tkey });
  var me = state.user && state.user.id;
  var sub = t.experience_years ? tchT(String(t.experience_years) + ' years of teaching', String(t.experience_years) + ' سال سابقه تدریس') : '';
  v.innerHTML =
    '<div class="tcc-wrap">' +
    '<a class="tchm2-back" href="#/teachers">‹ ' + esc(tchT('All teachers', 'همه‌ی معلم‌ها')) + '</a>' +
    '<div class="tcc-head">' + tchPhotoHTML(t, 'tcc-ava') +
      '<div class="tcc-head-info"><b>' + esc(t.display_name || '') + '</b>' +
      (sub ? '<span class="muted">' + esc(sub) + '</span>' : '') + '</div></div>' +
    '<div class="tcc-note">' + esc(tchT('The teacher sees your message and replies himself — usually within a few hours.', 'معلم پیامت رو می‌بینه و خودش جواب می‌ده؛ معمولاً ظرف چند ساعت.')) + '</div>' +
    '<div class="tcc-msgs" id="tcc-msgs"></div>' +
    '<div class="tcc-notice" id="tcc-notice" hidden></div>' +
    '<div class="tcc-inputrow">' +
      '<input id="tcc-input" type="text" dir="auto" autocomplete="off" maxlength="800" placeholder="' + esc(tchT('Write a message…', 'پیام بنویس…')) + '">' +
      '<button class="btn btn-orange" id="tcc-send">' + esc(tchT('Send', 'ارسال')) + '</button>' +
    '</div></div>';
  var msgsEl = v.querySelector('#tcc-msgs');
  var input = v.querySelector('#tcc-input');
  var sendBtn = v.querySelector('#tcc-send');
  var notice = v.querySelector('#tcc-notice');
  var msgs = [];
  var seenIds = {};
  var notReady = false;

  function paint() {
    var nearBottom = msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 140;
    msgsEl.innerHTML = (msgs.length ? '' : tccGreetingRowHTML(t)) + msgs.map(tccRowHTML).join('');
    if (nearBottom) msgsEl.scrollTop = msgsEl.scrollHeight;
  }
  paint();
  msgsEl.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-tcc-voice]') : null;
    if (btn) tccVoiceToggle(btn);
  });

  function setNotReady() {
    if (notReady) return;
    notReady = true;
    if (notice) {
      notice.hidden = false;
      notice.textContent = tchT('Chat with the teacher is being activated — you\'ll be able to message the teacher directly very soon.', 'چت با استاد در حال فعال‌سازیه؛ به‌زودی می‌تونی مستقیم به معلم پیام بدی.');
    }
    if (input) input.disabled = true;
    if (sendBtn) sendBtn.disabled = true;
  }
  async function markRead() {
    try {
      await sb.from('teacher_chat_messages').update({ read_at: new Date().toISOString() })
        .eq('learner_id', me).eq('teacher_id', t.id).eq('sender', 'teacher').is('read_at', null);
    } catch (e) {}
  }
  async function load(initial) {
    if (!sb || !me || !t.id) { setNotReady(); return; }
    var r;
    try {
      r = await sb.from('teacher_chat_messages')
        .select('id,learner_id,teacher_id,sender,kind,body,audio_url,audio_secs,read_at,created_at')
        .eq('learner_id', me).eq('teacher_id', t.id)
        .order('created_at', { ascending: true }).limit(500);
      if (r.error) throw r.error;
    } catch (e) {
      if (tccTableMissing(e)) setNotReady();
      return;
    }
    var added = false, unreadTeacher = false;
    (r.data || []).forEach(function (row) {
      if (seenIds[row.id]) return;
      seenIds[row.id] = 1;
      msgs.push(row);
      added = true;
      if (row.sender === 'teacher' && !row.read_at) unreadTeacher = true;
    });
    if (initial || added) paint();
    if (unreadTeacher) markRead();
  }

  /* Fixed layout (Alireza, 2026-12-17; reworked 2026-12-18, commit
     6ce5c9d): the wrap is a flex column whose height ends EXACTLY at the
     bottom tab bar's top edge, so only .tcc-msgs scrolls and the input
     row never moves when messages arrive (body scroll is locked by the
     body.tchat-open rule in css/main.css). tccFit() re-runs on every
     signal that can move the chrome — rAF, delayed retries, resize,
     visualViewport resize/scroll (Android keyboard), input focus/blur —
     and once a second while the view is open; the height is always
     recomputed as (bottom limit − current wrap top), so the wrap's
     bottom is clamped to the tab bar's top edge and can never slide
     under it. While the keyboard is open the tab bar sits behind the
     keyboard, so the limit becomes the visual viewport's bottom edge. */
  var wrap = v.querySelector('.tcc-wrap');
  function tccBottomLimit() {
    var vv = window.visualViewport;
    if (window.innerWidth >= 1024) return vv ? (vv.offsetTop + vv.height) : window.innerHeight;
    if (vv && vv.height < window.innerHeight - 80) return vv.offsetTop + vv.height;
    var tab = document.querySelector('.tabbar');
    if (tab) { var tr = tab.getBoundingClientRect(); if (tr.height) return tr.top; }
    return vv ? (vv.offsetTop + vv.height) : window.innerHeight;
  }
  function tccFit() {
    if (!wrap || !document.contains(wrap)) return;
    var top = wrap.getBoundingClientRect().top;
    wrap.style.height = Math.max(200, tccBottomLimit() - top) + 'px';
  }
  tccFit();
  if (window.requestAnimationFrame) requestAnimationFrame(tccFit);
  setTimeout(tccFit, 150);
  setTimeout(tccFit, 450);
  setTimeout(tccFit, 1000);
  setTimeout(tccFit, 2000);
  window.addEventListener('resize', tccFit);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', tccFit);
    window.visualViewport.addEventListener('scroll', tccFit);
  }
  if (input) {
    input.addEventListener('focus', function () { setTimeout(tccFit, 60); setTimeout(tccFit, 300); });
    input.addEventListener('blur', function () { setTimeout(tccFit, 60); });
  }
  function tccCleanup() {
    clearInterval(tccFitTimer);
    clearInterval(pollTimer);
    tccStopVoice();
    window.removeEventListener('resize', tccFit);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', tccFit);
      window.visualViewport.removeEventListener('scroll', tccFit);
    }
  }
  var tccFitTimer = setInterval(function () {
    if (!wrap || !document.contains(wrap)) { tccCleanup(); return; }
    tccFit();
  }, 1000);

  /* Sending is a straight insert — the real teacher answers from the
     portal. No AI call, no delay, no typing indicator. */
  async function send() {
    if (notReady) return;
    var text = ((input && input.value) || '').trim();
    if (!text) return;
    input.value = '';
    try {
      var r = await sb.from('teacher_chat_messages').insert({
        learner_id: me, teacher_id: t.id, sender: 'learner', kind: 'text', body: text
      }).select('id,learner_id,teacher_id,sender,kind,body,audio_url,audio_secs,read_at,created_at').single();
      if (r.error) throw r.error;
      var row = r.data;
      if (row && !seenIds[row.id]) { seenIds[row.id] = 1; msgs.push(row); paint(); }
      trackEvent('teacher_chat_msg', { teacher: tkey });
    } catch (e) {
      if (tccTableMissing(e)) setNotReady();
      else if (input) input.value = text; /* hand the text back on a plain failure */
    }
    if (input) input.focus();
  }
  if (sendBtn) sendBtn.addEventListener('click', send);
  if (input) input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); send(); }
  });

  load(true);
  /* Poll for the teacher's replies while the view is open. */
  var pollTimer = setInterval(function () {
    if (!msgsEl || !document.contains(msgsEl)) { tccCleanup(); return; }
    load(false);
  }, 20000);
}
