/* ---------------- teacher onboarding: tiers + growth loop (2026-12-19, Alireza) ----------------
   The loop: a newly approved teacher starts at Grade 3. We hand out no
   students — the teacher brings their OWN students with their invite link,
   teaches them in the app, and the completed class hours move them up:
     15 h -> Grade 2 (joins the public class list in #/teachers)
     35 h -> Grade 1
     60 h -> 100% Certified (may set their own premium class prices)
   Founding teachers (ref mehrad + hamid-mollazadeh) predate tiers and stay
   bookable regardless — the learner-side gate lives in src/app/28-teachers.js
   and reads teachers.tier, which refresh_my_teacher_tier() keeps fresh.

   Teaching hours (v1) = completed class bookings only: bookings.status
   'done' + 'learner_noshow' (the learner burned the session; the teacher's
   time was spent — the cancellation policy pays the teacher for it too),
   summed from bookings.duration_min. Teacher-chat / homework time is NOT
   counted: neither has a clean duration source. Say so in reports.

   Persistence: teachers.tier + teachers.onboarding (jsonb) via
   teacher-onboarding.sql (run by Alireza). Until it runs, everything here
   degrades: hours/grades are computed live from bookings (RLS lets a teacher
   read their own, admins read all), checklist ticks fall back to
   localStorage, and the premium-price editor reports "not enabled yet". */

/* THE config for the ladder — change thresholds HERE (and mirror them in
   teacher-onboarding.sql's refresh_my_teacher_tier). Nowhere else. */
var TEACHER_TIER_CFG = {
  grade2Hours: 15,          /* Grade 3 -> Grade 2: joins the public class list */
  grade1Hours: 35,          /* Grade 2 -> Grade 1 */
  certifiedHours: 60,       /* Grade 1 -> 100% Certified: own premium prices */
  countedStatuses: ['done', 'learner_noshow'],
  foundingRefs: ['mehrad', 'hamid-mollazadeh'],
  studentsGoal: 20          /* "bring ~20 of your own students" */
};

function twOnbH(x) { /* 7.5 -> "7.5", 15 -> "15" */
  var v = Math.round((+x || 0) * 10) / 10;
  return (v % 1 === 0) ? String(Math.round(v)) : String(v);
}
function twOnbGradeFor(hours) {
  var cfg = TEACHER_TIER_CFG;
  hours = +hours || 0;
  var certified = hours >= cfg.certifiedHours;
  var grade = hours >= cfg.grade1Hours ? 1 : (hours >= cfg.grade2Hours ? 2 : 3);
  var next = null;
  if (grade === 3) next = { at: cfg.grade2Hours, label: 'Grade 2' };
  else if (grade === 2) next = { at: cfg.grade1Hours, label: 'Grade 1' };
  else if (!certified) next = { at: cfg.certifiedHours, label: '100% Certified' };
  var prevAt = grade === 3 ? 0 : (grade === 2 ? cfg.grade2Hours : cfg.grade1Hours);
  var pct = next ? Math.max(0, Math.min(100, Math.round((hours - prevAt) / (next.at - prevAt) * 100))) : 100;
  return { grade: grade, certified: certified, next: next, pctToNext: pct,
    remaining: next ? Math.round((next.at - hours) * 10) / 10 : 0 };
}
function twOnbIsFounding(t) {
  return !!(t && TEACHER_TIER_CFG.foundingRefs.indexOf(t.ref_code) >= 0);
}
/* Completed teaching time of one teacher (by teachers.id), from bookings. */
async function twOnbHoursFor(teacherRowId) {
  var out = { minutes: 0, hours: 0, sessions: 0 };
  if (!teacherRowId || !sb) return out;
  try {
    var r = await sb.from('bookings').select('duration_min,status')
      .eq('teacher_id', teacherRowId)
      .in('status', TEACHER_TIER_CFG.countedStatuses).limit(5000);
    if (r.error) throw r.error;
    (r.data || []).forEach(function (b) { out.minutes += (b.duration_min || 0); out.sessions++; });
  } catch (e) {}
  out.hours = Math.round((out.minutes / 60) * 10) / 10;
  return out;
}
/* Fresh teachers row (with tier/onboarding when the migration has run). */
async function twOnbLoadRow(t) {
  if (!t || !sb) return null;
  try {
    var r = await sb.from('teachers')
      .select('id,user_id,ref_code,display_name,status,photo_url,bio,tier,onboarding')
      .eq('user_id', t.user_id).maybeSingle();
    if (!r.error && r.data) return r.data;
  } catch (e) {}
  try {
    var r2 = await sb.from('teachers')
      .select('id,user_id,ref_code,display_name,status,photo_url,bio')
      .eq('user_id', t.user_id).maybeSingle();
    if (!r2.error && r2.data) return r2.data;
  } catch (e) {}
  return t.id ? t : null;
}
/* Ask the DB to persist the caller's tier (recomputed server-side from
   bookings — the client cannot inflate it). Own dashboard only. */
