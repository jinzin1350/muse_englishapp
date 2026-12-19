/* ================= Teacher hub — 2026-12-12 =================
   The /teachers workspace pages a teacher uses every day: home, students,
   one student's report, homework (grouped), the new-homework wizard,
   class reports and the activity feed. Built in Persian (right-to-left) on
   2026-12-12; all English and left-to-right since 2026-12-13 (Alireza: the
   whole teacher dashboard in English). Placement, IELTS, classes, links and
   settings keep their existing pages (src/staff/26-portal.js, 22-teacher-classes.js).

   Data is read with the teacher's own session (RLS limits it to their
   students). Lists are paged (.range) and id lists are cut into chunks of
   100 so nothing is cut off at PostgREST's 1,000-row limit. Results are
   cached in state.th for the teacher being viewed; twSetViewTeacher and a
   new or deleted homework clear it. No database changes are needed. */

/* ---------------- small helpers ---------------- */

var TH_LEVELS = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
var TH_LEVEL_NAME = { a1: 'Beginner', a2: 'Elementary', b1: 'Intermediate', b2: 'Upper-Intermediate', c1: 'Advanced', c2: 'Proficient' };
/* scores.action values worth showing in the activity feed (frequent per-question actions are left out).
   The text follows the student's name in the feed ("Sara finished a grammar lesson"). */
var TH_EVENT_TXT = {
  grammar_topic_done: ['📘', 'finished a grammar lesson'],
  podcast_complete: ['🎧', 'listened to a podcast to the end'],
  scenario_done: ['💬', 'finished a role-play conversation'],
  shadowing_complete: ['🗣', 'finished a shadowing exercise'],
  word_milestone: ['📚', 'reached a new vocabulary milestone'],
  streak_7: ['🔥', 'practiced 7 days in a row'],
  summary_complete: ['✍️', 'finished a summary-writing exercise'],
  assignment_quiz: ['📝', 'answered a homework question']
};
function thCap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
var TH_EVENT_ACTIONS = ['grammar_topic_done', 'podcast_complete', 'scenario_done', 'shadowing_complete',
  'word_milestone', 'streak_7', 'summary_complete'];

