/* ================= English Idioms — 2026-12-28 (Alireza's order) ======
   A daily pack of 5 idioms mined from the app's own series (Friends,
   Modern Family, House of Cards, The Diplomat). Each idiom: photo, IPA,
   Persian meaning + note, American audio, a clean teaching example, the
   series line it came from, and a 5-question quiz at the end of the pack.
   Data: data/idioms/index.json {packs:[{date, items:[...]}]} — a nightly
   job appends tomorrow's pack. Entry: home banner (paintIdiomsBanner,
   #home-idioms-wrap) + the Past-lessons card. #/idioms is a grammar-path-
   style node path (one node per day, growing daily); #/idioms/<date>
   opens that day's pack. (The in-lesson strip was removed 2026-12-28 on
   Alireza's order — the hub replaces it.) */

var IDM = { data: null, audio: null, quiz: null };
async function idmLoad() {
  if (IDM.data) return IDM.data;
  try {
    var r = await fetch('data/idioms/index.json', { cache: 'no-cache' });
    if (r.ok) IDM.data = await r.json();
  } catch (e) {}
  if (!IDM.data) IDM.data = { packs: [] };
  return IDM.data;
}
function idmPackFor(dateStr) {
  var packs = (IDM.data && IDM.data.packs) || [];
  var exact = packs.filter(function (p) { return p.date === dateStr; })[0];
  if (exact) return exact;
  var past = packs.filter(function (p) { return p.date <= dateStr; });
  return past.length ? past[past.length - 1] : (packs[0] || null);
}
function idmCleanQuote(it) {
  var q = String(it.ex_series || '').replace(/\s+/g, ' ').trim();
  if (!q || q.length > 140) return '';
  if (q.toLowerCase().indexOf(String(it.en).toLowerCase().replace(/[?!.]/g, '')) === -1 &&
      q.toLowerCase().indexOf(String(it.en).toLowerCase().split(' ')[0]) === -1) return '';
  return q;
}
function idmBoldExample(it) {
  var ex = esc(it.ex_teach || '');
  var en = esc(it.en);
  var ix = ex.toLowerCase().indexOf(en.toLowerCase());
  if (ix >= 0) ex = ex.slice(0, ix) + '<b>' + ex.slice(ix, ix + en.length) + '</b>' + ex.slice(ix + en.length);
  return ex;
}
function idmPlay(btn, url) {
  try {
    if (IDM.audio) { IDM.audio.pause(); }
    if (btn.getAttribute('data-on') === '1') {
      btn.removeAttribute('data-on'); btn.textContent = '🔊';
      IDM.audio = null; return;
    }
    document.querySelectorAll('.idm-play[data-on="1"]').forEach(function (b) { b.removeAttribute('data-on'); b.textContent = '🔊'; });
    var a = new Audio(url);
    IDM.audio = a;
    btn.setAttribute('data-on', '1'); btn.textContent = '⏸';
    a.addEventListener('ended', function () { btn.removeAttribute('data-on'); btn.textContent = '🔊'; });
    a.play();
  } catch (e) {}
}
function idmSrcHTML(it) {
  if (it.link) return '<a class="idm-src idm-srclink" href="' + esc(it.link) + '">🎬 ' + esc(it.source) + ' ▶</a>';
  return '<span class="idm-src">' + esc(it.source) + '</span>';
}
/* Explainer (Alireza 2026-12-28): these idioms come from the app's own
   series — link readers into the Series section and the exact episode. */
