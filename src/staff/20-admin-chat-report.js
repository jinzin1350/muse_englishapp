/* ---------------- admin panel: partner chat report (/manage/chat-report). Sagtole, 2026-12-08, Alireza's order ----------------
   Data: chat_admin_report() RPC (security definer, is_admin() guard) over
   chat_requests / chat_messages / app_events — SQL in chat-admin-report-rpc.sql,
   run by Alireza; until it runs, this page shows a note naming the file.
   Staff accounts (admins + teachers) are left out, same as App installs. */
async function apRenderChatReport(v) {
  v.innerHTML = apShell('chat-report',
    '<div class="ap-head"><h1>💬 Chat report</h1><p class="muted">Partner chat usage: requests, acceptances, conversations and messages. ' +
    'Chat is open to all learners until 16 Dec 2026 (Black Friday promo). Staff accounts are left out.</p></div>' +
    '<div id="ap-chat-host"><div class="empty">Loading…</div></div>');
  apWireChrome(v);
  var host = v.querySelector('#ap-chat-host');
  var r;
  try { r = await sb.rpc('chat_admin_report'); } catch (e) { r = { error: e }; }
  if (!r || r.error || !r.data) {
    host.innerHTML = '<div class="empty">Could not load chat data.' +
      (r && r.error ? ' (' + esc(String(r.error.message || r.error)) + ')' : '') +
      '<br>If the chat_admin_report() function is missing, run <b>chat-admin-report-rpc.sql</b> in the Supabase SQL editor.</div>';
    return;
  }
  var d = r.data, t = d.totals || {}, w = d.d7 || {}, m = d.d30 || {}, rs = d.response || {};
  var answeredBase = Math.max(1, (t.requests || 0) - (t.cancelled || 0));
  var respRate = rs.responded ? Math.round(100 * rs.responded / answeredBase) + '%' : '–';
  var med = rs.median_minutes || 0;
  var medTxt = med >= 120 ? (Math.round(med / 6) / 10) + ' h' : Math.round(med) + ' min';
  var dayFmt = function (s) {
    try { return new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); }
    catch (e) { return s; }
  };
  var reqRows = (d.top_requested || []).map(function (x) {
    return '<tr><td>' + esc(x.name || '') + (x.level ? ' <span class="muted">' + esc(x.level) + '</span>' : '') + '</td><td>' + (x.received || 0) + '</td><td>' + (x.accepted || 0) + '</td></tr>';
  }).join('');
  var pairRows = (d.top_pairs || []).map(function (x) {
    return '<tr><td>' + esc(x.a || '') + ' ↔ ' + esc(x.b || '') + '</td><td>' + (x.messages || 0) + '</td></tr>';
  }).join('');
  var dayRows = (d.daily || []).slice().reverse().map(function (x) {
    return '<tr><td>' + dayFmt(x.day) + '</td><td>' + (x.requests || 0) + '</td><td>' + (x.messages || 0) + '</td></tr>';
  }).join('');
  host.innerHTML =
    '<div class="ap-kpis">' +
      apKpi('Requests, last 7 days', String(w.requests || 0), (w.accepted || 0) + ' accepted') +
      apKpi('Requests, last 30 days', String(m.requests || 0), (m.accepted || 0) + ' accepted') +
      apKpi('Messages, last 7 days', String(w.messages || 0), (w.active_pairs || 0) + ' active conversations · ' + (w.chatters || 0) + ' chatters') +
      apKpi('Messages, last 30 days', String(m.messages || 0), (m.active_pairs || 0) + ' active conversations · ' + (m.chatters || 0) + ' chatters') +
    '</div>' +
    '<div class="ap-kpis">' +
      apKpi('Conversations, all time', String(t.conversations || 0), (t.messages || 0) + ' messages in total') +
      apKpi('Waiting for an answer now', String(d.pending_now || 0), 'requests still pending') +
      apKpi('Requests answered', respRate, (rs.responded || 0) + ' of ' + answeredBase + ' (sender-cancelled left out)') +
      apKpi('Median answer time', medTxt, 'from request to accept / decline') +
    '</div>' +
    '<div class="ap-kpis">' +
      apKpi('Opened chat, last 7 days', String(w.chat_viewers || 0), 'learners who viewed the chat tab') +
      apKpi('Opened chat, last 30 days', String(m.chat_viewers || 0), 'learners who viewed the chat tab') +
      apKpi('Requests, all time', String(t.requests || 0), (t.accepted || 0) + ' accepted · ' + (t.declined || 0) + ' declined · ' + (t.cancelled || 0) + ' cancelled · ' + (t.waves || 0) + ' waves') +
      apKpi('Pending, all time', String(t.pending || 0), 'never answered') +
    '</div>' +
    '<div class="card"><h3>Most requested learners</h3>' +
      (reqRows ? '<div class="ap-tablewrap"><table class="ap-table"><thead><tr><th>Learner</th><th>Requests received</th><th>Accepted</th></tr></thead><tbody>' + reqRows + '</tbody></table></div>'
               : '<div class="empty">No requests yet.</div>') + '</div>' +
    '<div class="card"><h3>Most active conversations</h3>' +
      (pairRows ? '<div class="ap-tablewrap"><table class="ap-table"><thead><tr><th>Pair</th><th>Messages</th></tr></thead><tbody>' + pairRows + '</tbody></table></div>'
               : '<div class="empty">No messages yet.</div>') + '</div>' +
    '<div class="card"><h3>Last 14 days</h3>' +
      (dayRows ? '<div class="ap-tablewrap"><table class="ap-table"><thead><tr><th>Day (Toronto)</th><th>Requests</th><th>Messages</th></tr></thead><tbody>' + dayRows + '</tbody></table></div>'
               : '<div class="empty">No activity yet.</div>') + '</div>';
}
