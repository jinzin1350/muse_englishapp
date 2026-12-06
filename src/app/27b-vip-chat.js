/* =====================================================================
   VIP chat — «پارتنر زبان» (src/app/27b-vip-chat.js)
   VIP members find an opted-in language partner, send a chat request
   (max 5/day, enforced server-side), and chat 1:1 once accepted.
   Engagement pack (2026-12-03): waves (kind='wave' on chat_requests,
   SQL: your_files/vip-chat-wave-starters.sql), suggested partners,
   (ready-sentence ice-breakers: removed 2026-12-05), and a
   daily chat quest (+10 XP for the day's first message via
   awardPoints('chat_msg', …, todayStr()) + the quest_daily reward).
   All data flows through the chat_* RPCs (migration:
   your_files/vip-chat-migration.sql). Until that migration runs, the
   page degrades to a friendly "launching soon" state.
   Transport is polling only — the /sb Iran proxy has no realtime.
   ===================================================================== */

let chtTimer = null;
let chtPartnerId = null;
let chtLastSig = '';

function chtFa() { return uiLang() === 'fa'; }

function chtStopPoll() {
  if (chtTimer) { clearInterval(chtTimer); chtTimer = null; }
  chtPartnerId = null;
  chtLastSig = '';
}

async function chtRpc(name, args) {
  try {
    const r = await sb.rpc(name, args || {});
    if (r && r.error) return { ok: false, error: r.error };
    return { ok: true, data: r ? r.data : null };
  } catch (e) { return { ok: false, error: e }; }
}

function chtAvatar(name) {
  const ch = (String(name || '?').trim().charAt(0) || '?').toUpperCase();
  return '<div class="cht-av">' + esc(ch) + '</div>';
}

function chtLvl(level) {
  if (!level) return '';
  const t = String(level).toLowerCase().charAt(0);
  const cls = t === 'b' ? 'lv-b' : (t === 'c' ? 'lv-c' : 'lv-a');
  return ' <span class="cht-lvl ' + cls + '">' + esc(String(level).toUpperCase()) + '</span>';
}

/* Big pastel initial avatar for partner rows (mockup design 2026-12-06):
   the colour comes from the learner's own name, the letter is theirs. */
const CHT_PAV = ['pav-0', 'pav-1', 'pav-2', 'pav-3', 'pav-4'];
function chtPav(name) {
  const s = String(name || '?');
  let n = 0;
  for (let i = 0; i < s.length; i++) n += s.charCodeAt(i);
  const ch = (s.trim().charAt(0) || '?').toUpperCase();
  return '<div class="cht-pav ' + CHT_PAV[n % 5] + '">' + esc(ch) + '</div>';
}

/* Chat hero (Alireza's mockup, 2026-12-06): purple gradient, gold medal
   with a chat bubble, crown + laurels, orange wave along the bottom. */
function chtHeroHTML(fa, sub) {
  const leaves = '<path d="M34 104 C18 86 11 54 19 14" fill="none" stroke="#e9b949" stroke-width="3" stroke-linecap="round"/>' +
    [[27, 90, -32], [18, 74, -48], [13, 56, -58], [14, 38, -42], [20, 22, -22], [29, 11, 0]].map(function (L) {
      return '<ellipse cx="' + L[0] + '" cy="' + L[1] + '" rx="4.6" ry="10.5" fill="#f0bd4e" transform="rotate(' + L[2] + ' ' + L[0] + ' ' + L[1] + ')"/>';
    }).join('');
  const laurel = '<svg class="cht-laurel" viewBox="0 0 44 110" aria-hidden="true">' + leaves + '</svg>';
  const medal = '<div class="cht-medal"><svg viewBox="0 0 48 48" aria-hidden="true">' +
    '<rect x="4" y="6" width="40" height="30" rx="11" fill="#fff"/>' +
    '<path d="M15 35 L15 45 L27 35 Z" fill="#fff"/>' +
    '<circle cx="15" cy="21" r="3.4" fill="#6d28a8"/><circle cx="24" cy="21" r="3.4" fill="#6d28a8"/><circle cx="33" cy="21" r="3.4" fill="#6d28a8"/></svg></div>';
  return '<div class="cht-hero">' +
    '<div class="cht-medal-wrap"><span class="cht-crown">👑</span>' + laurel + medal +
    '<svg class="cht-laurel r" viewBox="0 0 44 110" aria-hidden="true">' + leaves + '</svg></div>' +
    '<h1 class="cht-hero-t">' + esc(fa ? 'چت VIP' : 'VIP Chat') + '</h1>' +
    '<p class="cht-hero-s">' + esc(sub || (fa ? 'با پارتنرهای زبان در هر روز چت کن و با هم انگلیسی تمرین کنید.' : 'Chat with language partners every day and practise English together.')) + '</p>' +
    '<svg class="cht-hero-wave" viewBox="0 0 400 70" preserveAspectRatio="none" aria-hidden="true">' +
    '<path d="M0 38 C80 12 160 60 245 36 C315 17 362 32 400 20 L400 70 L0 70 Z" fill="rgba(255,150,80,.5)"/>' +
    '<path d="M0 52 C90 28 190 66 282 47 C342 35 376 46 400 37 L400 70 L0 70 Z" fill="#f26430" opacity=".9"/></svg></div>';
}

/* One directory row (used by the suggested-partners section and the full
   list) — mockup design 2026-12-06, rendered from the learner's own data:
   initial avatar, level pill, points + active-today meta, a wave button
   and the round orange go button (= chat request), or the pending chip. */
