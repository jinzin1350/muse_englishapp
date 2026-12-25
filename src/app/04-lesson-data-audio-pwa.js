/* ---------------- lesson progress: lightweight per-user localStorage ----------------
   Tracks which steps of each daily lesson the learner has engaged with.
   Steps: words → quiz (reward!) → bonus: podcast → shadowing → grammar. */
const STEPS = ['words', 'quiz', 'podcast', 'shadowing'];
/* Task 4 (2026-11-12): lessons may have no podcast (A1) and may carry Persian
   help (shadowing.transcript_fa, words[].example_fa). Steps/visibility derive
   from the manifest so old and new formats both work. */
function lessonHasPodcast(m) { return !!(m && m.podcast && m.podcast.audio); }
function stepsForLesson(m) { return lessonHasPodcast(m) ? STEPS : STEPS.filter(function (x) { return x !== 'podcast'; }); }
function stepsForDate(dateStr) {
  const m = (state.lessons || []).find(function (x) { return x.date === dateStr; });
  return m ? stepsForLesson(m) : STEPS;
}
function lessonHasFaTr(m) {
  if (!m) return false;
  if (m.shadowing && m.shadowing.transcript_fa) return true;
  return (m.words || []).some(function (w) { return !!w.example_fa; });
}
function faTrVisible(m) {
  const lvl = normalizeLevel(m && m.level);
  if (lvl === 'a1' || lvl === 'a2') return true;
  if (lvl === 'b1') return !!state.lessonFaShow;
  return false;
}
function faToggleBtn(m) {
  if (normalizeLevel(m && m.level) !== 'b1' || !lessonHasFaTr(m)) return '';
  return '<button class="btn btn-ghost btn-sm lesson-fa-toggle" data-action="toggle-lesson-fa">' +
    (state.lessonFaShow ? 'Hide Persian translation' : 'Show Persian translation') + '</button>';
}
const STEP_LABELS = { words: 'Words', podcast: 'Podcast', shadowing: 'Shadowing', grammar: 'Grammar', quiz: 'Quiz' };
function progressKey() {
  return 'ela_progress_' + (state.user ? state.user.email : 'anon');
}
function getAllProgress() {
  try { return JSON.parse(localStorage.getItem(progressKey()) || '{}'); }
  catch (e) { return {}; }
}
function getDayProgress(dateStr) {
  const all = getAllProgress();
  return all[dateStr] || {};
}
function markStep(dateStr, step, extra) {
  if (!dateStr || STEPS.indexOf(step) === -1) return;
  try {
    const all = getAllProgress();
    const day = all[dateStr] || {};
    day[step] = extra === undefined ? true : extra;
    day.updatedAt = Date.now();
    all[dateStr] = day;
    localStorage.setItem(progressKey(), JSON.stringify(all));
    refreshQuests();
    /* Streak rule (Alireza, 2026-10-14): a streak day counts when the words
       were genuinely read AND the quiz is done — words + quiz only, not
       all 5 steps — and only for today's lesson. */
    if (dateStr === todayStr() && !day.streakRecorded && day.words && day.quiz) {
      day.streakRecorded = true;
      localStorage.setItem(progressKey(), JSON.stringify(all));
      /* 7-day streak bonus (2026-10-16 fix): awarded ONCE when a genuine 7-day
         streak completes — the milestone coming back from recordStreakDay —
         never per app open. Ref pins streak start + length, so each 7/14/21…
         milestone awards exactly once per unbroken streak. */
      try {
        recordStreakDay().then(function (r) {
          if (r && r.ok && r.milestone && r.current_streak) {
            const start = new Date();
            start.setDate(start.getDate() - (r.current_streak - 1));
            awardPoints('streak_7', 50, 'streak-' + fmtDate(start) + '-' + r.current_streak);
          }
        }).catch(function () {});
      } catch (e) {}
    }
    /* Cross-device sync of lesson progress (2026-11-18, Alireza's order):
       debounced push of the whole progress blob to user_kv; the pull side
       merges per date, so studying on any device counts everywhere. */
    try { kvSchedulePush('ela_progress_v1'); } catch (e) {}
    /* Class promo bar copy follows lesson progress (28-teachers.js). */
    try { classPromoSync(); } catch (e) {}
  } catch (e) {}
}
function dayDoneCount(dateStr) {
  const d = getDayProgress(dateStr);
  return stepsForDate(dateStr).filter(function (s) { return !!d[s]; }).length;
}
function nextStep(dateStr) {
  const d = getDayProgress(dateStr);
  const steps = stepsForDate(dateStr);
  for (let i = 0; i < steps.length; i++) {
    if (!d[steps[i]]) return steps[i];
  }
  return null;
}
function hasAnyQuizDone() {
  const all = getAllProgress();
  return Object.keys(all).some(function (k) { return !!(all[k] && all[k].quiz); });
}

/* ---------------- audio engine (one shared element) ---------------- */
const player = {
  el: new Audio(),
  src: null,
  title: ''
};

function playerUI() {
  const has = !!player.src;
  $('#mini-player').classList.toggle('hidden', !has);
  const playing = has && !player.el.paused;
  const timg = $('#mp-toggle-img');
  if (timg) timg.src = playing ? 'media/podcast/btn-pause.webp' : 'media/podcast/btn-play.webp';
  $('#mp-title').textContent = player.title || '—';
  const cover = $('#mp-cover');
  if (cover) cover.src = (player.src && /podcast\.mp3/i.test(player.src))
    ? 'media/podcast/mascot-96.webp' : 'media/podcast/note-96.webp';
}

