/* ================= Teacher Training — 2026-12-28 (Alireza's order) ======
   A complete, self-serve training section inside the teacher panel:
   (1) a step-by-step guide to every part of the panel — profile, students,
   homework, quizzes, live classes, messaging, tracking and pay;
   (2) an interactive layer: live "missions" that tick themselves off from
   the teacher's real data, plus a short quiz at the end of each module.
   Quiz progress is kept in localStorage and mirrored as app_events
   (training_quiz_pass) so the admin can see it. No database changes. */

var TRN_MODULES = [
  { id: 'm1', icon: '👋', title: 'Welcome to Muse English', mins: 3,
    body: [
      '<p>Muse English is a daily English-learning app for Persian speakers (levels A1–C2). Students learn every day with short lessons, podcasts, TV series and quizzes — and they book <b>live classes with real teachers like you</b> for speaking practice and personal feedback.</p>',
      '<p><b>How you fit in:</b></p><ul>' +
      '<li>You get your own <b>teacher panel</b> (this dashboard) and a personal <b>invite link</b>. Students who join through your link are linked to you as <i>your students</i>.</li>' +
      '<li>You teach your linked students, send them homework, message them, and — once you climb the grades — appear in the public class list where any student can book you.</li>' +
      '<li>Classes run on <b>Google Meet</b>. You earn <b>75% of every class price</b>; Muse English keeps 25%.</li>' +
      '<li>Everything in this panel is in English. Your students see the app in Persian.</li></ul>',
      '<p>Finish this training (8 short modules, each with a 3-question quiz) and complete the missions at the top of this page — that is everything you need to start teaching.</p>'],
    quiz: [
      { q: 'Who are Muse English students?', opts: ['Persian speakers learning English, A1–C2', 'English speakers learning Persian', 'Only university students in Iran'], a: 0, why: 'The app teaches English to Persian speakers at every level, in Iran and abroad.' },
      { q: 'What share of each class price do you earn?', opts: ['50%', '75%', '90%'], a: 1, why: 'Teachers earn 75% of the class price; the platform keeps 25%.' },
      { q: 'How do students become "your" students?', opts: ['They pick any teacher inside the app', 'They join through your personal invite link', 'The admin assigns them randomly'], a: 1, why: 'Students who sign up through your invite link are linked to you.' }] },
  { id: 'm2', icon: '🪪', title: 'Your profile & going rate', mins: 4,
    body: [
      '<p>Your profile is what students see before they book you. Complete it in <b>Settings</b> (bottom-left of the panel):</p><ul>' +
      '<li><b>Photo</b> — a clear, friendly, professional photo. Profiles with photos get far more bookings.</li>' +
      '<li><b>Bio</b> — 2–4 sentences: your experience, your specialties, and your teaching style.</li>' +
      '<li><b>Specialties</b> — e.g. Conversation, IELTS, Grammar, Kids.</li></ul>',
      '<p><b>Your own going rate:</b> on the Home page you can enter what <i>you</i> charge for classes elsewhere (in Canadian dollars). Only the Muse English team sees this number — <b>students never see it</b>. The team sets the selling prices shown to students, using your rate as a guide.</p>',
      '<p><b>Grades:</b> every teacher starts at <b>Grade 3</b>. Teach 15 hours in the app → <b>Grade 2</b> (you join the public booking list). 35 hours → <b>Grade 1</b>. 60 hours → <b>Certified</b>, where you can set your own prices. Hours are counted automatically from your completed classes.</p>'],
    quiz: [
      { q: 'Who can see your "own going rate"?', opts: ['Every student', 'Only the Muse English team', 'Other teachers'], a: 1, why: 'Your going rate is team-only information. Students only see the selling prices set by the team.' },
      { q: 'When do you appear in the public class list?', opts: ['Immediately after signing up', 'At Grade 2, after 15 teaching hours', 'Never — classes are private only'], a: 1, why: 'Grade 3 teachers teach their own linked students. The public list opens at Grade 2 (15 hours).' },
      { q: 'What makes students book a teacher more often?', opts: ['A complete profile with a real photo and bio', 'The longest specialty list', 'Messaging students every day'], a: 0, why: 'A clear photo and a warm, concrete bio are the biggest booking drivers.' }] },
  { id: 'm3', icon: '👥', title: 'Getting students', mins: 4,
    body: [
      '<p>Open <b>Invite links</b> in the left menu. You have two personal links:</p><ul>' +
      '<li><b>Sign-up link</b> — anyone who registers through it becomes your student automatically.</li>' +
      '<li><b>Placement-test link</b> — sends people to a short level test first; they are still linked to you.</li></ul>',
      '<p>Share your link where your audience already is: Instagram bio and stories, Telegram, WhatsApp, your existing students. One honest line works best: <i>"Learn English every day in this app — join with my link and I will be your teacher."</i></p>',
      '<p>Your linked students appear under <b>Students</b>. Tap any student to see their level, streak, recent activity and weak spots before you teach them. Students you bring are yours: their homework, messages and bookings stay with you.</p>'],
    quiz: [
      { q: 'A student registers through your placement-test link. Whose student are they?', opts: ['Nobody’s — placement students are shared', 'Yours', 'The admin’s'], a: 1, why: 'Both of your links link the student to you.' },
      { q: 'Where do you find your two invite links?', opts: ['Settings', 'The "Invite links" page', 'In an email from the admin'], a: 1, why: 'The Invite links page holds your sign-up link and your placement-test link.' },
      { q: 'What can you see on a student’s page?', opts: ['Their password', 'Their level, streak, activity and weak spots', 'Their payment card details'], a: 1, why: 'You see learning data only — never passwords or payment details.' }] },
  { id: 'm4', icon: '📝', title: 'Homework & lessons', mins: 5,
    body: [
      '<p>Homework is how your students keep improving between classes. Click <b>New homework</b> (Home page or Homework section) and the wizard walks you through it:</p><ul>' +
      '<li>Choose <b>one student</b> or <b>your whole class</b>.</li>' +
      '<li>Pick a topic — grammar points and lesson material matched to their level.</li>' +
      '<li>Questions are generated from the app’s own content, so they always fit what the student is learning.</li>' +
      '<li>Set the day it should be done. The student sees it in their app inbox and lesson flow.</li></ul>',
      '<p><b>Automatic homework:</b> the app also sends every linked student a grammar assignment every other day, from you. That is the baseline — your own homework adds the personal layer on top (weak spots you noticed in class, topics before an exam).</p>',
      '<p>Follow up in <b>Homework</b>: who finished, who is late, and each student’s answers and score. A short message about their result ("Great work on the past tense homework 👏") doubles completion rates.</p>'],
    quiz: [
      { q: 'How often does the automatic system send homework to your students?', opts: ['Every day', 'Every other day', 'Once a month'], a: 1, why: 'Linked students automatically receive a grammar assignment every other day, sent from you.' },
      { q: 'Who can you send homework to with the wizard?', opts: ['One student or your whole class', 'Only students who booked a class', 'Any user of the app'], a: 0, why: 'The wizard targets a single student or all of your linked students.' },
      { q: 'Where do you check who finished their homework?', opts: ['In the Homework section', 'In Settings', 'You cannot — results are private'], a: 0, why: 'The Homework section lists assignments, completion and scores.' }] },
  { id: 'm5', icon: '🧭', title: 'Quizzes & placement', mins: 4,
    body: [
      '<p>Three kinds of tests run inside Muse English:</p><ul>' +
      '<li><b>Placement test</b> — a short adaptive test that sets a new student’s level (A1–C2). Your placement link (Module 3) sends students here.</li>' +
      '<li><b>Lesson quizzes</b> — every daily lesson and grammar topic ends with a quiz. Results feed the student’s scores automatically.</li>' +
      '<li><b>IELTS Speaking</b> — a speaking assessment page in your panel for exam students.</li></ul>',
      '<p>You do not build quizzes yourself — the app’s question bank covers the curriculum. Your job is to <b>read the results</b>: open a student’s page or the <b>Reports</b> section to see quiz scores, repeated mistakes and weak topics, then aim your homework and class time exactly there.</p>',
      '<p>Rule of thumb: a topic under ~60% needs re-teaching; 60–85% needs practice homework; above 85%, move on.</p>'],
    quiz: [
      { q: 'What does the placement test decide?', opts: ['The student’s level, A1–C2', 'Whether the student can join the app', 'The student’s class price'], a: 0, why: 'Placement sets the starting level so lessons and homework match the student.' },
      { q: 'A student scores 45% on a grammar topic. What should you do?', opts: ['Move on — quizzes do not matter', 'Re-teach the topic, then set practice homework', 'Tell them to retake until lucky'], a: 1, why: 'Under ~60% means the topic was not learned yet: re-teach first, then practise.' },
      { q: 'Where do you see a student’s quiz results and weak spots?', opts: ['Their student page and Reports', 'Only the student can see them', 'In the class booking email'], a: 0, why: 'Student pages and Reports show scores, mistakes and weak topics.' }] },
  { id: 'm6', icon: '🗓', title: 'Live classes', mins: 5,
    body: [
      '<p>Paid 1-to-1 and small-group classes are booked from the <b>Classes</b> page.</p><ul>' +
      '<li><b>Availability:</b> add the weekly hours you can teach in Classes → Availability. Students can only book inside those hours. Keep it honest — bookings are real commitments.</li>' +
      '<li><b>Trial first:</b> most students start with a short, low-price trial session. Treat it as your audition: be early, be warm, end with a clear plan for them.</li>' +
      '<li><b>Google Meet:</b> every session gets a Meet link. Join 2–3 minutes early. Sessions are recorded and transcribed automatically — the recording and transcript are visible to you and the students of that class.</li>' +
      '<li><b>Cancellation:</b> students can cancel free of charge until 48 hours before the class. If <i>you</i> must cancel, do it as early as possible and message the student the same day.</li>' +
      '<li><b>Group classes:</b> small groups of 2–4 students at the same level band (A1–A2, B1–B2, C1–C2). A group starts once at least 2 seats are paid.</li></ul>'],
    quiz: [
      { q: 'When can students book you?', opts: ['Any time, day or night', 'Only inside the availability hours you set', 'Only on weekends'], a: 1, why: 'Bookings follow your availability — set it in Classes and keep it up to date.' },
      { q: 'Until when can a student cancel a class for free?', opts: ['Up to 48 hours before the class', 'Up to 10 minutes before', 'Never — all sales are final'], a: 0, why: 'Free cancellation runs until 48 hours before the session.' },
      { q: 'What happens automatically in every Meet session?', opts: ['The student pays again', 'Recording and transcription start', 'The next class is booked'], a: 1, why: 'Sessions are recorded and transcribed; both stay visible to the class members.' }] },
  { id: 'm7', icon: '💬', title: 'Messaging students', mins: 3,
    body: [
      '<p><b>Student chats</b> is your direct line to your students. You can message <b>one student, a selection, or all of your students at once</b> (text only).</p><ul>' +
      '<li>Reply within a day — speed is the #1 thing students judge a teacher by.</li>' +
      '<li>Keep messages short, warm and useful: feedback on homework, a tip before their class, a nudge when their streak breaks.</li>' +
      '<li>One announcement to everyone is fine ("New group class opens Saturday 🎉"); daily broadcasts are spam — do not.</li>' +
      '<li>Keep conversation inside the app. Never ask students to pay you outside Muse English — classes booked off-platform are not protected for either side, and accounts that move payments off-platform are removed.</li></ul>'],
    quiz: [
      { q: 'Who can you message from Student chats?', opts: ['One, some, or all of your own students', 'Every user of the app', 'Only students with a booking'], a: 0, why: 'Chats cover your linked students — individually, a selection, or all at once.' },
      { q: 'A happy student offers to pay you directly for extra classes. What do you do?', opts: ['Accept — it is simpler', 'Keep the booking inside Muse English', 'Ask the admin first, then accept'], a: 1, why: 'Payments stay on-platform: it protects the student, your earnings record and your account.' },
      { q: 'How fast should you reply to student messages?', opts: ['Within a week', 'Within a day', 'Only during classes'], a: 1, why: 'Replying within a day is the standard students expect.' }] },
  { id: 'm8', icon: '📊', title: 'Tracking progress & getting paid', mins: 4,
    body: [
      '<p><b>Reports</b> and <b>Activity</b> show what your students actually do: lessons finished, quiz scores, streaks, time in the app and weak topics — per student and for your whole class. Skim Activity before each class; two minutes of preparation makes the class feel personal.</p>',
      '<p><b>Your pay:</b></p><ul>' +
      '<li>You earn <b>75%</b> of every class you teach (the platform keeps 25%).</li>' +
      '<li>Your teaching hours count toward your grade automatically (15h → Grade 2, 35h → Grade 1, 60h → Certified).</li>' +
      '<li>Payouts are arranged by the Muse English team — if you have a question about a payment, message the admin through Support in the app.</li></ul>',
      '<p><b>The three rules that keep your account in good standing:</b> show up on time, reply within a day, and keep every booking and payment inside Muse English. That is all. Welcome aboard 🎉</p>'],
    quiz: [
      { q: 'What does the Activity feed show?', opts: ['What your students did and when', 'Other teachers’ earnings', 'The app’s total revenue'], a: 0, why: 'Activity is your students’ learning events — perfect preparation before a class.' },
      { q: 'How are your teaching hours counted toward the next grade?', opts: ['You report them by email', 'Automatically, from completed classes', 'They are not counted'], a: 1, why: 'Completed classes add hours automatically: 15h, 35h and 60h are the grade steps.' },
      { q: 'Who arranges your payout?', opts: ['The student, in cash', 'The Muse English team', 'An outside agency'], a: 1, why: 'Payouts are handled by the team — ask Support any time you have a question.' }] }
];

