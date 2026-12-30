/* Home painted with an empty lesson list (the entry batch failed, see
   loadLessons): try ONE background reload per 20s and repaint in place
   when it lands, instead of stranding the user on the empty card. */
let _lessonsReloadAt = 0;
function maybeReloadLessons(v) {
  if (!state.user || state.user.demo || !state.user.level) return;
  const now = Date.now();
  if (now - _lessonsReloadAt < 20000) return;
  _lessonsReloadAt = now;
  const level = normalizeLevel(state.user.level) || 'b2';
  loadLessons(level).then(function (ls) {
    if (!ls.length) return;
    state.lessons = ls;
    state.lesson = ls[0];
    if (state.view === 'home' && !state.quiz) { paintHome(v, lsGet('mistakes'), lsGet('scores')); refreshQuests(); }
  }).catch(function () {});
}

/* Simple Home for A1/A2 (2026-12-05, Alireza's call): beginners get
   "today only" — lesson, quests, scenarios, today's-words review — and
   the whole catalog (IELTS, word bank/map, tricky bits, due counters,
   libraries) moves into a collapsed «More» block at the bottom of Home
   instead of shouting from the first screen. B1+ keep the full Home. */
function homeSimpleMode() {
  const lv = normalizeLevel(state.user && state.user.level);
  return lv === 'a1' || lv === 'a2';
}
function todayWordsCardHTML(today) {
  if (!today || today.review) return '';
  const n = (today.words || []).length;
  if (!n) return '';
  return '<a class="hwc hm-today-words" href="#/lesson/' + esc(today.date) + '/words">' +
    '<span class="hwc-ico" aria-hidden="true">📖</span>' +
    '<span class="hwc-txt"><b>Review today\u2019s words</b>' +
    '<span>' + n + ' words · from today\u2019s lesson</span></span>' +
    '<span class="hwc-go" aria-hidden="true">›</span></a>';
}
function homeMoreOpenHTML() {
  return '<button class="hm-more-btn" id="home-more-btn" aria-expanded="false">More <span class="hm-more-arrow">⌄</span></button>' +
    '<div id="home-more" hidden>';
}
function wireHomeMore() {
  const mb = document.getElementById('home-more-btn');
  if (!mb) return;
  mb.addEventListener('click', function () {
    const box = document.getElementById('home-more');
    if (!box) return;
    const open = box.hidden;
    box.hidden = !open;
    mb.setAttribute('aria-expanded', String(open));
    mb.firstChild.textContent = open ? 'Less ' : 'More ';
  });
}

/* ---------------- Mobile Home v2 (2026-10-19 redesign) ---------------- */
function paintHome(v, mistakes, attempts) {
  if (isDesktop()) { paintHomeDesktop(v, mistakes, attempts); return; }
  const lessons = state.lessons;
  const today = lessons[0] || null;
  if (!today) maybeReloadLessons(v);

  let html = '';

  // 0b — Streak banner (mockup v5): mascot artwork bg, painted with local
  // data first, then refreshed with cloud state by refreshHomeStreak().
  // Mobile (2026-12-05, Alireza): streak + word counter merged into ONE
  // compact box so the scenario cards and Today's Lesson sit higher.
  if (typeof isDesktop === 'function' && isDesktop()) {
    html += '<div id="home-streak-wrap">' + streakBannerHTML(getStreakLocal()) + '</div>';
    html += installBannerHTML();
    html += wordCounterHTML();
  } else {
    html += '<div class="hm-topbox"><div id="home-streak-wrap">' + streakRowCompactHTML(getStreakLocal()) + '</div>' +
      '<div class="hm-top-div"></div>' + wordCounterHTML(true) + '</div>';
    html += installBannerHTML();
  }

  // Daily-review card at the TOP of Home (Alireza, 2026-12-17): bookmarked
  // words due for review must show on the first screen, above today's
  // lesson — and outside «More» for simple mode. Filled by paintReviewDue().
  html += '<div id="home-review-wrap"></div>';

  // 0b1 — Today's lesson + Daily quests FIRST, right under the streak
  // (2026-11-09, Alireza's order: new users must get the point of the app
  // immediately — lesson first, then the quests that send them into it).
  // 1 — Today's lesson (mockup v5 lesson card with illustrated hero)
  if (!today) {
    html += '<div class="empty">No lessons published yet — check back tomorrow.</div>';
  } else {
    html += lessonBannerHTML(today);
  }

  // Daily quests (painted with local progress)
  html += '<div id="home-quests-wrap"></div>';

  // 1b — Previous lessons (days before today) → archive page
  html += prevLessonsHTML(lessons);

  // 1c — All scenario tracks live here, under the lesson (2026-12-05)
  html += scenarioCardsHTML();
  html += teacherClassCardHTML();   /* class marketplace card: src/app/28-teachers.js */

  // 0b2 — Grammar guides banner (smart: explore / continue / completed)
  const simple = homeSimpleMode();
  const catalogHTML =
    '<div id="home-library-wrap">' + libraryBannersHTML() + '</div>' + /* podcast & shadowing library: 18c-library.js, Claude */
    '<div id="home-tricky-wrap"></div><div id="home-cards-wrap"></div>' +
    '<div id="home-ielts-wrap"></div>' +
    '<div id="home-vocab-wrap"></div>' +
    '<div id="home-words-wrap"></div>' +
    '<div id="home-sentence-wrap"></div>';
  if (!simple) html += catalogHTML;
  html += '<div id="home-grammar-wrap"></div><div id="home-idioms-wrap"></div>';

  // 0c — Homework from teacher (filled async; empty when none pending)
  html += '<div id="home-hw-wrap"></div>';

  // 2 — Review (mistakes) — 2026-10-20 mockup redesign (hml-*)
  const todayMistakes = today ? mistakes.filter(function (x) { return x.date === today.date; }) : [];
  let reviewHTML = '<div class="hml-head"><h2>Review</h2>' +
    (mistakes.length ? '<a class="hml-viewall" href="#/review">View all ›</a>' : '') + '</div>';
  if (!mistakes.length) {
    reviewHTML += '<div class="card plain"><p class="muted" style="margin:0">Nothing to review yet — wrong answers will appear here so you can practice them again.</p></div>';
  } else {
    const reviewAction = todayMistakes.length
      ? 'data-action="review-today" data-date="' + esc(today.date) + '"'
      : 'data-action="practice-again"';
    reviewHTML += '<button class="hml-rev" ' + reviewAction + ' aria-label="Review your mistakes">' +
      '<img class="hml-rev-flame" src="/media/home/mascot-read-book.png" alt="" loading="lazy">' +
      '<span class="hml-rev-main">' +
        '<span class="hml-rev-num"><b>' + mistakes.length + '</b>to review</span>' +
        '<span class="hml-rev-sub">Practice your mistakes and get even better!</span>' +
        '<span class="hml-rev-btn">Review mistakes ›</span>' +
      '</span>' +
      '<img class="hml-rev-check" src="/media/home/ico-checkcard.png" alt="" loading="lazy">' +
    '</button>';
  }
  if (simple) {
    /* Beginners see a small, finishable review: today's words only. The
       full mistakes banner waits under «More». */
    html += '<div class="hml-head"><h2>Review</h2></div>' + (todayWordsCardHTML(today) ||
      '<div class="card plain"><p class="muted" style="margin:0">Nothing to review yet — finish today\u2019s lesson first.</p></div>');
  } else {
    html += reviewHTML;
  }

  // 3 — Progress — 2026-10-20 mockup redesign (hml-*)
  var xpTotal = 0;
  try { xpTotal = state.myPoints || 0; } catch (e) {}
  var streakNow = 0;
  try { streakNow = (getStreakLocal() || {}).current_streak || 0; } catch (e) {}
  var activeDays = 0;
  try { activeDays = Object.keys(getStreakDayDates() || {}).length; } catch (e) {}
  var statCell = function (ico, num, lbl) {
    return '<div class="hml-stat"><div class="hml-stat-ico" aria-hidden="true">' + ico + '</div>' +
      '<div class="hml-stat-num">' + num + '</div><div class="hml-stat-lbl">' + lbl + '</div></div>';
  };
  html += '<div class="hml-head"><h2>Progress</h2>' +
    '<a class="hml-viewall" href="#/scores">View all ›</a></div>';
  html += '<a class="hml-prog-link" href="#/scores" aria-label="View your progress"><div class="hml-prog">' +
    '<div class="hml-prog-top">' +
      '<img class="hml-prog-flame" src="/media/home/mascot-run.png" alt="" loading="lazy">' +
      '<span class="hml-prog-txt"><b>Great progress!</b><span>Keep going, you\u2019re on a roll!</span></span>' +
      '<img class="hml-prog-star" src="/media/home/ico-star.png" alt="" loading="lazy">' +
    '</div>' +
    '<div class="hml-stats">' +
      statCell('⭐', Number(xpTotal).toLocaleString('en-US'), 'Total XP') +
      statCell('🔥', streakNow, 'Day streak') +
      statCell('📖', attempts.length, 'Lessons done') +
      statCell('🗓️', activeDays, 'Active days') +
    '</div>' +
  '</div></a>';

  // 4 — Notifications: only after meaningful engagement (first quiz done), never automatic
  if (pushReady() && !state.user.demo && !pushSubscribed() && hasAnyQuizDone()) {
    html += '<div class="card plain"><b>🔔 Lesson notifications</b>' +
      '<p class="muted">You’re on a roll — get a daily reminder for your lesson and your word review.</p>' +
      '<p class="muted" id="push-status" role="status"></p>' +
      '<button class="btn btn-sm" data-action="enable-push">Enable notifications</button></div>';
  }

  // Simple mode: the catalog + the full mistakes banner live under «More».
  if (simple) html += homeMoreOpenHTML() + catalogHTML + reviewHTML + '</div>';

  // 5 — Support banner (very bottom of Home, Alireza's order 2026-11-10)
  html += supportBannerHTML();

  v.innerHTML = html;
  wireHomeMore();
  paintReviewDue(); paintGrammarBanner(); if (typeof paintIdiomsBanner === 'function') paintIdiomsBanner(); paintIeltsBanner(); paintTrickyDue(); paintHomeCards(); kvPullAll(); paintSupportBadges();
  paintVocabBanner();
  paintWordsBanner();
  paintSentenceBanner();
}