function refreshTrackCards() {
  const dur = player.el.duration || 0;
  const cur = player.el.currentTime || 0;
  const pct = dur ? (cur / dur) * 100 : 0;
  const mpBar = $('#mp-bar');
  if (mpBar) mpBar.style.width = pct + '%';
  const mpProg = $('#mp-progress');
  if (mpProg) mpProg.setAttribute('aria-valuenow', Math.round(pct));
  const mpTime = $('#mp-time');
  if (mpTime) mpTime.textContent = fmtTime(cur);
  const mpDur = $('#mp-dur');
  if (mpDur) mpDur.textContent = fmtTime(dur);
  $$('[data-audio-card]').forEach(function (card) {
    const active = card.getAttribute('data-src') === player.src;
    const playing = active && !player.el.paused;
    card.classList.toggle('is-playing', playing);
    const bar = $('.progress > div', card);
    const tcur = $('.t-cur', card);
    const tbtn = $('.play-btn', card);
    if (bar) bar.style.width = (active ? pct : 0) + '%';
    if (tcur) tcur.textContent = active ? fmtTime(cur) : '0:00';
    if (tbtn && !tbtn.disabled) tbtn.textContent = playing ? '⏸' : '▶';
  });
  $$('.speed-btn').forEach(function (b) {
    b.classList.toggle('active', parseFloat(b.getAttribute('data-rate')) === player.el.playbackRate);
  });
}

function toggleTranscript(btn) {
  const card = btn.closest('[data-audio-card]');
  const panel = card && card.querySelector('.transcript-panel');
  if (!panel) return;
  if (panel.classList.contains('hidden')) {
    panel.classList.remove('hidden');
    btn.textContent = '📝 Hide transcript';
    if (!panel.dataset.loaded) {
      panel.textContent = 'Loading transcript…';
      fetch(btn.getAttribute('data-transcript')).then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        return r.text();
      }).then(function (t) {
        panel.dataset.loaded = '1';
        panel.innerHTML = '<p>' + esc(t.trim()).replace(/\n\s*\n/g, '</p><p>').replace(/\n/g, '<br>') + '</p>';
        trySyncTranscript(panel, btn.getAttribute('data-transcript'));
      }).catch(function () { panel.textContent = 'Could not load the transcript.'; });
    }
  } else {
    panel.classList.add('hidden');
    btn.textContent = '📝 Transcript';
  }
}

/* ---- Synced (karaoke) podcast transcript — Alireza, 2026-10-25 ----
   Timings live next to the episode (podcast-timings.json, generated by
   ~/workspace/bin/podcast-timings.py from real silence boundaries in the
   audio). Episodes without a timings file keep the plain transcript.
   The active sentence is highlighted as the audio plays; tapping a
   sentence seeks there. */
function txTimingsUrl(transcriptUrl) {
  if (!transcriptUrl || transcriptUrl.indexOf('podcast-transcript.txt') === -1) return null;
  return transcriptUrl.replace('podcast-transcript.txt', 'podcast-timings.json?v=2');
}
function trySyncTranscript(panel, transcriptUrl) {
  const tu = txTimingsUrl(transcriptUrl);
  if (!tu || panel.dataset.txTried) return;
  panel.dataset.txTried = '1';
  fetch(tu).then(function (r) {
    if (!r.ok) throw new Error('no timings');
    return r.json();
  }).then(function (data) {
    if (!data || !Array.isArray(data.s) || !data.s.length) return;
    renderTxSynced(panel, data.s);
  }).catch(function () { /* plain transcript stays */ });
}
function renderTxSynced(panel, rows) {
  let html = '<div class="tx-hint">✨ Synced transcript — tap any sentence to play from there</div>';
  let curSp = null, open = false;
  rows.forEach(function (row, i) {
    const sp = row[1] || '', x = row[2] || '';
    if (sp !== curSp) {
      if (open) html += '</div>';
      html += '<div class="tx-line">' + (sp ? '<span class="tx-sp">' + esc(sp) + ':</span> ' : '');
      curSp = sp; open = true;
    }
    html += '<span class="tx-s" data-t="' + row[0] + '" data-i="' + i + '">' + esc(x) + '</span> ';
  });
  if (open) html += '</div>';
  panel.innerHTML = html;
  panel.classList.add('tx-synced');
  panel._tx = { rows: rows, idx: -1 };
  panel.addEventListener('click', function (e) {
    const s = e.target && e.target.closest ? e.target.closest('.tx-s') : null;
    if (s) txSeekTo(panel, parseFloat(s.getAttribute('data-t')) || 0);
  });
  syncTxTick();
}
function txCardSrc(panel) {
  const card = panel.closest('[data-audio-card]');
  const btn = card && card.querySelector('[data-action="play-track"]');
  return btn ? btn.getAttribute('data-src') : null;
}
function txSameSrc(a, b) {
  if (!a || !b) return false;
  const norm = function (u) {
    return decodeURIComponent(String(u)).replace(/^https?:\/\/[^/]+/, '').replace(/^\//, '');
  };
  const na = norm(a), nb = norm(b);
  return nb === na || nb.endsWith('/' + na) || na.endsWith('/' + nb);
}
function txSeekTo(panel, t) {
  const src = txCardSrc(panel);
  if (!src) return;
  const seek = function () {
    try { player.el.currentTime = t; } catch (e) {}
    if (player.el.paused) { try { player.el.play(); } catch (e) {} }
    syncTxTick();
  };
  if (txSameSrc(src, player.src)) { seek(); return; }
  const card = panel.closest('[data-audio-card]');
  const btn = card && card.querySelector('[data-action="play-track"]');
  if (!btn) return;
  btn.click();
  const iv = setInterval(function () {
    if (txSameSrc(src, player.src) && player.el.readyState >= 1) { clearInterval(iv); seek(); }
  }, 200);
  setTimeout(function () { clearInterval(iv); }, 4000);
}
function syncTxTick() {
  const panels = document.querySelectorAll('.transcript-panel.tx-synced');
  if (!panels.length) return;
  panels.forEach(function (panel) {
    if (!panel._tx || panel.classList.contains('hidden')) return;
    const spans = panel.querySelectorAll('.tx-s');
    if (!txSameSrc(txCardSrc(panel), player.src)) {
      if (panel._tx.idx !== -1) {
        panel._tx.idx = -1;
        spans.forEach(function (s) { s.classList.remove('on'); });
      }
      return;
    }
    const t = player.el.currentTime || 0;
    const rows = panel._tx.rows;
    let lo = 0, hi = rows.length - 1, idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid][0] <= t) { idx = mid; lo = mid + 1; } else hi = mid - 1;
    }
    if (idx === panel._tx.idx) return;
    panel._tx.idx = idx;
    spans.forEach(function (s) {
      s.classList.toggle('on', parseInt(s.getAttribute('data-i'), 10) === idx);
    });
    if (idx >= 0 && spans[idx]) {
      const pr = panel.getBoundingClientRect(), sr = spans[idx].getBoundingClientRect();
      if (sr.top < pr.top + 30 || sr.bottom > pr.bottom - 30) {
        panel.scrollTo({ top: panel.scrollTop + (sr.top - pr.top) - 60, behavior: 'smooth' });
      }
    }
  });
}

