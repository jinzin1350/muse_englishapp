/* Semi-private GROUP classes (2-4 learners) — learner side (2026-12-22,
   plan v2). Teachers open a group (level BAND + topic + weekly schedule);
   learners buy a SEAT (1-4 per buyer, extra seats are guest seats claimed
   by link). Groups form at 2 paid seats (checked 48h before session 1 by
   ~/workspace/bin/group-classes-worker.py); session rows are bookings with
   group_id set / learner_id null / kind 'group' / 60 min, so the existing
   Meet backfill + transcript watcher cover them unchanged.
   Tables: group_classes / group_seats / group_waitlist (group-classes.sql,
   run by Alireza) + group price columns on class_pricing(_teacher).
   Companion patch (group-classes-app-patch.sql): class_orders product
   check for group_* products, claim_group_seat() + group_seat_counts()
   RPCs, bookings/transcripts read for group members. Every query here
   degrades gracefully until that patch runs.
   Copy follows the marketplace pattern in 28-teachers.js (bilingual inline
   via tchT). Styles: .grp-* in css/main.css. */

var GRP_BANDS = {
  a1a2: { levels: ['a1', 'a2'], label: 'A1–A2' },
  b1b2: { levels: ['b1', 'b2'], label: 'B1–B2' },
  c1c2: { levels: ['c1', 'c2'], label: 'C1–C2' }
};
var GRP_TOPICS = {
  conversation:   { en: 'Conversation', fa: 'مکالمه' },
  canada_life:    { en: 'Life & work in Canada', fa: 'زندگی و کار در کانادا' },
  ielts_speaking: { en: 'IELTS Speaking', fa: 'اسپیکینگ آیلتس' }
};
var GRP_PRODUCT_BY_SESSIONS = { 1: 'group_single', 4: 'group_pack4', 8: 'group_pack8' };
var GRP_SESSIONS_BY_PRODUCT = { group_single: 1, group_pack4: 4, group_pack8: 8 };
/* Fallbacks = the seeded class_pricing values (plan v2 §3). CAD = cents. */
var GRP_DEFAULTS = {
  group_single: { irr: 570000, cad: 1100 },
  group_pack4:  { irr: 1900000, cad: 3900 },
  group_pack8:  { irr: 3600000, cad: 6800 }
};
var GRP_WEEKDAYS_FA = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];
var GRP_WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* ---------------- group pricing ----------------
   Resolution per product (Alireza, 2026-12-24): the teacher's own group
   price (set by ADMIN per teacher) -> the global group price ->
   GRP_DEFAULTS. There is NO percentage-of-private fallback any more:
   group seat prices are admin-set, and a teacher's pay for a group hour
   is their fixed stated price regardless of headcount. The staircase
   rule (a bigger pack never costs more per session than a smaller one)
   is still clamped here as a safety net. */
var grpCfgRow = null, grpTeacherRows = {}, grpPricePromise = null;
function grpLoadPricing() {
  if (grpPricePromise) return grpPricePromise;
  grpPricePromise = (async function () {
    if (!sb) return;
    try {
      var r = await sb.from('class_pricing').select('*').eq('id', 1).maybeSingle();
      if (!r.error && r.data) grpCfgRow = r.data;
    } catch (e) {}
    try {
      var r2 = await sb.from('class_pricing_teacher').select('*');
      if (!r2.error && r2.data) r2.data.forEach(function (row) {
        if (row.teacher_id) grpTeacherRows[row.teacher_id] = row;
      });
    } catch (e) {}
  })();
  return grpPricePromise;
}
function grpClampStairs(t) {
  ['irr', 'cad'].forEach(function (cur) {
    var s = t.group_single[cur], p4 = t.group_pack4[cur], p8 = t.group_pack8[cur];
    if (s > 0 && p4 > s * 4) p4 = s * 4;
    if (p4 > 0 && p8 > (p4 / 4) * 8) p8 = (p4 / 4) * 8;
    t.group_pack4[cur] = Math.round(p4);
    t.group_pack8[cur] = Math.round(p8);
  });
  return t;
}
var grpTripleCache = {};
function grpTriple(teacherId) {
  var cacheKey = teacherId || '_global';
  if (grpTripleCache[cacheKey]) return grpTripleCache[cacheKey];
  var trow = teacherId ? grpTeacherRows[teacherId] : null;
  var out = {};
  Object.keys(GRP_DEFAULTS).forEach(function (prod) {
    var v = null;
    if (trow && trow[prod + '_irr'] != null) {
      v = { irr: +trow[prod + '_irr'] || 0, cad: +trow[prod + '_cad'] || 0 };
    } else if (grpCfgRow && grpCfgRow[prod + '_irr'] != null) {
      v = { irr: +grpCfgRow[prod + '_irr'] || 0, cad: +grpCfgRow[prod + '_cad'] || 0 };
    }
    out[prod] = v || { irr: GRP_DEFAULTS[prod].irr, cad: GRP_DEFAULTS[prod].cad };
  });
  grpTripleCache[cacheKey] = grpClampStairs(out);
  return grpTripleCache[cacheKey];
}
function grpAmt(product, teacherId) { return grpTriple(teacherId)[product]; }
/* Money formatting: byte-for-byte the private marketplace's own helpers
   (tchPriceHTML / tchFmtNum in 28-teachers.js) — Persian digits via
   faNum, thousands via tchFmtNum, "CA$" glued to the amount. Every grp
   price/total goes through here so the two sections can never drift. */
function grpFmtMoney(irr, cad) {
  if (!irr && !cad) return '';
  if (tchIran()) return tchFmtNum(irr) + (tchFa() ? ' تومان' : ' Toman');
  var c = cad / 100;
  var s = (c % 1 === 0) ? String(c) : c.toFixed(2);
  return tchFa() ? ('CA$' + faNum(s)) : ('CA$' + s);
}
function grpPriceHTML(product, teacherId) {
  var p = grpAmt(product, teacherId);
  return grpFmtMoney(p.irr, p.cad);
}
/* Direction for grp text containers: the strings are authored per
   uiLang, so pin the container direction explicitly — Persian copy in an
   LTR-inherited box is what mangled the seat/session lines (the leading
   Persian digit jumped to the end of the line). Latin fragments inside
   Persian sentences (dates, times, CA$ amounts) get <bdi> isolation at
   the call sites. */
function grpDir() { return tchFa() ? 'rtl' : 'ltr'; }
function grpPerSessionNote(product, teacherId) {
  var n = GRP_SESSIONS_BY_PRODUCT[product] || 1;
  if (n < 2) return '';
  var p = grpAmt(product, teacherId);
  var per = tchIran() ? Math.round(p.irr / n) : (p.cad / n / 100);
  var s = tchIran() ? tchFmtNum(per) + (tchFa() ? ' تومان' : ' Toman')
    : 'CA$' + (per % 1 === 0 ? String(per) : per.toFixed(2));
  return tchT(s + ' per session', 'هر جلسه = ' + s);
}
function grpProductLabel(product) {
  switch (product) {
    case 'group_pack4': return tchT('Semi-private pack of 4 sessions', 'پکیج نیمه‌خصوصی ۴ جلسه‌ای');
    case 'group_pack8': return tchT('Semi-private pack of 8 sessions', 'پکیج نیمه‌خصوصی ۸ جلسه‌ای');
    default: return tchT('Semi-private session', 'جلسه‌ی نیمه‌خصوصی');
  }
}
/* What a semi-private class is — plain-language explainer shown at the
   top of the semi-private section and (compact) in the detail view.
   Without it learners could not tell what they were buying (Alireza,
   2026-12-23). Copy is fixed; keep it short. */