var TRN_MISSIONS = [
  { id: 'photo', icon: '📸', title: 'Add a profile photo', desc: 'Students book teachers with a real photo far more often.', go: 'settings', goLabel: 'Open Settings',
    check: function (t) { return !!t.photo_url; } },
  { id: 'bio', icon: '✍️', title: 'Write your bio', desc: '2–4 sentences: experience, specialties, style.', go: 'settings', goLabel: 'Open Settings',
    check: function (t) { return !!(t.bio && t.bio.trim().length >= 20); } },
  { id: 'rate', icon: '🏷', title: 'Set your going rate', desc: 'Your own rate in CAD — only the Muse team sees it.', go: 'overview', goLabel: 'Open Home',
    check: async function (t) { try { var r = await sb.from('class_pricing_teacher').select('declared_single_cad').eq('teacher_id', t.id).maybeSingle(); return !!(r.data && r.data.declared_single_cad != null); } catch (e) { return false; } } },
  { id: 'avail', icon: '🗓', title: 'Add your availability', desc: 'The weekly hours students can book you.', go: 'classes', goLabel: 'Open Classes',
    check: async function (t) { try { var r = await sb.from('teacher_availability').select('id').eq('teacher_id', t.id).limit(1); return !!(r.data && r.data.length); } catch (e) { return false; } } },
  { id: 'student', icon: '🔗', title: 'Get your first linked student', desc: 'Share your invite link — sign-ups through it become your students.', go: 'links', goLabel: 'Open Invite links',
    check: async function (t) { try { var r = await sb.from('profiles').select('id').eq('referred_by', t.ref_code).limit(1); return !!(r.data && r.data.length); } catch (e) { return false; } } },
  { id: 'homework', icon: '📝', title: 'Send your first homework', desc: 'Use the New homework wizard — one student or the whole class.', go: 'new-homework', goLabel: 'New homework',
    check: async function (t) { try { var r = await sb.from('assignments').select('id').eq('teacher_id', t.id).limit(1); return !!(r.data && r.data.length); } catch (e) { return false; } } },
  { id: 'message', icon: '💬', title: 'Open a student chat', desc: 'Say hello to a student from Student chats.', go: 'chats', goLabel: 'Open Student chats',
    check: async function (t) { try { var r = await sb.from('teacher_chat_messages').select('id').eq('teacher_id', t.id).limit(1); return !!(r.data && r.data.length); } catch (e) { return false; } } },
  { id: 'graduate', icon: '🎓', title: 'Pass all 8 training quizzes', desc: 'One short quiz at the end of each module below.', go: null, goLabel: '',
    check: function (t, st) { return TRN_MODULES.every(function (m) { return st.quiz[m.id] != null; }); } }
];

