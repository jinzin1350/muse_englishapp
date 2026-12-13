/* ---------------- admin panel: notifications (/manage/push). Claude, 2026-12-12 ----------------
   Our own Web Push (src/app/09c-push.js, supabase/push.sql, supabase/functions/push):
   - who is subscribed (devices, Iran, which push service),
   - "What learners get": every automatic notification exactly as a phone shows it, with when it goes
     and who gets it. The words come from the edge function itself (action `templates`, the same
     compose() the real sends use), so this page can never show different words than learners get.
   - what was sent per day and kind, and what really arrived: "delivered" is the service worker's
     receipt via /api/push/ack, so delivered / accepted is the true delivery rate. It is split by
     the learner's country (profile) so Iran's rate is visible on its own; "from Iran" counts
     receipts whose request came from an Iranian IP.
   - a send form with a live preview (everyone / Iran / outside Iran, optional level) and a test to
     the admin's own devices; why subscribing failed (push_fail events).
   Data: rpc push_admin_stats (admin only); templates and sends via the `push` edge function (/sb).
   Styles: the "/manage/push" block in css/main.css (self-contained: no .tw-mode variables). */
var AP_PUSH_KINDS = { lesson: 'Daily lesson', streak: 'Streak', review: 'Word review', welcome: 'Welcome', test: 'Test', broadcast: 'Sent from this page',
  nudge: 'Teacher reminder', targeted_test: 'Targeted test',
  review_personal: 'Word review · own hour', review_fixed: 'Word review · 19:00' };
var AP_PUSH_SLOT = {
  '08:00': { label: 'Morning', cls: 'am' },
  '18:00': { label: 'Evening', cls: 'pm' },
  '19:00': { label: 'Evening', cls: 'pm2' },
  'on':    { label: 'Turning on', cls: 'on', big: '✓' },
  'test':  { label: 'On request', cls: 'test', big: '🔔' },
  'teacher': { label: 'Teacher taps یادآوری', cls: 'on', big: '👩‍🏫' },
  'own':   { label: 'Their usual hour', cls: 'pm2', big: '🕐' }
};

/* Word review sent at the learner's own hour vs the 19:00 slot (push_log.mode), opened of delivered, whole window. */
function apPushReviewCompare(rows) {
  var t = { review_personal: { d: 0, c: 0 }, review_fixed: { d: 0, c: 0 } };
  rows.forEach(function (x) { if (t[x.kind]) { t[x.kind].d += x.delivered || 0; t[x.kind].c += x.clicked || 0; } });
  if (!t.review_personal.d && !t.review_fixed.d) return '';
  var one = function (lbl, x) { return '<b>' + lbl + '</b> ' + apPushPct(x.c, x.d) + ' <small>(' + x.c + ' of ' + x.d + ')</small>'; };
  return '<p class="ap-push-compare">Word review opened — ' + one('own hour', t.review_personal) + ' · ' + one('19:00', t.review_fixed) + '</p>';
}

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

/* A notification as an Android phone shows it (RTL, app icon, title, text). */
function apPushPreview(title, body, opts) {
  opts = opts || {};
  return '<div class="ap-pn' + (opts.cls ? ' ' + opts.cls : '') + '" dir="rtl">' +
    '<div class="ap-pn-top"><img src="/icons/icon-192.png" alt="" width="18" height="18"><span>Muse English</span><span class="ap-pn-dot">·</span><span>' + (opts.when || 'now') + '</span></div>' +
    '<div class="ap-pn-t" dir="auto">' + (title ? esc(title) : '<span class="ap-pn-ph">Title</span>') + '</div>' +
    '<div class="ap-pn-b" dir="auto">' + (body ? esc(body) : '<span class="ap-pn-ph">Text</span>') + '</div></div>';
}

function apPushOpens(url) {
  if (url === '/#/review') return 'the Review page';
  if (url === '/#/home' || url === '/') return 'Home';
  return url;
}