function grpExplainerHTML(compact) {
  var items = [
    tchT('Enroll — the class forms once at least 2 people are enrolled.',
      'ثبت‌نام کن؛ کلاس وقتی حداقل ۲ نفر ثبت‌نام کنن تشکیل می‌شه.'),
    tchT('If the class does not form, you get a full refund or credit — your choice.',
      'اگه گروه تشکیل نشه، پولت کامل برمی‌گرده یا کردیت می‌گیری — انتخاب با توئه.'),
    tchT('Sessions are recorded; camera is optional.',
      'جلسه‌ها ضبط می‌شن؛ دوربین اختیاریه.')
  ];
  return '<div class="grp-explain' + (compact ? ' compact' : '') + '" dir="' + grpDir() + '">' +
    '<p class="grp-explain-lead">' + esc(tchT(
      'Semi-private: learn with 2–4 other students and one teacher — more speaking practice, lower price than private.',
      'کلاس نیمه‌خصوصی: با ۲ تا ۴ زبان‌آموز دیگه و یه معلم — هم‌صحبتی بیشتر، قیمت کمتر از کلاس خصوصی.')) + '</p>' +
    '<ul class="grp-explain-list">' + items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
}
function grpTopicLabel(topic) {
  var t = GRP_TOPICS[topic];
  return t ? tchT(t.en, t.fa) : (topic || '');
}
function grpTzLabel(tz) {
  if (tz === 'Asia/Tehran') return tchT('Tehran time', 'گروه ساعت تهران');
  if (tz === 'America/Toronto') return tchT('Toronto time', 'گروه ساعت تورنتو');
  return tchT('Time zone: ' + tz, 'ساعت گروه: ' + tz);
}
function grpDaysLabel(g) {
  var days = (g.schedule && g.schedule.days) || [];
  var names = days.map(function (d) {
    return tchFa() ? (GRP_WEEKDAYS_FA[d] || '') : (GRP_WEEKDAYS_EN[d] || '');
  }).filter(Boolean);
  return names.join(tchFa() ? ' و ' : ' & ');
}
function grpBandMatch(g) {
  var lv = state.user && state.user.level;
  var band = GRP_BANDS[g.level_band];
  return !!(lv && band && band.levels.indexOf(String(lv).toLowerCase()) >= 0);
}
/* Session instants of a group: session 1 is first_session_at; the rest
   follow schedule.days/time in the group's own timezone. */
function grpSessionDates(g) {
  var n = g.sessions_count || 1;
  var first = new Date(g.first_session_at);
  if (isNaN(first.getTime())) return [];
  var out = [first];
  var days = (g.schedule && g.schedule.days) || [];
  var time = (g.schedule && g.schedule.time) || '18:00';
  var tp = time.split(':');
  var hh = +tp[0] || 0, mm = +tp[1] || 0;
  var w = tchWallParts(first, g.tz);
  if (!w || !days.length) return out;
  var cursor = Date.UTC(w.y, w.mo - 1, w.d);
  var guard = 0;
  while (out.length < n && guard++ < 370) {
    cursor += 86400000;
    var cd = new Date(cursor);
    var wd = cd.getUTCDay();
    if (days.indexOf(wd) < 0) continue;
    out.push(new Date(tchWallToUtc(cd.getUTCFullYear(), cd.getUTCMonth() + 1, cd.getUTCDate(), hh, mm, g.tz)));
  }
  return out;
}

/* ---------------- teachers page: group list ---------------- */
var grpCounts = null;   /* {group_id: {held, paid}} from group_seat_counts() */
var grpCountsTried = false;
async function grpLoadCounts() {
  if (grpCountsTried) return grpCounts;
  grpCountsTried = true;
  try {
    var r = await sb.rpc('group_seat_counts');
    if (!r.error && r.data) {
      grpCounts = {};
      r.data.forEach(function (row) {
        grpCounts[row.group_id] = { held: +row.held_count || 0, paid: +row.paid_count || 0 };
      });
    }
  } catch (e) {}
  return grpCounts;
}
function grpSeatsTaken(g) {
  var c = grpCounts && grpCounts[g.id];
  return c ? (c.held + c.paid) : null;   /* null = unknown (patch SQL pending) */
}
function grpSalesOpen(g) {
  if (!g || g.sales_closed) return false;
  if (g.status !== 'open' && g.status !== 'formed') return false;
  return new Date(g.first_session_at).getTime() - Date.now() > 24 * 3600000;
}
async function grpRenderGroups(v) {
  var host = v.querySelector('#tchm-groups');
  if (!host) return;
  /* The semi-private section is a headed section of its own (mirrors the
     private section), with the explainer on top — learners must be able
     to tell what this is before any card (Alireza, 2026-12-23). */
  var head = '<div class="tchm3-sec"><h2>' + esc(tchT('Semi-private classes', 'کلاس‌های نیمه‌خصوصی')) + '</h2></div>' +
    grpExplainerHTML(false);
  host.innerHTML = head + '<div class="empty">…</div>';
  if (!sb) { host.innerHTML = head + tchSoonHTML(); return; }
  await grpLoadPricing();
  var groups = null;
  try {
    var r = await sb.from('group_classes').select('*')
      .in('status', ['open', 'formed', 'running'])
      .gte('first_session_at', new Date(Date.now() - 7 * 86400000).toISOString())
      .order('first_session_at', { ascending: true });
    if (r.error) throw r.error;
    groups = r.data || [];
  } catch (e) { host.innerHTML = head + tchSoonHTML(); return; }
  if (!groups.length) {
    host.innerHTML = head + '<div class="empty">' + esc(tchT(
      'No semi-private classes are open yet — teachers are adding the first ones very soon!',
      'هنوز کلاس نیمه‌خصوصی‌ای باز نشده — معلم‌ها به‌زودی اولین کلاس‌ها رو باز می‌کنن!')) + '</div>';
    return;
  }
  var tMap = {};
  try {
    var ids = [];
    groups.forEach(function (g) { if (ids.indexOf(g.teacher_id) < 0) ids.push(g.teacher_id); });
    if (ids.length) {
      var tr = await sb.from('teachers').select('id,display_name,photo_url,ref_code')
        .in('id', ids);
      if (!tr.error && tr.data) tr.data.forEach(function (t) { tMap[t.id] = t; });
    }
  } catch (e) {}
  host.innerHTML = head + '<div id="tchm-groups-list"></div>';
  await grpPaintGroupCards(v, host.querySelector('#tchm-groups-list'), groups, tMap);
}
/* Paint compact group cards into a host element. Shared by the teachers
   list page and the teacher profile page. A card is only a summary —
   tapping it (or its «دیدن جزئیات و ثبت‌نام» button) opens the detail view
   (grpOpenDetail), which holds the full specs and the buy form. */