/* ---------------- state (localStorage + app_events mirror) ---------------- */
var TRN = { quiz: {} };
function trnKey() { return 'muse_trn_v1_' + ((state.user && state.user.id) || 'anon'); }
function trnLoadLocal() { try { TRN = JSON.parse(localStorage.getItem(trnKey()) || '{"quiz":{}}'); if (!TRN.quiz) TRN.quiz = {}; } catch (e) { TRN = { quiz: {} }; } }
function trnSaveLocal() { try { localStorage.setItem(trnKey(), JSON.stringify(TRN)); } catch (e) {} }
async function trnLoadEvents() {
  try {
    var r = await sb.from('app_events').select('event,meta').eq('user_id', state.user.id).eq('event', 'training_quiz_pass').limit(50);
    if (!r.error && r.data) r.data.forEach(function (e) { if (e.meta && e.meta.module && TRN.quiz[e.meta.module] == null) TRN.quiz[e.meta.module] = (e.meta.score != null ? e.meta.score : 0); });
  } catch (e) {}
}
function trnInjectCss() {
  if (document.getElementById('trn-css')) return;
  var st = document.createElement('style'); st.id = 'trn-css';
  st.textContent = [
    '.trn-prog{height:10px;background:#EFE8DA;border-radius:99px;overflow:hidden}.trn-prog i{display:block;height:100%;background:linear-gradient(90deg,#FF9F2E,#F9610D);border-radius:99px;transition:width .4s}',
    '.trn-mis{display:flex;gap:.8rem;align-items:flex-start;padding:.65rem .2rem;border-bottom:1px solid #F3EDE0}.trn-mis:last-child{border-bottom:0}',
    '.trn-mis-ck{flex:none;width:26px;height:26px;border-radius:50%;border:2px solid #D9CFBB;color:transparent;display:flex;align-items:center;justify-content:center;font-weight:900;margin-top:.1rem}',
    '.trn-mis.done .trn-mis-ck{background:#58B368;border-color:#58B368;color:#fff}',
    '.trn-mis-main{flex:1;min-width:0}.trn-mis-main b{display:block}.trn-mis-main small{color:#8A8FA0}',
    '.trn-mis.done .trn-mis-main b{color:#2E7D32}',
    '.trn-mod-head{display:flex;gap:.8rem;align-items:center;cursor:pointer;background:none;border:0;font:inherit;text-align:left;width:100%;padding:0;color:inherit}',
    '.trn-mod-ico{font-size:1.6rem}.trn-mod-head h3{margin:0;font-size:1.08rem}.trn-mod-head small{color:#8A8FA0}',
    '.trn-mod-body{margin-top:.8rem}.trn-mod-body ul{margin:.3rem 0 .6rem;padding-left:1.2rem}.trn-mod-body li{margin:.25rem 0}',
    '.trn-quiz{border-top:1px dashed #E7DCC4;margin-top:1rem;padding-top:.9rem}',
    '.trn-q{margin-bottom:.9rem}.trn-q p{font-weight:700;margin:0 0 .45rem}',
    '.trn-opt{display:block;width:100%;text-align:left;background:#FBF7F0;border:1.5px solid #EFE4D2;border-radius:12px;padding:.55rem .8rem;margin:.35rem 0;font:inherit;cursor:pointer;color:inherit}',
    '.trn-opt:hover{border-color:#F5B26B}.trn-opt.right{background:#E4F5DB;border-color:#58B368}.trn-opt.wrong{background:#FDE8E8;border-color:#E05252}',
    '.trn-opt:disabled{cursor:default;opacity:.92}',
    '.trn-why{font-size:.86rem;color:#5B6478;margin:.3rem 0 0}.trn-pass{font-weight:800;color:#2E7D32}'
  ].join('');
  document.head.appendChild(st);
}

