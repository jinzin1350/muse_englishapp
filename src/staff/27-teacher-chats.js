/* Student Chats — REAL teacher chat, portal side (2026-12-18).
   Learners message the actual teacher from #/teacher-chat/<ref>
   (src/app/28-teachers.js); the messages live in teacher_chat_messages
   (teacher-chat-real.sql, run by Alireza). Here the teacher sees one
   conversation per learner, reads the thread, and replies with text or
   a recorded voice message (MediaRecorder -> 'teacher-chat' storage
   bucket -> kind='voice' row). English LTR UI like the rest of the
   dashboard. Every query degrades to a muted "not enabled yet" note if
   the table does not exist yet. Polls every 20 s while the section is
   open.
   Teacher-initiated messaging (2026-12-22, Alireza's order): the
   "New message" compose flow lets the teacher START a conversation
   with one, some, or all of their linked students (the roster is
   profiles.referred_by = the teacher's ref_code — the same link the
   follow-up system uses). There are no thread rows to create: a
   conversation IS the (teacher_id, learner_id) pair in
   teacher_chat_messages, so a broadcast is simply one sender='teacher'
   text row per student in their own 1:1 thread. Text only — voice
   stays a per-thread reply tool. */

var TWCH = {
  timer: null, scope: null, learnerId: null, threadTeacher: null,
  threadIds: {}, profiles: {}, teacherNames: {},
  roster: null, csel: {}, csending: false
};

