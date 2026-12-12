/* ---------------- admin panel: usage hours (/manage/usage-hours). Sagtole, 2026-12-12, Alireza's order ----------------
   Per-learner app-usage times: every learner's activity (app_events + scores)
   bucketed by hour in THEIR OWN timezone (profiles.timezone), so we can see
   when each person actually uses the app — the basis for sending each
   learner's reminders at their own habitual hour.
   Data: admin_user_hours() RPC (security definer, is_admin() guard) — SQL in
   user-usage-hours-rpc.sql, run by Alireza; until it runs, this page shows a
   note naming the file. Staff accounts are INCLUDED (Alireza asked for every
   user). */
var AP_USAGE = null; /* last loaded rows, for the search filter */
async function apRenderUsageHours(v) {
  v.innerHTML = apShell('usage-hours',
    '<div class="ap-head"><h1>🕐 Usage hours</h1><p class="muted">When each learner uses the app — activity (app events + points) ' +
    'by hour of day in the learner\'s own timezone. “Pattern” = their top 3 hours; a learner with a clear pattern can get ' +
    'reminders timed to their own hour instead of a fixed clock time.</p></div>' +
    '<div id="ap-usage-host"><div class="empty">Loading…</div></div>');
  apWireChrome(v);
  var host = v.querySelector('#ap-usage-host');
  var r;
  try { r = await sb.rpc('admin_user_hours'); } catch (e) { r = { error: e }; }
  if (!r || r.error || !r.data) {
    host.innerHTML = '<div class="empty">Could not load usage data.' +
      (r && r.error ? ' (' + esc(String(r.error.message || r.error)) + ')' : '') +
      '<br>If the admin_user_hours() function is missing, run <b>user-usage-hours-rpc.sql</b> in the Supabase SQL editor.</div>';
    return;
  }
  AP_USAGE = Array.isArray(r.data) ? r.data : [];
  apUsagePaint(host);
}
function apUsageTop3(hours) {
  var idx = hours.map(function (c, h) { return [c, h]; }).sort(function (a, b) { return b[0] - a[0]; });
  return idx.slice(0, 3).filter(function (x) { return x[0] > 0; }).map(function (x) { return x[1]; });
}
function apUsageHourLbl(h) { return (h < 10 ? '0' : '') + h + ':00'; }
function apUsageBars(hours, peak) {
  var max = Math.max.apply(null, hours.concat([1]));
  var s = '<div dir="ltr" style="display:flex;align-items:flex-end;gap:1px;height:30px;min-width:200px">';
  for (var h = 0; h < 24; h++) {
    var pct = Math.round(100 * (hours[h] || 0) / max);
    s += '<div title="' + apUsageHourLbl(h) + ' — ' + (hours[h] || 0) + '" style="flex:1;height:' + Math.max(8, pct) + '%;border-radius:2px 2px 0 0;background:' + (h === peak ? '#e8590c' : '#d8cfc0') + '"></div>';
  }
  return s + '</div>';
}
function apUsagePaint(host) {
  var rows = AP_USAGE || [];
  var totHours = [];
  var i, h;
  for (h = 0; h < 24; h++) totHours[h] = 0;
  var clear = 0, withData = 0, evening = 0, totActs = 0;
  rows.forEach(function (x) {
    var n = x.n || 0; totActs += n;
    if (n > 0) withData++;
    (x.hours || []).forEach(function (c, hh) { totHours[hh] += c || 0; });
    if (n >= 10) {
      var top = apUsageTop3(x.hours || []).reduce(function (s, hh) { return s + (x.hours[hh] || 0); }, 0);
      if (top / n >= 0.5) clear++;
    }
  });
  for (h = 17; h <= 23; h++) evening += totHours[h];
  var peakAll = 0;
  for (h = 1; h < 24; h++) if (totHours[h] > totHours[peakAll]) peakAll = h;
  var maxAll = Math.max.apply(null, totHours.concat([1]));
  /* full-width layout (Claude, 2026-12-12, Alireza: use the whole screen): tall chart beside the KPIs, CSS .ap-uh-* */
  var chart = '<div class="ap-uh-bars" dir="ltr">';
  for (h = 0; h < 24; h++) {
    chart += '<div class="ap-uh-col"><div class="ap-uh-barbox"><div class="ap-uh-bar' + (h === peakAll ? ' peak' : '') + '" title="' + apUsageHourLbl(h) + ' — ' + totHours[h] +
      '" style="height:' + Math.max(1.5, Math.round(1000 * totHours[h] / maxAll) / 10) + '%"></div></div>' +
      '<div class="ap-uh-lbl' + (h % 3 === 0 ? ' ap-uh-lbl3' : '') + '">' + h + '</div></div>';
  }
  chart += '</div>';
  var whenFmt = function (s) {
    try { return new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + new Date(s).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }
    catch (e) { return s || ''; }
  };
  var bodyRows = rows.map(function (x) {
    var hours = x.hours || [];
    var top = apUsageTop3(hours);
    var peak = top.length ? top[0] : null;
    var topSum = top.reduce(function (s, hh) { return s + (hours[hh] || 0); }, 0);
    var share = x.n > 0 ? Math.round(100 * topSum / x.n) : 0;
    var tzShort = String(x.tz || '').split('/').pop().replace(/_/g, ' ');
    return '<tr data-q="' + esc(((x.name || '') + ' ' + (x.email || '')).toLowerCase()) + '">' +
      '<td>' + esc(x.name || '—') + (x.level ? ' <span class="muted">' + esc(String(x.level).toUpperCase()) + '</span>' : '') +
      '<br><span class="muted">' + esc(x.email || '') + '</span></td>' +
      '<td>' + esc(tzShort) + '</td>' +
      '<td><b>' + (x.n || 0) + '</b></td>' +
      '<td>' + (x.days || 0) + '</td>' +
      '<td>' + (peak != null ? '<b>' + apUsageHourLbl(peak) + '</b>' : '–') + '</td>' +
      '<td>' + (top.length ? top.map(apUsageHourLbl).join(' · ') + ' <span class="muted">(' + share + '%)</span>' : '–') + '</td>' +
      '<td class="ap-uh-shape">' + apUsageBars(hours, peak) + '</td>' +
      '<td>' + esc(whenFmt(x.last_at)) + '</td></tr>';
  }).join('');
  host.innerHTML =
    '<div class="ap-uh-top"><div class="ap-kpis">' +
      apKpi('Learners with activity', String(withData), rows.length + ' learners in the list') +
      apKpi('Clear habitual pattern', String(clear), '≥10 actions and top-3 hours ≥ 50% of their activity') +
      apKpi('Busiest hour overall', apUsageHourLbl(peakAll), 'across all learners, their local time') +
      apKpi('Evening share (17–23)', (totActs ? Math.round(100 * evening / totActs) : 0) + '%', 'of all activity, local time') +
    '</div>' +
    '<div class="card ap-uh-chart"><h3>All learners by hour (their local time)</h3>' + chart + '</div></div>' +
    '<div class="card"><h3>Per learner</h3>' +
    '<input id="ap-usage-q" type="search" placeholder="Search name or email…" style="width:100%;padding:.5rem .7rem;border:1px solid var(--line,#ddd);border-radius:10px;margin-bottom:.6rem">' +
    '<div class="ap-tablewrap"><table class="ap-table ap-uh-table"><thead><tr><th>Learner</th><th>Timezone</th><th>Actions</th><th>Active days</th><th>Peak</th><th>Top hours</th><th>Day shape</th><th>Last active</th></tr></thead>' +
    '<tbody id="ap-usage-body">' + bodyRows + '</tbody></table></div>' +
    '<p class="muted" style="margin-top:.6rem">Hours are the learner\'s local time (their profile timezone; Asia/Tehran when unset). ' +
    'Activity counts app events + points awards, all time.</p></div>';
  var q = host.querySelector('#ap-usage-q');
  q.addEventListener('input', function () {
    var needle = q.value.trim().toLowerCase();
    host.querySelectorAll('#ap-usage-body tr').forEach(function (tr) {
      tr.style.display = !needle || tr.getAttribute('data-q').indexOf(needle) >= 0 ? '' : 'none';
    });
  });
}
