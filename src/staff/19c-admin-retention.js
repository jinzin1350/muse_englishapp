/* ---------------- admin panel: users & retention (/manage/retention). Claude, 2026-11-30 ----------------
   Alireza's weekly user report, live: how many came, how long they stayed, what they did,
   and who came back. Same definitions as the report sent in chat on Nov 30.
   - Days are Tehran days (most learners are in Iran; Iran has no daylight saving: UTC+3:30).
   - "Active" on a day = any score, any tracked app event, or app time that day.
   - Minutes come from daily_stats (its `day` is the UTC date, so a 3.5 h offset), capped at
     60 min per day, because an app left open keeps counting.
   - "Came back next day" counts only sign-up days whose next day is over.
   Sources: profiles (sign-up time, referred_by), scores (tricky_q left out: one row per quiz
   answer), app_events, daily_stats, teachers. Staff accounts (admin emails, teachers) are left out. */
var AP_RT_TZ = 'Asia/Tehran';
var AP_RT_EVENTS = ['app_open', 'lesson_open', 'ask_muse_send', 'shadowing_listen', 'quiz_start', 'next_step', 'library_play'];
var _apRtFmt = null;
function apRtDay(ts) {
  if (!_apRtFmt) _apRtFmt = new Intl.DateTimeFormat('en-CA', { timeZone: AP_RT_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  return _apRtFmt.format(new Date(ts));
}
function apRtAdd(day, n) { var d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function apRtLabel(day) { return new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); }
function apRtMedian(a) {
  if (!a.length) return null;
  var s = a.slice().sort(function (x, y) { return x - y; }), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
async function apRtFetch(table, cols, col, since, tweak) {
  var rows = [], page = 1000;
  for (var from = 0; from < 300000; from += page) {
    var q = sb.from(table).select(cols).gte(col, since);
    if (tweak) q = tweak(q);
    var r = await q.order(col, { ascending: true }).range(from, from + page - 1);
    if (r.error) throw r.error;
    rows = rows.concat(r.data || []);
    if (!r.data || r.data.length < page) break;
  }
  return rows;
}

async function apRenderRetention(v) {
  v.innerHTML = apShell('retention',
    '<div class="ap-head"><h1>📈 Users &amp; retention</h1><p class="muted">How many came, how long they stayed, what they did, and who came back. ' +
    'Days are Tehran days. Staff accounts are left out. Minutes are approximate: an app left open keeps counting, so each day is capped at 60 min.</p></div>' +
    '<div class="ap-seg" id="ap-rt-days">' + [14, 28].map(function (d) {
      return '<button class="ap-seg-btn" data-rt-days="' + d + '">Last ' + d + ' days</button>';
    }).join('') + '</div>' +
    '<div id="ap-rt-host"><div class="empty">Loading… (a few seconds)</div></div>');
  apWireChrome(v);
  var host = v.querySelector('#ap-rt-host');
  var today = apRtDay(Date.now()), yday = apRtAdd(today, -1);
  var SPAN = 36;                                   /* 28 days shown + 7 for week-to-week + 1 */
  var startDay = apRtAdd(today, -SPAN);
  var sinceISO = new Date(Date.parse(startDay + 'T00:00:00+03:30')).toISOString();
  var D;
  try {
    var res = await Promise.all([
      apRtFetch('profiles', 'id,created_at,referred_by', 'created_at', sinceISO),
      apRtFetch('scores', 'user_id,action,created_at', 'created_at', sinceISO, function (q) { return q.neq('action', 'tricky_q'); }),
      apRtFetch('app_events', 'user_id,event,created_at', 'created_at', sinceISO, function (q) { return q.in('event', AP_RT_EVENTS); }),
      apRtFetch('daily_stats', 'user_id,day,seconds_in_app', 'day', apRtAdd(startDay, -1), function (q) { return q.gt('seconds_in_app', 0); }),
      sb.from('teachers').select('user_id,ref_code,display_name'),
      sb.from('profiles').select('id').in('email', (APP_CONFIG.ADMIN_EMAILS || []))
    ]);
    D = { profiles: res[0], scores: res[1], events: res[2], stats: res[3], teachers: (res[4] && res[4].data) || [], admins: (res[5] && res[5].data) || [] };
  } catch (e) { D = null; }
  if (!D) { host.innerHTML = '<div class="empty">Could not load the data. Reload the page to try again.</div>'; return; }

  /* ---- index everything by Tehran day ---- */
  var staff = {}, teacherByRef = {};
  D.teachers.forEach(function (t) { if (t.user_id) staff[t.user_id] = 1; if (t.ref_code) teacherByRef[String(t.ref_code).toLowerCase()] = t.display_name || t.ref_code; });
  D.admins.forEach(function (p) { staff[p.id] = 1; });
  var signup = {}, src = {}, signupsByDay = {};
  D.profiles.forEach(function (p) {
    if (staff[p.id]) return;
    var d = apRtDay(p.created_at);
    signup[p.id] = d;
    var r = String(p.referred_by || '').toLowerCase();
    src[p.id] = r ? (teacherByRef[r] || r) : '';
    (signupsByDay[d] = signupsByDay[d] || []).push(p.id);
  });
  var act = {}, W = {};
  var mark = function (d, uid) { (act[d] = act[d] || {})[uid] = 1; };
  var work = function (d) {
    return W[d] || (W[d] = { lesson: {}, quizN: 0, quizU: {}, pod: {}, shad: {}, gram: {}, muse: 0 });
  };
  var quizDay = {};                                /* user -> {day: 1} for "finished a quiz on day 1" */
  D.scores.forEach(function (r) {
    if (staff[r.user_id]) return;
    var d = apRtDay(r.created_at), w = work(d), a = r.action;
    mark(d, r.user_id);
    if (a === 'lesson_open') w.lesson[r.user_id] = 1;
    else if (a === 'word_quiz') { w.quizN++; w.quizU[r.user_id] = 1; (quizDay[r.user_id] = quizDay[r.user_id] || {})[d] = 1; }
    else if (a === 'podcast_milestone' || a === 'podcast_complete') w.pod[r.user_id] = 1;
    else if (a === 'shadowing_speaking') w.shad[r.user_id] = 1;
    else if (a === 'grammar_exercise' || a === 'grammar_topic_done') w.gram[r.user_id] = 1;
  });
  D.events.forEach(function (r) {
    if (staff[r.user_id]) return;
    var d = apRtDay(r.created_at), w = work(d);
    mark(d, r.user_id);
    if (r.event === 'ask_muse_send') w.muse++;
    else if (r.event === 'shadowing_listen') w.shad[r.user_id] = 1;
  });
  var mins = {};                                   /* day -> {user: minutes} */
  D.stats.forEach(function (r) {
    if (staff[r.user_id]) return;
    mark(r.day, r.user_id);
    (mins[r.day] = mins[r.day] || {})[r.user_id] = Math.min(Number(r.seconds_in_app) || 0, 3600) / 60;
  });
  var activeOn = function (d, uid) { return !!(act[d] && act[d][uid]); };
  var older = function (uid, d) { return !signup[uid] || signup[uid] < d; };   /* signed up before day d */
  var days = function (a, b) { var out = []; for (var d = a; d <= b; d = apRtAdd(d, 1)) out.push(d); return out; };

  /* ---- one 7-day window ---- */
  var week = function (a, b) {
    var ds = days(a, b), users = {}, nDays = {}, sumAct = 0, quizzes = 0, minutes = {};
    ds.forEach(function (d) {
      var u = act[d] || {};
      Object.keys(u).forEach(function (id) { users[id] = 1; nDays[id] = (nDays[id] || 0) + 1; });
      sumAct += Object.keys(u).length;
      quizzes += W[d] ? W[d].quizN : 0;
      var m = mins[d] || {};
      Object.keys(m).forEach(function (id) { minutes[id] = (minutes[id] || 0) + m[id]; });
    });
    var ids = Object.keys(users);
    var isNew = function (id) { return signup[id] && signup[id] >= a; };
    var sign = [], base = 0, back = 0;
    ds.forEach(function (d) {
      (signupsByDay[d] || []).forEach(function (id) {
        sign.push(id);
        if (apRtAdd(d, 1) <= yday) { base++; if (activeOn(apRtAdd(d, 1), id)) back++; }
      });
    });
    return {
      signups: sign.length, active: ids.length,
      olderActive: ids.filter(function (id) { return !isNew(id); }).length,
      avgDaily: sumAct / ds.length,
      days3: ids.filter(function (id) { return nDays[id] >= 3; }).length,
      quizzes: quizzes,
      minNew: apRtMedian(Object.keys(minutes).filter(isNew).map(function (id) { return minutes[id]; })),
      minOld: apRtMedian(Object.keys(minutes).filter(function (id) { return !isNew(id); }).map(function (id) { return minutes[id]; })),
      nextBase: base, nextBack: back, users: users, signIds: sign
    };
  };
  var L = week(apRtAdd(yday, -6), yday), P = week(apRtAdd(yday, -13), apRtAdd(yday, -7)), PP = week(apRtAdd(yday, -20), apRtAdd(yday, -14));
  var carried = function (from, to) { var ids = Object.keys(from.users); return { n: ids.filter(function (id) { return to.users[id]; }).length, of: ids.length }; };
  var w2wL = carried(P, L), w2wP = carried(PP, P);

  var pct = function (a, b) { return b ? Math.round(100 * a / b) + '%' : '–'; };
  var num = function (x, dec) { return x == null ? '–' : (dec ? (Math.round(x * 10) / 10).toFixed(1) : String(Math.round(x))); };
  var delta = function (now, before) {
    if (now == null || before == null || !before) return '';
    var c = Math.round(100 * (now - before) / before);
    return ' (' + (c > 0 ? '+' : '') + c + '%)';
  };
  var kpi = function (label, now, before, dec, unit) {
    return apKpi(label, num(now, dec) + (unit || ''), 'prev 7 days: ' + num(before, dec) + (unit || '') + delta(now, before));
  };
  var kpiPct = function (label, a, b, pa, pb, note) {
    return apKpi(label, pct(a, b), a + ' of ' + b + ' · prev 7 days: ' + pct(pa, pb) + (note ? ' · ' + note : ''));
  };

  var draw = function (nDays) {
    var shown = days(apRtAdd(today, -(nDays - 1)), today);
    var rows = shown.map(function (d) {
      var u = Object.keys(act[d] || {}), w = W[d] || { lesson: {}, quizN: 0, quizU: {}, pod: {}, shad: {}, gram: {}, muse: 0 };
      var m = mins[d] || {};
      return { d: d, signups: (signupsByDay[d] || []).length, active: u.length,
        returning: u.filter(function (id) { return older(id, d); }).length,
        min: apRtMedian(u.filter(function (id) { return m[id] != null; }).map(function (id) { return m[id]; })),
        lesson: Object.keys(w.lesson).length, quizN: w.quizN, quizU: Object.keys(w.quizU).length,
        pod: Object.keys(w.pod).length, shad: Object.keys(w.shad).length, gram: Object.keys(w.gram).length, muse: w.muse };
    });

    /* line chart: active, returning, sign-ups */
    var Wd = 640, H = 190, pl = 30, pr = 10, pt = 14, pb = 24;
    var max = Math.max.apply(null, rows.map(function (r) { return r.active; }).concat([5]));
    var x = function (i) { return pl + (rows.length < 2 ? 0 : i * (Wd - pl - pr) / (rows.length - 1)); };
    var y = function (val) { return pt + (H - pt - pb) * (1 - val / max); };
    var line = function (key, color) {
      return '<polyline fill="none" stroke="' + color + '" stroke-width="2.4" stroke-linejoin="round" points="' +
        rows.map(function (r, i) { return x(i).toFixed(1) + ',' + y(r[key]).toFixed(1); }).join(' ') + '"/>' +
        rows.map(function (r, i) { return '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(r[key]).toFixed(1) + '" r="2.6" fill="' + color + '"><title>' + apRtLabel(r.d) + ': ' + r[key] + '</title></circle>'; }).join('');
    };
    var grid = [0, 0.5, 1].map(function (f) {
      var val = Math.round(max * f);
      return '<line x1="' + pl + '" x2="' + (Wd - pr) + '" y1="' + y(val).toFixed(1) + '" y2="' + y(val).toFixed(1) + '" stroke="#E7DECB" stroke-width="1"/>' +
        '<text x="' + (pl - 6) + '" y="' + (y(val) + 4).toFixed(1) + '" text-anchor="end" class="ap-chart-cap">' + val + '</text>';
    }).join('');
    var step = Math.max(1, Math.ceil(rows.length / 7));
    var xl = rows.map(function (r, i) {
      var last = i === rows.length - 1;
      if (!last && (i % step !== 0 || rows.length - 1 - i < step / 2)) return '';   /* keep the last label clear of its neighbour */
      return '<text x="' + x(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="' + (i === 0 ? 'start' : last ? 'end' : 'middle') + '" class="ap-chart-cap">' + apRtLabel(r.d) + '</text>';
    }).join('');
    var chart = '<svg viewBox="0 0 ' + Wd + ' ' + H + '" class="ap-chart" role="img" aria-label="Daily active users, returning users and sign-ups">' +
      grid + line('active', '#C84B31') + line('returning', '#2F6B4F') + line('signups', '#8A8272') + xl + '</svg>' +
      '<div class="ap-rt-legend"><span><i style="background:#C84B31"></i>Active</span><span><i style="background:#2F6B4F"></i>Returning (signed up earlier)</span><span><i style="background:#8A8272"></i>Sign-ups</span></div>';

    var daily = '<div class="ap-tablewrap"><table class="ap-table ap-rt-table"><thead><tr><th>Day</th><th>Sign-ups</th><th>Active</th><th>Returning</th>' +
      '<th>Median min</th><th>Opened a lesson</th><th>Word quizzes</th><th>Podcast</th><th>Shadowing</th><th>Grammar</th><th>Muse msgs</th></tr></thead><tbody>' +
      rows.slice().reverse().map(function (r) {
        return '<tr><td>' + apRtLabel(r.d) + (r.d === today ? ' <small>(today so far)</small>' : '') + '</td><td>' + r.signups + '</td><td><b>' + r.active + '</b></td><td>' + r.returning + '</td>' +
          '<td>' + num(r.min, 1) + '</td><td>' + r.lesson + '</td><td>' + r.quizN + ' <small>(' + r.quizU + ' people)</small></td><td>' + r.pod + '</td><td>' + r.shad + '</td><td>' + r.gram + '</td><td>' + r.muse + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="muted ap-rt-note">Podcast, Shadowing and Grammar count people. Median min is per active learner that day.</p>';

    var cohorts = '<div class="ap-tablewrap"><table class="ap-table ap-rt-table"><thead><tr><th>Signed up</th><th>Sign-ups</th><th>Next day</th><th></th><th>Within 3 days</th><th>Within 7 days</th></tr></thead><tbody>' +
      shown.slice().reverse().filter(function (d) { return d < today; }).map(function (d) {
        var ids = signupsByDay[d] || [];
        var within = function (n) {
          if (apRtAdd(d, n) > yday) return '<span class="muted">…</span>';
          var k = ids.filter(function (id) { for (var i = 1; i <= n; i++) if (activeOn(apRtAdd(d, i), id)) return true; return false; }).length;
          return k + ' <small>(' + pct(k, ids.length) + ')</small>';
        };
        var nextDone = apRtAdd(d, 1) <= yday;
        var nb = ids.filter(function (id) { return activeOn(apRtAdd(d, 1), id); }).length;
        var w = ids.length && nextDone ? Math.round(100 * nb / ids.length) : 0;
        return '<tr><td>' + apRtLabel(d) + '</td><td>' + ids.length + '</td><td>' + (nextDone ? nb + ' <small>(' + pct(nb, ids.length) + ')</small>' : '<span class="muted">…</span>') + '</td>' +
          '<td class="ap-rt-barcell"><div class="ap-qf-bar"><i style="width:' + w + '%"></i></div></td><td>' + within(3) + '</td><td>' + within(7) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="muted ap-rt-note">“…” means that window isn’t over yet.</p>';

    /* by source, last 7 days vs the 7 before */
    var bySrc = function (wk) {
      var o = {};
      wk.signIds.forEach(function (id) {
        var k = src[id] || 'No referrer', s = o[k] || (o[k] = { n: 0, base: 0, back: 0, quiz1: 0 });
        var d = signup[id];
        s.n++;
        if (quizDay[id] && quizDay[id][d]) s.quiz1++;
        if (apRtAdd(d, 1) <= yday) { s.base++; if (activeOn(apRtAdd(d, 1), id)) s.back++; }
      });
      return o;
    };
    var sL = bySrc(L), sP = bySrc(P);
    var keys = Object.keys(sL).concat(Object.keys(sP).filter(function (k) { return !sL[k]; }))
      .sort(function (a, b) { return ((sL[b] || {}).n || 0) - ((sL[a] || {}).n || 0); });
    var sources = '<div class="ap-tablewrap"><table class="ap-table ap-rt-table"><thead><tr><th>Came from</th><th>Sign-ups</th><th>Finished a quiz on day 1</th>' +
      '<th>Came back next day</th><th>Prev 7 days: sign-ups</th><th>Prev 7 days: came back next day</th></tr></thead><tbody>' +
      keys.map(function (k) {
        var a = sL[k] || { n: 0, base: 0, back: 0, quiz1: 0 }, b = sP[k] || { n: 0, base: 0, back: 0 };
        return '<tr><td>' + esc(k) + '</td><td>' + a.n + '</td><td>' + a.quiz1 + ' <small>(' + pct(a.quiz1, a.n) + ')</small></td>' +
          '<td>' + a.back + ' of ' + a.base + ' <small>(' + pct(a.back, a.base) + ')</small></td><td>' + b.n + '</td><td>' + b.back + ' of ' + b.base + ' <small>(' + pct(b.back, b.base) + ')</small></td></tr>';
      }).join('') + '</tbody></table></div>';

    host.innerHTML =
      '<div class="card"><h3>Last 7 days (' + apRtLabel(apRtAdd(yday, -6)) + ' – ' + apRtLabel(yday) + ') vs the 7 days before</h3>' +
        '<div class="ap-kpis">' +
          kpi('Sign-ups', L.signups, P.signups) +
          kpi('Active learners', L.active, P.active) +
          kpi('Older learners active', L.olderActive, P.olderActive) +
          kpi('Active per day (avg)', L.avgDaily, P.avgDaily, true) +
          kpi('Came on 3+ days', L.days3, P.days3) +
          kpi('Word quizzes finished', L.quizzes, P.quizzes) +
          kpi('Minutes per new learner (median, week)', L.minNew, P.minNew, true) +
          kpi('Minutes per older learner (median, week)', L.minOld, P.minOld, true) +
          kpiPct('New learners back the next day', L.nextBack, L.nextBase, P.nextBack, P.nextBase) +
          kpiPct('Last week’s learners active again', w2wL.n, w2wL.of, w2wP.n, w2wP.of) +
        '</div></div>' +
      '<div class="card"><h3>Every day</h3>' + chart + daily + '</div>' +
      '<div class="card"><h3>Who came back, by sign-up day</h3>' + cohorts + '</div>' +
      '<div class="card"><h3>By where they came from (sign-ups of the last 7 days)</h3>' + sources + '</div>';
  };
  var seg = v.querySelector('#ap-rt-days');
  var pick = function (n) {
    seg.querySelectorAll('[data-rt-days]').forEach(function (b) { b.classList.toggle('on', Number(b.getAttribute('data-rt-days')) === n); });
    draw(n);
  };
  seg.addEventListener('click', function (e) { var b = e.target.closest('[data-rt-days]'); if (b) pick(Number(b.getAttribute('data-rt-days'))); });
  pick(14);
}