function closePlayer() {
  try { player.el.pause(); } catch (e) {}
  player.src = null;
  player.title = '';
  playerUI();
}

/* Click / tap on the mini-player progress bar seeks (the lesson audio is
   pre-downloaded as a blob, so seeking is instant). */
function seekFromEvent(e) {
  const bar = $('#mp-progress');
  if (!bar || !player.src) return;
  const dur = player.el.duration;
  if (!dur || !isFinite(dur)) return;
  const r = bar.getBoundingClientRect();
  const x = (e.touches && e.touches[0] ? e.touches[0].clientX : e.clientX);
  const ratio = Math.min(1, Math.max(0, (x - r.left) / r.width));
  try { player.el.currentTime = ratio * dur; } catch (err) {}
  refreshTrackCards();
}

function playTrack(src, title) {
  if (!src) return;
  if (player.src === src) {
    if (player.el.paused) player.el.play().catch(function () {});
    else player.el.pause();
  } else {
    player.src = src;
    player.title = title || 'Audio';
    player.el.src = playableSrc(src);
    player.el.play().catch(function () {});
  }
  playerUI();
}

/* Pre-download the lesson podcast as a Blob as soon as the lesson opens.
   The static host does not honor HTTP Range requests, so the browser can only
   seek inside audio data it has fully downloaded (a seek past the buffered
   point restarts the track from the beginning). A Blob URL hands the shared
   player the whole file locally, so forward/back seek always works, instantly.
   Only swaps the player while it is not playing; never interrupts playback. */
function checkWarmOk(res) {
  if (!res.ok) throw new Error('bad status ' + res.status);
  return res;
}

/* Get the full podcast bytes: persistent Cache Storage first (stays on the
   phone across sessions, works offline), network fetch as fallback. */
function getWarmBlob(url) {
  if (!('caches' in window)) return fetch(url).then(checkWarmOk).then(function (r) { return r.blob(); });
  return caches.open('podcast-v1').then(function (cache) {
    return cache.match(url).then(function (hit) {
      if (hit) return hit.blob();
      return fetch(url).then(checkWarmOk).then(function (res) {
        try { cache.put(url, res.clone()); } catch (e) {}
        return res.blob();
      });
    });
  });
}

function warmPodcast(m) {
  try {
    if (!m || !m.podcast || !m.podcast.audio || !window.fetch || !window.URL) return;
    // Respect the OS/browser data-saver: no pre-download then.
    try {
      const conn = navigator.connection || navigator.webkitConnection;
      if (conn && conn.saveData) return;
    } catch (e) {}
    const url = m.podcast.audio, date = m.date;
    if (player._warmDate === date) return; // already warming / warmed this lesson
    player._warmDate = date;
    player._warmPending = url;
    const done = function () { if (player._warmPending === url) player._warmPending = null; };
    player._warmPromise = getWarmBlob(url).then(function (blob) {
      done();
      if (!blob || !blob.size) return;
      if (!state.lesson || state.lesson.date !== date) return; // moved on
      if (!player.el.paused) return; // never interrupt playback
      const t = player.el.currentTime || 0;
      if (player.src && t > 0.5) return; // real progress on a stream: leave it
      setWarmBlob(url, URL.createObjectURL(blob));
      player.src = url; // logical src stays the real URL (card matching)
      player.title = m.podcast.title || 'Podcast';
      player.el.src = player._blobUrl;
      playerUI();
    }).catch(function () { done(); /* offline/failed: normal progressive play */ });
  } catch (e) {}
}

/* If the podcast is still downloading, hold the seek until the full file is
   ready, then seek on it (instant). Otherwise the seek could land past the
   downloaded point and restart the track. */
function seekWhenReady(card, fn) {
  const src = card.getAttribute('data-src');
  if (player._warmPending === src && player._warmPromise) {
    player._warmPromise.then(function () { fn(); });
    return true;
  }
  return false;
}

/* ---------------- PWA install prompt (Android + iOS) ---------------- */
let pwaDeferredPrompt = null;
/* PAUSED 2026-11-26 (Alireza): no install pop-ups shown on their own until he decides.
   Off: the intro "What can Muse English do? + Install" pop-up (12-onboarding.js),
   the bottom install banner (#pwa-prompt) and the iPhone sheet on first launch.
   Still on: the home "how to install" card and the install guide, which only
   open when the learner taps them. Set to false to bring the pop-ups back. */
const INSTALL_POPUPS_OFF = true;

function pwaIsIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent || '') && !window.MSStream;
}
function pwaIsStandalone() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true;
}
function pwaSnoozed() {
  try {
    const v = JSON.parse(localStorage.getItem('pwa_prompt') || '{}');
    return !!(v.dismissed && (Date.now() - v.dismissed < 7 * 24 * 3600 * 1000));
  } catch (e) { return false; }
}
function pwaSnooze() {
  try { localStorage.setItem('pwa_prompt', JSON.stringify({ dismissed: Date.now() })); } catch (e) {}
}
/* Install guide (2026-11-16, Alireza's order): many learners still struggle to
   install the app, so Home carries a banner right under the streak banner
   that opens a step-by-step install guide (Android / iPhone) with a support
   escape hatch. Hidden once the app runs installed (standalone). */
