/* Series — «انگلیسی با سریال» (2026-12-06, Alireza's order): learn English
   with shows. Two series at pilot stage:
   - roomies «هم‌خونه‌ها» — our own mini sitcom (studio voices).
   - friends «فرندز» — real Friends scenes, condensed, read by our studio
     voices (Alireza accepted the copyright call himself, 2026-12-06).
   Each episode = per-line studio clips on R2 (media/series/<id>/<ep>/lNN.mp3)
   + transcript EN/FA + episode vocab + idioms + a short quiz. */
var SERIES_IDS = ['friends'];
var _seriesCache = {};
function seriesLoad(id) {
  if (_seriesCache[id]) return Promise.resolve(_seriesCache[id]);
  return fetch('data/series/' + id + '.json', { cache: 'no-cache' })
    .then(function (r) { return r.json(); })
    .then(function (d) { _seriesCache[id] = d; return d; });
}
function seriesDoneMap() {
  try { return JSON.parse(localStorage.getItem('muse_series_v1') || '{}'); } catch (e) { return {}; }
}
function seriesMarkDone(key) {
  const m = seriesDoneMap(); m[key] = 1;
  try { localStorage.setItem('muse_series_v1', JSON.stringify(m)); } catch (e) {}
}
function seriesClip(sid, epSlug, i) {
  return 'media/series/' + sid + '/' + epSlug + '/l' + String(i + 1).padStart(2, '0') + '.mp3';
}
var _srAudio = null, _srToken = 0;
function srStop() {
  _srToken++;
  try { if (_srAudio) { _srAudio.pause(); _srAudio.src = ''; _srAudio = null; } } catch (e) {}
  document.querySelectorAll('.sr-line.playing').forEach(function (b) { b.classList.remove('playing'); });
  const b = document.getElementById('sr-playall');
  if (b) { b.classList.remove('playing'); b.innerHTML = '▶ ' + scnT('Play episode', 'پخش قسمت'); }
}
function srPlayLine(sid, epSlug, i, row) {
  srStop();
  const t = _srToken;
  if (row) row.classList.add('playing');
  const a = new Audio(playableSrc(seriesClip(sid, epSlug, i)));
  _srAudio = a;
  a.onended = function () { if (t === _srToken && row) row.classList.remove('playing'); };
  a.play().catch(function () { if (row) row.classList.remove('playing'); });
}
function srPlayAll(sid, ep, btn) {
  if (_srAudio) { srStop(); return; }
  const t = ++_srToken;
  btn.classList.add('playing'); btn.innerHTML = '⏸ ' + scnT('Stop', 'توقف');
  let i = 0;
  const rows = document.querySelectorAll('.sr-line');
  const step = function () {
    if (t !== _srToken) return;
    if (i >= ep.lines.length) { srStop(); return; }
    rows.forEach(function (b) { b.classList.remove('playing'); });
    if (rows[i]) { rows[i].classList.add('playing'); rows[i].scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    const a = new Audio(playableSrc(seriesClip(sid, ep.slug, i)));
    _srAudio = a;
    const next = function () { i++; step(); };
    a.onended = next; a.onerror = next;
    a.play().catch(next);
  };
  step();
}
function seriesBlockHTML(s, done) {
  const chars = Object.keys(s.characters).map(function (k) {
    const c = s.characters[k];
    return '<span class="sr-char"><b>' + esc(c.name) + '</b><i dir="rtl" lang="fa">' + esc(c.fa) + ' · ' + esc(c.who) + '</i></span>';
  }).join('');
  const eps = s.episodes.map(function (ep) {
    const key = s.id + '/' + ep.slug;
    return '<a class="sr-ep" href="#/series/' + s.id + '-' + ep.slug + '">' +
      '<span class="sr-ep-n">' + ep.n + '</span>' +
      '<span class="sr-ep-txt"><b dir="rtl" lang="fa">' + esc(ep.titleFa) + '</b><i>' + esc(ep.titleEn) + ' · ' + esc(ep.level) + ' · ' + (ep.full ? '⏱ ' + srFmtT(ep.full.dur) : ep.lines.length + ' ' + scnT('lines', 'خط')) + '</i></span>' +
      (done[key] ? '<span class="sr-ep-done">✓</span>' : '<span class="sr-ep-go">›</span>') + '</a>';
  }).join('');
  return '<div class="sr-hero"><img src="' + esc(s.art) + '" alt="">' +
    '<div class="sr-hero-t"><h1 class="sr-h1" dir="rtl" lang="fa">' + esc(s.titleFa) + '</h1>' +
    '<p class="sr-sub">' + esc(s.titleEn) + '</p></div></div>' +
    '<div class="section-title"><h2 dir="rtl" lang="fa">شخصیت‌ها</h2></div><div class="sr-chars">' + chars + '</div>' +
    '<div class="section-title"><h2 dir="rtl" lang="fa">قسمت‌ها</h2></div><div class="sr-eps">' + eps + '</div>';
}
function renderSeriesHub(v) {
  v.innerHTML = '<div class="empty">Loading…</div>';
  Promise.all(SERIES_IDS.map(seriesLoad)).then(function (all) {
    if (!document.body.contains(v)) return;
    const done = seriesDoneMap();
    v.innerHTML = '<a class="scn-back" href="#/home">‹ Home</a>' +
      '<h1 class="scn-h1">🎬 <span dir="rtl" lang="fa">انگلیسی با سریال</span></h1>' +
      all.map(function (s) { return seriesBlockHTML(s, done); }).join('<div class="sr-gap"></div>') +
      '<p class="sr-soon" dir="rtl" lang="fa">قسمت‌های بعدی به‌زودی… 🎬</p>';
    trackEvent('series_hub', {});
  }).catch(function () { v.innerHTML = '<div class="empty">Not found.</div>'; });
}
function srSectionsHTML(ep) {
  const vocab = ep.vocab.map(function (w) {
    return '<div class="sr-vocab"><b>' + esc(w.en) + '</b><span dir="rtl" lang="fa">' + esc(w.fa) + '</span><i>' + esc(w.ex) + '</i></div>';
  }).join('');
  const idioms = ep.idioms.map(function (d) {
    return '<div class="sr-idiom"><b>' + esc(d.en) + '</b><span class="sr-idiom-fa" dir="rtl" lang="fa">' + esc(d.fa) + '</span>' +
      '<p dir="rtl" lang="fa">' + esc(d.note) + '</p><i>' + esc(d.ex) + '</i></div>';
  }).join('');
  const quiz = ep.quiz.map(function (q, qi) {
    return '<div class="sr-q" data-q="' + qi + '"><p class="sr-q-t" dir="rtl" lang="fa">' + esc(q.q) + '</p>' +
      q.options.map(function (o, oi) {
        return '<button class="sr-opt" data-q="' + qi + '" data-o="' + oi + '" dir="rtl" lang="fa">' + esc(o) + '</button>';
      }).join('') + '</div>';
  }).join('');
  return '<div class="section-title"><h2 dir="rtl" lang="fa">📚 کلمات این قسمت</h2></div><div class="sr-vocabs">' + vocab + '</div>' +
    '<div class="section-title"><h2 dir="rtl" lang="fa">🗣️ اصطلاح‌های این قسمت</h2></div><div class="sr-idioms">' + idioms + '</div>' +
    '<div class="section-title"><h2 dir="rtl" lang="fa">❓ کوییز قسمت</h2></div><div class="sr-quiz">' + quiz + '</div>' +
    '<div class="sr-result" id="sr-result" hidden></div>';
}
function srWireQuiz(v, sid, ep) {
  const answered = {};
  const doneKey = sid + '/' + ep.slug;
  v.querySelectorAll('.sr-opt').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const qi = +btn.dataset.q, oi = +btn.dataset.o;
      if (answered[qi] !== undefined) return;
      answered[qi] = oi;
      const q = ep.quiz[qi];
      v.querySelectorAll('.sr-opt[data-q="' + qi + '"]').forEach(function (b) {
        const bo = +b.dataset.o;
        if (bo === q.answer) b.classList.add('ok');
        else if (bo === oi) b.classList.add('bad');
        b.disabled = true;
      });
      if (Object.keys(answered).length === ep.quiz.length) {
        const score = ep.quiz.filter(function (qq, i2) { return answered[i2] === qq.answer; }).length;
        const res = document.getElementById('sr-result');
        if (res) {
          res.hidden = false;
          res.innerHTML = '<b dir="rtl" lang="fa">نتیجه: ' + faNum(score) + ' از ' + faNum(ep.quiz.length) + '</b>' +
            (score === ep.quiz.length ? '<span dir="rtl" lang="fa">آفرین! این قسمت رو کامل یاد گرفتی 🎉</span>' : '<span dir="rtl" lang="fa">می‌تونی دوباره به قسمت گوش بدی و برگردی 🎧</span>');
        }
        if (!seriesDoneMap()[doneKey]) {
          seriesMarkDone(doneKey);
          try { awardPoints('series_ep', 10, doneKey); } catch (e) {}
        }
        trackEvent('series_ep_done', { series: sid, ep: ep.slug, score: score });
      }
    });
  });
}
var _srFullAudio = null;
function srStopFull() {
  try { if (_srFullAudio) { _srFullAudio.pause(); _srFullAudio = null; } } catch (e) {}
}
function srFmtT(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}
/* Full-episode mode: ONE real audio file + timed transcript (tap a line to
   seek; the current line highlights and follows along while playing). */
