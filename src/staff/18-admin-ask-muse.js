/* ---------------- admin panel: Ask Muse usage and cost (/manage/ask-muse). Claude, 2026-11-14 ----------------
   Data: ai_chat_admin() in supabase/ask-muse.sql (admins only). Cost is computed by
   functions/api/assistant.js from DeepSeek's token counts (cache hits, misses, output) and prices.
   2026-12-03 (Muse/Sagtole, on Alireza's direct order while Claude was unavailable):
   added the "Per learner (all time)" card below — totals per learner from the new
   ai_chat_admin_users() RPC (ask-muse-admin-users-rpc.sql, run by Alireza).
   2026-12-28 (Muse/Sagtole, on Alireza's direct order): the Per day table now shows
   EVERY day since launch (not just 14) and a new "All time" KPI row sits under the
   30-day KPIs — both from the new ai_chat_admin_history() RPC
   (ask-muse-admin-history-rpc.sql, run by Alireza). Until that SQL runs, the table
   falls back to ai_chat_admin(p_days: 90) — that RPC's cap — which still covers all
   history since the 2026-11-14 launch, and the all-time row shows a note instead. */
async function apRenderAskMuse(v) {
  v.innerHTML = apShell('ask-muse',
    '<div class="ap-head"><h1>🔥 Ask Muse</h1><p class="muted">The AI tutor chat in the app (DeepSeek, deepseek-flash, thinking off). ' +
    'Learners get 10 questions a day, VIP 50, teachers and admins 100.</p></div>' +
    '<div id="ap-askm-host"><div class="empty">Loading…</div></div>');
  apWireChrome(v);
  var host = v.querySelector('#ap-askm-host');
  var d = null;
  try { var r = await sb.rpc('ai_chat_admin', { p_days: 14 }); if (r.error) throw r.error; d = r.data; } catch (e) { d = null; }
  if (!d) { host.innerHTML = '<div class="empty">Could not load Ask Muse data.</div>'; return; }
  var days = d.days || [], recent = d.recent || [], l30 = d.last30 || {};
  var sum = function (k) { return days.reduce(function (a, x) { return a + Number(x[k] || 0); }, 0); };
  var hit = sum('hit'), miss = sum('miss'), out = sum('out'), reasoning = sum('reasoning');
  var hitPct = hit + miss ? Math.round(100 * hit / (hit + miss)) : 0;
  var usd = function (n) { n = Number(n || 0); return '$' + (n < 1 ? n.toFixed(4) : n.toFixed(2)); };
  var q30 = Number(l30.questions || 0), c30 = Number(l30.cost_usd || 0);
  var askmDaysTable = function (rows) {
    return rows.length ? '<div class="ap-tablewrap"><table class="ap-table"><thead><tr><th>Day</th><th>Questions</th><th>Learners</th>' +
      '<th>Cached input</th><th>New input</th><th>Output</th><th>Cost</th></tr></thead><tbody>' +
      rows.map(function (x) {
        return '<tr><td>' + esc(x.day) + '</td><td>' + x.questions + '</td><td>' + x.learners + '</td><td>' + x.hit +
          '</td><td>' + x.miss + '</td><td>' + x.out + '</td><td>' + usd(x.cost_usd) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="empty">No questions yet.</div>';
  };
  host.innerHTML =
    '<div class="ap-kpis">' +
      apKpi('Questions, last 30 days', String(q30), (l30.learners || 0) + ' learners') +
      apKpi('Cost, last 30 days', usd(c30), q30 ? usd(c30 / q30) + ' per question' : '') +
      apKpi('Input from cache (14 days)', hitPct + '%', 'billed 50× cheaper') +
      apKpi('Thinking tokens (14 days)', String(reasoning), reasoning ? 'should be 0: check the model settings' : 'off, as intended') +
    '</div>' +
    '<div id="ap-askm-alltime"></div>' +
    '<div class="card"><h3>Per day (Tehran time)</h3><div id="ap-askm-days">' + askmDaysTable(days) + '</div></div>' +
    '<div class="card"><h3>Per learner (all time)</h3><div id="ap-askm-users"><div class="empty">Loading…</div></div></div>' +
    '<div class="card"><h3>Latest questions</h3>' +
    (recent.length ? recent.map(function (m) {
      return '<div class="ap-askm-q"><div class="muted">' + esc((m.name || m.email || '').toString()) +
        (m.level ? ' · ' + esc(String(m.level).toUpperCase()) : '') + (m.view ? ' · ' + esc(m.view) : '') + ' · ' +
        esc(new Date(m.at).toLocaleString()) + '</div>' +
        '<div class="ap-askm-text" dir="auto"><b>Q:</b> ' + esc(m.question || '') + '</div>' +
        (m.answer ? '<div class="ap-askm-text muted" dir="auto"><b>A:</b> ' + esc(m.answer) + '</div>' : '<div class="muted">(no answer)</div>') +
        '</div>';
    }).join('') : '<div class="empty">No questions yet.</div>') +
    '</div>';
  /* Per-learner all-time totals (2026-12-03, Muse on Alireza's order). */
  var uh = host.querySelector('#ap-askm-users');
  if (uh) {
    try {
      var ur = await sb.rpc('ai_chat_admin_users');
      if (ur.error) throw ur.error;
      var urows = ur.data || [];
      uh.innerHTML = urows.length ? '<div class="ap-tablewrap"><table class="ap-table"><thead><tr><th>Learner</th><th>Level</th><th>Phone</th><th>Joined</th><th>Questions</th><th>Last asked</th></tr></thead><tbody>' +
        urows.map(function (u) {
          return '<tr><td>' + esc(u.name || u.email || u.user_id) + (u.is_vip ? ' 👑' : '') +
            (u.name && u.email ? '<div class="muted">' + esc(u.email) + '</div>' : '') +
            '</td><td>' + esc(String(u.level || '').toUpperCase()) +
            '</td><td>' + (u.phone ? '<span dir="ltr">' + esc(u.phone) + '</span>' : '—') +
            '</td><td>' + (u.joined ? esc(new Date(u.joined).toLocaleDateString()) : '—') +
            '</td><td>' + u.questions +
            '</td><td>' + esc(new Date(u.last_at).toLocaleDateString()) + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="empty">No questions yet.</div>';
    } catch (e) {
      uh.innerHTML = '<div class="empty">Per-learner totals need the ai_chat_admin_users() RPC — run ask-muse-admin-users-rpc.sql in Supabase.</div>';
    }
  }
  /* All-time totals + full per-day history (2026-12-28, Muse on Alireza's order). */
  var ath = host.querySelector('#ap-askm-alltime'), dyh = host.querySelector('#ap-askm-days');
  try {
    var hr = await sb.rpc('ai_chat_admin_history');
    if (hr.error) throw hr.error;
    var hd = hr.data || {}, ht = hd.totals || {}, hdays = hd.days || [];
    if (dyh && hdays.length) dyh.innerHTML = askmDaysTable(hdays);
    if (ath) {
      var hq = Number(ht.questions || 0), hc = Number(ht.cost_usd || 0);
      var hHit = Number(ht.hit || 0), hMiss = Number(ht.miss || 0);
      var hHitPct = hHit + hMiss ? Math.round(100 * hHit / (hHit + hMiss)) : 0;
      ath.innerHTML = '<div class="ap-kpis">' +
        apKpi('Questions, all time', String(hq), ht.first_day ? 'since ' + esc(String(ht.first_day)) : '') +
        apKpi('Learners, all time', String(ht.learners || 0), hdays.length + ' days with questions') +
        apKpi('Cost, all time', usd(hc), hq ? usd(hc / hq) + ' per question' : '') +
        apKpi('Input from cache (all time)', hHitPct + '%', 'billed 50× cheaper') +
        '</div>';
    }
  } catch (e) {
    if (ath) ath.innerHTML = '<div class="card"><div class="empty">All-time totals need the ai_chat_admin_history() RPC — run ask-muse-admin-history-rpc.sql in Supabase. The table below shows the last 90 days, which covers everything since launch.</div></div>';
    try {
      var r90 = await sb.rpc('ai_chat_admin', { p_days: 90 });
      if (!r90.error && r90.data && dyh) dyh.innerHTML = askmDaysTable(r90.data.days || []);
    } catch (e2) { /* keep the 14-day table */ }
  }
}