function installBannerHTML() {
  if (!state.user || state.user.demo || pwaIsStandalone()) return '';
  const fa = uiLang() === 'fa';
  return '<button type="button" class="install-banner" data-action="install-guide">' +
    '<span class="install-banner-ico" aria-hidden="true">📲</span>' +
    '<span class="install-banner-txt"><b>' + (fa ? 'آموزش نصب اپ میوز' : 'How to install the Muse app') + '</b>' +
    '<span>' + (fa ? 'اپ رو روی صفحهٔ گوشی‌ت بذار — با یه لمس باز می‌شه' : 'Put Muse on your home screen — one tap to open') + '</span></span>' +
    '<span class="install-banner-arrow" aria-hidden="true">›</span></button>';
}
/* Install guide v2 (Claude, 2026-11-25, Alireza's order): the big orange
   "Install the app" button misled people. It did nothing whenever the browser
   gives no one-tap install (in-app browsers, iPhone, already installed), so
   learners tapped it 4x and gave up. Now the guide leads with the steps for
   THIS browser (install happens from the browser's own menu); the one-tap
   button only appears when the browser really offers it, and is styled as an
   optional shortcut, not the way to install. In-app browsers (Instagram,
   Telegram, Facebook, WebViews) get "open in Chrome/Safari first" + copy link. */