async function twOnbRefreshTier(t) {
  if (!t || !sb || !state.user || t.user_id !== state.user.id) return null;
  try {
    var r = await sb.rpc('refresh_my_teacher_tier');
    if (!r.error && r.data && r.data.length) return r.data[0];
  } catch (e) {}
  return null;
}
async function twOnbAvailCount(teacherRowId) {
  if (!teacherRowId || !sb) return 0;
  try {
    var r = await sb.from('teacher_availability').select('id')
      .eq('teacher_id', teacherRowId).eq('active', true);
    if (!r.error) return (r.data || []).length;
  } catch (e) {}
  return 0;
}

/* ---------------- checklist state ---------------- */

function twOnbLocalKey(uid) { return 'tw_onb_' + uid; }
function twOnbGetState(t, row) {
  /* Merge: on-device state first, the DB row (teachers.onboarding) over it —
     the DB is the cross-device truth, localStorage covers the pre-SQL era
     and any save the RPC could not take. */
  var st = { training: [false, false, false], practice: false };
  var apply = function (src) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) return;
    if (Array.isArray(src.training)) for (var i = 0; i < 3; i++) st.training[i] = !!src.training[i];
    if (typeof src.practice === 'boolean') st.practice = src.practice;
  };
  if (t) { try { apply(JSON.parse(localStorage.getItem(twOnbLocalKey(t.user_id)) || 'null')); } catch (e) {} }
  if (row && row.onboarding) apply(row.onboarding);
  return st;
}
async function twOnbSaveState(t, st) {
  if (!t) return;
  try { localStorage.setItem(twOnbLocalKey(t.user_id), JSON.stringify(st)); } catch (e) {}
  if (state.user && t.user_id === state.user.id && sb) {
    try { await sb.rpc('set_my_teacher_onboarding', { p_state: st }); } catch (e) {}
  }
}

/* ---------------- styles (self-contained, portal palette) ---------------- */