async function grpPaintGroupCards(v, host, groups, tMap) {
  await grpLoadCounts();
  /* Which of these groups is the learner already on the waitlist for? */
  var myWait = {};
  if (state.user && !state.user.demo) {
    try {
      var wr = await sb.from('group_waitlist').select('group_id').eq('user_id', state.user.id);
      if (!wr.error && wr.data) wr.data.forEach(function (w) { if (w.group_id) myWait[w.group_id] = 1; });
    } catch (e) {}
  }
  host.innerHTML = groups.map(function (g) { return grpCardHTML(g, tMap[g.teacher_id], myWait); }).join('');
  groups.forEach(function (g) { trackEvent('group_card_view', { group: g.id }); });
  host.querySelectorAll('[data-grp-open]').forEach(function (card) {
    card.addEventListener('click', function () {
      var g = groups.filter(function (x) { return x.id === card.getAttribute('data-grp-open'); })[0];
      if (g) grpOpenDetail(v, g, tMap[g.teacher_id], myWait);
    });
  });
}
/* Teacher detail page (#/teachers/<id>): only THIS teacher's open groups,
   same visibility rule as the list page. The #tchm-tgroups host stays
   hidden and empty when the teacher has no open groups. */
async function grpRenderTeacherGroups(v, t) {
  var host = v.querySelector('#tchm-tgroups');
  if (!host || !t || !t.id || !sb) return;
  await grpLoadPricing();
  var groups = null;
  try {
    var r = await sb.from('group_classes').select('*')
      .eq('teacher_id', t.id)
      .in('status', ['open', 'formed', 'running'])
      .gte('first_session_at', new Date(Date.now() - 7 * 86400000).toISOString())
      .order('first_session_at', { ascending: true });
    if (r.error) throw r.error;
    groups = r.data || [];
  } catch (e) { return; }
  if (!groups.length) return;
  var tMap = {}; tMap[t.id] = t;
  host.innerHTML = '<div class="tchm2-sec"><h2>' + esc(tchT('Semi-private classes', 'کلاس‌های نیمه‌خصوصی')) + '</h2></div>' +
    grpExplainerHTML(true) +
    '<div id="tchm-tgroups-list"></div>';
  host.hidden = false;
  await grpPaintGroupCards(v, host.querySelector('#tchm-tgroups-list'), groups, tMap);
}
function grpSeatsTxt(g, taken) {
  return taken === null
    ? tchT('Class capacity ' + g.capacity,
        'ظرفیت کلاس ' + faNum(String(g.capacity)) + ' نفر')
    : tchT('Class capacity ' + g.capacity + ' · ' + taken + ' enrolled',
        'ظرفیت کلاس ' + faNum(String(g.capacity)) + ' نفر · ' + faNum(String(taken)) + ' نفر ثبت‌نام کرده');
}
/* Full spec list — lives in the detail view only (progressive
   disclosure, Alireza 2026-12-23). Date/time fragments are wrapped in
   <bdi> so a Latin date inside a Persian sentence can never reorder. */
function grpSpecsHTML(g, taken) {
  var first = g.first_session_at;
  var nSess = g.sessions_count || 1;
  return '<div class="grp-specs">' +
    '<div class="grp-spec"><span class="grp-ico">📅</span><span>' + esc(grpDaysLabel(g)) + ' · <bdi>' + esc(tchDayLabel(first)) + '</bdi></span></div>' +
    '<div class="grp-spec"><span class="grp-ico">🕐</span><span><bdi>' + esc(tchTimeLabel(first)) + '</bdi> · ' + esc(grpTzLabel(g.tz)) + '</span></div>' +
    '<div class="grp-spec"><span class="grp-ico">👥</span><span>' + esc(grpSeatsTxt(g, taken)) + '</span></div>' +
    '<div class="grp-spec"><span class="grp-ico">🗓</span><span>' + esc(tchT(
      nSess + (nSess > 1 ? ' sessions' : ' session') + ' · 60 min each',
      faNum(String(nSess)) + ' جلسه · هر جلسه ۶۰ دقیقه')) + '</span></div>' +
    '<div class="grp-spec"><span class="grp-ico">🎥</span><span>' + esc(tchT('Camera optional', 'دوربین اختیاری')) + '</span></div>' +
  '</div>';
}
/* Compact card: a summary only — teacher, topic, band, when, seats,
   price, and one clear way in. Everything else (full specs, session
   dates, explainer, the buy form, the waitlist) is in the detail view. */
function grpCardHTML(g, t, myWait) {
  var product = GRP_PRODUCT_BY_SESSIONS[g.sessions_count] || 'group_single';
  var taken = grpSeatsTaken(g);
  var full = taken !== null && taken >= g.capacity;
  var open = grpSalesOpen(g) && !full;
  var match = grpBandMatch(g);
  var first = g.first_session_at;
  var perNote = grpPerSessionNote(product, g.teacher_id);
  return '<div class="card grp-card grp-compact" data-grp-open="' + esc(g.id) + '" dir="' + grpDir() + '" role="button" tabindex="0">' +
    '<div class="grp-titlerow"><span class="grp-topic">' + esc(grpTopicLabel(g.topic)) + '</span>' +
      '<span class="grp-band">' + esc((GRP_BANDS[g.level_band] || {}).label || '') + '</span>' +
      (match ? '<span class="grp-fit">' + esc(tchT('Fits your level', 'مناسب سطح تو')) + '</span>' : '') +
    '</div>' +
    (t ? '<div class="grp-teacher">' + tchPhotoHTML(tchNormalizeTeacher(t), 'grp-ava') +
      '<span>' + esc(tchT('with ', 'با ')) + '<b>' + esc(t.display_name || '') + '</b></span></div>' : '') +
    '<div class="grp-compact-lines">' +
      '<div class="grp-spec"><span class="grp-ico">📅</span><span>' + esc(grpDaysLabel(g)) + ' · <bdi>' + esc(tchDayLabel(first)) + '</bdi> · <bdi>' + esc(tchTimeLabel(first)) + '</bdi></span></div>' +
      '<div class="grp-spec"><span class="grp-ico">👥</span><span>' + esc(grpSeatsTxt(g, taken)) + '</span></div>' +
    '</div>' +
    '<div class="grp-pricebox"><div class="grp-pricemain"><bdi class="grp-price">' + grpPriceHTML(product, g.teacher_id) + '</bdi>' +
      '<span class="muted">' + esc(tchT('per person', 'برای هر نفر')) + '</span></div>' +
      (perNote ? '<div class="grp-persess muted">' + esc(perNote) + '</div>' : '') +
    '</div>' +
    (open
      ? '<button type="button" class="btn btn-orange btn-block tchm2-book grp-cta">' + esc(tchT('See details & enroll', 'دیدن جزئیات و ثبت‌نام')) + '</button>'
      : (myWait[g.id]
        ? '<div class="grp-waited">🔔 ' + esc(tchT('You are on the list', 'توی لیستی')) + '</div>'
        : '<div class="grp-fullnote muted">' + esc(tchT('Full or closed — open details to join the waitlist', 'ظرفیت تکمیله — جزئیات رو باز کن تا توی لیست انتظار بری')) + '</div>' +
          '<button type="button" class="grp-waitbtn btn-block">' + esc(tchT('See details', 'دیدن جزئیات')) + '</button>')) +
    '</div>';
}
/* Detail view (modal sheet): explainer, the full spec list, every
   session date, the price, and — when sales are open — the same 3-step
   buy form that used to sit inline on the card. The buy box keeps its
   #grp-buy-<id> id; grpOpenBuy/grpPaintBuyForm find it by id. */
