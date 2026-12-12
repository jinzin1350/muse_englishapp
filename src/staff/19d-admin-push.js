/* ---------------- admin panel: notifications (/manage/push). Claude, 2026-12-12 ----------------
   Our own Web Push (src/app/09c-push.js, supabase/push.sql, supabase/functions/push):
   - who is subscribed (devices, Iran, which push service),
   - what was sent per day and kind, and what really arrived: "delivered" is the service worker's
     receipt via /api/push/ack, so delivered / accepted is the true delivery rate. It is split by
     the learner's country (profile) so Iran's rate is visible on its own; "from Iran" counts
     receipts whose request came from an Iranian IP.
   - why subscribing failed (push_fail events),
   - a send form (everyone / Iran / outside Iran, optional level) and a test to the admin's own devices.
   Data: rpc push_admin_stats (admin only); sends go through the `push` edge function via /sb. */
var AP_PUSH_KINDS = { lesson: 'Lesson (08:00)', streak: 'Streak (18:00)', review: 'Review (19:00)', welcome: 'Welcome', test: 'Test', broadcast: 'Broadcast' };

function apPushPct(a, b) { return b ? Math.round(100 * a / b) + '%' : '—'; }

async function apPushCall(body) {
  var s = await sb.auth.getSession();
  var token = s && s.data && s.data.session && s.data.session.access_token;
  if (!token) throw new Error('not signed in');
  var res = await fetch(APP_CONFIG.SUPABASE_URL + '/functions/v1/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token, 'apikey': APP_CONFIG.SUPABASE_ANON_KEY },
    body: JSON.stringify(body)
  });
  var out = null;
  try { out = await res.json(); } catch (e) {}
  if (!res.ok) throw new Error((out && out.error) || ('HTTP ' + res.status));
  return out;
}

async function apRenderPush(v) {
  v.innerHTML = apShell('push',
    '<div class="ap-head"><h1>🔔 Notifications</h1><p class="muted">Our own push system. Automatic reminders by each learner’s clock: ' +
    'lesson 08:00, streak 18:00, word review 19:00 (at most two a day). <b>Delivered</b> = the phone confirmed it arrived; ' +
    'Iran and outside Iran are counted separately.</p></div>' +
    '<div id="ap-push-host"><div class="empty">Loading…</div></div>' +
    '<div class="card" id="ap-push-send"><h3>Send a notification</h3>' +
      '<label class="ap-push-l">Title<input id="ap-push-t" maxlength="80" placeholder="e.g. درس ویژهٔ امروز"></label>' +
      '<label class="ap-push-l">Text<textarea id="ap-push-b" maxlength="240" rows="3"></textarea></label>' +
      '<label class="ap-push-l">Opens<input id="ap-push-u" value="/#/home" dir="ltr"></label>' +
      '<div class="ap-push-row">' +
        '<label class="ap-push-l">Who<select id="ap-push-c"><option value="">Everyone</option><option value="IR">Learners in Iran</option><option value="XX">Outside Iran</option></select></label>' +
        '<label class="ap-push-l">Level<select id="ap-push-lv"><option value="">All levels</option>' +
          ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'].map(function (l) { return '<option value="' + l + '">' + l.toUpperCase() + '</option>'; }).join('') +
        '</select></label>' +
      '</div>' +
      '<div class="ap-push-row"><button class="tw-btn tw-btn-orange" id="ap-push-go">Send</button>' +
      '<button class="tw-btn tw-btn-white" id="ap-push-test">Send a test to my devices</button></div>' +
      '<p class="muted" id="ap-push-msg" role="status"></p>' +
    '</div>');
  apWireChrome(v);
  var host = v.querySelector('#ap-push-host');
  var msg = v.querySelector('#ap-push-msg');

  v.querySelector('#ap-push-test').addEventListener('click', async function (e) {
    var b = e.currentTarget; b.disabled = true; msg.textContent = 'Sending…';
    try { var r = await apPushCall({ action: 'test' }); msg.textContent = r.sent ? 'Sent to ' + r.sent + ' device(s), accepted by ' + r.ok + '.' : 'You have no subscribed device. Turn notifications on in your profile first.'; }
    catch (err) { msg.textContent = 'Failed: ' + err.message; }
    b.disabled = false;
  });
  v.querySelector('#ap-push-go').addEventListener('click', async function (e) {
    var t = v.querySelector('#ap-push-t').value.trim(), body = v.querySelector('#ap-push-b').value.trim();
    var url = v.querySelector('#ap-push-u').value.trim() || '/#/home';
    var c = v.querySelector('#ap-push-c').value, lv = v.querySelector('#ap-push-lv').value;
    if (!t || !body) { msg.textContent = 'Write a title and a text first.'; return; }
    var who = (c === 'IR' ? 'learners in Iran' : c === 'XX' ? 'learners outside Iran' : 'everyone') + (lv ? ', level ' + lv.toUpperCase() : '');
    if (!confirm('Send this notification to ' + who + '?\n\n' + t + '\n' + body)) return;
    var b = e.currentTarget; b.disabled = true; msg.textContent = 'Sending…';
    try {
      var r = await apPushCall({ action: 'broadcast', title: t, body: body, url: url, country: c || undefined, level: lv || undefined });
      msg.textContent = 'Sent to ' + r.sent + ' device(s): ' + r.ok + ' accepted, ' + r.gone + ' expired, ' + (r.failed - r.gone) + ' failed. Delivery shows below within minutes.';
      setTimeout(function () { apPushStats(host); }, 4000);
    } catch (err) { msg.textContent = 'Failed: ' + err.message; }
    b.disabled = false;
  });
  apPushStats(host);
}

