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
  /* Canada life track (2026-12-06, Alireza): 200 newcomer scenarios in 14
     categories; per-scenario speakers (Newcomer + the other party). */
  canada: { route: 'canada', file: 'canada', ico: '🍁', titleFa: 'انگلیسی برای زندگی واقعی در کانادا', titleEn: 'Real-Life English in Canada', tipLabel: '🍁 نکتهٔ کانادا' },
  /* Job tracks (2026-12-05, Alireza): same engine as Uber, worker/client
     roles, 100 scenarios each with 20+ dialogue lines. */
  nails: { route: 'nails', file: 'nails', ico: '💅', titleFa: 'انگلیسی برای ناخن‌کارها', titleEn: 'English for Nail Technicians', workerLabel: 'Technician', clientLabel: 'Client', tipLabel: '💡 نکتهٔ حرفه‌ای' },
  hair: { route: 'hair', file: 'hair', ico: '💇‍♀️', titleFa: 'انگلیسی برای آرایشگرهای مو', titleEn: 'English for Hair Stylists', workerLabel: 'Stylist', clientLabel: 'Client', tipLabel: '💡 نکتهٔ حرفه‌ای' },
  makeup: { route: 'makeup', file: 'makeup', ico: '💄', titleFa: 'انگلیسی برای میکاپ‌آرتیست‌ها', titleEn: 'English for Makeup Artists', workerLabel: 'Artist', clientLabel: 'Client', tipLabel: '💡 نکتهٔ حرفه‌ای' },
  /* Job tracks round 2 (2026-12-06, Alireza): cashiers + restaurant staff. */
  cashier: { route: 'cashier', file: 'cashier', ico: '🧾', titleFa: 'انگلیسی برای صندوقدارها', titleEn: 'English for Cashiers', workerLabel: 'Cashier', clientLabel: 'Customer', tipLabel: '💡 نکتهٔ حرفه‌ای' },
  restaurant: { route: 'restaurant', file: 'restaurant', ico: '🍽️', titleFa: 'انگلیسی برای باریستاها و گارسون‌ها', titleEn: 'English for Baristas & Servers', workerLabel: 'Server', clientLabel: 'Guest', tipLabel: '💡 نکتهٔ حرفه‌ای' }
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

/* ---- Path gates (Alireza, 2026-12-06): Duolingo-style chain lock on the
   scenario path. VIP: no locks, unlimited. Regular users: scenarios unlock
   one-by-one in track order, and only ONE new scenario per day (across all
   scenario tracks); replaying a finished scenario is always free. ---- */
/* state.user carries no is_vip (see 12-onboarding) — the VIP page and IELTS
   query profiles directly; do the same, cached for the session. */
var _scnVip = null;
function scnIsVip() { return _scnVip === true || !!(state.user && state.user.isVip); }
async function scnLoadVip() {
  if (_scnVip !== null) return _scnVip;
  if (state.user && state.user.isVip) { _scnVip = true; return true; }
  _scnVip = false;
  try {
    if (cloudReady() && state.user && state.user.id) {
      const r = await sb.from('profiles').select('is_vip').eq('id', state.user.id).single();
      if (r && r.data) { _scnVip = !!r.data.is_vip; state.user.isVip = _scnVip; }
    }
  } catch (e) {}
  return _scnVip;
}
function scnDayStr() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function scnDailyPick() {
  try {
    const p = JSON.parse(localStorage.getItem('muse_scn_day_v1') || 'null');
    return (p && p.date === scnDayStr() && p.key) ? p.key : null;
  } catch (e) { return null; }
}
function scnSetDailyPick(track, slug) {
  try { localStorage.setItem('muse_scn_day_v1', JSON.stringify({ date: scnDayStr(), key: track + '/' + slug })); } catch (e) {}
}
/* GATES SUSPENDED (Alireza's order, 2026-12-07): the chain lock and the
   one-new-scenario-a-day rule are OFF for everyone until he says otherwise —
   every user can open any scenario. Flip this one flag to bring them back. */
