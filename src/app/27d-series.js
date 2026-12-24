/* Series — «انگلیسی با سریال» (2026-12-06, Alireza's order): learn English
   with shows. Live series:
   - friends «فرندز» — full episodes, original audio (Alireza accepted the
     copyright call himself, 2026-12-06).
   - modern-family «مدرن فمیلی» — full episodes, original audio (added
     2026-12-10, same formula as Friends).
   - the-diplomat «دیپلمات» — full episodes, original audio (added
     2026-12-16, same formula as Friends).
   Each episode = per-line studio clips on R2 (media/series/<id>/<ep>/lNN.mp3)
   + transcript EN/FA + episode vocab + idioms + a short quiz. */
var SERIES_IDS = ['friends', 'modern-family', 'the-diplomat', 'house-of-cards'];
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
/* Listening progress (2026-12-08, Alireza's order): report the furthest
   position a learner reached in an episode, as a percentage, so the admin
   Series report can show per-learner progress. Sends at most one event per
   +5% step (and one at 100%); seeking forward counts as reaching there. */
var _srProgSent = {};
function srReportProgress(sid, epSlug, pct) {
  pct = Math.max(0, Math.min(100, Math.round(pct || 0)));
  const key = sid + '/' + epSlug;
  const last = _srProgSent[key] || 0;
  if (pct <= last) return;
  if (pct < 100 && pct - last < 5) return;
  _srProgSent[key] = pct;
  trackEvent('series_progress', { series: sid, ep: epSlug, pct: pct });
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
function srPlayLine(sid, epSlug, i, row, total) {
  srStop();
  const t = _srToken;
  if (row) row.classList.add('playing');
  if (total) srReportProgress(sid, epSlug, 100 * (i + 1) / total);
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
    srReportProgress(sid, ep.slug, 100 * (i + 1) / ep.lines.length);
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
function srBannerHTML(label, hero) {
  return '<div class="sr2-banner"><img src="' + esc(hero || 'media/series/friends-hero.webp?v=3') + '" alt="">' +
    '<span class="sr2-banner-t">' + esc(label) + '<i></i></span></div>';
}
function seriesBlockHTML(s, done) {
  const order = s.charOrder || SR_CHAR_ORDER;
  const chars = order.filter(function (k) { return s.characters[k]; }).map(function (k) {
    const c = s.characters[k];
    return '<a class="sr2-char" href="#/series/' + s.id + '">' +
      '<img src="media/series/chars/' + k + '.webp?v=2" alt="" loading="lazy">' +
      '<b>' + esc(c.name) + '</b>' +
      '<span class="sr2-char-fa" dir="rtl" lang="fa">' + esc(c.fa) + ' · ' + esc(c.trait || SR_CHAR_TRAITS[k] || c.who) + '</span>' +
      '<span class="sr2-chev">›</span></a>';
  }).join('');
  return srBannerHTML(s.titleEn, s.hero) +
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
/* Seasons are derived from the episode slug prefix (s01e01…, s02e01…);
   no grouping field lives in the catalogue JSON. */
function srSeasonOf(ep) {
  const m = /^s(\d+)e/i.exec(ep.slug || '');
  return m ? parseInt(m[1], 10) : 1;
}
function srSeasonsOf(s) {
  const byN = {};
  s.episodes.forEach(function (ep) { const n = srSeasonOf(ep); (byN[n] = byN[n] || []).push(ep); });
  return Object.keys(byN).map(Number).sort(function (a, b) { return a - b; })
    .map(function (n) { return { n: n, eps: byN[n] }; });
}
/* Route back from an episode to the list it came from: the season list for
   multi-season series, the plain episode list otherwise. */
function srListHref(s, ep) {
  return srSeasonsOf(s).length > 1 ? '#/series/' + s.id + '-s' + srSeasonOf(ep) : '#/series/' + s.id;
}
function srSeasonCardsHTML(s, done) {
  return srSeasonsOf(s).map(function (sn) {
    const watched = sn.eps.filter(function (ep) { return done[s.id + '/' + ep.slug]; }).length;
    const prog = watched ? '<span class="sr2-season-prog">✓ ' + faNum(watched) + ' ' + scnT('watched', 'دیده شده') + '</span>' : '';
    return '<a class="sr2-season" href="#/series/' + s.id + '-s' + sn.n + '">' +
      '<img src="' + esc(s.hero || s.art || '') + '" alt="" loading="lazy">' +
      '<span class="sr2-season-shade"></span>' +
      '<span class="sr2-season-num" aria-hidden="true">' + faNum(sn.n) + '</span>' +
      '<span class="sr2-season-txt"><b dir="rtl" lang="fa">' + scnT('Season', 'فصل') + ' ' + faNum(sn.n) + '</b>' +
      '<i dir="ltr">Season ' + sn.n + '</i>' +
      '<em dir="rtl" lang="fa">' + faNum(sn.eps.length) + ' ' + scnT('episodes', 'قسمت') + '</em>' + prog + '</span>' +
      '<span class="sr2-season-chev">›</span></a>';
  }).join('');
}
function renderSeriesEpisodes(v, sid, season) {
  v.innerHTML = '<div class="empty">Loading…</div>';
  seriesLoad(sid).then(function (s) {
    if (!document.body.contains(v)) return;
    const done = seriesDoneMap();
    const seasons = srSeasonsOf(s);
    const multi = seasons.length > 1;
    if (multi && !season) {
      /* Season picker first (Alireza 2026-12-24): no more one endless list. */
      v.innerHTML = '<a class="scn-back" href="#/series">‹ ' + scnT('Learn with series', 'انگلیسی با سریال') + '</a>' +
        '<h1 class="sr2-h1"><span class="sr2-clap">🎬</span> <span class="sr2-u" dir="rtl" lang="fa">فصل‌ها</span></h1>' +
        srBannerHTML(s.titleEn, s.hero) +
        '<div class="sr2-seasons">' + srSeasonCardsHTML(s, done) + '</div>';
      trackEvent('series_seasons', { series: sid });
      return;
    }
    const cur = multi ? (seasons.filter(function (x) { return x.n === season; })[0] || seasons[0]) : seasons[0];
    const list = cur ? cur.eps : s.episodes;
    const eps = list.map(function (ep) {
      const key = s.id + '/' + ep.slug;
      const meta = ep.full ? '<span class="sr2-bars"><i></i><i></i><i></i></span> ' + esc(ep.level) + ' &nbsp;·&nbsp; <span class="sr2-clock">🕐</span> ' + srFmtT(ep.full.dur)
        : esc(ep.level) + ' · ' + ep.lines.length + ' ' + scnT('lines', 'خط');
      return '<a class="sr2-ep" href="#/series/' + s.id + '-' + ep.slug + '">' +
        '<span class="sr2-ep-n">' + ep.n + '</span>' +
        '<span class="sr2-ep-txt"><b dir="rtl" lang="fa">' + esc(ep.titleFa) + '</b><i dir="ltr">' + esc(ep.titleEn) + '</i><em>' + meta + '</em></span>' +
        (done[key] ? '<span class="sr-ep-done">✓</span>' : '<span class="sr2-chev">›</span>') + '</a>';
    }).join('');
    v.innerHTML = (multi
      ? '<a class="scn-back" href="#/series/' + s.id + '">‹ ' + scnT('Seasons', 'فصل‌ها') + '</a>'
      : '<a class="scn-back" href="#/series">‹ ' + scnT('Learn with series', 'انگلیسی با سریال') + '</a>') +
      '<h1 class="sr2-h1"><span class="sr2-clap">🎬</span> <span class="sr2-u" dir="rtl" lang="fa">قسمت‌ها</span></h1>' +
      srBannerHTML(s.titleEn + ' • Season ' + (cur ? cur.n : 1), s.hero) +
      '<div class="sr2-eps">' + eps + '</div>';
    trackEvent('series_eps', { series: sid, season: cur ? cur.n : 1 });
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
  v.innerHTML = '<a class="scn-back" href="' + srListHref(s, ep) + '">‹ ' + scnT('Episodes', 'قسمت‌ها') + '</a>' +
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
  /* 'auto', not 'metadata': with 'metadata' the browser only sips the
     stream at playback pace and any network burst empties the buffer
     (10-20 s stalls). 'auto' pulls the whole episode up front. */
  audio.preload = 'auto';
  _srFullAudio = audio;
  /* Stall watchdog: if the stream sits in 'waiting' for 4 s while it
     should be playing, reconnect at the live position — a 1-2 s blip
     instead of a long freeze. Gives up after 6 nudges per stall run. */
  let srStallT = null, srNudges = 0;
  audio.addEventListener('waiting', function () {
    if (srStallT) return;
    srStallT = setTimeout(function () {
      srStallT = null;
      if (!audio.paused && audio.readyState < 3 && srNudges < 6) {
        srNudges++;
        const t = audio.currentTime, rate = audio.playbackRate || 1;
        audio.src = fullSrc;
        audio.playbackRate = rate;   // a new src resets the speed to 1×; keep the learner's choice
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
    audio.currentTime = Math.max(0, audio.currentTime - 10);
  });
  document.getElementById('srf-fwd').addEventListener('click', function () {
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
  const srSendProg = function () {
    const dur = audio.duration || (ep.full && ep.full.dur) || 0;
    if (dur) srReportProgress(s.id, ep.slug, 100 * audio.currentTime / dur);
  };
  audio.addEventListener('timeupdate', srSendProg);
  audio.addEventListener('pause', srSendProg);
  audio.addEventListener('ended', function () { srReportProgress(s.id, ep.slug, 100); });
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
  try { markSeriesWatch(); } catch (e) {}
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
    v.innerHTML = '<a class="scn-back" href="' + srListHref(s, ep) + '">‹ ' + scnT('Episodes', 'قسمت‌ها') + '</a>' +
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
      row.addEventListener('click', function () { srPlayLine(sid, ep.slug, +row.dataset.i, row, ep.lines.length); });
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
  if (SERIES_IDS.indexOf(arg) !== -1) { renderSeriesEpisodes(v, arg); return; }
  /* Season deep link: #/series/<id>-s<n> (episode slugs are s01e01-full…,
     so a bare s<n> remainder can never collide with one). */
  for (var si = 0; si < SERIES_IDS.length; si++) {
    var sid2 = SERIES_IDS[si];
    if (arg.indexOf(sid2 + '-s') === 0) {
      var sn = arg.slice(sid2.length + 2);
      if (/^\d+$/.test(sn)) { renderSeriesEpisodes(v, sid2, parseInt(sn, 10)); return; }
    }
  }
  /* Series ids may themselves contain a dash ('modern-family'), so match the
     longest known id prefix instead of splitting on the first dash. */
  for (var i = 0; i < SERIES_IDS.length; i++) {
    var id = SERIES_IDS[i];
    if (arg.indexOf(id + '-') === 0) { renderSeriesEpisode(v, id, arg.slice(id.length + 1)); return; }
  }
  renderSeriesHub(v);
}
/* Home banner card — appended after the scenario track cards. */
function seriesCardHTML() {
  /* Same Course Discovery card as the scenario tracks (2026-12-07,
     Alireza's order): headline only — no «قسمت کامل ۱ آماده‌ست» line —
     and the REAL cast photo as the art. */
  return '<a class="scnc scnc-series" href="#/series">' +
    '<span class="scnc-art"><img src="media/series/friends-hero.webp?v=3" alt="" loading="lazy"></span>' +
    '<span class="scnc-txt"><b class="scnc-t" dir="rtl" lang="fa">🎬 انگلیسی با سریال</b></span>' +
    '<span class="scnc-go" aria-hidden="true">' + SCNC_GO + '</span>' + SCNC_WAVE + '</a>';
}