function attemptCardHTML(a, i) {
  const pct = a.total ? Math.round((a.score / a.total) * 100) : 0;
  const kindLabel = (a.kind === 'grammar' || a.kind === 'grammar_topic') ? 'Grammar quiz'
    : a.kind === 'grammar_test' ? 'Grammar check-up'
    : a.kind === 'mistakes' ? 'Review session' : 'Word quiz';
  return '' +
  '<div class="card plain att-card"><div class="attempt-card" data-action="att-toggle" data-i="' + i + '" role="button" tabindex="0" aria-label="Show details">' +
    '<div class="attempt-info">' +
      '<div class="attempt-theme">' + esc(a.theme || 'Lesson') + '</div>' +
      '<div class="attempt-meta">' + esc(kindLabel) + ' · ' + esc(a.date || '') + ' · ' + esc(fmtDateTime(a.ts)) + '</div>' +
    '</div>' +
    '<div class="percent-wrap"><div class="percent-num">' + a.score + '/' + a.total + '</div>' +
    '<div class="progress"><div style="width:' + pct + '%"></div></div></div>' +
    '<span class="att-arrow">›</span>' +
  '</div><div class="att-detail" id="att-detail-' + i + '" hidden></div></div>';
}

/* Attempt detail (Alireza 2026-11-02): tap a Progress history row and it
   expands — score context, how often this quiz was taken + best score,
   a deep link back to the lesson/topic, and the questions missed that
   day (joined from the mistakes list by date + kind; mistakes answered
   correctly later are already gone from that list). */
async function renderAttemptSnap(host, snap) {
  let still = {};
  try {
    if (!state._mistakesCache) state._mistakesCache = await getMistakes();
    (state._mistakesCache || []).forEach(function (m) { still[m.question] = 1; });
  } catch (e) {}
  host.innerHTML = '<div class="att-d-line">❌ <b>Missed in this attempt (' + snap.length + ')</b></div>' +
    snap.map(function (s) {
      const fixed = !still[s.q];
      return '<div class="att-miss"><div class="mistake-q">' + esc(s.q) + '</div>' +
        (s.acc
          ? '<div class="mistake-a">✅ ' + esc(s.acc[0] || '') + '</div>' +
            '<div class="mistake-was">You wrote: ' + esc(s.p) + '</div>'
          : '<div class="mistake-a">✅ ' + esc((s.o || [])[s.a] || '') + '</div>' +
            (typeof s.p === 'number' && s.p !== s.a
              ? '<div class="mistake-was">You chose: ' + esc((s.o || [])[s.p] || '') + '</div>' : '')) +
        (fixed ? '<div class="att-fixed">✓ Fixed since</div>' : '') + '</div>';
    }).join('');
}
function attDateStr(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}
function toggleAttemptDetail(i) {
  const box = document.getElementById('att-detail-' + i);
  const arr = state._progAttempts || [];
  const a = arr[i];
  if (!box || !a) return;
  if (!box.hidden) { box.hidden = true; return; }
  box.hidden = false;
  if (!box.dataset.built) {
    box.dataset.built = '1';
    box.innerHTML = attemptDetailHTML(a, arr);
    fillAttemptMissed(a, box.querySelector('.att-missed'));
  }
}
function attemptDetailHTML(a, all) {
  const pct = a.total ? Math.round((a.score / a.total) * 100) : 0;
  const same = all.filter(function (x) { return x.theme === a.theme && x.kind === a.kind; })
    .slice().sort(function (x, y) { return x.ts - y.ts; });
  let h = '<div class="att-d-head"><b>' + a.score + '/' + a.total + '</b><span>' + pct + '% · ' +
    esc(fmtDateTime(a.ts)) + (a.level ? ' · ' + esc(String(a.level).toUpperCase()) : '') + '</span></div>';
  if (same.length > 1) {
    const best = same.reduce(function (m, x) { return Math.max(m, x.total ? x.score / x.total : 0); }, 0);
    h += '<div class="att-d-line">🔁 Taken ' + same.length + ' times · best ' + Math.round(best * 100) + '%</div>' +
      '<div class="att-d-chips">' + same.map(function (x) {
        return '<span class="att-chip">' + esc((x.date || '').slice(5)) + ' · ' + x.score + '/' + x.total + '</span>';
      }).join('') + '</div>';
  }
  h += attemptActionHTML(a);
  h += '<div class="att-missed"><p class="muted" style="margin:0">Loading missed questions…</p></div>';
  return h;
}
function attemptActionHTML(a) {
  let btns = '';
  if (a.kind === 'grammar_test') {
    btns = '<a class="btn btn-sm" href="#/grammar-test/report">📊 Full report</a>' +
      '<a class="btn btn-sm btn-primary" href="#/grammar-test">Retake</a>';
  } else if ((a.kind === 'grammar' || a.kind === 'grammar_topic') && /^[a-z0-9-]+$/.test(a.theme || '')) {
    btns = '<a class="btn btn-sm btn-primary" href="#/grammar/' + esc(a.theme) + '">📖 Open this topic</a>';
  } else if (a.kind === 'mistakes') {
    btns = '<a class="btn btn-sm btn-primary" href="#/review/mistakes">🔁 Go to mistakes</a>';
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(a.date || '')) {
    btns = '<a class="btn btn-sm btn-primary" href="#/lesson/' + esc(a.date) + '">📚 Open that lesson</a>';
  }
  return btns ? '<div class="att-d-btns">' + btns + '</div>' : '';
}
async function fillAttemptMissed(a, host) {
  if (!host) return;
  /* Permanent snapshot first (saved with the attempt itself, 2026-11-02):
     survives the mistakes being fixed later. Older attempts fall back to
     the day-join against the live mistakes list below. */
  const snap = (a.missed && a.missed.length) ? a.missed : getAttemptMissedLocal(a);
  if (snap) { renderAttemptSnap(host, snap); return; }
  const mk = (a.kind === 'grammar' || a.kind === 'grammar_topic' || a.kind === 'grammar_test') ? 'grammar'
    : (a.kind === 'mistakes' ? null : 'word');
  if (!mk) {
    host.innerHTML = '<p class="muted" style="margin:0">This was a practice session built from your mistakes list.</p>';
    return;
  }
  try {
    if (!state._mistakesCache) state._mistakesCache = await getMistakes();
    const dates = {};
    if (a.date) dates[a.date] = 1;
    dates[attDateStr(a.ts)] = 1;
    const seenQ = {}, missed = [];
    (state._mistakesCache || []).forEach(function (m) {
      if (m.kind === mk && dates[m.date] && !seenQ[m.question]) { seenQ[m.question] = 1; missed.push(m); }
    });
    if (!missed.length) {
      host.innerHTML = '<p class="muted" style="margin:0">No missed questions from that day are still on your list 🎉<br>' +
        '<span style="font-size:0.8rem">Mistakes you later answered correctly are removed automatically.</span></p>';
      return;
    }
    host.innerHTML = '<div class="att-d-line">❌ <b>Missed that day (' + missed.length + ')</b></div>' +
      missed.slice(0, 8).map(function (m) {
        return '<div class="att-miss"><div class="mistake-q">' + esc(m.question) + '</div>' +
          '<div class="mistake-a">✅ ' + esc(m.options[m.answer] || '') + '</div>' +
          (typeof m.picked === 'number' && m.picked !== m.answer
            ? '<div class="mistake-was">You chose: ' + esc(m.options[m.picked] || '') + '</div>' : '') + '</div>';
      }).join('') +
      (missed.length > 8 ? '<p class="muted" style="margin:0.3rem 0 0">…and ' + (missed.length - 8) + ' more in Review → Mistakes.</p>' : '');
  } catch (e) { host.innerHTML = ''; }
}

