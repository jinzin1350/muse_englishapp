/* ---------------- admin panel: emails (/manage/email). Claude, 2026-12-13 ----------------
   Our own email system on Resend (supabase/email.sql, supabase/functions/email, functions/u.js):
   - status: is the Resend key in, is sending on, today's budget (Resend free plan: 100 a day), month
   - what learners get: every automatic email exactly as it arrives (HTML from the edge function's
     own compose(), action `templates`), with a "send me a test" button each
   - write an email to many: subject, preview text, text, button; audience; live count and how many
     days it takes at today's budget; live preview; test to me; queue (sent a little every day)
   - campaigns (progress, cancel), sent per kind (clicked, bounced, spam), settings, recent sends
   Data: rpc email_admin_stats / email_admin_settings / email_audience_count / email_create_campaign /
   email_cancel_campaign (admin only); previews and tests via the `email` edge function.
   Styles: reuses the /manage/push block, plus the "/manage/email" block in css/main.css. */
var AP_EMAIL_KINDS = { welcome: 'Welcome', comeback7: 'Come back', comeback21: 'Come back, last try', weekly: 'Weekly report', broadcast: 'Written on this page', test: 'Test' };
var AP_EMAIL_OPENS = [['/#/home', 'Home'], ['/#/review', 'Review'], ['/#/lessons', 'Learn (lessons)'], ['/#/podcasts', 'Podcasts'], ['/#/series', 'Series'], ['/#/challenge', 'Challenge'], ['/#/vip', 'VIP']];

async function apEmailCall(body) {
  var s = await sb.auth.getSession();
  var token = s && s.data && s.data.session && s.data.session.access_token;
  if (!token) throw new Error('not signed in');
  var res = await fetch(APP_CONFIG.SUPABASE_URL + '/functions/v1/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token, 'apikey': APP_CONFIG.SUPABASE_ANON_KEY },
    body: JSON.stringify(body)
  });
  var out = null;
  try { out = await res.json(); } catch (e) {}
  if (!res.ok) throw new Error((out && out.error) || ('HTTP ' + res.status));
  return out;
}

function apEmailFrame(html, h) {
  return '<iframe class="ap-em-frame" title="Email preview" sandbox="" style="height:' + (h || 560) + 'px" srcdoc="' + esc(html) + '"></iframe>';
}

function apEmailAudience(v) {
  var aud = {};
  var c = v.querySelector('#ap-em-c').value, lv = v.querySelector('#ap-em-lv').value, act = v.querySelector('#ap-em-act').value;
  if (c) aud.country = c;
  if (lv) aud.level = lv;
  if (act.indexOf('a') === 0) aud.active_days = +act.slice(1);
  if (act.indexOf('w') === 0) aud.away_days = +act.slice(1);
  return aud;
}
function apEmailDraft(v) {
  return {
    subject: v.querySelector('#ap-em-s').value.trim(),
    preheader: v.querySelector('#ap-em-p').value.trim(),
    body: v.querySelector('#ap-em-b').value,
    cta_label: v.querySelector('#ap-em-cl').value.trim(),
    cta_url: v.querySelector('#ap-em-cu').value
  };
}

