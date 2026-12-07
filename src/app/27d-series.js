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
/* 2026-12-07 redesign to Alireza's mockups: hub = banner + characters +
   «شروع یادگیری» CTA; the episode list is its own view (#/series/<id>). */
var SR_CHAR_ORDER = ['chandler', 'joey', 'monica', 'phoebe', 'rachel', 'ross'];
var SR_CHAR_TRAITS = {
  chandler: 'باهوش، بذله‌گو و شوخ‌طبع', joey: 'بازیگر، عاشق غذا و ساده‌دل',
  monica: 'منظم، سخت‌کوش و مهربان', phoebe: 'خلاق، عجیب و دوست‌داشتنی',
  rachel: 'شیک‌پوش، مستقل و جاه‌طلب', ross: 'باهوش، علاقه‌مند به علم و جدی'
};
function srBannerHTML(label) {
  return '<div class="sr2-banner"><img src="media/series/friends-hero.webp?v=2" alt="">' +
    '<span class="sr2-banner-t">' + esc(label) + '<i></i></span></div>';
}
function seriesBlockHTML(s, done) {
  const chars = SR_CHAR_ORDER.filter(function (k) { return s.characters[k]; }).map(function (k) {
    const c = s.characters[k];
    return '<a class="sr2-char" href="#/series/' + s.id + '">' +
      '<img src="media/series/chars/' + k + '.webp?v=2" alt="" loading="lazy">' +
      '<b>' + esc(c.name) + '</b>' +
      '<span class="sr2-char-fa" dir="rtl" lang="fa">' + esc(c.fa) + ' · ' + esc(SR_CHAR_TRAITS[k] || c.who) + '</span>' +
      '<span class="sr2-chev">›</span></a>';
  }).join('');
  return srBannerHTML(s.titleEn) +
    '<div class="section-title"><h2 class="sr2-sec" dir="rtl" lang="fa">شخصیت‌ها</h2></div><div class="sr2-chars">' + chars + '</div>' +
    '<a class="sr2-cta" href="#/series/' + s.id + '"><span class="sr2-cta-ic">▶</span> <span dir="rtl" lang="fa">شروع یادگیری</span></a>';
}
function renderSeriesHub(v) {
  v.innerHTML = '<div class="empty">Loading…</div>';
  Promise.all(SERIES_IDS.map(seriesLoad)).then(function (all) {
    if (!document.body.contains(v)) return;
    const done = seriesDoneMap();
    v.innerHTML = '<a class="scn-back" href="#/home">‹ ' + scnT('Home', 'خانه') + '</a>' +
      '<h1 class="sr2-h1"><span class="sr2-clap">🎬</span> <span class="sr2-u" dir="rtl" lang="fa">انگلیسی با سریال</span></h1>' +
      all.map(function (s) { return seriesBlockHTML(s, done); }).join('<div class="sr-gap"></div>') +
      '<p class="sr-soon" dir="rtl" lang="fa">قسمت‌های بعدی به‌زودی… 🎬</p>';
    trackEvent('series_hub', {});
  }).catch(function () { v.innerHTML = '<div class="empty">Not found.</div>'; });
}
function renderSeriesEpisodes(v, sid) {
  v.innerHTML = '<div class="empty">Loading…</div>';
  seriesLoad(sid).then(function (s) {
    if (!document.body.contains(v)) return;
    const done = seriesDoneMap();
    const eps = s.episodes.map(function (ep) {
      const key = s.id + '/' + ep.slug;
      const meta = ep.full ? '<span class="sr2-bars"><i></i><i></i><i></i></span> ' + esc(ep.level) + ' &nbsp;·&nbsp; <span class="sr2-clock">🕐</span> ' + srFmtT(ep.full.dur)
        : esc(ep.level) + ' · ' + ep.lines.length + ' ' + scnT('lines', 'خط');
      return '<a class="sr2-ep" href="#/series/' + s.id + '-' + ep.slug + '">' +
        '<span class="sr2-ep-n">' + ep.n + '</span>' +
        '<span class="sr2-ep-txt"><b dir="rtl" lang="fa">' + esc(ep.titleFa) + '</b><i dir="ltr">' + esc(ep.titleEn) + '</i><em>' + meta + '</em></span>' +
        (done[key] ? '<span class="sr-ep-done">✓</span>' : '<span class="sr2-chev">›</span>') + '</a>';
    }).join('');
    v.innerHTML = '<a class="scn-back" href="#/series">‹ ' + scnT('Learn with series', 'انگلیسی با سریال') + '</a>' +
      '<h1 class="sr2-h1"><span class="sr2-clap">🎬</span> <span class="sr2-u" dir="rtl" lang="fa">قسمت‌ها</span></h1>' +
      srBannerHTML(s.titleEn + ' • Season 1') +
      '<div class="sr2-eps">' + eps + '</div>';
    trackEvent('series_eps', { series: sid });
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
  srFullCopyDrop();
}
/* 2026-12-07 (Claude): whole-file copy of a full episode, like the daily
   podcast's warm copy (the podcast never stalls; the episode did, 10-20 s at a
   time). The player starts on the stream as before; once the whole file is on
   the phone it switches to that copy (silently while paused, at the next line
   change while playing, or at once if the stream stalls), so the rest of the
   episode no longer depends on the connection. */
var _srFullCopy = null;   // { url, ctrl, ready, used }
function srFullCopyDrop() {
  const c = _srFullCopy;
  _srFullCopy = null;
  if (!c) return;
  try { if (c.ctrl) c.ctrl.abort(); } catch (e) {}
  if (c.url) { try { URL.revokeObjectURL(c.url); } catch (e) {} }
}
function srFullCopyFetch(audio, src) {
  srFullCopyDrop();
  let saver = false;
  try { const cn = navigator.connection || navigator.webkitConnection; saver = !!(cn && cn.saveData); } catch (e) {}
  if (saver || !window.fetch || !window.URL || !URL.createObjectURL) { audio.preload = 'auto'; return null; }
  const c = { url: null, ctrl: window.AbortController ? new AbortController() : null, ready: false, used: false };
  _srFullCopy = c;
  fetch(src, c.ctrl ? { signal: c.ctrl.signal } : {}).then(function (r) {
    if (!r.ok) throw new Error('status ' + r.status);
    return r.blob();
  }).then(function (blob) {
    if (_srFullCopy !== c) return;
    c.ctrl = null;
    if (!blob || !blob.size) throw new Error('empty');
    c.url = URL.createObjectURL(blob);
    c.ready = true;
    if (audio.paused || audio.readyState < 3) srFullCopyUse(audio);   // paused, or stuck waiting on the stream
  }).catch(function () {
    if (_srFullCopy !== c) return;
    c.ctrl = null;
    audio.preload = 'auto';   // no copy: keep streaming, with the stall watchdog
  });
  return c;
}
/* Switch the player to the local copy at the same spot. Returns true if it switched. */
function srFullCopyUse(audio) {
  const c = _srFullCopy;
  if (!c || !c.ready || c.used || _srFullAudio !== audio) return false;
  c.used = true;
  const t = audio.currentTime || 0, wasPlaying = !audio.paused, rate = audio.playbackRate || 1;
  audio.src = c.url;
  audio.playbackRate = rate;   // a new src resets the speed to 1×; keep the learner's choice
  if (t > 0) { try { audio.currentTime = t; } catch (e) {} }
  if (wasPlaying) audio.play().catch(function () {});
  trackEvent('series_full_local', { at: Math.round(t), playing: wasPlaying ? 1 : 0 });
  return true;
}
function srFmtT(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}
/* Full-episode mode: ONE real audio file + timed transcript (tap a line to
   seek; the current line highlights and follows along while playing). */
function renderSeriesFull(v, s, ep) {
  srStop(); srStopFull();
  v.innerHTML = '<a class="scn-back" href="#/series/' + s.id + '">‹ ' + scnT('Episodes', 'قسمت‌ها') + '</a>' +
    '<h1 class="scn-h1">🎬 <span dir="rtl" lang="fa">' + esc(ep.titleFa) + '</span></h1>' +
    '<p class="scn-sub">' + esc(s.titleEn) + ' · ' + esc(ep.titleEn) + ' · ' + esc(ep.level) + '</p>' +
    '<p class="sr-sit" dir="rtl" lang="fa">' + esc(ep.situationFa) + '</p>' +
    '<div class="srf-player"><div class="srf-mid"><div class="srf-bar" id="srf-bar"><span class="srf-fill" id="srf-fill"></span></div>' +
    '<div class="srf-times"><span id="srf-cur">0:00</span><span id="srf-dur">' + srFmtT(ep.full.dur) + '</span></div></div>' +
    '<div class="srf-ctrls"><button class="srf-skip" id="srf-back" aria-label="Back 10 seconds">⟲ 10</button>' +
    '<button class="srf-play" id="srf-play" aria-label="Play">▶</button>' +
    '<button class="srf-skip" id="srf-fwd" aria-label="Forward 10 seconds">10 ⟳</button>' +
    '<button class="srf-speed" id="srf-speed" aria-label="Playback speed">1×</button></div></div>' +
    '<div class="sr-lines" id="srf-lines"><div class="empty">Loading…</div></div>' +
    srSectionsHTML(ep);
  srWireQuiz(v, s.id, ep);
  /* Audio stays on the app origin (media function → custom-domain
     upstream): the app domain is the one known to open in Iran, while
     a separate files.* subdomain could be filtered there. */
  const fullSrc = playableSrc(ep.full.audio);
  const audio = new Audio(fullSrc);
  /* The whole file comes down separately (srFullCopyFetch), so the stream
     only needs the start; 'auto' again if there's no copy (data saver,
     failed download). */
  audio.preload = 'metadata';
  _srFullAudio = audio;
  srFullCopyFetch(audio, fullSrc);
  /* Stall watchdog: if the stream sits in 'waiting' for 4 s while it
     should be playing, reconnect at the live position — a 1-2 s blip
     instead of a long freeze. Gives up after 6 nudges per stall run.
     If the local copy is already in, switch to it at once instead. */
  let srStallT = null, srNudges = 0;
  audio.addEventListener('waiting', function () {
    if (srFullCopyUse(audio)) return;
    if (srStallT) return;
    if (_srFullCopy && _srFullCopy.used) return;   // playing the local copy: not a network stall
    srStallT = setTimeout(function () {
      srStallT = null;
      if (srFullCopyUse(audio)) return;
      if (!audio.paused && audio.readyState < 3 && srNudges < 6) {
        srNudges++;
        const t = audio.currentTime, rate = audio.playbackRate || 1;
        audio.src = fullSrc;
        audio.playbackRate = rate;
        try { audio.currentTime = t; } catch (e) {}
        audio.play().catch(function () {});
      }
    }, 4000);
  });
  audio.addEventListener('playing', function () {
    if (srStallT) { clearTimeout(srStallT); srStallT = null; }
    srNudges = 0;
  });
  const playBtn = document.getElementById('srf-play');
  const fill = document.getElementById('srf-fill');
  const cur = document.getElementById('srf-cur');
  const bar = document.getElementById('srf-bar');
  playBtn.addEventListener('click', function () {
    if (audio.paused) audio.play().catch(function () {}); else audio.pause();
  });
  document.getElementById('srf-back').addEventListener('click', function () {
    srFullCopyUse(audio);
    audio.currentTime = Math.max(0, audio.currentTime - 10);
  });
  document.getElementById('srf-fwd').addEventListener('click', function () {
    srFullCopyUse(audio);
    if (audio.duration) audio.currentTime = Math.min(audio.duration, audio.currentTime + 10);
  });
  const srSpeeds = [1, 1.25, 1.5, 0.75];
  let srSpeedIdx = 0;
  const speedBtn = document.getElementById('srf-speed');
  speedBtn.addEventListener('click', function () {
    srSpeedIdx = (srSpeedIdx + 1) % srSpeeds.length;
    audio.playbackRate = srSpeeds[srSpeedIdx];
    speedBtn.textContent = srSpeeds[srSpeedIdx] + '×';
  });
  /* Left the episode without playing: stop pulling the file (saves data). */
  function srFullLeave() {
    setTimeout(function () {
      if (_srFullAudio !== audio || !document.body.contains(playBtn)) window.removeEventListener('hashchange', srFullLeave);
      if (_srFullAudio !== audio || document.body.contains(playBtn)) return;
      if (audio.paused && _srFullCopy && !_srFullCopy.ready) srFullCopyDrop();
    }, 0);
  }
  window.addEventListener('hashchange', srFullLeave);
  audio.addEventListener('play', function () { playBtn.textContent = '⏸'; });
  audio.addEventListener('pause', function () {
    playBtn.textContent = '▶';
    if (!audio.ended) srFullCopyUse(audio);
  });
  bar.addEventListener('click', function (e) {
    const r = bar.getBoundingClientRect();
    if (r.width && audio.duration) {
      const to = audio.duration * ((e.clientX - r.left) / r.width);
      srFullCopyUse(audio);
      audio.currentTime = to;
    }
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
        srFullCopyUse(audio);
        audio.currentTime = +row.dataset.t;
        audio.play().catch(function () {});
      });
    });
    let curIdx = -1;
    audio.addEventListener('timeupdate', function () {
      if (audio.readyState < 1) return;   // mid-switch to the local copy: position not known yet
      const t = audio.currentTime;
      if (cur) cur.textContent = srFmtT(t);
      if (fill && audio.duration) fill.style.width = (100 * t / audio.duration) + '%';
      let idx = -1;
      for (let i = 0; i < lines.length; i++) { if (lines[i].t <= t + 0.05) idx = i; else break; }
      if (idx !== curIdx && idx >= 0) {
        if (!audio.paused) srFullCopyUse(audio);   // line change = least noticeable moment to switch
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
    v.innerHTML = '<a class="scn-back" href="#/series/' + s.id + '">‹ ' + scnT('Episodes', 'قسمت‌ها') + '</a>' +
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
  if (dash < 0) {
    if (SERIES_IDS.indexOf(arg) !== -1) { renderSeriesEpisodes(v, arg); return; }
    renderSeriesHub(v); return;
  }
  const sid = arg.slice(0, dash);
  if (SERIES_IDS.indexOf(sid) === -1) { renderSeriesHub(v); return; }
  renderSeriesEpisode(v, sid, arg.slice(dash + 1));
}
/* Home banner card — appended after the scenario track cards. */
function seriesCardHTML() {
  /* Same Course Discovery card as the scenario tracks (2026-12-07,
     Alireza's order): headline only — no «قسمت کامل ۱ آماده‌ست» line —
     and the REAL cast photo as the art. */
  return '<a class="scnc scnc-series" href="#/series">' +
    '<span class="scnc-art"><img src="media/series/friends-hero.webp?v=2" alt="" loading="lazy"></span>' +
    '<span class="scnc-txt"><b class="scnc-t" dir="rtl" lang="fa">🎬 انگلیسی با سریال</b></span>' +
    '<span class="scnc-go" aria-hidden="true">' + SCNC_GO + '</span>' + SCNC_WAVE + '</a>';
}
