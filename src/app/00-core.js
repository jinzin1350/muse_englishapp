/* ============================================================
   Muse English — static frontend
   Plain JS, no build step. Hash routes (static-hosting safe):
     public:  #/  #/signin  #/signup  #/preview
     learner: #/home  #/lesson/<date>  #/scores  #/review  #/profile  #/admin  #/waiting
   Audio: one shared element + persistent mini-player.
   Scores & mistakes: Supabase per-user, localStorage fallback.
   Lesson progress: lightweight per-user localStorage (no new schema).
   ============================================================ */
(function () {
'use strict';

/* ---------------- helpers ---------------- */
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function pad2(n) { return (n < 10 ? '0' : '') + n; }

function fmtDate(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function todayStr() { return fmtDate(new Date()); }
function daysAgoStr(n) { const d = new Date(); d.setDate(d.getDate() - n); return fmtDate(d); }

function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return m + ':' + pad2(s);
}

function fmtDateTime(ts) {
  const d = new Date(ts);
  return fmtDate(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

function uid() {
  return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/* ---------------- state ---------------- */
const state = {
  user: null,          // { id, email, level, isAdmin, demo }
  lessons: [],         // manifests for user's level, newest first
  lesson: null,        // currently open manifest
  view: 'landing',
  lessonTab: 'words',
  quiz: null,          // active quiz session
  adminUsers: [],
  pushOptedIn: null,   // OneSignal subscription state: true/false/null(unknown)
  previewLesson: null, // cached public lesson for landing/preview
  justSignedUp: false,
  afterSignup: null,   // email prefilled on signin right after account creation
  showConfirmPopup: null, // email shown in the "confirm your email" popup after signup
  challengePeriod: 'weekly', // leaderboard period: 'weekly' | 'alltime'
  myPoints: null,        // cached personal challenge-points total
  teacher: null,         // approved teacher row {id,ref_code,display_name} or null
  teacherRequest: null,  // pending/rejected teacher request or null
  teacherStudents: null, // cached roster for the teacher dashboard
  viewTeacher: null,   // admin "view as teacher": {user_id, display_name, ref_code} or null (read-only)
};

/* Six CEFR levels. Legacy 3-level values are mapped so existing assignments keep working. */
const LEVELS = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
const LEVEL_LABELS = { a1: 'A1 · Beginner', a2: 'A2 · Elementary', b1: 'B1 · Intermediate', b2: 'B2 · Upper-Intermediate', c1: 'C1 · Advanced', c2: 'C2 · Proficiency' };
const LEVEL_DESC = {
  a1: 'First words and everyday phrases.',
  a2: 'Simple sentences about daily life.',
  b1: 'Independent conversations and stories.',
  b2: 'Fluent discussion of real topics.',
  c1: 'Nuanced, advanced expression.',
  c2: 'Near-native mastery and precision.'
};
function normalizeLevel(lv) {
  if (!lv) return null;
  const v = String(lv).toLowerCase();
  if (LEVELS.indexOf(v) !== -1) return v;
  if (v === 'beginner') return 'a1';
  if (v === 'intermediate') return 'b2';
  if (v === 'advanced') return 'c1';
  return null;
}
function levelLabel(lv) { return LEVEL_LABELS[lv] || lv || '—'; }

/* Deep link from push notifications: ?lesson=latest opens the newest lesson
   for the user's level right after login. */
let pendingDeepLink = null;
try {
  const q = new URLSearchParams(window.location.search);
  if (q.get('lesson') === 'latest') pendingDeepLink = 'latest';
} catch (e) { /* ignore */ }

/* Referral tracking: ?ref=<code> attributes the signup to a referrer
   (e.g. a blogger/influencer link like ?ref=dance). First touch wins and
   is kept in localStorage until signup, then saved on the profile as
   referred_by. Invalid codes are ignored. */
function getRefCode() {
  try {
    const q = new URLSearchParams(window.location.search);
    const r = q.get('ref');
    if (r && /^[A-Za-z0-9_-]{1,32}$/.test(r) && !localStorage.getItem('el_ref')) {
      localStorage.setItem('el_ref', r);
    }
    return localStorage.getItem('el_ref');
  } catch (e) { return null; }
}
getRefCode();

/* Signup-source attribution (Alireza, 2026-12-17): FIRST TOUCH wins.
   The first time this device loads the site we snapshot how the visitor
   arrived — the UTM tags on the link, the referring site and the landing
   page — into localStorage 'muse_attr', and never overwrite it. After
   signup, enterApp() (12-onboarding.js) saves it on the profile via the
   set_signup_attribution RPC, so every user carries the source they
   signed up through. */
function captureAttribution() {
  try {
    if (localStorage.getItem('muse_attr')) return;
    const q = new URLSearchParams(window.location.search);
    const cut = function (s, n) { return (s || '').trim().slice(0, n); };
    localStorage.setItem('muse_attr', JSON.stringify({
      utm_source: cut(q.get('utm_source'), 120),
      utm_medium: cut(q.get('utm_medium'), 120),
      utm_campaign: cut(q.get('utm_campaign'), 120),
      referrer: cut(document.referrer, 300),
      landing: cut(window.location.pathname, 300),
      ts: Date.now()
    }));
  } catch (e) { /* ignore */ }
}
captureAttribution();

/* Friendly source key for an attribution record: the UTM source when the
   link was tagged, else the referring site, else 'direct'. */
function attrSourceKey(attr) {
  try {
    if (!attr) return 'direct';
    const utm = (attr.utm_source || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (utm) return utm;
    const ref = attr.referrer || '';
    if (!ref) return 'direct';
    let host = '';
    try { host = new URL(ref).hostname.toLowerCase(); } catch (e) { host = String(ref).toLowerCase(); }
    if (host.indexOf('instagram') >= 0) return 'instagram';
    if (host.indexOf('google') >= 0) return 'google';
    if (host.indexOf('t.me') >= 0 || host.indexOf('telegram') >= 0) return 'telegram';
    if (host.indexOf('youtube') >= 0 || host.indexOf('youtu.be') >= 0) return 'youtube';
    if (host.indexOf('facebook') >= 0 || host.indexOf('fb.') >= 0) return 'facebook';
    return host.replace(/^www\./, '') || 'direct';
  } catch (e) { return 'direct'; }
}

/* ---------------- Teacher referral + analytics (phase 1) ----------------
   - Teachers get a ref_code; students who sign up via ?ref=CODE are linked
     through profiles.referred_by (existing text-code mechanism).
   - bumpStat() writes atomic per-day aggregates via the bump_stat() RPC.
   - trackEvent() logs coarse analytics events (fire-and-forget).
   - Heartbeat counts visible-app seconds for "daily time in app". */
function bumpStat(field, value) {
  try {
    if (!sb || !state.user || state.user.demo) return;
    sb.rpc('bump_stat', { p_field: field, p_value: value }).then(function () {}, function () {});
  } catch (e) {}
}
function trackEvent(event, meta) {
  try {
    if (!sb || !state.user || state.user.demo) return;
    sb.from('app_events').insert({
      user_id: state.user.id, event: event, meta: meta || {}
    }).then(function () {}, function () {});
  } catch (e) {}
}
async function loadTeacherStatus() {
  state.teacher = null;
  state.teacherRequest = null;
  if (!sb || !state.user || state.user.demo) return;
  try {
    const r = await sb.from('teachers')
      .select('id,user_id,ref_code,display_name,status,requested_at')
      .eq('user_id', state.user.id).maybeSingle();
    if (r.data) {
      if (r.data.status === 'approved') state.teacher = r.data;
      else state.teacherRequest = r.data;
    }
  } catch (e) { /* pre-migration: table may not exist yet */ }
}
function teacherInviteLink(code) {
  return window.location.origin + '/?ref=' + encodeURIComponent(code);
}
function teacherIeltsLink(code) {
  return window.location.origin + '/?ref=' + encodeURIComponent(code) + '#/ielts';
}
function initHeartbeat() {
  setInterval(function () {
    try {
      if (!state.user || state.user.demo) return;
      if (document.visibilityState !== 'visible') return;
      bumpStat('seconds_in_app', 30);
    } catch (e) {}
  }, 30000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') initHeartbeat._last = Date.now();
  });
}

/* ---------------- config / integrations ---------------- */
let sb = null; // supabase client

function supabaseKeysPresent() {
  return !!(APP_CONFIG.SUPABASE_URL &&
    APP_CONFIG.SUPABASE_URL.indexOf('YOUR-PROJECT') === -1 &&
    APP_CONFIG.SUPABASE_ANON_KEY);
}

function supabaseConfigured() {
  // Keys present AND the Supabase JS SDK actually loaded (CDN reachable).
  return supabaseKeysPresent() && typeof window.supabase !== 'undefined';
}

function initSupabase() {
  try {
    if (!supabaseConfigured()) return null;
    sb = window.supabase.createClient(APP_CONFIG.SUPABASE_URL, APP_CONFIG.SUPABASE_ANON_KEY);
    return sb;
  } catch (e) { return null; }
}

/* promptPush, syncPushState, identifyPushUser, logoutPushUser and pushSubscribed moved to
   09c-push.js on 2026-12-12 (own Web Push; OneSignal no longer takes new subscribers). */
function oneSignalReady() { return false; } /* OneSignal removed 2026-12-12 (Alireza) - always false so 09c-push.js skips its legacy OneSignal branches. */