async function apRenderEmail(v) {
  v.innerHTML = apShell('email',
    '<div class="ap-head"><h1>✉️ Emails</h1><p class="muted">Sent through Resend, in Persian, by each learner’s own clock. ' +
    'At most one email a learner a day and three a week; never to anyone who switched emails off, whose address bounced, or who marked us as spam.</p></div>' +
    '<div id="ap-em-status"><div class="empty">Loading…</div></div>' +

    '<section class="ap-push-sec"><h2>What learners get</h2>' +
      '<p class="muted ap-push-rule">These go out on their own once sending is on. Emails wait for 09:00–21:00 in the learner’s time zone (the welcome: 07:00–23:00), ' +
      'and when the day’s budget is used up the rest wait for tomorrow: welcome first, then the two “away” emails, then weekly reports, then emails written below.</p>' +
      '<div id="ap-em-tpl"><div class="empty">Loading the emails…</div></div></section>' +

    '<section class="ap-push-sec"><h2>Write an email to many learners</h2>' +
      '<div class="ap-push-compose ap-em-compose">' +
        '<div class="ap-push-form">' +
          '<label class="ap-push-l">Subject<input id="ap-em-s" maxlength="150" dir="auto" placeholder="{name}، یه درس تازه برات داریم"></label>' +
          '<label class="ap-push-l"><span>Preview text <small class="muted" style="font-weight:400">(the grey line after the subject in the inbox)</small></span><input id="ap-em-p" maxlength="150" dir="auto" placeholder="یه جمله‌ی کوتاه که بخوای بازش کنن"></label>' +
          '<label class="ap-push-l">Text<textarea id="ap-em-b" rows="8" dir="auto" placeholder="سلام {name}!&#10;&#10;یه خط خالی یعنی پاراگراف تازه. **این‌طوری** پررنگ می‌شه."></textarea></label>' +
          '<p class="muted ap-em-hint">{name} becomes the learner’s first name. A blank line starts a new paragraph. **text** makes it bold.</p>' +
          '<div class="ap-push-row">' +
            '<label class="ap-push-l">Button text<input id="ap-em-cl" maxlength="40" dir="auto" placeholder="ببین"></label>' +
            '<label class="ap-push-l">Button opens<select id="ap-em-cu">' + AP_EMAIL_OPENS.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('') + '</select></label>' +
          '</div>' +
          '<div class="ap-push-row">' +
            '<label class="ap-push-l">Who<select id="ap-em-c"><option value="">Everyone</option><option value="IR">Learners in Iran</option><option value="XX">Outside Iran</option></select></label>' +
            '<label class="ap-push-l">Level<select id="ap-em-lv"><option value="">All levels</option>' +
              ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'].map(function (l) { return '<option value="' + l + '">' + l.toUpperCase() + '</option>'; }).join('') +
              '<option value="none">No level yet</option></select></label>' +
            '<label class="ap-push-l">Activity<select id="ap-em-act"><option value="">Anyone</option><option value="a7">Used the app in the last 7 days</option>' +
              '<option value="a30">Used the app in the last 30 days</option><option value="w14">Away 14+ days</option><option value="w30">Away 30+ days</option></select></label>' +
          '</div>' +
          '<p class="ap-em-count" id="ap-em-count" role="status"></p>' +
          '<div class="ap-push-btns"><button type="button" class="ap-push-btn ap-push-btn-main" id="ap-em-go">Queue this email</button>' +
          '<button type="button" class="ap-push-btn" id="ap-em-me">Send me a test</button></div>' +
          '<p class="muted ap-push-msg" id="ap-em-msg" role="status"></p>' +
        '</div>' +
        '<div class="ap-push-live"><div class="ap-push-live-cap">Preview</div><div id="ap-em-prev"><div class="empty">Write a subject and some text.</div></div></div>' +
      '</div></section>' +

    '<section class="ap-push-sec"><h2>Emails written here</h2><div id="ap-em-camps"><div class="empty">Loading…</div></div></section>' +
    '<section class="ap-push-sec"><h2>Sent, last 30 days</h2><div id="ap-em-kinds"><div class="empty">Loading…</div></div></section>' +
    '<section class="ap-push-sec"><h2>Settings</h2><div id="ap-em-set"><div class="empty">Loading…</div></div></section>' +
    '<section class="ap-push-sec"><h2>Latest</h2><div id="ap-em-recent"><div class="empty">Loading…</div></div></section>');
  apWireChrome(v);

  var msg = v.querySelector('#ap-em-msg');
  var timer = null, countTimer = null;
  var redraw = function () {
    clearTimeout(timer);
    timer = setTimeout(async function () {
      var d = apEmailDraft(v), prev = v.querySelector('#ap-em-prev');
      if (!d.subject && !d.body.trim()) { prev.innerHTML = '<div class="empty">Write a subject and some text.</div>'; return; }
      try {
        var r = await apEmailCall(Object.assign({ action: 'render' }, d));
        prev.innerHTML = '<div class="ap-em-subj" dir="rtl"><b>' + esc(r.subject || '(no subject)') + '</b>' +
          (d.preheader ? '<span dir="auto"> — ' + esc(d.preheader) + '</span>' : '') + '</div>' + apEmailFrame(r.html, 520);
      } catch (e) { prev.innerHTML = '<div class="empty">Preview failed: ' + esc(e.message) + '</div>'; }
    }, 500);
  };
  var recount = function () {
    clearTimeout(countTimer);
    countTimer = setTimeout(async function () {
      var el = v.querySelector('#ap-em-count');
      el.textContent = 'Counting…';
      try {
        var r = await sb.rpc('email_audience_count', { p_aud: apEmailAudience(v) });
        if (r.error) throw r.error;
        var n = r.data || 0, budget = (state.apEmail && state.apEmail.settings && state.apEmail.settings.daily_budget) || 90;
        var days = Math.max(1, Math.ceil(n / budget));
        el.innerHTML = '<b>' + n + '</b> learner' + (n === 1 ? '' : 's') + ' will get it' +
          (n ? ' · about ' + days + ' day' + (days === 1 ? '' : 's') + ' to reach everyone at ' + budget + ' a day (minus the automatic emails)' : '');
        el.dataset.n = n;
      } catch (e) { el.textContent = 'Could not count: ' + (e.message || e); }
    }, 300);
  };
  ['#ap-em-s', '#ap-em-p', '#ap-em-b', '#ap-em-cl'].forEach(function (id) { v.querySelector(id).addEventListener('input', redraw); });
  v.querySelector('#ap-em-cu').addEventListener('change', redraw);
  ['#ap-em-c', '#ap-em-lv', '#ap-em-act'].forEach(function (id) { v.querySelector(id).addEventListener('change', recount); });

  v.querySelector('#ap-em-me').addEventListener('click', async function (e) {
    var d = apEmailDraft(v);
    if (!d.subject || !d.body.trim()) { msg.textContent = 'Write a subject and some text first.'; return; }
    var b = e.currentTarget; b.disabled = true; msg.textContent = 'Sending…';
    try { var r = await apEmailCall({ action: 'test', draft: d }); msg.textContent = 'Sent to ' + r.to + '. Check the inbox (and spam, the first time).'; }
    catch (err) { msg.textContent = 'Failed: ' + err.message; }
    b.disabled = false;
    apEmailStats(v);
  });
  v.querySelector('#ap-em-go').addEventListener('click', async function (e) {
    var d = apEmailDraft(v);
    if (!d.subject || !d.body.trim()) { msg.textContent = 'Write a subject and some text first.'; return; }
    var n = +(v.querySelector('#ap-em-count').dataset.n || 0);
    if (!n) { msg.textContent = 'Nobody matches this audience.'; return; }
    if (!confirm('Queue this email for ' + n + ' learners?\n\n' + d.subject + '\n\nIt goes out a little every day within the daily budget. You can cancel what hasn’t gone yet.')) return;
    var b = e.currentTarget; b.disabled = true; msg.textContent = 'Queueing…';
    try {
      var r = await sb.rpc('email_create_campaign', { p_subject: d.subject, p_preheader: d.preheader, p_body: d.body,
        p_cta_label: d.cta_label, p_cta_url: d.cta_label ? d.cta_url : null, p_audience: apEmailAudience(v) });
      if (r.error) throw r.error;
      msg.textContent = 'Queued for ' + r.data.total + ' learners.' + (state.apEmail && state.apEmail.settings && state.apEmail.settings.paused ? ' Sending is paused, so nothing goes out until you turn it on above.' : '');
      apEmailStats(v);
    } catch (err) { msg.textContent = 'Failed: ' + (err.message || err); }
    b.disabled = false;
  });
  recount();
  apEmailTemplates(v);
  apEmailStats(v);
}

