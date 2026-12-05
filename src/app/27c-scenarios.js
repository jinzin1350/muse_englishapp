/* ---------------- Scenarios (2026-12-05, Alireza) ----------------
   Two tracks, one player:
   - #/scenarios «انگلیسی برای زندگی واقعی»: everyday dialogues with a
     fill-in-the-blank quiz.
   - #/uber «انگلیسی برای راننده‌های اوبر»: 100 driver-passenger dialogues
     in 12 categories, each with a Persian tip-earning note (نکتهٔ تیپ) —
     built to be promoted in Iranian Uber-driver groups in Canada.
   Data: data/scenarios/<track>.json (static, generated from the approved
   content files — never hand-edit the Persian). Audio: one studio clip
   per dialogue line at media/scenarios/<track>/<slug>/lNN.mp3 plus a
   model.mp3 for the your-turn answer (served R2-first by the media
   function). Studio clips only — NO device-TTS fallback (his order).
   Completion is pinned server-side by the
   scenario_done points row (ref = <track>/<slug>, +10 XP, once) and
   mirrored in localStorage for instant hub checkmarks. */

var SCN_TRACKS = {
  uber: { route: 'uber', file: 'uber', ico: '🚗', titleFa: 'انگلیسی برای راننده‌های اوبر', titleEn: 'English for Uber Drivers', tipLabel: '💰 نکتهٔ تیپ' },
  general: { route: 'scenarios', file: 'general', ico: '🎭', titleFa: 'انگلیسی برای زندگی واقعی', titleEn: 'Real-Life English' },
  /* Job tracks (2026-12-05, Alireza): same engine as Uber, worker/client
     roles, 100 scenarios each with 20+ dialogue lines. */
  nails: { route: 'nails', file: 'nails', ico: '💅', titleFa: 'انگلیسی برای ناخن‌کارها', titleEn: 'English for Nail Technicians', workerLabel: 'Technician', clientLabel: 'Client', tipLabel: '💡 نکتهٔ حرفه‌ای' },
  hair: { route: 'hair', file: 'hair', ico: '💇‍♀️', titleFa: 'انگلیسی برای آرایشگرهای مو', titleEn: 'English for Hair Stylists', workerLabel: 'Stylist', clientLabel: 'Client', tipLabel: '💡 نکتهٔ حرفه‌ای' },
  makeup: { route: 'makeup', file: 'makeup', ico: '💄', titleFa: 'انگلیسی برای میکاپ‌آرتیست‌ها', titleEn: 'English for Makeup Artists', workerLabel: 'Artist', clientLabel: 'Client', tipLabel: '💡 نکتهٔ حرفه‌ای' }
};
var _scnCache = {};
function scnLoad(track) {
  if (_scnCache[track]) return _scnCache[track];
  _scnCache[track] = fetch('data/scenarios/' + SCN_TRACKS[track].file + '.json', { cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .catch(function () { return []; });
  return _scnCache[track];
}
function scnDoneMap() {
  try { return JSON.parse(localStorage.getItem('muse_scenarios_v1') || '{}'); } catch (e) { return {}; }
}
function scnMarkDone(track, slug) {
  const map = scnDoneMap();
  map[track + '/' + slug] = Date.now();
  try { localStorage.setItem('muse_scenarios_v1', JSON.stringify(map)); } catch (e) {}
}
function scnIsDone(track, slug) { return !!scnDoneMap()[track + '/' + slug]; }
/* Fold the server-side completion rows into the local map (cross-device). */
async function scnSyncDone() {
  try {
    if (!cloudReady() || !state.user || !state.user.id) return;
    const r = await sb.from('scores').select('ref').eq('user_id', state.user.id).eq('action', 'scenario_done').limit(500);
    if (r.error || !Array.isArray(r.data)) return;
    const map = scnDoneMap();
    let changed = false;
    r.data.forEach(function (row) { if (row.ref && !map[row.ref]) { map[row.ref] = 1; changed = true; } });
    if (changed) { try { localStorage.setItem('muse_scenarios_v1', JSON.stringify(map)); } catch (e) {} }
  } catch (e) {}
}

var _scnAudio = null;
function scnStopAudio() {
  try { if (_scnAudio) { _scnAudio.pause(); _scnAudio.src = ''; _scnAudio = null; } } catch (e) {}
  document.querySelectorAll('.scn-line.playing, .scn-playall.playing').forEach(function (b) { b.classList.remove('playing'); });
}
/* Studio clips ONLY (Alireza, 2026-12-05): no device-TTS fallback anywhere
   in scenarios — it double-played alongside the clip (the play() promise
   can reject while the audio still starts). A line whose clip is not
   generated/uploaded yet simply stays silent when tapped. */
function scnPlayClip(src, btn, onDone) {
  scnStopAudio();
  try {
    const a = new Audio(playableSrc(src));
    _scnAudio = a;
    if (btn) btn.classList.add('playing');
    let finished = false;
    const done = function () {
      if (finished) return; finished = true;
      if (btn) btn.classList.remove('playing');
      if (onDone) onDone();
    };
    a.onended = done;
    a.onerror = done;
    const p = a.play();
    if (p && p.catch) p.catch(function () { /* rejected play(): stay silent, never fall back to TTS */ });
  } catch (e) { if (onDone) onDone(); }
}
function scnPlayLine(track, slug, idx, en, btn) {
  scnPlayClip('media/scenarios/' + track + '/' + slug + '/l' + String(idx + 1).padStart(2, '0') + '.mp3', btn);
}
function scnPlayAll(track, scn, btn) {
  scnStopAudio();
  let i = 0;
  if (btn) btn.classList.add('playing');
  const step = function () {
    if (state.view !== SCN_TRACKS[track].route) { if (btn) btn.classList.remove('playing'); return; }
    if (i >= scn.dialogue.length) { if (btn) btn.classList.remove('playing'); return; }
    const rowBtn = document.querySelector('.scn-line[data-i="' + i + '"]');
    const idx = i;
    i++;
    scnPlayClip('media/scenarios/' + track + '/' + scn.slug + '/l' + String(idx + 1).padStart(2, '0') + '.mp3', rowBtn,
      function () { setTimeout(step, 350); });
  };
  step();
}

function scnSpeakerLabel(track, scn, who) {
  const meta = SCN_TRACKS[track];
  if (meta && meta.workerLabel) return who === 'worker' ? meta.workerLabel : meta.clientLabel;
  if (track === 'uber') return who === 'driver' ? 'Driver' : 'Passenger';
  const sp = scn.speakers || {};
  return sp[who] || who;
}
function scnAvatarHTML(track, scn, who) {
  const meta = SCN_TRACKS[track];
  if (meta && meta.workerLabel) {
    return who === 'worker'
      ? '<span class="scn-avatar av-driver">' + meta.ico + '</span>'
      : '<span class="scn-avatar av-pass">🧑</span>';
  }
  if (track === 'uber') {
    return '<span class="scn-avatar ' + (who === 'driver' ? 'av-driver' : 'av-pass') + '">' +
      (who === 'driver' ? '🚗' : '🧑') + '</span>';
  }
  const name = scnSpeakerLabel(track, scn, who);
  return '<span class="scn-avatar ' + (who === 'a' ? 'av-a' : 'av-b') + '">' + esc(name.charAt(0).toUpperCase()) + '</span>';
}
function scnIsMine(track, who) {
  const meta = SCN_TRACKS[track];
  if (meta && meta.workerLabel) return who === 'worker';
  return track === 'uber' ? who === 'driver' : who === 'a';
}

function renderScenarioTrack(v, track, arg) {
  if (arg) { renderScenarioPlayer(v, track, arg); return; }
  renderScenarioHub(v, track);
}

async function renderScenarioHub(v, track) {
  const meta = SCN_TRACKS[track];
  v.innerHTML = '<div class="empty">Loading…</div>';
  const list = await scnLoad(track);
  await scnSyncDone();
  if (state.view !== meta.route) return;
  const done = list.filter(function (s) { return scnIsDone(track, s.slug); }).length;
  let html = '<a class="scn-back" href="#/home">‹ Home</a>' +
    '<h1 class="scn-h1">' + meta.ico + ' ' + esc(meta.titleEn) + '</h1>' +
    '<p class="scn-sub" dir="rtl" lang="fa">' + esc(meta.titleFa) + ' · ' + done + ' / ' + list.length + '</p>';
  const cats = [];
  list.forEach(function (s) { if (cats.indexOf(s.category) === -1) cats.push(s.category); });
  cats.forEach(function (cat) {
    const items = list.filter(function (s) { return s.category === cat; });
    html += '<div class="section-title"><h2>' + esc(items[0].categoryFa || cat) + '</h2></div>';
    html += items.map(function (s) {
      const isDone = scnIsDone(track, s.slug);
      return '<a class="scn-row" href="#/' + meta.route + '/' + esc(s.slug) + '">' +
        '<span class="scn-row-main"><b dir="rtl" lang="fa">' + esc(s.titleFa) + '</b>' +
        '<small>' + esc(s.titleEn) + ' · ' + esc(String(s.level || '').toUpperCase()) + '</small></span>' +
        '<span class="scn-row-state">' + (isDone ? '✅' : '›') + '</span></a>';
    }).join('');
  });
  v.innerHTML = html;
  trackEvent('scenario_hub', { track: track, done: done });
}

async function renderScenarioPlayer(v, track, slug) {
  const meta = SCN_TRACKS[track];
  v.innerHTML = '<div class="empty">Loading…</div>';
  const list = await scnLoad(track);
  await scnSyncDone();
  if (state.view !== meta.route) return;
  const scn = list.find(function (s) { return s.slug === slug; });
  if (!scn) { v.innerHTML = '<div class="empty">Not found.</div>'; return; }
  const isDone = scnIsDone(track, slug);
  const myIdx = list.findIndex(function (s) { return s.slug === slug; });
  const prevScn = myIdx > 0 ? list[myIdx - 1] : null;
  const nextScn = myIdx >= 0 && myIdx < list.length - 1 ? list[myIdx + 1] : null;
  let html = '<a class="scn-back" href="#/' + meta.route + '">‹ ' + esc(meta.titleEn) + '</a>' +
    '<h1 class="scn-h1" dir="rtl" lang="fa">' + esc(scn.titleFa) + '</h1>' +
    '<p class="scn-sub">' + esc(scn.titleEn) + ' · <span class="badge-level">' + esc(String(scn.level || '').toUpperCase()) + '</span>' +
    (myIdx >= 0 ? ' · <span class="scn-prog">' + (myIdx + 1) + ' / ' + list.length + '</span>' : '') + '</p>' +
    (scn.settingFa ? '<p class="scn-setting" dir="rtl" lang="fa">' + esc(scn.settingFa) + '</p>' : '') +
    '<button class="btn scn-playall" id="scn-playall">▶ Play all</button>' +
    '<div class="scn-dialogue">' +
    scn.dialogue.map(function (line, i) {
      const mine = scnIsMine(track, line.who);
      return '<div class="scn-msg' + (mine ? ' mine' : '') + '">' +
        '<div class="scn-who-row">' + scnAvatarHTML(track, scn, line.who) +
        '<span class="scn-who">' + esc(scnSpeakerLabel(track, scn, line.who)) + '</span></div>' +
        '<div class="scn-bubble"><div class="scn-en-row"><span class="scn-en">' + esc(line.en) + '</span>' +
        '<button class="scn-line" data-i="' + i + '" aria-label="Play line ' + (i + 1) + '">🔊</button></div>' +
        '<div class="scn-fa" dir="rtl" lang="fa">' + esc(line.fa) + '</div></div></div>';
    }).join('') + '</div>';

  if (scn.keyPhrases && scn.keyPhrases.length) {
    html += '<div class="section-title"><h2 dir="rtl" lang="fa">عبارت‌های کلیدی</h2></div><div class="scn-phrases-card">' +
      scn.keyPhrases.map(function (p) {
        return '<div class="scn-phrase"><b>' + esc(p.en) + '</b><span dir="rtl" lang="fa">' + esc(p.fa) + '</span></div>';
      }).join('') + '</div>';
  }
  if (scn.tipFa) {
    html += '<div class="scn-tip" dir="rtl" lang="fa"><b>' + esc(meta.tipLabel || '💰 نکتهٔ تیپ') + ':</b> ' + esc(scn.tipFa) + '</div>';
  }
  if (scn.quiz && scn.quiz.length) {
    html += '<div class="section-title"><h2>✍️ Quick quiz</h2></div><div id="scn-quiz">' +
      scn.quiz.map(function (q, qi) {
        return '<div class="scn-q" data-q="' + qi + '"><p class="scn-q-text">' + esc(q.q) + '</p>' +
          '<div class="scn-opts">' + q.options.map(function (opt, oi) {
            return '<button class="scn-opt" data-q="' + qi + '" data-o="' + oi + '">' + esc(opt) + '</button>';
          }).join('') + '</div></div>';
      }).join('') + '<p class="scn-quiz-score" id="scn-quiz-score"></p></div>';
  }
  if (scn.yourTurn) {
    html += '<div class="section-title"><h2 dir="rtl" lang="fa">نوبت توئه 🎤</h2></div>' +
      '<div class="scn-turn"><p dir="rtl" lang="fa">' + esc(scn.yourTurn.promptFa) + '</p>' +
      '<button class="btn btn-sm" id="scn-turn-show">نمایش جواب نمونه</button>' +
      '<div class="scn-turn-model hidden" id="scn-turn-model">' +
      '<p class="scn-en">' + esc(scn.yourTurn.modelEn) + ' <button class="scn-line" id="scn-turn-play" aria-label="Play the model answer">🔊</button></p>' +
      '<p class="scn-fa" dir="rtl" lang="fa">' + esc(scn.yourTurn.modelFa) + '</p></div></div>';
  }
  html += '<button class="btn scn-complete' + (isDone ? ' is-done' : '') + '" id="scn-complete">' +
    (isDone ? '✅ Done — great job!' : '✅ Mark as done · +10 XP') + '</button>';
  html += '<div class="scn-nav">' +
    (prevScn
      ? '<a class="scn-nav-btn" href="#/' + meta.route + '/' + esc(prevScn.slug) + '"><span class="scn-nav-arrow">‹</span><span class="scn-nav-txt"><small>Previous</small><b>' + esc(prevScn.titleEn) + '</b></span></a>'
      : '<span class="scn-nav-btn scn-nav-off"></span>') +
    (nextScn
      ? '<a class="scn-nav-btn scn-nav-next" href="#/' + meta.route + '/' + esc(nextScn.slug) + '"><span class="scn-nav-txt"><small>Next</small><b>' + esc(nextScn.titleEn) + '</b></span><span class="scn-nav-arrow">›</span></a>'
      : '<span class="scn-nav-btn scn-nav-off"></span>') +
    '</div>';
  v.innerHTML = html;

  v.querySelectorAll('.scn-nav a, .scn-back').forEach(function (a) {
    a.addEventListener('click', function () { scnStopAudio(); });
  });

  document.getElementById('scn-playall').addEventListener('click', function () { scnPlayAll(track, scn, this); });
  v.querySelectorAll('.scn-line[data-i]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const i = +btn.getAttribute('data-i');
      scnPlayLine(track, slug, i, scn.dialogue[i].en, btn);
    });
  });
  const turnShow = document.getElementById('scn-turn-show');
  if (turnShow) turnShow.addEventListener('click', function () {
    document.getElementById('scn-turn-model').classList.remove('hidden');
    turnShow.classList.add('hidden');
  });
  const turnPlay = document.getElementById('scn-turn-play');
  if (turnPlay) turnPlay.addEventListener('click', function () {
    scnPlayClip('media/scenarios/' + track + '/' + slug + '/model.mp3', turnPlay);
  });
  if (scn.quiz && scn.quiz.length) {
    const answers = {};
    v.querySelectorAll('.scn-opt').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const qi = +btn.getAttribute('data-q'), oi = +btn.getAttribute('data-o');
        answers[qi] = oi;
        v.querySelectorAll('.scn-opt[data-q="' + qi + '"]').forEach(function (b) {
          b.classList.toggle('picked', +b.getAttribute('data-o') === oi);
        });
        const total = scn.quiz.length;
        const correct = scn.quiz.filter(function (q, i2) { return answers[i2] === q.answer; }).length;
        const answered = Object.keys(answers).length;
        const scoreEl = document.getElementById('scn-quiz-score');
        if (scoreEl) scoreEl.textContent = answered === total
          ? (correct === total ? '🎉 Perfect! ' + correct + ' / ' + total : 'You got ' + correct + ' / ' + total + ' — tap an answer to change it.')
          : '';
        v.querySelectorAll('.scn-opt').forEach(function (b) {
          const q2 = scn.quiz[+b.getAttribute('data-q')];
          if (answers[+b.getAttribute('data-q')] !== undefined) {
            b.classList.toggle('right', +b.getAttribute('data-o') === q2.answer && answers[+b.getAttribute('data-q')] === q2.answer);
          }
        });
      });
    });
  }
  document.getElementById('scn-complete').addEventListener('click', function () {
    scnMarkDone(track, slug);
    try { awardPoints('scenario_done', 10, track + '/' + slug); } catch (e) {}
    this.textContent = '✅ Done — great job!';
    this.classList.add('is-done');
    trackEvent('scenario_done', { track: track, slug: slug });
  });
  trackEvent('scenario_open', { track: track, slug: slug });
}

/* Home entry cards (under the word counter). */
function scnCardHTML(track, sub) {
  const meta = SCN_TRACKS[track];
  return '<a class="hwc scn-card" href="#/' + meta.route + '"><span class="hwc-ico" aria-hidden="true">' + meta.ico + '</span>' +
    '<span class="hwc-txt"><b dir="rtl" lang="fa">' + esc(meta.titleFa) + '</b>' +
    '<span>' + sub + '</span></span>' +
    '<span class="hwc-go" aria-hidden="true">›</span></a>';
}
function scenarioCardsHTML() {
  return scnCardHTML('uber', '100 real driver–passenger conversations · with tip secrets') +
    scnCardHTML('general', 'Everyday conversations, step by step');
}
/* The three job tracks sit lower on Home — under Today's Lesson, after
   Previous lessons (2026-12-05, Alireza's order). */
function jobCardsHTML() {
  return scnCardHTML('nails', '100 real client conversations · with pro tips') +
    scnCardHTML('hair', '100 real client conversations · with pro tips') +
    scnCardHTML('makeup', '100 real client conversations · with pro tips');
}