function pwaEnv() {
  const ua = navigator.userAgent || '';
  const os = pwaIsIos() ? 'ios' : /android/i.test(ua) ? 'android'
    : /windows|macintosh|cros|linux/i.test(ua) ? 'desktop' : 'other';
  const inapp = /instagram/i.test(ua) ? 'instagram' : /FBAN|FBAV|FB_IAB/i.test(ua) ? 'facebook'
    : /telegram/i.test(ua) ? 'telegram' : (os === 'android' && /; wv\)/i.test(ua)) ? 'webview' : '';
  const browser = inapp ? 'inapp-' + inapp : /SamsungBrowser/i.test(ua) ? 'samsung'
    : /firefox|fxios/i.test(ua) ? 'firefox' : /edg\//i.test(ua) ? 'edge' : /OPR\/|opera/i.test(ua) ? 'opera'
    : /crios|chrome|chromium/i.test(ua) ? 'chrome' : /safari/i.test(ua) ? 'safari' : 'other';
  return { os: os, browser: browser, inapp: inapp };
}
function instKey(k) { return '<span class="inst-key" dir="ltr">' + k + '</span>'; }
function instSteps(kind, fa) {
  const S = {
    chrome: fa
      ? ['روی ' + instKey('⋮') + ' کروم بزن. بالا یا پایین صفحه‌ست، کنار آدرس سایت.',
         '«نصب برنامه» یا «افزودن به صفحهٔ اصلی» رو انتخاب کن <span class="muted" dir="ltr">(Install app / Add to Home screen)</span>',
         'روی «نصب» بزن <span class="muted" dir="ltr">(Install)</span>']
      : ['Tap Chrome’s ' + instKey('⋮') + ' menu, at the top or bottom of the screen next to the address.',
         'Choose “Install app” or “Add to Home screen”.', 'Tap “Install”.'],
    samsung: fa
      ? ['روی ' + instKey('☰') + ' پایین صفحه بزن.',
         '«افزودن صفحه به» رو انتخاب کن <span class="muted" dir="ltr">(Add page to)</span>',
         '«صفحهٔ اصلی» رو بزن <span class="muted" dir="ltr">(Home screen)</span>']
      : ['Tap ' + instKey('☰') + ' at the bottom of the screen.', 'Choose “Add page to”.', 'Tap “Home screen”.'],
    other: fa
      ? ['منوی مرورگر رو باز کن (' + instKey('⋮') + ' یا ' + instKey('☰') + ').',
         '«نصب» یا «افزودن به صفحهٔ اصلی» رو انتخاب کن <span class="muted" dir="ltr">(Install / Add to Home screen)</span>',
         'تأیید کن. اگه این گزینه نبود، سایت رو توی کروم باز کن.']
      : ['Open the browser menu (' + instKey('⋮') + ' or ' + instKey('☰') + ').',
         'Choose “Install” or “Add to Home screen”.', 'Confirm. If the option is missing, open the site in Chrome.'],
    ios: fa
      ? ['توی سافاری، روی دکمهٔ اشتراک‌گذاری ' + instKey('⬆︎') + ' بزن <span class="muted" dir="ltr">(Share)</span>',
         '«افزودن به صفحهٔ اصلی» رو انتخاب کن. اگه ندیدیش، کمی پایین برو <span class="muted" dir="ltr">(Add to Home Screen)</span>',
         'روی «افزودن» بزن <span class="muted" dir="ltr">(Add)</span>']
      : ['In Safari, tap the Share button ' + instKey('⬆︎') + '.', 'Choose “Add to Home Screen” (scroll down if you don’t see it).', 'Tap “Add”.'],
    desktop: fa
      ? ['توی نوار آدرس کروم یا اج، روی آیکون نصب ' + instKey('⊕') + ' بزن. یا از منوی ' + instKey('⋮') + ' گزینهٔ «نصب Muse English» رو بزن.',
         'روی «نصب» بزن <span class="muted" dir="ltr">(Install)</span>']
      : ['In Chrome or Edge, click the install icon ' + instKey('⊕') + ' in the address bar, or choose “Install Muse English” from the ' + instKey('⋮') + ' menu.',
         'Click “Install”.']
  };
  return '<ol class="inst-steps">' + S[kind].map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>';
}
function showInstallGuide() {
  const fa = uiLang() === 'fa';
  const env = pwaEnv();
  const canPrompt = !!pwaDeferredPrompt && !env.inapp;
  const T = function (f, e) { return fa ? f : e; };
  const kind = env.os === 'ios' ? 'ios' : env.os === 'desktop' ? 'desktop'
    : env.browser === 'samsung' ? 'samsung' : env.browser === 'chrome' ? 'chrome' : 'other';
  const title = {
    ios: T('🍎 آیفون (سافاری)', '🍎 iPhone (Safari)'), chrome: T('🤖 اندروید (کروم)', '🤖 Android (Chrome)'),
    samsung: T('🤖 اینترنت سامسونگ', '🤖 Samsung Internet'), other: T('🤖 اندروید', '🤖 Android'),
    desktop: T('💻 کامپیوتر', '💻 Computer')
  };
  const others = ['chrome', 'samsung', 'ios', 'desktop'].filter(function (k) { return k !== kind; });
  let main;
  if (env.inapp) {
    main = '<div class="inst-warn">' + T(
      'الان سایت توی مرورگرِ داخلِ یه برنامهٔ دیگه (مثل اینستاگرام یا تلگرام) باز شده، و از اینجا نصب نمیشه. اول سایت رو توی ' + (env.os === 'ios' ? 'سافاری' : 'کروم') + ' باز کن:',
      'This page is open inside another app (like Instagram or Telegram), and it can’t be installed from here. Open it in ' + (env.os === 'ios' ? 'Safari' : 'Chrome') + ' first:') + '</div>' +
      '<ol class="inst-steps"><li>' + T('روی ' + instKey('⋯') + ' یا ' + instKey('⋮') + ' بالای صفحه بزن و «باز کردن در مرورگر» رو انتخاب کن <span class="muted" dir="ltr">(Open in browser)</span>',
        'Tap ' + instKey('⋯') + ' or ' + instKey('⋮') + ' at the top and choose “Open in browser”.') + '</li>' +
      '<li>' + T('یا لینک رو کپی کن و توی مرورگر بازش کن:', 'Or copy the link and open it in your browser:') + '</li></ol>' +
      '<button class="inst-btn inst-btn-soft" data-inst="copy">🔗 ' + T('کپی لینک سایت', 'Copy the site link') + '</button>' +
      '<p class="muted inst-small">' + T('بعد از باز شدن توی مرورگر، دوباره همین راهنما رو باز کن.', 'Once it’s open in the browser, open this guide again.') + '</p>';
  } else {
    main = '<div class="inst-sec">' + title[kind] + '</div>' + instSteps(kind, fa);
    /* 2026-12-24: Chrome falls back to "Create shortcut" when it can't install on that phone (e.g. Google's
       install service is unreachable). The shortcut still works, so say so instead of leaving people stuck. */
    if (kind === 'chrome') main += '<p class="muted inst-small">' + T(
      'اگه کروم به‌جای «نصب» فقط «ساخت میان‌بر» نشون داد <span dir="ltr">(Create shortcut)</span>، همون رو بزن: آیکون میوز روی صفحهٔ گوشی میاد و با یه لمس سایت رو باز می‌کنه.',
      'If Chrome only offers “Create shortcut” instead of “Install”, tap it: the Muse icon still goes on your home screen and opens the site with one tap.') + '</p>';
  }
  const quick = canPrompt
    ? '<div class="inst-quick"><span>' + T('روی گوشی تو یه راه کوتاه‌تر هم هست:', 'Your browser also offers a shortcut:') + '</span>' +
      '<button class="inst-link" data-action="install-now">⚡ ' + T('نصب مستقیم با یه لمس', 'One-tap install') + '</button></div>'
    : '';
  const more = '<details class="inst-more"><summary>' + T('گوشی یا مرورگرت فرق داره؟', 'Different phone or browser?') + '</summary>' +
    others.map(function (k) { return '<div class="inst-sec">' + title[k] + '</div>' + instSteps(k, fa); }).join('') + '</details>';
  const html = '<div class="inst" style="text-align:start"' + (fa ? ' dir="rtl"' : '') + '>' +
    '<h3 style="margin:0 0 6px;font-size:19px;">📲 ' + T('آموزش نصب اپ میوز', 'How to install the Muse app') + '</h3>' +
    '<p class="muted" style="margin:0;line-height:1.8">' + T(
      'نصب از <b>منوی مرورگرت</b> انجام میشه. این مراحل رو برو تا آیکون میوز بیاد روی صفحهٔ گوشی‌ت و همیشه با یه لمس باز بشه.',
      'You install it from <b>your browser’s menu</b>. Follow these steps and the Muse icon will sit on your home screen, one tap away.') + '</p>' +
    main + quick + more +
    '<p class="muted" style="margin:14px 0 0;line-height:1.8">' + T('جایی گیر کردی؟ به پشتیبانی پیام بده 💬', 'Stuck somewhere? Message support 💬') + '</p>' +
    '<button class="inst-btn inst-btn-soft" data-action="install-support">💬 ' + T('پیام به پشتیبانی', 'Message support') + '</button>' +
    '<button class="inst-btn inst-btn-ghost" data-action="modal-close">' + T('بستن', 'Close') + '</button>' +
    '</div>';
  const ov = showModal(html);
  const cp = ov.querySelector('[data-inst="copy"]');
  if (cp) cp.addEventListener('click', function () {
    const url = window.location.origin + '/';
    const done = function () { cp.textContent = '✅ ' + T('کپی شد', 'Copied'); };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(url).then(done, function () { window.prompt('', url); }); }
      else { window.prompt('', url); }
    } catch (e) {}
    try { trackEvent('install_guide', { action: 'copy_link', browser: env.browser }); } catch (e) {}
  });
  try { trackEvent('install_guide', { action: 'open', ios: env.os === 'ios', os: env.os, browser: env.browser, can_prompt: canPrompt ? 1 : 0 }); } catch (e) {}
}
function installNowFromGuide() {
  try { trackEvent('install_guide', { action: 'install', can_prompt: pwaDeferredPrompt ? 1 : 0 }); } catch (e) {}
  if (pwaIsIos()) {
    closeModal();
    const sheet = document.getElementById('pwa-ios');
    if (sheet) sheet.classList.remove('hidden');
    return;
  }
  if (pwaDeferredPrompt) {
    const dp = pwaDeferredPrompt;
    pwaDeferredPrompt = null;
    dp.prompt();
    dp.userChoice.then(function (c) {
      pwaTrackChoice(c, 'guide');
      pwaHideBanner();
      pwaSnooze();
      closeModal();
    }).catch(function () {});
  } else {
    /* The shortcut is gone (already used once): drop the button, the steps above still work. */
    const q = document.querySelector('#app-modal .inst-quick');
    if (q) q.remove();
  }
}
/* ---- install tracking (Claude, 2026-11-25). All rows go to app_events. ----
   app_open      {standalone 1|0, os, browser}  once a day per user per mode (installed / browser)
   pwa_installed {os, browser}                  the browser confirmed an install (Android/desktop; iPhone never reports)
   install_prompt{outcome accepted|dismissed, from banner|guide|intro}
   install_guide {action open|install|copy_link, os, browser, can_prompt} */