async function apEmailTemplates(v) {
  var host = v.querySelector('#ap-em-tpl');
  try {
    var r = await apEmailCall({ action: 'templates' });
    host.innerHTML = '<div class="ap-em-tpls">' + r.templates.map(function (t) {
      return '<article class="ap-em-tplcard">' +
        '<div class="ap-em-tplhead"><span class="ap-em-when">' + esc(t.when) + '</span><b>' + esc(AP_EMAIL_KINDS[t.kind] || t.kind) + '</b></div>' +
        '<p class="ap-em-who">' + esc(t.who) + '</p>' +
        '<div class="ap-em-subj" dir="rtl"><b>' + esc(t.subject) + '</b><span dir="auto"> — ' + esc(t.preheader) + '</span></div>' +
        apEmailFrame(t.html, 460) +
        '<button type="button" class="ap-push-btn" data-em-test="' + esc(t.kind) + '">Send me this one</button> <span class="muted" data-em-testmsg="' + esc(t.kind) + '"></span>' +
        '</article>';
    }).join('') + '</div>';
    host.querySelectorAll('[data-em-test]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var k = b.getAttribute('data-em-test'), out = host.querySelector('[data-em-testmsg="' + k + '"]');
        b.disabled = true; out.textContent = 'Sending…';
        try { var x = await apEmailCall({ action: 'test', kind: k }); out.textContent = 'Sent to ' + x.to; }
        catch (err) { out.textContent = 'Failed: ' + err.message; }
        b.disabled = false;
        apEmailStats(v);
      });
    });
  } catch (e) { host.innerHTML = '<div class="empty">Couldn’t load the emails: ' + esc(e.message) + '</div>'; }
}