const CHT_GO_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>';
function chtDirRow(d, fa) {
  let action;
  if (d.req_state === 'pending_out') {
    action = '<span class="cht-chip">' + esc(d.req_kind === 'wave'
      ? (fa ? 'دست تکون دادی 👋' : 'Waved 👋')
      : (fa ? 'درخواست فرستاده شد' : 'Request sent')) + '</span>';
  } else if (d.req_state === 'pending_in') {
    action = '<span class="cht-chip">' + esc(d.req_kind === 'wave'
      ? (fa ? 'بهت دست تکون داده 👋' : 'Waved at you 👋')
      : (fa ? 'بهت درخواست داده' : 'Requested you')) + '</span>';
  } else {
    action = '<div class="cht-pact">' +
      '<button class="cht-wave" data-waveto="' + d.user_id + '" title="' + esc(fa ? 'دست تکون بده' : 'Wave') + '" aria-label="' + esc(fa ? 'دست تکون بده' : 'Wave') + '">👋</button>' +
      '<button class="cht-go" data-reqto="' + d.user_id + '" title="' + esc(fa ? 'درخواست چت' : 'Request chat') + '" aria-label="' + esc(fa ? 'درخواست چت' : 'Request chat') + '">' + CHT_GO_SVG + '</button></div>';
  }
  const segs = [];
  if (typeof d.points === 'number') segs.push('💎 ' + esc(chtNum(d.points, fa)) + (fa ? ' امتیاز' : ' pts'));
  if (d.active_today) segs.push('<span><span class="cht-dot"></span>' + esc(fa ? 'امروز فعال' : 'Active today') + '</span>');
  if (!segs.length) segs.push('⭐ ' + esc(fa ? 'پارتنر زبان' : 'Language partner'));
  return '<div class="cht-prow">' + chtPav(d.display_name) +
    '<div style="flex:1;min-width:0"><div class="cht-pname">' + esc(d.display_name || '') + chtLvl(d.level) +
    (d.is_vip ? ' <span class="cht-lvl" style="background:#fdf0d5;color:#a86e00">VIP 👑</span>' : '') + '</div>' +
    '<div class="cht-pmeta">' + segs.join('<span class="cht-sep"></span>') + '</div></div>' + action + '</div>';
}

/* Ready-sentence ice-breakers (CHT_TOPICS, chtStartersHTML) were removed on 2026-12-05 at Alireza's request;
   they are in git history (commit 7a55b876) if they're ever wanted back. */

function chtSoonHTML(fa) {
  return chtHeroHTML(fa, fa ? 'پارتنر زبان به‌زودی فعال می‌شه — داریم آماده‌ش می‌کنیم!' : 'Language-partner chat is launching very soon — we are setting it up!');
}

function renderChatRoute(v, arg) {
  document.body.classList.add('cht-open');
  document.body.classList.toggle('cht-thread', !!arg);   /* phones: no tab bar inside a thread */
  try { trackEvent('chat_view', { view: arg ? 'thread' : 'list' }); } catch (e) {}
  if (arg) renderChatThread(v, arg);
  else renderChat(v);
}

/* ---------------- chat home: tabs (redesign 2026-12-06, Alireza) -------
   Four tabs — Chats / Received / Sent / Find a partner — with counts.
   Received carries in-place accept/decline; Sent shows what was sent,
   when, and a Cancel button (chat_cancel_request RPC); Chats rows show
   the last-message time next to the preview and the unread badge. */

let chtTab = null;   /* null = pick the default on first paint */

function chtNum(n, fa) { return fa ? Number(n).toLocaleString('fa-IR') : String(n); }

/* Relative time, short enough to sit on a row: «۲ ساعت پیش» / "2h ago". */
function chtWhen(iso) {
  if (!iso) return '';
  const fa = chtFa();
  const t = new Date(iso).getTime();
  if (isNaN(t)) return '';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 90) return fa ? 'همین الان' : 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return fa ? chtNum(m, fa) + ' دقیقه پیش' : m + 'm ago';
  const h = Math.floor(m / 60);
  if (h < 24) return fa ? chtNum(h, fa) + ' ساعت پیش' : h + 'h ago';
  const d = Math.floor(h / 24);
  if (d === 1) return fa ? 'دیروز' : 'yesterday';
  if (d < 7) return fa ? chtNum(d, fa) + ' روز پیش' : d + 'd ago';
  return new Date(iso).toLocaleDateString(fa ? 'fa-IR' : 'en-US', { month: 'short', day: 'numeric' });
}

/* Red count pill on the bottom-nav Chat tab: unanswered incoming
   requests/waves. Refreshed on route changes (throttled), after every
   chat-home paint, and once shortly after boot. */
let chtBadgeAt = 0;
function chtSetNavBadge(n) {
  const b = document.getElementById('cht-nav-badge');
  if (!b) return;
  if (n > 0) { b.textContent = n > 99 ? '99+' : String(n); b.hidden = false; }
  else { b.hidden = true; }
}
async function chtRefreshNavBadge(force) {
  const now = Date.now();
  if (!force && now - chtBadgeAt < 30000) return;
  chtBadgeAt = now;
  try {
    if (typeof sb === 'undefined' || !state.user) return;
    const r = await chtRpc('chat_list_requests');
    if (r.ok && Array.isArray(r.data)) {
      chtSetNavBadge(r.data.filter(function (x) { return x.direction === 'in'; }).length);
    }
  } catch (e) {}
}
if (!window.__chtBadgeHook) {
  window.__chtBadgeHook = true;
  window.addEventListener('hashchange', function () { chtRefreshNavBadge(false); });
  setTimeout(function () { chtRefreshNavBadge(true); }, 5000);
}