function twOnbInjectCss() {
  if (document.getElementById('tw-onb-css')) return;
  var st = document.createElement('style');
  st.id = 'tw-onb-css';
  st.textContent = [
    '.tw-onb{background:#FFFDFB;border:1px solid #F0DECB;border-radius:20px;padding:1.1rem 1.2rem;margin:0 0 1.2rem;box-shadow:0 1px 3px rgba(20,36,75,.05)}',
    '.tw-onb-head{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;flex-wrap:wrap}',
    '.tw-onb-eyebrow{font-size:.72rem;font-weight:800;letter-spacing:.12em;color:#EB5A0D}',
    '.tw-onb-head h3{margin:.15rem 0 .2rem;font-size:1.3rem;color:var(--tw-ink,#14244B)}',
    '.tw-onb-badge{background:#FFF0D6;color:#9A6206;border-radius:999px;padding:.3rem .8rem;font-weight:800;font-size:.85rem;white-space:nowrap}',
    '.tw-onb-badge.cert{background:#E4F5DB;color:#2E7D32}',
    '.tw-onb-badge.listed{background:#E4F5DB;color:#2E7D32}',
    '.tw-onb-bar{height:10px;background:#F6E8D8;border-radius:99px;overflow:hidden;margin:.6rem 0 .35rem}',
    '.tw-onb-bar i{display:block;height:100%;background:linear-gradient(90deg,#FFA029,#F55D07);border-radius:99px}',
    '.tw-onb-prog p{margin:.15rem 0;color:var(--tw-body,#444);font-size:.92rem}',
    '.tw-onb-miles{display:flex;gap:.4rem;flex-wrap:wrap;margin:.45rem 0 .2rem}',
    '.tw-onb-mile{font-size:.78rem;border:1px solid #F0DECB;border-radius:999px;padding:.14rem .6rem;color:#8A8FA0;background:#fff}',
    '.tw-onb-mile.on{color:#2E7D32;border-color:#BFE3B4;background:#F2FAEE;font-weight:700}',
    '.tw-onb-cols{display:grid;grid-template-columns:1.25fr 1fr;gap:1.1rem;margin-top:.8rem}',
    '@media (max-width:820px){.tw-onb-cols{grid-template-columns:1fr}}',
    '.tw-onb-steps{display:flex;flex-direction:column;gap:.55rem}',
    '.tw-onb-step{display:flex;gap:.6rem;align-items:flex-start;background:#fff;border:1px solid #F3E7D3;border-radius:14px;padding:.55rem .7rem}',
    '.tw-onb-ico{flex:0 0 auto;width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:.8rem;font-weight:800;background:#F1E9DC;color:#B09A72;margin-top:.1rem}',
    '.tw-onb-ico.done{background:#43A047;color:#fff}',
    '.tw-onb-step-main{flex:1;min-width:0}',
    '.tw-onb-step-main b{display:block;font-size:.95rem;color:var(--tw-ink,#14244B)}',
    '.tw-onb-step-main small{color:#8A8FA0;font-size:.83rem;line-height:1.45;display:block}',
    '.tw-onb-step label{display:flex;gap:.45rem;align-items:flex-start;font-size:.9rem;margin-top:.3rem;cursor:pointer}',
    '.tw-onb-step input[type=checkbox]{width:17px;height:17px;margin-top:.15rem;accent-color:#F55D07}',
    '.tw-onb-ref{background:#FFF7EC;border:1px dashed #F0C48D;border-radius:14px;padding:.8rem .9rem}',
    '.tw-onb-ref b{color:var(--tw-ink,#14244B)}',
    '.tw-onb-ref p{margin:.35rem 0;font-size:.9rem;color:var(--tw-body,#444)}',
    '.tw-onb-counts{font-weight:700;color:#9A6206}',
    '.tw-onb-note{border-radius:14px;padding:.8rem 1rem;margin:0 0 1rem;font-size:.95rem;line-height:1.55}',
    '.tw-onb-note.locked{background:#FFF4E0;border:1px solid #F0C48D;color:#7A5200}',
    '.tw-onb-note.open{background:#F2FAEE;border:1px solid #BFE3B4;color:#2E5D31}',
    '.tw-onb-sum{font-size:.85rem;color:#8A8FA0;margin-top:.2rem}'
  ].join('\n');
  document.head.appendChild(st);
}

/* ---------------- home card: tier + progress + checklist + referral ---------------- */

var TW_ONB_TRAININGS = [
  'Training 1 — Portal tour (2–3 min)',
  'Training 2 — Student chat & homework (2–3 min)',
  'Training 3 — Classes, grades & bringing your students (2–3 min)'
];
var TW_ONB_CTX = null;

async function twOnbRenderHomeCard(host) {
  if (!host) return;
  var t = twEffTeacher();
  if (!t) { host.innerHTML = ''; return; }
  twOnbInjectCss();
  host.innerHTML = '<div class="tw-onb"><p class="muted" style="margin:0">Loading your teacher journey…</p></div>';
  try {
    var row = await twOnbLoadRow(t);
    var tid = (row && row.id) || t.id || null;
    var refreshed = await twOnbRefreshTier(t);
    var hrs = await twOnbHoursFor(tid);
    if (refreshed && typeof refreshed.hours === 'number') {
      hrs.hours = refreshed.hours; hrs.minutes = Math.round(refreshed.hours * 60);
    }
    var gi = twOnbGradeFor(hrs.hours);
    var students = await twGetStudents();
    var joined = students.length;
    var active = students.filter(function (s) {
      var n = twDaysSince(s.last_active); return n !== null && n < 7;
    }).length;
    var avail = await twOnbAvailCount(tid);
    var ctx = { t: t, row: row, hrs: hrs, gi: gi, joined: joined, active: active,
      avail: avail, st: twOnbGetState(t, row), ro: thActingForOther(),
      founding: twOnbIsFounding(t) };
    TW_ONB_CTX = ctx;
    host.innerHTML = twOnbCardHTML(ctx);
    twOnbWireCard(host, ctx);
  } catch (e) { host.innerHTML = ''; }
}

