/* ---------------- admin panel: teacher applications (/manage/teacher-applications). Sagtole, 2026-12-18, Alireza's order ----------------
   Applications from the public teacher-recruitment landing page
   (museenglishapp.com/teach/) land in teacher_applications. The public can
   only INSERT (RLS); admins read + change status here. Data: the
   teacher_applications table — SQL in teacher-applications.sql, run by
   Alireza; until it runs, this page shows a note naming the file.
   Approving here only marks the status — creating the real teacher
   account stays the manual process. */
var AP_TAPPS = null; /* last loaded rows */
var AP_TAPP_STATUS = { new: '🆕 New', reviewing: '👀 In review', approved: '✅ Approved', rejected: '⛔ Rejected' };
async function apRenderTeacherApplications(v) {
  v.innerHTML = apShell('teacher-applications',
    '<div class="ap-head"><h1>🧑‍🏫 Teacher applications</h1><p class="muted">Applications from the teacher-recruitment ' +
    'landing page (/teach/). Newest first. Changing a status only marks the application — creating the teacher ' +
    'account stays manual.</p></div>' +
    '<div id="ap-tapp-host"><div class="empty">Loading…</div></div>');
  apWireChrome(v);
  var host = v.querySelector('#ap-tapp-host');
  var r;
  try {
    r = await sb.from('teacher_applications').select('*').order('created_at', { ascending: false }).limit(200);
  } catch (e) { r = { error: e }; }
  if (!r || r.error || !r.data) {
    host.innerHTML = '<div class="empty">Could not load teacher applications.' +
      (r && r.error ? ' (' + esc(String(r.error.message || r.error)) + ')' : '') +
      '<br>If the teacher_applications table is missing, run <b>teacher-applications.sql</b> in the Supabase SQL editor.</div>';
    return;
  }
  AP_TAPPS = r.data;
  apTappPaint(host);
}
function apTappWhen(s) {
  try {
    var d = new Date(s);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' +
      d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  } catch (e) { return s || ''; }
}
function apTappWaLink(num) {
  var digits = String(num || '').replace(/\D/g, '');
  return digits ? 'https://wa.me/' + digits : '';
}
/* Interview invite (2026-12-19): shown while an application is «در حال بررسی».
   Ready-made Persian WhatsApp message: intro + the model (75% teacher share,
   prices fixed by us, free cancellation until 48h before) + 3 proposed
   15-minute video-call slots — the next three days at 18:00 Tehran time.
   WhatsApp opens with the text prefilled, so the admin can edit the slots
   before sending; if the fa-IR/Tehran formatting is unavailable the slots
   fall back to [زمان N] placeholders the admin fills in by hand. */
