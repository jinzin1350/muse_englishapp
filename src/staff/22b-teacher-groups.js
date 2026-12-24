/* Semi-private GROUP classes — staff side (2026-12-22, plan v2).
   «My Groups» block inside the portal Classes page (twPageClasses calls
   twGrpPaint): a teacher opens a group (level BAND + topic + weekly
   schedule in their own timezone), sees members + formation status,
   joins sessions, cancels a session with a makeup, and requests
   level moves. PRICES ARE ADMIN-ONLY (Alireza, 2026-12-24): a teacher
   never sees dollar prices, group seat prices or group income in their
   panel — the Income line (and the class_orders fetch behind it) runs
   only for admins (twGrpShowMoney). Tables: group_classes / group_seats / group_waitlist
   (group-classes.sql, run by Alireza) — every query degrades to a muted
   "not enabled yet" note until then. Teacher dashboard is English LTR.
   Session rows are bookings with group_id set / kind 'group' / 60 min,
   created by the formation worker; Meet links arrive via the existing
   /api/meet-sync backfill. */

var TWGRP_BANDS = { a1a2: 'A1–A2', b1b2: 'B1–B2', c1c2: 'C1–C2' };
var TWGRP_TOPICS = {
  conversation: 'Conversation',
  canada_life: 'Life & work in Canada',
  ielts_speaking: 'IELTS Speaking'
};
var TWGRP_TOPIC_BANDS = {
  conversation: ['a1a2', 'b1b2', 'c1c2'],
  canada_life: ['a1a2', 'b1b2'],
  ielts_speaking: ['b1b2', 'c1c2']
};
var TWGRP_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var twGrpEditId = null;
var twGrpConflictOk = false;

/* --- timezone helpers (local copies of the app-side wall-clock logic) --- */
function twGrpWallParts(d, tz) {
  try {
    var parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, weekday: 'short', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(d);
    var o = {};
    parts.forEach(function (p) { o[p.type] = p.value; });
    var wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[o.weekday];
    return { y: +o.year, mo: +o.month, d: +o.day, hh: (+o.hour) % 24, mm: +o.minute, wd: wd };
  } catch (e) { return null; }
}
function twGrpWallToUtc(y, mo, d, hh, mm, tz) {
  var target = Date.UTC(y, mo - 1, d, hh, mm);
  var guess = target;
  for (var i = 0; i < 3; i++) {
    var w = twGrpWallParts(new Date(guess), tz);
    if (!w) return target;
    var diff = Date.UTC(w.y, w.mo - 1, w.d, w.hh, w.mm) - guess;
    if (diff === 0) break;
    guess = target - diff;
  }
  return guess;
}
function twGrpTodayIn(tz) {
  var w = twGrpWallParts(new Date(), tz);
  if (!w) { var d = new Date(); return { y: d.getFullYear(), mo: d.getMonth() + 1, d: d.getDate() }; }
  return w;
}
function twGrpDateStr(y, mo, d) {
  return y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
}
/* All session instants (Date objects) for a group shape: first date on or
   after starts_on whose weekday is in days, at time in tz, then weekly. */
function twGrpOccurrences(startsOn, days, time, tz, count) {
  var sp = String(startsOn || '').split('-');
  var tp = String(time || '18:00').split(':');
  var hh = +tp[0] || 0, mm = +tp[1] || 0;
  var out = [];
  if (sp.length !== 3 || !days.length) return out;
  var cursor = Date.UTC(+sp[0], +sp[1] - 1, +sp[2]);
  var guard = 0;
  while (out.length < count && guard++ < 370) {
    var cd = new Date(cursor);
    if (days.indexOf(cd.getUTCDay()) >= 0) {
      out.push(new Date(twGrpWallToUtc(cd.getUTCFullYear(), cd.getUTCMonth() + 1, cd.getUTCDate(), hh, mm, tz)));
    }
    cursor += 86400000;
  }
  return out;
}
function twGrpMoney(amount, currency) {
  if (currency === 'IRR') return Number(amount || 0).toLocaleString('en-US') + ' Toman';
  var cad = (amount || 0) / 100;
  return 'CA$' + (cad % 1 === 0 ? String(cad) : cad.toFixed(2));
}
/* Admin-only money visibility (Alireza, 2026-12-24): group income totals
   expose seat prices (Toman + CA$) and the teacher's share, so they are
   rendered — and the orders behind them fetched — only when the LOGGED-IN
   user is an admin. A non-admin teacher's panel shows no prices at all. */