function thN(n) {
  var v = Number(n) || 0;
  try { return v.toLocaleString('en-US'); } catch (e) { return String(v); }
}
function thPctTxt(p) { return p === null || p === undefined || isNaN(p) ? '—' : thN(Math.round(p)) + '%'; }
function thLvChip(l) {
  l = String(l || '').toLowerCase().split(',')[0];
  if (!l) return '<span class="th-lv th-lv-none">—</span>';
  return '<span class="th-lv th-lv-' + esc(l) + '" title="' + esc(TH_LEVEL_NAME[l] || '') + '">' + esc(l.toUpperCase()) + '</span>';
}
function thLvText(l) {
  l = String(l || '').toLowerCase();
  return l ? l.toUpperCase() + (TH_LEVEL_NAME[l] ? ' · ' + TH_LEVEL_NAME[l] : '') : 'No level';
}
function thName(s) { return (s && (s.display_name || (s.email || '').split('@')[0])) || 'Student'; }
/* Local calendar day (browser time zone) as YYYY-MM-DD */
function thDay(d) {
  var x = d instanceof Date ? d : new Date(d);
  if (isNaN(x.getTime())) return '';
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}
function thDaysAgoDay(n) { var d = new Date(); d.setDate(d.getDate() - n); return thDay(d); }
/* Short English date: "Dec 13", or "Sun, Dec 13" with the weekday */
function thJDate(d, withWeekday) {
  if (!d) return '—';
  var x = String(d).length <= 10 ? new Date(d + 'T12:00:00') : new Date(d);
  if (isNaN(x.getTime())) return '—';
  try {
    var o = { day: 'numeric', month: 'short' };
    if (withWeekday) o.weekday = 'short';
    return new Intl.DateTimeFormat('en-US', o).format(x);
  } catch (e) { return thDay(x); }
}
function thJTime(d) {
  var x = new Date(d);
  if (isNaN(x.getTime())) return '';
  try { return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(x); }
  catch (e) { return ''; }
}
function thAgo(d) {
  var n = twDaysSince(d);
  if (n === null) return 'never';
  if (n <= 0) return 'today';
  if (n === 1) return 'yesterday';
  if (n < 30) return thN(n) + ' days ago';
  return thJDate(d);
}
function thAgoTime(iso) {
  var ms = Date.now() - new Date(iso).getTime();
  if (isNaN(ms)) return '';
  var m = Math.floor(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return thN(m) + ' min ago';
  var h = Math.floor(m / 60);
  if (h < 24) return thN(h) + ' h ago';
  return thAgo(iso);
}
function thChunk(arr, n) { var out = []; for (var i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; }
/* Grammar topic title (English) */
function thTopicName(slug, fallback) {
  return thTopicEn(slug) || fallback || slug || '';
}
function thTopicEn(slug) { var t = V2_TOPICS[slug]; return t ? t.h1 : ''; }
/* Short title of a homework row, from its topic */
function thAsgTitle(a) {
  if (!a) return '';
  if (a.topic === 'vocab') return 'Vocabulary: ' + String(a.topic_label || a.title || '').replace(/^📚\s*/, '');
  if (a.topic === 'mixed' || a.topic === 'exam') return String(a.title || a.topic_label || 'Mixed test').replace(/^[📝📋]\s*/, '');
  var nm = thTopicName(a.topic, '');
  return nm || String(a.topic_label || a.title || '').replace(/^📝\s*/, '');
}
function thScoreClass(p) { return p === null || p === undefined ? 'th-sc-none' : (p >= 80 ? 'th-sc-good' : (p >= 50 ? 'th-sc-mid' : 'th-sc-low')); }
function thScoreChip(p) { return '<span class="th-sc ' + thScoreClass(p) + '">' + thPctTxt(p) + '</span>'; }
function thBar(p, cls) {
  p = Math.max(0, Math.min(100, Math.round(p || 0)));
  return '<span class="th-bar ' + (cls || '') + '"><i style="width:' + p + '%"></i></span>';
}
function thEmpty(ico, title, sub, btn) {
  return '<div class="th-empty"><div class="th-empty-ico">' + ico + '</div><b>' + title + '</b>' +
    (sub ? '<p>' + sub + '</p>' : '') + (btn || '') + '</div>';
}
function thLoading(msg) { return '<div class="th-loading"><span class="tw-spin"></span><span>' + (msg || 'Loading…') + '</span></div>'; }
function thHead(title, sub, actions) {
  return '<div class="th-head"><div><h1>' + title + '</h1>' + (sub ? '<p>' + sub + '</p>' : '') + '</div>' +
    (actions ? '<div class="th-head-act">' + actions + '</div>' : '') + '</div>';
}
function thBack(label, sec) { return '<button class="th-back" data-thgo="' + sec + '">← ' + label + '</button>'; }
/* Wire every [data-thgo] button inside a host to twShowSection */
function thWireGo(host) {
  Array.prototype.forEach.call(host.querySelectorAll('[data-thgo]'), function (b) {
    b.addEventListener('click', function () {
      var go = b.getAttribute('data-thgo');
      if (b.hasAttribute('data-thstu')) state.thStudentId = b.getAttribute('data-thstu');
      if (b.hasAttribute('data-thgroup')) state.thGroupKey = b.getAttribute('data-thgroup');
      if (b.hasAttribute('data-thprefill')) {
        try { state.thPrefill = JSON.parse(b.getAttribute('data-thprefill')); } catch (e) { state.thPrefill = null; }
      }
      twShowSection(go);
    });
  });
}
function thToast(msg) {
  var t = document.getElementById('th-toast');
  if (!t) { t = document.createElement('div'); t.id = 'th-toast'; t.className = 'th-toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on');
  clearTimeout(thToast._t); thToast._t = setTimeout(function () { t.classList.remove('on'); }, 2600);
}
/* True when an admin is looking at another teacher's students. Messages and
   nudges are sent as the signed-in user, so they are only offered to the teacher. */
function thActingForOther() {
  var v = state.twViewTeacher, me = state.teacher;
  return !!(v && (!me || v.user_id !== me.user_id));
}
/* Simple bar chart (SVG). vals: numbers; labels: short strings (shown every `every` bars).
   The date labels are HTML under the SVG, so they keep their shape when the chart stretches. */
function thBars(vals, labels, opts) {
  opts = opts || {};
  var W = 640, H = opts.h || 160, pad = 6, n = vals.length || 1;
  var max = Math.max.apply(null, vals.concat([1]));
  var bw = (W - 8) / n;
  var bars = vals.map(function (v, i) {
    var h = Math.round((H - pad - 6) * (v / max));
    var x = i * bw + bw * 0.15 + 4; /* left to right: oldest on the left */
    return '<rect x="' + x.toFixed(1) + '" y="' + (H - pad - h) + '" width="' + (bw * 0.7).toFixed(1) + '" height="' + Math.max(h, v > 0 ? 2 : 0) +
      '" rx="3" class="' + (opts.cls || 'th-chart-bar') + '"><title>' + esc(labels[i] || '') + ': ' + thN(v) + (opts.unit || '') + '</title></rect>';
  }).join('');
  var every = Math.max(1, Math.ceil(n / 8));
  var ticks = labels.map(function (l, i) {
    var last = i === n - 1;
    if (i % every !== 0 && !(last && (n - 1) % every >= every / 2)) return '';   /* the last day only when it has room */
    var x = i === 0 ? bw * 0.15 + 4 : (last && i ? i * bw + bw * 0.85 + 4 : (i + 0.5) * bw + 4);
    return '<span class="th-tk' + (i === 0 ? ' th-tk-first' : (last ? ' th-tk-last' : '')) + '" style="left:' + (x / W * 100).toFixed(2) + '%">' + esc(l) + '</span>';
  }).join('');
  return '<div class="th-chartbox"><svg class="th-chart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img">' +
    '<line x1="0" x2="' + W + '" y1="' + (H - pad) + '" y2="' + (H - pad) + '" class="th-chart-axis"/>' + bars + '</svg>' +
    '<div class="th-chart-ticks">' + ticks + '</div></div>';
}
/* CSV download with a BOM so Excel opens names written in Persian correctly */
function thCsv(name, rows) {
  var csv = rows.map(function (r) {
    return r.map(function (v) {
      var s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(',');
  }).join('\n');
  var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/* ---------------- data ---------------- */

function thTeacherId() { var t = twEffTeacher(); return (t && t.user_id) || tchViewId(); }
function thCache() {
  var key = thTeacherId();
  /* refetch after two minutes so homework sent from elsewhere (planner, scheduler) shows up */
  if (state.th && state.th.at && Date.now() - state.th.at > 120000) state.th = null;
  if (!state.th || state.th.key !== key) state.th = { key: key, asgDays: 0, assigns: [], results: {}, resLoaded: {}, daily: null, dailyFrom: null, events: null, eventsFrom: null, at: Date.now() };
  return state.th;
}
function thInvalidate() { state.th = null; state.twAssignments = null; }
/* Page through a query builder (from, to) => query, 1,000 rows at a time */
async function thPaged(build, cap) {
  var all = [], from = 0, PAGE = 1000;
  cap = cap || 20000;
  for (;;) {
    var r = await build(from, from + PAGE - 1);
    if (r.error) throw r.error;
    var rows = r.data || [];
    all = all.concat(rows);
    if (rows.length < PAGE || all.length >= cap) break;
    from += PAGE;
  }
  return all;
}
/* Homework rows of this teacher created in the last `days` days, plus every scheduled one */
async function thAssigns(days) {
  var c = thCache();
  if (c.asgDays >= days) return c.assigns;
  var since = new Date(Date.now() - days * 86400000).toISOString();
  var tid = thTeacherId();
  var cols = 'id,kind,title,level,topic,topic_label,question_count,student_ids,note,deadline,created_at,send_at,status,send_tz';
  var rows = await thPaged(function (a, b) {
    return sb.from('assignments').select(cols).eq('teacher_id', tid).gte('created_at', since)
      .order('created_at', { ascending: false }).range(a, b);
  });
  var seen = {};
  rows.forEach(function (r) { seen[r.id] = 1; });
  try {
    var sch = await sb.from('assignments').select(cols).eq('teacher_id', tid).eq('status', 'scheduled').limit(500);
    (sch.data || []).forEach(function (r) { if (!seen[r.id]) rows.push(r); });
  } catch (e) {}
  c.assigns = rows; c.asgDays = days;
  return rows;
}
/* Results for these homework ids (cached per id) */
async function thResults(ids) {
  var c = thCache();
  var need = ids.filter(function (id) { return !c.resLoaded[id]; });
  var chunks = thChunk(need, 100);
  for (var i = 0; i < chunks.length; i++) {
    var ch = chunks[i];
    var rows = await thPaged(function (a, b) {
      return sb.from('assignment_results').select('assignment_id,student_id,score,total,answers,completed_at')
        .in('assignment_id', ch).range(a, b);
    });
    ch.forEach(function (id) { c.resLoaded[id] = 1; if (!c.results[id]) c.results[id] = []; });
    rows.forEach(function (r) { (c.results[r.assignment_id] = c.results[r.assignment_id] || []).push(r); });
  }
  return c.results;
}
/* daily_stats rows of all students since `fromDay` */
async function thDaily(fromDay) {
  var c = thCache();
  if (c.daily && c.dailyFrom <= fromDay) return c.daily.filter(function (r) { return r.day >= fromDay; });
  var ids = (await twGetStudents()).map(function (s) { return s.user_id; });
  var out = [];
  var chunks = thChunk(ids, 100);
  for (var i = 0; i < chunks.length; i++) {
    var ch = chunks[i];
    var rows = await thPaged(function (a, b) {
      return sb.from('daily_stats').select('user_id,day,seconds_in_app,lessons_opened,quizzes_completed,xp_earned,podcast_seconds')
        .in('user_id', ch).gte('day', fromDay).order('day', { ascending: true }).range(a, b);
    });
    out = out.concat(rows);
  }
  c.daily = out; c.dailyFrom = fromDay;
  return out;
}
/* Milestone events (scores) of all students since an ISO time */
async function thEvents(sinceIso) {
  var c = thCache();
  if (c.events && c.eventsFrom <= sinceIso) return c.events.filter(function (e) { return e.created_at >= sinceIso; });
  var ids = (await twGetStudents()).map(function (s) { return s.user_id; });
  var out = [];
  var chunks = thChunk(ids, 100);
  for (var i = 0; i < chunks.length; i++) {
    var ch = chunks[i];
    try {
      var rows = await thPaged(function (a, b) {
        return sb.from('scores').select('user_id,action,ref,points,created_at').in('user_id', ch)
          .in('action', TH_EVENT_ACTIONS).gte('created_at', sinceIso)
          .order('created_at', { ascending: false }).range(a, b);
      }, 3000);
      out = out.concat(rows);
    } catch (e) {}
  }
  c.events = out; c.eventsFrom = sinceIso;
  return out;
}
/* Load what the topic titles need (the grammar topic index) */
async function thMeta() {
  await loadV2Index();
}

/* ---------------- derived data ---------------- */

function thSentAt(a) { return a.send_at || a.created_at; }
function thIsScheduled(a) { return a.status === 'scheduled'; }
function thResPct(r) { return r && r.total ? (r.score / r.total) * 100 : null; }
/* Rows of the same homework (same title) that reached students on the same day are one group:
   the weekly planner and the scheduler write one row per time zone or per student. */
function thGroupKey(a) { return (thIsScheduled(a) ? 'S|' : '') + (a.title || a.topic_label || a.id) + '|' + thDay(thSentAt(a)); }
function thGroups(assigns, results) {
  var map = {}, list = [];
  var today = thDay(new Date());
  assigns.forEach(function (a) {
    var k = thGroupKey(a);
    var g = map[k];
    if (!g) {
      g = map[k] = { key: k, title: thAsgTitle(a), titleEn: a.topic_label || a.title, topic: a.topic, level: a.level,
        day: thDay(thSentAt(a)), sentAt: thSentAt(a), scheduled: thIsScheduled(a), deadline: a.deadline,
        rows: [], students: {}, recipients: 0, done: 0, pctSum: 0, pctN: 0, qCount: a.question_count || 0 };
      list.push(g);
    }
    g.rows.push(a);
    if (a.deadline && (!g.deadline || a.deadline > g.deadline)) g.deadline = a.deadline;
    if (thSentAt(a) > g.sentAt) g.sentAt = thSentAt(a);
    var res = {};
    (results[a.id] || []).forEach(function (r) { res[r.student_id] = r; });
    (a.student_ids || []).forEach(function (sid) {
      if (g.students[sid]) return;
      var r = res[sid] || null;
      g.students[sid] = { aid: a.id, res: r };
      g.recipients++;
      if (r) { g.done++; var p = thResPct(r); if (p !== null) { g.pctSum += p; g.pctN++; } }
    });
  });
  list.forEach(function (g) {
    g.avg = g.pctN ? g.pctSum / g.pctN : null;
    g.rate = g.recipients ? (g.done / g.recipients) * 100 : 0;
    g.overdue = !g.scheduled && g.deadline && g.deadline < today && g.done < g.recipients;
    g.state = g.scheduled ? 'scheduled' : (g.done >= g.recipients && g.recipients ? 'done' : (g.overdue ? 'overdue' : 'open'));
  });
  list.sort(function (a, b) { return String(b.sentAt).localeCompare(String(a.sentAt)); });
  return list;
}
/* Per-student homework totals over sent rows */
function thHwByStudent(assigns, results) {
  var by = {};
  assigns.forEach(function (a) {
    if (thIsScheduled(a)) return;
    var res = {};
    (results[a.id] || []).forEach(function (r) { res[r.student_id] = r; });
    (a.student_ids || []).forEach(function (sid) {
      var s = by[sid] || (by[sid] = { got: 0, done: 0, pctSum: 0, pctN: 0, last: null, items: [] });
      s.got++;
      var r = res[sid];
      if (r) {
        s.done++;
        var p = thResPct(r); if (p !== null) { s.pctSum += p; s.pctN++; }
        if (!s.last || r.completed_at > s.last) s.last = r.completed_at;
      }
      s.items.push({ a: a, res: r || null });
    });
  });
  Object.keys(by).forEach(function (k) { var s = by[k]; s.avg = s.pctN ? s.pctSum / s.pctN : null; s.rate = s.got ? s.done / s.got * 100 : null; });
  return by;
}
/* Per-student study totals from daily_stats rows */
function thStudyByStudent(rows) {
  var by = {};
  rows.forEach(function (r) {
    var s = by[r.user_id] || (by[r.user_id] = { days: 0, sec: 0, lessons: 0, quizzes: 0, xp: 0, podSec: 0, dayMap: {} });
    var active = (r.seconds_in_app || 0) > 0 || (r.lessons_opened || 0) > 0 || (r.quizzes_completed || 0) > 0 || (r.xp_earned || 0) > 0;
    if (active && !s.dayMap[r.day]) { s.days++; s.dayMap[r.day] = 0; }
    if (active) s.dayMap[r.day] += (r.seconds_in_app || 0);
    s.sec += r.seconds_in_app || 0; s.lessons += r.lessons_opened || 0; s.quizzes += r.quizzes_completed || 0;
    s.xp += r.xp_earned || 0; s.podSec += r.podcast_seconds || 0;
  });
  return by;
}
/* Accuracy per grammar point from stored answers: [{id, title, topic, n, ok, pct}] (weakest first) */
function thWeakPoints(resultsList, minN) {
  var pts = {};
  resultsList.forEach(function (r) {
    (r.answers || []).forEach(function (a) {
      var ok = twAnsIsCorrect(a);
      (a.points || []).forEach(function (pid) {
        var p = pts[pid] || (pts[pid] = { id: pid, n: 0, ok: 0 });
        p.n++; if (ok) p.ok++;
      });
    });
  });
  var info = thPointIndex();
  return Object.keys(pts).map(function (k) {
    var p = pts[k]; var inf = info[k] || {};
    p.pct = p.n ? p.ok / p.n * 100 : 0; p.title = inf.title || k; p.topic = inf.topic || ''; p.level = inf.level || '';
    return p;
  }).filter(function (p) { return p.n >= (minN || 3); }).sort(function (a, b) { return a.pct - b.pct || b.n - a.n; });
}
function thPointIndex() {
  if (thPointIndex._c && thPointIndex._n === Object.keys(V2_TOPICS).length) return thPointIndex._c;
  var m = {};
  Object.keys(V2_TOPICS).forEach(function (slug) {
    (V2_TOPICS[slug].points || []).forEach(function (p) { m[p.id] = { title: p.title, level: p.level, topic: slug }; });
  });
  thPointIndex._c = m; thPointIndex._n = Object.keys(V2_TOPICS).length;
  return m;
}
/* Everything the home, students and reports pages share, for a period of `days` */
async function thBundle(days) {
  await thMeta();
  var students = await twGetStudents();
  var assigns = await thAssigns(Math.max(days, 30));
  var since = new Date(Date.now() - days * 86400000).toISOString();
  var inPeriod = assigns.filter(function (a) { return thSentAt(a) >= since || thIsScheduled(a); });
  var results = await thResults(inPeriod.map(function (a) { return a.id; }));
  var daily = await thDaily(thDaysAgoDay(days - 1));
  return { days: days, students: students, assigns: inPeriod, results: results, daily: daily,
    hw: thHwByStudent(inPeriod, results), study: thStudyByStudent(daily) };
}

/* ---------------- shared actions: nudge, message, level ---------------- */

async function thNudge(sid, btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
  try {
    var r = await sb.rpc('send_nudge', { p_student: sid });
    if (r.error) throw r.error;
    if (btn) btn.textContent = r.data === true ? 'Reminder sent ✓' : 'Already reminded today';
    return r.data === true;
  } catch (e) {
    if (btn) { btn.textContent = 'Not sent'; btn.disabled = false; }
    return false;
  }
}
function thMessageModal(s) {
  showModal('<div class="th-modal"><div class="modal-ico">💬</div>' +
    '<h2>Message to ' + esc(thName(s)) + '</h2>' +
    '<p class="muted">It shows up in the student\u2019s inbox in the app.</p>' +
    '<textarea id="th-msg" rows="4" maxlength="500" class="th-input" dir="auto" placeholder="e.g. Great effort this week! Don\u2019t forget today\u2019s homework."></textarea>' +
    '<div class="th-err" id="th-msg-err"></div>' +
    '<div class="th-modal-act"><button class="tw-btn tw-btn-orange" id="th-msg-send">Send message</button>' +
    '<button class="tw-btn tw-btn-ghost" data-action="modal-close">Cancel</button></div></div>');
  setTimeout(function () {
    var ta = document.getElementById('th-msg'); if (ta) ta.focus();
    var b = document.getElementById('th-msg-send');
    if (b) b.addEventListener('click', async function () {
      var body = (ta.value || '').trim(), err = document.getElementById('th-msg-err');
      if (!body) { err.textContent = 'Write your message first.'; return; }
      b.disabled = true; b.textContent = 'Sending…';
      try {
        var r = await sb.rpc('send_teacher_message', { p_student: s.user_id, p_body: body });
        if (r.error) throw r.error;
        if (r.data !== true) throw new Error('x');
        closeModal(); thToast('Message sent to ' + thName(s) + '.');
      } catch (e) {
        err.textContent = 'The message wasn\u2019t sent. Check your connection and try again.';
        b.disabled = false; b.textContent = 'Send message';
      }
    });
  }, 80);
}
async function thSetLevel(s, lv, msgEl) {
  try {
    var r = await sb.rpc('set_student_level', { p_student: s.user_id, p_level: lv });
    if (r.error) throw r.error;
    if (r.data !== true) throw new Error('x');
    s.level = lv;
    if (msgEl) { msgEl.textContent = 'Saved ✓'; msgEl.className = 'th-ok'; }
  } catch (e) {
    if (msgEl) { msgEl.textContent = 'Not saved'; msgEl.className = 'th-err'; }
  }
}

/* ---------------- page: home ---------------- */

async function thPageHome(c) {
  var t = twEffTeacher();
  var nm = (t && t.display_name) || (state.user && state.user.displayName) || '';
  c.innerHTML = thHead('Hi' + (nm ? ', ' + esc(nm.split(' ')[0]) : '') + ' 👋', 'Today is ' + thJDate(new Date(), true)) +
    '<div class="th-quick">' +
      '<button class="th-qbtn th-qbtn-main" data-thgo="new-homework"><span>➕</span><b>New homework</b><small>For one student or the whole class</small></button>' +
      '<button class="th-qbtn" data-thgo="reports"><span>📊</span><b>Class report</b><small>Progress, scores, weak spots</small></button>' +
      '<button class="th-qbtn" data-thgo="activity"><span>⚡</span><b>Activity</b><small>Who did what, and when</small></button>' +
      '<button class="th-qbtn" data-thgo="links"><span>🔗</span><b>Invite students</b><small>Sign-up and placement links</small></button>' +
    '</div><div id="tw-onb-host"></div><div id="th-home-body">' + thLoading() + '</div>';
  thWireGo(c);
  /* Onboarding card: tier, progress, checklist, bring-your-own-students
     (src/staff/29-teacher-onboarding.js). Renders independently of the bundle
     below so a brand-new teacher with zero students still sees it. */
  twOnbRenderHomeCard(document.getElementById('tw-onb-host'));
  var host = document.getElementById('th-home-body');
  var B;
  try { B = await thBundle(14); } catch (e) { host.innerHTML = thEmpty('⚠️', 'Couldn\u2019t load the data', esc((e && e.message) || '')); return; }
  if (!document.body.contains(host)) return;
  var S = B.students;
  if (!S.length) {
    host.innerHTML = thEmpty('👋', 'No students yet', 'Send your invite link to your students. Everyone who signs up with it shows up here.',
      '<button class="tw-btn tw-btn-orange" data-thgo="links">Get your invite link</button>');
    thWireGo(host); return;
  }
  var today = thDay(new Date()), d7 = thDaysAgoDay(6);
  var activeToday = 0, active7 = 0;
  var s7 = thStudyByStudent(B.daily.filter(function (r) { return r.day >= d7; }));
  S.forEach(function (s) {
    var st = s7[s.user_id];
    if (st && st.days) active7++;
    if (st && st.dayMap[today] !== undefined) activeToday++;
  });
  var since7 = new Date(Date.now() - 7 * 86400000).toISOString();
  var hw7 = thHwByStudent(B.assigns.filter(function (a) { return thSentAt(a) >= since7; }), B.results);
  var got = 0, done = 0, pS = 0, pN = 0;
  Object.keys(hw7).forEach(function (k) { got += hw7[k].got; done += hw7[k].done; pS += hw7[k].pctSum; pN += hw7[k].pctN; });
  var groups = thGroups(B.assigns, B.results);
  /* needs attention: got homework in 14 days and did none, or quiet for a week after being active */
  var attention = [];
  S.forEach(function (s) {
    var h = B.hw[s.user_id], gap = twDaysSince(s.last_active);
    var why = [];
    if (h && h.got >= 2 && h.done === 0) why.push(thN(h.got) + ' homework, none done');
    else if (h && h.avg !== null && h.pctN >= 2 && h.avg < 50) why.push('average score ' + thPctTxt(h.avg));
    if (gap !== null && gap >= 7 && gap <= 45) why.push('away for ' + thN(gap) + ' days');
    if (why.length) attention.push({ s: s, why: why, w: (gap || 0) + (h ? h.got - h.done : 0) * 3 });
  });
  attention.sort(function (a, b) { return b.w - a.w; });
  var kpi = function (ico, val, label, sub, cls) {
    return '<div class="th-kpi ' + (cls || '') + '"><span class="th-kpi-ico">' + ico + '</span><b>' + val + '</b><span>' + label + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>';
  };
  var ro = thActingForOther();
  host.innerHTML =
    '<div class="th-kpis">' +
      kpi('👥', thN(S.length), 'Students', thN(active7) + ' active this week') +
      kpi('🟢', thN(activeToday), 'Active today', thPctTxt(S.length ? activeToday / S.length * 100 : 0) + ' of the class') +
      kpi('📝', got ? thPctTxt(done / got * 100) : '—', 'Homework done (7 days)', got ? thN(done) + ' of ' + thN(got) + ' sent' : 'No homework sent this week') +
      kpi('🎯', pN ? thPctTxt(pS / pN) : '—', 'Average homework score', pN ? 'Across ' + thN(pN) + ' completed' : 'No scores yet') +
    '</div>' +
    '<div class="th-grid2">' +
      '<section class="th-card"><div class="th-card-h"><h2>⚠️ Needs attention</h2><small>Last 14 days</small></div>' +
        (attention.length ? '<div class="th-list">' + attention.slice(0, 7).map(function (x) {
          return '<div class="th-li"><button class="th-li-main" data-thgo="student" data-thstu="' + x.s.user_id + '">' +
            twAvatar(thName(x.s)) + '<span><b>' + esc(thName(x.s)) + '</b><small>' + x.why.map(esc).join(' · ') + '</small></span></button>' +
            (ro ? '' : '<button class="th-mini" data-thnudge="' + x.s.user_id + '">🔔 Remind</button>') + '</div>';
        }).join('') + '</div>' + (attention.length > 7 ? '<button class="th-link" data-thgo="students">All ' + thN(attention.length) + ' on the Students page →</button>' : '')
        : thEmpty('🎉', 'All good', 'Nobody is behind on homework or has been away for a while.')) +
      '</section>' +
      '<section class="th-card"><div class="th-card-h"><h2>⚡ Latest activity</h2><button class="th-link" data-thgo="activity">All →</button></div>' +
        '<div id="th-home-feed">' + thLoading() + '</div></section>' +
    '</div>' +
    '<section class="th-card"><div class="th-card-h"><h2>📝 Recent homework</h2><button class="th-link" data-thgo="homework">All homework →</button></div>' +
      (groups.length ? thGroupListHTML(groups.slice(0, 6)) : thEmpty('📝', 'No homework sent yet', 'Use \u201cNew homework\u201d to make a grammar homework for your class in seconds.',
        '<button class="tw-btn tw-btn-orange" data-thgo="new-homework">➕ New homework</button>')) +
    '</section>';
  thWireGo(host);
  thWireGroupList(host);
  Array.prototype.forEach.call(host.querySelectorAll('[data-thnudge]'), function (b) {
    b.addEventListener('click', function () { thNudge(b.getAttribute('data-thnudge'), b); });
  });
  thFillFeed(document.getElementById('th-home-feed'), 8);
}

/* ---------------- homework group list (home + homework page) ---------------- */

function thStateChip(g) {
  if (g.state === 'scheduled') return '<span class="th-chip th-chip-purple">⏰ Scheduled</span>';
  if (g.state === 'done') return '<span class="th-chip th-chip-green">✓ All done</span>';
  if (g.state === 'overdue') return '<span class="th-chip th-chip-red">Overdue</span>';
  return '<span class="th-chip th-chip-orange">In progress</span>';
}
function thGroupListHTML(groups) {
  return '<div class="th-hwlist">' + groups.map(function (g) {
    return '<button class="th-hw" data-thgk="' + esc(g.key) + '">' +
      '<span class="th-hw-ico">' + (g.topic === 'vocab' ? '📚' : (g.topic === 'mixed' || g.topic === 'exam' ? '📋' : '📘')) + '</span>' +
      '<span class="th-hw-main"><b>' + esc(g.title) + '</b>' +
        '<small>' + thLvChip(g.level) + ' ' + (g.scheduled ? 'Sends ' + thJDate(g.sentAt, true) + ' at ' + thJTime(g.sentAt) : thJDate(g.day)) +
        ' · ' + thN(g.recipients) + ' students' + (g.deadline ? ' · due ' + thJDate(g.deadline) : '') + '</small></span>' +
      '<span class="th-hw-prog">' + (g.scheduled ? '' : '<span class="th-hw-n">' + thN(g.done) + '/' + thN(g.recipients) + '</span>' + thBar(g.rate)) + '</span>' +
      '<span class="th-hw-sc">' + (g.scheduled ? '' : thScoreChip(g.avg)) + '</span>' +
      '<span class="th-hw-st">' + thStateChip(g) + '</span></button>';
  }).join('') + '</div>';
}
function thWireGroupList(host) {
  Array.prototype.forEach.call(host.querySelectorAll('[data-thgk]'), function (b) {
    b.addEventListener('click', function () { state.thGroupKey = b.getAttribute('data-thgk'); twShowSection('hw-group'); });
  });
}

/* ---------------- page: students ---------------- */

async function thPageStudents(c) {
  var ro = thActingForOther();
  c.innerHTML = thHead('Students', 'Everyone who signed up with your link. Click a student to see their full report.',
      '<button class="tw-btn tw-btn-ghost tw-btn-sm" id="th-st-csv">⬇ Export to Excel</button>' +
      '<button class="tw-btn tw-btn-orange tw-btn-sm" data-thgo="new-homework">➕ New homework</button>') +
    '<div id="th-st-body">' + thLoading() + '</div>';
  thWireGo(c);
  var host = document.getElementById('th-st-body');
  var B;
  try { B = await thBundle(30); } catch (e) { host.innerHTML = thEmpty('⚠️', 'Couldn\u2019t load the data', esc((e && e.message) || '')); return; }
  if (!document.body.contains(host)) return;
  if (state.twStudentsError) { host.innerHTML = '<div class="tw-errbox">Couldn\u2019t load the student list: ' + esc(state.twStudentsError) + '</div>'; return; }
  if (!B.students.length) {
    host.innerHTML = thEmpty('👋', 'No students yet', 'Send your invite link to your students.', '<button class="tw-btn tw-btn-orange" data-thgo="links">Get your invite link</button>');
    thWireGo(host); return;
  }
  var d7 = thDaysAgoDay(6);
  var s7 = thStudyByStudent(B.daily.filter(function (r) { return r.day >= d7; }));
  var rows = B.students.map(function (s) {
    var st = s7[s.user_id] || {}, h = B.hw[s.user_id] || {};
    return { s: s, name: thName(s), level: String(s.level || '').toLowerCase(), gap: twDaysSince(s.last_active),
      days7: st.days || 0, min7: Math.round((st.sec || 0) / 60), got: h.got || 0, done: h.done || 0,
      rate: h.got ? h.done / h.got * 100 : null, avg: h.avg === undefined ? null : h.avg, streak: s.current_streak || 0 };
  });
  var f = state.thStuFilter || (state.thStuFilter = { q: '', lv: '', st: '', sort: 'gap', dir: 1, shown: 60 });
  var sel = state.thStuSel || (state.thStuSel = {});
  var lvCounts = {};
  rows.forEach(function (r) { lvCounts[r.level || ''] = (lvCounts[r.level || ''] || 0) + 1; });
  host.innerHTML =
    '<div class="th-filters">' +
      '<input class="th-input th-search" id="th-st-q" placeholder="🔍 Search name or email" value="' + esc(f.q) + '">' +
      '<select class="th-input" id="th-st-lv"><option value="">All levels</option>' + TH_LEVELS.filter(function (l) { return lvCounts[l]; }).map(function (l) {
        return '<option value="' + l + '"' + (f.lv === l ? ' selected' : '') + '>' + thLvText(l) + ' (' + thN(lvCounts[l]) + ')</option>';
      }).join('') + (lvCounts[''] ? '<option value="none"' + (f.lv === 'none' ? ' selected' : '') + '>No level (' + thN(lvCounts['']) + ')</option>' : '') + '</select>' +
      '<select class="th-input" id="th-st-st">' + [['', 'Everyone'], ['active', 'Active in the last 7 days'], ['quiet', 'Away 7+ days'], ['nohw', 'Has unfinished homework'], ['low', 'Average score under 50%']].map(function (o) {
        return '<option value="' + o[0] + '"' + (f.st === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select>' +
    '</div>' +
    '<div class="th-selbar" id="th-selbar" hidden><span id="th-selcount"></span>' +
      '<button class="tw-btn tw-btn-orange tw-btn-sm" id="th-sel-assign">📝 Homework for these</button>' +
      '<button class="tw-btn tw-btn-ghost tw-btn-sm" id="th-sel-clear">Clear selection</button></div>' +
    '<div class="th-tablewrap"><table class="th-table"><thead><tr>' +
      '<th class="th-c-chk"><input type="checkbox" id="th-st-all" title="Select all"></th>' +
      [['name', 'Student'], ['level', 'Level'], ['gap', 'Last active'], ['days7', 'Active days (7 d)'], ['min7', 'Study time (7 d)'],
        ['rate', 'Homework (30 d)'], ['avg', 'Avg score'], ['streak', 'Streak']].map(function (h) {
        return '<th data-thsort="' + h[0] + '" class="' + (f.sort === h[0] ? 'on' : '') + '">' + h[1] + (f.sort === h[0] ? (f.dir > 0 ? ' ▾' : ' ▴') : '') + '</th>';
      }).join('') + '</tr></thead><tbody id="th-st-tbody"></tbody></table></div>' +
    '<div id="th-st-more"></div>';
  function visible() {
    var q = f.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (q && (r.name + ' ' + (r.s.email || '')).toLowerCase().indexOf(q) === -1) return false;
      if (f.lv === 'none' ? r.level : (f.lv && r.level !== f.lv)) return false;
      if (f.st === 'active' && !r.days7) return false;
      if (f.st === 'quiet' && !(r.gap === null || r.gap >= 7)) return false;
      if (f.st === 'nohw' && !(r.got > r.done)) return false;
      if (f.st === 'low' && !(r.avg !== null && r.avg < 50)) return false;
      return true;
    });
    var k = f.sort, d = f.dir;
    list.sort(function (a, b) {
      var x = a[k], y = b[k];
      if (k === 'gap') { x = x === null ? 1e9 : x; y = y === null ? 1e9 : y; return (x - y) * d; }
      if (k === 'name' || k === 'level') return String(x).localeCompare(String(y), 'en') * d;
      x = x === null ? -1 : x; y = y === null ? -1 : y;
      return (y - x) * d;
    });
    return list;
  }
  function paint() {
    var list = visible();
    var shown = list.slice(0, f.shown);
    document.getElementById('th-st-tbody').innerHTML = shown.length ? shown.map(function (r) {
      return '<tr class="th-tr" data-sid="' + r.s.user_id + '">' +
        '<td class="th-c-chk"><input type="checkbox" class="th-st-chk" value="' + r.s.user_id + '"' + (sel[r.s.user_id] ? ' checked' : '') + '></td>' +
        '<td><span class="th-who">' + twAvatar(r.name) + '<span><b>' + esc(r.name) + '</b><small dir="ltr">' + esc(r.s.email || '') + '</small></span></span></td>' +
        '<td>' + thLvChip(r.level) + '</td>' +
        '<td><span class="th-dot ' + (r.gap === null || r.gap >= 7 ? 'th-dot-red' : (r.gap <= 1 ? 'th-dot-green' : 'th-dot-orange')) + '"></span>' + thAgo(r.s.last_active) + '</td>' +
        '<td>' + thN(r.days7) + ' <small class="th-muted">of 7</small></td>' +
        '<td>' + (r.min7 ? thN(r.min7) + ' min' : '—') + '</td>' +
        '<td>' + (r.got ? '<span class="th-hwcell">' + thN(r.done) + '/' + thN(r.got) + thBar(r.rate) + '</span>' : '<span class="th-muted">No homework</span>') + '</td>' +
        '<td>' + thScoreChip(r.avg) + '</td>' +
        '<td>' + (r.streak ? '🔥 ' + thN(r.streak) : '—') + '</td></tr>';
    }).join('') : '<tr><td colspan="9">' + thEmpty('🔍', 'No one matches these filters') + '</td></tr>';
    var more = document.getElementById('th-st-more');
    more.innerHTML = list.length > f.shown ? '<button class="tw-btn tw-btn-ghost tw-btn-block" id="th-st-morebtn">Show more (' + thN(list.length - f.shown) + ' more)</button>'
      : '<p class="th-muted th-center">' + thN(list.length) + ' students</p>';
    var mb = document.getElementById('th-st-morebtn');
    if (mb) mb.addEventListener('click', function () { f.shown += 100; paint(); });
    paintSel();
  }
  function paintSel() {
    var n = Object.keys(sel).length;
    document.getElementById('th-selbar').hidden = !n || ro;
    document.getElementById('th-selcount').textContent = thN(n) + ' selected';
  }
  document.getElementById('th-st-q').addEventListener('input', function () { f.q = this.value; f.shown = 60; paint(); });
  document.getElementById('th-st-lv').addEventListener('change', function () { f.lv = this.value; f.shown = 60; paint(); });
  document.getElementById('th-st-st').addEventListener('change', function () { f.st = this.value; f.shown = 60; paint(); });
  Array.prototype.forEach.call(host.querySelectorAll('[data-thsort]'), function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-thsort');
      if (f.sort === k) f.dir = -f.dir; else { f.sort = k; f.dir = 1; }
      thPageStudentsRepaintHead(host, f); paint();
    });
  });
  document.getElementById('th-st-all').addEventListener('change', function () {
    var on = this.checked;
    visible().forEach(function (r) { if (on) sel[r.s.user_id] = 1; else delete sel[r.s.user_id]; });
    paint();
  });
  document.getElementById('th-st-tbody').addEventListener('click', function (e) {
    var cb = e.target.closest('.th-st-chk');
    if (cb) { if (cb.checked) sel[cb.value] = 1; else delete sel[cb.value]; paintSel(); e.stopPropagation(); return; }
    if (e.target.closest('.th-c-chk')) return;
    var tr = e.target.closest('.th-tr');
    if (tr) { state.thStudentId = tr.getAttribute('data-sid'); twShowSection('student'); }
  });
  document.getElementById('th-sel-assign').addEventListener('click', function () {
    state.thPrefill = { students: Object.keys(sel) }; twShowSection('new-homework');
  });
  document.getElementById('th-sel-clear').addEventListener('click', function () {
    Object.keys(sel).forEach(function (k) { delete sel[k]; }); paint();
  });
  document.getElementById('th-st-csv').addEventListener('click', function () {
    var out = [['Name', 'Email', 'Level', 'Last active', 'Active days (7 days)', 'Study minutes (7 days)', 'Homework received (30 days)', 'Homework done', 'Average score %', 'Streak days']];
    visible().forEach(function (r) {
      out.push([r.name, r.s.email || '', (r.level || '').toUpperCase(), r.s.last_active || '', r.days7, r.min7, r.got, r.done,
        r.avg === null ? '' : Math.round(r.avg), r.streak]);
    });
    thCsv('students-' + thDay(new Date()) + '.csv', out);
  });
  paint();
}
function thPageStudentsRepaintHead(host, f) {
  Array.prototype.forEach.call(host.querySelectorAll('[data-thsort]'), function (th) {
    var k = th.getAttribute('data-thsort');
    th.classList.toggle('on', k === f.sort);
    th.textContent = th.textContent.replace(/ [▾▴]$/, '') + (k === f.sort ? (f.dir > 0 ? ' ▾' : ' ▴') : '');
  });
}

/* ---------------- page: one student ---------------- */

async function thPageStudent(c) {
  var students = await twGetStudents();
  var s = students.filter(function (x) { return x.user_id === state.thStudentId; })[0];
  if (!s) { c.innerHTML = thBack('Students', 'students') + thEmpty('🔍', 'Student not found'); thWireGo(c); return; }
  var ro = thActingForOther();
  var nm = thName(s);
  c.innerHTML = thBack('Students', 'students') +
    '<div class="th-prof">' + twAvatar(nm, 'th-av-xl') +
      '<div class="th-prof-main"><h1>' + esc(nm) + '</h1>' +
        '<p><span dir="ltr">' + esc(s.email || '') + '</span></p>' +
        '<div class="th-prof-tags">' + thLvChip(s.level) + '<span class="th-chip">' + (s.current_streak ? '🔥 ' + thN(s.current_streak) + '-day streak' : 'No streak') + '</span>' +
        '<span class="th-chip">Last active: ' + thAgo(s.last_active) + '</span></div></div>' +
      '<div class="th-prof-act">' +
        '<button class="tw-btn tw-btn-orange tw-btn-sm" data-thgo="new-homework" data-thprefill=\'' + esc(JSON.stringify({ students: [s.user_id] })) + '\'>📝 Give homework</button>' +
        (ro ? '' : '<button class="tw-btn tw-btn-white tw-btn-sm" id="th-p-msg">💬 Message</button><button class="tw-btn tw-btn-white tw-btn-sm" id="th-p-nudge">🔔 Remind</button>') +
        '<label class="th-lvset">Level: <select class="th-input" id="th-p-lv">' + TH_LEVELS.map(function (l) {
          return '<option value="' + l + '"' + (String(s.level || '').toLowerCase() === l ? ' selected' : '') + '>' + thLvText(l) + '</option>';
        }).join('') + '</select><span id="th-p-lvmsg"></span></label>' +
      '</div></div>' +
    '<div id="th-p-body">' + thLoading() + '</div>';
  thWireGo(c);
  var mb = document.getElementById('th-p-msg'); if (mb) mb.addEventListener('click', function () { thMessageModal(s); });
  var nb = document.getElementById('th-p-nudge'); if (nb) nb.addEventListener('click', function () { thNudge(s.user_id, nb); });
  document.getElementById('th-p-lv').addEventListener('change', function () { thSetLevel(s, this.value, document.getElementById('th-p-lvmsg')); });
  var host = document.getElementById('th-p-body');
  var B, events = [];
  try {
    B = await thBundle(30);
    var ev = await sb.from('scores').select('action,ref,created_at').eq('user_id', s.user_id).in('action', TH_EVENT_ACTIONS)
      .gte('created_at', new Date(Date.now() - 30 * 86400000).toISOString()).order('created_at', { ascending: false }).limit(40);
    events = ev.data || [];
  } catch (e) { if (!B) { host.innerHTML = thEmpty('⚠️', 'Couldn\u2019t load the data', esc((e && e.message) || '')); return; } }
  if (!document.body.contains(host)) return;
  var st = B.study[s.user_id] || { days: 0, sec: 0, lessons: 0, quizzes: 0, podSec: 0, dayMap: {} };
  var h = B.hw[s.user_id] || { got: 0, done: 0, avg: null, items: [] };
  var vals = [], labels = [];
  for (var i = 29; i >= 0; i--) {
    var d = thDaysAgoDay(i);
    var raw = B.daily.filter(function (r) { return r.user_id === s.user_id && r.day === d; })[0];
    vals.push(raw ? Math.round((raw.seconds_in_app || 0) / 60) : 0);
    labels.push(thJDate(d));
  }
  /* chart helper draws index 0 on the left: feed oldest first */
  var myRes = h.items.filter(function (x) { return x.res; }).map(function (x) { return x.res; });
  var weak = thWeakPoints(myRes, 2).filter(function (p) { return p.pct < 70; }).slice(0, 6);
  var items = h.items.slice().sort(function (a, b) { return String(thSentAt(b.a)).localeCompare(String(thSentAt(a.a))); });
  var today = thDay(new Date());
  var kpi = function (val, label) { return '<div class="th-kpi th-kpi-sm"><b>' + val + '</b><span>' + label + '</span></div>'; };
  host.innerHTML =
    '<p class="th-muted">Last 30 days</p>' +
    '<div class="th-kpis th-kpis-5">' +
      kpi(thN(st.days), 'Active days') + kpi(thN(Math.round(st.sec / 60)), 'Study minutes') + kpi(thN(st.lessons), 'Lessons opened') +
      kpi(h.got ? thN(h.done) + '/' + thN(h.got) : '—', 'Homework done') + kpi(thPctTxt(h.avg), 'Average score') +
    '</div>' +
    '<section class="th-card"><div class="th-card-h"><h2>⏱ Daily study time (minutes)</h2><small>Last 30 days</small></div>' + thBars(vals, labels, { unit: ' min' }) + '</section>' +
    '<div class="th-grid2">' +
      '<section class="th-card"><div class="th-card-h"><h2>🎯 Grammar weak spots</h2><small>From homework answers</small></div>' +
        (weak.length ? '<div class="th-list">' + weak.map(function (p) {
          return '<div class="th-weak"><span><b dir="ltr">' + esc(p.title) + '</b><small>' + esc(thTopicName(p.topic)) + ' · ' + thN(p.n) + ' questions</small></span>' +
            thScoreChip(p.pct) + '<button class="th-mini" data-thgo="new-homework" data-thprefill=\'' + esc(JSON.stringify({ students: [s.user_id], topics: [p.topic], points: [p.id] })) + '\'>Give practice</button></div>';
        }).join('') + '</div>' : thEmpty('✨', myRes.length ? 'No clear weak spots' : 'No homework done yet', myRes.length ? 'Answered most questions correctly in this month\u2019s homework.' : '')) +
      '</section>' +
      '<section class="th-card"><div class="th-card-h"><h2>🏅 Highlights this month</h2></div>' +
        (events.length ? '<div class="th-feed">' + events.slice(0, 10).map(function (e) {
          var m = TH_EVENT_TXT[e.action] || ['•', e.action];
          return '<div class="th-feed-i"><span class="th-feed-ico">' + m[0] + '</span><span>' + thCap(m[1]) + '<small>' + thAgoTime(e.created_at) + '</small></span></div>';
        }).join('') + '</div>' : thEmpty('🌱', 'Nothing notable this month')) +
      '</section>' +
    '</div>' +
    '<section class="th-card"><div class="th-card-h"><h2>📝 Homework</h2><small>' + thN(h.got) + ' in 30 days</small></div>' +
      (items.length ? '<div class="th-list">' + items.map(function (x) {
        var a = x.a, r = x.res, p = thResPct(r);
        var late = !r && a.deadline && a.deadline < today;
        return '<div class="th-hwrow"><div class="th-hwrow-h">' +
          '<span class="th-hw-main"><b>' + esc(thAsgTitle(a)) + '</b><small>' + thLvChip(a.level) + ' sent ' + thJDate(thSentAt(a)) +
          (a.deadline ? ' · due ' + thJDate(a.deadline) : '') + '</small></span>' +
          (r ? '<span class="th-chip th-chip-green">Done ' + thAgoTime(r.completed_at) + '</span>' + thScoreChip(p) +
               '<button class="th-mini" data-thans="' + a.id + '">Answers ▾</button>'
             : (late ? '<span class="th-chip th-chip-red">Overdue</span>' : '<span class="th-chip th-chip-orange">Not done yet</span>')) +
          '</div><div class="th-ans" id="th-ans-' + a.id + '" hidden></div></div>';
      }).join('') + '</div>' : thEmpty('📭', 'You haven\u2019t sent this student homework in the last 30 days', '',
        '<button class="tw-btn tw-btn-orange tw-btn-sm" data-thgo="new-homework" data-thprefill=\'' + esc(JSON.stringify({ students: [s.user_id] })) + '\'>📝 Give homework</button>')) +
    '</section>';
  thWireGo(host);
  Array.prototype.forEach.call(host.querySelectorAll('[data-thans]'), function (b) {
    b.addEventListener('click', function () {
      var aid = b.getAttribute('data-thans');
      var it = items.filter(function (x) { return x.a.id === aid; })[0];
      thToggleAnswers(b, aid, it && it.res);
    });
  });
}
/* Answer review of one result */
async function thToggleAnswers(btn, aid, res) {
  var body = document.getElementById('th-ans-' + aid);
  if (!body) return;
  if (!body.hidden) { body.hidden = true; btn.textContent = 'Answers ▾'; return; }
  body.hidden = false; btn.textContent = 'Answers ▴';
  if (body.getAttribute('data-loaded') || !res) return;
  body.setAttribute('data-loaded', '1');
  body.innerHTML = thLoading();
  var qs = await thQuestions(aid);
  var byQid = {};
  qs.forEach(function (q) { if (q.id) byQid[q.id] = q; });
  body.innerHTML = (res.answers || []).map(function (a, i) {
    var q = (a.qid && byQid[a.qid]) || qs[i];
    var ok = twAnsIsCorrect(a);
    return '<div class="th-q ' + (ok ? 'ok' : 'bad') + '"><div class="th-q-h"><span class="th-q-n">' + thN(i + 1) + '</span>' +
      '<span class="th-q-p" dir="ltr">' + esc(twQPrompt(q)) + '</span><span class="th-q-m">' + (ok ? '✓' : '✗') + '</span></div>' +
      (!ok && q ? '<div class="th-q-d">Student\u2019s answer: <b dir="ltr" class="th-bad">' + esc(twAnsText(q, a.response !== undefined && a.picked === undefined ? a.response : a.picked)) + '</b>' +
        ' · Correct answer: <b dir="ltr" class="th-good">' + esc(twCorrectText(q, a)) + '</b>' +
        (q.explanation ? '<div class="th-q-x" dir="ltr">' + esc(twCleanExpl(q.explanation)) + '</div>' : '') + '</div>' : '') + '</div>';
  }).join('') || thEmpty('📭', 'The answers for this homework weren\u2019t saved');
}
async function thQuestions(aid) {
  var c = thCache();
  c.qs = c.qs || {};
  if (c.qs[aid]) return c.qs[aid];
  try {
    var r = await sb.from('assignments').select('questions').eq('id', aid).single();
    c.qs[aid] = (!r.error && r.data && r.data.questions) || [];
  } catch (e) { c.qs[aid] = []; }
  return c.qs[aid];
}

/* ---------------- page: homework ---------------- */

async function thPageHomework(c) {
  var f = state.thHwFilter || (state.thHwFilter = { days: 30, st: '', q: '', shown: 40 });
  c.innerHTML = thHead('Homework', 'One row per homework, even when it went out separately for each time zone. Click a row to see who did it and where they went wrong.',
      '<button class="tw-btn tw-btn-ghost tw-btn-sm" data-thgo="planner">📅 Weekly plan</button>' +
      '<button class="tw-btn tw-btn-orange tw-btn-sm" data-thgo="new-homework">➕ New homework</button>') +
    (state.thHwNotice ? '<div class="th-notice">' + esc(state.thHwNotice) + '</div>' : '') +
    '<div class="th-filters">' +
      '<div class="th-seg" id="th-hw-days">' + [[7, '7 days'], [30, '30 days'], [90, '90 days']].map(function (d) {
        return '<button data-d="' + d[0] + '" class="' + (f.days === d[0] ? 'on' : '') + '">' + d[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="th-seg" id="th-hw-st">' + [['', 'All'], ['open', 'In progress'], ['overdue', 'Overdue'], ['done', 'Finished'], ['scheduled', 'Scheduled']].map(function (o) {
        return '<button data-s="' + o[0] + '" class="' + (f.st === o[0] ? 'on' : '') + '">' + o[1] + '</button>';
      }).join('') + '</div>' +
      '<input class="th-input th-search" id="th-hw-q" placeholder="🔍 Search topics" value="' + esc(f.q) + '">' +
    '</div><div id="th-hw-body">' + thLoading() + '</div>';
  state.thHwNotice = '';
  thWireGo(c);
  var host = document.getElementById('th-hw-body');
  var groups;
  async function load() {
    host.innerHTML = thLoading();
    try {
      await thMeta(); await twGetStudents();
      var all = await thAssigns(f.days);
      var since = new Date(Date.now() - f.days * 86400000).toISOString();
      var list = all.filter(function (a) { return thSentAt(a) >= since || thIsScheduled(a); });
      var res = await thResults(list.map(function (a) { return a.id; }));
      groups = thGroups(list, res);
    } catch (e) { host.innerHTML = thEmpty('⚠️', 'Couldn\u2019t load homework', esc((e && e.message) || '')); return; }
    paint();
  }
  function paint() {
    if (!document.body.contains(host)) return;
    var q = f.q.trim().toLowerCase();
    var vis = groups.filter(function (g) {
      if (f.st && g.state !== f.st) return false;
      if (q && (g.title + ' ' + (g.titleEn || '')).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var sent = groups.filter(function (g) { return !g.scheduled; });
    var rec = 0, dn = 0;
    sent.forEach(function (g) { rec += g.recipients; dn += g.done; });
    host.innerHTML = '<div class="th-sumline">' + thN(sent.length) + ' homework in the last ' + thN(f.days) + ' days · sent ' +
      thN(rec) + ' times · done ' + thN(dn) + ' times (' + thPctTxt(rec ? dn / rec * 100 : 0) + ')' +
      (groups.length - sent.length ? ' · ' + thN(groups.length - sent.length) + ' scheduled' : '') + '</div>' +
      (vis.length ? thGroupListHTML(vis.slice(0, f.shown)) +
        (vis.length > f.shown ? '<button class="tw-btn tw-btn-ghost tw-btn-block" id="th-hw-more">Show more (' + thN(vis.length - f.shown) + ')</button>' : '')
        : thEmpty('📭', groups.length ? 'No homework matches this filter' : 'No homework sent in this period', '',
          groups.length ? '' : '<button class="tw-btn tw-btn-orange" data-thgo="new-homework">➕ New homework</button>'));
    thWireGroupList(host); thWireGo(host);
    var mb = document.getElementById('th-hw-more');
    if (mb) mb.addEventListener('click', function () { f.shown += 60; paint(); });
  }
  Array.prototype.forEach.call(c.querySelectorAll('#th-hw-days button'), function (b) {
    b.addEventListener('click', function () {
      f.days = +b.getAttribute('data-d'); f.shown = 40;
      Array.prototype.forEach.call(c.querySelectorAll('#th-hw-days button'), function (x) { x.classList.toggle('on', x === b); });
      load();
    });
  });
  Array.prototype.forEach.call(c.querySelectorAll('#th-hw-st button'), function (b) {
    b.addEventListener('click', function () {
      f.st = b.getAttribute('data-s'); f.shown = 40;
      Array.prototype.forEach.call(c.querySelectorAll('#th-hw-st button'), function (x) { x.classList.toggle('on', x === b); });
      if (groups) paint();
    });
  });
  document.getElementById('th-hw-q').addEventListener('input', function () { f.q = this.value; if (groups) paint(); });
  load();
}

/* ---------------- page: one homework (group) ---------------- */

async function thPageGroup(c) {
  c.innerHTML = thBack('Homework', 'homework') + '<div id="th-g-body">' + thLoading() + '</div>';
  thWireGo(c);
  var host = document.getElementById('th-g-body');
  var f = state.thHwFilter || { days: 30 };
  var g, students;
  try {
    await thMeta();
    students = await twGetStudents();
    var all = await thAssigns(Math.max(f.days || 30, 30));
    var rows = all.filter(function (a) { return thGroupKey(a) === state.thGroupKey; });
    if (!rows.length) { host.innerHTML = thEmpty('🔍', 'Homework not found', 'It may have been deleted.'); return; }
    var res = await thResults(rows.map(function (a) { return a.id; }));
    g = thGroups(rows, res)[0];
  } catch (e) { host.innerHTML = thEmpty('⚠️', 'Couldn\u2019t load', esc((e && e.message) || '')); return; }
  var byId = {};
  students.forEach(function (s) { byId[s.user_id] = s; });
  var list = Object.keys(g.students).map(function (sid) {
    var x = g.students[sid];
    return { sid: sid, s: byId[sid], name: byId[sid] ? thName(byId[sid]) : 'Former student', res: x.res, pct: thResPct(x.res) };
  });
  list.sort(function (a, b) {
    if (!!a.res !== !!b.res) return a.res ? 1 : -1;
    return (a.pct === null ? 101 : a.pct) - (b.pct === null ? 101 : b.pct);
  });
  var pending = list.filter(function (x) { return !x.res && x.s; });
  var ro = thActingForOther();
  var first = g.rows[0];
  host.innerHTML =
    '<div class="th-ghead"><span class="th-hw-ico th-hw-ico-lg">' + (g.topic === 'vocab' ? '📚' : '📘') + '</span><div>' +
      '<h1>' + esc(g.title) + '</h1>' +
      '<p>' + thLvChip(g.level) + ' <span dir="ltr" class="th-muted">' + esc(String(g.titleEn || '').replace(/^📝\s*/, '')) + '</span></p>' +
      '<p class="th-muted">' + (g.scheduled ? '⏰ Sends ' + thJDate(g.sentAt, true) + ' at ' + thJTime(g.sentAt) : 'Sent ' + thJDate(g.sentAt, true)) +
        ' · ' + thN(g.qCount) + ' questions' + (g.deadline ? ' · due ' + thJDate(g.deadline) : ' · no due date') +
        (g.rows.length > 1 ? ' · ' + thN(g.rows.length) + ' separate sends (different time zones)' : '') + '</p>' +
      (first.note ? '<p class="th-note">📌 ' + esc(first.note) + '</p>' : '') +
    '</div>' + thStateChip(g) + '</div>' +
    (g.scheduled ? '' : '<div class="th-kpis">' +
      '<div class="th-kpi"><b>' + thN(g.recipients) + '</b><span>Recipients</span></div>' +
      '<div class="th-kpi"><b>' + thN(g.done) + '</b><span>Done</span><small>' + thPctTxt(g.rate) + '</small></div>' +
      '<div class="th-kpi"><b>' + thN(g.recipients - g.done) + '</b><span>Not done yet</span></div>' +
      '<div class="th-kpi"><b>' + thPctTxt(g.avg) + '</b><span>Average score</span></div></div>') +
    '<div class="th-actions">' +
      (!g.scheduled && pending.length && !ro ? '<button class="tw-btn tw-btn-orange tw-btn-sm" id="th-g-nudge">🔔 Remind the ' + thN(pending.length) + ' who haven\u2019t done it</button>' : '') +
      '<button class="tw-btn tw-btn-white tw-btn-sm" data-thgo="new-homework" data-thprefill=\'' + esc(JSON.stringify({ topics: g.topic && V2_TOPICS[g.topic] ? [g.topic] : [], students: (pending.length ? pending : list).map(function (x) { return x.sid; }) })) + '\'>🔁 Similar homework' + (pending.length ? ' for those who haven\u2019t done it' : '') + '</button>' +
      '<button class="tw-btn tw-btn-ghost tw-btn-sm th-danger" id="th-g-del">' + (g.scheduled ? '✕ Cancel send' : '🗑 Delete this homework') + '</button>' +
    '</div><div id="th-g-msg"></div>' +
    '<div class="th-grid2">' +
      '<section class="th-card"><div class="th-card-h"><h2>👥 Students</h2><small>' + thN(list.length) + ' students</small></div>' +
        '<div class="th-list">' + list.map(function (x) {
          return '<div class="th-li"><button class="th-li-main" ' + (x.s ? 'data-thgo="student" data-thstu="' + x.sid + '"' : 'disabled') + '>' + twAvatar(x.name) +
            '<span><b>' + esc(x.name) + '</b><small>' + (x.res ? 'Done ' + thAgoTime(x.res.completed_at) : (g.scheduled ? 'Not sent yet' : 'Not done yet')) + '</small></span></button>' +
            (x.res ? thScoreChip(x.pct) : '<span class="th-chip ' + (g.overdue ? 'th-chip-red' : 'th-chip-orange') + '">' + (g.scheduled ? 'Queued' : 'Not done') + '</span>') + '</div>';
        }).join('') + '</div></section>' +
      '<section class="th-card"><div class="th-card-h"><h2>🧩 Hardest questions</h2><small>Most wrong answers</small></div><div id="th-g-hard">' +
        (g.done ? thLoading() : thEmpty('⏳', 'Nobody has done it yet', 'Once students do the homework, you\u2019ll see here which questions were hardest.')) + '</div></section>' +
    '</div>';
  thWireGo(host);
  var nb = document.getElementById('th-g-nudge');
  if (nb) nb.addEventListener('click', async function () {
    if (!confirm('Send a reminder to the ' + pending.length + ' students who haven\u2019t done this homework?')) return;
    nb.disabled = true;
    var sentN = 0, i = 0;
    for (var k = 0; k < pending.length; k += 10) {
      var part = pending.slice(k, k + 10);
      var rs = await Promise.all(part.map(function (x) { return sb.rpc('send_nudge', { p_student: x.sid }).then(function (r) { return r.data === true; }, function () { return false; }); }));
      rs.forEach(function (ok) { if (ok) sentN++; });
      i += part.length;
      nb.textContent = 'Sending… ' + thN(i) + '/' + thN(pending.length);
    }
    nb.textContent = '✓ Reminded ' + thN(sentN) + ' students' + (pending.length - sentN ? ' (' + thN(pending.length - sentN) + ' were already reminded today)' : '');
  });
  document.getElementById('th-g-del').addEventListener('click', async function () {
    var b = this;
    var msg = g.scheduled ? 'Cancel sending this homework? Students won\u2019t get it.'
      : 'Delete this homework for all ' + g.recipients + ' students? The scores and answers of the ' + g.done + ' who did it are deleted too, and can\u2019t be recovered.';
    if (!confirm(msg)) return;
    b.disabled = true; b.textContent = 'Deleting…';
    try {
      var del = await sb.from('assignments').delete().in('id', g.rows.map(function (a) { return a.id; })).select('id');
      if (del.error) throw del.error;
      if (!(del.data || []).length) throw new Error('not allowed to delete');
      thInvalidate(); thToast(g.scheduled ? 'Send cancelled.' : 'Homework deleted.');
      twShowSection('homework');
    } catch (e) {
      document.getElementById('th-g-msg').innerHTML = '<div class="tw-errbox">Not deleted: ' + esc((e && e.message) || '') + '</div>';
      b.disabled = false; b.textContent = g.scheduled ? '✕ Cancel send' : '🗑 Delete this homework';
    }
  });
  if (g.done) thFillHard(g);
}
async function thFillHard(g) {
  var host = document.getElementById('th-g-hard');
  if (!host) return;
  var stats = {}, qById = {};
  for (var i = 0; i < g.rows.length; i++) {
    var a = g.rows[i];
    var rs = (thCache().results[a.id] || []);
    if (!rs.length) continue;
    var qs = await thQuestions(a.id);
    qs.forEach(function (q) { if (q.id) qById[q.id] = q; });
    rs.forEach(function (r) {
      (r.answers || []).forEach(function (an, idx) {
        var q = (an.qid && qById[an.qid]) || qs[idx];
        if (!q) return;
        var k = q.id || (a.id + ':' + idx);
        qById[k] = q;
        var st = stats[k] || (stats[k] = { n: 0, bad: 0, wrong: {}, an: an });
        st.n++;
        if (!twAnsIsCorrect(an)) {
          st.bad++;
          var w = twAnsText(q, an.picked !== undefined ? an.picked : an.response);
          st.wrong[w] = (st.wrong[w] || 0) + 1;
        }
      });
    });
  }
  var list = Object.keys(stats).map(function (k) { var s = stats[k]; s.k = k; s.pct = s.n ? (s.n - s.bad) / s.n * 100 : 0; return s; })
    .filter(function (s) { return s.bad > 0; }).sort(function (a, b) { return a.pct - b.pct || b.bad - a.bad; }).slice(0, 6);
  if (!document.body.contains(host)) return;
  host.innerHTML = list.length ? list.map(function (s) {
    var q = qById[s.k];
    var topW = Object.keys(s.wrong).sort(function (a, b) { return s.wrong[b] - s.wrong[a]; })[0];
    return '<div class="th-q bad"><div class="th-q-h"><span class="th-q-p" dir="ltr">' + esc(twQPrompt(q)) + '</span>' + thScoreChip(s.pct) + '</div>' +
      '<div class="th-q-d">' + thN(s.bad) + ' of ' + thN(s.n) + ' got it wrong' + (topW ? ' · Common wrong answer: <b dir="ltr" class="th-bad">' + esc(topW) + '</b>' : '') +
      ' · Correct answer: <b dir="ltr" class="th-good">' + esc(twCorrectText(q, s.an)) + '</b></div></div>';
  }).join('') : thEmpty('🎉', 'Everyone got every question right');
}

/* Old weekly planner, kept as is under the new homework section */
function thPagePlanner(c) {
  c.innerHTML = thBack('Homework', 'homework') +
    thHead('Weekly homework plan', 'Set a topic for each day of the week. Homework goes out automatically at the time you choose.') +
    '<div dir="ltr" class="th-ltr" id="th-planner"></div>';
  thWireGo(c);
  state.th = null;
  renderPlanner(document.getElementById('th-planner'));
}

/* ---------------- page: new homework ----------------
   One page, three short sections (what / who / when) and a summary bar.
   Grammar only, by topic and teaching point, so a teacher can send just
   "second conditional" or "past perfect continuous". Vocabulary and mixed
   exams stay in the classic composer (link at the top). Questions come
   from the grammar_bank table first and are topped up with the app's own
   exercises; "each student's own level" makes one homework row per level. */

var TH_POOL = {};      /* topic slug -> exercises (bank + app), deduped */
var TH_POOL_JOB = {};  /* topic slug -> loading promise */
var TH_TYPES = [['mcq', 'Multiple choice'], ['gap', 'Type the answer'], ['error', 'Find the mistake']];

function thTopicPointIds(slug) { var t = V2_TOPICS[slug]; return ((t && t.points) || []).map(function (p) { return p.id; }); }
function thLoadPool(slug) {
  if (TH_POOL[slug]) return Promise.resolve(TH_POOL[slug]);
  if (TH_POOL_JOB[slug]) return TH_POOL_JOB[slug];
  TH_POOL_JOB[slug] = (async function () {
    var seen = {}, out = [];
    var add = function (ex) {
      if (!ex) return;
      var id = ex.id || JSON.stringify([ex.prompt || ex.q, ex.answer]);
      if (seen[id]) return; seen[id] = 1; out.push(ex);
    };
    var bank = [];
    try { bank = await asV2FetchBank(thTopicPointIds(slug)); } catch (e) {}
    bank.forEach(add);
    try {
      await loadAllGrammar();
      var gt = findGrammarTopic(slug);
      if (gt) grammarAllItems(gt).forEach(function (ex) { if (ex.use !== 'bank') add(ex); });
    } catch (e) {}
    TH_POOL[slug] = out;
    delete TH_POOL_JOB[slug];
    return out;
  })();
  return TH_POOL_JOB[slug];
}
function thW() {
  if (!state.thW) state.thW = { topics: [], pts: {}, count: 10, types: { mcq: 1, gap: 1, error: 1 }, diff: 'mixed',
    lvMode: 'own', lvFixed: {}, who: 'all', whoLv: {}, picked: {}, when: 'now', date: '', time: '08:00', due: '3', dueDate: '', note: '', q: '', built: null };
  return state.thW;
}
function thWReset(prefill) {
  state.thW = null;
  var W = thW();
  if (prefill) {
    (prefill.topics || []).forEach(function (s) { if (V2_TOPICS[s] && W.topics.indexOf(s) < 0) W.topics.push(s); });
    if (prefill.points && prefill.points.length) {
      W.topics.forEach(function (s) { thTopicPointIds(s).forEach(function (pid) { W.pts[pid] = prefill.points.indexOf(pid) >= 0 ? 1 : 0; }); });
    }
    if (prefill.students && prefill.students.length) { W.who = 'pick'; prefill.students.forEach(function (id) { W.picked[id] = 1; }); }
  }
  return W;
}
function thWPointOn(W, pid) { return W.pts[pid] === undefined ? true : !!W.pts[pid]; }
/* The filtered pool of all selected topics, each item tagged with its topic slug */
function thWPool(W) {
  var out = [];
  W.topics.forEach(function (slug) {
    var mine = {};
    thTopicPointIds(slug).forEach(function (pid) { if (thWPointOn(W, pid)) mine[pid] = 1; });
    (TH_POOL[slug] || []).forEach(function (ex) {
      if (!W.types[ex.type || 'mcq']) return;
      if (W.diff === 'easy' && ex.difficulty !== 1) return;
      if (W.diff === 'hard' && ex.difficulty !== 3) return;
      if (!(ex.points || []).some(function (p) { return mine[p]; })) return;
      out.push({ ex: ex, slug: slug, lv: String(ex.level || '').toLowerCase() });
    });
  });
  return out;
}
function thWRecipients(W, students) {
  if (W.who === 'all') return students.slice();
  if (W.who === 'level') return students.filter(function (s) { var l = String(s.level || '').toLowerCase() || 'none'; return W.whoLv[l]; });
  return students.filter(function (s) { return W.picked[s.user_id]; });
}
/* Pick `count` items for one level (nearest levels fill a gap), spread evenly over teaching points */
function thWPickFor(pool, count, lv, fixedLvls) {
  var cand;
  if (fixedLvls) cand = pool.filter(function (x) { return fixedLvls[x.lv]; });
  else if (!lv) cand = pool.slice();
  else {
    var li = TH_LEVELS.indexOf(lv);
    var order = TH_LEVELS.slice().sort(function (a, b) {
      var da = Math.abs(TH_LEVELS.indexOf(a) - li), db = Math.abs(TH_LEVELS.indexOf(b) - li);
      return da - db || TH_LEVELS.indexOf(a) - TH_LEVELS.indexOf(b);
    });
    cand = [];
    for (var i = 0; i < order.length && cand.length < count; i++) {
      cand = cand.concat(pool.filter(function (x) { return x.lv === order[i]; }));
    }
    var exact = pool.filter(function (x) { return x.lv === lv; });
    if (exact.length >= count) cand = exact;
  }
  var byPt = {};
  cand.forEach(function (x) { var p = (x.ex.points || ['_'])[0]; (byPt[p] = byPt[p] || []).push(x); });
  Object.keys(byPt).forEach(function (k) { byPt[k] = shuffleArr(byPt[k].slice()); });
  var keys = shuffleArr(Object.keys(byPt)), picked = [];
  while (picked.length < count) {
    var added = false;
    keys.forEach(function (k) { if (picked.length < count && byPt[k].length) { picked.push(byPt[k].shift()); added = true; } });
    if (!added) break;
  }
  return shuffleArr(picked);
}
/* Build the homework rows: one per level group (own-level mode) or one for everyone */
function thWBuild(W, students) {
  var pool = thWPool(W);
  var rec = thWRecipients(W, students);
  var groups = {};
  if (W.lvMode === 'own') rec.forEach(function (s) { var l = String(s.level || '').toLowerCase(); if (TH_LEVELS.indexOf(l) < 0) l = ''; (groups[l] = groups[l] || []).push(s); });
  else groups['*'] = rec;
  var anyFixed = Object.keys(W.lvFixed).filter(function (l) { return W.lvFixed[l]; }).length;
  return Object.keys(groups).sort().map(function (l) {
    var items = thWPickFor(pool, W.count, l === '*' ? null : l, l === '*' && anyFixed ? W.lvFixed : null);
    var lvls = {};
    items.forEach(function (x) { if (x.lv) lvls[x.lv] = 1; });
    return { lv: l, students: groups[l], items: items, levels: Object.keys(lvls).sort() };
  });
}
function thWTitleEn(W) {
  var names = W.topics.map(function (s) { return thTopicEn(s) || s; });
  if (names.length === 1) return names[0];
  return 'Mixed: ' + names.map(function (n) { return n.replace(/\s*\(.*\)\s*$/, ''); }).join(' + ');
}
function thWDeadline(W) {
  if (W.due === 'none') return null;
  if (W.due === 'custom') return W.dueDate || null;
  var base = W.when === 'later' && W.date ? new Date(W.date + 'T12:00:00') : new Date();
  base.setDate(base.getDate() + (parseInt(W.due, 10) || 0));
  return thDay(base);
}

async function thPageWizard(c) {
  await thMeta();
  var students = await twGetStudents();
  if (state.thPrefill) { thWReset(state.thPrefill); state.thPrefill = null; }
  var W = thW();
  W.built = null;
  c.innerHTML = thBack('Homework', 'homework') +
    thHead('New homework', 'Pick a grammar topic, then choose who gets it and when. We\u2019ll do the rest.',
      '<button class="tw-btn tw-btn-ghost tw-btn-sm" data-thgo="compose">Vocabulary homework or mixed test →</button>') +
    (students.length ? '' : '<div class="tw-errbox">You don\u2019t have any students yet. Send your invite link to your students first.</div>') +
    '<section class="th-card th-step"><div class="th-step-h"><span class="th-step-n">1</span><h2>What should they practice?</h2></div>' +
      '<div id="th-w-sel"></div>' +
      '<input class="th-input th-search" id="th-w-q" placeholder="🔍 Search topics, e.g. second conditional or past perfect" value="' + esc(W.q) + '">' +
      '<div class="th-topics" id="th-w-topics"></div>' +
      '<div id="th-w-points"></div>' +
      '<div class="th-row"><span class="th-lbl">Questions</span><div class="th-seg" id="th-w-count">' + [5, 10, 15, 20].map(function (n) {
        return '<button data-n="' + n + '" class="' + (W.count === n ? 'on' : '') + '">' + thN(n) + '</button>'; }).join('') + '</div></div>' +
      '<div class="th-row"><span class="th-lbl">Question level</span><div class="th-seg" id="th-w-lvmode">' +
        '<button data-m="own" class="' + (W.lvMode === 'own' ? 'on' : '') + '">Each student\u2019s own level</button>' +
        '<button data-m="fixed" class="' + (W.lvMode === 'fixed' ? 'on' : '') + '">One level for everyone</button></div>' +
        '<div id="th-w-lvfixed" class="th-chips"></div></div>' +
      '<details class="th-more"><summary>More settings (question types, difficulty)</summary>' +
        '<div class="th-row"><span class="th-lbl">Question types</span><div class="th-chips" id="th-w-types">' + TH_TYPES.map(function (t) {
          return '<label class="th-chk"><input type="checkbox" value="' + t[0] + '"' + (W.types[t[0]] ? ' checked' : '') + '> ' + t[1] + '</label>'; }).join('') + '</div></div>' +
        '<div class="th-row"><span class="th-lbl">Difficulty</span><div class="th-seg" id="th-w-diff">' + [['easy', 'Easy'], ['mixed', 'Mixed'], ['hard', 'Hard']].map(function (d) {
          return '<button data-d="' + d[0] + '" class="' + (W.diff === d[0] ? 'on' : '') + '">' + d[1] + '</button>'; }).join('') + '</div></div>' +
      '</details>' +
      '<div class="th-poolinfo" id="th-w-pool"></div>' +
    '</section>' +
    '<section class="th-card th-step"><div class="th-step-h"><span class="th-step-n">2</span><h2>Who gets it?</h2></div>' +
      '<div class="th-seg th-seg-lg" id="th-w-who">' +
        '<button data-w="all" class="' + (W.who === 'all' ? 'on' : '') + '">👥 All students (' + thN(students.length) + ')</button>' +
        '<button data-w="level" class="' + (W.who === 'level' ? 'on' : '') + '">📶 By level</button>' +
        '<button data-w="pick" class="' + (W.who === 'pick' ? 'on' : '') + '">☑️ Pick students</button></div>' +
      '<div id="th-w-whobody"></div>' +
    '</section>' +
    '<section class="th-card th-step"><div class="th-step-h"><span class="th-step-n">3</span><h2>When?</h2></div>' +
      '<div class="th-row"><span class="th-lbl">Send</span><div class="th-seg" id="th-w-when">' +
        '<button data-w="now" class="' + (W.when === 'now' ? 'on' : '') + '">Now</button>' +
        '<button data-w="later" class="' + (W.when === 'later' ? 'on' : '') + '">⏰ Schedule</button></div>' +
        '<span id="th-w-later"' + (W.when === 'later' ? '' : ' hidden') + '><input type="date" class="th-input" id="th-w-date" value="' + esc(W.date) + '"> ' +
        '<input type="time" class="th-input" id="th-w-time" value="' + esc(W.time) + '"> <small class="th-muted">' + esc(tzShort(teacherTz())) + ' time</small></span></div>' +
      '<div class="th-row"><span class="th-lbl">Due</span><div class="th-seg" id="th-w-due">' + [['none', 'No due date'], ['1', 'Tomorrow'], ['3', 'In 3 days'], ['7', 'In a week'], ['custom', 'Pick a date']].map(function (d) {
          return '<button data-d="' + d[0] + '" class="' + (W.due === d[0] ? 'on' : '') + '">' + d[1] + '</button>'; }).join('') + '</div>' +
        '<input type="date" class="th-input" id="th-w-duedate" value="' + esc(W.dueDate) + '"' + (W.due === 'custom' ? '' : ' hidden') + '></div>' +
      '<div class="th-row th-row-top"><span class="th-lbl">Note for students</span>' +
        '<textarea class="th-input" id="th-w-note" rows="2" maxlength="200" dir="auto" placeholder="Optional, e.g. Watch your verb tenses!">' + esc(W.note) + '</textarea></div>' +
    '</section>' +
    '<div class="th-sendbar"><div id="th-w-summary"></div><div class="th-err" id="th-w-err"></div>' +
      '<div class="th-sendbar-act"><button class="tw-btn tw-btn-white" id="th-w-preview">👁 Preview questions</button>' +
      '<button class="tw-btn tw-btn-orange" id="th-w-send">✈ Send homework</button></div></div>';
  thWireGo(c);
  var changed = function () { W.built = null; thWSummary(W, students); };
  function paintSel() {
    var host = document.getElementById('th-w-sel');
    host.innerHTML = W.topics.length ? '<div class="th-selected">' + W.topics.map(function (s) {
      return '<span class="th-tag">' + esc(thTopicName(s)) + '<button data-rm="' + esc(s) + '" title="Remove">×</button></span>';
    }).join('') + '</div>' : '<p class="th-muted">Pick one or more topics. With several topics, the questions are shared between them.</p>';
    Array.prototype.forEach.call(host.querySelectorAll('[data-rm]'), function (b) {
      b.addEventListener('click', function () { toggleTopic(b.getAttribute('data-rm')); });
    });
  }
  function paintTopics() {
    var q = W.q.trim().toLowerCase();
    var host = document.getElementById('th-w-topics');
    var html = '';
    Object.keys(V2_FAMILIES).forEach(function (fs) {
      var fam = V2_FAMILIES[fs];
      var items = (fam.topics || []).filter(function (s) {
        var t = V2_TOPICS[s]; if (!t) return false;
        if (!q) return true;
        var hay = (t.h1 + ' ' + s + ' ' + (t.points || []).map(function (p) { return p.title; }).join(' ')).toLowerCase();
        return hay.indexOf(q) >= 0;
      });
      if (!items.length) return;
      html += '<div class="th-fam"><div class="th-fam-h" dir="ltr">' + esc(fam.title) + '</div><div class="th-fam-list">' + items.map(function (s) {
        var t = V2_TOPICS[s], on = W.topics.indexOf(s) >= 0;
        var lv = (t.levels || []);
        return '<button class="th-topic' + (on ? ' on' : '') + '" data-topic="' + esc(s) + '"><b>' + esc(t.h1) + '</b>' +
          '<span class="th-topic-lv">' + (lv.length ? esc(lv[0].toUpperCase() + (lv.length > 1 ? '–' + lv[lv.length - 1].toUpperCase() : '')) : '') + '</span></button>';
      }).join('') + '</div></div>';
    });
    host.innerHTML = html || thEmpty('🔍', 'No topic matches this search', 'Try another word, or a teaching point such as \u201cused to\u201d.');
    Array.prototype.forEach.call(host.querySelectorAll('[data-topic]'), function (b) {
      b.addEventListener('click', function () { toggleTopic(b.getAttribute('data-topic')); });
    });
  }
  function paintPoints() {
    var host = document.getElementById('th-w-points');
    host.innerHTML = W.topics.map(function (s) {
      var t = V2_TOPICS[s]; if (!t) return '';
      var pts = t.points || [];
      var on = pts.filter(function (p) { return thWPointOn(W, p.id); }).length;
      return '<details class="th-pts"' + (W.topics.length === 1 && on < pts.length ? ' open' : '') + '><summary><b>' + esc(t.h1) + '</b> — teaching points: ' +
        thN(on) + ' of ' + thN(pts.length) + ' <span class="th-muted">(click to narrow down)</span></summary><div class="th-pts-list">' +
        pts.map(function (p) {
          return '<label class="th-pt"><input type="checkbox" data-pt="' + esc(p.id) + '"' + (thWPointOn(W, p.id) ? ' checked' : '') + '>' + thLvChip(p.level) +
            '<span dir="ltr"><b>' + esc(p.title) + '</b></span></label>';
        }).join('') + '</div></details>';
    }).join('');
    Array.prototype.forEach.call(host.querySelectorAll('[data-pt]'), function (cb) {
      cb.addEventListener('change', function () { W.pts[cb.getAttribute('data-pt')] = cb.checked ? 1 : 0; paintPoints(); paintPool(); changed(); });
    });
  }
  function paintPool() {
    var host = document.getElementById('th-w-pool');
    var fixedHost = document.getElementById('th-w-lvfixed');
    if (!W.topics.length) { host.innerHTML = ''; fixedHost.innerHTML = ''; return; }
    var loading = W.topics.some(function (s) { return !TH_POOL[s]; });
    var pool = thWPool(W);
    var byLv = {};
    pool.forEach(function (x) { byLv[x.lv] = (byLv[x.lv] || 0) + 1; });
    var lvls = TH_LEVELS.filter(function (l) { return byLv[l]; });
    host.innerHTML = loading ? thLoading('Getting the questions ready…')
      : (pool.length ? '📦 Questions available: ' + lvls.map(function (l) { return thLvChip(l) + ' ' + thN(byLv[l]); }).join(' · ')
        : '<span class="th-bad">No questions for this selection. Pick more teaching points or question types.</span>');
    fixedHost.hidden = W.lvMode !== 'fixed';
    fixedHost.innerHTML = lvls.map(function (l) {
      return '<label class="th-chk"><input type="checkbox" value="' + l + '"' + (W.lvFixed[l] ? ' checked' : '') + '> ' + thLvText(l) + '</label>';
    }).join('');
    Array.prototype.forEach.call(fixedHost.querySelectorAll('input'), function (cb) {
      cb.addEventListener('change', function () { W.lvFixed[cb.value] = cb.checked ? 1 : 0; changed(); });
    });
    thWSummary(W, students);
  }
  function toggleTopic(s) {
    var i = W.topics.indexOf(s);
    if (i >= 0) W.topics.splice(i, 1); else W.topics.push(s);
    paintSel(); paintTopics(); paintPoints(); paintPool(); changed();
    if (i < 0) thLoadPool(s).then(function () { if (document.getElementById('th-w-pool')) paintPool(); });
  }
  function paintWho() {
    var host = document.getElementById('th-w-whobody');
    if (W.who === 'all') { host.innerHTML = '<p class="th-muted">The homework goes to all ' + thN(students.length) + ' of your students.</p>'; }
    else if (W.who === 'level') {
      var cnt = {};
      students.forEach(function (s) { var l = String(s.level || '').toLowerCase() || 'none'; cnt[l] = (cnt[l] || 0) + 1; });
      host.innerHTML = '<div class="th-chips">' + TH_LEVELS.concat(['none']).filter(function (l) { return cnt[l]; }).map(function (l) {
        return '<label class="th-chk"><input type="checkbox" value="' + l + '"' + (W.whoLv[l] ? ' checked' : '') + '> ' + (l === 'none' ? 'No level' : thLvText(l)) + ' (' + thN(cnt[l]) + ')</label>';
      }).join('') + '</div>';
      Array.prototype.forEach.call(host.querySelectorAll('input'), function (cb) {
        cb.addEventListener('change', function () { W.whoLv[cb.value] = cb.checked ? 1 : 0; changed(); });
      });
    } else {
      host.innerHTML = '<div class="th-pickbar"><input class="th-input th-search" id="th-w-pq" placeholder="🔍 Search names">' +
        '<button class="th-mini" id="th-w-pall">Select all</button><button class="th-mini" id="th-w-pnone">None</button>' +
        '<button class="th-mini" id="th-w-pact">Only this week\u2019s active</button></div><div class="th-picklist" id="th-w-plist"></div>';
      var d7 = thDaysAgoDay(6);
      var paintList = function () {
        var q = (document.getElementById('th-w-pq').value || '').trim().toLowerCase();
        var vis = students.filter(function (s) { return !q || (thName(s) + ' ' + (s.email || '')).toLowerCase().indexOf(q) >= 0; });
        vis.sort(function (a, b) { return (W.picked[b.user_id] ? 1 : 0) - (W.picked[a.user_id] ? 1 : 0); });
        document.getElementById('th-w-plist').innerHTML = vis.map(function (s) {
          return '<label class="th-pick"><input type="checkbox" value="' + s.user_id + '"' + (W.picked[s.user_id] ? ' checked' : '') + '>' + twAvatar(thName(s)) +
            '<span><b>' + esc(thName(s)) + '</b><small>' + thLvChip(s.level) + ' ' + thAgo(s.last_active) + '</small></span></label>';
        }).join('') || thEmpty('🔍', 'No one found');
        Array.prototype.forEach.call(document.querySelectorAll('#th-w-plist input'), function (cb) {
          cb.addEventListener('change', function () { if (cb.checked) W.picked[cb.value] = 1; else delete W.picked[cb.value]; changed(); });
        });
        return vis;
      };
      document.getElementById('th-w-pq').addEventListener('input', paintList);
      document.getElementById('th-w-pall').addEventListener('click', function () { paintList().forEach(function (s) { W.picked[s.user_id] = 1; }); paintList(); changed(); });
      document.getElementById('th-w-pnone').addEventListener('click', function () { W.picked = {}; paintList(); changed(); });
      document.getElementById('th-w-pact').addEventListener('click', function () {
        W.picked = {};
        students.forEach(function (s) { if (s.last_active && s.last_active >= d7) W.picked[s.user_id] = 1; });
        paintList(); changed();
      });
      paintList();
    }
  }
  var seg = function (id, attr, fn) {
    Array.prototype.forEach.call(document.querySelectorAll('#' + id + ' button'), function (b) {
      b.addEventListener('click', function () {
        Array.prototype.forEach.call(document.querySelectorAll('#' + id + ' button'), function (x) { x.classList.toggle('on', x === b); });
        fn(b.getAttribute(attr)); changed();
      });
    });
  };
  seg('th-w-count', 'data-n', function (v) { W.count = +v; });
  seg('th-w-lvmode', 'data-m', function (v) { W.lvMode = v; paintPool(); });
  seg('th-w-diff', 'data-d', function (v) { W.diff = v; paintPool(); });
  seg('th-w-who', 'data-w', function (v) { W.who = v; paintWho(); });
  seg('th-w-when', 'data-w', function (v) {
    W.when = v; document.getElementById('th-w-later').hidden = v !== 'later';
    if (v === 'later' && !W.date) { var d = new Date(); d.setDate(d.getDate() + 1); W.date = thDay(d); document.getElementById('th-w-date').value = W.date; }
  });
  seg('th-w-due', 'data-d', function (v) { W.due = v; document.getElementById('th-w-duedate').hidden = v !== 'custom'; });
  Array.prototype.forEach.call(document.querySelectorAll('#th-w-types input'), function (cb) {
    cb.addEventListener('change', function () { W.types[cb.value] = cb.checked ? 1 : 0; paintPool(); changed(); });
  });
  document.getElementById('th-w-q').addEventListener('input', function () { W.q = this.value; paintTopics(); });
  document.getElementById('th-w-date').addEventListener('change', function () { W.date = this.value; changed(); });
  document.getElementById('th-w-time').addEventListener('change', function () { W.time = this.value; changed(); });
  document.getElementById('th-w-duedate').addEventListener('change', function () { W.dueDate = this.value; changed(); });
  document.getElementById('th-w-note').addEventListener('input', function () { W.note = this.value; });
  document.getElementById('th-w-preview').addEventListener('click', function () { thWPreview(W, students); });
  document.getElementById('th-w-send').addEventListener('click', function () { thWSend(W, students, this); });
  paintSel(); paintTopics(); paintPoints(); paintWho(); paintPool();
  W.topics.forEach(function (s) { thLoadPool(s).then(function () { if (document.getElementById('th-w-pool')) paintPool(); }); });
  thWSummary(W, students);
}
function thWCheck(W, students) {
  if (!W.topics.length) return 'Pick a topic first.';
  if (W.topics.some(function (s) { return !TH_POOL[s]; })) return 'The questions are still loading. Wait a few seconds.';
  if (!thWPool(W).length) return 'No questions for this selection.';
  if (W.lvMode === 'fixed' && !Object.keys(W.lvFixed).some(function (l) { return W.lvFixed[l]; })) return 'Pick the question level.';
  if (!thWRecipients(W, students).length) return 'Pick at least one student.';
  if (W.when === 'later') {
    if (!W.date) return 'Pick a send date.';
    if (wallTimeToUtc(W.date, W.time || '08:00', teacherTz()).getTime() < Date.now() + 60000) return 'The send time must be in the future.';
  }
  if (W.due === 'custom' && !W.dueDate) return 'Pick a due date.';
  return '';
}
function thWSummary(W, students) {
  var host = document.getElementById('th-w-summary');
  if (!host) return;
  var rec = thWRecipients(W, students);
  var dl = thWDeadline(W);
  host.innerHTML = W.topics.length
    ? '<b>' + thN(W.count) + ' questions</b> on \u201c' + W.topics.map(function (s) { return esc(thTopicName(s)); }).join(', ') + '\u201d for <b>' + thN(rec.length) + ' students</b> · ' +
      (W.when === 'later' && W.date ? 'sends ' + thJDate(W.date, true) + ' at ' + esc(W.time) : 'sends now') +
      (dl ? ' · due ' + thJDate(dl) : '')
    : '<span class="th-muted">No topic picked yet</span>';
  var err = document.getElementById('th-w-err'); if (err) err.textContent = '';
}
function thWPreview(W, students) {
  var err = document.getElementById('th-w-err');
  var msg = thWCheck(W, students);
  if (msg) { err.textContent = msg; return; }
  W.built = thWBuild(W, students);
  showModal('<div class="th-modal th-modal-wide"><h2>Question preview</h2>' +
    '<p class="muted">These are the questions that will be sent. For a different set, click \u201cOther questions\u201d.</p>' +
    W.built.map(function (b) {
      return '<div class="th-prev-g"><h3>' + (b.lv === '*' ? 'Everyone' : (b.lv ? thLvText(b.lv) + ' students' : 'Students with no level')) +
        ' · ' + thN(b.students.length) + ' students · ' + thN(b.items.length) + ' questions</h3>' +
        (b.items.length < W.count ? '<p class="th-bad">Only ' + thN(b.items.length) + ' questions found for this level.</p>' : '') +
        '<ol class="th-prev" dir="ltr">' + b.items.map(function (x) {
          var q = x.ex;
          return '<li><span class="th-lv th-lv-' + esc(x.lv) + '">' + esc(x.lv.toUpperCase()) + '</span> ' + esc(twQPrompt(q)) +
            ' <span class="th-good">→ ' + esc(twCorrectText(q, null)) + '</span></li>';
        }).join('') + '</ol></div>';
    }).join('') +
    '<div class="th-modal-act"><button class="tw-btn tw-btn-orange" data-action="modal-close">OK</button>' +
    '<button class="tw-btn tw-btn-ghost" id="th-prev-again">🔄 Other questions</button></div></div>');
  setTimeout(function () {
    var b = document.getElementById('th-prev-again');
    if (b) b.addEventListener('click', function () { closeModal(); thWPreview(W, students); });
  }, 60);
}
async function thWSend(W, students, btn) {
  var err = document.getElementById('th-w-err');
  var msg = thWCheck(W, students);
  if (msg) { err.textContent = msg; return; }
  var built = W.built || thWBuild(W, students);
  built = built.filter(function (b) { return b.items.length && b.students.length; });
  if (!built.length) { err.textContent = 'No questions for this selection.'; return; }
  var rec = 0; built.forEach(function (b) { rec += b.students.length; });
  var later = W.when === 'later';
  if (!confirm((later ? 'Schedule this homework for ' + rec + ' students?' : 'Send this homework to ' + rec + ' students?') +
    (built.length > 1 ? '\n(Each level gets its own questions: ' + built.length + ' groups)' : ''))) return;
  btn.disabled = true; var orig = btn.textContent; btn.textContent = 'Sending…';
  var t = twEffTeacher() || state.teacher || {};
  var titleEn = thWTitleEn(W);
  var topic = W.topics.length === 1 ? W.topics[0] : 'mixed';
  var deadline = thWDeadline(W);
  var sendAt = later ? wallTimeToUtc(W.date, W.time || '08:00', teacherTz()).toISOString() : null;
  var made = 0;
  try {
    for (var i = 0; i < built.length; i++) {
      var b = built[i];
      var lvLabel = b.levels.length ? b.levels.map(function (l) { return l.toUpperCase(); }).join(',') : '';
      var title = '📝 ' + titleEn + (lvLabel ? ' (' + lvLabel + ')' : '');
      var row = {
        teacher_id: tchViewId(), teacher_name: t.display_name || '',
        kind: 'homework', title: title, level: b.levels.join(',') || (b.lv && b.lv !== '*' ? b.lv : ''),
        topic: topic, topic_label: titleEn,
        question_count: b.items.length, questions: b.items.map(function (x) { return asV2SnapshotQ(x.ex, x.slug); }),
        student_ids: b.students.map(function (s) { return s.user_id; }),
        note: (W.note || '').trim() || null, deadline: deadline
      };
      if (later) { row.status = 'scheduled'; row.send_at = sendAt; row.send_tz = teacherTz(); }
      var ins = await sb.from('assignments').insert(row).select('id').single();
      if (ins.error) throw ins.error;
      made++;
      if (!later) {
        btn.textContent = 'Letting students know…';
        var body = '📝 Your teacher sent you homework: ' + title + ' — open Muse English to start.';
        var list = b.students;
        for (var k = 0; k < list.length; k += 15) {
          await Promise.all(list.slice(k, k + 15).map(function (s) {
            return Promise.allSettled([
              sb.rpc('send_teacher_message', { p_student: s.user_id, p_body: body }),
              sb.rpc('send_nudge', { p_student: s.user_id })
            ]);
          }));
        }
      }
    }
    trackEvent('teacher_homework_sent', { topics: W.topics.length, students: rec, scheduled: later });
    thInvalidate();
    state.thW = null;
    var short = built.filter(function (b) { return b.items.length < W.count; });
    thToast(later ? 'Homework scheduled ✓' : 'Homework sent to ' + thN(rec) + ' students ✓');
    state.thHwNotice = short.length ? 'For ' + short.map(function (b) { return b.lv ? b.lv.toUpperCase() : 'students with no level'; }).join(', ') +
      ', fewer than ' + thN(W.count) + ' questions were found, so that many were sent.' : '';
    twShowSection('homework');
  } catch (e) {
    err.textContent = (made ? thN(made) + ' groups were sent, but not the rest: ' : 'Not sent: ') + ((e && e.message) || 'Check your connection.');
    if (made) thInvalidate();
    btn.disabled = false; btn.textContent = orig;
  }
}

/* ---------------- activity feed ---------------- */

var TH_FEED_KINDS = [['', 'All'], ['hw', '📝 Homework'], ['study', '⏱ Daily study'], ['grammar_topic_done', '📘 Grammar'],
  ['podcast_complete', '🎧 Podcasts'], ['scenario_done', '💬 Role-plays'], ['shadowing_complete', '🗣 Shadowing'], ['other', '🏅 Other']];
/* Feed items since a day (YYYY-MM-DD): finished homework, milestones and one study line per student per day */
async function thFeedItems(fromDay, withStudy) {
  var students = await twGetStudents();
  var byId = {};
  students.forEach(function (s) { byId[s.user_id] = s; });
  var sinceIso = new Date(fromDay + 'T00:00:00').toISOString();
  var assigns = await thAssigns(30);
  var res = await thResults(assigns.filter(function (a) { return !thIsScheduled(a); }).map(function (a) { return a.id; }));
  var aById = {};
  assigns.forEach(function (a) { aById[a.id] = a; });
  var out = [];
  Object.keys(res).forEach(function (aid) {
    (res[aid] || []).forEach(function (r) {
      if (!r.completed_at || r.completed_at < sinceIso || !byId[r.student_id] || !aById[aid]) return;
      var p = thResPct(r);
      out.push({ at: r.completed_at, sid: r.student_id, kind: 'hw', ico: '📝', aid: aid,
        text: 'did the homework \u201c' + thAsgTitle(aById[aid]) + '\u201d', score: p });
    });
  });
  var ev = await thEvents(sinceIso);
  ev.forEach(function (e) {
    if (!byId[e.user_id]) return;
    var m = TH_EVENT_TXT[e.action] || ['🏅', e.action];
    var txt = m[1];
    if (e.action === 'grammar_topic_done' && e.ref) {
      var slug = String(e.ref).replace(/^gtd-/, '').split(':')[0];
      var nm = thTopicName(slug);
      if (nm) txt = 'finished the grammar lesson \u201c' + nm + '\u201d';
    }
    out.push({ at: e.created_at, sid: e.user_id, kind: e.action, ico: m[0], text: txt });
  });
  if (withStudy) {
    var daily = await thDaily(fromDay);
    daily.forEach(function (r) {
      var min = Math.round((r.seconds_in_app || 0) / 60);
      if (!byId[r.user_id] || (min < 1 && !r.lessons_opened && !r.quizzes_completed)) return;
      var bits = [];
      if (min) bits.push(thN(min) + ' min');
      if (r.lessons_opened) bits.push(thN(r.lessons_opened) + (r.lessons_opened === 1 ? ' lesson' : ' lessons'));
      if (r.quizzes_completed) bits.push(thN(r.quizzes_completed) + (r.quizzes_completed === 1 ? ' quiz' : ' quizzes'));
      if (r.podcast_seconds >= 60) bits.push(thN(Math.round(r.podcast_seconds / 60)) + ' min of podcasts');
      out.push({ at: r.day + 'T23:59:00', day: r.day, sid: r.user_id, kind: 'study', ico: '⏱', text: 'practiced: ' + bits.join(', '), min: min });
    });
  }
  out.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
  return { items: out, byId: byId };
}
function thFeedHTML(items, byId) {
  var lastDay = '';
  return '<div class="th-feed">' + items.map(function (it) {
    var d = it.day || thDay(it.at), head = '';
    if (d !== lastDay) { lastDay = d; head = '<div class="th-feed-day">' + (d === thDay(new Date()) ? 'Today' : (d === thDaysAgoDay(1) ? 'Yesterday' : thJDate(d, true))) + '</div>'; }
    var s = byId[it.sid];
    return head + '<div class="th-feed-i"><span class="th-feed-ico">' + it.ico + '</span>' +
      '<span class="th-feed-t"><button class="th-feed-who" data-thgo="student" data-thstu="' + it.sid + '">' + esc(thName(s)) + '</button> ' + esc(it.text) +
      (it.score !== undefined && it.score !== null ? ' ' + thScoreChip(it.score) : '') +
      '<small>' + (it.kind === 'study' ? '' : thAgoTime(it.at)) + '</small></span></div>';
  }).join('') + '</div>';
}
async function thFillFeed(host, n) {
  if (!host) return;
  try {
    var F = await thFeedItems(thDaysAgoDay(2), false);
    if (!document.body.contains(host)) return;
    host.innerHTML = F.items.length ? thFeedHTML(F.items.slice(0, n), F.byId) : thEmpty('🌙', 'No notable activity in the last 3 days');
    thWireGo(host);
  } catch (e) { host.innerHTML = thEmpty('⚠️', 'Couldn\u2019t load activity'); }
}

/* ---------------- page: activity ---------------- */

async function thPageActivity(c) {
  var f = state.thActFilter || (state.thActFilter = { days: 3, kind: '', q: '', shown: 80 });
  c.innerHTML = thHead('Activity', 'Everything your students did in the app, newest first: homework, finished lessons, podcasts and daily study time.') +
    '<div class="th-filters">' +
      '<div class="th-seg" id="th-a-days">' + [[1, 'Today'], [3, '3 days'], [7, '1 week'], [14, '2 weeks']].map(function (d) {
        return '<button data-d="' + d[0] + '" class="' + (f.days === d[0] ? 'on' : '') + '">' + d[1] + '</button>'; }).join('') + '</div>' +
      '<select class="th-input" id="th-a-kind">' + TH_FEED_KINDS.map(function (k) {
        return '<option value="' + k[0] + '"' + (f.kind === k[0] ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('') + '</select>' +
      '<input class="th-input th-search" id="th-a-q" placeholder="🔍 Student name" value="' + esc(f.q) + '">' +
    '</div><div id="th-a-sum"></div><div id="th-a-body">' + thLoading() + '</div>';
  var host = document.getElementById('th-a-body');
  var F;
  async function load() {
    host.innerHTML = thLoading();
    try { await thMeta(); F = await thFeedItems(thDaysAgoDay(f.days - 1), true); }
    catch (e) { host.innerHTML = thEmpty('⚠️', 'Couldn\u2019t load activity', esc((e && e.message) || '')); return; }
    paint();
  }
  function paint() {
    if (!document.body.contains(host)) return;
    var q = f.q.trim().toLowerCase();
    var known = { hw: 1, study: 1, grammar_topic_done: 1, podcast_complete: 1, scenario_done: 1, shadowing_complete: 1 };
    var vis = F.items.filter(function (it) {
      if (f.kind === 'other' ? known[it.kind] : (f.kind && it.kind !== f.kind)) return false;
      if (q && thName(F.byId[it.sid]).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var who = {}, min = 0, hw = 0;
    F.items.forEach(function (it) { who[it.sid] = 1; if (it.kind === 'study') min += it.min || 0; if (it.kind === 'hw') hw++; });
    document.getElementById('th-a-sum').innerHTML = '<div class="th-sumline">' + thN(Object.keys(who).length) + ' students active · ' +
      thN(Math.round(min / 60)) + ' hours of study · ' + thN(hw) + ' homework done</div>';
    host.innerHTML = vis.length ? thFeedHTML(vis.slice(0, f.shown), F.byId) +
      (vis.length > f.shown ? '<button class="tw-btn tw-btn-ghost tw-btn-block" id="th-a-more">Show more (' + thN(vis.length - f.shown) + ')</button>' : '')
      : thEmpty('🌙', 'No activity matches these filters');
    thWireGo(host);
    var mb = document.getElementById('th-a-more');
    if (mb) mb.addEventListener('click', function () { f.shown += 120; paint(); });
  }
  Array.prototype.forEach.call(c.querySelectorAll('#th-a-days button'), function (b) {
    b.addEventListener('click', function () {
      f.days = +b.getAttribute('data-d'); f.shown = 80;
      Array.prototype.forEach.call(c.querySelectorAll('#th-a-days button'), function (x) { x.classList.toggle('on', x === b); });
      load();
    });
  });
  document.getElementById('th-a-kind').addEventListener('change', function () { f.kind = this.value; f.shown = 80; if (F) paint(); });
  document.getElementById('th-a-q').addEventListener('input', function () { f.q = this.value; if (F) paint(); });
  load();
}

/* ---------------- page: reports ---------------- */

async function thPageReports(c) {
  var f = state.thRepFilter || (state.thRepFilter = { days: 30, lv: '', sort: 'min', dir: 1 });
  c.innerHTML = thHead('Class report', 'Your class at a glance: who was active, how much homework got done, scores, and the topics the class finds hardest.',
      '<button class="tw-btn tw-btn-ghost tw-btn-sm" id="th-r-print">🖨 Print / PDF</button><button class="tw-btn tw-btn-ghost tw-btn-sm" id="th-r-csv">⬇ Export to Excel</button>') +
    '<div class="th-filters">' +
      '<div class="th-seg" id="th-r-days">' + [[7, '7 days'], [30, '30 days'], [90, '90 days']].map(function (d) {
        return '<button data-d="' + d[0] + '" class="' + (f.days === d[0] ? 'on' : '') + '">' + d[1] + '</button>'; }).join('') + '</div>' +
      '<select class="th-input" id="th-r-lv"><option value="">All levels</option>' + TH_LEVELS.map(function (l) {
        return '<option value="' + l + '"' + (f.lv === l ? ' selected' : '') + '>' + thLvText(l) + '</option>'; }).join('') + '</select>' +
    '</div><div id="th-r-body">' + thLoading('Building the report…') + '</div>';
  var host = document.getElementById('th-r-body');
  var rowsForCsv = [];
  async function load() {
    host.innerHTML = thLoading('Building the report…');
    var B;
    try { B = await thBundle(f.days); } catch (e) { host.innerHTML = thEmpty('⚠️', 'Couldn\u2019t build the report', esc((e && e.message) || '')); return; }
    if (!document.body.contains(host)) return;
    var S = B.students.filter(function (s) { return !f.lv || String(s.level || '').toLowerCase() === f.lv; });
    if (!S.length) { host.innerHTML = thEmpty('👥', 'No students at this level'); return; }
    var inS = {};
    S.forEach(function (s) { inS[s.user_id] = 1; });
    var days = [];
    for (var i = f.days - 1; i >= 0; i--) days.push(thDaysAgoDay(i));
    var actByDay = {}, minByDay = {};
    B.daily.forEach(function (r) {
      if (!inS[r.user_id]) return;
      var on = (r.seconds_in_app || 0) > 0 || (r.lessons_opened || 0) > 0 || (r.quizzes_completed || 0) > 0;
      if (on) actByDay[r.day] = (actByDay[r.day] || 0) + 1;
      minByDay[r.day] = (minByDay[r.day] || 0) + Math.round((r.seconds_in_app || 0) / 60);
    });
    var active = 0, totalMin = 0, daysSum = 0, got = 0, done = 0, pS = 0, pN = 0;
    var rows = S.map(function (s) {
      var st = B.study[s.user_id] || {}, h = B.hw[s.user_id] || {};
      if (st.days) { active++; daysSum += st.days; }
      totalMin += Math.round((st.sec || 0) / 60);
      got += h.got || 0; done += h.done || 0; pS += h.pctSum || 0; pN += h.pctN || 0;
      return { s: s, name: thName(s), level: String(s.level || '').toLowerCase(), days: st.days || 0, min: Math.round((st.sec || 0) / 60),
        lessons: st.lessons || 0, quizzes: st.quizzes || 0, pod: Math.round((st.podSec || 0) / 60), got: h.got || 0, done: h.done || 0,
        avg: h.avg === undefined ? null : h.avg, gap: twDaysSince(s.last_active), streak: s.current_streak || 0 };
    });
    /* homework completion by week (oldest first) */
    var weeks = [];
    for (var w = Math.ceil(f.days / 7) - 1; w >= 0; w--) {
      var from = Date.now() - (w + 1) * 7 * 86400000, to = Date.now() - w * 7 * 86400000;
      var g2 = 0, d2 = 0;
      B.assigns.forEach(function (a) {
        if (thIsScheduled(a)) return;
        var t = new Date(thSentAt(a)).getTime();
        if (t < from || t >= to) return;
        var rs = {}; (B.results[a.id] || []).forEach(function (r) { rs[r.student_id] = 1; });
        (a.student_ids || []).forEach(function (sid) { if (!inS[sid]) return; g2++; if (rs[sid]) d2++; });
      });
      weeks.push({ label: w === 0 ? 'This week' : thN(w) + (w === 1 ? ' week ago' : ' weeks ago'), pct: g2 ? d2 / g2 * 100 : 0, got: g2 });
    }
    var allRes = [];
    B.assigns.forEach(function (a) { (B.results[a.id] || []).forEach(function (r) { if (inS[r.student_id]) allRes.push(r); }); });
    var weak = thWeakPoints(allRes, 5).filter(function (p) { return p.pct < 75; }).slice(0, 8);
    var topicAcc = {};
    thWeakPoints(allRes, 1).forEach(function (p) {
      if (!p.topic) return;
      var t = topicAcc[p.topic] || (topicAcc[p.topic] = { n: 0, ok: 0 });
      t.n += p.n; t.ok += p.ok;
    });
    var topics = Object.keys(topicAcc).map(function (k) { return { slug: k, n: topicAcc[k].n, pct: topicAcc[k].ok / topicAcc[k].n * 100 }; })
      .filter(function (t) { return t.n >= 10; }).sort(function (a, b) { return a.pct - b.pct; });
    var byLv = {};
    rows.forEach(function (r) {
      var k = r.level || 'none', x = byLv[k] || (byLv[k] = { n: 0, act: 0, got: 0, done: 0, pS: 0, pN: 0 });
      x.n++; if (r.days) x.act++;
      var h = B.hw[r.s.user_id]; if (h) { x.got += h.got; x.done += h.done; x.pS += h.pctSum; x.pN += h.pctN; }
    });
    var topStudy = rows.slice().sort(function (a, b) { return b.min - a.min; }).filter(function (r) { return r.min > 0; }).slice(0, 5);
    var topScore = rows.filter(function (r) { return r.avg !== null && r.done >= 2; }).sort(function (a, b) { return b.avg - a.avg; }).slice(0, 5);
    var quiet = rows.filter(function (r) { return r.gap === null || r.gap >= 7; }).length;
    var kpi = function (val, label, sub) { return '<div class="th-kpi"><b>' + val + '</b><span>' + label + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>'; };
    var mini = function (list, valFn) {
      return list.length ? '<div class="th-list">' + list.map(function (r, i) {
        return '<div class="th-li"><button class="th-li-main" data-thgo="student" data-thstu="' + r.s.user_id + '"><span class="th-rank">' + thN(i + 1) + '</span>' +
          twAvatar(r.name) + '<span><b>' + esc(r.name) + '</b><small>' + thLvChip(r.level) + '</small></span></button>' + valFn(r) + '</div>';
      }).join('') + '</div>' : thEmpty('—', 'No data');
    };
    rowsForCsv = rows;
    host.innerHTML =
      '<div class="th-kpis th-kpis-5">' +
        kpi(thN(active) + '<small> of ' + thN(S.length) + '</small>', 'Active students', thPctTxt(active / S.length * 100) + ' of the class') +
        kpi(active ? thN(Math.round(daysSum / active * 10) / 10) : '—', 'Avg active days', 'Per active student') +
        kpi(thN(Math.round(totalMin / 60)), 'Study hours', active ? 'Avg ' + thN(Math.round(totalMin / active)) + ' min per student' : '') +
        kpi(got ? thPctTxt(done / got * 100) : '—', 'Homework done', thN(done) + ' of ' + thN(got)) +
        kpi(thPctTxt(pN ? pS / pN : null), 'Average score', pN ? thN(pN) + ' scored homework' : '') +
      '</div>' +
      '<div class="th-grid2">' +
        '<section class="th-card"><div class="th-card-h"><h2>🟢 Active students per day</h2></div>' +
          thBars(days.map(function (d) { return actByDay[d] || 0; }), days.map(function (d) { return thJDate(d); }), { unit: ' students' }) + '</section>' +
        '<section class="th-card"><div class="th-card-h"><h2>⏱ Class study minutes per day</h2></div>' +
          thBars(days.map(function (d) { return minByDay[d] || 0; }), days.map(function (d) { return thJDate(d); }), { unit: ' min', cls: 'th-chart-bar th-chart-bar2' }) + '</section>' +
      '</div>' +
      '<div class="th-grid2">' +
        '<section class="th-card"><div class="th-card-h"><h2>📝 Homework done per week</h2></div>' +
          '<div class="th-list">' + weeks.map(function (w) {
            return '<div class="th-weekrow"><span>' + w.label + '</span>' + thBar(w.pct, 'th-bar-lg') + '<b>' + (w.got ? thPctTxt(w.pct) : '—') + '</b><small>' + (w.got ? thN(w.got) + ' sent' : 'None sent') + '</small></div>';
          }).join('') + '</div></section>' +
        '<section class="th-card"><div class="th-card-h"><h2>📶 Levels</h2></div><div class="th-tablewrap"><table class="th-table th-table-sm"><thead><tr><th>Level</th><th>Students</th><th>Active</th><th>Homework done</th><th>Avg score</th></tr></thead><tbody>' +
          TH_LEVELS.concat(['none']).filter(function (l) { return byLv[l]; }).map(function (l) {
            var x = byLv[l];
            return '<tr><td>' + (l === 'none' ? 'No level' : thLvChip(l)) + '</td><td>' + thN(x.n) + '</td><td>' + thPctTxt(x.act / x.n * 100) + '</td><td>' +
              (x.got ? thPctTxt(x.done / x.got * 100) : '—') + '</td><td>' + thScoreChip(x.pN ? x.pS / x.pN : null) + '</td></tr>';
          }).join('') + '</tbody></table></div></section>' +
      '</div>' +
      '<section class="th-card"><div class="th-card-h"><h2>🎯 Where the class makes the most mistakes</h2><small>From homework answers</small></div>' +
        (weak.length ? '<div class="th-list">' + weak.map(function (p) {
          return '<div class="th-weak"><span><b dir="ltr">' + esc(p.title) + '</b><small>' + esc(thTopicName(p.topic)) + ' · ' + thN(p.n) + ' answers</small></span>' +
            thBar(p.pct) + thScoreChip(p.pct) +
            '<button class="th-mini" data-thgo="new-homework" data-thprefill=\'' + esc(JSON.stringify({ topics: [p.topic], points: [p.id] })) + '\'>Give practice</button></div>';
        }).join('') + '</div>' : thEmpty('✨', allRes.length ? 'No shared weak spots' : 'No homework done in this period yet')) +
        (topics.length ? '<details class="th-more"><summary>Class accuracy by topic (' + thN(topics.length) + ' topics)</summary><div class="th-list">' + topics.map(function (t) {
          return '<div class="th-weekrow"><span>' + esc(thTopicName(t.slug)) + '</span>' + thBar(t.pct, 'th-bar-lg') + '<b>' + thPctTxt(t.pct) + '</b><small>' + thN(t.n) + ' answers</small></div>';
        }).join('') + '</div></details>' : '') +
      '</section>' +
      '<div class="th-grid3">' +
        '<section class="th-card"><div class="th-card-h"><h2>⏱ Most study time</h2></div>' + mini(topStudy, function (r) { return '<span class="th-chip">' + thN(r.min) + ' min</span>'; }) + '</section>' +
        '<section class="th-card"><div class="th-card-h"><h2>🏆 Top scores</h2></div>' + mini(topScore, function (r) { return thScoreChip(r.avg); }) + '</section>' +
        '<section class="th-card"><div class="th-card-h"><h2>😴 Quiet students</h2></div>' +
          '<div class="th-bigstat"><b>' + thN(quiet) + '</b><span>away for 7 days or more</span>' +
          '<button class="th-link" id="th-r-quiet">See the list →</button></div></section>' +
      '</div>' +
      '<section class="th-card"><div class="th-card-h"><h2>👥 Student table</h2><small>Last ' + thN(f.days) + ' days · click a column heading to sort</small></div>' +
        '<div class="th-tablewrap"><table class="th-table"><thead><tr>' + [['name', 'Student'], ['level', 'Level'], ['days', 'Active days'], ['min', 'Study min'],
          ['lessons', 'Lessons'], ['done', 'Homework done'], ['avg', 'Avg score'], ['gap', 'Last active']].map(function (h) {
            return '<th data-thrs="' + h[0] + '">' + h[1] + '</th>'; }).join('') + '</tr></thead><tbody id="th-r-tbody"></tbody></table></div></section>';
    thWireGo(host);
    document.getElementById('th-r-quiet').addEventListener('click', function () {
      var sf = state.thStuFilter || (state.thStuFilter = { q: '', lv: '', st: '', sort: 'gap', dir: 1, shown: 60 });
      sf.st = 'quiet'; sf.lv = f.lv; twShowSection('students');
    });
    var paintTable = function () {
      var k = f.sort, d = f.dir;
      var list = rows.slice().sort(function (a, b) {
        var x = a[k], y = b[k];
        if (k === 'gap') { x = x === null ? 1e9 : x; y = y === null ? 1e9 : y; return (x - y) * d; }
        if (k === 'name' || k === 'level') return String(x).localeCompare(String(y), 'en') * d;
        x = x === null ? -1 : x; y = y === null ? -1 : y;
        return (y - x) * d;
      });
      document.getElementById('th-r-tbody').innerHTML = list.map(function (r) {
        return '<tr class="th-tr" data-sid="' + r.s.user_id + '"><td><span class="th-who">' + twAvatar(r.name) + '<b>' + esc(r.name) + '</b></span></td><td>' + thLvChip(r.level) + '</td>' +
          '<td>' + thN(r.days) + '</td><td>' + thN(r.min) + '</td><td>' + thN(r.lessons) + '</td>' +
          '<td>' + (r.got ? thN(r.done) + '/' + thN(r.got) : '—') + '</td><td>' + thScoreChip(r.avg) + '</td><td>' + thAgo(r.s.last_active) + '</td></tr>';
      }).join('');
      Array.prototype.forEach.call(host.querySelectorAll('[data-thrs]'), function (th) {
        var on = th.getAttribute('data-thrs') === f.sort;
        th.classList.toggle('on', on);
        th.textContent = th.textContent.replace(/ [▾▴]$/, '') + (on ? (f.dir > 0 ? ' ▾' : ' ▴') : '');
      });
    };
    Array.prototype.forEach.call(host.querySelectorAll('[data-thrs]'), function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-thrs');
        if (f.sort === k) f.dir = -f.dir; else { f.sort = k; f.dir = 1; }
        paintTable();
      });
    });
    document.getElementById('th-r-tbody').addEventListener('click', function (e) {
      var tr = e.target.closest('.th-tr');
      if (tr) { state.thStudentId = tr.getAttribute('data-sid'); twShowSection('student'); }
    });
    paintTable();
  }
  Array.prototype.forEach.call(c.querySelectorAll('#th-r-days button'), function (b) {
    b.addEventListener('click', function () {
      f.days = +b.getAttribute('data-d');
      Array.prototype.forEach.call(c.querySelectorAll('#th-r-days button'), function (x) { x.classList.toggle('on', x === b); });
      load();
    });
  });
  document.getElementById('th-r-lv').addEventListener('change', function () { f.lv = this.value; load(); });
  document.getElementById('th-r-print').addEventListener('click', function () { window.print(); });
  document.getElementById('th-r-csv').addEventListener('click', function () {
    var out = [['Name', 'Email', 'Level', 'Active days', 'Study minutes', 'Lessons', 'Quizzes', 'Podcast minutes', 'Homework received', 'Homework done', 'Average score %', 'Streak days', 'Last active']];
    rowsForCsv.forEach(function (r) {
      out.push([r.name, r.s.email || '', (r.level || '').toUpperCase(), r.days, r.min, r.lessons, r.quizzes, r.pod, r.got, r.done,
        r.avg === null ? '' : Math.round(r.avg), r.streak, r.s.last_active || '']);
    });
    thCsv('class-report-' + f.days + 'd-' + thDay(new Date()) + '.csv', out);
  });
  load();
}

/* ---------------- routing + styles ---------------- */

/* Sections drawn by this file. Returns false for sections the old pages draw. */
var TH_PAGES = {
  overview: thPageHome, students: thPageStudents, student: thPageStudent, 'student-report': thPageStudent,
  homework: thPageHomework, assignments: thPageHomework, 'hw-group': thPageGroup, 'new-homework': thPageWizard,
  planner: thPagePlanner, reports: thPageReports, 'class-report': thPageReports, daily: thPageReports, activity: thPageActivity
};
/* Parent nav item to highlight for each section */
var TH_NAV_OF = { student: 'students', 'student-report': 'students', assignments: 'homework', 'hw-group': 'homework',
  'new-homework': 'homework', planner: 'homework', compose: 'homework', 'assignment-detail': 'homework',
  'class-report': 'reports', daily: 'reports' };
function thRoute(name, c) {
  thInjectCss();
  var fn = TH_PAGES[name];
  c.setAttribute('dir', 'ltr');
  c.classList.toggle('th-page', !!fn);
  if (!fn) return false;
  if (name === 'student-report' && state.twReportUid) state.thStudentId = state.twReportUid;
  Promise.resolve(fn(c)).catch(function (e) {
    c.innerHTML = thEmpty('⚠️', 'This page didn\u2019t open', esc((e && e.message) || String(e)));
  });
  return true;
}
function thInjectCss() {
  if (document.getElementById('th-css')) return;
  var st = document.createElement('style');
  st.id = 'th-css';
  st.textContent = [
    /* English, left to right (the shell is the portal's own, 26-portal.js + css/main.css) */
    '#tw-content[dir=ltr]{font-family:inherit}',
    '.th-page{color:var(--tw-ink);font-size:15px;line-height:1.65}',
    '.th-head h1,.th-ghead h1,.th-prof-main h1{font-family:"Lora",Georgia,serif;font-weight:600;letter-spacing:-.01em}',
    '.th-page [dir=ltr]{font-family:"Avenir Next",system-ui,sans-serif;unicode-bidi:isolate}',
    '.th-head{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;margin:0 0 1.2rem;flex-wrap:wrap}',
    '.th-head h1{font-size:1.75rem;margin:0 0 .25rem;font-weight:800;color:var(--tw-ink)}',
    '.th-head p{margin:0;color:var(--tw-body);max-width:640px}',
    '.th-head-act{display:flex;gap:.5rem;flex-wrap:wrap}',
    '.th-back{background:none;border:0;color:#4A90D9;font:inherit;font-weight:700;cursor:pointer;padding:.2rem 0;margin-bottom:.8rem}',
    '.th-muted{color:#8A8FA0}.th-center{text-align:center}.th-good{color:#2E7D32}.th-bad{color:#C62828}.th-ok{color:#2E7D32;font-size:.85rem;margin-inline-start:.4rem}',
    '.th-err{color:#C62828;font-size:.9rem;min-height:1.2em}',
    '.th-card{background:#fff;border:1px solid var(--tw-line);border-radius:18px;padding:1.1rem 1.2rem;margin-bottom:1rem;box-shadow:0 2px 10px rgba(180,150,120,.06);min-width:0}',
    '.th-card-h{display:flex;justify-content:space-between;align-items:center;gap:.6rem;margin-bottom:.7rem}',
    '.th-card-h h2{font-size:1.05rem;margin:0;font-weight:800}.th-card-h small{color:#8A8FA0}',
    '.th-grid2{display:grid;grid-template-columns:1fr 1fr;gap:1rem}.th-grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:1rem}',
    '.th-grid2>.th-card,.th-grid3>.th-card{margin-bottom:0}.th-grid2,.th-grid3{margin-bottom:1rem}',
    '.th-quick{display:grid;grid-template-columns:repeat(4,1fr);gap:.8rem;margin-bottom:1.1rem}',
    '.th-qbtn{display:flex;flex-direction:column;align-items:flex-start;gap:.15rem;background:#fff;border:1px solid var(--tw-line);border-radius:16px;padding:.9rem 1rem;cursor:pointer;font:inherit;text-align:left;color:var(--tw-ink);transition:transform .08s,box-shadow .15s}',
    '.th-qbtn:hover{box-shadow:0 6px 18px rgba(180,150,120,.15);transform:translateY(-1px)}',
    '.th-qbtn span{font-size:1.5rem}.th-qbtn b{font-size:1.02rem}.th-qbtn small{color:#8A8FA0;font-size:.82rem}',
    '.th-qbtn-main{background:var(--tw-orange);border-color:var(--tw-orange);color:#fff}.th-qbtn-main small{color:#FFE3D6}',
    '.th-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:.8rem;margin-bottom:1rem}.th-kpis-5{grid-template-columns:repeat(5,1fr)}',
    '.th-kpi{background:#fff;border:1px solid var(--tw-line);border-radius:16px;padding:.9rem 1rem;display:flex;flex-direction:column;gap:.1rem;min-width:0}',
    '.th-kpi-ico{font-size:1.2rem}.th-kpi b{font-size:1.7rem;font-weight:800;line-height:1.2}.th-kpi b small{font-size:.9rem;color:#8A8FA0;font-weight:600}',
    '.th-kpi span{color:var(--tw-body);font-weight:600;font-size:.9rem}.th-kpi>small{color:#8A8FA0;font-size:.8rem}',
    '.th-kpi-sm b{font-size:1.35rem}',
    '.th-list{display:flex;flex-direction:column;gap:.35rem}',
    '.th-li{display:flex;align-items:center;gap:.5rem;padding:.35rem .3rem;border-radius:12px}.th-li:hover{background:#FBF7F0}',
    '.th-li-main{flex:1;display:flex;align-items:center;gap:.6rem;background:none;border:0;font:inherit;cursor:pointer;text-align:left;color:inherit;min-width:0;padding:0}',
    '.th-li-main>span:last-child{display:flex;flex-direction:column;min-width:0}.th-li-main small{color:#8A8FA0;font-size:.8rem}',
    '.th-li-main b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.th-rank{width:1.4rem;color:#A08C6E;font-weight:800;text-align:center}',
    '.th-mini{background:#F7F1E6;border:0;border-radius:10px;padding:.35rem .7rem;font:inherit;font-size:.82rem;font-weight:700;color:#6B5B3E;cursor:pointer;white-space:nowrap}',
    '.th-mini:hover{background:#F0E6D2}.th-mini:disabled{opacity:.6;cursor:default}',
    '.th-link{background:none;border:0;color:#4A90D9;font:inherit;font-weight:700;font-size:.88rem;cursor:pointer;padding:.2rem 0}',
    '.th-chip{display:inline-flex;align-items:center;gap:.25rem;padding:.2rem .65rem;border-radius:999px;font-size:.78rem;font-weight:700;background:#F1F2F4;color:#5B6478;white-space:nowrap}',
    '.th-chip-green{background:#E4F5DB;color:#3E8E2F}.th-chip-orange{background:#FFF0D6;color:#C77F0A}.th-chip-red{background:#FDE8E8;color:#D33A3A}.th-chip-purple{background:#EFE9FB;color:#7C5CFC}',
    '.th-lv{display:inline-block;min-width:2.1rem;text-align:center;padding:.1rem .4rem;border-radius:7px;font-size:.74rem;font-weight:800;direction:ltr;font-family:"Avenir Next",system-ui,sans-serif;background:#EEF1F6;color:#5B6478}',
    '.th-lv-a1{background:#E4F5DB;color:#3E8E2F}.th-lv-a2{background:#DDF0FB;color:#1D7FBF}.th-lv-b1{background:#E7E4FB;color:#6C5CE7}.th-lv-b2{background:#FFF0D6;color:#C77F0A}.th-lv-c1{background:#FDE3E3;color:#D34F4F}.th-lv-c2{background:#232B4D;color:#fff}',
    '.th-sc{display:inline-block;min-width:2.8rem;text-align:center;padding:.15rem .5rem;border-radius:8px;font-weight:800;font-size:.85rem}',
    '.th-sc-good{background:#E4F5DB;color:#2E7D32}.th-sc-mid{background:#FFF0D6;color:#B26A00}.th-sc-low{background:#FDE8E8;color:#C62828}.th-sc-none{color:#A0A6B5}',
    '.th-bar{display:inline-block;width:70px;height:7px;background:#EFE8DA;border-radius:9px;overflow:hidden;vertical-align:middle}.th-bar i{display:block;height:100%;background:#58B368;border-radius:9px}',
    '.th-bar-lg{width:100%;flex:1;height:9px}',
    '.th-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-inline-end:.4rem}.th-dot-green{background:#4C9A2A}.th-dot-orange{background:#F0A030}.th-dot-red{background:#E05252}',
    '.th-empty{text-align:center;padding:1.4rem .8rem;color:#8A8FA0}.th-empty-ico{font-size:2rem}.th-empty b{display:block;color:var(--tw-ink);margin:.3rem 0}.th-empty p{margin:0 0 .8rem}',
    '.th-loading{display:flex;align-items:center;justify-content:center;gap:.6rem;padding:1.6rem;color:#8A8FA0}.th-loading .tw-spin{width:22px;height:22px;border-width:3px}',
    '.th-filters{display:flex;gap:.6rem;flex-wrap:wrap;align-items:center;margin-bottom:1rem}',
    '.th-input{font:inherit;border:1px solid #E7DFCF;background:#fff;border-radius:12px;padding:.5rem .8rem;color:var(--tw-ink);min-width:0}',
    '.th-input:focus{outline:2px solid #F7C7B2;border-color:var(--tw-orange)}',
    'textarea.th-input{width:100%;box-sizing:border-box;resize:vertical}',
    '.th-search{flex:1;min-width:200px}.th-step>.th-search{display:block;width:100%;box-sizing:border-box}',
    '.th-seg{display:inline-flex;background:#F4EEE3;border-radius:12px;padding:3px;gap:2px;flex-wrap:wrap}',
    '.th-seg button{border:0;background:none;font:inherit;font-size:.88rem;font-weight:700;color:#6B5B3E;padding:.4rem .85rem;border-radius:9px;cursor:pointer}',
    '.th-seg button.on{background:#fff;color:var(--tw-ink);box-shadow:0 1px 4px rgba(120,90,50,.15)}',
    '.th-seg-lg button{padding:.6rem 1rem}',
    '.th-sumline{color:var(--tw-body);font-size:.9rem;margin:-.3rem 0 .8rem}',
    '.th-notice{background:#FFF6E8;border:1px solid #F0D9A8;border-radius:12px;padding:.6rem .9rem;margin-bottom:1rem;color:#7A5E2E}',
    '.th-selbar{position:sticky;top:.5rem;z-index:5;display:flex;align-items:center;gap:.6rem;background:#232B4D;color:#fff;border-radius:14px;padding:.5rem .8rem;margin-bottom:.8rem}',
    '.th-selbar span{flex:1;font-weight:700}',
    '.th-tablewrap{overflow-x:auto;background:#fff;border:1px solid var(--tw-line);border-radius:16px}',
    '.th-card .th-tablewrap{border:0;border-radius:0}',
    '.th-table{width:100%;border-collapse:collapse;font-size:.9rem}',
    '.th-table th{text-align:left;font-size:.78rem;color:#8A8FA0;font-weight:700;padding:.65rem .7rem;border-bottom:1px solid var(--tw-line);white-space:nowrap;cursor:pointer;user-select:none;background:#FFFDF9}',
    '.th-table th.on{color:var(--tw-ink)}.th-table td{padding:.55rem .7rem;border-bottom:1px solid #F6F0E4;white-space:nowrap}',
    '.th-table-sm th{cursor:default}',
    '.th-tr{cursor:pointer}.th-tr:hover td{background:#FFFBF4}',
    '.th-c-chk{width:2rem}.th-c-chk input{width:17px;height:17px}',
    '.th-who{display:flex;align-items:center;gap:.55rem}.th-who>span{display:flex;flex-direction:column;line-height:1.3}.th-who small{color:#A0A6B5;font-size:.74rem}',
    '.th-who .tw-av,.th-li .tw-av,.th-pick .tw-av{width:32px;height:32px;font-size:.85rem}',
    '.th-hwcell{display:inline-flex;align-items:center;gap:.4rem}',
    '.th-hwlist{display:flex;flex-direction:column;gap:.5rem}',
    '.th-hw{display:grid;grid-template-columns:auto 1fr auto auto auto;gap:.8rem;align-items:center;background:#fff;border:1px solid var(--tw-line);border-radius:14px;padding:.7rem .9rem;cursor:pointer;font:inherit;text-align:left;color:inherit;width:100%}',
    '.th-card .th-hw{border-color:#F3EDE0}.th-hw:hover{box-shadow:0 4px 14px rgba(180,150,120,.14)}',
    '.th-hw-ico{width:40px;height:40px;border-radius:12px;background:#FDEBD8;display:inline-flex;align-items:center;justify-content:center;font-size:1.2rem}',
    '.th-hw-ico-lg{width:56px;height:56px;font-size:1.7rem;flex-shrink:0}',
    '.th-hw-main{display:flex;flex-direction:column;min-width:0}.th-hw-main b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.th-hw-main small{color:#8A8FA0;font-size:.8rem}',
    '.th-hw-prog{display:flex;align-items:center;gap:.45rem}.th-hw-n{font-weight:800;font-size:.88rem}',
    '.th-ghead{display:flex;gap:1rem;align-items:flex-start;margin-bottom:1rem}.th-ghead>div{flex:1;min-width:0}.th-ghead h1{margin:0 0 .2rem;font-size:1.5rem}.th-ghead p{margin:.1rem 0}',
    '.th-note{background:#FFF9EF;border-radius:10px;padding:.4rem .7rem;display:inline-block}',
    '.th-actions{display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:1rem}.th-danger{color:#C62828!important;border-color:#F0B4B4!important}',
    '.th-q{border:1px solid #F3EDE0;border-radius:12px;padding:.55rem .7rem;margin-bottom:.45rem;background:#FFFDF8}.th-q.bad{border-color:#F6D2D2}',
    '.th-q-h{display:flex;gap:.55rem;align-items:flex-start}.th-q-n{font-weight:800;color:#A08C6E}.th-q-p{flex:1}.th-q-m{font-weight:800}.th-q.ok .th-q-m{color:#2E7D32}.th-q.bad .th-q-m{color:#C62828}',
    '.th-q-d{font-size:.86rem;color:var(--tw-body);margin-top:.3rem}.th-q-x{color:#8A8FA0;margin-top:.25rem}',
    '.th-hwrow{border-bottom:1px solid #F6F0E4;padding:.5rem 0}.th-hwrow-h{display:flex;align-items:center;gap:.6rem;flex-wrap:wrap}.th-hwrow-h .th-hw-main{flex:1}.th-ans{margin-top:.5rem}',
    '.th-weak{display:flex;align-items:center;gap:.6rem;padding:.4rem .2rem;border-bottom:1px solid #F6F0E4}.th-weak>span:first-child{flex:1;display:flex;flex-direction:column;min-width:0}.th-weak small{color:#8A8FA0;font-size:.8rem}',
    '.th-weekrow{display:flex;align-items:center;gap:.7rem;padding:.3rem 0}.th-weekrow>span{width:8.5rem;flex-shrink:0;font-size:.88rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.th-weekrow small{color:#8A8FA0;width:5.5rem;flex-shrink:0}.th-weekrow b{width:3rem;text-align:center}',
    '.th-bigstat{display:flex;flex-direction:column;align-items:center;gap:.2rem;padding:.8rem 0}.th-bigstat b{font-size:2.4rem}.th-bigstat span{color:var(--tw-body)}',
    '.th-feed{display:flex;flex-direction:column}.th-feed-day{font-weight:800;color:#A08C6E;font-size:.82rem;margin:.7rem 0 .2rem}',
    '.th-feed-i{display:flex;gap:.6rem;align-items:flex-start;padding:.4rem 0;border-bottom:1px solid #F6F0E4}.th-feed-ico{font-size:1.1rem;width:1.6rem;text-align:center}',
    '.th-feed-t{flex:1}.th-feed-t small,.th-feed-i>span>small{display:block;color:#A0A6B5;font-size:.76rem}.th-feed-i>span:not(.th-feed-ico){flex:1}.th-feed-ico{flex:0 0 1.6rem}',
    '.th-feed-who{background:none;border:0;padding:0;font:inherit;font-weight:800;color:var(--tw-ink);cursor:pointer}.th-feed-who:hover{color:var(--tw-orange)}',
    '.th-prof{display:flex;gap:1rem;align-items:center;background:#fff;border:1px solid var(--tw-line);border-radius:20px;padding:1.1rem 1.2rem;margin-bottom:1rem;flex-wrap:wrap}',
    '.th-av-xl{width:64px!important;height:64px!important;font-size:1.6rem!important}',
    '.th-prof-main{flex:1;min-width:220px}.th-prof-main h1{margin:0;font-size:1.5rem}.th-prof-main p{margin:.1rem 0 .4rem;color:#8A8FA0;font-size:.85rem}',
    '.th-prof-tags{display:flex;gap:.4rem;flex-wrap:wrap}.th-prof-act{display:flex;gap:.5rem;flex-wrap:wrap;align-items:center}',
    '.th-lvset{display:flex;align-items:center;gap:.4rem;font-size:.88rem;color:var(--tw-body)}',
    '.th-chart{width:100%;height:160px;display:block}.th-chart-bar{fill:#58B368}.th-chart-bar2{fill:#F0854C}.th-chart-bar:hover{opacity:.75}',
    '.th-chart-axis{stroke:#EDE4D3}',
    '.th-chartbox{position:relative}.th-chart-ticks{position:relative;height:16px;margin-top:4px;font-size:11px;color:#A0A6B5}',
    '.th-tk{position:absolute;top:0;transform:translateX(-50%);white-space:nowrap}.th-tk-first{transform:none}.th-tk-last{transform:translateX(-100%)}',
    /* wizard */
    '.th-step-h{display:flex;align-items:center;gap:.6rem;margin-bottom:.8rem}.th-step-h h2{margin:0;font-size:1.15rem}',
    '.th-step-n{width:30px;height:30px;border-radius:50%;background:var(--tw-ink);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-weight:800}',
    '.th-selected{display:flex;gap:.4rem;flex-wrap:wrap;margin-bottom:.6rem}',
    '.th-tag{display:inline-flex;align-items:center;gap:.3rem;background:var(--tw-greenbg);color:#2E6B1C;border-radius:999px;padding:.3rem .4rem .3rem .8rem;font-weight:700;font-size:.88rem}',
    '.th-tag button{border:0;background:rgba(0,0,0,.06);border-radius:50%;width:22px;height:22px;cursor:pointer;font-size:1rem;line-height:1;color:inherit}',
    '.th-topics{max-height:340px;overflow-y:auto;border:1px solid #F3EDE0;border-radius:14px;padding:.6rem;margin:.6rem 0 .8rem;background:#FFFDF9}',
    '.th-fam{margin-bottom:.6rem}.th-fam-h{font-size:.75rem;font-weight:800;color:#A08C6E;text-transform:uppercase;letter-spacing:.04em;margin:.2rem .2rem .35rem;text-align:left}',
    '.th-fam-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:.4rem}',
    '.th-topic{position:relative;display:flex;flex-direction:column;align-items:flex-start;text-align:left;background:#fff;border:1.5px solid #EFE7D6;border-radius:12px;padding:.5rem 3.4rem .5rem .7rem;cursor:pointer;font:inherit;color:inherit}',
    '.th-topic small{color:#8A8FA0;font-size:.74rem;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.th-topic-lv{position:absolute;top:.45rem;right:.55rem;font-size:.68rem;color:#A0A6B5;direction:ltr}',
    '.th-topic:hover{border-color:#F3B89C}.th-topic.on{border-color:var(--tw-green);background:var(--tw-greenbg)}',
    '.th-topic.on::after{content:"✓";position:absolute;bottom:.4rem;right:.6rem;color:var(--tw-green);font-weight:900}',
    '.th-pts{border:1px solid #F3EDE0;border-radius:12px;padding:.5rem .8rem;margin-bottom:.6rem;background:#FFFDF9}.th-pts summary{cursor:pointer}',
    '.th-pts-list{display:flex;flex-direction:column;gap:.3rem;margin-top:.5rem}',
    '.th-pt{display:flex;align-items:center;gap:.5rem;cursor:pointer;padding:.25rem .3rem;border-radius:8px}.th-pt:hover{background:#FBF5EA}',
    '.th-row{display:flex;align-items:center;gap:.8rem;flex-wrap:wrap;margin:.7rem 0}.th-row-top{align-items:flex-start}',
    '.th-lbl{width:9rem;font-weight:700;color:var(--tw-body);font-size:.92rem}.th-row-top textarea{flex:1}',
    '.th-chips{display:flex;gap:.4rem;flex-wrap:wrap}.th-chips[hidden]{display:none}',
    '.th-chk{display:inline-flex;align-items:center;gap:.35rem;background:#F7F1E6;border-radius:10px;padding:.35rem .7rem;font-size:.88rem;cursor:pointer}',
    '.th-more{margin:.5rem 0}.th-more summary{cursor:pointer;color:#4A90D9;font-weight:700;font-size:.9rem}',
    '.th-poolinfo{font-size:.88rem;color:var(--tw-body);min-height:1.4em}.th-poolinfo .th-loading{justify-content:flex-start;padding:.3rem 0}',
    '.th-pickbar{display:flex;gap:.4rem;flex-wrap:wrap;margin:.7rem 0}',
    '.th-picklist{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:.35rem;max-height:340px;overflow-y:auto;padding:.2rem}',
    '.th-pick{display:flex;align-items:center;gap:.5rem;border:1px solid #F3EDE0;border-radius:12px;padding:.4rem .6rem;cursor:pointer;background:#fff}',
    '.th-pick>span{display:flex;flex-direction:column;min-width:0}.th-pick small{color:#8A8FA0;font-size:.76rem}.th-pick b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.th-pick:has(input:checked){border-color:var(--tw-green);background:#F6FBF1}',
    '.th-sendbar{position:sticky;bottom:.6rem;z-index:6;background:#232B4D;color:#fff;border-radius:18px;padding:.9rem 1.1rem;display:flex;flex-direction:column;gap:.4rem;box-shadow:0 10px 30px rgba(35,43,77,.25)}',
    '.th-sendbar .th-muted{color:#B8C0D8}.th-sendbar .th-err{color:#FFB4A8}.th-sendbar-act{display:flex;gap:.5rem;justify-content:flex-end;flex-wrap:wrap}',
    '.th-modal{text-align:left}.th-modal h2{margin:.2rem 0 .4rem}.th-modal-act{display:flex;gap:.5rem;margin-top:.8rem}.th-modal-act .tw-btn{flex:1}',
    '.modal-card:has(.th-modal-wide){max-width:720px}.th-prev-g h3{font-size:1rem;margin:.8rem 0 .3rem}',
    '.th-prev{margin:0;padding-left:1.4rem;max-height:46vh;overflow-y:auto;font-size:.9rem;line-height:1.6;text-align:left}.th-prev li{margin-bottom:.35rem}',
    '.th-toast{position:fixed;bottom:1.4rem;left:50%;transform:translate(-50%,30px);background:#232B4D;color:#fff;padding:.7rem 1.2rem;border-radius:12px;opacity:0;transition:all .25s;z-index:9999;pointer-events:none}',
    '.th-toast.on{opacity:1;transform:translate(-50%,0)}',
    '.th-ltr{direction:ltr;text-align:left}',
    '@media(max-width:1100px){.th-kpis-5{grid-template-columns:repeat(3,1fr)}.th-grid3{grid-template-columns:1fr 1fr}}',
    '@media(max-width:1023px){.th-quick{grid-template-columns:1fr 1fr}.th-kpis{grid-template-columns:1fr 1fr}.th-kpis-5{grid-template-columns:1fr 1fr}',
    '.th-grid2,.th-grid3{grid-template-columns:1fr}.th-hw{grid-template-columns:auto 1fr auto;row-gap:.4rem}.th-hw-prog{grid-column:2}.th-hw-sc{grid-column:3;grid-row:2}.th-hw-st{grid-column:3;grid-row:1}',
    '.th-lbl{width:100%}.th-head h1{font-size:1.45rem}.th-search{min-width:150px}}',
    '@media print{.tw-side,#tw-viewbanner,.th-head-act,.th-filters,.th-mini,.th-link,.th-back{display:none!important}.tw-work{display:block}.tw-main{padding:0}.th-card,.th-kpi{box-shadow:none;break-inside:avoid}}'
  ].join('\n');
  document.head.appendChild(st);
}