function apTappTehranSlot(daysAhead) {
  try {
    var d = new Date(Date.now() + daysAhead * 86400000);
    return new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', weekday: 'long', day: 'numeric', month: 'long' }).format(d) +
      '، ساعت ۱۸:۰۰ (به وقت تهران)';
  } catch (e) { return ''; }
}
function apTappInterviewText(x) {
  var faNums = ['۱', '۲', '۳'];
  var slots = [1, 2, 3].map(function (n) {
    return faNums[n - 1] + ') ' + (apTappTehranSlot(n) || '[زمان ' + faNums[n - 1] + ']');
  });
  return 'سلام' + (x.full_name ? ' ' + x.full_name : '') + ' عزیز 🌹\n' +
    'من از تیم Muse English پیام می‌دم. درخواست تدریست رو دیدیم و خوشحال می‌شیم یه مصاحبه‌ی کوتاه ویدیویی (۱۵ دقیقه) باهات داشته باشیم.\n\n' +
    'مدل همکاری ما:\n' +
    '• سهم شما از هر کلاس ۷۵٪ هست\n' +
    '• قیمت‌ها رو ما ثابت تعیین می‌کنیم\n' +
    '• لغو کلاس تا ۴۸ ساعت قبل رایگانه\n\n' +
    'برای مصاحبه کدوم‌یک از این وقت‌ها برات مناسبه؟\n' + slots.join('\n') + '\n' +
    'اگه هیچ‌کدوم مناسب نیست، یه وقت دیگه پیشنهاد بده 🙏';
}
function apTappInterviewLink(x) {
  var wa = apTappWaLink(x.whatsapp);
  return wa ? wa + '?text=' + encodeURIComponent(apTappInterviewText(x)) : '';
}
function apTappPaint(host) {
  var rows = AP_TAPPS || [];
  var newCount = rows.filter(function (x) { return x.status === 'new'; }).length;
  if (!rows.length) {
    host.innerHTML = '<div class="ap-kpis">' + apKpi('Applications', '0', 'none yet — the landing page is /teach/') + '</div>' +
      '<div class="empty">No applications yet.</div>';
    return;
  }
  var cards = rows.map(function (x) {
    var wa = apTappWaLink(x.whatsapp);
    var src = [x.utm_source, x.utm_campaign].filter(Boolean).join(' / ');
    var meta = [];
    if (x.experience_years) meta.push('🎓 Experience: <b>' + esc(x.experience_years) + '</b>');
    if (x.levels && x.levels.length) meta.push('📚 Levels: ' + esc(x.levels.join(', ')));
    if (x.specialties && x.specialties.length) meta.push('⭐ ' + esc(x.specialties.join('، ')));
    if (x.country_city) meta.push('🏠 ' + esc(x.country_city));
    if (x.certificates) meta.push('📜 ' + esc(x.certificates));
    if (src) meta.push('🔗 Source: ' + esc(src));
    if (x.heard_from) meta.push('👂 Heard via: ' + esc(x.heard_from));
    var opts = Object.keys(AP_TAPP_STATUS).map(function (s) {
      return '<option value="' + s + '"' + (x.status === s ? ' selected' : '') + '>' + AP_TAPP_STATUS[s] + '</option>';
    }).join('');
    return '<div class="card" style="margin-bottom:.8rem">' +
      '<div style="display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;justify-content:space-between">' +
        '<div><b style="font-size:1.05rem">' + esc(x.full_name || '—') + '</b> <span class="muted">' + esc(apTappWhen(x.created_at)) + '</span></div>' +
        '<label class="muted" style="font-size:.85rem">Status <select data-tapp-status="' + x.id + '" style="padding:.3rem .5rem;border:1px solid var(--line,#ddd);border-radius:8px">' + opts + '</select></label>' +
      '</div>' +
      '<div style="margin-top:.4rem;line-height:1.9">' + meta.join('<br>') + '</div>' +
      '<div style="margin-top:.4rem">' +
        (wa ? '<a href="' + wa + '" target="_blank" rel="noopener">📱 ' + esc(x.whatsapp || '') + '</a>' : esc(x.whatsapp || '')) +
        (x.email ? ' · ✉️ <a href="mailto:' + esc(x.email) + '">' + esc(x.email) + '</a>' : '') +
        (x.intro_video_url ? ' · 🎥 <a href="' + esc(x.intro_video_url) + '" target="_blank" rel="noopener">Intro video</a>' : '') +
      '</div>' +
      (x.bio ? '<p style="margin-top:.5rem;white-space:pre-wrap">' + esc(x.bio) + '</p>' : '') +
      (x.status === 'reviewing' && wa
        ? '<div style="margin-top:.55rem"><a class="btn btn-sm" href="' + esc(apTappInterviewLink(x)) + '" target="_blank" rel="noopener">📅 Send interview invite on WhatsApp</a>' +
          ' <span class="muted" style="font-size:.82rem">Ready-made message: intro + the model + 3 proposed times (edit before sending).</span></div>'
        : '') +
      '<div style="display:flex;gap:.5rem;margin-top:.6rem;align-items:center">' +
        '<input data-tapp-note="' + x.id + '" type="text" placeholder="Admin note…" value="' + esc(x.admin_note || '') + '" style="flex:1;padding:.45rem .6rem;border:1px solid var(--line,#ddd);border-radius:8px">' +
        '<button class="btn btn-ghost btn-sm" data-tapp-save="' + x.id + '" type="button">Save note</button>' +
        '<span class="muted" data-tapp-msg="' + x.id + '"></span>' +
      '</div>' +
    '</div>';
  }).join('');
  host.innerHTML =
    '<div class="ap-kpis">' +
      apKpi('Applications', String(rows.length), 'latest 200 shown') +
      apKpi('Waiting (new)', String(newCount), 'not yet reviewed') +
    '</div>' + cards;
  host.querySelectorAll('[data-tapp-status]').forEach(function (sel) {
    sel.addEventListener('change', async function () {
      var id = sel.getAttribute('data-tapp-status');
      var msg = host.querySelector('[data-tapp-msg="' + id + '"]');
      var r = await sb.from('teacher_applications').update({ status: sel.value }).eq('id', id);
      if (msg) msg.textContent = r && r.error ? 'Save failed: ' + (r.error.message || r.error) : 'Saved ✓';
      var row = (AP_TAPPS || []).filter(function (x) { return x.id === id; })[0];
      if (row && !(r && r.error)) row.status = sel.value;
    });
  });
  host.querySelectorAll('[data-tapp-save]').forEach(function (b) {
    b.addEventListener('click', async function () {
      var id = b.getAttribute('data-tapp-save');
      var inp = host.querySelector('[data-tapp-note="' + id + '"]');
      var msg = host.querySelector('[data-tapp-msg="' + id + '"]');
      var r = await sb.from('teacher_applications').update({ admin_note: inp.value || null }).eq('id', id);
      if (msg) msg.textContent = r && r.error ? 'Save failed: ' + (r.error.message || r.error) : 'Saved ✓';
    });
  });
}
