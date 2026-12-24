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
    'Your booked paid classes, meeting links and weekly availability. The platform commission is 25%.') +
    '<div id="tcls-onb"></div>' +
    '<div id="tcls-bookings"><div class="tw-emptybox"><p class="muted">Loading…</p></div></div>' +
    '<div id="tcls-groups"></div>' +
    '<div id="tcls-avail"></div>' +
    '<div id="tcls-myprices"></div>' +
    (isAdmin ? '<div id="tcls-prices"></div><div id="tcls-admin"></div>' : '');
  var t = await twClsResolveTeacher();
  /* Tier note + certified premium-price editor (29-teacher-onboarding.js). */
  twOnbPaintClasses(c, t);
  twClsPaintBookings(c, t);
  /* Semi-private group classes (22b-teacher-groups.js). */
  if (typeof twGrpPaint === 'function') twGrpPaint(c, t);
  twClsPaintAvail(c, t);
  if (isAdmin) { twClsPaintPrices(c); twClsPaintAdmin(c); }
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
  /* Session transcripts (Google Meet, 2026-12-19): stored by the server
     watcher in class_session_transcripts. Feature-detected — until
     google-meet-classes.sql runs, the query errors and nothing changes. */
  var transcripts = {};
  try {
    var tr = await sb.from('class_session_transcripts')
      .select('booking_id,transcript,recording_url')
      .in('booking_id', rows.map(function (b) { return b.id; }));
    if (!tr.error && tr.data) tr.data.forEach(function (r) { transcripts[r.booking_id] = r; });
  } catch (e) {}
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
        '<p class="muted" style="margin:.2rem 0">' + (b.group_id ? '👥 Group session' : esc(twClsLearnerLabel(profs, b.learner_id))) +
        ' · Status: <b>' + esc(b.status) + '</b></p>' +
        '<div class="tw-linkrow"><input type="url" class="tw-input" placeholder="Meeting link (Google Meet / Zoom)" ' +
          'value="' + esc(b.meet_url || '') + '" data-tcls-meet="' + esc(b.id) + '"' + (ro ? ' disabled' : '') + '>' +
          (ro ? '' : '<button class="tw-btn tw-btn-orange tw-btn-sm" data-tcls-savemeet="' + esc(b.id) + '">Save link</button>') +
          (b.meet_url ? '<a class="tw-btn tw-btn-sm" href="' + esc(b.meet_url) + '" target="_blank" rel="noopener">Open meeting</a>' : '') +
        '</div>' + (actions ? '<div style="margin-top:.5rem">' + actions + '</div>' : '') +
        (transcripts[b.id] && transcripts[b.id].transcript ?
          '<details style="margin-top:.6rem"><summary style="cursor:pointer"><b>Session transcript</b></summary>' +
          (transcripts[b.id].recording_url ?
            '<p style="margin:.4rem 0"><a href="' + esc(transcripts[b.id].recording_url) + '" target="_blank" rel="noopener">▶ Session recording</a></p>' : '') +
          '<div style="white-space:pre-wrap;max-height:340px;overflow:auto;margin-top:.4rem;font-size:.9rem;line-height:1.6">' +
            esc(transcripts[b.id].transcript) + '</div></details>' : '') +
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

/* Admin: editable class prices (class_pricing row id=1; CAD shown in dollars,
   stored in cents; IRR in Toman). Until class-pricing.sql runs, the card
   says so and the app keeps using its built-in prices. */