function trnProgress() {
  var passed = TRN_MODULES.filter(function (m) { return TRN.quiz[m.id] != null; }).length;
  return { passed: passed, total: TRN_MODULES.length };
}
function trnQuizHTML(m) {
  var done = TRN.quiz[m.id] != null;
  var h = '<div class="trn-quiz" data-trnq="' + m.id + '"><b>✅ Check yourself</b>' +
    (done ? ' <span class="trn-pass">— passed (' + TRN.quiz[m.id] + '/' + m.quiz.length + ')</span>' : '') +
    m.quiz.map(function (q, qi) {
      return '<div class="trn-q" data-q="' + qi + '"><p>' + (qi + 1) + '. ' + esc(q.q) + '</p>' +
        q.opts.map(function (o, oi) { return '<button class="trn-opt" data-trn-opt="' + m.id + ':' + qi + ':' + oi + '">' + esc(o) + '</button>'; }).join('') +
        '<p class="trn-why" hidden></p></div>';
    }).join('') + '</div>';
  return h;
}
function trnModuleHTML(m, open) {
  var done = TRN.quiz[m.id] != null;
  return '<div class="th-card trn-mod" id="trn-mod-' + m.id + '">' +
    '<button class="trn-mod-head" data-trn-toggle="' + m.id + '"><span class="trn-mod-ico">' + m.icon + '</span>' +
    '<span style="flex:1"><h3>' + esc(m.title) + '</h3><small>' + m.mins + ' min read · 3 questions</small></span>' +
    (done ? '<span class="th-chip th-chip-green">✓ Passed</span>' : '<span class="th-chip">Not done</span>') +
    '<span>' + (open ? '▾' : '▸') + '</span></button>' +
    (open ? '<div class="trn-mod-body">' + m.body.join('') + trnQuizHTML(m) + '</div>' : '') + '</div>';
}