async function renderChat(v) {
  chtStopPoll();
  const fa = chtFa();
  v.innerHTML = '<p class="muted" style="text-align:center;margin-top:2rem">' + esc(fa ? 'در حال بارگذاری…' : 'Loading…') + '</p>';
  const st = await chtRpc('chat_my_state');
  if (!st.ok || !st.data || st.data.error) { v.innerHTML = chtSoonHTML(fa); return; }
  const me = st.data;
  const reqs = await chtRpc('chat_list_requests');
  const convs = await chtRpc('chat_list_conversations');
  const blocked = await chtRpc('chat_list_blocked');
  const dir = await chtRpc('chat_directory');
  let myLevel = '';
  try {
    const pr = await sb.from('profiles').select('level').eq('id', state.user.id).single();
    if (pr && !pr.error && pr.data) myLevel = pr.data.level || '';
  } catch (e) {}
  paintChat(v, me, reqs.data || [], convs.data || [], dir.data || [], blocked.data || [], myLevel);
}

function paintChat(v, me, reqs, convs, dir, blocked, myLevel) {
  const fa = chtFa();
  const inReqs = reqs.filter(function (r) { return r.direction === 'in'; });
  const outReqs = reqs.filter(function (r) { return r.direction === 'out'; });
  chtSetNavBadge(inReqs.length);

  /* default tab: unanswered requests first, then chats, else discovery */
  if (!chtTab) chtTab = inReqs.length ? 'in' : (convs.length ? 'chats' : 'find');
  if (['chats', 'in', 'out', 'find'].indexOf(chtTab) < 0) chtTab = 'chats';

  let h = chtHeroHTML(fa);

  h += '<div id="cht-note" class="muted" style="text-align:center;margin-top:.7rem"></div>';

  /* promo (Black Friday 2026): chat open to everyone — chat_my_state
     reports chat_open while the promo runs; the server gates follow it.
     Card copy follows Alireza's mockup (2026-12-06). */
  const canChat = me.is_vip || me.chat_open;
  if (!me.is_vip && me.chat_open) {
    h += '<div class="cht-promo"><div class="cht-promo-txt"><span class="cht-beta">' + esc(fa ? 'نسخه آزمایشی (بتا)' : 'Beta') + '</span>' +
      '<p class="cht-promo-t">' + esc(fa ? 'دسترسی رایگان به چت پارتنر زبان!' : 'Free access to language-partner chat!') + '</p>' +
      '<p class="cht-promo-b">' + esc(fa ? 'تا ۲۵ آذر می‌تونی بدون پرداخت هزینه درخواست‌ها رو قبول کنی و با پارتنر پیام بدی.' : 'Until Dec 16 you can accept requests and message your partner — no payment needed.') + '</p></div>' +
      '<div class="cht-promo-ico">🎉</div></div>';
  }
  /* non-VIP upsell */
  if (!me.is_vip && !me.chat_open) {
    h += '<div class="cht-promo"><div class="cht-promo-txt">' +
      '<p class="cht-promo-t" style="margin-top:0">' + esc(fa ? 'چت پارتنر زبان مخصوص اعضای VIP ـه' : 'Partner chat is for VIP members') + '</p>' +
      '<p class="cht-promo-b">' + esc(fa ? 'با VIP می‌تونی درخواست چت بفرستی، درخواست‌ها رو قبول کنی و پیام بدی.' : 'With VIP you can send requests, accept them and exchange messages.') + '</p>' +
      '<a class="btn btn-orange btn-block" style="margin-top:.6rem" href="#/vip">' + esc(fa ? 'دیدن VIP' : 'See VIP') + '</a></div>' +
      '<div class="cht-promo-ico">👑</div></div>';
  }

  /* ---- tab bar ---- */
  const tabBtn = function (key, label, count, red) {
    return '<button class="cht-tab' + (chtTab === key ? ' on' : '') + '" data-cht-tab="' + key + '">' + esc(label) +
      (count ? '<span class="cht-tab-n' + (red ? ' red' : '') + '">' + esc(chtNum(count, fa)) + '</span>' : '') + '</button>';
  };
  h += '<div class="cht-tabs" role="tablist">' +
    tabBtn('chats', fa ? 'گفتگوها' : 'Chats', convs.length, false) +
    tabBtn('in', fa ? 'رسیده‌ها' : 'Received', inReqs.length, true) +
    tabBtn('out', fa ? 'فرستاده‌ها' : 'Sent', outReqs.length, false) +
    tabBtn('find', fa ? 'پارتنر جدید' : 'Find', 0, false) +
    '</div>';

  /* ---- tab: conversations ---- */
  if (chtTab === 'chats') {
    if (convs.length) {
      h += convs.map(function (c) {
        return '<a class="cht-row" href="#/chat/' + c.partner_id + '" style="text-decoration:none;color:inherit">' + chtAvatar(c.partner_name) +
          '<div style="flex:1;min-width:0"><span class="cht-name">' + esc(c.partner_name || '') + '</span>' + chtLvl(c.partner_level) +
          '<div class="cht-meta cht-snippet">' + esc(c.last_body || (fa ? 'هنوز پیامی نیست — سلام کن!' : 'No messages yet — say hi!')) + '</div></div>' +
          '<span class="cht-side">' + (c.last_at ? '<span class="cht-when">' + esc(chtWhen(c.last_at)) + '</span>' : '') +
          (c.unread > 0 ? '<span class="cht-badge">' + esc(chtNum(c.unread, fa)) + '</span>' : '') + '</span>' +
        '</a>';
      }).join('');
    } else {
      h += '<p class="muted" style="text-align:center;margin-top:1.2rem">' + esc(fa ? 'هنوز گفتگویی نداری. از تب «پارتنر جدید» یه نفر رو پیدا کن و درخواست بده.' : 'No chats yet. Open the Find tab, pick a partner and send a request.') + '</p>';
    }
  }

  /* ---- tab: received ---- */
  if (chtTab === 'in') {
    if (inReqs.length) {
      h += inReqs.map(function (r) {
        const isWave = r.kind === 'wave';
        return '<div class="cht-row">' + chtAvatar(r.other_name) +
          '<div style="flex:1;min-width:0"><span class="cht-name">' + esc(r.other_name || '') + '</span>' + chtLvl(r.other_level) +
          '<div class="cht-meta">' + esc(isWave
            ? (fa ? 'بهت دست تکون داده 👋 — برگردونی چت‌تون باز می‌شه' : 'Waved at you 👋 — wave back to open the chat')
            : (fa ? 'می‌خواد باهات چت کنه' : 'Wants to chat with you')) +
          (r.created_at ? ' · ' + esc(chtWhen(r.created_at)) : '') + '</div></div>' +
          (canChat
            ? '<button class="btn btn-orange btn-sm" data-resp="' + r.request_id + '" data-acc="1">' + esc(isWave ? (fa ? '👋 برگردوندن' : '👋 Wave back') : (fa ? 'قبول' : 'Accept')) + '</button>' +
              '<button class="btn btn-ghost btn-sm" data-resp="' + r.request_id + '" data-acc="0">' + esc(fa ? 'رد' : 'Decline') + '</button>'
            : '<a class="btn btn-orange btn-sm" href="#/vip">' + esc(fa ? 'قبول با VIP' : 'Accept with VIP') + '</a>') +
        '</div>';
      }).join('');
    } else {
      h += '<p class="muted" style="text-align:center;margin-top:1.2rem">' + esc(fa ? 'درخواست تازه‌ای نداری. وقتی کسی بهت درخواست یا موج بده، همین‌جا می‌بینیش.' : 'No new requests. When someone requests or waves at you, it shows up here.') + '</p>';
    }
  }

  /* ---- tab: sent ---- */
  if (chtTab === 'out') {
    if (outReqs.length) {
      h += outReqs.map(function (r) {
        const isWave = r.kind === 'wave';
        return '<div class="cht-row">' + chtAvatar(r.other_name) +
          '<div style="flex:1;min-width:0"><span class="cht-name">' + esc(r.other_name || '') + '</span>' + chtLvl(r.other_level) +
          '<div class="cht-meta">' + esc(isWave ? (fa ? '👋 موج فرستادی' : 'You waved 👋') : (fa ? 'درخواست چت فرستادی' : 'Chat request sent')) +
          (r.created_at ? ' · ' + esc(chtWhen(r.created_at)) : '') + '</div>' +
          '<div class="cht-meta">' + esc(fa ? 'هنوز جواب نداده' : 'No reply yet') + '</div></div>' +
          '<button class="btn btn-ghost btn-sm" data-cancel="' + r.request_id + '">' + esc(fa ? 'لغو' : 'Cancel') + '</button></div>';
      }).join('');
    } else {
      h += '<p class="muted" style="text-align:center;margin-top:1.2rem">' + esc(fa ? 'هنوز درخواستی نفرستادی. از تب «پارتنر جدید» شروع کن.' : 'You have not sent any requests yet. Start from the Find tab.') + '</p>';
    }
  }

  /* ---- tab: find a partner (directory + suggested + blocked) ---- */
  if (chtTab === 'find') {
    if (dir.length) {
      /* suggested partners: same level first, then active today, then points */
      const sugg = dir.filter(function (d) { return d.req_state === 'none' || !d.req_state; }).slice().sort(function (x, y) {
        const sx = (myLevel && x.level === myLevel ? 2 : 0) + (x.active_today ? 1 : 0);
        const sy = (myLevel && y.level === myLevel ? 2 : 0) + (y.active_today ? 1 : 0);
        if (sy !== sx) return sy - sx;
        return (y.points || 0) - (x.points || 0);
      }).slice(0, 3);
      if (sugg.length) {
        h += '<h3 class="cht-sugg-title">' + esc(fa ? '⭐ پارتنرهای پیشنهادی برای تو' : '⭐ Suggested partners for you') + '</h3>';
        h += sugg.map(function (d) { return chtDirRow(d, fa); }).join('');
        h += '<h3 class="cht-sugg-title">' + esc(fa ? 'همهٔ زبان‌آموزها' : 'All learners') + '</h3>';
      }
      h += dir.map(function (d) { return chtDirRow(d, fa); }).join('');
    } else {
      h += '<p class="muted" style="text-align:center;margin-top:1.2rem">' + esc(fa ? 'فعلاً زبان‌آموز دیگه‌ای توی لیست نیست. بعداً دوباره سر بزن.' : 'No other learners are in the list yet. Check back soon.') + '</p>';
    }

    /* blocked */
    if (blocked.length) {
      h += '<h2 class="vip-sec-title">' + esc(fa ? 'بلاک‌شده‌ها' : 'Blocked') + '</h2>';
      h += blocked.map(function (b) {
        return '<div class="cht-row">' + chtAvatar(b.display_name) +
          '<div style="flex:1;min-width:0"><span class="cht-name">' + esc(b.display_name || '') + '</span>' + chtLvl(b.level) + '</div>' +
          '<button class="btn btn-ghost btn-sm" data-unblock="' + b.user_id + '">' + esc(fa ? 'آنبلاک' : 'Unblock') + '</button></div>';
      }).join('');
    }
  }

  v.innerHTML = h;

  const note = function (msg) { const n = document.getElementById('cht-note'); if (n) n.textContent = msg; };
  const repaint = function () { renderChat(v); };

  v.querySelectorAll('[data-cht-tab]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      chtTab = btn.getAttribute('data-cht-tab');
      paintChat(v, me, reqs, convs, dir, blocked, myLevel);
    });
  });

  v.querySelectorAll('[data-reqto]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      btn.disabled = true;
      const r = await chtRpc('chat_send_request', { p_to: btn.getAttribute('data-reqto') });
      const code = r.ok ? String(r.data) : 'error';
      if (code === 'ok') { note(fa ? 'درخواست فرستاده شد ✓' : 'Request sent ✓'); repaint(); }
      else if (code === 'limit') { note(fa ? 'امروز ۵ تا درخواست فرستادی؛ فردا دوباره تلاش کن.' : 'You sent 5 requests today; try again tomorrow.'); btn.disabled = false; }
      else if (code === 'exists') { note(fa ? 'از قبل با این کاربر درخواست داری.' : 'You already have a request with this learner.'); repaint(); }
      else if (code === 'not_vip') { note(fa ? 'شما VIP نیستید! برای فرستادن درخواست چت باید VIP بشید 👑' : "You're not VIP! To send a chat request you need VIP 👑"); btn.disabled = false; }
      else { note(fa ? 'خطا پیش اومد، دوباره تلاش کن.' : 'Something went wrong, try again.'); btn.disabled = false; }
    });
  });

  v.querySelectorAll('[data-waveto]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      btn.disabled = true;
      const r = await chtRpc('chat_send_request', { p_to: btn.getAttribute('data-waveto'), p_kind: 'wave' });
      const code = r.ok ? String(r.data) : 'error';
      if (code === 'ok') { note(fa ? 'دست تکون دادی 👋' : 'Waved 👋'); repaint(); }
      else if (code === 'limit') { note(fa ? 'امروز ۵ تا درخواست فرستادی؛ فردا دوباره تلاش کن.' : 'You sent 5 requests today; try again tomorrow.'); btn.disabled = false; }
      else if (code === 'exists') { note(fa ? 'از قبل با این کاربر درخواست داری.' : 'You already have a request with this learner.'); repaint(); }
      else if (code === 'not_vip') { note(fa ? 'شما VIP نیستید! برای دست تکون دادن باید VIP بشید 👑' : "You're not VIP! To wave you need VIP 👑"); btn.disabled = false; }
      else { note(fa ? 'خطا پیش اومد، دوباره تلاش کن.' : 'Something went wrong, try again.'); btn.disabled = false; }
    });
  });

  v.querySelectorAll('[data-resp]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      const acc = btn.getAttribute('data-acc') === '1';
      const r = await chtRpc('chat_respond', { p_request: btn.getAttribute('data-resp'), p_accept: acc });
      if (r.ok && String(r.data) === 'ok') {
        if (acc) chtTab = 'chats';   /* land on the new conversation */
        repaint();
      }
      else note(fa ? 'خطا پیش اومد، دوباره تلاش کن.' : 'Something went wrong, try again.');
    });
  });

  v.querySelectorAll('[data-cancel]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      btn.disabled = true;
      const r = await chtRpc('chat_cancel_request', { p_request: btn.getAttribute('data-cancel') });
      if (r.ok && String(r.data) === 'ok') { note(fa ? 'درخواست لغو شد.' : 'Request cancelled.'); repaint(); }
      else { note(fa ? 'خطا پیش اومد، دوباره تلاش کن.' : 'Something went wrong, try again.'); btn.disabled = false; }
    });
  });

  v.querySelectorAll('[data-unblock]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      const r = await chtRpc('chat_unblock', { p_user: btn.getAttribute('data-unblock') });
      if (r.ok) repaint();
    });
  });
}