function idmAboutHTML() {
  return '<div class="card idm-about"><p dir="rtl" style="margin:0 0 .6rem">این اصطلاح‌ها از سریال‌هایی اومدن که توی بخش «انگلیسی با سریال» گذاشتیم. اگه دوست داری، می‌تونی بری اونجا و کل سریال رو با صدای اصلی بازیگرها، متن انگلیسی و ترجمه‌ی فارسی ببینی و گوش بدی. روی برچسب 🎬 زیر هر اصطلاح هم بزنی، مستقیم می‌ری سرِ همون قسمتی که اون اصطلاح ازش اومده.</p>' +
    '<a class="btn idm-btn" href="#/series">🎬 رفتن به بخش سریال‌ها</a></div>';
}
function idmCardHTML(it, ix) {
  var q = idmCleanQuote(it);
  return '<div class="card idm-card">' +
    '<img class="idm-img" src="' + esc(it.img) + '" alt="" loading="lazy">' +
    '<div class="idm-body">' +
      '<div class="idm-top"><span class="idm-num">' + (ix + 1) + '</span>' +
      '<h3 class="idm-en">' + esc(it.en) + '</h3>' +
      '<button class="idm-play" data-idm-play="' + esc(it.audio) + '" aria-label="Listen">🔊</button>' +
      '<button class="save-word-btn idm-save" data-idm-save="' + esc(it.en) + '" aria-label="Bookmark this idiom" title="Save for later practice"><img src="/icons/bookmark.png" alt=""></button></div>' +
      '<div class="idm-fa" dir="rtl">' + esc(it.fa) + '</div>' +
      (it.note ? '<div class="idm-note" dir="rtl">' + esc(it.note) + '</div>' : '') +
      '<div class="idm-ex">' + idmBoldExample(it) + '</div>' +
      (q ? '<div class="idm-quote">“' + esc(q) + '”' + idmSrcHTML(it) + '</div>'
          : '<div class="idm-srcrow">' + idmSrcHTML(it) + '</div>') +
    '</div></div>';
}
function idmShuffle(a) {
  a = a.slice();
  for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
function idmBuildQuiz(pack) {
  var items = pack.items, qs = [];
  items.forEach(function (it, i) {
    var others = items.filter(function (x) { return x !== it; });
    var type = ['en2fa', 'gap', 'fa2en', 'en2fa', 'gap'][i % 5];
    if (type === 'en2fa') {
      qs.push({ kind: 'en2fa', it: it, q: '«' + it.en + '» یعنی چی؟', head: it.en,
        opts: idmShuffle([it.fa].concat(idmShuffle(others).slice(0, 3).map(function (x) { return x.fa; }))), a: it.fa });
    } else if (type === 'fa2en') {
      qs.push({ kind: 'fa2en', it: it, q: 'کدوم اصطلاح این معنی رو می‌ده؟', head: it.fa,
        opts: idmShuffle([it.en].concat(idmShuffle(others).slice(0, 3).map(function (x) { return x.en; }))), a: it.en });
    } else {
      var ex = it.ex_teach || '';
      var ix = ex.toLowerCase().indexOf(it.en.toLowerCase());
      var gapped = ix >= 0 ? ex.slice(0, ix) + '______' + ex.slice(ix + it.en.length) : ex;
      qs.push({ kind: 'gap', it: it, q: 'جای خالی رو با اصطلاح درست پر کن:', head: gapped,
        opts: idmShuffle([it.en].concat(idmShuffle(others).slice(0, 3).map(function (x) { return x.en; }))), a: it.en });
    }
  });
  return qs;
}
/* Build the pack's quiz in the standard quiz-engine format (19-quiz.js):
   kind 'idiom' runs in the same Duolingo-style player as every other quiz. */
function buildIdiomDeck(dateStr) {
  return idmLoad().then(function () {
    var pack = idmPackFor(IDM.currentDate || dateStr || todayStr());
    if (!pack) return [];
    IDM.quizPack = pack;
    return idmBuildQuiz(pack).map(function (x) {
      var question, rtl = false;
      if (x.kind === 'en2fa') question = '\u201C' + x.it.en + '\u201D \u06CC\u0639\u0646\u06CC \u0686\u06CC\u061F';
      else if (x.kind === 'fa2en') { question = '\u00AB' + x.it.fa + '\u00BB \u0628\u0647 \u0627\u0646\u06AF\u0644\u06CC\u0633\u06CC \u0686\u06CC \u0645\u06CC\u200C\u0634\u0647\u061F'; rtl = true; }
      else question = x.head;
      return { qtype: 'select', kind: 'idiom', question: question, rtl: rtl,
        options: x.opts, answer: x.opts.indexOf(x.a),
        explanation: x.it.fa + ' — ' + (x.it.ex_teach || '') };
    });
  });
}
/* Bookmark an idiom into the shared saved_words store (same as lesson and
   vocab saves, lesson_date ''), so it lands in Saved Words / Review. */
async function idmToggleSave(btn, it) {
  btn.disabled = true;
  try {
    var now = await toggleSaveWord(it.en, '', {
      meaning: '', pronunciation: '', example: it.ex_teach || '',
      persian: it.fa || '', pos: 'idiom', word_audio: it.audio || '', photo: it.img || '', level: ''
    });
    document.querySelectorAll('[data-idm-save]').forEach(function (b) {
      if (b.getAttribute('data-idm-save') === it.en) b.classList.toggle('saved', now);
    });
    if (now && typeof maybeSoftPushPrompt === 'function') maybeSoftPushPrompt();
  } finally { btn.disabled = false; }
}
async function idmPaintSaveButtons(v, pack) {
  try {
    var arr = await getSavedWords();
    var set = {};
    arr.forEach(function (x) { if (!x.lesson_date) set[String(x.word || '').toLowerCase()] = 1; });
    v.querySelectorAll('[data-idm-save]').forEach(function (b) {
      b.classList.toggle('saved', !!set[String(b.getAttribute('data-idm-save') || '').toLowerCase()]);
    });
  } catch (e) {}
}
function idmDoneScore(dateStr) {
  var s = localStorage.getItem('el_idiom_done_' + dateStr);
  return s === null ? null : parseInt(s, 10);
}
function idmVisiblePacks() {
  var t = todayStr();
  return ((IDM.data && IDM.data.packs) || []).filter(function (p) { return p.date <= t; })
    .slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
}
var IDM_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function idmDateLabel(dateStr) {
  var p = dateStr.split('-');
  return IDM_MONTHS[parseInt(p[1], 10) - 1] + ' ' + parseInt(p[2], 10);
}
/* The path hub: one node per day, grammar-path style, growing daily. */
async function renderIdiomPath(v) {
  v.innerHTML = '<div class="empty">Loading…</div>';
  await idmLoad();
  var packs = idmVisiblePacks();
  var t = todayStr();
  var total = 0, learned = 0, donePacks = 0;
  packs.forEach(function (p) {
    total += p.items.length;
    if (idmDoneScore(p.date) !== null) { learned += p.items.length; donePacks++; }
  });
  try { trackEvent('idiom_path_open', { packs: packs.length }); } catch (e) {}
  var pct = packs.length ? Math.round(donePacks / packs.length * 100) : 0;
  var dxs = [0, -46, -58, -46, 0, 46, 58, 46];
  var nodes = packs.map(function (p, i) {
    var done = idmDoneScore(p.date);
    var isToday = p.date === t;
    var sym = done !== null ? '✓' : (isToday ? '🔥' : String(i + 1));
    var cls = 'gp-node' + (done !== null ? ' done' : '') + (isToday && done === null ? ' current' : '');
    var score = done !== null ? '<span class="gp-score">✓ ' + done + '/' + p.items.length + '</span>' : '';
    return '<div class="gp-row" style="transform:translateX(' + dxs[i % dxs.length] + 'px)">' +
      (isToday && done === null ? '<span class="gp-start">START</span>' : '') +
      '<a class="' + cls + '" href="#/idioms/' + p.date + '" aria-label="Idioms ' + p.date + '"><span class="gp-node-sym">' + sym + '</span></a>' +
      '<span class="gp-label"><b>' + esc(p.items[0] ? p.items[0].en : '') + '</b><br><small>' +
      (isToday ? 'Today · ' : '') + idmDateLabel(p.date) + ' · ' + p.items.length + ' idioms</small></span>' + score +
      '</div>';
  }).join('');
  v.innerHTML =
    '<div class="lesson-head"><h1 class="lesson-title">🔥 English Idioms</h1>' +
    '<p dir="rtl" style="margin:.2rem 0 0">اصطلاحات انگلیسی — هر روز یه خونه‌ی تازه به مسیر اضافه می‌شه؛ هر خونه ۵ اصطلاح از سریال‌ها با عکس، صدا و کوئیز 🎬</p></div>' +
    '<div class="gp-progress"><div class="gp-progress-txt" dir="rtl">تا امروز ' + learned + ' اصطلاح از ' + total + ' تا رو یاد گرفتی 🎉</div>' +
    '<div class="gp-bar"><div class="gp-bar-fill" style="width:' + pct + '%"></div></div></div>' +
    idmAboutHTML() +
    (packs.length ? '<div class="idp-path">' + nodes + '</div>'
      : '<div class="empty">No idiom pack yet — check back tomorrow.</div>');
  var cur = v.querySelector('.gp-node.current');
  if (cur) setTimeout(function () { try { cur.scrollIntoView({ block: 'center' }); } catch (e) {} }, 80);
}
/* One day's pack: the 5 cards + quiz. */
async function renderIdiomPack(v, arg) {
  v.innerHTML = '<div class="empty">Loading…</div>';
  var data = await idmLoad();
  var pack = idmPackFor(arg || todayStr());
  if (!pack) { v.innerHTML = '<div class="empty">No idiom pack yet — check back tomorrow.</div>'; return; }
  try { trackEvent('idiom_open', { date: pack.date }); } catch (e) {}
  IDM.currentDate = pack.date;
  v.innerHTML =
    '<a class="scn-back" href="#/idioms">‹ <span dir="rtl">مسیر اصطلاحات</span></a>' +
    '<div class="lesson-head"><div class="hero-date">' + esc(pack.date) + (pack.date === todayStr() ? ' · <b>Today</b>' : '') + '</div>' +
    '<h1 class="lesson-title">English Idioms</h1>' +
    '<p dir="rtl" style="margin:.2rem 0 0">اصطلاحات انگلیسی — هر روز ۵ اصطلاح از سریال‌هایی که همین‌جا می‌بینی 🎬</p></div>' +
    idmPackBodyHTML(pack);
  idmWirePack(v, pack);
}
function idmPackBodyHTML(pack) {
  var doneScore = idmDoneScore(pack.date);
  return idmAboutHTML() + pack.items.map(idmCardHTML).join('') +
    '<div class="card idm-quiz-card"><h3>📝 Quiz time</h3>' +
    '<p dir="rtl">۵ سؤال از اصطلاح‌های این پک — برای هر پک ۲۰ امتیاز ⭐</p>' +
    (doneScore !== null ? '<p dir="rtl">✓ این پک رو قبلاً تموم کردی — نمره‌ت: ' + doneScore + ' از ' + pack.items.length + '</p>' : '') +
    '<button class="btn idm-btn" data-action="quiz-start" data-kind="idiom">Start the quiz</button></div>';
}
function idmWirePack(v, pack) {
  v.querySelectorAll('[data-idm-play]').forEach(function (b) {
    b.addEventListener('click', function () { idmPlay(b, b.getAttribute('data-idm-play')); });
  });
  v.querySelectorAll('[data-idm-save]').forEach(function (b) {
    b.addEventListener('click', function () {
      var it = pack.items.filter(function (x) { return x.en === b.getAttribute('data-idm-save'); })[0];
      if (it) idmToggleSave(b, it);
    });
  });
  idmPaintSaveButtons(v, pack);
}
/* The lesson view's Idioms tab: this lesson date's pack, in place. */
async function renderIdiomLessonTab(body, m) {
  body.innerHTML = '<div class="empty">Loading…</div>';
  await idmLoad();
  var packs = (IDM.data && IDM.data.packs) || [];
  var pack = packs.filter(function (p) { return p.date === (m && m.date); })[0];
  if (!pack) {
    body.innerHTML = '<div class="card plain"><p dir="rtl" style="margin:0 0 .7rem">برای این درس پک اصطلاحی ثبت نشده.</p>' +
      '<a class="btn idm-btn" href="#/idioms">🔥 مسیر اصطلاحات</a></div>';
    return;
  }
  IDM.currentDate = pack.date;
  try { trackEvent('idiom_open', { date: pack.date, from: 'lesson-tab' }); } catch (e) {}
  body.innerHTML = idmPackBodyHTML(pack);
  idmWirePack(body, pack);
}
async function renderIdioms(v, arg) {
  if (arg) { renderIdiomPack(v, arg); } else { renderIdiomPath(v); }
}
/* Home banner (mirrors paintGrammarBanner): fills #home-idioms-wrap. */
function paintIdiomsBanner() {
  var wrap = document.getElementById('home-idioms-wrap');
  if (!wrap || wrap.getAttribute('data-done')) return;
  wrap.setAttribute('data-done', '1');
  wrap.innerHTML = '<a class="hm-card" href="#/idioms">' +
    '<span class="hm-icon">🔥</span><span class="hm-main"><span class="hm-kicker">Idioms</span>' +
    '<span class="hm-title">English Idioms</span>' +
    '<span class="hm-subtxt" dir="rtl">هر روز ۵ اصطلاح تازه از سریال‌ها — با عکس، صدا و کوئیز</span></span>' +
    '<span class="hm-btn hm-btn-soft">Explore →</span></a>';
  idmLoad().then(function () {
    var packs = idmVisiblePacks(), learned = 0;
    packs.forEach(function (p) { if (idmDoneScore(p.date) !== null) learned += p.items.length; });
    var sub = wrap.querySelector('.hm-subtxt');
    if (sub && learned > 0) sub.textContent = 'تا امروز ' + learned + ' اصطلاح یاد گرفتی — امروز هم ۵ تای تازه منتظرته 🔥';
  }).catch(function () {});
}
