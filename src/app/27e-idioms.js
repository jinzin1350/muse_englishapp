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
function idmCardHTML(it, ix) {
  var q = idmCleanQuote(it);
  return '<div class="card idm-card">' +
    '<img class="idm-img" src="' + esc(it.img) + '" alt="" loading="lazy">' +
    '<div class="idm-body">' +
      '<div class="idm-top"><span class="idm-num">' + (ix + 1) + '</span>' +
      '<h3 class="idm-en">' + esc(it.en) + '</h3>' +
      '<button class="idm-play" data-idm-play="' + esc(it.audio) + '" aria-label="Listen">🔊</button></div>' +
      '<div class="idm-ipa">' + esc(it.ipa) + '</div>' +
      '<div class="idm-fa" dir="rtl">' + esc(it.fa) + '</div>' +
      (it.note ? '<div class="idm-note" dir="rtl">' + esc(it.note) + '</div>' : '') +
      '<div class="idm-ex">' + idmBoldExample(it) + '</div>' +
      (q ? '<div class="idm-quote">“' + esc(q) + '”<span class="idm-src">' + esc(it.source) + '</span></div>'
          : '<div class="idm-srcrow"><span class="idm-src">' + esc(it.source) + '</span></div>') +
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
function idmRenderQuizStep(host, pack) {
  var st = IDM.quiz;
  if (st.i >= st.qs.length) {
    var doneKey = 'el_idiom_done_' + pack.date;
    var first = !localStorage.getItem(doneKey);
    localStorage.setItem(doneKey, String(st.score));
    if (first) {
      try { awardPoints('idiom_pack', 20, pack.date, false, { score: st.score }); } catch (e) {}
      try { trackEvent('idiom_quiz_done', { date: pack.date, score: st.score }); } catch (e) {}
    }
    host.innerHTML = '<div class="idm-done"><div class="idm-done-ico">' + (st.score >= 4 ? '🎉' : '💪') + '</div>' +
      '<h3>' + st.score + ' / ' + st.qs.length + '</h3>' +
      '<p dir="rtl">' + (st.score >= 4 ? 'آفرین! اصطلاح‌های امروز رو یاد گرفتی.' : 'خوب بود! یه بار دیگه کارت‌ها رو نگاه کن و دوباره امتحان کن.') + '</p>' +
      '<button class="btn idm-btn" data-idm-retry="1">Try again</button></div>';
    var rb = host.querySelector('[data-idm-retry]');
    if (rb) rb.addEventListener('click', function () { idmStartQuiz(host, pack); });
    return;
  }
  var q = st.qs[st.i];
  host.innerHTML = '<div class="idm-q">' +
    '<div class="idm-q-count">Question ' + (st.i + 1) + ' of ' + st.qs.length + '</div>' +
    '<p class="idm-q-fa" dir="rtl">' + esc(q.q) + '</p>' +
    '<div class="idm-q-head">' + esc(q.head) + '</div>' +
    q.opts.map(function (o) {
      var rtl = /[\u0600-\u06FF]/.test(o) ? ' dir="rtl"' : '';
      return '<button class="idm-opt" data-idm-opt="' + esc(o) + '"' + rtl + '>' + esc(o) + '</button>';
    }).join('') + '</div>';
  host.querySelectorAll('[data-idm-opt]').forEach(function (b) {
    b.addEventListener('click', function () {
      var ok = b.getAttribute('data-idm-opt') === q.a;
      if (ok) st.score++;
      host.querySelectorAll('.idm-opt').forEach(function (o) {
        o.disabled = true;
        if (o.getAttribute('data-idm-opt') === q.a) o.classList.add('right');
        else if (o === b) o.classList.add('wrong');
      });
      setTimeout(function () { st.i++; idmRenderQuizStep(host, pack); }, 750);
    });
  });
}
function idmStartQuiz(host, pack) {
  IDM.quiz = { qs: idmBuildQuiz(pack), i: 0, score: 0 };
  idmRenderQuizStep(host, pack);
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
  v.innerHTML =
    '<a class="scn-back" href="#/idioms">‹ <span dir="rtl">مسیر اصطلاحات</span></a>' +
    '<div class="lesson-head"><div class="hero-date">' + esc(pack.date) + (pack.date === todayStr() ? ' · <b>Today</b>' : '') + '</div>' +
    '<h1 class="lesson-title">English Idioms</h1>' +
    '<p dir="rtl" style="margin:.2rem 0 0">اصطلاحات انگلیسی — هر روز ۵ اصطلاح از سریال‌هایی که همین‌جا می‌بینی 🎬</p></div>' +
    pack.items.map(idmCardHTML).join('') +
    '<div class="card idm-quiz-card"><h3>📝 Quiz time</h3>' +
    '<p dir="rtl">۵ سؤال از اصطلاح‌های امروز — برای هر پک ۲۰ امتیاز ⭐</p>' +
    '<div id="idm-quiz"><button class="btn idm-btn" data-idm-start="1">Start the quiz</button></div></div>';
  v.querySelectorAll('[data-idm-play]').forEach(function (b) {
    b.addEventListener('click', function () { idmPlay(b, b.getAttribute('data-idm-play')); });
  });
  var sb2 = v.querySelector('[data-idm-start]');
  if (sb2) sb2.addEventListener('click', function () { idmStartQuiz(document.getElementById('idm-quiz'), pack); });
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