async function apRenderPush(v) {
  v.innerHTML = apShell('push',
    '<div class="ap-head"><h1>🔔 Notifications</h1><p class="muted">Reminders go by each learner’s own clock. ' +
    '<b>Delivered</b> means the phone confirmed it arrived; Iran and outside Iran are counted separately.</p></div>' +
    '<div id="ap-push-kpis"><div class="empty">Loading…</div></div>' +

    '<section class="ap-push-sec"><h2>What learners get</h2>' +
      '<p class="muted ap-push-rule">At most two a day, teacher reminders and your own messages included, and never two within 3 hours. ' +
      'Nothing is sent while the learner is using the app, and nothing to a learner who already studied that day, except the word review. ' +
      'Learners with a clear daily habit get the word review at their own usual hour instead of 19:00. ' +
      'Learners who stay away get fewer: one a day after 4 days, one every 3 days after 8 days, one a week after 22 days. ' +
      'Each reminder has three wordings, one per day in turn, and a new one replaces an unread one on the phone.</p>' +
      '<div id="ap-push-tpl"><div class="empty">Loading the messages…</div></div></section>' +

    '<section class="ap-push-sec"><h2>Send a notification</h2>' +
      '<div class="ap-push-compose">' +
        '<div class="ap-push-form">' +
          '<label class="ap-push-l">Title<input id="ap-push-t" maxlength="80" dir="auto" placeholder="درس ویژهٔ امروز"></label>' +
          '<label class="ap-push-l">Text<textarea id="ap-push-b" maxlength="240" rows="3" dir="auto" placeholder="یک جملهٔ کوتاه که بگوید چرا الان باز کنند"></textarea></label>' +
          '<div class="ap-push-row">' +
            '<label class="ap-push-l">Who<select id="ap-push-c"><option value="">Everyone</option><option value="IR">Learners in Iran</option><option value="XX">Outside Iran</option></select></label>' +
            '<label class="ap-push-l">Level<select id="ap-push-lv"><option value="">All levels</option>' +
              ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'].map(function (l) { return '<option value="' + l + '">' + l.toUpperCase() + '</option>'; }).join('') +
            '</select></label>' +
            '<label class="ap-push-l">Opens<select id="ap-push-u"><option value="/#/home">Home</option><option value="/#/review">Review</option><option value="/#/lessons">Learn (lessons)</option><option value="/#/series">Series</option><option value="/#/challenge">Challenge</option></select></label>' +
          '</div>' +
          '<div class="ap-push-btns"><button type="button" class="ap-push-btn ap-push-btn-main" id="ap-push-go">Send</button>' +
          '<button type="button" class="ap-push-btn" id="ap-push-test">Send a test to my devices</button></div>' +
          '<p class="muted ap-push-msg" id="ap-push-msg" role="status"></p>' +
        '</div>' +
        '<div class="ap-push-live"><div class="ap-push-live-cap">Preview</div><div id="ap-push-prev">' + apPushPreview('', '') + '</div></div>' +
      '</div></section>' +

    '<section class="ap-push-sec"><h2>Sent, delivered, opened</h2><div id="ap-push-sends"><div class="empty">Loading…</div></div></section>' +
    '<div id="ap-push-fails"></div>');
  apWireChrome(v);
  var msg = v.querySelector('#ap-push-msg');
  var tIn = v.querySelector('#ap-push-t'), bIn = v.querySelector('#ap-push-b');
  var prev = v.querySelector('#ap-push-prev');
  var redraw = function () { prev.innerHTML = apPushPreview(tIn.value.trim(), bIn.value.trim()); };
  tIn.addEventListener('input', redraw);
  bIn.addEventListener('input', redraw);

  v.querySelector('#ap-push-test').addEventListener('click', async function (e) {
    var b = e.currentTarget; b.disabled = true; msg.textContent = 'Sending…';
    try {
      var r = await apPushCall({ action: 'test' });
      msg.textContent = r.sent ? 'Sent to ' + r.sent + ' of your devices, ' + r.ok + ' accepted.' : 'You have no subscribed device. Turn notifications on in your profile first.';
      setTimeout(function () { apPushStats(v); }, 4000);
    } catch (err) { msg.textContent = 'Failed: ' + err.message; }
    b.disabled = false;
  });
  v.querySelector('#ap-push-go').addEventListener('click', async function (e) {
    var t = tIn.value.trim(), body = bIn.value.trim();
    var url = v.querySelector('#ap-push-u').value || '/#/home';
    var c = v.querySelector('#ap-push-c').value, lv = v.querySelector('#ap-push-lv').value;
    if (!t || !body) { msg.textContent = 'Write a title and a text first.'; return; }
    var who = (c === 'IR' ? 'learners in Iran' : c === 'XX' ? 'learners outside Iran' : 'everyone') + (lv ? ', level ' + lv.toUpperCase() : '');
    if (!confirm('Send this notification to ' + who + '?\n\n' + t + '\n' + body)) return;
    var b = e.currentTarget; b.disabled = true; msg.textContent = 'Sending…';
    try {
      var r = await apPushCall({ action: 'broadcast', title: t, body: body, url: url, country: c || undefined, level: lv || undefined });
      msg.textContent = 'Sent to ' + r.sent + ' device(s): ' + r.ok + ' accepted, ' + r.gone + ' expired, ' + (r.failed - r.gone) + ' failed. Delivery shows below within minutes.';
      setTimeout(function () { apPushStats(v); }, 4000);
    } catch (err) { msg.textContent = 'Failed: ' + err.message; }
    b.disabled = false;
  });
  apPushTemplates(v);
  apPushStats(v);
}