function twOnbSteps(ctx) {
  var profileDone = !!(ctx.row && ctx.row.photo_url && ctx.row.bio);
  var trainDone = ctx.st.training.every(Boolean);
  return [
    { key: 'profile', done: profileDone, label: 'Complete your profile',
      sub: 'A photo and a one-line bio — students pick teachers they can see.',
      go: 'links', goLabel: 'Edit profile →' },
    { key: 'training', done: trainDone, label: 'Watch the 3 short trainings',
      sub: 'Tick each one after watching.', manual: 'training' },
    { key: 'practice', done: !!ctx.st.practice, label: 'Practise with a test learner',
      sub: 'Ask the admin for the test account and run one full lesson flow before real students arrive.',
      manual: 'practice' },
    { key: 'availability', done: ctx.avail > 0, label: 'Set your weekly availability',
      sub: 'Learners can only book inside your slots.', go: 'classes', goLabel: 'Set hours →' },
    { key: 'students', done: ctx.joined >= 1, label: 'Bring your own students',
      sub: 'We don’t hand out students — your teaching hours come from YOUR students learning here. ' +
        'Share your invite link: ' + ctx.joined + ' joined · ' + ctx.active + ' active this week · goal ≈ ' +
        TEACHER_TIER_CFG.studentsGoal + '.', go: 'links', goLabel: 'Get your link →' },
    { key: 'hours', done: ctx.hrs.hours > 0, label: 'Teach your first hours',
      sub: ctx.hrs.hours > 0
        ? twOnbH(ctx.hrs.hours) + ' teaching hours logged so far (' + ctx.hrs.sessions + ' completed sessions).'
        : 'Every completed class with your students counts toward your grade.' }
  ];
}

function twOnbCardHTML(ctx) {
  var gi = ctx.gi, cfg = TEACHER_TIER_CFG;
  var steps = twOnbSteps(ctx);
  var doneN = steps.filter(function (s) { return s.done; }).length;
  var badge = gi.certified
    ? '<span class="tw-onb-badge cert">🏆 100% Certified</span>'
    : '<span class="tw-onb-badge">⭐ Grade ' + gi.grade + '</span>';
  var listed = ctx.founding || gi.grade <= 2;
  var progLine = gi.certified
    ? '<b>' + twOnbH(ctx.hrs.hours) + ' teaching hours</b> — top grade reached. Your own premium prices are unlocked in Classes.'
    : '<b>' + twOnbH(ctx.hrs.hours) + ' of ' + twOnbH(gi.next.at) + ' teaching hours</b> to ' + gi.next.label +
      ' · ' + twOnbH(gi.remaining) + ' h to go';
  var miles = [[0, 'Grade 3'], [cfg.grade2Hours, 'Grade 2'], [cfg.grade1Hours, 'Grade 1'], [cfg.certifiedHours, '🏆 Certified']]
    .map(function (m) {
      return '<span class="tw-onb-mile' + (ctx.hrs.hours >= m[0] ? ' on' : '') + '">' + m[0] + 'h · ' + m[1] + '</span>';
    }).join('');
  var stepsHTML = steps.map(function (s) {
    var ctl = '';
    if (s.manual === 'training') {
      ctl = TW_ONB_TRAININGS.map(function (label, i) {
        return '<label><input type="checkbox" data-onb-train="' + i + '"' +
          (ctx.st.training[i] ? ' checked' : '') + (ctx.ro ? ' disabled' : '') + '> ' + esc(label) + '</label>';
      }).join('');
    } else if (s.manual === 'practice') {
      ctl = '<label><input type="checkbox" data-onb-practice="1"' +
        (ctx.st.practice ? ' checked' : '') + (ctx.ro ? ' disabled' : '') + '> Done — I practised the full flow</label>';
    } else if (s.go && !s.done) {
      ctl = '<div style="margin-top:.3rem"><button class="tw-btn tw-btn-sm tw-btn-ghost" data-onb-go="' + s.go + '">' + s.goLabel + '</button></div>';
    }
    return '<div class="tw-onb-step"><span class="tw-onb-ico' + (s.done ? ' done' : '') + '">' + (s.done ? '✓' : '○') + '</span>' +
      '<div class="tw-onb-step-main"><b>' + s.label + '</b><small>' + esc(s.sub) + '</small>' + ctl + '</div></div>';
  }).join('');
  return '<div class="tw-onb">' +
    '<div class="tw-onb-head"><div><div class="tw-onb-eyebrow">GETTING STARTED</div>' +
      '<h3>Your teacher journey 🚀</h3>' +
      '<div class="tw-onb-sum">' + doneN + ' of ' + steps.length + ' steps done' +
      (ctx.founding ? ' · founding teacher' : '') + '</div></div>' +
      '<div style="display:flex;gap:.4rem;flex-wrap:wrap">' + badge +
      (listed ? '<span class="tw-onb-badge listed">✓ On the public class list</span>' : '') + '</div></div>' +
    '<div class="tw-onb-prog"><div class="tw-onb-bar"><i style="width:' + gi.pctToNext + '%"></i></div>' +
      '<p>' + progLine + '</p><div class="tw-onb-miles">' + miles + '</div></div>' +
    '<div class="tw-onb-cols"><div class="tw-onb-steps">' + stepsHTML + '</div>' +
      '<div class="tw-onb-ref"><b>🔗 Bring your own students</b>' +
      '<p>New teachers grow with their own students: share your personal invite link, teach them here, ' +
      'and every completed class moves you up a grade.</p>' +
      '<div class="tw-linkrow"><code>' + esc(teacherInviteLink(ctx.t.ref_code)) + '</code>' +
      '<button class="tw-btn tw-btn-orange tw-btn-sm" id="tw-onb-copy">⧉ Copy</button></div>' +
      '<p class="tw-onb-counts">👥 ' + ctx.joined + ' joined · ' + ctx.active + ' active this week</p>' +
      '<p>Placement-test link for brand-new students is on the Invite links page.</p></div>' +
    '</div></div>';
}