var SCN_GATES_OFF = true;
/* Returns null when the scenario may open, else {kind:'chain'|'daily', cur}
   where cur is the track's first unfinished scenario (for the chain sheet). */
function scnGate(list, track, scn) {
  if (SCN_GATES_OFF) return null;
  if (scnIsVip() || scnIsDone(track, scn.slug)) return null;
  const idx = list.findIndex(function (s) { return s.slug === scn.slug; });
  for (let i = 0; i < idx; i++) {
    if (!scnIsDone(track, list[i].slug)) return { kind: 'chain', cur: list[i] };
  }
  const pick = scnDailyPick();
  if (pick && pick !== track + '/' + scn.slug) return { kind: 'daily', cur: null };
  return null;
}

/* Scenario UI chrome follows the app language rule (A1–B1 = Persian) directly:
   these labels are not in the fa-ui dictionary, so pick by uiLang() here. */
function scnFa() { return typeof uiLang === 'function' && uiLang() === 'fa'; }
function scnT(en, fa) { return scnFa() ? fa : en; }

var _scnAudio = null;
var _scnAll = null;   /* active Play-all session {btn}; its steps token-check it */
function scnStopAudio() {
  try { if (_scnAudio) { _scnAudio.pause(); _scnAudio.src = ''; _scnAudio = null; } } catch (e) {}
  document.querySelectorAll('.scn-line.playing').forEach(function (b) { b.classList.remove('playing'); });
  if (!_scnAll) document.querySelectorAll('.scn-playall.playing').forEach(function (b) { b.classList.remove('playing'); });
  document.querySelectorAll('.scn-msg.on').forEach(function (m) { m.classList.remove('on'); });
}
/* Highlight the bubble whose line is playing and keep it in view; the
   play bar counts «n / total» while anything plays. */