function grpOpenDetail(v, g, t, myWait) {
  trackEvent('group_detail_view', { group: g.id });
  var product = GRP_PRODUCT_BY_SESSIONS[g.sessions_count] || 'group_single';
  var taken = grpSeatsTaken(g);
  var full = taken !== null && taken >= g.capacity;
  var open = grpSalesOpen(g) && !full;
  var match = grpBandMatch(g);
  var perNote = grpPerSessionNote(product, g.teacher_id);
  var dates = grpSessionDates(g);
  var datesHTML = dates.length
    ? '<div class="grp-dates"><div class="grp-dates-t">' + esc(tchT('Session dates', 'تاریخ جلسه‌ها')) + '</div>' +
      dates.map(function (d, i) {
        return '<div class="grp-date"><span>' + esc(tchT('Session ', 'جلسه‌ی ')) + grpStepN(i + 1) + '</span><bdi>' + esc(tchWhenLabel(d.toISOString())) + '</bdi></div>';
      }).join('') + '</div>'
    : '';
  var actionHTML = open
    ? '<div class="grp-buybox" id="grp-buy-' + esc(g.id) + '"></div>'
    : (myWait && myWait[g.id]
      ? '<div class="grp-waited">🔔 ' + esc(tchT('You are on the list', 'توی لیستی')) + '</div>'
      : '<button class="grp-waitbtn btn-block" data-grp-wait="' + esc(g.id) + '">' + esc(tchT('Notify me', 'خبرم کن')) + '</button>');
  var ov = showModal('<div class="grp-detail" dir="' + grpDir() + '">' +
    '<button type="button" class="grp-x" id="grp-detail-x" aria-label="✕">✕</button>' +
    '<div class="grp-titlerow"><span class="grp-topic">' + esc(grpTopicLabel(g.topic)) + '</span>' +
      '<span class="grp-band">' + esc((GRP_BANDS[g.level_band] || {}).label || '') + '</span>' +
      (match ? '<span class="grp-fit">' + esc(tchT('Fits your level', 'مناسب سطح تو')) + '</span>' : '') +
    '</div>' +
    (t ? '<div class="grp-teacher">' + tchPhotoHTML(tchNormalizeTeacher(t), 'grp-ava') +
      '<span>' + esc(tchT('with ', 'با ')) + '<b>' + esc(t.display_name || '') + '</b></span></div>' : '') +
    grpExplainerHTML(true) +
    grpSpecsHTML(g, taken) +
    datesHTML +
    '<div class="grp-pricebox"><div class="grp-pricemain"><bdi class="grp-price">' + grpPriceHTML(product, g.teacher_id) + '</bdi>' +
      '<span class="muted">' + esc(tchT('per person', 'برای هر نفر')) + '</span></div>' +
      (perNote ? '<div class="grp-persess muted">' + esc(perNote) + '</div>' : '') +
    '</div>' +
    actionHTML +
    '</div>');
  var x = ov.querySelector('#grp-detail-x');
  if (x) x.addEventListener('click', function () { closeModal(); });
  var wb = ov.querySelector('[data-grp-wait]');
  if (wb) wb.addEventListener('click', function () { grpJoinWaitlist(wb, [g]); });
  if (open) grpOpenBuy(v, g, t);
}
async function grpJoinWaitlist(btn, groups) {
  if (!sb || !state.user || state.user.demo) {
    btn.textContent = tchT('Sign in first', 'اول وارد شو');
    return;
  }
  var g = groups.filter(function (x) { return x.id === btn.getAttribute('data-grp-wait'); })[0];
  if (!g) return;
  btn.disabled = true;
  try {
    var r = await sb.from('group_waitlist').insert({
      group_id: g.id, user_id: state.user.id, teacher_id: g.teacher_id,
      level_band: g.level_band, topic: g.topic
    });
    if (r.error && !/duplicate|unique/i.test(r.error.message || '')) throw r.error;
    trackEvent('group_waitlist_join', { group: g.id });
    btn.outerHTML = '<span class="grp-waited">🔔 ' + esc(tchT('You are on the list', 'توی لیستی')) + '</span>';
  } catch (e) {
    btn.disabled = false;
    btn.textContent = tchT('Failed — try again', 'نشد — دوباره تلاش کن');
  }
}