async function trnPage(c) {
  trnInjectCss(); trnLoadLocal();
  var t = twEffTeacher();
  c.innerHTML = thHead('Teacher Training 🎯', 'Everything you need to teach on Muse English — a complete guide, hands-on missions, and a short quiz in every module.') +
    '<div id="trn-top"><div class="th-card">' + thLoading() + '</div></div><div id="trn-mods"></div>';
  if (!t) { document.getElementById('trn-top').innerHTML = '<div class="th-card">' + thEmpty('⚠️', 'Teacher account not found', 'This page needs an approved teacher account.') + '</div>'; return; }
  var full = t;
  try { var fr = await sb.from('teachers').select('*').eq('id', t.id).maybeSingle(); if (!fr.error && fr.data) full = fr.data; } catch (e) {}
  await trnLoadEvents(); trnSaveLocal();
  /* missions */
  var misState = [];
  for (var i = 0; i < TRN_MISSIONS.length; i++) {
    var ms = TRN_MISSIONS[i], ok = false;
    try { ok = !!(await ms.check(full, TRN)); } catch (e) {}
    misState.push(ok);
  }
  var misDone = misState.filter(Boolean).length, qp = trnProgress();
  var totalUnits = TRN_MISSIONS.length + TRN_MODULES.length, doneUnits = misDone + qp.passed;
  var pct = Math.round(100 * doneUnits / totalUnits);
  var misHTML = TRN_MISSIONS.map(function (ms, ix) {
    return '<div class="trn-mis' + (misState[ix] ? ' done' : '') + '"><span class="trn-mis-ck">✓</span>' +
      '<span class="trn-mis-main"><b>' + ms.icon + ' ' + esc(ms.title) + '</b><small>' + esc(ms.desc) + '</small></span>' +
      (misState[ix] ? '<span class="th-chip th-chip-green">Done</span>'
        : (ms.go ? '<button class="th-mini" data-trngo="' + ms.go + '">' + esc(ms.goLabel) + ' →</button>' : '<span class="th-chip">Below ↓</span>')) + '</div>';
  }).join('');
  document.getElementById('trn-top').innerHTML =
    '<div class="th-card"><div class="th-card-h"><h2>Your progress</h2><small>' + doneUnits + ' of ' + totalUnits + ' steps</small></div>' +
    '<div class="trn-prog"><i style="width:' + pct + '%"></i></div>' +
    '<p style="margin:.6rem 0 0">' + (pct === 100 ? '🎉 <b>Training complete!</b> You are ready to teach.' : 'Missions: <b>' + misDone + '/' + TRN_MISSIONS.length + '</b> · Quizzes: <b>' + qp.passed + '/' + qp.total + '</b> — missions tick themselves off as you do them, then pass each module’s quiz.') + '</p></div>' +
    '<div class="th-card"><div class="th-card-h"><h2>🚀 First-week missions</h2><small>checked from your real account</small></div>' + misHTML + '</div>';
  var openId = TRN_MODULES.filter(function (m) { return TRN.quiz[m.id] == null; }).length ? TRN_MODULES.filter(function (m) { return TRN.quiz[m.id] == null; })[0].id : TRN_MODULES[0].id;
  document.getElementById('trn-mods').innerHTML = TRN_MODULES.map(function (m) { return trnModuleHTML(m, m.id === openId); }).join('');
  trnWire(c);
}