function twchStopPoll() {
  if (TWCH.timer) { clearInterval(TWCH.timer); TWCH.timer = null; }
}
function twchStartPoll(fn) {
  twchStopPoll();
  TWCH.timer = setInterval(function () {
    if (!document.querySelector('.twch-root')) { twchStopPoll(); return; }
    fn();
  }, 20000);
}
function twchTableMissing(err) {
  if (!err) return false;
  if (err.code === 'PGRST205') return true;
  var msg = String(err.message || '');
  return msg.indexOf('teacher_chat_messages') >= 0 &&
    (msg.indexOf('schema cache') >= 0 || msg.indexOf('does not exist') >= 0);
}
function twchTime(iso) {
  var t = new Date(iso).getTime();
  if (isNaN(t)) return '';
  var s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  if (s < 7 * 86400) return Math.floor(s / 86400) + 'd ago';
  try { return new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }); }
  catch (e) { return ''; }
}
function twchClock(iso) {
  try { return new Date(iso).toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit' }); }
  catch (e) { return ''; }
}
function twchUuid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (ch) {
    var r = Math.random() * 16 | 0;
    return (ch === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}
function twchNotEnabled(host) {
  if (host) host.innerHTML = '<div class="tw-emptybox"><b>Not enabled yet</b>' +
    '<p class="muted">Student chats are not available yet (database migration pending).</p></div>';
}

/* Scope: the effective teacher (own dashboard or admin view-as) chats as
   that teacher. An admin with no teacher context sees ALL conversations,
   labelled by teacher, and replies as each conversation's teacher. */
async function twchScope() {
  var isAdmin = !!(state.user && state.user.isAdmin);
  var t = null;
  try { t = await twClsResolveTeacher(); } catch (e) {}
  if (t && t.id) return { teacherId: t.id, teacher: t, isAdmin: isAdmin, all: false, none: false };
  if (isAdmin) return { teacherId: null, teacher: null, isAdmin: true, all: true, none: false };
  return { teacherId: null, teacher: null, isAdmin: isAdmin, all: false, none: true };
}
async function twchProfiles(ids) {
  var map = {};
  var uniq = [];
  (ids || []).forEach(function (id) { if (id && !map[id]) { map[id] = null; uniq.push(id); } });
  if (!uniq.length || !sb) return map;
  try {
    var r = await sb.from('profiles').select('id,display_name,level,email').in('id', uniq);
    if (r.error) throw r.error;
    (r.data || []).forEach(function (p) { map[p.id] = p; });
  } catch (e) {
    try {
      var r2 = await sb.from('profiles').select('id,display_name,level').in('id', uniq);
      if (!r2.error && r2.data) r2.data.forEach(function (p) { map[p.id] = p; });
    } catch (e2) {}
  }
  return map;
}
function twchLearnerName(p, id) {
  if (p && p.display_name) return p.display_name;
  if (p && p.email) return String(p.email).split('@')[0];
  return 'Learner';
}
async function twchTeacherNames() {
  try {
    var r = await sb.from('teachers').select('id,display_name');
    if (!r.error && r.data) r.data.forEach(function (t) { TWCH.teacherNames[t.id] = t.display_name; });
  } catch (e) {}
}

/* ---------------- conversation list ---------------- */

async function twPageStudentChats(c) {
  twchStopPoll();
  TWCH.learnerId = null;
  TWCH.threadTeacher = null;
  c.innerHTML = twPageHead('STUDENT CHATS', 'Student chats',
    'Messages from your students. Open a conversation to reply with text or a voice message.') +
    '<div class="twch-root"><div id="twch-toolbar"></div>' +
    '<div id="twch-list"><div class="tw-emptybox"><p class="muted">Loading…</p></div></div></div>';
  TWCH.scope = await twchScope();
  twchPaintToolbar(c);
  await twchPaintList(c);
  twchStartPoll(function () { if (!TWCH.learnerId) twchPaintList(c, true); });
}

/* "New message" toolbar: teacher-initiated compose. Only meaningful
   with one concrete teacher in scope (own dashboard or admin view-as);
   the all-teachers admin view gets a hint instead. */
function twchPaintToolbar(c) {
  var host = c.querySelector('#twch-toolbar');
  if (!host) return;
  var scope = TWCH.scope;
  if (!scope || scope.none) { host.innerHTML = ''; return; }
  if (scope.all) {
    host.innerHTML = '<p class="muted twch-tbar-note">To send a new message as a teacher, pick that teacher from the switcher above first.</p>';
    return;
  }
  host.innerHTML = '<div class="twch-tbar">' +
    '<span class="muted">Start a conversation with one, some, or all of your linked students.</span>' +
    '<button type="button" class="tw-btn tw-btn-orange" id="twch-new">✉ New message</button></div>';
  var btn = host.querySelector('#twch-new');
  if (btn) btn.addEventListener('click', function () { twchOpenCompose(c); });
}

async function twchFetchRows(scope) {
  var q = sb.from('teacher_chat_messages')
    .select('id,learner_id,teacher_id,sender,kind,body,audio_url,audio_secs,read_at,created_at')
    .order('created_at', { ascending: false }).limit(1000);
  if (!scope.all) q = q.eq('teacher_id', scope.teacherId);
  var r = await q;
  if (r.error) throw r.error;
  return r.data || [];
}

async function twchPaintList(c, silent) {
  var host = c.querySelector('#twch-list');
  if (!host) return;
  var scope = TWCH.scope;
  if (!scope) return;
  if (scope.none) {
    host.innerHTML = '<div class="tw-emptybox"><div class="tw-empty-ill">💬</div><b>No teacher selected</b>' +
      '<p class="muted">Pick a teacher from the switcher above.</p></div>';
    return;
  }
  var rows;
  try { rows = await twchFetchRows(scope); }
  catch (e) { if (!silent) twchNotEnabled(host); return; }
  var convos = {}, order = [];
  rows.forEach(function (m) {
    var k = m.teacher_id + '|' + m.learner_id;
    if (!convos[k]) {
      convos[k] = { key: k, teacher_id: m.teacher_id, learner_id: m.learner_id, last: m, unread: 0 };
      order.push(convos[k]);
    }
    /* Do not trust the query's ordering for "last message" — pick the
       newest by created_at explicitly. */
    if (new Date(m.created_at) > new Date(convos[k].last.created_at)) convos[k].last = m;
    if (m.sender === 'learner' && !m.read_at) convos[k].unread++;
  });
  order.sort(function (a, b) { return new Date(b.last.created_at) - new Date(a.last.created_at); });
  if (!order.length) {
    host.innerHTML = '<div class="tw-emptybox"><div class="tw-empty-ill">💬</div><b>No student messages yet</b>' +
      '<p class="muted">When a student messages you from the app, the conversation shows up here.</p></div>';
    return;
  }
  var pmap = await twchProfiles(order.map(function (x) { return x.learner_id; }));
  TWCH.profiles = pmap;
  if (scope.all) await twchTeacherNames();
  host.innerHTML = order.map(function (cv) {
    var p = pmap[cv.learner_id];
    var name = twchLearnerName(p, cv.learner_id);
    var prev = cv.last.kind === 'voice' ? '🎙 Voice message'
      : ((cv.last.sender === 'teacher' ? 'You: ' : '') + String(cv.last.body || ''));
    if (prev.length > 70) prev = prev.slice(0, 70) + '…';
    return '<button type="button" class="twch-row" data-twch-open="' + esc(cv.key) + '">' +
      twAvatar(name, 'tw-av-lg') +
      '<span class="twch-main"><span class="twch-nameline"><b>' + esc(name) + '</b>' +
      (p && p.level ? '<span class="twch-lvl">' + esc(String(p.level).toUpperCase()) + '</span>' : '') +
      (scope.all ? '<span class="twch-lvl">→ ' + esc(TWCH.teacherNames[cv.teacher_id] || 'Teacher') + '</span>' : '') +
      '</span><span class="twch-prev">' + esc(prev) + '</span></span>' +
      '<span class="twch-side"><span class="twch-time">' + esc(twchTime(cv.last.created_at)) + '</span>' +
      (cv.unread ? '<span class="twch-badge">' + cv.unread + '</span>' : '') + '</span>' +
      '</button>';
  }).join('');
  Array.prototype.forEach.call(host.querySelectorAll('[data-twch-open]'), function (b) {
    b.addEventListener('click', function () {
      var parts = b.getAttribute('data-twch-open').split('|');
      twchOpenThread(c, parts[0], parts[1]);
    });
  });
}

/* ---------------- compose: teacher-initiated message ----------------
   Audience = the teacher's LINKED students only:
   profiles.referred_by = teachers.ref_code (the follow-up system's
   link). Sending inserts one sender='teacher' text row per selected
   student into teacher_chat_messages — the row itself starts/continues
   that student's 1:1 thread, and the teacher INSERT policy
   (tcm_teacher_insert) already allows a teacher's first message: it
   checks only sender='teacher' + own teacher_id. */

async function twchLoadRoster(scope) {
  var ref = scope.teacher && scope.teacher.ref_code;
  if (!ref && scope.teacherId) {
    try {
      var rt = await sb.from('teachers').select('ref_code').eq('id', scope.teacherId).maybeSingle();
      if (!rt.error && rt.data) ref = rt.data.ref_code;
    } catch (e) {}
  }
  if (!ref) return { rows: [], ref: null };
  var r = await sb.from('profiles')
    .select('id,display_name,level,email')
    .eq('referred_by', ref)
    .order('display_name', { ascending: true })
    .limit(1000);
  if (r.error) throw r.error;
  return { rows: r.data || [], ref: ref };
}

function twchComposeRowsHTML(list) {
  if (!list.length) return '<p class="muted" style="padding:.4rem .2rem">No students match your search.</p>';
  return list.map(function (p) {
    var name = twchLearnerName(p, p.id);
    return '<label class="twch-crow">' +
      '<input type="checkbox" data-twch-sel="' + esc(p.id) + '"' + (TWCH.csel[p.id] ? ' checked' : '') + '>' +
      twAvatar(name) +
      '<span class="twch-main"><span class="twch-nameline"><b>' + esc(name) + '</b>' +
      (p.level ? '<span class="twch-lvl">' + esc(String(p.level).toUpperCase()) + '</span>' : '') +
      '</span>' + (p.email ? '<span class="twch-prev">' + esc(p.email) + '</span>' : '') + '</span>' +
      '</label>';
  }).join('');
}

async function twchOpenCompose(c) {
  twchStopPoll();
  TWCH.learnerId = null;
  TWCH.threadTeacher = null;
  TWCH.roster = null;
  TWCH.csel = {};
  TWCH.csending = false;
  var scope = TWCH.scope;
  var tName = (scope && scope.teacher && scope.teacher.display_name) || 'the teacher';
  c.innerHTML = twPageHead('STUDENT CHATS', 'Student chats', '') +
    '<div class="twch-root"><div class="twch-thread">' +
    '<div class="twch-thead"><button type="button" class="tw-btn tw-btn-white tw-btn-sm" id="twch-cback">← All chats</button>' +
    '<span class="twch-main"><b>New message</b>' +
    '<span class="twch-prev">As ' + esc(tName) + ' · each student receives it in their private chat with you</span></span></div>' +
    '<div id="twch-cbody-wrap"><p class="muted">Loading your students…</p></div>' +
    '</div></div>';
  c.querySelector('#twch-cback').addEventListener('click', function () { twPageStudentChats(c); });
  var wrap = c.querySelector('#twch-cbody-wrap');
  var loaded;
  try { loaded = await twchLoadRoster(scope); }
  catch (e) {
    wrap.innerHTML = twchTableMissing(e)
      ? '<div class="tw-emptybox"><b>Not enabled yet</b><p class="muted">Student chats are not available yet (database migration pending).</p></div>'
      : '<div class="tw-emptybox"><b>Could not load your students</b><p class="muted">' + esc(e.message || String(e)) + '</p></div>';
    return;
  }
  TWCH.roster = loaded.rows;
  if (!loaded.ref) {
    wrap.innerHTML = '<div class="tw-emptybox"><div class="tw-empty-ill">✉</div><b>No referral code on this teacher</b>' +
      '<p class="muted">Linked students are matched by the teacher\'s referral code, and this teacher does not have one yet.</p></div>';
    return;
  }
  if (!TWCH.roster.length) {
    wrap.innerHTML = '<div class="tw-emptybox"><div class="tw-empty-ill">✉</div><b>No linked students yet</b>' +
      '<p class="muted">Students who sign up with your referral link (code: ' + esc(loaded.ref) + ') or pick you as their teacher will appear here.</p></div>';
    return;
  }
  wrap.innerHTML =
    '<div class="twch-csearchrow">' +
      '<input id="twch-csearch" type="text" autocomplete="off" placeholder="Search students by name or email…">' +
      '<label class="twch-call"><input type="checkbox" id="twch-call"> Select all</label>' +
    '</div>' +
    '<div class="twch-cselinfo" id="twch-cselinfo"></div>' +
    '<div class="twch-roster" id="twch-roster"></div>' +
    '<div class="twch-composer">' +
      '<textarea id="twch-cmsg" rows="4" maxlength="2000" placeholder="Write your message…"></textarea>' +
      '<div class="twch-csendrow">' +
        '<span class="twch-cstatus" id="twch-cstatus"></span>' +
        '<button type="button" class="tw-btn tw-btn-orange" id="twch-csend">Send</button>' +
      '</div>' +
      '<div class="twch-err" id="twch-cerr"></div>' +
    '</div>';
  var rosterHost = wrap.querySelector('#twch-roster');
  var searchEl = wrap.querySelector('#twch-csearch');
  var allEl = wrap.querySelector('#twch-call');
  var infoEl = wrap.querySelector('#twch-cselinfo');
  var msgEl = wrap.querySelector('#twch-cmsg');
  var sendBtn = wrap.querySelector('#twch-csend');
  var statusEl = wrap.querySelector('#twch-cstatus');
  var errEl = wrap.querySelector('#twch-cerr');

  function filtered() {
    var q = ((searchEl && searchEl.value) || '').trim().toLowerCase();
    if (!q) return TWCH.roster;
    return TWCH.roster.filter(function (p) {
      var name = twchLearnerName(p, p.id).toLowerCase();
      return name.indexOf(q) >= 0 || String(p.email || '').toLowerCase().indexOf(q) >= 0;
    });
  }
  function selectedIds() {
    return TWCH.roster.filter(function (p) { return TWCH.csel[p.id]; })
      .map(function (p) { return p.id; });
  }
  function paintRoster() {
    var list = filtered();
    rosterHost.innerHTML = twchComposeRowsHTML(list);
    Array.prototype.forEach.call(rosterHost.querySelectorAll('[data-twch-sel]'), function (box) {
      box.addEventListener('change', function () {
        if (box.checked) TWCH.csel[box.getAttribute('data-twch-sel')] = true;
        else delete TWCH.csel[box.getAttribute('data-twch-sel')];
        paintInfo();
      });
    });
    if (allEl) {
      allEl.checked = list.length > 0 && list.every(function (p) { return TWCH.csel[p.id]; });
    }
    paintInfo();
  }
  function paintInfo() {
    var n = selectedIds().length;
    infoEl.textContent = n
      ? (n + ' of ' + TWCH.roster.length + ' students selected')
      : ('No students selected · ' + TWCH.roster.length + ' linked students');
    sendBtn.disabled = TWCH.csending || !n || !((msgEl.value || '').trim());
  }
  if (searchEl) searchEl.addEventListener('input', paintRoster);
  if (allEl) allEl.addEventListener('change', function () {
    filtered().forEach(function (p) {
      if (allEl.checked) TWCH.csel[p.id] = true; else delete TWCH.csel[p.id];
    });
    paintRoster();
  });
  if (msgEl) msgEl.addEventListener('input', paintInfo);
  paintRoster();

  sendBtn.addEventListener('click', async function () {
    if (TWCH.csending) return;
    var text = ((msgEl && msgEl.value) || '').trim();
    var ids = selectedIds();
    if (!text || !ids.length) return;
    var audience = ids.length === 1 ? 'one'
      : (ids.length === TWCH.roster.length ? 'all' : 'some');
    TWCH.csending = true;
    sendBtn.disabled = true;
    msgEl.disabled = true;
    errEl.textContent = '';
    var ok = 0, failed = 0, firstErr = '';
    for (var i = 0; i < ids.length; i++) {
      statusEl.textContent = 'Sending… (' + (i + 1) + '/' + ids.length + ')';
      try {
        var r = await sb.from('teacher_chat_messages').insert({
          learner_id: ids[i], teacher_id: scope.teacherId,
          sender: 'teacher', kind: 'text', body: text
        });
        if (r.error) throw r.error;
        ok++;
      } catch (e) {
        failed++;
        if (!firstErr) firstErr = (e && e.message) || String(e);
      }
    }
    try { trackEvent('teacher_msg_send', { audience: audience, n: ok }); } catch (e) {}
    TWCH.csending = false;
    msgEl.disabled = false;
    if (ok === 1 && audience === 'one') {
      twchOpenThread(c, scope.teacherId, ids[0]);
      return;
    }
    statusEl.textContent = ok
      ? ('✓ Sent to ' + ok + (ok === 1 ? ' student.' : ' students.'))
      : '';
    errEl.textContent = failed
      ? ((ok ? '' : 'Nothing was sent. ') + failed + (failed === 1 ? ' student' : ' students') +
         ' could not be sent' + (firstErr ? (': ' + firstErr) : '.'))
      : '';
    if (ok) {
      TWCH.csel = {};
      msgEl.value = '';
      paintRoster();
      statusEl.textContent = '✓ Sent to ' + ok + (ok === 1 ? ' student.' : ' students.') +
        ' Replies will appear in each student\'s conversation in the list.';
    }
  });
}

/* ---------------- thread ---------------- */

async function twchMarkRead(teacherId, learnerId) {
  try {
    await sb.from('teacher_chat_messages').update({ read_at: new Date().toISOString() })
      .eq('teacher_id', teacherId).eq('learner_id', learnerId)
      .eq('sender', 'learner').is('read_at', null);
  } catch (e) {}
}

async function twchOpenThread(c, teacherId, learnerId) {
  twchStopPoll();
  TWCH.learnerId = learnerId;
  TWCH.threadTeacher = teacherId;
  TWCH.threadIds = {};
  var p = TWCH.profiles[learnerId];
  var name = twchLearnerName(p, learnerId);
  c.innerHTML = twPageHead('STUDENT CHATS', 'Student chats', '') +
    '<div class="twch-root"><div class="twch-thread">' +
    '<div class="twch-thead"><button type="button" class="tw-btn tw-btn-white tw-btn-sm" id="twch-back">← All chats</button>' +
    twAvatar(name, 'tw-av-lg') +
    '<span class="twch-main"><b>' + esc(name) + '</b>' +
    (p && p.level ? '<span class="twch-lvl">' + esc(twLevelLabel(p.level)) + '</span>' : '') +
    (TWCH.scope && TWCH.scope.all ? '<span class="twch-lvl">→ ' + esc(TWCH.teacherNames[teacherId] || 'Teacher') + '</span>' : '') +
    '</span></div>' +
    '<div class="twch-msgs" id="twch-msgs"><p class="muted">Loading…</p></div>' +
    '<div class="twch-composer">' +
      '<div class="twch-recbar" id="twch-recbar" hidden>' +
        '<span class="twch-reclabel">🎙 Voice message <span id="twch-recdur"></span></span>' +
        '<audio id="twch-preview" controls preload="metadata"></audio>' +
        '<button type="button" class="tw-btn tw-btn-ghost tw-btn-sm" id="twch-recdel">Delete</button>' +
        '<button type="button" class="tw-btn tw-btn-orange tw-btn-sm" id="twch-recsend">Send voice</button>' +
      '</div>' +
      '<div class="twch-live" id="twch-live" hidden>● Recording <span id="twch-livetime">0:00</span> — tap ⏹ to stop</div>' +
      '<div class="twch-inputrow">' +
        '<input id="twch-input" type="text" autocomplete="off" maxlength="2000" placeholder="Write a reply…">' +
        '<button type="button" class="tw-btn tw-btn-white" id="twch-mic" title="Record a voice message">🎙</button>' +
        '<button type="button" class="tw-btn tw-btn-orange" id="twch-send">Send</button>' +
      '</div>' +
      '<div class="twch-err" id="twch-err"></div>' +
    '</div></div></div>';
  document.getElementById('twch-back').addEventListener('click', function () { twPageStudentChats(c); });
  twchWireComposer(c);
  await twchPaintThread(c);
  twchMarkRead(teacherId, learnerId);
  twchStartPoll(function () { twchPaintThread(c, true); });
}

function twchMsgHTML(m) {
  var mine = m.sender === 'teacher';
  var inner;
  if (m.kind === 'voice') {
    inner = '<span class="twch-vlabel">🎙 Voice message' + (m.audio_secs ? ' · ' + Math.floor(m.audio_secs / 60) + ':' + ('0' + (m.audio_secs % 60)).slice(-2) : '') + '</span>' +
      (m.audio_url ? '<audio controls preload="metadata" src="' + esc(m.audio_url) + '"></audio>' : '');
  } else {
    inner = esc(m.body || '').replace(/\n/g, '<br>');
  }
  return '<div class="twch-mrow' + (mine ? ' me' : '') + '"><div class="twch-bub ' + (mine ? 'me' : 'them') + '">' +
    inner + '<span class="twch-mtime">' + esc(twchClock(m.created_at)) + '</span></div></div>';
}

async function twchPaintThread(c, silent) {
  var host = c.querySelector('#twch-msgs');
  if (!host || !TWCH.learnerId) return;
  var r;
  try {
    r = await sb.from('teacher_chat_messages')
      .select('id,learner_id,teacher_id,sender,kind,body,audio_url,audio_secs,read_at,created_at')
      .eq('teacher_id', TWCH.threadTeacher).eq('learner_id', TWCH.learnerId)
      .order('created_at', { ascending: true }).limit(500);
    if (r.error) throw r.error;
  } catch (e) {
    if (!silent) twchNotEnabled(host);
    return;
  }
  var rows = r.data || [];
  var lastId = rows.length ? rows[rows.length - 1].id : '';
  if (silent && TWCH.threadIds.last === lastId && TWCH.threadIds.n === rows.length) return;
  TWCH.threadIds = { last: lastId, n: rows.length };
  host.innerHTML = rows.length ? rows.map(twchMsgHTML).join('') : '<p class="muted">No messages yet.</p>';
  host.scrollTop = host.scrollHeight;
  if (silent) {
    var hasUnread = rows.some(function (m) { return m.sender === 'learner' && !m.read_at; });
    if (hasUnread) twchMarkRead(TWCH.threadTeacher, TWCH.learnerId);
  }
}

/* ---------------- composer: text + voice ---------------- */

var TWREC = { mr: null, stream: null, chunks: [], mime: '', startedAt: 0, blob: null, url: null, secs: 0, timer: null };

function twchErr(c, msg) {
  var el = c.querySelector('#twch-err');
  if (el) el.textContent = msg || '';
}
function twchRecCleanupStream() {
  if (TWREC.stream) {
    try { TWREC.stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) {}
    TWREC.stream = null;
  }
  if (TWREC.timer) { clearInterval(TWREC.timer); TWREC.timer = null; }
}
function twchRecReset(c) {
  twchRecCleanupStream();
  if (TWREC.url) { try { URL.revokeObjectURL(TWREC.url); } catch (e) {} }
  TWREC.mr = null; TWREC.blob = null; TWREC.url = null; TWREC.secs = 0; TWREC.chunks = [];
  var bar = c.querySelector('#twch-recbar');
  if (bar) bar.hidden = true;
  var live = c.querySelector('#twch-live');
  if (live) live.hidden = true;
  var mic = c.querySelector('#twch-mic');
  if (mic) { mic.textContent = '🎙'; mic.classList.remove('twch-rec'); }
}
function twchFmtClock(s) {
  s = Math.max(0, Math.round(s));
  return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
}

function twchWireComposer(c) {
  var input = c.querySelector('#twch-input');
  var sendBtn = c.querySelector('#twch-send');
  var micBtn = c.querySelector('#twch-mic');

  async function sendText() {
    var text = ((input && input.value) || '').trim();
    if (!text) return;
    input.value = '';
    twchErr(c, '');
    try {
      var r = await sb.from('teacher_chat_messages').insert({
        learner_id: TWCH.learnerId, teacher_id: TWCH.threadTeacher,
        sender: 'teacher', kind: 'text', body: text
      });
      if (r.error) throw r.error;
      twchPaintThread(c);
    } catch (e) {
      if (input) input.value = text;
      twchErr(c, twchTableMissing(e) ? 'Student chats are not enabled yet (database migration pending).'
        : ('Could not send: ' + (e.message || e)));
    }
  }
  if (sendBtn) sendBtn.addEventListener('click', sendText);
  if (input) input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); sendText(); }
  });

  if (micBtn) micBtn.addEventListener('click', function () {
    if (TWREC.mr && TWREC.mr.state === 'recording') { try { TWREC.mr.stop(); } catch (e) {} return; }
    twchRecStart(c);
  });
  var delBtn = c.querySelector('#twch-recdel');
  if (delBtn) delBtn.addEventListener('click', function () { twchRecReset(c); });
  var recSendBtn = c.querySelector('#twch-recsend');
  if (recSendBtn) recSendBtn.addEventListener('click', function () { twchSendVoice(c); });
}