function scnSetLineActive(i) {
  document.querySelectorAll('.scn-msg.on').forEach(function (m) { m.classList.remove('on'); });
  const msg = document.querySelector('.scn-msg[data-mi="' + i + '"]');
  if (!msg) return;
  msg.classList.add('on');
  try { msg.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {}
  const c = document.getElementById('scn-play-count');
  if (c) c.textContent = (i + 1) + ' / ' + document.querySelectorAll('.scn-msg').length;
}
function scnEndAll() {
  const sess = _scnAll; _scnAll = null;
  if (sess && sess.btn) { sess.btn.classList.remove('playing'); sess.btn.innerHTML = '▶ ' + scnT('Play all', 'پخش همه'); }
  const c = document.getElementById('scn-play-count');
  if (c) { const n = document.querySelectorAll('.scn-msg').length; if (n) c.textContent = scnFa() ? faNum(n) + ' خط' : (n + (n === 1 ? ' line' : ' lines')); }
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
  if (_scnAll) scnEndAll();
  scnPlayClip('media/scenarios/' + track + '/' + slug + '/l' + String(idx + 1).padStart(2, '0') + '.mp3', btn);
  scnSetLineActive(idx);
}
function scnPlayAll(track, scn, btn) {
  if (_scnAll) { scnStopAudio(); scnEndAll(); return; }   /* tapping again stops */
  scnStopAudio();
  const sess = { btn: btn };
  _scnAll = sess;
  if (btn) { btn.classList.add('playing'); btn.innerHTML = '⏸ ' + scnT('Stop', 'توقف'); }
  let i = 0;
  const step = function () {
    if (_scnAll !== sess) return;
    if (state.view !== SCN_TRACKS[track].route) { scnEndAll(); return; }
    if (i >= scn.dialogue.length) { scnEndAll(); return; }
    const idx = i;
    i++;
    const rowBtn = document.querySelector('.scn-line[data-i="' + idx + '"]');
    scnPlayClip('media/scenarios/' + track + '/' + scn.slug + '/l' + String(idx + 1).padStart(2, '0') + '.mp3', rowBtn,
      function () { setTimeout(step, 350); });
    scnSetLineActive(idx);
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
  /* Real-Life + Canada share ONE hub page (2026-12-06, Alireza's order:
     the 200 Canada scenarios live inside the Real-Life English page). */
  if (track === 'general' || track === 'canada') { renderScenarioHubMerged(v); return; }
  renderScenarioHub(v, track);
}

/* Job-quest deep link (2026-12-14, Alireza): the daily «job scenario» quest
   used to link to #/scenarios — the Real-Life hub, which holds only the
   general + Canada tracks, so learners did a Canada scenario there and the
   quest never completed (markJobQuest only counts the six job tracks).
   This resolver sends them straight into the first unfinished scenario of
   a job track (uber first, then nails, hair, makeup, cashier, restaurant);
   if every job scenario is done it opens the Uber track page. */
async function renderJobQuestGo(v) {
  v.innerHTML = '<div class="empty">Loading…</div>';
  await scnSyncDone();
  const order = ['uber', 'nails', 'hair', 'makeup', 'cashier', 'restaurant'];
  for (const t of order) {
    const list = await scnLoad(t);
    const next = list.find(function (s) { return !scnIsDone(t, s.slug); });
    if (next) {
      if (state.view !== 'jobquest') return;
      location.hash = '#/' + SCN_TRACKS[t].route + '/' + next.slug;
      return;
    }
  }
  if (state.view === 'jobquest') location.hash = '#/uber';
}

/* Category banner gradients for the path (Duolingo-unit feel). */
var SCN_CAT_GRADS = [['#F6AC68', '#E8833A'], ['#4FC3F7', '#1CB0F6'], ['#7ED957', '#46A302'], ['#CE82FF', '#A560E8'], ['#FF8FA3', '#FF4B4B'], ['#FFD166', '#FF9600'], ['#4FE3C1', '#12B5A5'], ['#F783AC', '#E64980'], ['#74C0FC', '#4DABF7'], ['#B197FC', '#9775FA'], ['#FFA8A8', '#FA5252'], ['#63E6BE', '#0CA678']];
var SCN_OFFSETS = [0, 46, 78, 46, 0, -46, -78, -46];

async function renderScenarioHub(v, track) {
  const meta = SCN_TRACKS[track];
  v.innerHTML = '<div class="empty">Loading…</div>';
  const list = await scnLoad(track);
  await scnSyncDone();
  await scnLoadVip();
  if (state.view !== meta.route) return;
  const vip = scnIsVip();
  const done = list.filter(function (s) { return scnIsDone(track, s.slug); }).length;
  const curIdx = list.findIndex(function (s) { return !scnIsDone(track, s.slug); });
  let html = '<a class="scn-back" href="#/home">‹ Home</a>' +
    '<h1 class="scn-h1">' + meta.ico + ' ' + esc(meta.titleEn) + '</h1>' +
    '<p class="scn-sub" dir="rtl" lang="fa">' + esc(meta.titleFa) + ' · ' + done + ' / ' + list.length + '</p>' +
    '<p class="gp-hint" id="scnp-hint" hidden></p>';
  if (!vip) {
    const pick = scnDailyPick();
    if (pick) {
      const pt = pick.split('/')[0], ps = pick.split('/')[1];
      const pMeta = SCN_TRACKS[pt];
      const pList = pt === track ? list : await scnLoad(pt);
      const pScn = pList.find(function (s) { return s.slug === ps; });
      html += '<p class="scnp-note">📅 ' + scnT('Today\'s scenario: ', 'سناریوی امروز: ') + '<b>' + esc(pScn ? pScn.titleEn : ps) + '</b>' + (pMeta && pt !== track ? ' (' + esc(pMeta.titleEn) + ')' : '') + scnT(' · a new one opens tomorrow — ', ' · یه سناریوی جدید فردا باز می‌شه — ') + '<a href="#/vip">👑 VIP: ' + scnT('no locks, unlimited', 'بدون قفل، نامحدود') + '</a></p>';
    } else {
      html += '<p class="scnp-note">📅 ' + scnT('One new scenario a day', 'روزی یک سناریوی جدید') + ' — <a href="#/vip">👑 VIP: ' + scnT('no locks, unlimited', 'بدون قفل، نامحدود') + '</a></p>';
    }
  }
  const cats = [];
  list.forEach(function (s) { if (cats.indexOf(s.category) === -1) cats.push(s.category); });
  let nodeIdx = 0;
  cats.forEach(function (cat, ci) {
    const items = list.filter(function (s) { return s.category === cat; });
    const catDone = items.filter(function (s) { return scnIsDone(track, s.slug); }).length;
    const grad = SCN_CAT_GRADS[ci % SCN_CAT_GRADS.length];
    html += '<div class="gp-sec" style="background:linear-gradient(135deg,' + grad[0] + ',' + grad[1] + ')">' +
      '<b dir="rtl" lang="fa">' + esc(items[0].categoryFa || cat) + '</b>' +
      '<span>' + catDone + ' / ' + items.length + '</span></div>';
    items.forEach(function (s) {
      const gi = list.indexOf(s);
      const isDone = scnIsDone(track, s.slug);
      const isCurrent = !vip && gi === curIdx;
      const locked = !SCN_GATES_OFF && !vip && !isDone && gi > curIdx;
      const dx = SCN_OFFSETS[nodeIdx % SCN_OFFSETS.length]; nodeIdx++;
      const sym = isDone ? '✓' : (locked ? '🔒' : meta.ico);
      const node = locked
        ? '<button class="gp-node locked" type="button" data-scnp-locked="1" aria-label="' + esc(s.titleEn) + '"><span class="gp-node-sym">' + sym + '</span></button>'
        : '<a class="gp-node' + (isDone ? ' done' : '') + (isCurrent ? ' current' : '') + '" href="#/' + meta.route + '/' + esc(s.slug) + '" aria-label="' + esc(s.titleEn) + '"><span class="gp-node-sym">' + sym + '</span></a>';
      html += '<div class="gp-row" style="transform:translateX(' + dx + 'px)">' +
        (isCurrent ? '<span class="gp-start">START</span>' : '') +
        node +
        '<span class="gp-label" dir="rtl" lang="fa">' + esc(s.titleFa) + '</span>' +
        '<span class="scnp-en">' + esc(s.titleEn) + ' · ' + esc(String(s.level || '').toUpperCase()) + '</span>' +
        '</div>';
    });
  });
  v.innerHTML = html;
  v.querySelectorAll('[data-scnp-locked]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const hint = document.getElementById('scnp-hint');
      if (hint) { hint.hidden = false; hint.textContent = 'Finish the scenarios before this one to unlock it 🔒 — 👑 VIP has no locks.'; hint.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
      btn.classList.remove('shake'); void btn.offsetWidth; btn.classList.add('shake');
    });
  });
  const cur = v.querySelector('.gp-node.current');
  if (cur) setTimeout(function () { cur.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 350);
  trackEvent('scenario_hub', { track: track, done: done });
}

/* Merged Real-Life hub: the 6 everyday scenarios first, then Canada's
   200 in their 14 categories — one path on one page. Data, audio paths,
   done-state and the chain locks stay per-track underneath (canada nodes
   still open the canada player at #/canada/<slug>); only the hub is
   combined. #/canada with no slug lands here too. */
async function renderScenarioHubMerged(v) {
  const meta = SCN_TRACKS.general;
  v.innerHTML = '<div class="empty">Loading…</div>';
  const sections = [];
  for (const t of ['general', 'canada']) {
    sections.push({ track: t, meta: SCN_TRACKS[t], list: await scnLoad(t) });
  }
  await scnSyncDone();
  await scnLoadVip();
  if (state.view !== 'scenarios' && state.view !== 'canada') return;
  const vip = scnIsVip();
  let totalAll = 0, doneAll = 0;
  sections.forEach(function (sec) {
    totalAll += sec.list.length;
    sec.done = sec.list.filter(function (s) { return scnIsDone(sec.track, s.slug); }).length;
    doneAll += sec.done;
    sec.curIdx = sec.list.findIndex(function (s) { return !scnIsDone(sec.track, s.slug); });
  });
  let html = '<a class="scn-back" href="#/home">‹ Home</a>' +
    '<h1 class="scn-h1">' + meta.ico + ' ' + esc(meta.titleEn) + '</h1>' +
    '<p class="scn-sub" dir="rtl" lang="fa">' + esc(meta.titleFa) + ' · ' + doneAll + ' / ' + totalAll + '</p>' +
    '<p class="gp-hint" id="scnp-hint" hidden></p>';
  if (!vip) {
    const pick = scnDailyPick();
    if (pick) {
      const pt = pick.split('/')[0], ps = pick.split('/')[1];
      const pMeta = SCN_TRACKS[pt];
      const inPage = pt === 'general' || pt === 'canada';
      const pSec = sections.find(function (sec) { return sec.track === pt; });
      const pList = pSec ? pSec.list : (pt && SCN_TRACKS[pt] ? await scnLoad(pt) : []);
      const pScn = pList.find(function (s) { return s.slug === ps; });
      html += '<p class="scnp-note">📅 ' + scnT('Today\'s scenario: ', 'سناریوی امروز: ') + '<b>' + esc(pScn ? pScn.titleEn : ps) + '</b>' + (pMeta && !inPage ? ' (' + esc(pMeta.titleEn) + ')' : '') + scnT(' · a new one opens tomorrow — ', ' · یه سناریوی جدید فردا باز می‌شه — ') + '<a href="#/vip">👑 VIP: ' + scnT('no locks, unlimited', 'بدون قفل، نامحدود') + '</a></p>';
    } else {
      html += '<p class="scnp-note">📅 ' + scnT('One new scenario a day', 'روزی یک سناریوی جدید') + ' — <a href="#/vip">👑 VIP: ' + scnT('no locks, unlimited', 'بدون قفل، نامحدود') + '</a></p>';
    }
  }
  let nodeIdx = 0, ci = 0;
  sections.forEach(function (sec) {
    const cats = [];
    sec.list.forEach(function (s) { if (cats.indexOf(s.category) === -1) cats.push(s.category); });
    cats.forEach(function (cat) {
      const items = sec.list.filter(function (s) { return s.category === cat; });
      const catDone = items.filter(function (s) { return scnIsDone(sec.track, s.slug); }).length;
      const grad = SCN_CAT_GRADS[ci % SCN_CAT_GRADS.length]; ci++;
      html += '<div class="gp-sec" style="background:linear-gradient(135deg,' + grad[0] + ',' + grad[1] + ')">' +
        '<b dir="rtl" lang="fa">' + esc(items[0].categoryFa || cat) + '</b>' +
        '<span>' + catDone + ' / ' + items.length + '</span></div>';
      items.forEach(function (s) {
        const gi = sec.list.indexOf(s);
        const isDone = scnIsDone(sec.track, s.slug);
        const isCurrent = !vip && gi === sec.curIdx;
        const locked = !SCN_GATES_OFF && !vip && !isDone && gi > sec.curIdx;
        const dx = SCN_OFFSETS[nodeIdx % SCN_OFFSETS.length]; nodeIdx++;
        const sym = isDone ? '✓' : (locked ? '🔒' : sec.meta.ico);
        const node = locked
          ? '<button class="gp-node locked" type="button" data-scnp-locked="1" aria-label="' + esc(s.titleEn) + '"><span class="gp-node-sym">' + sym + '</span></button>'
          : '<a class="gp-node' + (isDone ? ' done' : '') + (isCurrent ? ' current' : '') + '" href="#/' + sec.meta.route + '/' + esc(s.slug) + '" aria-label="' + esc(s.titleEn) + '"><span class="gp-node-sym">' + sym + '</span></a>';
        html += '<div class="gp-row" style="transform:translateX(' + dx + 'px)">' +
          (isCurrent ? '<span class="gp-start">START</span>' : '') +
          node +
          '<span class="gp-label" dir="rtl" lang="fa">' + esc(s.titleFa) + '</span>' +
          '<span class="scnp-en">' + esc(s.titleEn) + ' · ' + esc(String(s.level || '').toUpperCase()) + '</span>' +
          '</div>';
      });
    });
  });
  v.innerHTML = html;
  v.querySelectorAll('[data-scnp-locked]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const hint = document.getElementById('scnp-hint');
      if (hint) { hint.hidden = false; hint.textContent = 'Finish the scenarios before this one to unlock it 🔒 — 👑 VIP has no locks.'; hint.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
      btn.classList.remove('shake'); void btn.offsetWidth; btn.classList.add('shake');
    });
  });
  const cur = v.querySelector('.gp-node.current');
  if (cur) setTimeout(function () { cur.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 350);
  trackEvent('scenario_hub', { track: 'general+canada', done: doneAll });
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
  /* Path gates (chain lock + one new scenario a day for non-VIP). */
  await scnLoadVip();
  const gate = scnGate(list, track, scn);
  if (gate) {
    /* Gate card design (2026-12-06, Alireza's mockup): soft card with
       corner waves, a CSS calendar showing TODAY's date, an orange
       underline swoosh, the scenario name in a peach pill, a big orange
       gradient main button and a black/gold VIP pill. */
    const gateU = '<svg class="scn-gate-u" viewBox="0 0 120 12" fill="none" aria-hidden="true"><path d="M4 8.5 C 38 2.5, 84 2.5, 116 7.5" stroke="#F68B1F" stroke-width="5" stroke-linecap="round"/></svg>';
    const gateVip = function (label) {
      return '<a class="btn scn-gate-vip" href="#/vip"><span class="scn-gate-crown">👑</span><span class="scn-gate-vip-sep"></span>' + label + '</a>';
    };
    let gateHtml = '<a class="scn-back" href="#/' + meta.route + '">‹ ' + esc(meta.titleEn) + '</a>';
    if (gate.kind === 'chain') {
      gateHtml += '<div class="scn-gate"><div class="scn-gate-lock" aria-hidden="true">🔒</div>' +
        '<h2 class="scn-gate-h">' + scnT('This scenario is locked', 'این سناریو قفله') + '</h2>' + gateU +
        '<p class="scn-gate-p">' + scnT('Scenarios unlock one by one. Finish this one first — it\'s your current scenario on the path:', 'سناریوها یکی‌یکی باز می‌شن. اول این یکی رو تموم کن — سناریوی فعلی توی مسیرته:') + '</p>' +
        '<div class="scn-gate-pill"><span class="scn-gate-pic">' + meta.ico + '</span><b>' + esc(gate.cur.titleEn) + '</b></div>' +
        '<a class="btn scn-gate-btn" href="#/' + meta.route + '/' + esc(gate.cur.slug) + '"><span class="scn-gate-play">▶</span>' + scnT('Go to my current scenario', 'رفتن به سناریوی فعلی من') + '</a>' +
        gateVip(scnT('VIP — no locks', 'VIP — بدون قفل')) + '</div>';
    } else {
      const pick = scnDailyPick() || '';
      const pt = pick.split('/')[0], ps = pick.split('/')[1];
      const pList = pt && SCN_TRACKS[pt] ? await scnLoad(pt) : [];
      const pScn = pList.find(function (s) { return s.slug === ps; });
      const nowD = new Date();
      const mon = scnFa()
        ? new Intl.DateTimeFormat('fa-IR', { month: 'short' }).format(nowD)
        : nowD.toLocaleString('en-US', { month: 'short' }).toUpperCase();
      const dayN = scnFa()
        ? faNum(new Intl.DateTimeFormat('fa-IR', { day: 'numeric' }).format(nowD))
        : String(nowD.getDate());
      gateHtml += '<div class="scn-gate"><div class="scn-gate-art"><div class="scn-cal" aria-hidden="true">' +
        '<span class="scn-cal-ring r1"></span><span class="scn-cal-ring r2"></span>' +
        '<span class="scn-cal-top">' + esc(mon) + '</span><span class="scn-cal-day">' + dayN + '</span></div>' +
        '<svg class="scn-gate-spark" viewBox="0 0 44 30" fill="none" aria-hidden="true"><path d="M33 3v11M42 7L34 13M24 5l6 9" stroke="#F68B1F" stroke-width="4.5" stroke-linecap="round"/></svg></div>' +
        '<h2 class="scn-gate-h">' + scnT('One new scenario a day', 'روزی یک سناریوی جدید') + '</h2>' + gateU +
        (pScn
          ? '<p class="scn-gate-p">' + scnT('You already opened today\'s scenario:', 'سناریوی امروزت رو باز کردی:') + '</p>' +
            '<div class="scn-gate-pill"><span class="scn-gate-pic">' + (SCN_TRACKS[pt] ? SCN_TRACKS[pt].ico : '🎭') + '</span><b>' + esc(pScn.titleEn) + '</b></div>' +
            '<p class="scn-gate-p">' + scnT('A new one opens tomorrow — finished scenarios can be replayed any time.', 'یه سناریوی جدید فردا باز می‌شه — سناریوهای تموم‌شده رو هر وقت خواستی می‌تونی دوباره بازی کنی.') + '</p>'
          : '<p class="scn-gate-p">' + scnT('You already opened today\'s scenario. A new one opens tomorrow — finished scenarios can be replayed any time.', 'سناریوی امروزت رو باز کردی. یه سناریوی جدید فردا باز می‌شه — سناریوهای تموم‌شده رو هر وقت خواستی می‌تونی دوباره بازی کنی.') + '</p>') +
        '<a class="btn scn-gate-btn" href="#/' + meta.route + '"><span class="scn-gate-play">▶</span>' + scnT('Back to the path', 'برگشت به مسیر') + '</a>' +
        gateVip(scnT('VIP — unlimited scenarios', 'VIP — سناریوی نامحدود')) + '</div>';
    }
    v.innerHTML = gateHtml;
    trackEvent('scenario_gate', { track: track, kind: gate.kind });
    return;
  }
  if (!isDone && !scnIsVip()) scnSetDailyPick(track, slug);
  const myIdx = list.findIndex(function (s) { return s.slug === slug; });
  const prevScn = myIdx > 0 ? list[myIdx - 1] : null;
  const nextScn = myIdx >= 0 && myIdx < list.length - 1 ? list[myIdx + 1] : null;
  /* Dialogue with speaker runs grouped: avatar + name only on the first
     bubble of a run, the rest tuck in under it (chat-thread rhythm). */
  let prevWho = null;
  const dlgHTML = scn.dialogue.map(function (line, i) {
    const mine = scnIsMine(track, line.who);
    const first = line.who !== prevWho; prevWho = line.who;
    return '<div class="scn-msg' + (mine ? ' mine' : '') + (first ? '' : ' cont') + '" data-mi="' + i + '">' +
      (first ? '<div class="scn-who-row">' + scnAvatarHTML(track, scn, line.who) +
        '<span class="scn-who">' + esc(scnSpeakerLabel(track, scn, line.who)) + '</span></div>' : '') +
      '<div class="scn-bubble"><div class="scn-en-row"><span class="scn-en">' + esc(line.en) + '</span>' +
      '<button class="scn-line" data-i="' + i + '" aria-label="Play line ' + (i + 1) + '">🔊</button></div>' +
      '<div class="scn-fa" dir="rtl" lang="fa">' + esc(line.fa) + '</div></div></div>';
  }).join('');
  let html = '<a class="scn-back" href="#/' + meta.route + '">‹ ' + esc(meta.titleEn) + '</a>' +
    '<div class="scn-head">' +
    '<h1 class="scn-h1" dir="rtl" lang="fa">' + esc(scn.titleFa) + '</h1>' +
    '<p class="scn-sub">' + esc(scn.titleEn) + ' · <span class="badge-level">' + esc(String(scn.level || '').toUpperCase()) + '</span>' +
    (myIdx >= 0 ? ' · <span class="scn-prog">' + (myIdx + 1) + ' / ' + list.length + '</span>' : '') + '</p>' +
    (scn.settingFa ? '<p class="scn-setting" dir="rtl" lang="fa">🎬 ' + esc(scn.settingFa) + '</p>' : '') +
    '</div>' +
    '<div class="scn-playbar"><button class="scn-playall" id="scn-playall">▶ ' + scnT('Play all', 'پخش همه') + '</button>' +
    '<span class="scn-play-count" id="scn-play-count">' + (scnFa() ? faNum(scn.dialogue.length) + ' خط' : scn.dialogue.length + ' lines') + '</span></div>' +
    '<div class="scn-dialogue">' + dlgHTML + '</div>';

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
    a.addEventListener('click', function () { scnStopAudio(); scnEndAll(); });
  });

  document.getElementById('scn-playall').addEventListener('click', function () { scnPlayAll(track, scn, this); });
  v.querySelectorAll('.scn-line[data-i]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const i = +btn.getAttribute('data-i');
      scnPlayLine(track, slug, i, scn.dialogue[i].en, btn);
    });
  });
  /* tapping anywhere on a bubble plays its line too */
  v.querySelectorAll('.scn-bubble').forEach(function (bub) {
    bub.addEventListener('click', function (e) {
      if (e.target.closest('.scn-line')) return;
      const b = bub.querySelector('.scn-line');
      if (b) b.click();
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
    try { markJobQuest(track); } catch (e) {}
    this.textContent = '✅ Done — great job!';
    this.classList.add('is-done');
    trackEvent('scenario_done', { track: track, slug: slug });
  });
  trackEvent('scenario_open', { track: track, slug: slug });
}

/* Home entry cards (under the word counter). */
/* Home course cards — Course Discovery design package (Alireza,
   2026-12-06): pastel gradient per track, glossy art panel (media/
   scn-cards/<track>.webp, cropped from his reference), navy Persian
   title, muted English subtitle, accent wave, white round arrow.
   Text stays app-rendered (per the package style guide). */
const SCNC_WAVE = '<svg class="scnc-wave" viewBox="0 0 130 48" preserveAspectRatio="none" aria-hidden="true"><path d="M0 48 C35 16 78 5 130 12 L130 48 Z" fill="currentColor"/></svg>';
const SCNC_GO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
function scnCardHTML(track) {
  const meta = SCN_TRACKS[track];
  /* Headline only — no English subtitle line under the title
     (2026-12-06, Alireza's order: the title alone is enough). */
  return '<a class="scnc scnc-' + track + '" href="#/' + meta.route + '">' +
    '<span class="scnc-art"><img src="media/scn-cards/' + track + '.webp" alt="" loading="lazy"></span>' +
    '<span class="scnc-txt"><b class="scnc-t" dir="rtl" lang="fa">' + esc(meta.titleFa) + '</b></span>' +
    '<span class="scnc-go" aria-hidden="true">' + SCNC_GO + '</span>' + SCNC_WAVE + '</a>';
}
/* All scenario cards live together on Home — under Today's Lesson,
   after Previous lessons (2026-12-05, Alireza's order). No separate
   Canada card: its 200 scenarios live inside the Real-Life page
   (2026-12-06, Alireza's order). */
function scenarioCardsHTML() {
  /* Series card FIRST, above Uber (2026-12-07, Alireza's order — the
     Friends launch announcement). */
  return seriesCardHTML() +
    scnCardHTML('uber') +
    scnCardHTML('general') +
    scnCardHTML('nails') +
    scnCardHTML('hair') +
    scnCardHTML('makeup') +
    scnCardHTML('cashier') +
    scnCardHTML('restaurant');
}