/* ---------------- desktop home (mockup v6, >=1024px) ---------------- */
function isDesktop() {
  try { return window.matchMedia('(min-width:1024px)').matches; } catch (e) { return false; }
}
function dhTitleCase(s) {
  return String(s || '').replace(/\w\S*/g, function (w) { return w.charAt(0).toUpperCase() + w.slice(1); });
}
/* "Welcome back!" replaces the brand mark in the app header on desktop home. */
function paintWelcomeHeader() {
  try {
    const hdr = document.querySelector('#app-header .header-inner');
    if (!hdr) return;
    let w = hdr.querySelector('.welcome-block');
    const showIt = state.view === 'home' && !!state.user && isDesktop();
    if (showIt) {
      if (!w) {
        w = document.createElement('div');
        w.className = 'welcome-block';
        w.innerHTML = '<h1>Welcome back!</h1><p>Keep going! A little English every day makes a big difference. 🧡</p>';
        hdr.insertBefore(w, hdr.firstChild);
      }
    } else if (w) { w.remove(); }
  } catch (e) {}
}
/* Re-render home when the viewport crosses the desktop breakpoint. */
var _rsT = null, _wasDesktop = null;
window.addEventListener('resize', function () {
  clearTimeout(_rsT);
  _rsT = setTimeout(function () {
    const d = isDesktop();
    if (_wasDesktop === null) { _wasDesktop = d; return; }
    if (d !== _wasDesktop) {
      _wasDesktop = d;
      if (state.view === 'home' && !state.quiz) {
        paintWelcomeHeader();
        renderHome(document.getElementById('view'));
      }
    }
  }, 300);
});

function dhQuestRowHTML(q) {
  const p = Math.min(q.progress(), q.target);
  const done = p >= q.target;
  const pct = q.target ? Math.round((p / q.target) * 100) : 0;
  const progTxt = q.unit === 'steps'
    ? p + ' / ' + q.target + ' steps'
    : (q.unit === 'XP' ? p + ' / ' + q.target + ' XP' : (done ? 'Done! Great job!' : 'Not done'));
  return '<div class="dh-qrow' + (done ? ' is-done' : '') + '">' +
    '<a class="dh-qmain" href="' + (q.link || '#/home') + '">' +
    '<span class="dh-qico" aria-hidden="true">' + q.icon + '</span>' +
    '<span class="dh-qbody"><span class="dh-qtitle">' + ((typeof _faOn !== 'undefined' && _faOn && q.titleFa) ? q.titleFa : q.title) + '</span>' +
    '<span class="dh-qbar" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><span style="width:' + pct + '%"></span></span>' +
    '<span class="dh-qprog">' + progTxt + '</span></span>' +
    (done ? '<span class="dh-qgo is-check" aria-hidden="true">✓</span>' : '<span class="dh-qgo" aria-hidden="true">›</span>') +
    '</a><span class="dh-xp">XP +' + q.xp + '</span></div>';
}
function dhQuestsHTML() {
  const qs = questDefs();
  return '<section class="dh-card dh-quests"' + (_faOn ? '' : ' dir=\'ltr\' lang=\'en\'') + ' aria-label="Daily quests">' +
    '<div class="dh-card-head"><span class="dh-hico" aria-hidden="true">🎯</span>' +
    '<div class="dh-htitles"><h2>Daily Quests</h2><p>Complete quests, earn XP, level up!</p></div>' +
    '<a class="dh-link" href="#/scores">View all <span aria-hidden="true">›</span></a></div>' +
    '<div class="dh-qrows">' + qs.map(dhQuestRowHTML).join('') + '</div></section>';
}
function dhLessonHTML(m) {
  if (!m) return '<section class="dh-card"><div class="empty">No lessons published yet — check back tomorrow.</div></section>';
  const cover = lessonCover(m);
  const wc = lessonWordCount(m);
  const lvl = (normalizeLevel(m.level) || 'b2').toUpperCase();
  const theme = dhTitleCase(m.theme || 'Lesson');
  const done = dayDoneCount(m.date);
  const tab = nextStep(m.date) || 'words';
  const cta = done >= HOME_STEP_ORDER.length ? 'Review Lesson' : (done > 0 ? 'Continue Lesson' : 'Start Lesson');
  return '<section class="dh-card dh-lesson" aria-label="Today\u2019s lesson">' +
    '<div class="dh-card-head"><span class="dh-hico" aria-hidden="true">📖</span>' +
    '<div class="dh-htitles"><h2>Today\u2019s Lesson</h2></div>' +
    '<button class="dh-link" data-action="today-cta" data-date="' + esc(m.date) + '" data-tab="' + tab + '">Continue <span aria-hidden="true">›</span></button></div>' +
    '<div class="dh-lesson-body">' +
    (cover ? '<span class="dh-photo-wrap"><img class="dh-lesson-photo" src="' + esc(cover) + '" alt="" loading="lazy"><span class="dh-photo-play" aria-hidden="true">▶</span></span>' : '') +
    '<div class="dh-lesson-info"><div class="dh-lesson-meta">' + esc(lvl) + ' · ' + wc + ' words</div>' +
    '<div class="dh-lesson-theme">' + esc(theme) + '</div>' +
    '<p class="dh-lesson-desc">Learn ' + wc + ' new words with pronunciation, podcast, shadowing and grammar.</p></div></div>' +
    '<div class="dh-lesson-foot">' +
    '<button class="dh-start" data-action="today-cta" data-date="' + esc(m.date) + '" data-tab="' + tab + '"><span aria-hidden="true">▶</span> ' + cta + '</button>' +
    '<span class="dh-min">🕐 5 min</span></div></section>';
}
function dhMistakesHTML(mistakes) {
  const n = mistakes.length;
  const body = n
    ? '<div class="dh-mist-body"><span class="dh-mist-ico" aria-hidden="true">📄<b>✕</b></span>' +
      '<div class="dh-mist-txt"><b>' + n + ' mistake' + (n === 1 ? '' : 's') + ' to review</b><span>Practice these to get stronger!</span></div>' +
      '<a class="dh-review-btn" href="#/review">Review Now <span aria-hidden="true">›</span></a></div>'
    : '<p class="muted" style="margin:0.5rem 0 0">Nothing to review yet — wrong answers will appear here so you can practice them again.</p>';
  return '<section class="dh-card dh-mistakes" aria-label="Review your mistakes">' +
    '<div class="dh-card-head"><span class="dh-hico" aria-hidden="true">🔄</span>' +
    '<div class="dh-htitles"><h2>Review Your Mistakes</h2></div>' +
    (n ? '<a class="dh-link" href="#/review">See all <span aria-hidden="true">›</span></a>' : '') + '</div>' + body + '</section>';
}
function dhProgressHTML(d) {
  d = d || {};
  const pts = Number(d.pts) || 0;
  const lvl = Math.floor(pts / 1000) + 1;
  const intoLvl = pts % 1000;
  const pct = Math.round((intoLvl / 1000) * 100);
  const streak = d.streak != null ? d.streak : ((getStreakLocal() || {}).current_streak || 0);
  const C = 2 * Math.PI * 34;
  return '<div class="dh-card-head"><span class="dh-hico" aria-hidden="true">📊</span>' +
    '<div class="dh-htitles"><h2>Your Progress</h2></div>' +
    '<a class="dh-link" href="#/scores">See details <span aria-hidden="true">›</span></a></div>' +
    '<div class="dh-prog-body">' +
    '<div class="dh-ring" role="img" aria-label="Level ' + lvl + ', ' + pts + ' XP">' +
    '<svg viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="34" class="dh-ring-bg"/>' +
    '<circle cx="42" cy="42" r="34" class="dh-ring-fg" stroke-dasharray="' + (pct / 100 * C).toFixed(1) + ' ' + C.toFixed(1) + '"/></svg>' +
    '<span class="dh-ring-txt"><small>Level</small><b>' + lvl + '</b></span></div>' +
    '<div class="dh-prog-main"><div class="dh-xpline"><b>' + (1000 - intoLvl) + ' XP</b><span>to Level ' + (lvl + 1) + '</span></div>' +
    '<div class="dh-bar"><span style="width:' + pct + '%"></span></div>' +
    '<div class="dh-xpsub">' + pts.toLocaleString('en-US') + ' / 1,000 XP</div>' +
    '<div class="dh-stats">' +
    '<span class="dh-stat"><span class="dh-stat-ico" aria-hidden="true">🔥</span><b>' + streak + '</b><small>Day Streak</small></span>' +
    '<span class="dh-stat"><span class="dh-stat-ico" aria-hidden="true">🎯</span><b>' + (d.lessonsDone || 0) + '</b><small>Lessons Done</small></span>' +
    '<span class="dh-stat"><span class="dh-stat-ico" aria-hidden="true">⭐</span><b>' + (d.badges || 0) + '</b><small>Badges</small></span>' +
    '</div></div></div>';
}
async function refreshDhProgress() {
  try {
    if (state.view !== 'home' || !isDesktop()) return;
    let host = document.getElementById('dh-progress');
    if (!host) return;
    const dates = {};
    (lsGet('attempts') || []).forEach(function (a) { if (a && a.date) dates[a.date] = 1; });
    const lessonsDone = Object.keys(dates).length;
    let pts = state.myPoints || 0, badges = 0, streak = null;
    if (cloudReady()) {
      const res = await Promise.all([
        getMyPoints().catch(function () { return 0; }),
        getStreakState().catch(function () { return null; }),
        getMyPrizes().catch(function () { return []; })
      ]);
      pts = Number(res[0]) || 0;
      const st = res[1] || {};
      streak = st.current_streak || 0;
      const longest = st.longest_streak || 0;
      const prizes = res[2] || [];
      badges = (longest >= 7 ? 1 : 0) + (longest >= 30 ? 1 : 0) + (longest >= 100 ? 1 : 0) +
        (prizes.some(function (p) { return p.points === 30; }) ? 1 : 0) +
        (prizes.some(function (p) { return p.points === 0; }) ? 1 : 0);
    }
    host = document.getElementById('dh-progress');
    if (!host || state.view !== 'home' || !isDesktop()) return;
    host.innerHTML = dhProgressHTML({ pts: pts, streak: streak, lessonsDone: lessonsDone, badges: badges });
  } catch (e) {}
}
function dhPodcastHTML(m) {
  const p = m && m.podcast;
  const ep = state.lessons.length;
  const body = (p && p.audio)
    ? '<div class="dh-pod-body">' +
      '<span class="dh-pod-cover"><img src="/media/home/podcast-cover.webp" alt="" loading="lazy">' +
      '<button class="dh-pod-play" data-dh-toggle aria-label="Play podcast">▶</button></span>' +
      '<div class="dh-pod-info"><b>' + esc(p.title || 'English Conversations') + '</b>' +
      '<span class="dh-pod-meta">Episode ' + ep + '</span>' +
      '<p>Real-life conversations to boost your listening skills.</p></div></div>' +
      '<div class="dh-player"><button class="dh-pl-toggle" data-dh-toggle aria-label="Play or pause">▶</button>' +
      '<span class="dh-pl-cur">0:00</span>' +
      '<input class="dh-pl-seek" type="range" min="0" max="100" value="0" aria-label="Seek">' +
      '<span class="dh-pl-dur">–:––</span>' +
      '<audio class="dh-pl-audio" preload="metadata" src="' + esc(p.audio) + '"></audio></div>'
    : '<p class="muted" style="margin:0.5rem 0 0">No podcast episode yet.</p>';
  const seeAll = (p && p.audio) ? '<a class="dh-link" href="#/lesson/' + esc(m.date) + '/podcast">See all <span aria-hidden="true">›</span></a>' : '';
  return '<section class="dh-card dh-podcast" aria-label="Latest podcast">' +
    '<div class="dh-card-head"><span class="dh-hico" aria-hidden="true">🎧</span>' +
    '<div class="dh-htitles"><h2>Latest Podcast</h2></div>' + seeAll + '</div>' + body + '</section>';
}
function wireDhPlayer() {
  try {
    const card = document.querySelector('.dh-podcast');
    if (!card) return;
    const audio = card.querySelector('.dh-pl-audio');
    if (!audio || audio._dhWired) return;
    audio._dhWired = true;
    const toggles = card.querySelectorAll('[data-dh-toggle]');
    const cur = card.querySelector('.dh-pl-cur'), dur = card.querySelector('.dh-pl-dur'), seek = card.querySelector('.dh-pl-seek');
    const fmt = function (s) { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); };
    const setPlay = function (playing) {
      toggles.forEach(function (b) { b.innerHTML = playing ? '❚❚' : '▶'; b.classList.toggle('playing', playing); });
    };
    audio.addEventListener('loadedmetadata', function () { dur.textContent = fmt(audio.duration); });
    audio.addEventListener('timeupdate', function () {
      cur.textContent = fmt(audio.currentTime);
      if (audio.duration) seek.value = Math.round((audio.currentTime / audio.duration) * 100);
    });
    audio.addEventListener('ended', function () { setPlay(false); });
    audio.addEventListener('pause', function () { setPlay(false); });
    if (seek) seek.addEventListener('input', function () { if (audio.duration) audio.currentTime = (seek.value / 100) * audio.duration; });
    toggles.forEach(function (b) {
      b.addEventListener('click', function () {
        if (audio.paused) { audio.play().then(function () { setPlay(true); }).catch(function () {}); }
        else { audio.pause(); }
      });
    });
  } catch (e) {}
}
function dhChallengeHTML() {
  const now = new Date();
  const dow = (now.getDay() + 6) % 7; /* Mon=0 */
  const doneDates = {};
  try {
    for (let i = 0; i <= dow; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const ds = fmtDate(d);
      if (dayDoneCount(ds) > 0) doneDates[ds] = 1;
    }
  } catch (e) {}
  const n = Object.keys(doneDates).length;
  const target = 5;
  const pct = Math.min(100, Math.round((n / target) * 100));
  return '<div class="dh-card-head"><span class="dh-hico" aria-hidden="true">🏆</span>' +
    '<div class="dh-htitles"><h2>Challenge</h2></div>' +
    '<a class="dh-link" href="#/challenge">View all <span aria-hidden="true">›</span></a></div>' +
    '<div class="dh-ch-body"><span class="dh-ch-trophy" aria-hidden="true">🏆</span>' +
    '<div class="dh-ch-txt"><b>Weekly Challenge</b><span>Complete ' + target + ' lessons this week</span></div></div>' +
    '<div class="dh-bar"><span style="width:' + pct + '%"></span></div>' +
    '<div class="dh-ch-count"><b>' + n + ' / ' + target + '</b></div>' +
    '<div class="dh-ch-badge">🎁 Finish to earn a special badge!</div>';
}
function paintHomeDesktop(v, mistakes, attempts) {
  const lessons = state.lessons;
  const today = lessons[0] || null;
  if (!today) maybeReloadLessons(v);
  let html = '<div class="dhome">';
  html += '<div id="home-streak-wrap">' + streakBannerHTML(getStreakLocal()) + '</div>';
  html += installBannerHTML();
  html += wordCounterHTML();
  /* Daily-review card at the TOP of Home (Alireza, 2026-12-17) — above the
     lesson grid, outside «More» for simple mode. Filled by paintReviewDue(). */
  html += '<div id="home-review-wrap"></div>';
  const simpleD = homeSimpleMode();
  const catalogHTMLD =
    '<div id="home-library-wrap">' + libraryBannersHTML() + '</div>' + /* podcast & shadowing library: 18c-library.js, Claude */
    '<div id="home-tricky-wrap"></div><div id="home-cards-wrap"></div>' +
    '<div id="home-ielts-wrap"></div>' +
    '<div id="home-vocab-wrap"></div>' +
    '<div id="home-words-wrap"></div>' +
    '<div id="home-sentence-wrap"></div>';
  html += '<div class="dh-grid">' + dhQuestsHTML() +
    '<div class="dh-col">' + dhLessonHTML(today) + (simpleD ? '' : dhMistakesHTML(mistakes)) + '</div></div>';
  if (!simpleD) html += catalogHTMLD;
  html += '<div id="home-grammar-wrap"></div><div id="home-idioms-wrap"></div>';
  html += '<div id="home-hw-wrap"></div>';
  html += '<div class="dh-grid3">' +
    '<section class="dh-card" id="dh-progress">' + dhProgressHTML({}) + '</section>' +
    dhPodcastHTML(today) +
    '<section class="dh-card dh-challenge">' + dhChallengeHTML() + '</section></div>';
  html += prevLessonsHTML(lessons);
  html += scenarioCardsHTML();
  html += teacherClassCardHTML();   /* class marketplace card: src/app/28-teachers.js */
  if (simpleD) html += homeMoreOpenHTML() + catalogHTMLD + dhMistakesHTML(mistakes) + '</div>';
  if (pushReady() && !state.user.demo && !pushSubscribed() && hasAnyQuizDone()) {
    html += '<div class="card plain"><b>🔔 Lesson notifications</b>' +
      '<p class="muted">You’re on a roll — get a daily reminder for your lesson and your word review.</p>' +
      '<p class="muted" id="push-status" role="status"></p>' +
      '<button class="btn btn-sm" data-action="enable-push">Enable notifications</button></div>';
  }
  html += '</div>';
  html += supportBannerHTML();
  v.innerHTML = html;
  wireHomeMore();
  wireDhPlayer();
  refreshDhProgress();
  paintReviewDue(); paintGrammarBanner(); if (typeof paintIdiomsBanner === 'function') paintIdiomsBanner(); paintIeltsBanner(); paintTrickyDue(); paintHomeCards(); kvPullAll(); paintSupportBadges();
  paintVocabBanner();
  paintWordsBanner();
  paintSentenceBanner();
}