async function twchRecStart(c) {
  twchErr(c, '');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
    twchErr(c, 'Voice recording is not supported in this browser.');
    return;
  }
  var stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) {
    twchErr(c, 'Microphone access was denied — allow the microphone for this site to record a voice message.');
    return;
  }
  var mimes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  var mime = '';
  for (var i = 0; i < mimes.length; i++) {
    try { if (window.MediaRecorder.isTypeSupported(mimes[i])) { mime = mimes[i]; break; } } catch (e) {}
  }
  TWREC.stream = stream;
  TWREC.chunks = [];
  TWREC.mime = mime;
  try { TWREC.mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); }
  catch (e) {
    try { TWREC.mr = new MediaRecorder(stream); TWREC.mime = TWREC.mr.mimeType || ''; }
    catch (e2) { twchRecCleanupStream(); twchErr(c, 'Voice recording is not supported in this browser.'); return; }
  }
  TWREC.mr.ondataavailable = function (ev) { if (ev.data && ev.data.size) TWREC.chunks.push(ev.data); };
  TWREC.mr.onstop = function () { twchRecStopped(c); };
  TWREC.mr.start();
  TWREC.startedAt = Date.now();
  var mic = c.querySelector('#twch-mic');
  if (mic) { mic.textContent = '⏹'; mic.classList.add('twch-rec'); }
  var live = c.querySelector('#twch-live');
  var liveTime = c.querySelector('#twch-livetime');
  if (live) live.hidden = false;
  if (liveTime) liveTime.textContent = '0:00';
  TWREC.timer = setInterval(function () {
    if (liveTime) liveTime.textContent = twchFmtClock((Date.now() - TWREC.startedAt) / 1000);
  }, 250);
}