let _pwaOpenChecked = false, _pwaInstalledPending = false;
function pwaTrackChoice(c, from) {
  try { const env = pwaEnv(); trackEvent('install_prompt', { outcome: (c && c.outcome) || 'unknown', from: from, os: env.os, browser: env.browser }); } catch (e) {}
}
function pwaTrackInstalled() {
  if (!sb || !state.user || state.user.demo) { _pwaInstalledPending = true; return; }
  try { const env = pwaEnv(); trackEvent('pwa_installed', { os: env.os, browser: env.browser }); } catch (e) {}
}
function pwaTrackOpen() {
  if (_pwaOpenChecked || !sb || !state.user || state.user.demo) return;
  _pwaOpenChecked = true;
  if (_pwaInstalledPending) { _pwaInstalledPending = false; pwaTrackInstalled(); }
  const mode = pwaIsStandalone() ? '1' : '0', day = todayStr(), uid = String(state.user.id || '');
  let log = null;
  try { log = JSON.parse(localStorage.getItem('muse_open_log') || 'null'); } catch (e) { log = null; }
  if (!log || log.u !== uid || log.d !== day) log = { u: uid, d: day, m: {} };
  if (log.m[mode]) return;
  log.m[mode] = 1;
  try { localStorage.setItem('muse_open_log', JSON.stringify(log)); } catch (e) {}
  try { const env = pwaEnv(); trackEvent('app_open', { standalone: mode === '1' ? 1 : 0, os: env.os, browser: env.browser }); } catch (e) {}
}
function pwaShowBanner() {
  if (INSTALL_POPUPS_OFF) return;
  if (pwaIsIos()) return; /* iOS never gets the banner — it gets the guide sheet directly. */
  if (pwaIsStandalone() || pwaSnoozed()) return;
  // Never pop the install banner over the splash/loading screen — wait until
  // the first content is actually on screen.
  if (!window._appReady) {
    window._pwaRetries = (window._pwaRetries || 0) + 1;
    if (window._pwaRetries < 15) setTimeout(pwaShowBanner, 2000);
    return;
  }
  const el = $('#pwa-prompt');
  if (el) el.classList.remove('hidden');
}
function pwaHideBanner() {
  const el = $('#pwa-prompt');
  if (el) el.classList.add('hidden');
}
function pwaShowIosSheet() {
  if (INSTALL_POPUPS_OFF) return;
  if (pwaIsStandalone() || pwaSnoozed()) return;
  // Never pop the guide over the splash/loading screen — wait until
  // the first content is actually on screen.
  if (!window._appReady) {
    window._pwaIosRetries = (window._pwaIosRetries || 0) + 1;
    if (window._pwaIosRetries < 15) setTimeout(pwaShowIosSheet, 2000);
    return;
  }
  const sheet = $('#pwa-ios');
  if (sheet) sheet.classList.remove('hidden');
}
function initPwaPrompt() {
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    pwaDeferredPrompt = e;
    // Nudge shortly after the app/landing is up.
    setTimeout(pwaShowBanner, 2500);
  });
  const installBtn = $('#pwa-install');
  if (installBtn) installBtn.addEventListener('click', function () {
    if (pwaIsIos()) {
      pwaHideBanner();
      const sheet = $('#pwa-ios');
      if (sheet) sheet.classList.remove('hidden');
      return;
    }
    if (pwaDeferredPrompt) {
      pwaDeferredPrompt.prompt();
      pwaDeferredPrompt.userChoice.then(function (c) {
        pwaTrackChoice(c, 'banner');
        pwaDeferredPrompt = null;
        pwaHideBanner();
        pwaSnooze();
      }).catch(function () {});
    }
  });
  const dismissBtn = $('#pwa-dismiss');
  if (dismissBtn) dismissBtn.addEventListener('click', function () {
    pwaHideBanner();
    pwaSnooze();
  });
  const iosDone = $('#pwa-ios-done');
  if (iosDone) iosDone.addEventListener('click', function () {
    const sheet = $('#pwa-ios');
    if (sheet) sheet.classList.add('hidden');
    pwaSnooze();
  });
  const sheet = $('#pwa-ios');
  if (sheet) sheet.addEventListener('click', function (e) {
    if (e.target === sheet) { sheet.classList.add('hidden'); pwaSnooze(); }
  });
  // iOS has no beforeinstallprompt and no one-tap install: skip the banner
  // entirely and show the manual install guide directly on first launch.
  if (pwaIsIos()) {
    setTimeout(pwaShowIosSheet, 2500);
  }
  window.addEventListener('appinstalled', function () {
    pwaHideBanner();
    pwaSnooze();
    pwaTrackInstalled();
  });
}

function initAudio() {
  // 'auto': the static host does not honor HTTP Range requests, so the browser
  // can only seek inside audio data it has already downloaded. Auto preload
  // fills the buffer up front, making forward/back seek reliable.
  player.el.preload = 'auto';
  player._seekQueue = [];
  player.el.addEventListener('loadedmetadata', function () {
    const q = player._seekQueue || []; player._seekQueue = [];
    const d = player.el.duration;
    if (isFinite(d) && d > 0) q.forEach(function (fn) { fn(d); });
  });
  player.el.addEventListener('timeupdate', refreshTrackCards);
  player.el.addEventListener('play', function () { playerUI(); refreshTrackCards(); });
  player.el.addEventListener('pause', function () { playerUI(); refreshTrackCards(); });
  player.el.addEventListener('ended', function () { try { checkTrackCompletion(true); } catch (e) {} playerUI(); refreshTrackCards(); });
  player.el.addEventListener('timeupdate', function () { try { checkTrackCompletion(false); } catch (e) {} });
  player.el.addEventListener('timeupdate', function () { try { podMsTrack(); } catch (e) {} });
  player.el.addEventListener('timeupdate', function () { try { syncTxTick(); } catch (e) {} });
  player.el.addEventListener('seeked', function () { try { syncTxTick(); } catch (e) {} });
  player.el.addEventListener('ended', function () { try { podMsOnEnded(); } catch (e) {} });
  player.el.addEventListener('error', function () {
    player.title = 'Could not load audio';
    playerUI();
  });
}