/* ---------------- PROFILE ---------------- */
/* Profile page — graphic-handoff redesign 2026-12-13 (Alireza's package
   «Muse_English_Profile_Editable_Design_Package»): warm bg, hero title,
   grouped list cards with orange-circle section headers. ALL previous
   features, ids, data-actions and states are preserved verbatim (level
   picker, push states, admin/teacher conditionals, country, UI language,
   support badge, logout); only the markup/classes changed (.pf2-* CSS at
   the end of css/main.css). */
function pf2Row(inner, attrs) {
  return '<a class="pf2-row" ' + attrs + '>' + inner + '<span class="pf2-chev"></span></a>';
}
function pf2Ico(e) { return '<span class="pf2-ico">' + e + '</span>'; }
function pf2Section(icon, title, body) {
  return '<div class="pf2-sec"><h2 class="pf2-h2"><span class="pf2-sico">' + icon + '</span>' + esc(title) + '<span class="pf2-line"></span></h2>' + body + '</div>';
}
function renderProfile(v) {
  const u = state.user;
  const subscribed = pushSubscribed();
  var rows;

  var hero = '<div class="pf2-hero"><span class="pf2-decor pf2-decor-l">📚</span>' +
    '<h1 class="pf2-title">Profile</h1>' +
    '<svg class="pf2-wave" viewBox="0 0 220 14" preserveAspectRatio="none" aria-hidden="true"><path d="M3 10 Q 60 2 110 8 T 217 6" fill="none" stroke="#f5821f" stroke-width="4" stroke-linecap="round" opacity="0.85"/></svg>' +
    '<span class="pf2-decor pf2-decor-r">✏️</span></div>';

  var account = '<div class="pf2-account">' +
    '<span class="pf2-avatar">' + esc((u.email || '?').trim().charAt(0).toUpperCase()) + '</span>' +
    '<span class="pf2-acctxt"><strong dir="ltr">' + esc(u.email) + '</strong>' +
    '<span class="muted">' + esc(u.level ? levelLabel(normalizeLevel(u.level)) : 'Level pending — your teacher will assign it') + '</span></span>' +
    '<span class="pf2-corner"></span></div>';

  var level = '';
  if (!u.referredBy && !u.demo) {
    level = pf2Section('🎯', 'Your level',
      '<div class="pf2-card pf2-ctl"><div class="pf2-inline">' +
      '<select id="my-level-select" class="pf2-select">' +
      SIGNUP_LEVELS.concat(u.level === 'c2' ? [{ id: 'c2', name: 'Proficiency' }] : []).map(function (l) {
        return '<option value="' + l.id + '"' + (normalizeLevel(u.level) === l.id ? ' selected' : '') + '>' + l.id.toUpperCase() + ' · ' + l.name + '</option>';
      }).join('') +
      '</select>' +
      '<button class="pf2-grad" data-action="save-my-level">Save level</button>' +
      '</div></div>');
  }

  /* 2026-12-29, Alireza's order: the install guide sits ABOVE the VIP section
     so learners see it the moment they open Profile (moved out of Help). */
  var install = pf2Section('📲', uiLang() === 'fa' ? 'نصب اپ' : 'Install the app',
    '<div class="pf2-card">' +
    pf2Row(pf2Ico('📲') + '<span class="pf2-lbl">نصب اپ روی گوشی</span>', 'href="#/install"') +
    '</div>');

  var vip = pf2Section('👑', 'VIP',
    '<div class="pf2-card">' +
    pf2Row(pf2Ico('👑') + '<span class="pf2-lbl">Muse VIP</span>', 'href="#/vip"') +
    pf2Row(pf2Ico('💬') + '<span class="pf2-lbl">' + (uiLang() === 'fa' ? 'چت VIP (پارتنر زبان)' : 'VIP Chat (language partner)') + '</span>', 'href="#/chat"') +
    '</div>');

  var classes = pf2Section('🎓', uiLang() === 'fa' ? 'کلاس‌ها' : 'Classes',
    '<div class="pf2-card">' +
    pf2Row(pf2Ico('🎓') + '<span class="pf2-lbl">' + (uiLang() === 'fa' ? 'کلاس خصوصی با معلم' : 'Private classes with a teacher') + '</span>', 'href="#/teachers"') +
    pf2Row(pf2Ico('🗓') + '<span class="pf2-lbl">' + (uiLang() === 'fa' ? 'کلاس‌های من' : 'My classes') + '</span>', 'href="#/my-classes"') +
    '</div>');

  var notif = pf2Section('🔔', 'Notifications',
    '<div class="pf2-card pf2-notice">' +
    '<span class="pf2-nmain">' +
    '<p class="muted" style="margin-top:0">Get reminders for your daily lesson, your streak and your word review. We’ll only ask for permission if you tap the button below.</p>' +
    '<p class="pf2-on hidden" id="push-status" role="status">' + (subscribed ? '✓ Notifications are on for this device.' : '') + '</p>' +
    (pushReady() && !u.demo && !subscribed
      ? '<button class="pf2-outline" data-action="enable-push">Enable notifications</button>'
      : (pushReady() && !u.demo ? '<button class="pf2-outline" data-action="test-push">Send a test notification</button>'
        : (!pushReady() ? '<p class="muted">' + esc(pushUnavailableText()) + '</p>' : ''))) +
    '</span><span class="pf2-bell">🔔</span></div>');
  /* the status pill only shows when it carries the "on" message */
  if (subscribed) notif = notif.replace('pf2-on hidden', 'pf2-on');

  var admin = '';
  if (u.isAdmin) {
    admin = pf2Section('⚙️', 'Admin',
      '<div class="pf2-card">' +
      pf2Row(pf2Ico('🛠') + '<span class="pf2-lbl" dir="ltr">Open admin panel</span>', 'href="#/admin"') +
      pf2Row(pf2Ico('🛠') + '<span class="pf2-lbl" dir="ltr">Manage panel</span>', 'href="/manage"') +
      pf2Row(pf2Ico('🎓') + '<span class="pf2-lbl" dir="ltr">Teachers panel — Classes</span>', 'href="/teachers#classes"') +
      '</div>');
  }

  var teachBody;
  if (state.teacher) {
    teachBody = '<div class="pf2-card">' +
      pf2Row(pf2Ico('🍎') + '<span class="pf2-lbl">Teacher portal</span>', 'href="/teachers"') +
      pf2Row(pf2Ico('🍎') + '<span class="pf2-lbl">Teacher dashboard</span>', 'href="#/teacher"') + '</div>';
  } else if (state.teacherRequest && state.teacherRequest.status === 'pending') {
    teachBody = '<div class="pf2-card pf2-ctl"><p class="muted" style="margin:0">⏳ Teacher request under review — <a class="link" href="#/become-teacher">view status</a></p></div>';
  } else {
    teachBody = '<div class="pf2-card">' +
      pf2Row(pf2Ico('🍎') + '<span class="pf2-lbl">Become a teacher</span>', 'href="#/become-teacher"') + '</div>';
  }
  var teaching = pf2Section('🍎', 'Teaching', teachBody);

  var region = pf2Section('📍', 'Region',
    '<div class="pf2-card pf2-ctl pf2-region">' +
    '<span class="pf2-globe" aria-hidden="true">🌐</span>' +
    '<p class="muted" style="margin-top:0">Your country: <b>' + esc(u.country || 'Not detected yet') + '</b>' +
    (u.countrySource === 'timezone' ? ' <span class="muted">(from your device timezone)</span>' : '') + '</p>' +
    '<label class="pf2-label" for="pf-country">Change country</label>' +
    '<div class="pf2-inline"><select id="pf-country" class="pf2-select">' +
      COUNTRY_OPTIONS.map(function (c) {
        return '<option value="' + c[0] + '"' + (u.countryCode === c[0] ? ' selected' : '') + '>' + esc(c[1]) + '</option>';
      }).join('') +
    '</select>' +
    '<button class="pf2-outline" data-action="save-country">Save country</button></div></div>');

  var lang = pf2Section('🗣', 'App language',
    '<div class="pf2-card pf2-ctl"><div class="pf2-langrow">' +
    '<span class="pf2-seg">' +
    '<button class="pf2-segbtn ' + (uiLang() === 'fa' ? 'on' : '') + '" data-action="ui-lang" data-lang="fa" aria-pressed="' + (uiLang() === 'fa') + '" data-no-fa lang="fa">فارسی</button>' +
    '<button class="pf2-segbtn ' + (uiLang() === 'en' ? 'on' : '') + '" data-action="ui-lang" data-lang="en" aria-pressed="' + (uiLang() === 'en') + '" data-no-fa>English</button>' +
    '</span>' +
    '<span class="pf2-langart" aria-hidden="true">A<span>ا</span></span>' +
    '</div><p class="muted" style="margin:.6rem 0 0">Menus and buttons. Lessons stay in English.</p></div>');

  var help = pf2Section('❓', 'Help',
    '<div class="pf2-card">' +
    pf2Row(pf2Ico('💬') + '<span class="pf2-lbl">Support — ask a question <span class="sup-badge hidden" data-sup-badge></span></span>', 'href="#/support"') +
    '</div>');

  var accountSec = pf2Section('👤', 'Account',
    '<div class="pf2-card pf2-ctl"><button class="pf2-logout" data-action="logout">↩ Log out</button></div>');

  var emails = emailProfileSection(u);   /* 09d-email.js (Claude, 2026-12-13) */

  v.innerHTML = '<div class="pf2">' + hero + account + level + install + vip + classes + notif + emails + admin + teaching + region + lang + help + accountSec + '</div>';
  paintSupportBadges();
  emailWireProfile();
}