/* ---------------- enroll (buy) ---------------- */
function grpOpenBuy(v, g, t) {
  /* The buy box lives in the detail modal (appended to <body>), not in
     the page view — look it up by id. */
  var box = document.getElementById('grp-buy-' + g.id);
  if (!box) return;
  if (!sb || !state.user || state.user.demo) {
    box.innerHTML = '<div class="form-error">' + esc(tchT('Sign in with your account to enroll.', 'برای ثبت‌نام با حسابت وارد شو.')) + '</div>';
    return;
  }
  if (!grpBandMatch(g)) {
    var lv = String((state.user && state.user.level) || '').toUpperCase();
    box.innerHTML = '<div class="grp-confirm" dir="' + grpDir() + '"><p>' + esc(tchT(
      'Your level is ' + lv + ' and this group is ' + ((GRP_BANDS[g.level_band] || {}).label || '') + '. Continue?',
      'سطح ثبت‌شده‌ی تو ' + lv + ' است و این گروه ' + ((GRP_BANDS[g.level_band] || {}).label || '') + ' است. ادامه می‌دهی؟')) + '</p>' +
      '<div class="grp-row"><button class="grp-buybtn" id="grp-mismatch-yes">' + esc(tchT('Yes, continue', 'بله، ادامه بده')) + '</button>' +
      '<button class="grp-waitbtn" id="grp-mismatch-no">' + esc(tchT('Cancel', 'انصراف')) + '</button></div></div>';
    box.querySelector('#grp-mismatch-yes').addEventListener('click', function () { grpPaintBuyForm(v, g, t); });
    box.querySelector('#grp-mismatch-no').addEventListener('click', function () { box.innerHTML = ''; });
    return;
  }
  grpPaintBuyForm(v, g, t);
}
function grpStepN(n) { return tchFa() ? faNum(String(n)) : String(n); }
function grpPaintBuyForm(v, g, t) {
  var box = document.getElementById('grp-buy-' + g.id);
  if (!box) return;
  var product = GRP_PRODUCT_BY_SESSIONS[g.sessions_count] || 'group_single';
  var taken = grpSeatsTaken(g);
  var free = taken === null ? g.capacity : Math.max(0, g.capacity - taken);
  var maxSeats = Math.max(1, Math.min(4, free));
  var per = grpAmt(product, g.teacher_id);
  var disc = null;
  function pairFor(n2) { return { irr: per.irr * n2, cad: per.cad * n2 }; }
  function totalLabel(n) {
    var p = pairFor(n);
    if (disc) p = tchDiscSplit(p, disc.percent).fin;
    return grpFmtMoney(p.irr, p.cad);
  }
  function bookLabel(n) {
    return tchT('Enroll ' + n + (n > 1 ? ' people' : ' person') + ' — ' + totalLabel(n),
      'ثبت‌نام ' + faNum(String(n)) + ' نفر — ' + totalLabel(n));
  }
  box.innerHTML = '<div class="grp-buyform" dir="' + grpDir() + '">' +
    '<div class="grp-step"><div class="grp-steptitle"><span class="grp-stepn">' + grpStepN(1) + '</span>' +
      esc(tchT('How many people are you enrolling?', 'چند نفر رو ثبت‌نام می‌کنی؟')) + '</div>' +
      '<p class="grp-stepnote muted">' + esc(tchT(
        'Extra enrollments are for a friend or partner — after you pay, you get an invite link to send them.',
        'ثبت‌نام اضافه برای دوست یا همراهته — بعد از پرداخت یه لینک دعوت می‌گیری که بفرستی براش.')) + '</p>' +
      '<div class="grp-stepper"><button type="button" class="grp-seatbtn" id="grp-minus">−</button>' +
        '<span class="grp-seatnum" id="grp-n">1</span>' +
        '<button type="button" class="grp-seatbtn" id="grp-plus">+</button></div></div>' +
    '<div class="grp-step"><div class="grp-steptitle"><span class="grp-stepn">' + grpStepN(2) + '</span>' +
      esc(tchT('Session recording', 'ضبط جلسه')) + '</div>' +
      '<label class="grp-consent need" id="grp-consent-row"><input type="checkbox" id="grp-consent"> ' +
        esc(tchT('I agree the sessions are recorded, and the recording and transcript are visible only to members of this group.',
          'قبول می‌کنم جلسه ضبط بشه و ضبط و متنش فقط برای اعضای همین گروه قابل دیدن باشه.')) + '</label></div>' +
    '<div class="grp-step"><div class="grp-steptitle"><span class="grp-stepn">' + grpStepN(3) + '</span>' +
      esc(tchT('Confirm enrollment', 'تأیید ثبت‌نام')) + '</div>' +
      /* Discount code for this group's teacher (see 28-teachers.js). */
      '<div class="disc-box">' +
        '<div class="disc-row"><input type="text" id="grp-disc-code" autocomplete="off" placeholder="' + esc(tchT('Discount code', 'کد تخفیف')) + '">' +
        '<button type="button" class="btn btn-ghost" id="grp-disc-apply">' + esc(tchT('Apply', 'اعمال')) + '</button></div>' +
        '<div class="disc-msg" id="grp-disc-msg"></div>' +
        '<div class="disc-sum" id="grp-disc-sum"></div>' +
      '</div>' +
      '<button class="btn btn-orange btn-block tchm2-book grp-finalbtn" id="grp-do-buy" disabled></button>' +
      '<div id="grp-buy-result"></div></div></div>';
  var n = 1;
  var nEl = box.querySelector('#grp-n');
  var buyBtn = box.querySelector('#grp-do-buy'), consent = box.querySelector('#grp-consent');
  var minusBtn = box.querySelector('#grp-minus'), plusBtn = box.querySelector('#grp-plus');
  var discSum = box.querySelector('#grp-disc-sum');
  var discMsg = box.querySelector('#grp-disc-msg');
  function paintDisc() {
    if (discSum) discSum.innerHTML = disc ? tchDiscSummaryHTML(pairFor(n), disc) : '';
    if (disc && discMsg) {
      discMsg.className = 'disc-msg ok';
      discMsg.textContent = '✅ ' + tchT('Discount code applied: ' + disc.percent + '% off',
        'کد تخفیف اعمال شد: ' + faNum(String(disc.percent)) + '٪ تخفیف');
    }
  }
  function sync() {
    nEl.textContent = tchFa() ? faNum(String(n)) : String(n);
    buyBtn.textContent = bookLabel(n);
    minusBtn.disabled = n <= 1;
    plusBtn.disabled = n >= maxSeats;
    paintDisc();
  }
  var dApply = box.querySelector('#grp-disc-apply');
  if (dApply) dApply.addEventListener('click', async function () {
    var inp = box.querySelector('#grp-disc-code');
    var code = inp ? (inp.value || '').trim() : '';
    if (!code) return;
    dApply.disabled = true;
    if (discMsg) { discMsg.className = 'disc-msg'; discMsg.textContent = tchT('Checking…', 'در حال بررسی…'); }
    var pct = await tchDiscountValidate(g.teacher_id, code);
    dApply.disabled = false;
    if (pct) { disc = { code: code, percent: pct }; }
    else {
      disc = null;
      if (discMsg) { discMsg.className = 'disc-msg err'; discMsg.textContent = tchT('This discount code is not valid.', 'این کد تخفیف معتبر نیست.'); }
    }
    sync();
  });
  minusBtn.addEventListener('click', function () { n = Math.max(1, n - 1); sync(); });
  plusBtn.addEventListener('click', function () { n = Math.min(maxSeats, n + 1); sync(); });
  if (consent) consent.addEventListener('change', function () {
    buyBtn.disabled = !consent.checked;
    var row = box.querySelector('#grp-consent-row');
    if (row) row.classList.toggle('need', !consent.checked);
  });
  sync();
  buyBtn.addEventListener('click', function () { grpDoBuy(v, g, product, n, buyBtn, box, disc); });
}
async function grpDoBuy(v, g, product, n, buyBtn, box, disc) {
  var res = box.querySelector('#grp-buy-result');
  buyBtn.disabled = true; buyBtn.textContent = tchT('Enrolling…', 'در حال ثبت‌نام…');
  trackEvent('group_seat_start', { group: g.id, product: product, seats: n });
  try {
    var iran = tchIran();
    var per = grpAmt(product, g.teacher_id);
    var fullPair = { irr: per.irr * n, cad: per.cad * n };
    var amounts = disc ? tchDiscOrderAmounts(fullPair, disc.percent)
      : { amount: iran ? fullPair.irr : fullPair.cad, discount_amount: 0 };
    var orderRow = {
      learner_id: state.user.id, teacher_id: g.teacher_id, product: product,
      amount: amounts.amount, currency: iran ? 'IRR' : 'CAD',
      method: iran ? 'manual' : 'stripe', status: 'pending',
      sessions_total: GRP_SESSIONS_BY_PRODUCT[product] || 1, sessions_used: 0
    };
    if (disc) {
      orderRow.discount_code = disc.code;
      orderRow.discount_percent = disc.percent;
      orderRow.discount_amount = amounts.discount_amount;
    }
    var orderIns = await sb.from('class_orders').insert(orderRow).select().single();
    if (orderIns.error || !orderIns.data) throw orderIns.error || new Error('order');
    var order = orderIns.data;
    /* Redeem the code before any seat is held: a refusal has already
       restored the order to full price, and the enrollment stops here. */
    if (disc) {
      var rd = await tchDiscountRedeem(order.id, g.teacher_id, disc.code);
      if (!rd.ok) {
        if (rd.rpcError) await tchDiscountUndo(order);
        if (res) res.innerHTML = '<div class="form-error">' + esc(tchT('This discount code can no longer be used. Please try again.', 'این کد تخفیف دیگه قابل استفاده نیست. دوباره تلاش کن.')) + '</div>';
        buyBtn.disabled = false; buyBtn.textContent = tchT('Try again', 'تلاش دوباره');
        return;
      }
    }
    var holdExp = new Date(Date.now() + 24 * 3600000).toISOString();
    var seats = [];
    for (var i = 0; i < n; i++) {
      seats.push({
        group_id: g.id, buyer_id: state.user.id,
        holder_id: i === 0 ? state.user.id : null,
        order_id: order.id, is_guest_seat: i > 0,
        status: 'held', hold_expires_at: holdExp, consent_recording: true
      });
    }
    var sIns = await sb.from('group_seats').insert(seats).select('id,claim_token,is_guest_seat');
    if (sIns.error) throw sIns.error;
    grpCountsTried = false; grpCounts = null;   /* seat counts changed */
    trackEvent('class_order_created', { product: product, method: iran ? 'manual' : 'stripe', group: g.id });
    /* 100% code: the total is 0 — activate the order as paid (the seats
       flip held -> paid via the usual reconcile/worker) instead of asking
       for a payment that does not exist. On failure we fall through to
       the normal branches and the seats stay held as usual. */
    if (!(amounts.amount > 0)) {
      var fa = await tchFreeActivate(order.id);
      if (fa.ok) {
        trackEvent('class_free_order', { product: product, group: g.id });
        res.innerHTML = '<div class="card tchm-ok">✅ ' + esc(tchT(
          'You are enrolled! No payment was needed — your discount covered the full price. Your enrollment details and guest invite links are in My classes.',
          'ثبت‌نامت انجام شد! نیازی به پرداخت نبود — تخفیفت کل مبلغ رو پوشش داد. جزئیات ثبت‌نام و لینک‌های دعوت مهمان توی «کلاس‌های من» هست.')) +
          '<br><a class="btn btn-orange btn-block" href="#/my-classes" style="margin-top:.8rem">' + esc(tchT('My classes', 'کلاس‌های من')) + '</a></div>';
        buyBtn.textContent = tchT('Enrolled ✓', 'ثبت‌نام شد ✓');
        return;
      }
    }
    if (iran) {
      res.innerHTML = '<div class="card tchm-ok">✅ ' + esc(tchT(
        'Your enrollment is held for 24 hours. To pay in Toman, message Support and mention this semi-private class — once they confirm your payment, your enrollment is final.',
        'ثبت‌نامت ۲۴ ساعت نگه داشته شد. برای پرداخت تومان، از ساپورت پیام بده و این کلاس نیمه‌خصوصی رو بگو — وقتی پرداختت تأیید بشه، ثبت‌نامت قطعی می‌شه.')) +
        '<br><a class="btn btn-orange btn-block" href="#/support" style="margin-top:.8rem">' + esc(tchT('Message Support to pay', 'پیام به ساپورت برای پرداخت')) + '</a>' +
        '<a class="btn btn-ghost btn-block" href="#/my-classes" style="margin-top:.5rem">' + esc(tchT('My classes', 'کلاس‌های من')) + '</a></div>';
      buyBtn.textContent = tchT('Enrolled ✓', 'ثبت‌نام شد ✓');
      return;
    }
    res.innerHTML = '<div class="empty">' + esc(tchT('Connecting to the payment page…', 'در حال اتصال به درگاه پرداخت…')) + '</div>';
    var sess = await sb.auth.getSession();
    var tok = (sess && sess.data && sess.data.session && sess.data.session.access_token) || '';
    var r = await fetch('/api/stripe-class-checkout', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_id: order.id })
    });
    var d = await r.json().catch(function () { return {}; });
    if (r.ok && d.url) { location.href = d.url; return; }
    res.innerHTML = '<div class="card tchm-ok">⚠️ ' + esc(tchT(
      'Your enrollment is held, but the payment page could not open. You can finish paying from My classes.',
      'ثبت‌نامت نگه داشته شد، ولی صفحه‌ی پرداخت باز نشد. از «کلاس‌های من» می‌تونی پرداخت رو کامل کنی.')) +
      '<br><a class="btn btn-orange btn-block" href="#/my-classes" style="margin-top:.8rem">' + esc(tchT('My classes', 'کلاس‌های من')) + '</a></div>';
    buyBtn.textContent = tchT('Held ✓', 'نگه داشته شد ✓');
  } catch (e) {
    buyBtn.disabled = false; buyBtn.textContent = tchT('Try again', 'تلاش دوباره');
    if (res) res.innerHTML = '<div class="form-error">' + esc(tchT('Enrollment failed — please try again.', 'ثبت‌نام انجام نشد — دوباره تلاش کن.')) + '</div>';
  }
}