async function audioAvailable(url) {
  try {
    if ('caches' in window) {
      const cache = await caches.open('podcast-v1');
      if (await cache.match(url)) return true; // on the phone: available offline
    }
  } catch (e) {}
  try {
    const r = await fetch(url, { method: 'HEAD' });
    if (r.ok) return true;
  } catch (e) {}
  // Hosts without CORS headers (e.g. the R2 public bucket holding the
  // pre-2026-10-10 lesson media) fail the fetch check even when the file
  // exists, but a media element can still load them — probe with one.
  return new Promise(function (resolve) {
    const probe = new Audio();
    let done = false;
    const finish = function (ok) {
      if (done) return;
      done = true;
      try { probe.removeAttribute('src'); probe.load(); } catch (e) {}
      resolve(ok);
    };
    probe.preload = 'metadata';
    probe.addEventListener('loadedmetadata', function () { finish(true); });
    probe.addEventListener('error', function () { finish(false); });
    setTimeout(function () { finish(false); }, 8000);
    probe.src = url;
  });
}

/* Seek & skip: shared helpers for the audio cards. */
function cardAudioTitle(card) {
  const t = card.getAttribute('data-title');
  if (t) return t;
  const el = $('.audio-title', card);
  return el ? el.textContent : 'Audio';
}

// Make this card's track the active player track (loads + plays if needed).
/* Element-level src for a track: use the pre-downloaded blob when we have one
   for this exact URL (instant, fully seekable); otherwise the network URL. */
/* Saved-word / saved-sentence snapshots taken before the 2026-10-30 R2
   migration still hold relative media/<level>/<date>/... paths for
   pre-2026-10-10 lessons; those files now live only on R2. Translate the
   stale path at playback time so old snapshots play again. */
/* 2026-11-18: same-origin proxy (functions/r2) — *.r2.dev is blocked in
   Iran without a VPN; museenglishapp.com/r2/ streams from the bucket. */
var R2_MEDIA_BASE = 'https://museenglishapp.com/r2/';
var R2_PUBLIC_BASE = 'https://pub-b26d6db3b0dd4beeb7e10e9ab20e4012.r2.dev/'; /* same bucket as functions/r2 UPSTREAM */
function playableSrc(src) {
  if (src && player._blobFor === src && player._blobUrl) return player._blobUrl;
  /* 2026-11-26: vocab-bank / saved-word recordings are stored as the bucket's public
     *.r2.dev address (blocked in Iran): play them through the same /r2/ proxy. */
  if (src && src.indexOf(R2_PUBLIC_BASE) === 0) return R2_MEDIA_BASE + src.slice(R2_PUBLIC_BASE.length);
  if (src && src.indexOf('media/') === 0) {
    var m = /^media\/[^/]+\/(\d{4}-\d{2}-\d{2})\//.exec(src);
    if (m && m[1] < '2026-10-10') return R2_MEDIA_BASE + encodeURI(src);
  }
  return src;
}

function setWarmBlob(url, blobUrl) {
  if (player._blobUrl) { try { URL.revokeObjectURL(player._blobUrl); } catch (e) {} }
  player._blobUrl = blobUrl || null;
  player._blobFor = blobUrl ? url : null;
}

function activateCard(card) {
  const src = card.getAttribute('data-src');
  if (player.src !== src) {
    player.src = src;
    player.title = cardAudioTitle(card);
    player.el.src = playableSrc(src);
    player.el.play().catch(function () {});
    playerUI();
  }
}

// Run fn(duration) now if metadata is ready, otherwise queue it for loadedmetadata.
function withDuration(fn) {
  const d = player.el.duration;
  if (player.el.readyState >= 1 && isFinite(d) && d > 0) { fn(d); return; }
  player._seekQueue = player._seekQueue || [];
  player._seekQueue.push(fn);
}

function seekCard(card, frac) {
  if (seekWhenReady(card, function () { seekCard(card, frac); })) return;
  activateCard(card);
  withDuration(function (d) {
    player.el.currentTime = Math.min(Math.max(frac, 0), 0.999) * d;
    refreshTrackCards();
  });
}

function skipCard(card, delta) {
  if (seekWhenReady(card, function () { skipCard(card, delta); })) return;
  activateCard(card);
  const cur = player.el.currentTime || 0;
  withDuration(function (d) {
    player.el.currentTime = Math.min(Math.max(cur + delta, 0), d);
    refreshTrackCards();
  });
}