function twOnbWireCard(host, ctx) {
  var copy = host.querySelector('#tw-onb-copy');
  if (copy) copy.addEventListener('click', function () { twCopy(teacherInviteLink(ctx.t.ref_code), this); });
  Array.prototype.forEach.call(host.querySelectorAll('[data-onb-go]'), function (b) {
    b.addEventListener('click', function () { twShowSection(b.getAttribute('data-onb-go')); });
  });
  if (ctx.ro) return;
  Array.prototype.forEach.call(host.querySelectorAll('[data-onb-train]'), function (cb) {
    cb.addEventListener('change', async function () {
      ctx.st.training[+cb.getAttribute('data-onb-train')] = cb.checked;
      await twOnbSaveState(ctx.t, ctx.st);
      twOnbRenderHomeCard(host);
    });
  });
  var pr = host.querySelector('[data-onb-practice]');
  if (pr) pr.addEventListener('change', async function () {
    ctx.st.practice = pr.checked;
    await twOnbSaveState(ctx.t, ctx.st);
    twOnbRenderHomeCard(host);
  });
}

/* ---------------- classes page: tier note + certified premium prices ---------------- */

async function twOnbPaintClasses(c, t) {
  var noteHost = c.querySelector('#tcls-onb');
  var priceHost = c.querySelector('#tcls-myprices');
  if (!noteHost && !priceHost) return;
  twOnbInjectCss();
  var eff = twEffTeacher();
  if (!eff) return;
  var row = await twOnbLoadRow(eff);
  var tid = (t && t.id) || (row && row.id) || null;
  var refreshed = await twOnbRefreshTier(eff);
  var hrs = await twOnbHoursFor(tid);
  if (refreshed && typeof refreshed.hours === 'number') hrs.hours = refreshed.hours;
  var gi = twOnbGradeFor(hrs.hours);
  var founding = twOnbIsFounding(eff);
  if (noteHost) {
    if (founding) {
      noteHost.innerHTML = '<div class="tw-onb-note open">🍎 <b>Founding teacher</b> — you are on the public class list. ' +
        twOnbH(hrs.hours) + ' teaching hours logged in the app.</div>';
    } else if (gi.certified) {
      noteHost.innerHTML = '<div class="tw-onb-note open">🏆 <b>100% Certified</b> — Grade 1 with ' + twOnbH(hrs.hours) +
        ' teaching hours. You are on the public class list and your own premium prices are unlocked below.</div>';
    } else if (gi.grade <= 2) {
      noteHost.innerHTML = '<div class="tw-onb-note open">⭐ <b>Grade ' + gi.grade + '</b> — you are on the public class list. ' +
        twOnbH(hrs.hours) + ' teaching hours · ' + twOnbH(gi.remaining) + ' h to ' + gi.next.label + '.</div>';
    } else {
      noteHost.innerHTML = '<div class="tw-onb-note locked">🔒 <b>You are Grade 3.</b> The public class list unlocks at Grade 2 (' +
        TEACHER_TIER_CFG.grade2Hours + ' teaching hours) — you have ' + twOnbH(hrs.hours) + ' h. ' +
        'Until then, teach <b>your own students</b> here (invite link on the Home page): chat, homework and classes with them all work now, ' +
        'and every completed class counts toward your grade.</div>';
    }
  }
  if (!priceHost) return;
  /* Admins keep the full price editor further down this page — no duplicate. */
  if (state.user && state.user.isAdmin) { priceHost.innerHTML = ''; return; }
  if (!tid) { priceHost.innerHTML = ''; return; }
  if (!gi.certified) {
    priceHost.innerHTML = '<h3 class="tw-title-sm" style="margin:1.4rem 0 .6rem">Your own prices 🔒</h3>' +
      '<div class="tw-onb-note locked">Certified teachers set their own (premium) class prices. ' +
      'That unlocks at <b>100% Certified — ' + TEACHER_TIER_CFG.certifiedHours + ' teaching hours</b>. ' +
      'You have ' + twOnbH(hrs.hours) + ' h · ' + twOnbH(Math.max(0, TEACHER_TIER_CFG.certifiedHours - hrs.hours)) + ' h to go. ' +
      'Until then your classes use the standard prices.</div>';
    return;
  }
  twOnbPriceForm(priceHost, tid);
}

