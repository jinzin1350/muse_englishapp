/* ================= English Idioms — 2026-12-28 (Alireza's order) ======
   A daily pack of 5 idioms mined from the app's own series (Friends,
   Modern Family, House of Cards, The Diplomat). Each idiom: photo, IPA,
   Persian meaning + note, American audio, a clean teaching example, the
   series line it came from, and a 5-question quiz at the end of the pack.
   Data: data/idioms/index.json {packs:[{date, items:[...]}]} — a nightly
   job appends tomorrow's pack. The same pack is surfaced inside that
   day's daily lesson via idiomStripInto(). */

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
async function renderIdioms(v, arg) {
  v.innerHTML = '<div class="empty">Loading…</div>';
  var data = await idmLoad();
  var pack = idmPackFor(arg || todayStr());
  if (!pack) { v.innerHTML = '<div class="empty">No idiom pack yet — check back tomorrow.</div>'; return; }
  try { trackEvent('idiom_open', { date: pack.date }); } catch (e) {}
  var chips = data.packs.map(function (p) {
    return '<button class="idm-chip' + (p.date === pack.date ? ' on' : '') + '" data-idm-date="' + p.date + '">' + p.date.slice(5) + '</button>';
  }).join('');
  v.innerHTML =
    '<div class="lesson-head"><div class="hero-date">' + esc(pack.date) + (pack.date === todayStr() ? ' · <b>Today</b>' : '') + '</div>' +
    '<h1 class="lesson-title">English Idioms</h1>' +
    '<p dir="rtl" style="margin:.2rem 0 0">اصطلاحات انگلیسی — هر روز ۵ اصطلاح از سریال‌هایی که همین‌جا می‌بینی 🎬</p></div>' +
    '<div class="idm-chips">' + chips + '</div>' +
    pack.items.map(idmCardHTML).join('') +
    '<div class="card idm-quiz-card"><h3>📝 Quiz time</h3>' +
    '<p dir="rtl">۵ سؤال از اصطلاح‌های امروز — برای هر پک ۲۰ امتیاز ⭐</p>' +
    '<div id="idm-quiz"><button class="btn idm-btn" data-idm-start="1">Start the quiz</button></div></div>';
  v.querySelectorAll('[data-idm-play]').forEach(function (b) {
    b.addEventListener('click', function () { idmPlay(b, b.getAttribute('data-idm-play')); });
  });
  v.querySelectorAll('[data-idm-date]').forEach(function (b) {
    b.addEventListener('click', function () { window.location.hash = '#/idioms/' + b.getAttribute('data-idm-date'); });
  });
  var sb2 = v.querySelector('[data-idm-start]');
  if (sb2) sb2.addEventListener('click', function () { idmStartQuiz(document.getElementById('idm-quiz'), pack); });
}
/* Strip inside the daily lesson: today's 5 idioms under the lesson. */
async function idiomStripInto(v, dateStr) {
  try {
    if (!v || document.getElementById('idm-strip')) return;
    await idmLoad();
    var pack = idmPackFor(dateStr);
    if (!pack || pack.date !== dateStr) return;
    var d = document.createElement('div');
    d.className = 'card idm-strip'; d.id = 'idm-strip';
    d.innerHTML = '<div class="idm-strip-h">🔥 <b>Today’s Idioms</b> <span dir="rtl">اصطلاحات امروز</span></div>' +
      '<div class="idm-strip-words">' + pack.items.map(function (it) { return '<span class="idm-word">' + esc(it.en) + '</span>'; }).join('') + '</div>' +
      '<button class="btn idm-btn" id="idm-strip-go">Learn today’s 5 idioms →</button>';
    v.appendChild(d);
    document.getElementById('idm-strip-go').addEventListener('click', function () {
      window.location.hash = '#/idioms/' + pack.date;
    });
  } catch (e) {}
}