/* Render an audio card. Wires itself after insertion. */
function audioCardHTML(o) {
  // o: { id, src, title, sub, cover, speeds:boolean, download:boolean, transcript:url }
  const speeds = o.speeds ? [0.75, 1, 1.25, 1.5].map(function (r) {
    return '<button class="speed-btn" data-action="speed" data-rate="' + r + '" aria-label="Playback speed ' + r + 'x">' + r + 'x</button>';
  }).join('') : '';
  const transcriptBtn = o.transcript
    ? '<button class="btn btn-ghost btn-sm ap-chip" data-action="toggle-transcript" data-transcript="' + esc(o.transcript) + '" aria-expanded="false"' + (o.fa ? ' lang="fa"' : '') + '>📝 ' + (o.fa ? 'متن کامل' : 'Transcript') + '</button>'
    : '';
  const cover = o.cover
    ? '<div class="ap-cover"><img src="' + esc(o.cover) + '" alt="" loading="lazy" onerror="this.closest(\'.ap-cover\').style.display=\'none\'">' +
      '<button class="ap-cover-play" data-action="play-track" data-src="' + esc(o.src) + '" data-title="' + esc(o.title) + '" aria-label="Play ' + esc(o.title) + '">▶</button></div>'
    : '';
  return '' +
  '<div class="card audio-card2" data-audio-card data-src="' + esc(o.src) + '" data-title="' + esc(o.title) + '" id="' + esc(o.id) + '">' +
    '<div class="ap-title">' + esc(o.title) + '</div>' +
    (o.sub ? '<div class="ap-sub">' + esc(o.sub) + '</div>' : '') +
    cover +
    '<div class="progress seekable ap-progress" role="progressbar" aria-label="Playback progress"><div></div></div>' +
    '<div class="ap-times"><span class="t-cur">0:00</span><span class="t-dur"></span></div>' +
    '<div class="ap-controls">' +
      '<button class="ap-skip" data-action="skip-back" aria-label="Back 10 seconds"><span class="ap-rs">↻</span><span>10s</span></button>' +
      '<button class="play-btn ap-play" data-action="play-track" data-src="' + esc(o.src) + '" data-title="' + esc(o.title) + '" aria-label="Play ' + esc(o.title) + '">▶</button>' +
      '<button class="ap-skip" data-action="skip-fwd" aria-label="Forward 10 seconds"><span>10s</span><span class="ap-rs">↺</span></button>' +
    '</div>' +
    '<div class="ap-foot">' +
      (o.download ? '<a class="btn btn-ghost btn-sm ap-chip" href="' + esc(o.src) + '" download>⬇ Download</a>' : '') +
      transcriptBtn +
      (speeds ? '<div class="speed-row ap-speeds" role="group" aria-label="Playback speed">' + speeds + '</div>' : '') +
    '</div>' +
    '<div class="transcript-panel hidden"></div>' +
    '<div class="coming-soon hidden"' + (o.fa ? ' dir="rtl" lang="fa">🎵 صدای این بخش هنوز منتشر نشده و به‌زودی همین‌جا می‌آید.' : '>🎵 Audio is coming soon — it will appear here automatically once published.') + '</div>' +
  '</div>';
}

function wireAudioCards(root) {
  $$('[data-audio-card]', root).forEach(function (card) {
    const src = card.getAttribute('data-src');
    const btn = $('.play-btn', card);
    const note = $('.coming-soon', card);
    const durEl = $('.t-dur', card);
    const probe = new Audio();
    probe.preload = 'metadata';
    probe.addEventListener('loadedmetadata', function () {
      if (durEl && isFinite(probe.duration)) durEl.textContent = fmtTime(probe.duration);
    });
    probe.src = src;
    // Seekable progress bar: click or drag to scrub.
    const prog = $('.progress', card);
    if (prog && !prog.dataset.seekWired) {
      prog.dataset.seekWired = '1';
      prog.classList.add('seekable');
      prog.setAttribute('aria-label', 'Seek');
      let dragging = false;
      const fracFromEvent = function (e) {
        const r = prog.getBoundingClientRect();
        if (!r.width) return 0;
        return (e.clientX - r.left) / r.width;
      };
      prog.addEventListener('pointerdown', function (e) {
        dragging = true;
        try { prog.setPointerCapture(e.pointerId); } catch (err) {}
        seekCard(card, fracFromEvent(e));
        e.preventDefault();
      });
      prog.addEventListener('pointermove', function (e) {
        if (dragging) seekCard(card, fracFromEvent(e));
      });
      const endDrag = function () { dragging = false; };
      prog.addEventListener('pointerup', endDrag);
      prog.addEventListener('pointercancel', endDrag);
    }
    audioAvailable(src).then(function (ok) {
      if (!ok) {
        btn.disabled = true;
        btn.textContent = '…';
        note.classList.remove('hidden');
        const dl = $('a[download]', card);
        if (dl) { dl.classList.add('hidden'); }
      }
    });
  });
}

/* ---------------- lesson loading ---------------- */
async function fetchLesson(level, dateStr) {
  const r = await fetch('lessons/' + level + '/' + dateStr + '.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('not found');
  return r.json();
}

async function loadLessonsOnce(level) {
  // All day-manifests fetch concurrently (one batch instead of ~11 sequential
  // round trips); assembled newest-first with the original stop rule.
  const days = [];
  const d = new Date();
  for (let i = 0; i < 45; i++) { days.push(fmtDate(d)); d.setDate(d.getDate() - 1); }
  const settled = await Promise.all(days.map(function (ds) {
    return fetchLesson(level, ds).then(
      function (m) { return { ok: true, m: m }; },
      function () { return { ok: false }; });
  }));
  const found = [];
  let misses = 0;
  for (const r of settled) {
    if (r.ok) { found.push(r.m); misses = 0; }
    else {
      misses++;
      if (found.length > 0 && misses >= 10) break;
    }
  }
  return found; // newest first
}

/* Lessons load ONCE at entry; a single transient network failure on that
   batch (common on flaky connections) used to leave the whole session
   with an empty Home and a misleading "No lessons published yet" card
   (2026-11-18, first-day desktop user in a session recording). Retry the
   whole batch when it comes back empty — lessons are published daily,
   so an empty result is a load failure, not a real state. */
async function loadLessons(level) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const found = await loadLessonsOnce(level);
    if (found.length) return found;
    if (attempt < 2) await new Promise(function (res) { setTimeout(res, 1200); });
  }
  return [];
}

/* A recent public lesson (b2 track) used for the landing preview. */
async function loadPreviewLesson() {
  if (state.previewLesson) return state.previewLesson;
  const d = new Date();
  for (let i = 0; i < 8; i++) {
    try {
      state.previewLesson = await fetchLesson('b2', fmtDate(d));
      return state.previewLesson;
    } catch (e) { /* try previous day */ }
    d.setDate(d.getDate() - 1);
  }
  return null;
}