/* ---------------- 1:1 thread ----------------
   Redesigned 2026-12-05 by Claude (Alireza): compact header with a ⋯ menu for Report / Block,
   the conversation fills the screen, the composer stays at the bottom (the tab bar is hidden
   in a thread on phones: body.cht-thread). Ready sentences removed the same day (Alireza).
   Muse inside the chat (askMuseQuick in 17-ask-muse.js, same quota as Ask Muse):
   - the ✨ Muse button: English in the box -> "fix it", Persian in the box -> "say it in English";
     the answer's first line is the message, "Use it" puts it in the box;
   - "✨ Meaning" under each partner message explains it in Persian (kept per message id,
     so the 7 s polling re-render doesn't lose it).
   Events: chat_muse {mode: fix|say|meaning, ok}. */

let chtMeanings = {};
let chtMuseBusy = false;

function chtT(f, e) { return chtFa() ? f : e; }
function chtHasFa(t) { return /[\u0600-\u06FF]/.test(t || ''); }
/* Muse's text for the chat: app links ([[grammar:…]]) only work inside the Ask Muse sheet, so drop them;
   direction from the script (an explanation that starts with an English word is still Persian). */
function chtMuseFmt(t) { return askmFmt(String(t || '').replace(/\[\[[^\]]*\]\]/g, '').trim()); }
function chtDir(t) { return chtHasFa(t) ? 'rtl' : 'ltr'; }

