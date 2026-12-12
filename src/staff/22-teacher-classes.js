/* Teacher Class Marketplace — Phase 1, staff side (2026-12-11).
   Portal section «Classes» (twPageClasses, wired in 26-portal.js +
   TW_SECTIONS): the effective teacher sees their paid-class bookings
   (learner, time, kind, status), can paste/edit the meeting link and mark
   a session done / learner no-show, and manages their weekly availability
   slots (teacher_availability). Admins additionally see ALL class_orders
   and bookings, and can mark a manual (Toman) order paid — which flips
   its pending bookings to booked. Payouts are Phase 2 (not built here).
   Tables come from teacher-marketplace-phase1.sql (run by Alireza); every
   query degrades to a muted "not enabled yet" note on error. */

var TWCLS_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function twClsWhen(iso) {
  var d = new Date(iso);
  try { return d.toLocaleString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch (e) { return d.toString(); }
}
function twClsAmount(o) {
  if (o.currency === 'IRR') return Number(o.amount || 0).toLocaleString('en-US') + ' Toman';
  var cad = (o.amount || 0) / 100;
  return 'CA$' + (cad % 1 === 0 ? String(cad) : cad.toFixed(2));
}
function twClsNotEnabled(el) {
  if (el) el.innerHTML = '<div class="tw-emptybox"><b>Not enabled yet</b>' +
    '<p class="muted">The class-booking tables are not available yet (database migration pending).</p></div>';
}
/* Full teachers row (with id) for the effective teacher context. */
async function twClsResolveTeacher() {
  var eff = twEffTeacher();
  if (!eff) return null;
  if (eff.id) return eff;
  try {
    var r = await sb.from('teachers').select('id,user_id,ref_code,display_name,status')
      .eq('user_id', eff.user_id).maybeSingle();
    if (!r.error && r.data) return r.data;
  } catch (e) {}
  return eff.id ? eff : null;
}
async function twClsProfiles(ids) {
  var map = {};
  var uniq = [];
  (ids || []).forEach(function (id) { if (id && !map[id]) { map[id] = null; uniq.push(id); } });
  if (!uniq.length || !sb) return map;
  try {
    var r = await sb.from('profiles').select('id,display_name,level').in('id', uniq);
    if (!r.error && r.data) r.data.forEach(function (p) { map[p.id] = p; });
  } catch (e) {}
  return map;
}
function twClsLearnerLabel(map, id) {
  var p = map && map[id];
  if (!p) return 'Learner';
  return (p.display_name || 'Learner') + (p.level ? ' · ' + String(p.level).toUpperCase() : '');
}

async function twPageClasses(c) {
  var isAdmin = !!(state.user && state.user.isAdmin);
  c.innerHTML = twPageHead('PAID CLASSES', 'Classes',
    'Your booked paid classes, meeting links and weekly availability. Prices are fixed by Muse English; the platform commission is 25%.') +
    '<div id="tcls-bookings"><div class="tw-emptybox"><p class="muted">Loading…</p></div></div>' +
    '<div id="tcls-avail"></div>' +
    (isAdmin ? '<div id="tcls-admin"></div>' : '');
  var t = await twClsResolveTeacher();
  twClsPaintBookings(c, t);
  twClsPaintAvail(c, t);
  if (isAdmin) twClsPaintAdmin(c);
}

async function twClsPaintBookings(c, t) {
  var host = c.querySelector('#tcls-bookings');
  if (!host) return;
  if (!t || !t.id) {
    host.innerHTML = '<div class="tw-emptybox"><div class="tw-empty-ill">🗓</div><b>No teacher selected</b>' +
      '<p class="muted">Pick a teacher from the switcher above.</p></div>';
    return;
  }
  var rows = null;
  try {
    var r = await sb.from('bookings').select('*').eq('teacher_id', t.id)
      .order('starts_at', { ascending: false }).limit(100);
    if (r.error) throw r.error;
    rows = r.data || [];
  } catch (e) { twClsNotEnabled(host); return; }
  var profs = await twClsProfiles(rows.map(function (b) { return b.learner_id; }));
  var ro = twReadOnly();
  if (!rows.length) {
    host.innerHTML = '<div class="tw-emptybox"><div class="tw-empty-ill">🗓</div><b>No class bookings yet</b>' +
      '<p class="muted">When a learner buys a class with you, it shows up here.</p></div>';
    return;
  }
  host.innerHTML = '<h3 class="tw-title-sm" style="margin:1.2rem 0 .6rem">Bookings</h3>' +
    rows.map(function (b) {
      var actions = '';
      if (!ro && b.status === 'booked') {
        actions = '<button class="tw-btn tw-btn-sm" data-tcls-done="' + esc(b.id) + '">✓ Done</button> ' +
          '<button class="tw-btn tw-btn-sm" data-tcls-noshow="' + esc(b.id) + '">Learner no-show</button>';
      }
      return '<div class="tw-linkcard"><div class="tw-link-main">' +
        '<b>' + esc(twClsWhen(b.starts_at)) + '</b> · ' + esc(b.kind || '') + ' · ' + esc(b.duration_min || 50) + ' min' +
        '<p class="muted" style="margin:.2rem 0">' + esc(twClsLearnerLabel(profs, b.learner_id)) +
        ' · Status: <b>' + esc(b.status) + '</b></p>' +
        '<div class="tw-linkrow"><input type="url" class="tw-input" placeholder="Meeting link (Google Meet / Zoom)" ' +
          'value="' + esc(b.meet_url || '') + '" data-tcls-meet="' + esc(b.id) + '"' + (ro ? ' disabled' : '') + '>' +
          (ro ? '' : '<button class="tw-btn tw-btn-orange tw-btn-sm" data-tcls-savemeet="' + esc(b.id) + '">Save link</button>') +
        '</div>' + (actions ? '<div style="margin-top:.5rem">' + actions + '</div>' : '') +
        '</div></div>';
    }).join('');
  if (ro) return;
  host.querySelectorAll('[data-tcls-savemeet]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var id = btn.getAttribute('data-tcls-savemeet');
      var input = host.querySelector('[data-tcls-meet="' + id + '"]');
      btn.disabled = true; btn.textContent = 'Saving…';
      try {
        var r = await sb.from('bookings').update({ meet_url: (input && input.value.trim()) || null }).eq('id', id);
        if (r.error) throw r.error;
        btn.textContent = '✓ Saved';
      } catch (e) { btn.disabled = false; btn.textContent = 'Save failed — retry'; }
    });
  });
  function statusBtn(attr, status) {
    host.querySelectorAll('[' + attr + ']').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        btn.disabled = true;
        try {
          var r = await sb.from('bookings').update({ status: status }).eq('id', btn.getAttribute(attr));
          if (r.error) throw r.error;
          twShowSection('classes');
        } catch (e) { btn.disabled = false; }
      });
    });
  }
  statusBtn('data-tcls-done', 'done');
  statusBtn('data-tcls-noshow', 'learner_noshow');
}