function twGrpShowMoney() { return !!(state.user && state.user.isAdmin); }
async function twGrpInbox(teacherId, studentId, body) {
  try { await sb.from('messages').insert({ teacher_id: teacherId, student_id: studentId, body: body }); } catch (e) {}
}
function twGrpMoveText(level, kind, extra) {
  var fa = ['a1', 'a2', 'b1'].indexOf(String(level || '').toLowerCase()) >= 0;
  if (kind === 'makeup') {
    return fa
      ? '📅 جلسه‌ی گروهت از ' + extra.from + ' به ' + extra.to + ' منتقل شد (لغو توسط معلم). لینک جلسه توی «کلاس‌های من» میاد.'
      : '📅 Your group session moved from ' + extra.from + ' to ' + extra.to + ' (cancelled by your teacher). The meeting link will appear in My classes.';
  }
  if (kind === 'credit') {
    return fa
      ? '🎟 به درخواست معلم، از این گروه جابه‌جا شدی و مبلغ جلسه‌های باقی‌مانده به حسابت کردیت شد. برای جزئیات از ساپورت بپرس.'
      : '🎟 At your teacher\'s request you were moved out of this group and the remaining sessions were credited to your account. Ask Support for details.';
  }
  if (kind === 'moved') {
    return fa
      ? '🎟 به درخواست معلم، صندلی‌ت به یه گروه مناسب‌تر منتقل شد. جزئیاتش توی «کلاس‌های من» هست.'
      : '🎟 At your teacher\'s request your seat was moved to a better-fitting group. See My classes for details.';
  }
  return '';
}
async function twGrpMeetSync(bookingId, action) {
  if (!bookingId || !sb || !state.user) return;
  try {
    var sess = await sb.auth.getSession();
    var tok = (sess && sess.data && sess.data.session && sess.data.session.access_token) || '';
    if (!tok) return;
    await fetch('/api/meet-booking', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ booking_id: bookingId, action: action || 'ensure' })
    });
  } catch (e) {}
}