async function saveCountryManual() {
  const sel = document.getElementById('pf-country');
  const u = state.user;
  if (!sel || !u || u.demo || !sb) return;
  const code = sel.value;
  const name = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : code;
  u.countryCode = code; u.country = name; u.countrySource = 'manual';
  try {
    await sb.rpc('set_country', { code: code, name: name, source: 'manual' });
  } catch (e) { /* RPC missing or offline -> kept locally, retried later */ }
  renderProfile(document.getElementById('view'));
}

/* ---------------- support (learner <-> admin) + welcome message ----------------
   2026-11-10, Alireza's order: newcomers get a welcome inbox message, and
   learners can ask the admin questions from a banner at the bottom of Home
   and from Profile. Data lives behind SECURITY DEFINER RPCs
   (support-and-welcome-migration.sql); until he runs it, every call here
   fails soft — banners still show, the thread shows a "try later" note. */
function supportIsFa() {
  try { var l = normalizeLevel(state.user && state.user.level); return l === 'a1' || l === 'a2'; } catch (e) { return false; }
}

function supportBannerHTML() {
  var fa = supportIsFa();
  return '<a class="sup-banner" href="#/support">' +
    '<span class="sup-banner-ico">💬</span>' +
    '<span class="sup-banner-txt"><b>' + (fa ? 'سؤالی داری؟ از ما بپرس' : 'Questions? Ask us') + '</b>' +
    '<span>' + (fa ? 'پشتیبانی Muse English — جوابت همین‌جا میاد' : 'Muse English support — we reply right here') + '</span></span>' +
    '<span class="sup-badge hidden" data-sup-badge></span>' +
    '<span class="sup-banner-arrow">›</span></a>';
}