async function twClsPaintAvail(c, t) {
  var host = c.querySelector('#tcls-avail');
  if (!host || !t || !t.id) return;
  var rows = null;
  try {
    var r = await sb.from('teacher_availability').select('*').eq('teacher_id', t.id)
      .order('weekday', { ascending: true }).order('start_time', { ascending: true });
    if (r.error) throw r.error;
    rows = r.data || [];
  } catch (e) { twClsNotEnabled(host); return; }
  var ro = twReadOnly();
  var tz = (rows[0] && rows[0].timezone) || 'America/Toronto';
  host.innerHTML = '<h3 class="tw-title-sm" style="margin:1.4rem 0 .6rem">Weekly availability</h3>' +
    (rows.length ? rows.map(function (a) {
      return '<div class="tw-linkcard"><div class="tw-link-main"><b>' +
        esc(TWCLS_WEEKDAYS[a.weekday] || '') + '</b> · ' + esc(String(a.start_time).slice(0, 5)) +
        ' – ' + esc(String(a.end_time).slice(0, 5)) + ' <span class="muted">(' + esc(a.timezone || '') + (a.active ? '' : ', off') + ')</span></div>' +
        (ro ? '' : '<button class="tw-btn tw-btn-sm" data-tcls-delavail="' + esc(a.id) + '">Delete</button>') + '</div>';
    }).join('') : '<p class="muted">No slots yet — add your weekly hours below. Learners can only book inside these slots.</p>') +
    (ro ? '' : '<div class="tw-linkcard"><div class="tw-link-main"><b>Add a slot</b>' +
      '<div class="tw-linkrow" style="flex-wrap:wrap;gap:.5rem;margin-top:.5rem">' +
      '<select id="tcls-wd" class="tw-select">' + TWCLS_WEEKDAYS.map(function (d, i) {
        return '<option value="' + i + '">' + d + '</option>';
      }).join('') + '</select>' +
      '<input type="time" id="tcls-start" class="tw-input" value="17:00">' +
      '<input type="time" id="tcls-end" class="tw-input" value="20:00">' +
      '<input type="text" id="tcls-tz" class="tw-input" value="' + esc(tz) + '" placeholder="Timezone">' +
      '<button class="tw-btn tw-btn-orange tw-btn-sm" id="tcls-addavail">Add slot</button>' +
      '</div><p class="muted" id="tcls-avail-msg" style="margin:.4rem 0 0"></p></div></div>');
  if (ro) return;
  host.querySelectorAll('[data-tcls-delavail]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      btn.disabled = true;
      try {
        var r = await sb.from('teacher_availability').delete().eq('id', btn.getAttribute('data-tcls-delavail'));
        if (r.error) throw r.error;
        twShowSection('classes');
      } catch (e) { btn.disabled = false; }
    });
  });
  var add = host.querySelector('#tcls-addavail');
  if (add) add.addEventListener('click', async function () {
    var msg = host.querySelector('#tcls-avail-msg');
    var wd = +(host.querySelector('#tcls-wd').value || 0);
    var st = host.querySelector('#tcls-start').value, en = host.querySelector('#tcls-end').value;
    var tzv = (host.querySelector('#tcls-tz').value || 'America/Toronto').trim();
    if (!st || !en || en <= st) { if (msg) msg.textContent = 'Pick a valid start and end time.'; return; }
    add.disabled = true;
    try {
      var r = await sb.from('teacher_availability').insert({
        teacher_id: t.id, weekday: wd, start_time: st, end_time: en, timezone: tzv, active: true
      });
      if (r.error) throw r.error;
      twShowSection('classes');
    } catch (e) {
      add.disabled = false;
      if (msg) msg.textContent = 'Could not save the slot — try again.';
    }
  });
}