async function twGrpPaint(c, t) {
  var host = c.querySelector('#tcls-groups');
  if (!host) return;
  if (!t || !t.id) { host.innerHTML = ''; return; }
  var ro = twReadOnly();
  var groups = null;
  try {
    var r = await sb.from('group_classes').select('*').eq('teacher_id', t.id)
      .order('starts_on', { ascending: false }).limit(50);
    if (r.error) throw r.error;
    groups = r.data || [];
  } catch (e) {
    host.innerHTML = '<h3 class="tw-title-sm" style="margin:1.6rem 0 .6rem">My Groups</h3>' +
      '<div class="tw-emptybox"><b>Not enabled yet</b>' +
      '<p class="muted">The group-class tables are not available yet (run group-classes.sql in Supabase).</p></div>';
    return;
  }
  var gIds = groups.map(function (g) { return g.id; });
  var seats = [], gBookings = [], orders = {};
  if (gIds.length) {
    try {
      var rs = await sb.from('group_seats').select('*').in('group_id', gIds)
        .order('created_at', { ascending: true });
      if (!rs.error) seats = rs.data || [];
    } catch (e) {}
    try {
      var rb = await sb.from('bookings').select('*').in('group_id', gIds)
        .order('starts_at', { ascending: true });
      if (!rb.error) gBookings = rb.data || [];
    } catch (e) {}
    var oIds = [];
    seats.forEach(function (s) { if (s.order_id && oIds.indexOf(s.order_id) < 0) oIds.push(s.order_id); });
    if (oIds.length && twGrpShowMoney()) {
      try {
        var ro2 = await sb.from('class_orders').select('*').in('id', oIds);
        if (!ro2.error && ro2.data) ro2.data.forEach(function (o) { orders[o.id] = o; });
      } catch (e) {}
    }
  }
  var profIds = [];
  seats.forEach(function (s) {
    [s.buyer_id, s.holder_id].forEach(function (id) {
      if (id && profIds.indexOf(id) < 0) profIds.push(id);
    });
  });
  var profs = {};
  if (profIds.length) {
    try {
      var rp = await sb.from('profiles').select('id,display_name,level,country_code').in('id', profIds);
      if (!rp.error && rp.data) rp.data.forEach(function (p) { profs[p.id] = p; });
    } catch (e) {}
  }
  var seatsByGroup = {}, bkByGroup = {};
  seats.forEach(function (s) { (seatsByGroup[s.group_id] = seatsByGroup[s.group_id] || []).push(s); });
  gBookings.forEach(function (b) { (bkByGroup[b.group_id] = bkByGroup[b.group_id] || []).push(b); });

  /* Default tz for the form: the teacher's first availability tz. */
  var formTz = 'America/Toronto';
  try {
    var ra = await sb.from('teacher_availability').select('timezone').eq('teacher_id', t.id).limit(1);
    if (!ra.error && ra.data && ra.data[0] && ra.data[0].timezone) formTz = ra.data[0].timezone;
  } catch (e) {}
  var tw = twGrpTodayIn(formTz);
  var minStart = new Date(Date.UTC(tw.y, tw.mo - 1, tw.d) + 7 * 86400000);
  var minStartStr = twGrpDateStr(minStart.getUTCFullYear(), minStart.getUTCMonth() + 1, minStart.getUTCDate());

  function memberLabel(s) {
    var hid = s.holder_id || s.buyer_id;
    var p = profs[hid];
    var name = (p && p.display_name) || 'Learner';
    var bits = [name];
    if (p && p.level) bits.push(String(p.level).toUpperCase());
    if (p && p.country_code) bits.push(p.country_code);
    if (s.is_guest_seat) bits.push(s.holder_id ? 'guest seat' : 'guest seat (unclaimed)');
    bits.push(s.status);
    return bits.join(' · ');
  }
  function groupIncome(g) {
    var byCur = {};
    var gs = seatsByGroup[g.id] || [];
    var perOrder = {};
    gs.forEach(function (s) {
      if (!s.order_id) return;
      perOrder[s.order_id] = perOrder[s.order_id] || { total: 0, paid: 0 };
      perOrder[s.order_id].total++;
      if (s.status === 'paid') perOrder[s.order_id].paid++;
    });
    Object.keys(perOrder).forEach(function (oid) {
      var o = orders[oid];
      if (!o || !perOrder[oid].total) return;
      var share = (o.amount || 0) * (perOrder[oid].paid / perOrder[oid].total);
      if (share > 0) byCur[o.currency] = (byCur[o.currency] || 0) + share;
    });
    var keys = Object.keys(byCur);
    if (!keys.length) return '—';
    return keys.map(function (cur) { return twGrpMoney(Math.round(byCur[cur]), cur); }).join(' · ') +
      ' <span class="muted">(your share 75%: ' +
      keys.map(function (cur) { return twGrpMoney(Math.round(byCur[cur] * 0.75), cur); }).join(' · ') + ')</span>';
  }
  function groupCard(g) {
    var gs = (seatsByGroup[g.id] || []).filter(function (s) {
      return s.status === 'held' || s.status === 'paid';
    });
    var paid = gs.filter(function (s) { return s.status === 'paid'; }).length;
    var sched = g.schedule || { days: [], time: '' };
    var daysTxt = (sched.days || []).map(function (d) { return TWGRP_DAYS[d] || ''; }).join(' & ');
    var otherGroups = groups.filter(function (x) {
      return x.id !== g.id && x.status === 'open';
    });
    var html = '<div class="tw-linkcard"><div class="tw-link-main" style="width:100%">' +
      '<b>' + esc(TWGRP_TOPICS[g.topic] || g.topic) + ' · ' + esc(TWGRP_BANDS[g.level_band] || g.level_band) +
      ' · ' + (g.sessions_count || 1) + ' session' + ((g.sessions_count || 1) > 1 ? 's' : '') + '</b>' +
      ' <span class="muted">(' + esc(g.status) + (g.sales_closed ? ', sales closed' : '') + ')</span>' +
      '<p class="muted" style="margin:.2rem 0">' + esc(daysTxt) + ' · ' + esc(sched.time || '') +
      ' (' + esc(g.tz) + ') · First session: ' + esc(twClsWhen(g.first_session_at)) +
      ' · Seats: ' + gs.length + '/' + g.capacity + ' taken (' + paid + ' paid)' +
      (twGrpShowMoney() ? ' · Income: ' + groupIncome(g) : '') + '</p>' +
      '<p class="muted" style="margin:.2rem 0">Session plan: ' + esc(TWGRP_TOPICS[g.topic] || '') + ' · ' +
      esc(TWGRP_BANDS[g.level_band] || '') + ' — the fixed plan for this pack appears here when published. ' +
      'Between sessions, homework = that week\'s daily app lessons.</p>';
    if (gs.length) {
      html += '<div style="margin:.4rem 0">' + gs.map(function (s) {
        var moveCtl = '';
        if (!ro && s.status === 'paid') {
          moveCtl = ' <span class="twgrp-move"><select class="tw-select" data-twgrp-moveto="' + esc(s.id) + '">' +
            '<option value="">Move to…</option>' +
            otherGroups.map(function (og) {
              return '<option value="' + esc(og.id) + '">' +
                esc((TWGRP_TOPICS[og.topic] || og.topic) + ' · ' + (TWGRP_BANDS[og.level_band] || '') + ' · ' + esc(og.starts_on)) + '</option>';
            }).join('') + '</select>' +
            '<button class="tw-btn tw-btn-sm" data-twgrp-move="' + esc(s.id) + '">Move</button>' +
            '<button class="tw-btn tw-btn-sm" data-twgrp-credit="' + esc(s.id) + '">Credit remaining</button></span>';
        }
        return '<div class="twgrp-member">' + esc(memberLabel(s)) + moveCtl + '</div>';
      }).join('') + '</div>';
    } else {
      html += '<p class="muted" style="margin:.2rem 0">No seats sold yet.</p>';
    }
    var bks = bkByGroup[g.id] || [];
    if (bks.length) {
      html += '<div style="margin:.4rem 0">' + bks.map(function (b) {
        var ctl = '';
        if (!ro && b.status === 'booked') {
          ctl = '<div class="tw-linkrow" style="margin-top:.3rem">' +
            '<input type="url" class="tw-input" placeholder="Meeting link" value="' + esc(b.meet_url || '') + '" data-twgrp-meet="' + esc(b.id) + '">' +
            '<button class="tw-btn tw-btn-orange tw-btn-sm" data-twgrp-savemeet="' + esc(b.id) + '">Save link</button>' +
            (b.meet_url ? '<a class="tw-btn tw-btn-sm" href="' + esc(b.meet_url) + '" target="_blank" rel="noopener">Join session</a>' : '') +
            '<input type="datetime-local" class="tw-input" data-twgrp-makeupat="' + esc(b.id) + '">' +
            '<button class="tw-btn tw-btn-sm" data-twgrp-makeup="' + esc(b.id) + '">Cancel + makeup</button></div>';
        } else if (b.meet_url) {
          ctl = ' <a class="tw-btn tw-btn-sm" href="' + esc(b.meet_url) + '" target="_blank" rel="noopener">Join session</a>';
        }
        return '<div class="twgrp-session"><b>' + esc(twClsWhen(b.starts_at)) + '</b> · 60 min · ' +
          esc(b.status) + ctl + '</div>';
      }).join('') + '</div>';
    }
    if (!ro && g.status === 'open') {
      html += '<div style="margin-top:.5rem">' +
        '<button class="tw-btn tw-btn-sm" data-twgrp-sales="' + esc(g.id) + '">' +
          (g.sales_closed ? 'Reopen sales' : 'Close sales') + '</button> ' +
        '<button class="tw-btn tw-btn-sm" data-twgrp-edit="' + esc(g.id) + '">Edit group</button></div>';
    }
    return html + '</div></div>';
  }

  var editG = twGrpEditId ? groups.filter(function (g) { return g.id === twGrpEditId; })[0] : null;
  host.innerHTML = '<h3 class="tw-title-sm" style="margin:1.6rem 0 .6rem">My Groups — semi-private classes (2–4 learners)</h3>' +
    (groups.length ? groups.map(groupCard).join('') : '<p class="muted">No groups yet — open your first group below. A group forms when 2 seats are paid; sessions are 60 minutes on Google Meet with recording.</p>') +
    (ro ? '' :
    '<div class="tw-linkcard"><div class="tw-link-main" style="width:100%"><b>' +
      (editG ? 'Edit group' : 'Open a new group') + '</b>' +
      '<div style="display:flex;gap:.6rem;flex-wrap:wrap;align-items:end;margin-top:.6rem">' +
      '<label class="muted">Level band<br><select id="twgrp-band" class="tw-select">' +
        Object.keys(TWGRP_BANDS).map(function (b) {
          return '<option value="' + b + '"' + (editG && editG.level_band === b ? ' selected' : '') + '>' + TWGRP_BANDS[b] + '</option>';
        }).join('') + '</select></label>' +
      '<label class="muted">Topic<br><select id="twgrp-topic" class="tw-select"></select></label>' +
      '<label class="muted">Sessions<br><select id="twgrp-sessions" class="tw-select">' +
        [1, 4, 8].map(function (n) {
          return '<option value="' + n + '"' + (editG && editG.sessions_count === n ? ' selected' : '') + '>' + n + '</option>';
        }).join('') + '</select></label>' +
      '<label class="muted">Per week<br><select id="twgrp-perweek" class="tw-select">' +
        [1, 2].map(function (n) {
          return '<option value="' + n + '"' + (editG && editG.per_week === n ? ' selected' : '') + '>' + n + '×</option>';
        }).join('') + '</select></label>' +
      '<label class="muted">Time<br><input type="time" id="twgrp-time" class="tw-input" value="' +
        esc(editG ? (editG.schedule.time || '18:00') : '18:00') + '"></label>' +
      '<label class="muted">Capacity<br><select id="twgrp-cap" class="tw-select">' +
        [2, 3, 4].map(function (n) {
          return '<option value="' + n + '"' + (editG && editG.capacity === n ? ' selected' : '') + '>' + n + '</option>';
        }).join('') + '</select></label>' +
      '<label class="muted">First week starts<br><input type="date" id="twgrp-start" class="tw-input" min="' + minStartStr +
        '" value="' + esc(editG ? editG.starts_on : minStartStr) + '"></label>' +
      '<label class="muted">Timezone<br><input type="text" id="twgrp-tz" class="tw-input" value="' +
        esc(editG ? editG.tz : formTz) + '"></label>' +
      '</div>' +
      '<div style="margin:.5rem 0"><span class="muted">Days: </span>' +
        TWGRP_DAYS.map(function (d, i) {
          var on = editG && (editG.schedule.days || []).indexOf(i) >= 0;
          return '<label style="margin-right:.5rem"><input type="checkbox" class="twgrp-day" value="' + i + '"' +
            (on ? ' checked' : '') + '> ' + d + '</label>';
        }).join('') + '</div>' +
      '<p class="muted" id="twgrp-conflict" style="margin:.3rem 0"></p>' +
      '<button class="tw-btn tw-btn-orange" id="twgrp-create">' + (editG ? 'Save changes' : 'Open group') + '</button> ' +
      (editG ? '<button class="tw-btn" id="twgrp-canceledit">Cancel edit</button> ' : '') +
      '<span class="muted" id="twgrp-msg"></span>' +
      '<p class="muted" style="margin:.5rem 0 0">The group is published at least 7 days before session 1. Seat sales close 24h before session 1; the formation check runs 48h before. Camera is optional for learners; sessions are recorded.</p>' +
      '</div></div>');
  if (ro) return;

  var bandSel = host.querySelector('#twgrp-band');
  var topicSel = host.querySelector('#twgrp-topic');
  function fillTopics() {
    if (!topicSel || !bandSel) return;
    var band = bandSel.value;
    var cur = editG ? editG.topic : topicSel.value;
    topicSel.innerHTML = Object.keys(TWGRP_TOPICS).filter(function (tp) {
      return TWGRP_TOPIC_BANDS[tp].indexOf(band) >= 0;
    }).map(function (tp) {
      return '<option value="' + tp + '"' + (cur === tp ? ' selected' : '') + '>' + TWGRP_TOPICS[tp] + '</option>';
    }).join('');
  }
  if (bandSel) bandSel.addEventListener('change', fillTopics);
  fillTopics();

  var cancelEdit = host.querySelector('#twgrp-canceledit');
  if (cancelEdit) cancelEdit.addEventListener('click', function () {
    twGrpEditId = null;
    twShowSection('classes');
  });
  host.querySelectorAll('[data-twgrp-edit]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      twGrpEditId = btn.getAttribute('data-twgrp-edit');
      twGrpConflictOk = false;
      twShowSection('classes');
      setTimeout(function () {
        var f = host.querySelector('#twgrp-band');
        if (f) f.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
    });
  });
  host.querySelectorAll('[data-twgrp-sales]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var g = groups.filter(function (x) { return x.id === btn.getAttribute('data-twgrp-sales'); })[0];
      if (!g) return;
      btn.disabled = true;
      try {
        var r = await sb.from('group_classes').update({
          sales_closed: !g.sales_closed, updated_at: new Date().toISOString()
        }).eq('id', g.id);
        if (r.error) throw r.error;
        twShowSection('classes');
      } catch (e) { btn.disabled = false; }
    });
  });
  host.querySelectorAll('[data-twgrp-savemeet]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var id = btn.getAttribute('data-twgrp-savemeet');
      var input = host.querySelector('[data-twgrp-meet="' + id + '"]');
      btn.disabled = true; btn.textContent = 'Saving…';
      try {
        var r = await sb.from('bookings').update({ meet_url: (input && input.value.trim()) || null }).eq('id', id);
        if (r.error) throw r.error;
        btn.textContent = '✓ Saved';
      } catch (e) { btn.disabled = false; btn.textContent = 'Save failed — retry'; }
    });
  });
  host.querySelectorAll('[data-twgrp-makeup]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var bid = btn.getAttribute('data-twgrp-makeup');
      var atEl = host.querySelector('[data-twgrp-makeupat="' + bid + '"]');
      var bk = gBookings.filter(function (x) { return x.id === bid; })[0];
      if (!bk || !atEl || !atEl.value) { btn.textContent = 'Pick the makeup time first'; return; }
      var makeupAt = new Date(atEl.value);
      if (isNaN(makeupAt.getTime())) { btn.textContent = 'Pick the makeup time first'; return; }
      btn.disabled = true; btn.textContent = 'Working…';
      try {
        var up = await sb.from('bookings').update({ status: 'cancelled' }).eq('id', bid);
        if (up.error) throw up.error;
        twGrpMeetSync(bid, 'cancel');
        var ins = await sb.from('bookings').insert({
          teacher_id: t.id, group_id: bk.group_id, learner_id: null,
          starts_at: makeupAt.toISOString(), duration_min: 60, kind: 'group', status: 'booked'
        }).select('id').single();
        if (ins.error) throw ins.error;
        twGrpMeetSync(ins.data && ins.data.id, 'ensure');
        /* Tell every seat holder (and buyers of unclaimed guest seats). */
        var gSeats = (seatsByGroup[bk.group_id] || []).filter(function (s) {
          return s.status === 'held' || s.status === 'paid';
        });
        var told = {};
        for (var i = 0; i < gSeats.length; i++) {
          var uid = gSeats[i].holder_id || gSeats[i].buyer_id;
          if (!uid || told[uid]) continue;
          told[uid] = 1;
          var lv = profs[uid] && profs[uid].level;
          await twGrpInbox(t.id, uid, twGrpMoveText(lv, 'makeup', {
            from: twClsWhen(bk.starts_at), to: twClsWhen(makeupAt.toISOString())
          }));
        }
        twShowSection('classes');
      } catch (e) { btn.disabled = false; btn.textContent = 'Failed — retry'; }
    });
  });
  host.querySelectorAll('[data-twgrp-move]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var sid = btn.getAttribute('data-twgrp-move');
      var sel = host.querySelector('[data-twgrp-moveto="' + sid + '"]');
      var target = sel && sel.value;
      var seat = seats.filter(function (s) { return s.id === sid; })[0];
      if (!target || !seat) { btn.textContent = 'Pick a group first'; return; }
      btn.disabled = true;
      try {
        var r = await sb.from('group_seats').update({ group_id: target }).eq('id', sid);
        if (r.error) throw r.error;
        var uid = seat.holder_id || seat.buyer_id;
        var lv = profs[uid] && profs[uid].level;
        if (uid) await twGrpInbox(t.id, uid, twGrpMoveText(lv, 'moved', {}));
        twShowSection('classes');
      } catch (e) { btn.disabled = false; btn.textContent = 'Move failed — retry'; }
    });
  });
  host.querySelectorAll('[data-twgrp-credit]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var sid = btn.getAttribute('data-twgrp-credit');
      var seat = seats.filter(function (s) { return s.id === sid; })[0];
      if (!seat) return;
      btn.disabled = true;
      try {
        var r = await sb.from('group_seats').update({ status: 'credited' }).eq('id', sid);
        if (r.error) throw r.error;
        var uid = seat.holder_id || seat.buyer_id;
        var lv = profs[uid] && profs[uid].level;
        if (uid) await twGrpInbox(t.id, uid, twGrpMoveText(lv, 'credit', {}));
        twShowSection('classes');
      } catch (e) { btn.disabled = false; btn.textContent = 'Failed — retry'; }
    });
  });

  var createBtn = host.querySelector('#twgrp-create');
  if (createBtn) createBtn.addEventListener('click', async function () {
    var msg = host.querySelector('#twgrp-msg');
    var conflictEl = host.querySelector('#twgrp-conflict');
    var band = host.querySelector('#twgrp-band').value;
    var topic = host.querySelector('#twgrp-topic').value;
    var sessions = +(host.querySelector('#twgrp-sessions').value || 1);
    var perWeek = +(host.querySelector('#twgrp-perweek').value || 1);
    var time = host.querySelector('#twgrp-time').value || '18:00';
    var cap = +(host.querySelector('#twgrp-cap').value || 4);
    var startsOn = host.querySelector('#twgrp-start').value;
    var tzv = (host.querySelector('#twgrp-tz').value || 'America/Toronto').trim();
    var days = [];
    host.querySelectorAll('.twgrp-day').forEach(function (cb) { if (cb.checked) days.push(+cb.value); });
    days.sort();
    function fail(m) { if (msg) msg.textContent = m; }
    if (TWGRP_TOPIC_BANDS[topic].indexOf(band) < 0) { fail('That topic is not offered for this level band.'); return; }
    if (days.length !== perWeek) { fail('Pick exactly ' + perWeek + ' day' + (perWeek > 1 ? 's' : '') + ' for a ' + perWeek + '×/week group.'); return; }
    if (!startsOn || startsOn < minStartStr) { fail('The start date must be at least 7 days from today (' + minStartStr + ' or later).'); return; }
    var occ = twGrpOccurrences(startsOn, days, time, tzv, sessions);
    if (occ.length < sessions) { fail('Could not build the session schedule — check the days and time.'); return; }
    /* Conflict check vs the teacher's existing bookings (private + group). */
    if (!twGrpConflictOk) {
      var conflicts = [];
      try {
        var from = new Date(occ[0].getTime() - 3600000).toISOString();
        var to = new Date(occ[occ.length - 1].getTime() + 2 * 3600000).toISOString();
        var rc = await sb.from('bookings').select('starts_at,duration_min,kind')
          .eq('teacher_id', t.id).in('status', ['pending_payment', 'booked'])
          .gte('starts_at', from).lte('starts_at', to);
        if (!rc.error && rc.data) {
          occ.forEach(function (o) {
            var os = o.getTime(), oe = os + 60 * 60000;
            rc.data.forEach(function (b) {
              var bs = new Date(b.starts_at).getTime();
              var be = bs + (b.duration_min || 50) * 60000;
              if (os < be && bs < oe) conflicts.push(twClsWhen(o.toISOString()) + ' overlaps a ' + (b.kind || 'private') + ' booking');
            });
          });
        }
      } catch (e) {}
      if (conflicts.length) {
        if (conflictEl) conflictEl.innerHTML = '⚠️ Schedule conflicts: ' + conflicts.map(esc).join('; ') +
          '. Adjust the group time, or click again to create anyway.';
        twGrpConflictOk = true;
        createBtn.textContent = editG ? 'Save anyway' : 'Create anyway';
        return;
      }
    }
    createBtn.disabled = true;
    try {
      var payload = {
        teacher_id: t.id, level_band: band, topic: topic,
        sessions_count: sessions, per_week: perWeek,
        schedule: { days: days, time: time }, tz: tzv,
        capacity: cap, starts_on: startsOn,
        first_session_at: occ[0].toISOString(),
        updated_at: new Date().toISOString()
      };
      var r;
      if (editG) {
        var paidSeats = (seatsByGroup[editG.id] || []).filter(function (s) { return s.status === 'paid'; }).length;
        if (paidSeats > 0) { fail('This group already has paid seats — schedule edits are locked.'); createBtn.disabled = false; return; }
        r = await sb.from('group_classes').update(payload).eq('id', editG.id);
      } else {
        payload.status = 'open';
        r = await sb.from('group_classes').insert(payload);
      }
      if (r.error) throw r.error;
      twGrpEditId = null;
      twGrpConflictOk = false;
      twShowSection('classes');
    } catch (e) {
      createBtn.disabled = false;
      fail('Could not save the group — try again.');
    }
  });
}