async function apPushStats(host) {
  var r = await sb.rpc('push_admin_stats', { p_days: 14 });
  if (r.error) { host.innerHTML = '<div class="empty">Could not load: ' + esc(r.error.message || '') + '</div>'; return; }
  var d = r.data || {}, s = d.subs || {}, svc = s.by_service || {};
  var html = '<div class="ap-kpis">' +
    apKpi('Subscribed devices', s.active || 0, (s.users || 0) + ' learners') +
    apKpi('In Iran', s.active_ir || 0, apPushPct(s.active_ir || 0, s.active || 0) + ' of devices') +
    apKpi('New this week', s.new_7d || 0, '') +
    apKpi('Stopped', s.disabled || 0, 'expired, failing or signed out') +
    '</div>' +
    '<p class="muted ap-rt-note">Push services: ' + (Object.keys(svc).length ? Object.keys(svc).map(function (k) { return esc(k) + ' ' + svc[k]; }).join(' · ') : 'none yet') + '</p>';

  var rows = d.sends || [];
  if (!rows.length) {
    html += '<div class="card"><h3>Sent</h3><p class="muted">Nothing sent in the last 14 days yet.</p></div>';
  } else {
    var key = function (x) { return x.day + '|' + x.kind; };
    var by = {};
    rows.forEach(function (x) { var k = key(x); by[k] = by[k] || { day: x.day, kind: x.kind }; by[k][x.ir ? 'ir' : 'out'] = x; });
    var cell = function (x) {
      if (!x) return '<td>—</td><td>—</td><td>—</td>';
      return '<td>' + x.accepted + (x.failed ? ' <small>' + x.failed + ' failed</small>' : '') + '</td>' +
        '<td><b>' + apPushPct(x.delivered, x.accepted) + '</b><small>' + x.delivered + (x.delivered_from_ir ? ', ' + x.delivered_from_ir + ' from Iran' : '') + '</small></td>' +
        '<td>' + apPushPct(x.clicked, x.delivered) + '<small>' + x.clicked + '</small></td>';
    };
    html += '<div class="card"><h3>Sent, delivered, opened (last 14 days)</h3><div class="ap-tablewrap"><table class="ap-table ap-rt-table"><thead><tr>' +
      '<th>Day · kind</th><th>Iran: accepted</th><th>Iran: delivered</th><th>Iran: opened</th>' +
      '<th>Outside: accepted</th><th>Outside: delivered</th><th>Outside: opened</th></tr></thead><tbody>' +
      Object.keys(by).sort().reverse().map(function (k) {
        var g = by[k];
        return '<tr><td>' + esc(g.day) + ' <small>' + esc(AP_PUSH_KINDS[g.kind] || g.kind) + '</small></td>' + cell(g.ir) + cell(g.out) + '</tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="muted ap-rt-note">Accepted = the push service (Google, Apple, Mozilla) took it. Delivered = the device confirmed it arrived. ' +
      'Opened = tapped, out of delivered.</p></div>';
  }

  var fails = d.sub_fail || [];
  if (fails.length) {
    html += '<div class="card"><h3>Why subscribing failed (14 days)</h3><div class="ap-tablewrap"><table class="ap-table ap-rt-table"><thead><tr><th>Error</th><th>Iran</th><th>Count</th></tr></thead><tbody>' +
      fails.map(function (f) { return '<tr><td dir="ltr">' + esc(f.err) + '</td><td>' + (f.ir ? 'yes' : 'no') + '</td><td>' + f.n + '</td></tr>'; }).join('') +
      '</tbody></table></div></div>';
  }
  host.innerHTML = html;
}