var TWP_PRICE_KEYS = [
  ['trial', 'Trial · 15 min'], ['single', 'Single class · 50 min'],
  ['pack4', 'Pack of 4 classes'], ['pack8', 'Pack of 8 classes']
];
var TWP_PRICE_DEFAULTS = { trial: [50000, 500], single: [350000, 2500], pack4: [1260000, 9000], pack8: [2240000, 16000] };
/* Group seat prices (plan v2 §3; columns from group-classes.sql). */
var TWP_GROUP_KEYS = [
  ['group_single', 'Group seat · single session (60 min)'],
  ['group_pack4', 'Group seat · pack of 4 sessions'],
  ['group_pack8', 'Group seat · pack of 8 sessions']
];
var TWP_GROUP_SESSIONS = { group_single: 1, group_pack4: 4, group_pack8: 8 };
var TWP_GROUP_DEFAULTS = { group_single: [570000, 1100], group_pack4: [1900000, 3900], group_pack8: [3600000, 6800] };
async function twClsPaintPrices(c) {
  var host = c.querySelector('#tcls-prices');
  if (!host) return;
  var globalRow = null, missing = false;
  try {
    var r = await sb.from('class_pricing').select('*').eq('id', 1).maybeSingle();
    if (r.error) throw r.error;
    globalRow = r.data;
  } catch (e) { missing = true; }
  if (missing) {
    host.innerHTML = '<h3 class="tw-title-sm" style="margin:1.6rem 0 .6rem">Admin — class prices</h3>' +
      '<div class="tw-emptybox"><p class="muted">The price table is not set up yet. Run <b>class-pricing.sql</b> in Supabase first — until then the app uses the built-in prices.</p></div>';
    return;
  }
  var teachers = [];
  try {
    var rt = await sb.from('teachers').select('id,display_name,ref_code').eq('status', 'approved').order('display_name', { ascending: true });
    if (!rt.error && rt.data) teachers = rt.data;
  } catch (e) {}
  var teacherRows = {}, teacherTableMissing = false;
  try {
    var r2 = await sb.from('class_pricing_teacher').select('*');
    if (r2.error) throw r2.error;
    (r2.data || []).forEach(function (row) { if (row.teacher_id) teacherRows[row.teacher_id] = row; });
  } catch (e) { teacherTableMissing = true; }
  function rawVal(rowObj, key, cur) {
    if (rowObj && rowObj[key + '_' + cur] != null) return +rowObj[key + '_' + cur];
    return null;
  }
  function effVal(tid, key, cur) {
    var v = tid ? rawVal(teacherRows[tid], key, cur) : null;
    if (v == null) v = rawVal(globalRow, key, cur);
    if (v == null) v = TWP_PRICE_DEFAULTS[key][cur === 'irr' ? 0 : 1];
    return v;
  }
  /* Group seat columns exist only after group-classes.sql has run. */
  var grpCols = !!(globalRow && ('group_single_irr' in globalRow));
  function effGroupVal(tid, key, cur) {
    var v = tid ? rawVal(teacherRows[tid], key, cur) : null;
    if (v == null) v = rawVal(globalRow, key, cur);
    if (v == null) v = TWP_GROUP_DEFAULTS[key][cur === 'irr' ? 0 : 1];
    return v;
  }
  host.innerHTML = '<h3 class="tw-title-sm" style="margin:1.6rem 0 .6rem">Admin — class prices</h3>' +
    '<div class="tw-linkcard"><div class="tw-link-main" style="width:100%">' +
    '<div style="display:flex;gap:.6rem;align-items:center;flex-wrap:wrap;margin:.2rem 0 .6rem">' +
      '<b style="min-width:180px">Prices for</b>' +
      '<select id="twp-teacher" class="tw-input" style="min-width:220px">' +
        '<option value="">Global default (all teachers)</option>' +
        teachers.map(function (t) {
          return '<option value="' + esc(t.id) + '">' + esc(t.display_name || t.ref_code || '') + '</option>';
        }).join('') +
      '</select>' +
      '<span class="muted" id="twp-note"></span></div>' +
    TWP_PRICE_KEYS.map(function (pk) {
      var k = pk[0];
      return '<div style="display:flex;gap:.6rem;align-items:center;flex-wrap:wrap;margin:.45rem 0">' +
        '<b style="min-width:180px">' + pk[1] + '</b>' +
        '<label class="muted">Toman <input type="number" min="0" step="1000" class="tw-input" id="twp-' + k + '-irr" style="width:130px"></label>' +
        '<label class="muted">CA$ <input type="number" min="0" step="1" class="tw-input" id="twp-' + k + '-cad" style="width:90px"></label></div>';
    }).join('') +
    '<div id="twp-group-block"><h4 style="margin:1rem 0 .3rem">Group seat prices (per seat)</h4>' +
    '<p class="muted" style="margin:.2rem 0 .5rem">Staircase rule: a bigger pack may never cost more per session than a smaller one — saving is refused when it would. Group seat prices are set here by the admin (per teacher or global); a teacher with no group prices of their own uses the global group prices. Teachers never set group prices themselves.</p>' +
    TWP_GROUP_KEYS.map(function (pk) {
      var k = pk[0];
      return '<div style="display:flex;gap:.6rem;align-items:center;flex-wrap:wrap;margin:.45rem 0">' +
        '<b style="min-width:180px">' + pk[1] + '</b>' +
        '<label class="muted">Toman <input type="number" min="0" step="1000" class="tw-input" id="twp-g-' + k + '-irr" style="width:130px"></label>' +
        '<label class="muted">CA$ <input type="number" min="0" step="1" class="tw-input" id="twp-g-' + k + '-cad" style="width:90px"></label></div>';
    }).join('') + '</div>' +
    '<button class="tw-btn tw-btn-orange" id="twp-save" style="margin-top:.6rem">Save prices</button> ' +
    '<button class="tw-btn" id="twp-reset" style="margin-top:.6rem" hidden>Reset to global prices</button> ' +
    '<span class="muted" id="twp-msg"></span>' +
    '<p class="muted" style="margin:.5rem 0 0">A teacher with their own prices uses them everywhere; everyone else uses the global prices. New prices apply to new orders right away; existing orders keep the price they were bought at.</p>' +
    '</div></div>';
  var sel = host.querySelector('#twp-teacher');
  var note = host.querySelector('#twp-note');
  var msg = host.querySelector('#twp-msg');
  var resetBtn = host.querySelector('#twp-reset');
  function fill() {
    var tid = sel.value || '';
    TWP_PRICE_KEYS.forEach(function (pk) {
      var k = pk[0];
      var irrEl = host.querySelector('#twp-' + k + '-irr');
      var cadEl = host.querySelector('#twp-' + k + '-cad');
      if (irrEl) irrEl.value = effVal(tid, k, 'irr');
      if (cadEl) cadEl.value = effVal(tid, k, 'cad') / 100;
    });
    TWP_GROUP_KEYS.forEach(function (pk) {
      var k = pk[0];
      var irrEl = host.querySelector('#twp-g-' + k + '-irr');
      var cadEl = host.querySelector('#twp-g-' + k + '-cad');
      if (irrEl) { irrEl.value = effGroupVal(tid, k, 'irr'); irrEl.disabled = !grpCols; }
      if (cadEl) { cadEl.value = effGroupVal(tid, k, 'cad') / 100; cadEl.disabled = !grpCols; }
    });
    var gBlock = host.querySelector('#twp-group-block');
    if (gBlock && !grpCols && !gBlock.querySelector('.twp-grp-note')) {
      var gn = document.createElement('p');
      gn.className = 'muted twp-grp-note';
      gn.textContent = 'Group price columns are not in the database yet — run group-classes.sql to enable them.';
      gBlock.appendChild(gn);
    }
    var hasOwn = !!(tid && teacherRows[tid]);
    if (resetBtn) resetBtn.hidden = !hasOwn;
    if (note) {
      if (!tid) note.textContent = 'Applies to every teacher without their own prices.';
      else if (teacherTableMissing) note.textContent = 'Run class-pricing-teacher.sql to enable per-teacher prices.';
      else if (hasOwn) note.textContent = 'This teacher has their own prices.';
      else note.textContent = 'This teacher uses the global prices — saving creates their own.';
    }
  }
  if (sel) sel.addEventListener('change', function () { if (msg) msg.textContent = ''; fill(); });
  fill();
  var saveBtn = host.querySelector('#twp-save');
  if (saveBtn) saveBtn.addEventListener('click', async function () {
    var tid = sel.value || '';
    if (tid && teacherTableMissing) { if (msg) msg.textContent = 'Run class-pricing-teacher.sql first.'; return; }
    var payload = { updated_at: new Date().toISOString() };
    for (var i = 0; i < TWP_PRICE_KEYS.length; i++) {
      var k = TWP_PRICE_KEYS[i][0];
      var irrEl = host.querySelector('#twp-' + k + '-irr');
      var cadEl = host.querySelector('#twp-' + k + '-cad');
      var irr = parseInt(irrEl && irrEl.value, 10);
      var cadD = parseFloat(cadEl && cadEl.value);
      if (!(irr >= 0) || !(cadD >= 0)) { if (msg) msg.textContent = 'Check the numbers first.'; return; }
      payload[k + '_irr'] = irr;
      payload[k + '_cad'] = Math.round(cadD * 100);
    }
    /* Group seat prices + the staircase rule (plan v2 §3): per-session
       price of a bigger pack must not exceed the smaller pack's, in each
       currency separately. Refuse to save when it would. */
    if (grpCols) {
      var gVals = {};
      for (var gi = 0; gi < TWP_GROUP_KEYS.length; gi++) {
        var gk = TWP_GROUP_KEYS[gi][0];
        var gIrrEl = host.querySelector('#twp-g-' + gk + '-irr');
        var gCadEl = host.querySelector('#twp-g-' + gk + '-cad');
        var gIrr = parseInt(gIrrEl && gIrrEl.value, 10);
        var gCadD = parseFloat(gCadEl && gCadEl.value);
        if (!(gIrr >= 0) || !(gCadD >= 0)) { if (msg) msg.textContent = 'Check the group price numbers first.'; return; }
        gVals[gk] = { irr: gIrr, cad: Math.round(gCadD * 100) };
      }
      var stairBad = '';
      ['irr', 'cad'].forEach(function (cur) {
        var per = function (k) { return TWP_GROUP_SESSIONS[k] ? gVals[k][cur] / TWP_GROUP_SESSIONS[k] : 0; };
        if (per('group_pack4') > per('group_single')) stairBad = 'Pack of 4';
        if (per('group_pack8') > per('group_pack4')) stairBad = 'Pack of 8';
      });
      if (stairBad) {
        if (msg) msg.textContent = '⚠️ Staircase rule: the ' + stairBad +
          ' group price is higher per session than the smaller pack. Lower it first — nothing was saved.';
        return;
      }
      TWP_GROUP_KEYS.forEach(function (pk) {
        payload[pk[0] + '_irr'] = gVals[pk[0]].irr;
        payload[pk[0] + '_cad'] = gVals[pk[0]].cad;
      });
    }
    saveBtn.disabled = true;
    try {
      if (tid) {
        payload.teacher_id = tid;
        var ru = await sb.from('class_pricing_teacher').upsert(payload);
        if (ru.error) throw ru.error;
        teacherRows[tid] = Object.assign({}, teacherRows[tid] || {}, payload);
        if (msg) msg.textContent = '✅ Saved — this teacher’s prices are live in the app.';
      } else {
        payload.id = 1;
        var rg = await sb.from('class_pricing').upsert(payload);
        if (rg.error) throw rg.error;
        globalRow = Object.assign({}, globalRow || {}, payload);
        if (msg) msg.textContent = '✅ Saved — the global prices are live in the app.';
      }
      fill();
    } catch (e) { if (msg) msg.textContent = 'Could not save — try again.'; }
    saveBtn.disabled = false;
  });
  if (resetBtn) resetBtn.addEventListener('click', async function () {
    var tid = sel.value || '';
    if (!tid || !teacherRows[tid]) return;
    resetBtn.disabled = true;
    try {
      var rd = await sb.from('class_pricing_teacher').delete().eq('teacher_id', tid);
      if (rd.error) throw rd.error;
      delete teacherRows[tid];
      if (msg) msg.textContent = '✅ Reset — this teacher now uses the global prices.';
      fill();
    } catch (e) { if (msg) msg.textContent = 'Could not reset — try again.'; }
    resetBtn.disabled = false;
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
        /* Google Meet (2026-12-19): create the meeting space for each
           booking that just became booked. Fire-and-forget — the endpoint
           is dark until the Workspace secrets land, and /api/meet-sync
           backfills any booking whose link is missing. */
        try {
          var rb = await sb.from('bookings').select('id').eq('order_id', id).eq('status', 'booked');
          var sessM = await sb.auth.getSession();
          var tokM = (sessM && sessM.data && sessM.data.session && sessM.data.session.access_token) || '';
          if (!rb.error && rb.data && tokM) rb.data.forEach(function (row) {
            fetch('/api/meet-booking', {
              method: 'POST',
              headers: { Authorization: 'Bearer ' + tokM, 'Content-Type': 'application/json' },
              body: JSON.stringify({ booking_id: row.id, action: 'ensure' })
            }).catch(function () {});
          });
        } catch (e) {}
        twShowSection('classes');
      } catch (e) { btn.disabled = false; btn.textContent = 'Mark paid — retry'; }
    });
  });
}