function renderSeriesFull(v, s, ep) {
  srStop(); srStopFull();
  v.innerHTML = '<a class="scn-back" href="#/series">‹ ' + esc(s.titleEn) + '</a>' +
    '<h1 class="scn-h1">🎬 <span dir="rtl" lang="fa">' + esc(ep.titleFa) + '</span></h1>' +
    '<p class="scn-sub">' + esc(s.titleEn) + ' · ' + esc(ep.titleEn) + ' · ' + esc(ep.level) + '</p>' +
    '<p class="sr-sit" dir="rtl" lang="fa">' + esc(ep.situationFa) + '</p>' +
    '<div class="srf-player"><button class="srf-play" id="srf-play" aria-label="Play">▶</button>' +
    '<div class="srf-mid"><div class="srf-bar" id="srf-bar"><span class="srf-fill" id="srf-fill"></span></div>' +
    '<div class="srf-times"><span id="srf-cur">0:00</span><span id="srf-dur">' + srFmtT(ep.full.dur) + '</span></div></div></div>' +
    '<div class="sr-lines" id="srf-lines"><div class="empty">Loading…</div></div>' +
    srSectionsHTML(ep);
  srWireQuiz(v, s.id, ep);
  const audio = new Audio(playableSrc(ep.full.audio));
  audio.preload = 'metadata';
  _srFullAudio = audio;
  const playBtn = document.getElementById('srf-play');
  const fill = document.getElementById('srf-fill');
  const cur = document.getElementById('srf-cur');
  const bar = document.getElementById('srf-bar');
  playBtn.addEventListener('click', function () {
    if (audio.paused) audio.play().catch(function () {}); else audio.pause();
  });
  audio.addEventListener('play', function () { playBtn.textContent = '⏸'; });
  audio.addEventListener('pause', function () { playBtn.textContent = '▶'; });
  bar.addEventListener('click', function (e) {
    const r = bar.getBoundingClientRect();
    if (r.width && audio.duration) audio.currentTime = audio.duration * ((e.clientX - r.left) / r.width);
  });
  fetch(ep.full.transcript, { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (lines) {
    const box = document.getElementById('srf-lines');
    if (!box) return;
    box.innerHTML = lines.map(function (ln, i) {
      return '<div class="sr-line srf-line" data-i="' + i + '" data-t="' + ln.t + '"><span class="srf-ts">' + srFmtT(ln.t) + '</span>' +
        '<span class="sr-line-txt"><span class="sr-en">' + esc(ln.en) + '</span>' +
        '<span class="sr-fa" dir="rtl" lang="fa">' + esc(ln.fa || '') + '</span></span></div>';
    }).join('');
    const rows = box.querySelectorAll('.srf-line');
    rows.forEach(function (row) {
      row.addEventListener('click', function () {
        audio.currentTime = +row.dataset.t;
        audio.play().catch(function () {});
      });
    });
    let curIdx = -1;
    audio.addEventListener('timeupdate', function () {
      const t = audio.currentTime;
      if (cur) cur.textContent = srFmtT(t);
      if (fill && audio.duration) fill.style.width = (100 * t / audio.duration) + '%';
      let idx = -1;
      for (let i = 0; i < lines.length; i++) { if (lines[i].t <= t + 0.05) idx = i; else break; }
      if (idx !== curIdx && idx >= 0) {
        if (curIdx >= 0 && rows[curIdx]) rows[curIdx].classList.remove('on');
        curIdx = idx;
        if (rows[curIdx]) {
          rows[curIdx].classList.add('on');
          rows[curIdx].scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
    });
  }).catch(function () {
    const box = document.getElementById('srf-lines');
    if (box) box.innerHTML = '<div class="empty">Not found.</div>';
  });
  trackEvent('series_full_open', { series: s.id, ep: ep.slug });
}
function renderSeriesEpisode(v, sid, slug) {
  v.innerHTML = '<div class="empty">Loading…</div>';
  seriesLoad(sid).then(function (s) {
    if (!document.body.contains(v)) return;
    const ep = s.episodes.find(function (e) { return e.slug === slug; });
    if (!ep) { v.innerHTML = '<div class="empty">Not found.</div>'; return; }
    if (ep.full) { renderSeriesFull(v, s, ep); return; }
    srStop();
    const lines = ep.lines.map(function (line, i) {
      const c = s.characters[line.who] || {};
      return '<div class="sr-line" data-i="' + i + '"><span class="sr-ava a-' + line.who + '">' + esc((c.name || '?').charAt(0)) + '</span>' +
        '<span class="sr-line-txt"><span class="sr-who">' + esc(c.name || line.who) + '</span>' +
        '<span class="sr-en">' + esc(line.en) + '</span>' +
        '<span class="sr-fa" dir="rtl" lang="fa">' + esc(line.fa) + '</span></span>' +
        '<span class="sr-spk">🔊</span></div>';
    }).join('');
    const vocab = ep.vocab.map(function (w) {
      return '<div class="sr-vocab"><b>' + esc(w.en) + '</b><span dir="rtl" lang="fa">' + esc(w.fa) + '</span><i>' + esc(w.ex) + '</i></div>';
    }).join('');
    const idioms = ep.idioms.map(function (d) {
      return '<div class="sr-idiom"><b>' + esc(d.en) + '</b><span class="sr-idiom-fa" dir="rtl" lang="fa">' + esc(d.fa) + '</span>' +
        '<p dir="rtl" lang="fa">' + esc(d.note) + '</p><i>' + esc(d.ex) + '</i></div>';
    }).join('');
    const quiz = ep.quiz.map(function (q, qi) {
      return '<div class="sr-q" data-q="' + qi + '"><p class="sr-q-t" dir="rtl" lang="fa">' + esc(q.q) + '</p>' +
        q.options.map(function (o, oi) {
          return '<button class="sr-opt" data-q="' + qi + '" data-o="' + oi + '" dir="rtl" lang="fa">' + esc(o) + '</button>';
        }).join('') + '</div>';
    }).join('');
    v.innerHTML = '<a class="scn-back" href="#/series">‹ ' + esc(s.titleEn) + '</a>' +
      '<h1 class="scn-h1">🎬 <span dir="rtl" lang="fa">' + esc(ep.titleFa) + '</span></h1>' +
      '<p class="scn-sub">' + esc(s.titleEn) + ' · Episode ' + ep.n + ' · ' + esc(ep.titleEn) + ' · ' + esc(ep.level) + '</p>' +
      '<p class="sr-sit" dir="rtl" lang="fa">' + esc(ep.situationFa) + '</p>' +
      '<div class="scn-playbar"><button class="scn-playall" id="sr-playall">▶ ' + scnT('Play episode', 'پخش قسمت') + '</button>' +
      '<span class="scn-play-count">' + (scnFa() ? faNum(ep.lines.length) + ' خط' : ep.lines.length + ' lines') + '</span></div>' +
      '<div class="sr-lines">' + lines + '</div>' +
      '<div class="section-title"><h2 dir="rtl" lang="fa">📚 کلمات این قسمت</h2></div><div class="sr-vocabs">' + vocab + '</div>' +
      '<div class="section-title"><h2 dir="rtl" lang="fa">🗣️ اصطلاح‌های این قسمت</h2></div><div class="sr-idioms">' + idioms + '</div>' +
      '<div class="section-title"><h2 dir="rtl" lang="fa">❓ کوییز قسمت</h2></div><div class="sr-quiz">' + quiz + '</div>' +
      '<div class="sr-result" id="sr-result" hidden></div>';
    v.querySelectorAll('.sr-line').forEach(function (row) {
      row.addEventListener('click', function () { srPlayLine(sid, ep.slug, +row.dataset.i, row); });
    });
    const playBtn = document.getElementById('sr-playall');
    if (playBtn) playBtn.addEventListener('click', function () { srPlayAll(sid, ep, playBtn); });
    const answered = {};
    const doneKey = sid + '/' + ep.slug;
    v.querySelectorAll('.sr-opt').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const qi = +btn.dataset.q, oi = +btn.dataset.o;
        if (answered[qi] !== undefined) return;
        answered[qi] = oi;
        const q = ep.quiz[qi];
        v.querySelectorAll('.sr-opt[data-q="' + qi + '"]').forEach(function (b) {
          const bo = +b.dataset.o;
          if (bo === q.answer) b.classList.add('ok');
          else if (bo === oi) b.classList.add('bad');
          b.disabled = true;
        });
        const total = ep.quiz.length, doneN = Object.keys(answered).length;
        if (doneN === total) {
          const score = ep.quiz.filter(function (qq, i2) { return answered[i2] === qq.answer; }).length;
          const res = document.getElementById('sr-result');
          if (res) {
            res.hidden = false;
            res.innerHTML = '<b dir="rtl" lang="fa">نتیجه: ' + faNum(score) + ' از ' + faNum(total) + '</b>' +
              (score === total ? '<span dir="rtl" lang="fa">آفرین! این قسمت رو کامل یاد گرفتی 🎉</span>' : '<span dir="rtl" lang="fa">می‌تونی دوباره به قسمت گوش بدی و برگردی 🎧</span>');
          }
          if (!seriesDoneMap()[doneKey]) {
            seriesMarkDone(doneKey);
            try { awardPoints('series_ep', 10, doneKey); } catch (e) {}
          }
          trackEvent('series_ep_done', { series: sid, ep: ep.slug, score: score });
        }
      });
    });
    trackEvent('series_ep_open', { series: sid, ep: ep.slug });
  }).catch(function () { v.innerHTML = '<div class="empty">Not found.</div>'; });
}
function renderSeries(v, arg) {
  if (!arg) { renderSeriesHub(v); return; }
  const dash = arg.indexOf('-');
  const sid = dash > 0 ? arg.slice(0, dash) : '';
  if (SERIES_IDS.indexOf(sid) === -1) { renderSeriesHub(v); return; }
  renderSeriesEpisode(v, sid, arg.slice(dash + 1));
}
/* Home banner card — appended after the scenario track cards. */
function seriesCardHTML() {
  return '<a class="sr-card" href="#/series"><span class="sr-card-art"><img src="media/series/friends.webp" alt="" loading="lazy"></span>' +
    '<span class="sr-card-txt"><b dir="rtl" lang="fa">🎬 انگلیسی با سریال</b><i dir="rtl" lang="fa">فرندز · قسمت کامل ۱ آماده‌ست</i></span>' +
    '<span class="scnc-go" aria-hidden="true">' + SCNC_GO + '</span></a>';
}