async function apPushTemplates(v) {
  var host = v.querySelector('#ap-push-tpl');
  var list;
  try { list = (await apPushCall({ action: 'templates' })).templates || []; }
  catch (e) { host.innerHTML = '<div class="empty">Could not load the messages: ' + esc(e.message || '') + '</div>'; return; }
  host.innerHTML = '<ol class="ap-push-tl">' + list.map(function (t) {
    var slot = AP_PUSH_SLOT[t.time] || { label: '', cls: 'test' };
    var timeHtml = slot.big ? '<b class="ap-push-time-big">' + slot.big + '</b>' : '<b>' + esc(t.time) + '</b>';
    return '<li class="ap-push-step ' + slot.cls + '">' +
      '<div class="ap-push-when">' + timeHtml + '<span>' + esc(slot.label) + '</span></div>' +
      '<div class="ap-push-card">' +
        apPushPreview(t.title, t.body, { when: slot.big ? 'now' : t.time }) +
        '<div class="ap-push-meta"><div class="ap-push-kind">' + esc(AP_PUSH_KINDS[t.kind] || t.kind) + '</div>' +
          '<p>' + esc(t.who) + '</p>' +
          (t.alt && t.alt.length > 1 ? '<details class="ap-push-alt"><summary>' + t.alt.length + ' wordings, one per day in turn</summary><ul>' +
            t.alt.map(function (a) { return '<li dir="auto"><b>' + esc(a.title) + '</b><br>' + esc(a.body) + '</li>'; }).join('') + '</ul></details>' : '') +
          '<p class="muted">Opens ' + esc(apPushOpens(t.url)) + ' · disappears if not delivered within ' + t.ttl_h + ' h</p></div>' +
      '</div></li>';
  }).join('') + '</ol>';
}

async function apPushStats(v) {
  var kpis = v.querySelector('#ap-push-kpis'), sendsHost = v.querySelector('#ap-push-sends'), failHost = v.querySelector('#ap-push-fails');
  var r = await sb.rpc('push_admin_stats', { p_days: 14 });
  if (r.error) { kpis.innerHTML = '<div class="empty">Could not load: ' + esc(r.error.message || '') + '</div>'; sendsHost.innerHTML = ''; return; }
  var d = r.data || {}, s = d.subs || {}, svc = s.by_service || {};
  kpis.innerHTML = '<div class="ap-kpis">' +
    apKpi('Subscribed devices', s.active || 0, (s.users || 0) + ' learners') +
    apKpi('In Iran', s.active_ir || 0, apPushPct(s.active_ir || 0, s.active || 0) + ' of devices') +
    apKpi('New this week', s.new_7d || 0, '') +
    apKpi('Stopped', s.disabled || 0, 'expired, failing or signed out') +
    '</div>' +
    '<p class="muted ap-rt-note">Push services: ' + (Object.keys(svc).length ? Object.keys(svc).map(function (k) { return esc(k) + ' ' + svc[k]; }).join(', ') : 'none yet') + '</p>';

  var rows = d.sends || [];
  if (!rows.length) {
    sendsHost.innerHTML = '<div class="card"><p class="muted" style="margin:0">Nothing sent in the last 14 days yet.</p></div>';
  } else {
    var by = {};
    rows.forEach(function (x) { var k = x.day + '|' + x.kind; by[k] = by[k] || { day: x.day, kind: x.kind }; by[k][x.ir ? 'ir' : 'out'] = x; });
    var cell = function (x) {
      if (!x) return '<td class="ap-push-na">—</td><td class="ap-push-na">—</td><td class="ap-push-na">—</td>';
      return '<td>' + x.accepted + (x.failed ? '<small>' + x.failed + ' failed</small>' : '') + '</td>' +
        '<td><b>' + apPushPct(x.delivered, x.accepted) + '</b><small>' + x.delivered + (x.delivered_from_ir ? ', ' + x.delivered_from_ir + ' from Iran' : '') + '</small></td>' +
        '<td>' + apPushPct(x.clicked, x.delivered) + '<small>' + x.clicked + '</small></td>';
    };
    sendsHost.innerHTML = '<div class="card"><div class="ap-tablewrap"><table class="ap-table ap-rt-table ap-push-table"><thead>' +
      '<tr><th rowspan="2">Day</th><th rowspan="2">Kind</th><th colspan="3" class="ap-push-grp">Learners in Iran</th><th colspan="3" class="ap-push-grp">Outside Iran</th></tr>' +
      '<tr><th>Accepted</th><th>Delivered</th><th>Opened</th><th>Accepted</th><th>Delivered</th><th>Opened</th></tr></thead><tbody>' +
      Object.keys(by).sort().reverse().map(function (k) {
        var g = by[k];
        return '<tr><td>' + esc(g.day) + '</td><td>' + esc(AP_PUSH_KINDS[g.kind] || g.kind) + '</td>' + cell(g.ir) + cell(g.out) + '</tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="muted ap-rt-note">Accepted: the push service (Google, Apple, Mozilla) took it. Delivered: the device confirmed it arrived (of accepted). ' +
      'Opened: tapped (of delivered).</p>' + apPushReviewCompare(rows) + '</div>';
  }

  var fails = d.sub_fail || [];
  failHost.innerHTML = fails.length
    ? '<section class="ap-push-sec"><h2>Why turning on failed</h2><div class="card"><div class="ap-tablewrap"><table class="ap-table ap-rt-table"><thead><tr><th>Error</th><th>In Iran</th><th>Times</th></tr></thead><tbody>' +
      fails.map(function (f) { return '<tr><td dir="ltr">' + esc(f.err) + '</td><td>' + (f.ir ? 'yes' : 'no') + '</td><td>' + f.n + '</td></tr>'; }).join('') +
      '</tbody></table></div></div></section>'
    : '';
}