/* Muse's answer for fix/say: line 1 = the message, the rest = why. */
function chtSplitSuggestion(text) {
  const lines = String(text || '').split('\n');
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const first = (lines[i] || '').trim().replace(/^[-•]\s*/, '').replace(/\*\*/g, '')
    .replace(/^(corrected( message)?|correct version|in english|english|message|پیام( درست)?|انگلیسی)\s*[:：]\s*/i, '')   /* in case a label slips in */
    .replace(/^["“«']+|["”»']+$/g, '').trim();
  return { msg: first, why: lines.slice(i + 1).join('\n').trim() };
}

function chtMuseErr(code) {
  if (code === 'limit') return chtT('سؤال‌های امروزت از Muse تموم شد. فردا دوباره می‌تونی.', 'You’ve used today’s Muse questions. You can ask again tomorrow.');
  if (code === 'auth') return chtT('برای کمک گرفتن از Muse باید وارد حسابت بشی.', 'Please sign in to use Muse.');
  return chtT('الان نشد. دوباره امتحان کن.', 'That didn’t work. Try again.');
}

async function renderChatThread(v, partnerId) {
  chtStopPoll();
  chtMeanings = {};
  const fa = chtFa();
  v.innerHTML = '<p class="muted" style="text-align:center;margin-top:2rem">' + esc(fa ? 'در حال بارگذاری…' : 'Loading…') + '</p>';
  const convs = await chtRpc('chat_list_conversations');
  if (!convs.ok) { v.innerHTML = chtSoonHTML(fa); return; }
  const conv = (convs.data || []).find(function (c) { return c.partner_id === partnerId; });
  if (!conv) {
    v.innerHTML = '<p class="muted" style="text-align:center;margin-top:2rem">' + esc(fa ? 'این گفتگو فعال نیست.' : 'This chat is not active.') + '</p>' +
      '<p style="text-align:center"><a href="#/chat" style="font-weight:800;color:#c47b12">' + esc(fa ? 'برگشت به چت‌ها' : 'Back to chats') + '</a></p>';
    return;
  }
  chtPartnerId = partnerId;
  const name = conv.partner_name || '';
  const back = fa ? '<path d="M9 5l7 7-7 7"/>' : '<path d="M15 5l-7 7 7 7"/>';

  v.innerHTML =
    '<div class="chtv"' + (fa ? ' dir="rtl"' : '') + '>' +
    '<div class="chtv-head">' +
      '<a href="#/chat" class="chtv-back" aria-label="' + esc(chtT('برگشت به چت‌ها', 'Back to chats')) + '"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' + back + '</svg></a>' +
      chtAvatar(name) +
      '<div class="chtv-who"><span class="cht-name" dir="auto">' + esc(name) + '</span>' + chtLvl(conv.partner_level) + '</div>' +
      '<div class="chtv-more"><button class="chtv-dots" id="cht-more" aria-haspopup="true" aria-expanded="false" aria-label="' + esc(chtT('گزینه‌ها', 'Options')) + '">' +
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg></button>' +
        '<div class="chtv-menu" id="cht-menu" hidden>' +
          '<button id="cht-report">🚩 ' + esc(chtT('گزارش به پشتیبانی', 'Report to Support')) + '</button>' +
          '<button id="cht-block" class="danger">⛔ ' + esc(chtT('بلاک کردن', 'Block')) + '</button></div></div>' +
    '</div>' +
    '<div id="cht-note" class="chtv-note" role="status"></div>' +
    '<div class="cht-msgs" id="cht-msgs" aria-live="polite"></div>' +
    '<div class="chtv-foot">' +
      '<div class="cht-help" id="cht-help" hidden></div>' +
      '<div class="cht-inputbar">' +
        '<button class="cht-muse" id="cht-muse" title="' + esc(chtT('کمک Muse: درست کردن پیام یا گفتنش به انگلیسی', 'Muse: fix your message or say it in English')) + '">✨ Muse</button>' +
        '<input class="cht-input" id="cht-input" type="text" dir="auto" maxlength="1000" autocomplete="off" placeholder="' + esc(chtT('پیامت رو بنویس…', 'Write a message…')) + '">' +
        '<button class="cht-send" id="cht-send" aria-label="' + esc(chtT('ارسال', 'Send')) + '"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"' + (fa ? ' style="transform:scaleX(-1)"' : '') + '><path d="M3.4 20.4l17.4-7.5a1 1 0 000-1.8L3.4 3.6a1 1 0 00-1.4 1.1L4 11l9 1-9 1-2 6.3a1 1 0 001.4 1.1z"/></svg></button>' +
      '</div>' +
      '<p class="cht-hint" id="cht-hint">' + esc(chtT('✨ Muse کمکت می‌کنه: انگلیسی بنویس تا درستش کنه، یا فارسی بنویس تا انگلیسیش رو بگه.',
        '✨ Muse helps: write in English and it fixes your message, or write in Persian and it says it in English.')) + '</p>' +
    '</div></div>';

  const note = function (msg) { const n = document.getElementById('cht-note'); if (n) n.textContent = msg; };
  const input = document.getElementById('cht-input');
  const hint = document.getElementById('cht-hint');
  const syncHint = function () { if (hint) hint.hidden = !!(input && input.value.trim()); };

  chtLastMsgs = [];
  await chtLoadMsgs(partnerId, true);
  chtRpc('chat_mark_read', { p_partner: partnerId });

  chtTimer = setInterval(async function () {
    if (chtPartnerId !== partnerId) { chtStopPoll(); return; }
    const changed = await chtLoadMsgs(partnerId, false);
    if (changed) chtRpc('chat_mark_read', { p_partner: partnerId });
  }, 7000);

  const send = async function () {
    const body = (input.value || '').trim();
    if (!body) return;
    const btn = document.getElementById('cht-send');
    if (btn) btn.disabled = true;
    const r = await chtRpc('chat_send_message', { p_to: partnerId, p_body: body });
    if (btn) btn.disabled = false;
    const code = r.ok ? String(r.data) : 'error';
    if (code === 'ok') {
      input.value = '';
      syncHint();
      chtHelpClose();
      /* daily chat XP + quest signal: ref = today, so only the day's
         first sent message awards (scores upsert + local done-log). */
      try { awardPoints('chat_msg', 10, todayStr()); } catch (e) {}
      await chtLoadMsgs(partnerId, true);
    }
    else if (code === 'not_vip') note(fa ? 'برای فرستادن پیام باید VIP باشی.' : 'You need VIP to send messages.');
    else if (code === 'blocked') note(fa ? 'این گفتگو بسته شده.' : 'This chat is closed.');
    else note(fa ? 'پیام فرستاده نشد، دوباره تلاش کن.' : 'Message not sent, try again.');
  };
  document.getElementById('cht-send').addEventListener('click', send);
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(); } });
  input.addEventListener('input', syncHint);

  /* ✨ Muse on my draft */
  document.getElementById('cht-muse').addEventListener('click', function () { chtMuseDraft(); });
  document.getElementById('cht-help').addEventListener('click', function (e) {
    if (e.target.closest('[data-help-use]')) {
      const box = document.getElementById('cht-help');
      input.value = box.getAttribute('data-msg') || input.value;
      syncHint();
      chtHelpClose();
      input.focus();
      try { trackEvent('chat_muse', { mode: 'use' }); } catch (err) {}
    } else if (e.target.closest('[data-help-close]')) chtHelpClose();
  });

  /* ✨ Meaning of a partner's message */
  document.getElementById('cht-msgs').addEventListener('click', function (e) {
    const b = e.target.closest('[data-cht-mean]');
    if (b) chtMeaning(b.getAttribute('data-cht-mean'));
  });

  /* ⋯ menu */
  const more = document.getElementById('cht-more'), menu = document.getElementById('cht-menu');
  const closeMenu = function () { menu.hidden = true; more.setAttribute('aria-expanded', 'false'); };
  more.addEventListener('click', function (e) { e.stopPropagation(); menu.hidden = !menu.hidden; more.setAttribute('aria-expanded', menu.hidden ? 'false' : 'true'); });
  document.addEventListener('click', function off(e) {
    if (!document.getElementById('cht-menu')) { document.removeEventListener('click', off); return; }
    if (!e.target.closest('.chtv-more')) closeMenu();
  });

  document.getElementById('cht-block').addEventListener('click', async function () {
    closeMenu();
    if (!window.confirm(fa ? 'این کاربر بلاک بشه؟ گفتگو بسته می‌شه.' : 'Block this learner? The chat will close.')) return;
    const r = await chtRpc('chat_block', { p_user: partnerId });
    if (r.ok) { chtStopPoll(); location.hash = '#/chat'; }
  });

  document.getElementById('cht-report').addEventListener('click', async function () {
    closeMenu();
    if (!window.confirm(fa ? 'این گفتگو به پشتیبانی گزارش بشه؟' : 'Report this chat to Support?')) return;
    try {
      const rr = await sb.rpc('send_support_message', { p_body: '🚩 VIP chat report — partner: ' + name + ' (' + partnerId + ')' });
      note(!rr.error ? (fa ? 'گزارش برای پشتیبانی فرستاده شد ✓' : 'Reported to Support ✓') : (fa ? 'خطا پیش اومد.' : 'Something went wrong.'));
    } catch (e) { note(fa ? 'خطا پیش اومد.' : 'Something went wrong.'); }
  });
}