function trnWire(c) {
  c.querySelectorAll('[data-trngo]').forEach(function (b) {
    b.addEventListener('click', function () { twShowSection(b.getAttribute('data-trngo')); });
  });
  c.querySelectorAll('[data-trn-toggle]').forEach(function (b) {
    b.addEventListener('click', function () {
      var id = b.getAttribute('data-trn-toggle');
      var host = document.getElementById('trn-mods');
      host.innerHTML = TRN_MODULES.map(function (m) { return trnModuleHTML(m, m.id === id); }).join('');
      trnWire(c);
      var el = document.getElementById('trn-mod-' + id); if (el) el.scrollIntoView({ block: 'start' });
    });
  });
  c.querySelectorAll('[data-trn-opt]').forEach(function (b) {
    b.addEventListener('click', function () {
      var parts = b.getAttribute('data-trn-opt').split(':');
      var m = TRN_MODULES.filter(function (x) { return x.id === parts[0]; })[0];
      var qi = +parts[1], oi = +parts[2], q = m.quiz[qi];
      var qEl = b.closest('.trn-q');
      qEl.querySelectorAll('.trn-opt').forEach(function (o, ix) {
        o.disabled = true;
        if (ix === q.a) o.classList.add('right');
        else if (o === b) o.classList.add('wrong');
      });
      var why = qEl.querySelector('.trn-why');
      why.hidden = false;
      why.innerHTML = (oi === q.a ? '✅ ' : '❌ ') + esc(q.why);
      qEl.setAttribute('data-answered', oi === q.a ? '1' : '0');
      var quizEl = b.closest('.trn-quiz');
      var qs = quizEl.querySelectorAll('.trn-q');
      if ([].every.call(qs, function (x) { return x.hasAttribute('data-answered'); })) {
        var score = [].reduce.call(qs, function (s, x) { return s + (+x.getAttribute('data-answered')); }, 0);
        if (score >= 2) {
          var firstPass = TRN.quiz[m.id] == null;
          TRN.quiz[m.id] = Math.max(TRN.quiz[m.id] || 0, score); trnSaveLocal();
          if (firstPass) { try { trackEvent('training_quiz_pass', { module: m.id, score: score }); } catch (e) {} }
          var host = document.getElementById('tw-content');
          if (host) trnPage(host);
        } else if (TRN.quiz[m.id] == null) {
          why.innerHTML += ' <b>You need at least 2 of 3 — re-read the module, then tap the module title to try again.</b>';
        }
      }
    });
  });
}

if (typeof TH_PAGES !== 'undefined') { TH_PAGES.training = trnPage; }
if (typeof TH_NAV_OF !== 'undefined') { TH_NAV_OF.training = 'training'; }