function twchRecStopped(c) {
  TWREC.secs = Math.max(1, Math.round((Date.now() - TWREC.startedAt) / 1000));
  var type = TWREC.mime || (TWREC.mr && TWREC.mr.mimeType) || 'audio/webm';
  TWREC.blob = new Blob(TWREC.chunks, { type: type });
  TWREC.mime = type;
  twchRecCleanupStream();
  TWREC.mr = null;
  var mic = c.querySelector('#twch-mic');
  if (mic) { mic.textContent = '🎙'; mic.classList.remove('twch-rec'); }
  var live = c.querySelector('#twch-live');
  if (live) live.hidden = true;
  if (TWREC.url) { try { URL.revokeObjectURL(TWREC.url); } catch (e) {} }
  TWREC.url = URL.createObjectURL(TWREC.blob);
  var prev = c.querySelector('#twch-preview');
  if (prev) prev.src = TWREC.url;
  var dur = c.querySelector('#twch-recdur');
  if (dur) dur.textContent = '· ' + twchFmtClock(TWREC.secs);
  var bar = c.querySelector('#twch-recbar');
  if (bar) bar.hidden = false;
}

function twchExtForMime(mime) {
  mime = String(mime || '');
  if (mime.indexOf('mp4') >= 0) return 'm4a';
  if (mime.indexOf('ogg') >= 0) return 'ogg';
  if (mime.indexOf('mpeg') >= 0) return 'mp3';
  if (mime.indexOf('wav') >= 0) return 'wav';
  return 'webm';
}

