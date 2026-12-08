/* ---------------- admin panel: series report (/manage/series-report). Sagtole, 2026-12-08, Alireza's order ----------------
   Data: series_admin_report() RPC (security definer, is_admin() guard) over
   app_events — SQL in series-admin-report-rpc.sql, run by Alireza; until it
   runs, this page shows a note naming the file.
   Staff accounts (admins + teachers) are left out, same as the Chat report. */
async function apRenderSeriesReport(v) {
  v.innerHTML = apShell('series-report',
    '<div class="ap-head"><h1>🎬 Series report</h1><p class="muted">Series watching: hub views, episode opens and quiz completions ' +
    'from the «انگلیسی با سریال» section (Friends). Staff accounts are left out.</p></div>' +
    '<div id="ap-series-host"><div class="empty">Loading…</div></div>');
  apWireChrome(v);
  var host = v.querySelector('#ap-series-host');
  var r;
  try { r = await sb.rpc('series_admin_report'); } catch (e) { r = { error: e }; }
  if (!r || r.error || !r.data) {
    host.innerHTML = '<div class="empty">Could not load series data.' +
      (r && r.error ? ' (' + esc(String(r.error.message || r.error)) + ')' : '') +
      '<br>If the series_admin_report() function is missing, run <b>series-admin-report-rpc.sql</b> in the Supabase SQL editor.</div>';
    return;
  }
  var d = r.data, t = d.totals || {}, w = d.d7 || {}, m = d.d30 || {};
  var rate = (t.opens || 0) > 0 ? Math.round(100 * (t.completed || 0) / t.opens) + '%' : '–';
  var dayFmt = function (s) {
    try { return new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); }
    catch (e) { return s; }
  };
  var whenFmt = function (s) {
    try { return new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + new Date(s).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }
    catch (e) { return s || ''; }
  };
  var epRows = (d.episodes || []).map(function (x) {
    return '<tr><td>' + esc(x.ep || '') + '</td><td>' + (x.opens || 0) + '</td><td>' + (x.watchers || 0) + '</td><td>' + (x.completed || 0) + '</td></tr>';
  }).join('');
  var learnerRows = (d.learners || []).map(function (x) {
    return '<tr><td>' + esc(x.name || '') + (x.level ? ' <span class="muted">' + esc(x.level) + '</span>' : '') + '</td><td>' + (x.episodes || 0) + '</td><td>' + (x.opens || 0) + '</td><td>' + (x.completed || 0) + '</td><td>' + esc(whenFmt(x.last_at)) + '</td></tr>';
  }).join('');
  var dayRows = (d.daily || []).slice().reverse().map(function (x) {
    return '<tr><td>' + dayFmt(x.day) + '</td><td>' + (x.hub || 0) + '</td><td>' + (x.opens || 0) + '</td><td>' + (x.watchers || 0) + '</td><td>' + (x.completed || 0) + '</td></tr>';
  }).join('');
  host.innerHTML =
    '<div class="ap-kpis">' +
      apKpi('Hub views, last 7 days', String(w.hub || 0), (w.hub_viewers || 0) + ' unique viewers') +
      apKpi('Hub views, last 30 days', String(m.hub || 0), (m.hub_viewers || 0) + ' unique viewers') +
      apKpi('Hub views, all time', String(t.hub || 0), (t.hub_viewers || 0) + ' unique viewers') +
      apKpi('Episode-list views, all time', String(t.eps_views || 0), (w.eps_views || 0) + ' last 7 days · ' + (m.eps_views || 0) + ' last 30 days') +
    '</div>' +
    '<div class="ap-kpis">' +
      apKpi('Episode opens, last 7 days', String(w.opens || 0), (w.watchers || 0) + ' unique watchers') +
      apKpi('Episode opens, last 30 days', String(m.opens || 0), (m.watchers || 0) + ' unique watchers') +
      apKpi('Episode opens, all time', String(t.opens || 0), (t.watchers || 0) + ' unique watchers') +
      apKpi('Episodes completed, all time', String(t.completed || 0), rate + ' of opens finished the episode quiz') +
    '</div>' +
    '<div class="card"><h3>Episodes</h3>' +
      (epRows ? '<div class="ap-tablewrap"><table class="ap-table"><thead><tr><th>Episode</th><th>Opens</th><th>Watchers</th><th>Completed</th></tr></thead><tbody>' + epRows + '</tbody></table></div>'
              : '<div class="empty">No episode opens yet.</div>') + '</div>' +
    '<div class="card"><h3>Most active watchers</h3>' +
      (learnerRows ? '<div class="ap-tablewrap"><table class="ap-table"><thead><tr><th>Learner</th><th>Episodes opened</th><th>Opens</th><th>Completed</th><th>Last watched</th></tr></thead><tbody>' + learnerRows + '</tbody></table></div>'
                   : '<div class="empty">No watchers yet.</div>') + '</div>' +
    '<div class="card"><h3>Last 14 days</h3>' +
      (dayRows ? '<div class="ap-tablewrap"><table class="ap-table"><thead><tr><th>Day (Toronto)</th><th>Hub views</th><th>Opens</th><th>Watchers</th><th>Completed</th></tr></thead><tbody>' + dayRows + '</tbody></table></div>'
               : '<div class="empty">No activity yet.</div>') + '</div>';
}