function chtHelpClose() {
  const box = document.getElementById('cht-help');
  if (box) { box.hidden = true; box.innerHTML = ''; box.removeAttribute('data-msg'); }
}

async function chtMuseDraft() {
  const input = document.getElementById('cht-input'), box = document.getElementById('cht-help');
  if (!input || !box || chtMuseBusy) return;
  const draft = input.value.trim();
  box.hidden = false;
  if (!draft) {
    box.innerHTML = '<p class="cht-help-txt">' + esc(chtT('اول پیامت رو بنویس (انگلیسی یا فارسی)، بعد ✨ Muse رو بزن.', 'First write your message (in English or Persian), then tap ✨ Muse.')) + '</p>' +
      '<div class="cht-help-btns"><button data-help-close>' + esc(chtT('باشه', 'OK')) + '</button></div>';
    input.focus();
    return;
  }
  const mode = chtHasFa(draft) ? 'say' : 'fix';
  const title = mode === 'say' ? chtT('✨ به انگلیسی:', '✨ In English:') : chtT('✨ Muse درستش کرد:', '✨ Muse’s version:');
  const paint = function (text, done) {
    const sp = chtSplitSuggestion(text);
    box.setAttribute('data-msg', sp.msg);
    box.innerHTML = '<div class="cht-help-k">' + esc(title) + '</div>' +
      (sp.msg ? '<p class="cht-help-msg" dir="ltr" lang="en">' + esc(sp.msg) + '</p>' : '') +
      (sp.why ? '<div class="cht-help-why" dir="' + chtDir(sp.why) + '">' + chtMuseFmt(sp.why) + '</div>' : '') +
      (done ? '<div class="cht-help-btns">' + (sp.msg ? '<button class="go" data-help-use>' + esc(chtT('بذارش توی پیام', 'Use it')) + '</button>' : '') +
        '<button data-help-close>' + esc(chtT('بستن', 'Close')) + '</button></div>' : '<span class="askm-dots"><i></i><i></i><i></i></span>');
  };
  chtMuseBusy = true;
  box.innerHTML = '<div class="cht-help-k">' + esc(title) + '</div><span class="askm-dots" aria-label="' + esc(chtT('Muse داره فکر می‌کنه', 'Muse is thinking')) + '"><i></i><i></i><i></i></span>';
  const label = mode === 'say' ? chtT('✨ اینو به انگلیسی بگو: ', '✨ Say this in English: ') : chtT('✨ پیامم رو درست کن: ', '✨ Fix my message: ');
  const r = await askMuseQuick(label + draft, { view: 'chat', mode: mode, text: draft }, function (t) { paint(t, false); });
  chtMuseBusy = false;
  try { trackEvent('chat_muse', { mode: mode, ok: r.ok ? 1 : 0 }); } catch (e) {}
  if (!document.getElementById('cht-help')) return;
  if (r.ok) paint(r.text, true);
  else box.innerHTML = '<p class="cht-help-txt">' + esc(chtMuseErr(r.error)) + '</p><div class="cht-help-btns"><button data-help-close>' + esc(chtT('بستن', 'Close')) + '</button></div>';
}