/* ---------------- guest seat claim (#/group-claim/<token>) ---------------- */
async function renderGroupClaim(v, token) {
  v.innerHTML = '<h1>' + esc(tchT('Your semi-private class enrollment', 'ثبت‌نامت در کلاس نیمه‌خصوصی')) + '</h1><div class="empty">…</div>';
  if (!sb || !state.user || state.user.demo) {
    v.innerHTML = '<h1>' + esc(tchT('Your semi-private class enrollment', 'ثبت‌نامت در کلاس نیمه‌خصوصی')) + '</h1>' +
      '<div class="card tchm-ok">' + esc(tchT(
        'Sign in (or create a free account) with this link open, then come back to this page to put the enrollment in your name.',
        'با همین لینک وارد حسابت شو (یا رایگان ثبت‌نام کن) و بعد برگرد همین صفحه تا ثبت‌نام رو به نام خودت بزنی.')) +
      '<br><a class="btn btn-orange btn-block" href="#/signin" style="margin-top:.8rem">' + esc(tchT('Sign in', 'ورود')) + '</a></div>';
    return;
  }
  var out = null;
  try {
    var r = await sb.rpc('claim_group_seat', { p_token: token });
    if (r.error) throw r.error;
    out = r.data;
  } catch (e) {
    v.innerHTML = '<h1>' + esc(tchT('Your semi-private class enrollment', 'ثبت‌نامت در کلاس نیمه‌خصوصی')) + '</h1>' +
      '<div class="empty">' + esc(tchT('Enrollment claiming is being activated — try again very soon, or ask the person who invited you.',
        'فعال‌سازی ثبت‌نام در حال انجامه — به‌زودی دوباره تلاش کن، یا از کسی که دعوتت کرده بپرس.')) + '</div>';
    return;
  }
  if (!out || !out.ok) {
    var why = (out && out.error) || '';
    var msg = why === 'claimed'
      ? tchT('This enrollment was already claimed by someone else.', 'این ثبت‌نام رو قبلاً یه نفر دیگه به اسم خودش زده.')
      : tchT('This claim link is not valid any more.', 'این لینک دعوت دیگه معتبر نیست.');
    v.innerHTML = '<h1>' + esc(tchT('Your semi-private class enrollment', 'ثبت‌نامت در کلاس نیمه‌خصوصی')) + '</h1>' +
      '<div class="empty">' + esc(msg) + '</div>';
    return;
  }
  trackEvent('group_seat_claimed', { group: out.group_id });
  v.innerHTML = '<h1>' + esc(tchT('Your semi-private class enrollment', 'ثبت‌نامت در کلاس نیمه‌خصوصی')) + '</h1>' +
    '<div class="card tchm-ok">✅ ' + esc(tchT(
      'You are enrolled! The class details and the meeting link will appear in My classes.',
      'ثبت‌نامت انجام شد! جزئیات کلاس و لینک جلسه توی «کلاس‌های من» میاد.')) +
    '<br><a class="btn btn-orange btn-block" href="#/my-classes" style="margin-top:.8rem">' + esc(tchT('My classes', 'کلاس‌های من')) + '</a></div>';
}