async function twchSendVoice(c) {
  if (!TWREC.blob) return;
  twchErr(c, '');
  var btn = c.querySelector('#twch-recsend');
  if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
  try {
    var ext = twchExtForMime(TWREC.mime || TWREC.blob.type);
    var path = TWCH.threadTeacher + '/' + TWCH.learnerId + '/' + twchUuid() + '.' + ext;
    var up = await sb.storage.from('teacher-chat').upload(path, TWREC.blob, {
      contentType: TWREC.mime || TWREC.blob.type || 'audio/webm', upsert: false
    });
    if (up.error) throw up.error;
    var pub = sb.storage.from('teacher-chat').getPublicUrl(path);
    var url = pub && pub.data && pub.data.publicUrl;
    if (!url) throw new Error('no public URL for the uploaded voice message');
    var r = await sb.from('teacher_chat_messages').insert({
      learner_id: TWCH.learnerId, teacher_id: TWCH.threadTeacher,
      sender: 'teacher', kind: 'voice', audio_url: url, audio_secs: TWREC.secs
    });
    if (r.error) throw r.error;
    twchRecReset(c);
    twchPaintThread(c);
  } catch (e) {
    twchErr(c, twchTableMissing(e) ? 'Student chats are not enabled yet (database migration pending).'
      : ('Could not send the voice message: ' + (e.message || e)));
  }
  if (btn) { btn.disabled = false; btn.textContent = 'Send voice'; }
}