/* Admin: every order + latest bookings; mark a manual order paid. */
async function twClsPaintAdmin(c) {
  var host = c.querySelector('#tcls-admin');
  if (!host) return;
  var orders = null, bookings = null;
  try {
    var r = await sb.from('class_orders').select('*').order('created_at', { ascending: false }).limit(50);
    if (r.error) throw r.error;
    orders = r.data || [];
    var r2 = await sb.from('bookings').select('*').order('starts_at', { ascending: false }).limit(50);
    if (!r2.error) bookings = r2.data || [];
  } catch (e) { twClsNotEnabled(host); return; }
  var teachers = await twGetTeacherList();
  var tName = {};
  teachers.forEach(function (t) { if (t.id) tName[t.id] = t.display_name; });
  try {
    var all = await sb.from('teachers').select('id,display_name');
    if (!all.error && all.data) all.data.forEach(function (t) { tName[t.id] = t.display_name; });
  } catch (e) {}
  var profs = await twClsProfiles(orders.map(function (o) { return o.learner_id; })
    .concat((bookings || []).map(function (b) { return b.learner_id; })));
  host.innerHTML = '<h3 class="tw-title-sm" style="margin:1.6rem 0 .6rem">Admin — class orders</h3>' +
    (orders.length ? orders.map(function (o) {
      return '<div class="tw-linkcard"><div class="tw-link-main"><b>' + esc(o.product) + '</b> · ' +
        esc(twClsAmount(o)) + ' · ' + esc(o.method) + ' · Status: <b>' + esc(o.status) + '</b>' +
        '<p class="muted" style="margin:.2rem 0">' + esc(twClsLearnerLabel(profs, o.learner_id)) +
        ' · Teacher: ' + esc(tName[o.teacher_id] || '') +
        ' · Sessions ' + (o.sessions_used || 0) + '/' + (o.sessions_total || 0) +
        ' · ' + esc(twClsWhen(o.created_at)) + '</p></div>' +
        (o.method === 'manual' && o.status === 'pending'
          ? '<button class="tw-btn tw-btn-orange tw-btn-sm" data-tcls-pay="' + esc(o.id) + '">Mark paid</button>' : '') +
        '</div>';
    }).join('') : '<p class="muted">No orders yet.</p>') +
    '<h3 class="tw-title-sm" style="margin:1.4rem 0 .6rem">Admin — latest bookings</h3>' +
    ((bookings && bookings.length) ? bookings.map(function (b) {
      return '<div class="tw-linkcard"><div class="tw-link-main"><b>' + esc(twClsWhen(b.starts_at)) + '</b> · ' +
        esc(b.kind || '') + ' · Status: <b>' + esc(b.status) + '</b>' +
        '<p class="muted" style="margin:.2rem 0">' + esc(twClsLearnerLabel(profs, b.learner_id)) +
        ' · Teacher: ' + esc(tName[b.teacher_id] || '') + '</p></div></div>';
    }).join('') : '<p class="muted">No bookings yet.</p>');
  host.querySelectorAll('[data-tcls-pay]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var id = btn.getAttribute('data-tcls-pay');
      btn.disabled = true; btn.textContent = 'Saving…';
      try {
        var r = await sb.from('class_orders')
          .update({ status: 'paid', paid_at: new Date().toISOString() }).eq('id', id);
        if (r.error) throw r.error;
        await sb.from('bookings').update({ status: 'booked' })
          .eq('order_id', id).eq('status', 'pending_payment');
        twShowSection('classes');
      } catch (e) { btn.disabled = false; btn.textContent = 'Mark paid — retry'; }
    });
  });
}