function paintSupportBadges() {
  if (!document.querySelector('[data-sup-badge]')) return;
  if (!sb || !state.user || state.user.demo) return;
  sb.rpc('support_unread').then(function (r) {
    var n = (!r.error && typeof r.data === 'number') ? r.data : 0;
    document.querySelectorAll('[data-sup-badge]').forEach(function (el) {
      el.textContent = n ? String(n) : '';
      el.classList.toggle('hidden', !n);
    });
  }).catch(function () {});
}

function welcomeBody(fa) {
  if (fa) return '👋 به Muse English خوش اومدی!\n\nهر روز یه درس کوتاه داری: کلمه، پادکست، شدویینگ، گرامر و کوئیز — روزی ۱۰ دقیقه کافیه.\n🔥 هر روز بخونی، استریکت ادامه پیدا می‌کنه.\n🎯 با کوئست‌های روزانه XP بگیر؛ 🔖 کلمه ذخیره کن تا سر وقت برای مرور برگرده.\n📖 گرامر: ۱۰۷ موضوع با تمرین؛ 🎓 آزمون آیلتس آکادمیک هم آماده‌ست.\n❓ سؤالی داشتی؟ از بنر «پشتیبانی» پایین صفحهٔ اصلی بپرس — جوابت همون‌جا میاد.\nموفق باشی! 🌱';
  return '👋 Welcome to Muse English!\n\nEvery day: one short lesson — words, podcast, shadowing, grammar and a quiz. About 10 minutes a day.\n🔥 Study daily to keep your streak.\n🎯 Finish daily quests to earn XP; 🔖 save words and they come back for review on time.\n📖 Grammar: 107 topics with practice. 🎓 A full IELTS Academic mock is ready too.\n❓ Questions? Tap the Support banner at the bottom of Home — we reply right there.\nGood luck! 🌱';
}

function supTime(ts) {
  try {
    var d = new Date(ts);
    return d.toLocaleDateString('en-GB') + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  } catch (e) { return ''; }
}

/* Support photo attachments (2026-11-16, Alireza's order): a message may
   carry ONE photo. The image lives in the teacher-photos bucket under
   <user_id>/support/ (bucket policies require the first folder segment
   to be the uploader's own id), and its public URL rides as the last
   line of the message body — no schema change. supSplitBody separates
   it back out. */
function supSplitBody(body) {
  var lines = String(body || '').split('\n');
  var img = '';
  var kept = [];
  lines.forEach(function (ln) {
    var t = ln.trim();
    if (!img && /^https?:\/\/\S+$/.test(t) && t.indexOf('teacher-photos') !== -1 && t.indexOf('/support/') !== -1) { img = t; return; }
    kept.push(ln);
  });
  return { text: kept.join('\n').replace(/\n{2,}$/g, '').trim(), img: img };
}

function supCompressImage(file) {
  return new Promise(function (resolve) {
    try {
      var url = URL.createObjectURL(file);
      var im = new Image();
      im.onload = function () {
        try {
          /* Smaller than before (was max 1200px / q0.82): full-size phone
             photos on slow uplinks died mid-upload with "Failed to fetch"
             (Alireza, 2026-12-30 — hit-or-miss sends). Max 1024px / q0.78,
             and if the result is still >900 KB, one more pass at q0.6. */
          var max = 1024, w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
          var sc = Math.min(1, max / Math.max(w, h));
          var cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
          var cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
          cv.getContext('2d').drawImage(im, 0, 0, cw, ch);
          URL.revokeObjectURL(url);
          cv.toBlob(function (b) {
            if (b && b.size > 900000) {
              cv.toBlob(function (b2) { resolve((b2 && b2.size < b.size) ? b2 : b); }, 'image/jpeg', 0.6);
            } else resolve(b || file);
          }, 'image/jpeg', 0.78);
        } catch (e) { resolve(file); }
      };
      im.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      im.src = url;
    } catch (e) { resolve(file); }
  });
}

/* Last upload failure reason, shown in the composer so a failed send says
   WHY (2026-12-29: Alireza's admin-panel photo kept failing silently —
   the old code swallowed the error; server-side checks all passed). */