async function chtMeaning(id) {
  const cur = chtMeanings[id];
  if (cur && !cur.err) { delete chtMeanings[id]; chtRepaint(); return; }   /* second tap hides it */
  const m = (chtLastMsgs || []).find(function (x) { return String(x.id) === String(id); });
  if (!m || chtMuseBusy) return;
  chtMeanings[id] = { text: '', busy: true };
  chtRepaint();
  chtMuseBusy = true;
  const r = await askMuseQuick(chtT('✨ معنی این پیام چیه؟ ', '✨ What does this message mean? ') + m.body,
    { view: 'chat', mode: 'meaning', text: m.body },
    function (t) { if (chtMeanings[id]) { chtMeanings[id].text = t; chtRepaint(); } });
  chtMuseBusy = false;
  try { trackEvent('chat_muse', { mode: 'meaning', ok: r.ok ? 1 : 0 }); } catch (e) {}
  if (!chtMeanings[id]) return;
  chtMeanings[id] = r.ok ? { text: r.text, busy: false } : { text: chtMuseErr(r.error), busy: false, err: true };
  chtRepaint();
}

let chtLastMsgs = [];

function chtBubblesHTML(list) {
  const me = state.user && state.user.id;
  if (!list.length) {
    return '<div class="cht-empty">👋<p>' + esc(chtT('هنوز پیامی نیست. با یه سلام شروع کن!', 'No messages yet. Start with a hello!')) + '</p></div>';
  }
  return list.map(function (m) {
    const mine = m.sender_id === me;
    const time = new Date(m.created_at).toLocaleTimeString(chtFa() ? 'fa-IR' : 'en-US', { hour: '2-digit', minute: '2-digit' });
    const mean = chtMeanings[m.id];
    return '<div class="cht-b' + (mine ? ' me' : '') + '"><span class="cht-body" dir="auto">' + esc(m.body) + '</span>' +
      '<span class="cht-foot">' + (mine ? '' : '<button class="cht-mean" data-cht-mean="' + esc(String(m.id)) + '" aria-expanded="' + (mean ? 'true' : 'false') + '">✨ ' + esc(chtT('معنی', 'Meaning')) + '</button>') +
      '<span class="cht-time">' + esc(time) + '</span></span></div>' +
      (mean ? '<div class="cht-meaning' + (mean.err ? ' err' : '') + '" dir="' + chtDir(mean.text || (chtFa() ? '\u0641' : '')) + '">' +
        (mean.text ? (mean.err ? esc(mean.text) : chtMuseFmt(mean.text)) : '') + (mean.busy ? '<span class="askm-dots"><i></i><i></i><i></i></span>' : '') + '</div>' : '');
  }).join('');
}

function chtRepaint() {
  const box = document.getElementById('cht-msgs');
  if (box) box.innerHTML = chtBubblesHTML(chtLastMsgs);
}

async function chtLoadMsgs(partnerId, forceScroll) {
  const box = document.getElementById('cht-msgs');
  if (!box) return false;
  const r = await chtRpc('chat_get_messages', { p_partner: partnerId, p_limit: 100 });
  if (!r.ok || !Array.isArray(r.data)) return false;
  const sig = r.data.map(function (m) { return m.id; }).join(',');
  if (!forceScroll && sig === chtLastSig) return false;
  chtLastSig = sig;
  chtLastMsgs = r.data;
  box.innerHTML = chtBubblesHTML(r.data);
  window.scrollTo(0, document.body.scrollHeight);
  return true;
}