async function apEmailStats(v) {
  var st = null, stat = null;
  try {
    var r = await sb.rpc('email_admin_stats', { p_days: 30 });
    if (r.error) throw r.error;
    st = r.data;
  } catch (e) { v.querySelector('#ap-em-status').innerHTML = '<div class="empty">Couldn’t load: ' + esc(e.message || e) + '</div>'; return; }
  try { stat = await apEmailCall({ action: 'status' }); } catch (e) { stat = { key: false, webhook: false }; }
  state.apEmail = st;
  var s = st.settings || {};
  var budget = s.daily_budget || 0, used = st.used_24h || 0;
  var pct = budget ? Math.min(100, Math.round(100 * used / budget)) : 0;

  var steps = stat.key ? '' :
    '<div class="ap-em-setup"><b>To start sending</b><ol>' +
    '<li>Resend → Domains → add <code>updates.museenglishapp.com</code> → “Sign in to Cloudflare” → Verify.</li>' +
    '<li>Resend → API Keys → create a key with <b>Sending access</b> for that domain.</li>' +
    '<li>Supabase → Edge Functions → Secrets → add <code>RESEND_API_KEY</code> with that key.</li>' +
    '<li>Send yourself a test below, then turn sending on.</li></ol></div>';
  v.querySelector('#ap-em-status').innerHTML = steps +
    '<div class="ap-em-kpis">' +
      '<div class="ap-em-kpi"><span>Resend key</span><b class="' + (stat.key ? 'ok' : 'bad') + '">' + (stat.key ? '✓ Connected' : '✗ Not set') + '</b>' +
        '<small>' + (stat.webhook ? 'Bounce and spam reports: on' : 'Bounce and spam reports: not set up') + '</small></div>' +
      '<div class="ap-em-kpi"><span>Sending</span><b class="' + (s.paused ? 'bad' : 'ok') + '">' + (s.paused ? 'Paused' : 'On') + '</b>' +
        '<button type="button" class="ap-push-btn ' + (s.paused ? 'ap-push-btn-main' : '') + '" id="ap-em-pause">' + (s.paused ? 'Turn sending on' : 'Pause sending') + '</button></div>' +
      '<div class="ap-em-kpi"><span>Last 24 hours</span><b>' + used + ' <small>of ' + budget + '</small></b><div class="ap-em-bar"><i style="width:' + pct + '%"></i></div></div>' +
      '<div class="ap-em-kpi"><span>This month</span><b>' + (st.used_month || 0) + ' <small>of 3,000 free</small></b></div>' +
      '<div class="ap-em-kpi"><span>Can get emails</span><b>' + (st.reachable || 0) + '</b><small>' + (st.opted_out || 0) + ' switched off · ' + (st.bounced || 0) + ' bounced · ' + (st.complained || 0) + ' spam</small></div>' +
      '<div class="ap-em-kpi"><span>Waiting to go</span><b>' + (st.queued || 0) + '</b><small>from emails written here</small></div>' +
    '</div>' + (s.postal_address ? '' : '<p class="ap-em-warn">Add your mailing address in Settings below: Canada’s anti-spam law wants it at the bottom of every marketing email.</p>');
  v.querySelector('#ap-em-pause').addEventListener('click', async function (e) {
    var b = e.currentTarget, turnOn = !!s.paused;
    if (turnOn && !stat.key) { alert('Add the Resend key first (steps above).'); return; }
    if (turnOn && !confirm('Turn email sending on? Welcome, away and weekly emails start going out within 15 minutes, up to ' + budget + ' a day.')) return;
    b.disabled = true;
    var r = await sb.rpc('email_admin_settings', { p: { paused: !turnOn } });
    if (r.error) alert('Failed: ' + r.error.message);
    apEmailStats(v);
  });

  // campaigns
  var camps = st.campaigns || [];
  v.querySelector('#ap-em-camps').innerHTML = camps.length ? '<div class="card"><div class="ap-tablewrap"><table class="ap-table ap-rt-table ap-em-table"><thead><tr><th>Written</th><th>Subject</th><th>Learners</th><th>Sent</th><th>Waiting</th><th>Opened a link</th><th>Status</th><th></th></tr></thead><tbody>' +
    camps.map(function (c) {
      var live = c.status === 'queued' || c.status === 'sending';
      return '<tr><td>' + esc(String(c.created_at).slice(0, 10)) + '</td><td dir="auto">' + esc(c.subject) + '</td><td>' + c.total + '</td><td>' + c.sent +
        (c.failed ? ' <small class="muted">(' + c.failed + ' failed)</small>' : '') + '</td><td>' + c.queued + '</td><td>' + (c.sent ? Math.round(100 * c.clicked / c.sent) + '%' : '—') +
        '</td><td>' + esc(c.status) + '</td><td>' + (live ? '<button type="button" class="ap-push-btn" data-em-cancel="' + esc(c.id) + '">Cancel the rest</button>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div></div>' : '<div class="empty">Nothing written yet.</div>';
  v.querySelectorAll('[data-em-cancel]').forEach(function (b) {
    b.addEventListener('click', async function () {
      if (!confirm('Stop this email for everyone who hasn’t got it yet?')) return;
      b.disabled = true;
      var r = await sb.rpc('email_cancel_campaign', { p_id: b.getAttribute('data-em-cancel') });
      if (r.error) alert('Failed: ' + r.error.message);
      apEmailStats(v);
    });
  });

  // per kind
  var kinds = st.kinds || [];
  v.querySelector('#ap-em-kinds').innerHTML = kinds.length ? '<div class="card"><div class="ap-tablewrap"><table class="ap-table ap-rt-table ap-em-table"><thead><tr><th>Email</th><th>Sent</th><th>Failed</th><th>Opened a link</th><th>Bounced</th><th>Spam</th></tr></thead><tbody>' +
    kinds.map(function (k) {
      return '<tr><td>' + esc(AP_EMAIL_KINDS[k.kind] || k.kind) + '</td><td>' + k.sent + '</td><td>' + k.failed + '</td><td>' +
        (k.sent ? Math.round(100 * k.clicked / k.sent) + '% <small class="muted">(' + k.clicked + ')</small>' : '—') + '</td><td>' + k.bounced + '</td><td>' + k.complained + '</td></tr>';
    }).join('') + '</tbody></table></div></div>' : '<div class="empty">Nothing sent yet.</div>';

  // settings
  v.querySelector('#ap-em-set').innerHTML = '<div class="ap-push-compose ap-em-setbox"><div class="ap-push-form">' +
    '<div class="ap-push-row">' +
      '<label class="ap-push-l">Emails a day<input id="ap-em-budget" type="number" min="0" max="5000" value="' + budget + '"></label>' +
      '<label class="ap-push-l">Sender name<input id="ap-em-from" maxlength="60" value="' + esc(s.from_name || '') + '"></label>' +
      '<label class="ap-push-l">Automatic emails<select id="ap-em-life"><option value="1"' + (s.lifecycle_on ? ' selected' : '') + '>On (welcome, away, weekly)</option><option value="0"' + (s.lifecycle_on ? '' : ' selected') + '>Off: only emails written here</option></select></label>' +
    '</div>' +
    '<label class="ap-push-l"><span>Mailing address <small class="muted" style="font-weight:400">(shown small at the bottom of every email)</small></span><input id="ap-em-addr" maxlength="200" dir="ltr" value="' + esc(s.postal_address || '') + '" placeholder="Street, City, Province, Postal code, Canada"></label>' +
    '<p class="muted ap-em-hint">Resend’s free plan allows 100 emails a day and 3,000 a month; 90 leaves room for your own tests. From: ' + esc(s.from_addr || '') + ' · replies go to ' + esc(s.reply_to || '') + '</p>' +
    '<div class="ap-push-btns"><button type="button" class="ap-push-btn ap-push-btn-main" id="ap-em-save">Save settings</button></div>' +
    '<p class="muted ap-push-msg" id="ap-em-setmsg" role="status"></p></div></div>';
  v.querySelector('#ap-em-save').addEventListener('click', async function (e) {
    var b = e.currentTarget, out = v.querySelector('#ap-em-setmsg');
    b.disabled = true; out.textContent = 'Saving…';
    var r = await sb.rpc('email_admin_settings', { p: {
      daily_budget: +v.querySelector('#ap-em-budget').value || 0,
      from_name: v.querySelector('#ap-em-from').value,
      lifecycle_on: v.querySelector('#ap-em-life').value === '1',
      postal_address: v.querySelector('#ap-em-addr').value } });
    out.textContent = r.error ? 'Failed: ' + r.error.message : 'Saved ✓';
    b.disabled = false;
    if (!r.error) setTimeout(function () { apEmailStats(v); }, 600);
  });

  // latest
  var rec = st.recent || [];
  v.querySelector('#ap-em-recent').innerHTML = rec.length ? '<div class="card"><div class="ap-tablewrap"><table class="ap-table ap-rt-table ap-em-table"><thead><tr><th>When (Toronto)</th><th>Learner</th><th>Email</th><th>Status</th><th>Subject</th></tr></thead><tbody>' +
    rec.map(function (x) {
      var when = x.sent_at || x.created_at;
      var t = when ? new Date(when).toLocaleString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
      var stx = x.status === 'sent' ? (x.bounced_at ? 'bounced' : x.clicked_at ? 'sent · opened a link' : 'sent') : x.status;
      return '<tr><td>' + esc(t) + '</td><td dir="auto">' + esc(x.who || '') + '</td><td>' + esc(AP_EMAIL_KINDS[x.kind] || x.kind) + '</td><td>' + esc(stx) +
        (x.error ? '<small class="muted"> ' + esc(x.error) + '</small>' : '') + '</td><td dir="auto">' + esc(x.subject || '') + '</td></tr>';
    }).join('') + '</tbody></table></div></div>' : '<div class="empty">Nothing yet.</div>';
}