var supUploadLastError = '';
async function supUploadImage(file) {
  supUploadLastError = '';
  if (!sb) { supUploadLastError = 'not signed in'; return ''; }
  /* The uid comes from state.user when the app set it, else from the live
     session: the /manage admin panel boots via apBoot() and NEVER sets
     state.user, so the old guard failed every admin-panel photo upload
     with "not signed in" (root cause found 2026-12-29 — no admin photo
     had ever been sent). The session uid IS auth.uid() for the bucket
     policy below. */
  var uid = (state.user && state.user.id) || '';
  if (!uid) {
    try { var gu = await sb.auth.getUser(); uid = (gu.data && gu.data.user && gu.data.user.id) || ''; } catch (e) {}
  }
  if (!uid) { supUploadLastError = 'not signed in'; return ''; }
  var blob = await supCompressImage(file);
  /* Path MUST start with the user's own id: the bucket's insert/update
     policies require (storage.foldername(name))[1] = auth.uid(). */
  var path = uid + '/support/' + Date.now() + '.jpg';
  /* Up to 4 attempts with longer backoff: a dropped connection mid-upload
     used to surface as a bare "could not be uploaded" with no way back
     (Alireza, 2026-12-29; still hit-or-miss on slow uplinks 2026-12-30 —
     the smaller compressed blob plus patience is the fix). */
  for (var attempt = 1; attempt <= 4; attempt++) {
    try {
      var up = await sb.storage.from('teacher-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: true });
      if (!up.error) {
        supUploadLastError = '';
        return sb.storage.from('teacher-photos').getPublicUrl(path).data.publicUrl || '';
      }
      supUploadLastError = (up.error && (up.error.message || up.error.error)) || 'upload rejected';
    } catch (e) {
      supUploadLastError = (e && e.message) || 'network error';
    }
    if (attempt < 4) await new Promise(function (r) { setTimeout(r, 1400 * attempt); });
  }
  return '';
}

function supportMsgHTML(m, fa, asAdmin) {
  var mine = asAdmin ? !!m.from_admin : !m.from_admin;
  var who = mine ? (fa ? 'شما' : 'You') : (asAdmin ? 'Learner' : 'Muse English');
  var parts = supSplitBody(m.body);
  var inner = '';
  if (parts.img) inner += '<a href="' + esc(parts.img) + '" target="_blank" rel="noopener"><img class="sup-img" loading="lazy" src="' + esc(parts.img) + '" alt="' + (fa ? 'عکس' : 'Photo') + '"></a>';
  if (parts.text) inner += (parts.img ? '<div class="sup-img-cap">' : '<div>') + esc(parts.text).replace(/\n/g, '<br>') + '</div>';
  return '<div class="sup-msg ' + (mine ? 'me' : 'them') + '">' +
    '<div class="sup-bubble" dir="auto">' + inner + '</div>' +
    '<div class="sup-time">' + who + ' · ' + supTime(m.created_at) + '</div></div>';
}

async function renderSupport(v) {
  var fa = supportIsFa();
  v.innerHTML = '<div class="sup-wrap"' + (fa ? ' dir="rtl" lang="fa"' : '') + '>' +
    '<h1 class="sup-title">💬 ' + (fa ? 'پشتیبانی' : 'Support') + '</h1>' +
    '<p class="muted">' + (fa ? 'سؤالت رو این‌جا بپرس؛ جواب هم این‌جا میاد. معمولاً ظرف یه روز جواب می‌دیم.' : 'Ask your question here — the reply lands right here too. We usually reply within a day.') + '</p>' +
    '<div id="sup-thread" class="sup-thread"><div class="empty">…</div></div>' +
    '<div class="sup-composer"><textarea id="sup-input" dir="auto" rows="3" maxlength="2000" placeholder="' + (fa ? 'سؤالت رو بنویس…' : 'Write your question…') + '"></textarea>' +
    '<div class="sup-attach-row"><label class="btn btn-ghost btn-sm sup-attach-btn">📷 ' + (fa ? 'افزودن عکس' : 'Add a photo') + '<input type="file" id="sup-file" accept="image/*" hidden></label>' +
    '<span class="sup-preview hidden" id="sup-preview"><img id="sup-preview-img" alt=""><button type="button" class="sup-preview-x" id="sup-preview-x" aria-label="×">×</button></span></div>' +
    '<div class="form-error" id="sup-error" role="alert"></div>' +
    '<button class="btn btn-orange btn-block" id="sup-send">' + (fa ? 'ارسال' : 'Send') + '</button></div></div>';
  var host = document.getElementById('sup-thread');
  var msgs = null;
  if (sb && state.user && !state.user.demo) {
    try { var r = await sb.rpc('my_support_thread'); if (r.error) throw r.error; msgs = r.data || []; } catch (e) { msgs = null; }
  }
  if (msgs === null) {
    host.innerHTML = '<div class="empty">' + (fa ? 'فعلاً نمی‌شه پیام‌ها رو آورد؛ یه کم دیگه دوباره سر بزن.' : 'Messages could not be loaded right now — please try again a little later.') + '</div>';
  } else if (!msgs.length) {
    host.innerHTML = '<div class="empty">' + (fa ? 'هنوز پیامی نداری. اولین سؤالت رو بپرس 👇' : 'No messages yet. Ask your first question below 👇') + '</div>';
  } else {
    host.innerHTML = msgs.map(function (m) { return supportMsgHTML(m, fa, false); }).join('');
  }
  paintSupportBadges();
  var supFile = null;
  var fileInp = document.getElementById('sup-file');
  var prevBox = document.getElementById('sup-preview');
  var prevImg = document.getElementById('sup-preview-img');
  function supClearFile() {
    supFile = null;
    if (fileInp) fileInp.value = '';
    if (prevBox) prevBox.classList.add('hidden');
    if (prevImg) { prevImg.removeAttribute('src'); prevImg.style.display = ''; }
  }
  if (fileInp) fileInp.addEventListener('change', function () {
    var f = fileInp.files && fileInp.files[0];
    var err = document.getElementById('sup-error');
    if (!f) { supClearFile(); return; }
    if (!/^image\//.test(f.type || '')) { supClearFile(); if (err) err.textContent = fa ? 'فقط عکس می‌تونی بفرستی.' : 'You can only send a photo.'; return; }
    if (f.size > 10 * 1024 * 1024) { supClearFile(); if (err) err.textContent = fa ? 'عکس خیلی بزرگه؛ یه عکس کوچیک‌تر انتخاب کن.' : 'That photo is too big — pick a smaller one.'; return; }
    supFile = f;
    if (err) err.textContent = '';
    if (prevImg && prevBox) {
      prevImg.onerror = function () { prevImg.style.display = 'none'; };
      prevImg.src = URL.createObjectURL(f);
      prevBox.classList.remove('hidden');
    }
  });
  var prevX = document.getElementById('sup-preview-x');
  if (prevX) prevX.addEventListener('click', supClearFile);
  var btn = document.getElementById('sup-send');
  if (btn) btn.addEventListener('click', async function () {
    var inp = document.getElementById('sup-input');
    var err = document.getElementById('sup-error');
    var body = ((inp && inp.value) || '').trim();
    if (!body && !supFile) { if (err) err.textContent = fa ? 'اول سؤالت رو بنویس یا یه عکس اضافه کن.' : 'Write your question first, or add a photo.'; return; }
    btn.disabled = true;
    if (supFile) {
      var imgUrl = await supUploadImage(supFile);
      if (!imgUrl) {
        if (err) err.textContent = (fa ? 'عکس آپلود نشد؛ اتصالت رو چک کن و دوباره تلاش کن.' : 'The photo could not be uploaded — check your connection and try again.') + (typeof supUploadLastError !== 'undefined' && supUploadLastError ? ' (' + supUploadLastError + ')' : '');
        btn.disabled = false;
        return;
      }
      body = (body ? body.slice(0, 1800) + '\n' : '') + imgUrl;
    }
    var ok = false;
    try { var rr = await sb.rpc('send_support_message', { p_body: body }); ok = !rr.error && rr.data === true; } catch (e) { ok = false; }
    if (ok) {
      if (host.querySelector('.empty')) host.innerHTML = '';
      host.insertAdjacentHTML('beforeend', supportMsgHTML({ from_admin: false, body: body, created_at: new Date().toISOString() }, fa, false));
      inp.value = ''; if (err) err.textContent = '';
      supClearFile();
      window.scrollTo(0, document.body.scrollHeight);
    } else {
      if (err) err.textContent = fa ? 'ارسال نشد؛ اتصالت رو چک کن و دوباره تلاش کن.' : 'Could not send — check your connection and try again.';
    }
    btn.disabled = false;
  });
}


/* ---------------- install guide (#/install) ----------------
   2026-12-23, Alireza's order: learners keep asking how to install the
   app, so the same step-by-step guide that lives on /install/ also lives
   inside the app, linked from Profile > Help. Static help page only —
   the install-popup system (INSTALL_POPUPS_OFF) is untouched. */
function insArt(kind) {
  var frame = '<rect x="14" y="4" width="92" height="142" rx="14" fill="#fff" stroke="#c9cfdd" stroke-width="2"/>';
  var home = '<rect x="14" y="4" width="92" height="142" rx="14" fill="#26355e" stroke="#c9cfdd" stroke-width="2"/><g fill="#3c4c78"><rect x="24" y="18" width="16" height="16" rx="4"/><rect x="66" y="18" width="16" height="16" rx="4"/><rect x="24" y="48" width="16" height="16" rx="4"/><rect x="66" y="48" width="16" height="16" rx="4"/><rect x="24" y="78" width="16" height="16" rx="4"/><rect x="66" y="78" width="16" height="16" rx="4"/></g><rect x="42" y="44" width="24" height="24" rx="7" fill="#14244B" stroke="#f5821f" stroke-width="2.5"/><text x="54" y="61" font-size="13" text-anchor="middle" fill="#fff" font-weight="bold" font-family="sans-serif">M</text><text x="54" y="76" font-size="5.5" text-anchor="middle" fill="#fff" font-family="sans-serif">Muse English</text><rect x="24" y="112" width="72" height="20" rx="10" fill="#3c4c78"/>';
  var site = '<circle cx="34" cy="52" r="11" fill="#14244B"/><text x="34" y="56.5" font-size="10" text-anchor="middle" fill="#fff" font-weight="bold" font-family="sans-serif">M</text><rect x="50" y="46" width="44" height="5" rx="2.5" fill="#d8dde9"/><rect x="50" y="55" width="34" height="5" rx="2.5" fill="#e6eaf2"/><rect x="24" y="74" width="72" height="26" rx="8" fill="#eef1f8"/>';
  var arts = {
    'a-open': frame + '<rect x="14" y="4" width="92" height="26" rx="13" fill="#eef1f8"/><rect x="24" y="13" width="72" height="9" rx="4.5" fill="#fff" stroke="#c9cfdd"/><text x="60" y="20.5" font-size="6.5" text-anchor="middle" fill="#14244B" font-family="sans-serif">museenglishapp.com</text>' + site,
    'a-dots': frame + '<rect x="14" y="4" width="92" height="26" rx="13" fill="#eef1f8"/><rect x="24" y="13" width="60" height="9" rx="4.5" fill="#fff" stroke="#c9cfdd"/><circle cx="97" cy="17" r="9" fill="none" stroke="#f5821f" stroke-width="2.5"/><circle cx="97" cy="12.5" r="1.8" fill="#14244B"/><circle cx="97" cy="17" r="1.8" fill="#14244B"/><circle cx="97" cy="21.5" r="1.8" fill="#14244B"/>' + site,
    'a-menu': frame + '<rect x="30" y="12" width="68" height="126" rx="10" fill="#fff" stroke="#c9cfdd" stroke-width="1.5"/><rect x="38" y="24" width="44" height="5" rx="2.5" fill="#d8dde9"/><rect x="38" y="38" width="52" height="5" rx="2.5" fill="#d8dde9"/><rect x="34" y="52" width="60" height="22" rx="7" fill="#fff4e8" stroke="#f5821f" stroke-width="1.8"/><text x="64" y="66.5" font-size="8.5" text-anchor="middle" fill="#14244B" font-weight="bold">نصب برنامه</text><rect x="38" y="86" width="48" height="5" rx="2.5" fill="#d8dde9"/><rect x="38" y="100" width="40" height="5" rx="2.5" fill="#d8dde9"/>',
    'a-dialog': '<rect x="14" y="4" width="92" height="142" rx="14" fill="#f2f3f7" stroke="#c9cfdd" stroke-width="2"/><rect x="24" y="38" width="72" height="76" rx="12" fill="#fff" stroke="#d8dde9"/><rect x="50" y="48" width="20" height="20" rx="5" fill="#14244B"/><text x="60" y="62.5" font-size="11" text-anchor="middle" fill="#fff" font-weight="bold" font-family="sans-serif">M</text><text x="60" y="80" font-size="7" text-anchor="middle" fill="#14244B" font-family="sans-serif">Muse English</text><rect x="34" y="90" width="52" height="14" rx="7" fill="#f5821f"/><text x="60" y="100" font-size="8" text-anchor="middle" fill="#fff" font-weight="bold">نصب</text>',
    'home': home,
    'i-open': frame + site + '<rect x="24" y="122" width="72" height="10" rx="5" fill="#fff" stroke="#c9cfdd"/><text x="60" y="129.5" font-size="6" text-anchor="middle" fill="#14244B" font-family="sans-serif">museenglishapp.com</text>',
    'i-share': frame + '<rect x="24" y="24" width="72" height="5" rx="2.5" fill="#d8dde9"/><rect x="24" y="36" width="52" height="5" rx="2.5" fill="#e6eaf2"/><rect x="24" y="56" width="72" height="26" rx="8" fill="#eef1f8"/><rect x="24" y="122" width="72" height="10" rx="5" fill="#fff" stroke="#c9cfdd"/><circle cx="88" cy="127" r="10" fill="none" stroke="#f5821f" stroke-width="2.2"/><path d="M88 121.5 v7 M84.8 124.3 l3.2 -3.2 3.2 3.2" stroke="#14244B" stroke-width="1.7" fill="none" stroke-linecap="round"/><path d="M84 126.5 v4 a1.5 1.5 0 0 0 1.5 1.5 h5 a1.5 1.5 0 0 0 1.5 -1.5 v-4" stroke="#14244B" stroke-width="1.7" fill="none" stroke-linecap="round"/>',
    'i-sheet': '<rect x="14" y="4" width="92" height="142" rx="14" fill="#f2f3f7" stroke="#c9cfdd" stroke-width="2"/><rect x="20" y="34" width="80" height="112" rx="12" fill="#fff" stroke="#d8dde9"/><rect x="28" y="48" width="46" height="5" rx="2.5" fill="#d8dde9"/><rect x="28" y="64" width="56" height="5" rx="2.5" fill="#d8dde9"/><rect x="24" y="78" width="72" height="24" rx="8" fill="#fff4e8" stroke="#f5821f" stroke-width="1.8"/><text x="60" y="93.5" font-size="7" text-anchor="middle" fill="#14244B" font-weight="bold">افزودن به صفحه‌ی اصلی</text><rect x="28" y="114" width="50" height="5" rx="2.5" fill="#d8dde9"/><rect x="28" y="128" width="42" height="5" rx="2.5" fill="#d8dde9"/>',
    'i-add': frame + '<rect x="20" y="14" width="34" height="13" rx="6.5" fill="#fff4e8" stroke="#f5821f" stroke-width="1.6"/><text x="37" y="23.5" font-size="7.5" text-anchor="middle" fill="#14244B" font-weight="bold">افزودن</text><rect x="24" y="44" width="22" height="22" rx="6" fill="#14244B"/><text x="35" y="59" font-size="11" text-anchor="middle" fill="#fff" font-weight="bold" font-family="sans-serif">M</text><rect x="52" y="50" width="42" height="5" rx="2.5" fill="#d8dde9"/><rect x="52" y="59" width="30" height="5" rx="2.5" fill="#e6eaf2"/><rect x="24" y="80" width="72" height="5" rx="2.5" fill="#e6eaf2"/><rect x="24" y="92" width="60" height="5" rx="2.5" fill="#e6eaf2"/>'
  };
  return '<svg viewBox="0 0 120 150" aria-hidden="true">' + (arts[kind] || '') + '</svg>';
}

function insStepHTML(n, title, body, art) {
  var nums = ['۱', '۲', '۳', '۴', '۵'];
  return '<div class="ins-step"><span class="ins-num">' + nums[n - 1] + '</span>' +
    '<div class="ins-step-body"><h3>' + title + '</h3><p>' + body + '</p></div>' +
    '<div class="ins-art">' + insArt(art) + '</div></div>';
}

function renderInstall(v) {
  var url = '<span class="ins-url" dir="ltr">museenglishapp.com</span>';
  var android =
    insStepHTML(1, 'سایت رو توی کروم باز کن', 'مرورگر <b>کروم (Chrome)</b> رو باز کن و آدرس ' + url + ' رو بنویس و وارد سایت شو.', 'a-open') +
    insStepHTML(2, 'روی سه‌نقطه‌ی بالای صفحه بزن', 'بالای صفحه، سمت راست نوار آدرس، روی علامت <b>سه‌نقطه (⋮)</b> بزن تا منوی کروم باز بشه.', 'a-dots') +
    insStepHTML(3, '«نصب برنامه» رو انتخاب کن', 'توی منویی که باز می‌شه، گزینه‌ی <b>«نصب برنامه»</b> رو پیدا کن و روش بزن. (توی بعضی گوشی‌ها اسمش <b>«افزودن به صفحه‌ی اصلی»</b> هست.)', 'a-menu') +
    insStepHTML(4, 'روی «نصب» بزن', 'یه پنجره باز می‌شه که آیکون و اسم اپ رو نشون می‌ده. روی دکمه‌ی <b>«نصب»</b> بزن و چند ثانیه صبر کن.', 'a-dialog') +
    insStepHTML(5, 'تمومه! 🎉', 'آیکون <b>Muse English</b> حالا روی صفحه‌ی اصلی گوشیته. از این به بعد کافیه روی همون آیکون بزنی؛ اپ تمام‌صفحه باز می‌شه.', 'home');
  var ios =
    insStepHTML(1, 'سایت رو توی سافاری باز کن', 'مرورگر <b>سافاری (Safari)</b> رو باز کن و آدرس ' + url + ' رو بنویس و وارد سایت شو.', 'i-open') +
    insStepHTML(2, 'روی دکمه‌ی اشتراک‌گذاری بزن', 'پایین صفحه، روی آیکون <b>اشتراک‌گذاری</b> بزن: یه مربع که یه فلش رو به بالا ازش بیرون اومده.', 'i-share') +
    insStepHTML(3, '«افزودن به صفحه‌ی اصلی» رو پیدا کن', 'یه لیست از پایین باز می‌شه. لیست رو یکم بکش بالا و روی <b>«افزودن به صفحه‌ی اصلی»</b> (Add to Home Screen) بزن.', 'i-sheet') +
    insStepHTML(4, 'روی «افزودن» بزن', 'بالای صفحه‌ی جدید، روی <b>«افزودن» (Add)</b> بزن. اسم و آیکون اپ رو همون‌جا می‌بینی؛ دست نزن، خودش درسته.', 'i-add') +
    insStepHTML(5, 'تمومه! 🎉', 'آیکون <b>Muse English</b> حالا روی صفحه‌ی اصلی آیفونته. از این به بعد روی همون آیکون بزن؛ اپ تمام‌صفحه و بدون نوار مرورگر باز می‌شه.', 'home');

  var ua = '';
  try { ua = navigator.userAgent || ''; } catch (e) {}
  var isIOS = /iphone|ipad|ipod/i.test(ua);
  var standalone = false;
  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) standalone = true;
    if (window.navigator && window.navigator.standalone) standalone = true;
  } catch (e) {}

  v.innerHTML = '<div class="ins-wrap" dir="rtl" lang="fa">' +
    '<h1 class="ins-title">📲 نصب اپ Muse English</h1>' +
    '<p class="ins-intro">نصبش فقط ۳۰ ثانیه طول می‌کشه و نیازی به اپ‌استور یا گوگل‌پلی نداره. آیکون اپ میاد روی صفحه‌ی اصلی گوشیت و از اون به بعد، اپ تمام‌صفحه و سریع باز می‌شه.</p>' +
    (standalone ? '<div class="ins-done">✅ اپ همین حالا روی گوشی تو نصبه! داری از داخل خود اپ این صفحه رو می‌بینی.</div>' : '') +
    '<div class="ins-tabs">' +
    '<button type="button" class="ins-tab' + (isIOS ? '' : ' on') + '" data-ins-tab="android">🤖 اندروید (کروم)</button>' +
    '<button type="button" class="ins-tab' + (isIOS ? ' on' : '') + '" data-ins-tab="ios">🍎 آیفون (سافاری)</button>' +
    '</div>' +
    '<div class="ins-platform' + (isIOS ? ' hidden' : '') + '" data-ins-platform="android"><h2 class="ins-h2">نصب روی اندروید — با مرورگر کروم</h2>' + android + '</div>' +
    '<div class="ins-platform' + (isIOS ? '' : ' hidden') + '" data-ins-platform="ios"><h2 class="ins-h2">نصب روی آیفون — با مرورگر سافاری</h2>' +
    '<p class="ins-note">⚠️ مهم: روی آیفون نصب فقط با <b>سافاری</b> ممکنه؛ کرومِ آیفون این گزینه رو نداره.</p>' + ios + '</div>' +
    '<div class="ins-faq"><h2 class="ins-h2">سؤالات پرتکرار</h2>' +
    '<details><summary>چرا نصب کنم؟ چه فرقی با سایت داره؟</summary><p>با نصب کردن، اپ مثل یه برنامه‌ی واقعی روی گوشیته: با یه ضربه از صفحه‌ی اصلی باز می‌شه، تمام‌صفحه‌ست، سریع‌تر لود می‌شه و حجم خیلی کمی می‌گیره. درس‌ها و حسابت دقیقاً همون‌های سایت هستن.</p></details>' +
    '<details><summary>از اپ‌استور یا گوگل‌پلی هم هست؟</summary><p>نه — Muse English از خودِ سایت نصب می‌شه و همیشه آخرین نسخه رو داری؛ برای آپدیت لازم نیست دوباره دانلود کنی.</p></details>' +
    '<details><summary>نصب نشد، چیکار کنم؟</summary><p>مطمئن شو از مرورگر درست استفاده می‌کنی: اندروید با کروم و آیفون فقط با سافاری. اگه گزینه‌ی نصب رو پیدا نکردی، مرورگرت رو آپدیت کن و دوباره امتحان کن. باز هم نشد؟ از بخش <a href="#/support">پشتیبانی</a> بهمون پیام بده.</p></details>' +
    '</div></div>';

  v.querySelectorAll('[data-ins-tab]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var p = btn.getAttribute('data-ins-tab');
      v.querySelectorAll('[data-ins-tab]').forEach(function (b) { b.classList.toggle('on', b === btn); });
      v.querySelectorAll('[data-ins-platform]').forEach(function (s) { s.classList.toggle('hidden', s.getAttribute('data-ins-platform') !== p); });
    });
  });
}