/* ---------------- My Classes: my group seats ---------------- */
function grpSeatStatusText(seat, g, ctx) {
  if (seat.status === 'held') {
    return tchT('Enrollment held — waiting for payment approval', 'ثبت‌نام در انتظار تأیید پرداخت');
  }
  if (seat.status === 'paid') {
    if (g.status === 'cancelled') {
      return seat.not_formed_choice
        ? tchT('The class did not form — your choice is saved', 'گروه تشکیل نشد — انتخابت ثبت شده')
        : tchT('The class did not form — pick what happens to your payment below', 'گروه تشکیل نشد — پایین انتخاب کن پولت چی بشه');
    }
    if (g.status === 'open') {
      var paid = ctx.paidByGroup[g.id];
      if (paid === null || paid === undefined) return tchT('Waiting for the class to form', 'در انتظار تشکیل گروه');
      if (paid >= 2) return tchT('Minimum reached — the class will form ✓', 'حد نصاب رسیده — گروه تشکیل می‌شه ✓');
      return tchT('Waiting for the class to form — ' + (2 - paid) + ' more person needed',
        'در انتظار تشکیل گروه — ' + faNum(String(2 - paid)) + ' نفر دیگر لازم است');
    }
    return tchT('Class formed ✓', 'گروه تشکیل شد ✓');
  }
  if (seat.status === 'refunded') return tchT('Refunded', 'بازپرداخت شده');
  if (seat.status === 'credited') return tchT('Credited to your account', 'به حسابت کردیت شد');
  if (seat.status === 'converted') return tchT('Converted to a private class', 'به کلاس خصوصی تبدیل شد');
  if (seat.status === 'cancelled') return tchT('Withdrawn', 'انصراف داده شده');
  return seat.status || '';
}
async function grpPaintMyGroups(v) {
  var host = v.querySelector('#tchm-mygroups');
  if (!host || !sb || !state.user || state.user.demo) return;
  var me = state.user.id;
  var seats = null;
  try {
    var r = await sb.from('group_seats').select('*')
      .or('buyer_id.eq.' + me + ',holder_id.eq.' + me)
      .order('created_at', { ascending: false });
    if (r.error) throw r.error;
    seats = r.data || [];
  } catch (e) { return; }   /* group tables not live yet: section stays empty */
  if (!seats.length) { host.innerHTML = ''; return; }
  await grpLoadPricing();
  await grpLoadCounts();
  var gIds = [], oIds = [];
  seats.forEach(function (s) {
    if (gIds.indexOf(s.group_id) < 0) gIds.push(s.group_id);
    if (s.order_id && oIds.indexOf(s.order_id) < 0) oIds.push(s.order_id);
  });
  var gMap = {}, oMap = {}, tMap = {}, holderNames = {};
  try {
    var gr = await sb.from('group_classes').select('*').in('id', gIds);
    if (!gr.error && gr.data) gr.data.forEach(function (g) { gMap[g.id] = g; });
  } catch (e) {}
  if (oIds.length) {
    try {
      var or2 = await sb.from('class_orders').select('*').in('id', oIds);
      if (!or2.error && or2.data) or2.data.forEach(function (o) { oMap[o.id] = o; });
    } catch (e) {}
  }
  var tIds = [];
  Object.keys(gMap).forEach(function (k) { if (tIds.indexOf(gMap[k].teacher_id) < 0) tIds.push(gMap[k].teacher_id); });
  if (tIds.length) {
    try {
      var tr = await sb.from('teachers').select('id,display_name,photo_url,ref_code').in('id', tIds);
      if (!tr.error && tr.data) tr.data.forEach(function (t) { tMap[t.id] = t; });
    } catch (e) {}
  }
  /* Reconcile my held seats whose order is already paid (Stripe webhook /
     admin approval landed): flip to paid so the state is true right away.
     The worker does the same for everyone on its cadence. */
  for (var i = 0; i < seats.length; i++) {
    var st0 = seats[i];
    if (st0.status === 'held' && st0.buyer_id === me && st0.order_id && oMap[st0.order_id] &&
        oMap[st0.order_id].status === 'paid') {
      try {
        var up = await sb.from('group_seats').update({ status: 'paid', hold_expires_at: null })
          .eq('id', st0.id).eq('status', 'held');
        if (!up.error) {
          st0.status = 'paid';
          trackEvent('group_seat_paid', { group: st0.group_id });
          grpCountsTried = false; grpCounts = null;
        }
      } catch (e) {}
    }
  }
  /* Holder names for my claimed guest seats. */
  var hIds = [];
  seats.forEach(function (s) { if (s.holder_id && s.holder_id !== me && hIds.indexOf(s.holder_id) < 0) hIds.push(s.holder_id); });
  if (hIds.length) {
    try {
      var hp = await sb.from('profiles').select('id,display_name').in('id', hIds);
      if (!hp.error && hp.data) hp.data.forEach(function (p) { holderNames[p.id] = p.display_name; });
    } catch (e) {}
  }
  /* Session bookings for my groups (needs the member-read policy from the
     patch SQL; on error we fall back to the derived schedule). */
  var bkByGroup = {};
  if (gIds.length) {
    try {
      var br = await sb.from('bookings').select('*').in('group_id', gIds)
        .order('starts_at', { ascending: true });
      if (!br.error && br.data) br.data.forEach(function (b) {
        (bkByGroup[b.group_id] = bkByGroup[b.group_id] || []).push(b);
      });
    } catch (e) {}
  }
  /* Transcripts for finished group sessions (member-read via patch). */
  var transcripts = {};
  try {
    var allBk = [];
    Object.keys(bkByGroup).forEach(function (k) { allBk = allBk.concat(bkByGroup[k]); });
    var pastIds = allBk.filter(function (b) { return new Date(b.starts_at).getTime() < Date.now(); })
      .map(function (b) { return b.id; });
    if (pastIds.length) {
      var trr = await sb.from('class_session_transcripts').select('booking_id,transcript,recording_url')
        .in('booking_id', pastIds);
      if (!trr.error && trr.data) trr.data.forEach(function (row) { transcripts[row.booking_id] = row; });
    }
  } catch (e) {}
  var ctx = { paidByGroup: {} };
  gIds.forEach(function (gid) {
    var c = grpCounts && grpCounts[gid];
    ctx.paidByGroup[gid] = c ? c.paid : null;
  });
  var now = Date.now();
  var byGroup = {};
  seats.forEach(function (s) { (byGroup[s.group_id] = byGroup[s.group_id] || []).push(s); });
  var html = '<div class="section-title"><h2>' + esc(tchT('My semi-private classes', 'کلاس‌های نیمه‌خصوصی من')) + '</h2></div>';
  Object.keys(byGroup).forEach(function (gid) {
    var g = gMap[gid];
    if (!g) return;
    var t = tMap[g.teacher_id];
    var mySeats = byGroup[gid];
    var dates = grpSessionDates(g);
    var bks = bkByGroup[gid] || [];
    html += '<div class="card grp-mine" dir="' + grpDir() + '">' +
      '<div class="grp-card-head">' + (t ? tchPhotoHTML(tchNormalizeTeacher(t), 'grp-ava') : '') +
        '<div class="grp-card-t"><b>' + esc(t ? (t.display_name || '') : '') + '</b>' +
        '<span class="muted">' + esc(grpTopicLabel(g.topic)) + ' · ' + esc((GRP_BANDS[g.level_band] || {}).label || '') +
        ' · ' + esc(grpDaysLabel(g)) + '</span></div></div>';
    mySeats.forEach(function (s) {
      var ord = s.order_id ? oMap[s.order_id] : null;
      var isMine = s.holder_id === me || (!s.is_guest_seat && s.buyer_id === me);
      var label = s.is_guest_seat
        ? (s.holder_id === me
            ? tchT('Guest enrollment (yours)', 'ثبت‌نام مهمان (مال تو)')
            : tchT('Guest enrollment', 'ثبت‌نام مهمان'))
        : tchT('My enrollment', 'ثبت‌نام من');
      html += '<div class="grp-seatrow"><div class="grp-seat-main"><b>' + esc(label) + '</b>' +
        '<span class="tchm-status">' + esc(grpSeatStatusText(s, g, ctx)) + '</span></div>';
      if (s.is_guest_seat && s.buyer_id === me) {
        if (s.holder_id && s.holder_id !== me) {
          html += '<div class="muted">✓ ' + esc(tchT('Claimed by ', 'ثبت شد به نام: ')) + esc(holderNames[s.holder_id] || '') + '</div>';
        } else if (!s.holder_id && (s.status === 'held' || s.status === 'paid')) {
          var link = location.origin + '/#/group-claim/' + s.claim_token;
          html += '<div class="grp-claim"><span class="muted">' + esc(tchT('Claim link for your guest:', 'لینک دعوت مهمانت:')) + '</span>' +
            '<input type="text" readonly value="' + esc(link) + '" class="grp-claim-input" data-grp-claimlink="' + esc(s.id) + '">' +
            '<button class="btn btn-ghost btn-sm" data-grp-copy="' + esc(s.id) + '">' + esc(tchT('Copy', 'کپی')) + '</button></div>';
        }
      }
      /* Pay now for a held Stripe seat. */
      if (s.status === 'held' && s.buyer_id === me && ord && ord.method === 'stripe' && ord.status === 'pending') {
        html += '<button class="btn btn-orange btn-block" data-grp-pay="' + esc(ord.id) + '" style="margin-top:.5rem">' + esc(tchT('Pay now', 'پرداخت')) + '</button>';
      }
      /* Not-formed: the 3 choices. */
      if (s.status === 'paid' && g.status === 'cancelled' && s.buyer_id === me) {
        if (!s.not_formed_choice) {
          html += '<div class="grp-choices"><span class="muted">' + esc(tchT('The group did not form. What should happen to your payment?', 'گروه تشکیل نشد. پولت چی بشه؟')) + '</span>' +
            '<div class="grp-row">' +
            '<button class="btn btn-ghost" data-grp-choice="refund" data-seat="' + esc(s.id) + '">' + esc(tchT('Full refund', 'بازگشت کامل پول')) + '</button>' +
            '<button class="btn btn-ghost" data-grp-choice="credit" data-seat="' + esc(s.id) + '">' + esc(tchT('App credit', 'کردیت داخل اپ')) + '</button>' +
            '<button class="btn btn-ghost" data-grp-choice="convert" data-seat="' + esc(s.id) + '">' + esc(tchT('Convert to private', 'تبدیل به خصوصی')) + '</button>' +
            '</div></div>';
        } else {
          html += '<div class="muted">✓ ' + esc(tchT('Your choice is saved — Support will process it.', 'انتخابت ثبت شد — پشتیبانی انجامش می‌ده.')) + '</div>';
        }
      }
      /* Withdraw before the start (paid/held seats I bought): full refund
         or credit, until 48h before session 1. */
      var firstMs = new Date(g.first_session_at).getTime();
      if (s.buyer_id === me && (s.status === 'paid' || s.status === 'held') &&
          g.status !== 'cancelled' && now < firstMs - 48 * 3600000) {
        html += '<div class="grp-row" style="margin-top:.5rem">' +
          '<button class="btn btn-ghost" data-grp-withdraw="refund" data-seat="' + esc(s.id) + '">' + esc(tchT('Withdraw — refund', 'انصراف — بازگشت پول')) + '</button>' +
          '<button class="btn btn-ghost" data-grp-withdraw="credit" data-seat="' + esc(s.id) + '">' + esc(tchT('Withdraw — credit', 'انصراف — کردیت')) + '</button></div>';
      }
      /* NO refund path once the class has started (Alireza, 2026-12-23):
         the session-1 money-back guarantee from plan v2 is removed.
         The only exits are pre-start: not-formed choices and the
         withdrawal buttons above (until 48h before session 1). */
      html += '</div>';
    });
    /* Sessions: real bookings when readable, else the derived schedule. */
    if (g.status === 'formed' || g.status === 'running' || g.status === 'done') {
      var sessHtml = '';
      if (bks.length) {
        sessHtml = bks.map(function (b) {
          var tr = transcripts[b.id];
          return '<div class="grp-sess"><span>' + esc(tchWhenLabel(b.starts_at)) + ' · ' + esc(tchStatusLabel(b.status)) + '</span>' +
            (b.meet_url && b.status === 'booked' ? '<a class="btn btn-orange btn-sm" href="' + esc(b.meet_url) + '" target="_blank" rel="noopener">' + esc(tchT('Join', 'ورود به کلاس')) + '</a>' : '') +
            (tr && tr.recording_url ? '<a class="btn btn-ghost btn-sm" href="' + esc(tr.recording_url) + '" target="_blank" rel="noopener">▶ ' + esc(tchT('Recording', 'ضبط جلسه')) + '</a>' : '') +
            '</div>' +
            (tr && tr.transcript ? '<button class="btn btn-ghost btn-block" data-grp-transcript="' + esc(b.id) + '" style="margin-top:.3rem">' + esc(tchT('Session transcript', 'متن جلسه')) + '</button>' +
              '<div class="tchm-transcript" id="grp-tr-' + esc(b.id) + '" hidden style="margin-top:.5rem;white-space:pre-wrap;text-align:start;max-height:300px;overflow:auto;font-size:.9rem;line-height:1.7">' + esc(tr.transcript) + '</div>' : '');
        }).join('');
      } else {
        sessHtml = dates.map(function (d, idx) {
          return '<div class="grp-sess"><span>' + esc(tchT('Session ', 'جلسه‌ی ')) + grpStepN(idx + 1) + ' · ' + esc(tchWhenLabel(d.toISOString())) + '</span></div>';
        }).join('');
      }
      html += '<div class="grp-sessions">' + sessHtml + '</div>';
    } else if (dates.length) {
      html += '<div class="muted" style="margin-top:.4rem">' + esc(tchT('First session: ', 'جلسه‌ی اول: ')) + esc(tchWhenLabel(g.first_session_at)) + '</div>';
    }
    html += '</div>';
  });
  host.innerHTML = html;
  host.querySelectorAll('[data-grp-copy]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var inp = host.querySelector('[data-grp-claimlink="' + btn.getAttribute('data-grp-copy') + '"]');
      if (!inp) return;
      inp.select();
      try { navigator.clipboard.writeText(inp.value); } catch (e) { try { document.execCommand('copy'); } catch (e2) {} }
      btn.textContent = tchT('Copied ✓', 'کپی شد ✓');
    });
  });
  host.querySelectorAll('[data-grp-pay]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var oid = btn.getAttribute('data-grp-pay');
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
  async function seatAction(btn, patch, after) {
    var sid = btn.getAttribute('data-seat');
    btn.disabled = true;
    try {
      var up = await sb.from('group_seats').update(patch).eq('id', sid);
      if (up.error) throw up.error;
      if (after) after();
      renderMyClasses(v);
    } catch (e) { btn.disabled = false; }
  }
  host.querySelectorAll('[data-grp-choice]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      seatAction(btn, { not_formed_choice: btn.getAttribute('data-grp-choice') });
    });
  });
  host.querySelectorAll('[data-grp-withdraw]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (!window.confirm(tchT('Withdraw from this group?', 'از این گروه انصراف می‌دی؟'))) return;
      seatAction(btn, { status: 'cancelled', not_formed_choice: btn.getAttribute('data-grp-withdraw') });
    });
  });
  host.querySelectorAll('[data-grp-transcript]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var box = host.querySelector('#grp-tr-' + btn.getAttribute('data-grp-transcript'));
      if (box) box.hidden = !box.hidden;
    });
  });
}