/* Certified teacher's own price editor. Reads class_pricing_teacher /
   class_pricing (public reads), writes go through SECURITY DEFINER RPCs
   — the table itself stays admin-write-only.
   Pricing model (Alireza, 2026-12-24): teachers set ONLY their Toman
   prices. Dollar (CA$) prices and group seat prices are set by the admin
   per teacher and are never editable here. Saves prefer the IRR-only
   RPC from teacher-prices-irr-only.sql (updates just the Toman columns,
   leaving the admin's dollar/group values untouched); until Alireza runs
   that SQL, the form falls back to the original RPC and passes the
   current effective CA$ values through unchanged, so nothing the admin
   set is lost. Reset likewise uses the IRR-only RPC — the old reset
   deleted the whole row, which would now wipe the admin's prices too,
   so it is NOT used as a fallback. */
async function twOnbPriceForm(host, tid) {
  host.innerHTML = '<h3 class="tw-title-sm" style="margin:1.4rem 0 .6rem">Your own prices 🏆</h3>' +
    '<div class="tw-emptybox"><p class="muted">Loading…</p></div>';
  var own = null, globalRow = null;
  try {
    var r = await sb.from('class_pricing_teacher').select('*').eq('teacher_id', tid).maybeSingle();
    if (!r.error) own = r.data;
    var g = await sb.from('class_pricing').select('*').eq('id', 1).maybeSingle();
    if (!g.error) globalRow = g.data;
  } catch (e) {}
  function rawVal(rowObj, key, cur) {
    return (rowObj && rowObj[key + '_' + cur] != null) ? +rowObj[key + '_' + cur] : null;
  }
  function effVal(key, cur) {
    var v = rawVal(own, key, cur);
    if (v == null) v = rawVal(globalRow, key, cur);
    if (v == null) v = TWP_PRICE_DEFAULTS[key][cur === 'irr' ? 0 : 1];
    return v;
  }
  host.innerHTML = '<h3 class="tw-title-sm" style="margin:1.4rem 0 .6rem">Your own prices 🏆</h3>' +
    '<div class="tw-linkcard"><div class="tw-link-main" style="width:100%">' +
    '<p class="muted" style="margin:.1rem 0 .6rem">You are 100% Certified, so your classes can carry your own prices ' +
    '(the platform commission stays 25%). Students see these prices on your card and at checkout. ' +
    (own ? 'You currently have your own prices.' : 'You are on the standard prices — saving creates your own.') + '</p>' +
    '<p class="muted" style="margin:.1rem 0 .6rem">Set your prices in <b>Toman</b> only. Dollar (CA$) prices for students ' +
    'outside Iran — and all group-class seat prices — are set by the Muse English team.</p>' +
    TWP_PRICE_KEYS.map(function (pk) {
      var k = pk[0];
      return '<div style="display:flex;gap:.6rem;align-items:center;flex-wrap:wrap;margin:.45rem 0">' +
        '<b style="min-width:180px">' + pk[1] + '</b>' +
        '<label class="muted">Toman <input type="number" min="0" step="1000" class="tw-input" id="twonb-' + k + '-irr" style="width:130px" value="' + effVal(k, 'irr') + '"></label></div>';
    }).join('') +
    '<button class="tw-btn tw-btn-orange" id="twonb-save" style="margin-top:.6rem">Save my prices</button> ' +
    (own ? '<button class="tw-btn" id="twonb-reset" style="margin-top:.6rem">Reset to standard prices</button> ' : '') +
    '<span class="muted" id="twonb-msg"></span>' +
    '</div></div>';
  var msg = host.querySelector('#twonb-msg');
  function fnMissing(e, fn) {
    var s = String((e && e.message) || e || '');
    return s.indexOf(fn) >= 0 || s.indexOf('Could not find the function') >= 0 || s.indexOf('PGRST202') >= 0;
  }
  function notEnabled(e) {
    return fnMissing(e, 'set_my_teacher_prices') || fnMissing(e, 'reset_my_teacher_prices');
  }
  var save = host.querySelector('#twonb-save');
  if (save) save.addEventListener('click', async function () {
    var irrVals = {};
    for (var i = 0; i < TWP_PRICE_KEYS.length; i++) {
      var k = TWP_PRICE_KEYS[i][0];
      var irr = parseInt(host.querySelector('#twonb-' + k + '-irr').value, 10);
      if (!(irr >= 0)) { if (msg) msg.textContent = 'Check the numbers first.'; return; }
      irrVals[k] = irr;
    }
    save.disabled = true;
    try {
      /* Preferred: IRR-only RPC — dollar/group columns stay as the admin set them. */
      var r = await sb.rpc('set_my_teacher_prices_irr', {
        p_trial_irr: irrVals.trial, p_single_irr: irrVals.single,
        p_pack4_irr: irrVals.pack4, p_pack8_irr: irrVals.pack8
      });
      if (r.error && fnMissing(r.error, 'set_my_teacher_prices_irr')) {
        /* Fallback until teacher-prices-irr-only.sql runs: the original
           RPC, with the current effective CA$ passed through unchanged. */
        var payload = {};
        TWP_PRICE_KEYS.forEach(function (pk) {
          var kk = pk[0];
          payload['p_' + kk + '_irr'] = irrVals[kk];
          payload['p_' + kk + '_cad'] = effVal(kk, 'cad');
        });
        r = await sb.rpc('set_my_teacher_prices', payload);
      }
      if (r.error) throw r.error;
      if (msg) msg.textContent = '✅ Saved — your prices are live.';
      save.disabled = false;
    } catch (e) {
      if (msg) msg.textContent = notEnabled(e)
        ? 'Premium pricing is not enabled yet — the admin needs to run teacher-onboarding.sql first.'
        : 'Could not save: ' + ((e && e.message) || e);
      save.disabled = false;
    }
  });
  var reset = host.querySelector('#twonb-reset');
  if (reset) reset.addEventListener('click', async function () {
    reset.disabled = true;
    try {
      /* IRR-only reset: clears just this teacher's Toman prices. The old
         reset_my_teacher_prices deletes the whole row — including the
         admin's dollar and group prices — so it is never used here. */
      var r = await sb.rpc('reset_my_teacher_prices_irr');
      if (r.error) throw r.error;
      twOnbPriceForm(host, tid);
    } catch (e) {
      if (msg) msg.textContent = fnMissing(e, 'reset_my_teacher_prices_irr')
        ? 'Reset is not enabled yet — the admin needs to run teacher-prices-irr-only.sql first.'
        : (notEnabled(e)
          ? 'Premium pricing is not enabled yet — the admin needs to run teacher-onboarding.sql first.'
          : 'Could not reset — try again.');
      reset.disabled = false;
    }
  });
}
