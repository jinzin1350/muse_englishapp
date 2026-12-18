// Muse English push sender (Supabase edge function `push`, 2026-12-12).
//
// Actions (POST JSON {action, ...}):
//   scheduled  from pg_cron every 15 min (header x-push-cron = vault push_cron_secret):
//              lesson 08-10, streak 18-19, review by each learner's clock (push_claim_due); the review goes at
//              the learner's own busiest hour when they have a clear habit (push_log.mode personal), else 19-21.
//              Gentle limits (2026-12-13, in push_claim_due): one at a time, 3 h apart, two a day of any kind,
//              not while the learner is in the app, fewer for learners who stay away (see supabase/push.sql).
//              Each reminder has three wordings, one per day in turn; the three share one slot on the
//              phone (tag muse-daily, Topic daily; no Topic on Apple), so a newer one replaces an unread older one.
//   welcome    signed-in learner, right after subscribing: one confirmation to the new device
//   test       signed-in learner: a test to all of their devices
//   broadcast  admin only: {title, body, url, level?, country? ('IR' | 'XX' = outside Iran)}
//   templates  admin only: every automatic message with sample values (for /manage/push)
//   send       server side only (Bearer service-role key, or header x-push-cron): targeted pushes to
//              chosen learners, e.g. teacher nudges or the re-engagement ladder (added 2026-12-12 for Muse).
//              {kind: 'nudge', messages: [{user_id, title, body, url?}], ttl_hours?}
//              or {kind, user_ids: [...], title, body, url?} for one message to many learners.
//              Every active device of each learner gets it; each device send is a push_log row (kind as given).
//              The same kind + title + body already accepted (or still sending) for that learner in the
//              last 12 h is skipped as duplicate, so a retry is safe; a send that failed can be retried.
//              Answers per message: status sent | no_device | failed | duplicate | limited, so the caller can
//              mark its queue row done or fall back (e.g. in-app inbox) for no_device.
//              limited (every kind except nudge): the learner got a push in the last 3 h, or pushes of two
//              kinds in the last 24 h — nothing sent, try again later. Teacher reminders are exempt.
//   drain_nudges  pg_cron every 5 min (header x-push-cron): teachers' reminders queued in public.nudges
//              (send_nudge RPC) go out through 'send' with kind 'nudge'. Rows older than 24 h are marked
//              handled without sending (Alireza's rule, 2026-12-12: no late "your teacher reminded you").
//              Each run claims rows by setting sent_at first; a failed send clears it for the next run.
//
// The VAPID key pair is generated here on the first run and stored in Vault (push_init_vapid);
// it never leaves Supabase. Deployed with verify_jwt = false: every action checks its own auth.
// Encryption/VAPID: ./webpush.js (RFC 8291 + 8292, WebCrypto only, tested against http_ece + jose).

import { sendPush, generateVapidKeys } from './webpush.js';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SUBJECT = 'mailto:info@museenglishapp.com';
const CORS = {
  'Access-Control-Allow-Origin': 'https://museenglishapp.com',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Target = { log_id: string; kind: string; endpoint: string; p256dh: string; auth: string;
                level: string | null; streak: number | null; due_words: number | null; name: string | null;
                x_title?: string; x_body?: string; x_url?: string; x_ttl?: number };   // targeted sends

const OWN_KINDS = new Set(['lesson', 'streak', 'review', 'welcome', 'test', 'broadcast']);
const DAILY_KINDS = new Set(['lesson', 'streak', 'review']);          // the scheduled reminders
const QUIET_KINDS = ['test', 'targeted_test', 'welcome'];              // never count toward the limits

// Teacher reminder (kind 'nudge'). Title names the teacher: "🔔 <name> یادت انداخت".
const NUDGE_BODY = 'معلمت منتظره امروز تمرینت رو انجام بدی. چند دقیقه بیشتر طول نمی‌کشه.';
const nudgeTitle = (teacher: string | null) => {
  const n = (teacher || '').trim().slice(0, 40);
  return n ? `🔔 ${n} یادت انداخت` : '🔔 یادآوری از معلمت';
};

async function rpc(name: string, args: unknown = {}, token = SERVICE) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: token === SERVICE ? SERVICE : ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${name} ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

let VAPID: { publicKey: string; privateKey: string; subject: string } | null = null;
async function vapid() {
  if (VAPID) return VAPID;
  let pub = await rpc('push_secret', { p_name: 'push_vapid_public' });
  let priv = await rpc('push_secret', { p_name: 'push_vapid_private' });
  if (!pub || !priv) {
    const k = await generateVapidKeys();
    pub = await rpc('push_init_vapid', { p_public: k.publicKey, p_private: k.privateKey });
    priv = await rpc('push_secret', { p_name: 'push_vapid_private' });
  }
  VAPID = { publicKey: pub, privateKey: priv, subject: SUBJECT };
  return VAPID;
}

let CRON: string | null = null;
async function cronSecret() {
  if (!CRON) CRON = await rpc('push_secret', { p_name: 'push_cron_secret' });
  return CRON;
}

async function userFromToken(token: string) {
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = await r.json();
  return u && u.id ? u : null;
}

const fa = (n: number | string) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);
const first = (name: string | null) => (name || '').trim().split(/\s+/)[0].slice(0, 20);

// The words of each notification. Plain and short; Persian, like the app's Persian UI.
// The three daily reminders have three wordings each, used one per day in turn (the same on every
// device that day), so the same sentence doesn't arrive every morning and stop being read.
type Words = { t: string; b: string };
function lessonWords(n: string): Words[] {
  const p = (x: string) => (n ? `${n}، ${x}` : x);
  return [
    { t: p('درس امروزت آماده‌ست ☀️'), b: 'لغت‌ها، پادکست و آزمون امروز منتظرته. ده دقیقه کافیه.' },
    { t: p('ده دقیقه انگلیسی امروز؟ ☕'), b: 'درس تازه‌ی امروز اومده: چند لغت جدید، یه پادکست کوتاه و یه آزمون.' },
    { t: p('چند لغت تازه منتظرته ✨'), b: 'درس امروزت آماده‌ست. قبل از شروع روزت یه نگاه بهش بنداز.' },
  ];
}
function streakWords(s: number): Words[] {
  return s >= 2 ? [
    { t: `🔥 استریک ${fa(s)} روزه‌ات در خطره`, b: 'امروز هنوز تمرین نکردی. یه آزمون کوتاه بزن تا زنجیره‌ات نشکنه.' },
    { t: `🔥 ${fa(s)} روز پشت سر هم! امروز رو از دست نده`, b: 'فقط یه آزمون کوتاه لازمه تا استریکت سالم بمونه.' },
    { t: `🔥 زنجیره‌ی ${fa(s)} روزه‌ات هنوز سالمه`, b: 'تا آخر امشب یه تمرین کوتاه بزن که ادامه پیدا کنه.' },
  ] : [
    { t: '🔥 دیروز شروع کردی، امروز هم بیا', b: 'با یه آزمون کوتاه، استریکت دو روزه می‌شه.' },
    { t: '🔥 روز دوم از همه مهم‌تره', b: 'یه تمرین کوتاه بزن تا استریکت دو روزه بشه.' },
    { t: '🔥 بیا استریکت رو دو روزه کنیم', b: 'دیروز عالی بود. امروز هم چند دقیقه وقت بذار.' },
  ];
}
function reviewWords(d: number): Words[] {
  return [
    { t: '📚 وقت مرور لغت‌هاست', b: `${fa(d)} لغت امروز منتظر مروره. چند دقیقه بیشتر طول نمی‌کشه.` },
    { t: `📚 ${fa(d)} لغت امروز باید مرور بشه`, b: 'مرور به‌موقع، لغت رو برای همیشه تو ذهنت نگه می‌داره.' },
    { t: '📚 لغت‌هایی که ذخیره کردی یادته؟', b: `${d === 1 ? 'یکی‌شون' : fa(d) + ' تاشون'} امروز وقت مرورشونه. یه دور سریع بزن.` },
  ];
}
// Which wording today: by UTC day, offset per kind so the three don't change in lockstep.
function todays(list: Words[], salt: number, now = Date.now()): Words {
  return list[(Math.floor(now / 864e5) + salt) % list.length];
}

function compose(t: Target, extra: { title?: string; body?: string; url?: string } = {}) {
  const n = first(t.name);
  switch (t.kind) {
    case 'lesson':
      return { ...todays(lessonWords(n), 0), u: '/#/home', ttl: 6 * 3600 };
    case 'streak':
      return { ...todays(streakWords(t.streak || 1), 1), u: '/#/home', ttl: 5 * 3600 };
    case 'review':
      return { ...todays(reviewWords(t.due_words || 1), 2), u: '/#/review', ttl: 4 * 3600 };
    case 'welcome':
      return { t: '✓ نوتیف‌ها روشن شد', b: 'هر روز یادت می‌ندازیم درس و مرور لغت‌هات رو انجام بدی.', u: '/#/home', ttl: 3600 };
    case 'nudge':   // a teacher tapped یادآوری (teacher hub); queued in public.nudges, sent by drain_nudges
      return { t: t.x_title || '🔔 یادآوری از معلمت', b: t.x_body || NUDGE_BODY, u: t.x_url || '/#/home', ttl: t.x_ttl || 12 * 3600 };
    case 'test':
      return { t: '🔔 نوتیف آزمایشی', b: 'اگه این رو می‌بینی، نوتیف‌ها روی این دستگاه کار می‌کنه.', u: '/#/home', ttl: 3600 };
    default:
      return { t: t.x_title || extra.title || 'Muse English', b: t.x_body || extra.body || '',
               u: t.x_url || extra.url || '/#/home', ttl: t.x_ttl || 12 * 3600 };
  }
}

// Every automatic message, for /manage/push (admin only): made by the same compose() the sends use,
// with sample values, plus when it goes and to whom (the rules themselves are in push_claim_due, SQL).
function templates() {
  const base: Target = { log_id: '', kind: '', endpoint: '', p256dh: '', auth: '', level: 'b1', streak: 0, due_words: 0, name: null };
  const rows: { kind: string; time: string; who: string; sample: Partial<Target>; alt?: Words[] }[] = [
    { kind: 'lesson', time: '08:00', who: 'Has picked a level, and has not opened a lesson or done a quiz today. With a nickname the title starts with it.', sample: { name: 'Sara' }, alt: lessonWords('Sara') },
    { kind: 'streak', time: '18:00', who: 'Streak of 2 days or more that breaks tonight: active yesterday, nothing done today.', sample: { streak: 5 }, alt: streakWords(5) },
    { kind: 'streak', time: '18:00', who: 'Started yesterday (1-day streak), nothing done today.', sample: { streak: 1 }, alt: streakWords(1) },
    { kind: 'review', time: 'own', who: 'Learners with a clear daily habit (last 60 days: at least 10 actions, half of them in their 3 busiest hours): at the start of their busiest hour, if it is between 07:00 and 23:00. At least one saved word due today, and no streak notification today.', sample: { due_words: 7 }, alt: reviewWords(7) },
    { kind: 'review', time: '19:00', who: 'Everyone else with at least one saved word due for review today, and no streak notification today. The number is their real count.', sample: { due_words: 7 }, alt: reviewWords(7) },
    { kind: 'welcome', time: 'on', who: 'Right after notifications are turned on: the new device only, once.', sample: {} },
    { kind: 'nudge', time: 'teacher', who: 'A teacher taps یادآوری for this learner in the teacher hub (one per teacher and learner a day). Sent within 5 minutes; if it waited more than 24 h it is dropped. The title has the teacher\u2019s name.', sample: { x_title: nudgeTitle('Mehrad') } },
    { kind: 'test', time: 'test', who: 'Profile › Send a test notification, or the test button on this page: all of that learner\u2019s devices.', sample: {} },
  ];
  return rows.map((r) => {
    const m = compose({ ...base, kind: r.kind, ...r.sample } as Target);
    // alt: every wording of this reminder (one per day in turn); title/body above = today's
    return { kind: r.kind, time: r.time, who: r.who, title: m.t, body: m.b, url: m.u, ttl_h: m.ttl / 3600,
             ...(r.alt ? { alt: r.alt.map((w) => ({ title: w.t, body: w.b })) } : {}) };
  });
}

async function sendAll(targets: Target[], extra: { title?: string; body?: string; url?: string } = {}) {
  const r = await sendDetailed(targets, extra);
  return r.summary;
}

async function sendDetailed(targets: Target[], extra: { title?: string; body?: string; url?: string } = {}) {
  const keys = await vapid();
  const results: Record<string, unknown>[] = [];
  let i = 0;
  async function worker() {
    while (i < targets.length) {
      const t = targets[i++];
      const m = compose(t, extra);
      // the three daily reminders share one slot on the phone (tag muse-daily, Topic daily): a newer one
      // replaces an unread older one, and the worker re-alerts for it (renotify). welcome/test keep their
      // own slot; broadcasts and targeted sends stand alone.
      const sched = DAILY_KINDS.has(t.kind);
      const own = OWN_KINDS.has(t.kind) && t.kind !== 'broadcast';
      const tag = sched ? 'muse-daily' : own ? 'muse-' + t.kind : 'muse-' + t.log_id.slice(0, 8);
      const payload = { id: t.log_id, k: t.kind, t: m.t, b: m.b, u: m.u, tag };
      const r = await sendPush({ endpoint: t.endpoint, p256dh: t.p256dh, auth: t.auth }, payload, keys,
        // Apple's push service rejects Topic 'daily' with 400 BadWebPushTopic (push_log, Dec 14-17, 2026),
        // so Apple endpoints get no Topic; the tag muse-daily in the payload still keeps one slot on the phone.
        { ttl: m.ttl, urgency: 'normal',
          topic: t.endpoint.includes('web.push.apple.com') ? undefined : sched ? 'daily' : OWN_KINDS.has(t.kind) ? t.kind : undefined });
      results.push({ id: t.log_id, status: r.status, error: r.error, gone: r.gone, title: m.t, body: m.b, url: m.u });
    }
  }
  await Promise.all(Array.from({ length: Math.min(20, targets.length) }, worker));
  for (let k = 0; k < results.length; k += 200) await rpc('push_results', { p: results.slice(k, k + 200) });
  const good = (r: Record<string, unknown>) => (r.status as number) >= 200 && (r.status as number) < 300;
  const ok = results.filter(good).length;
  const okIds = new Set(results.filter(good).map((r) => r.id as string));
  return { summary: { sent: results.length, ok, gone: results.filter((r) => r.gone).length, failed: results.length - ok }, okIds };
}

// ---- targeted sends (action 'send'): server side only
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function same(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function serverCaller(req: Request) {
  const bearer = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (bearer && same(bearer, SERVICE)) return true;
  const cron = req.headers.get('x-push-cron') || '';
  if (cron) { const want = await cronSecret(); if (want && same(cron, want)) return true; }
  return false;
}

async function rest(path: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method: init.method || 'GET', body: init.body,
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${path.split('?')[0]} ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
const chunks = <T>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, k) => a.slice(k * n, k * n + n));

// deno-lint-ignore no-explicit-any
async function sendTargeted(body: any): Promise<[unknown, number]> {
  const kind = String(body.kind || '').trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{1,23}$/.test(kind) || OWN_KINDS.has(kind)) {
    return [{ error: 'kind: a word of your own (a-z, 0-9, _), e.g. nudge or reengage — not one of ' + [...OWN_KINDS].join(', ') }, 400];
  }
  const ttl = Math.round(Math.min(48, Math.max(1, Number(body.ttl_hours) || 12)) * 3600);
  // deno-lint-ignore no-explicit-any
  const list: any[] | null = Array.isArray(body.messages) ? body.messages
    : Array.isArray(body.user_ids) ? body.user_ids.map((u: unknown) => ({ user_id: u, title: body.title, body: body.body, url: body.url }))
    : null;
  if (!list || !list.length) return [{ error: 'messages (or user_ids + title + body) required' }, 400];
  if (list.length > 500) return [{ error: 'at most 500 messages per call' }, 400];
  const msgs = list.map((m, i) => ({
    i, user_id: String((m && m.user_id) || '').toLowerCase(),
    title: String((m && m.title) || '').trim().slice(0, 80),
    body: String((m && m.body) || '').trim().slice(0, 240),
    url: String((m && m.url) || '/#/home').trim(),
  }));
  const bad = msgs.find((m) => !UUID.test(m.user_id) || !m.title || !m.body || !/^\/[^\s]*$/.test(m.url));
  if (bad) return [{ error: `message ${bad.i}: needs user_id (uuid), title, body, and a url starting with /` }, 400];

  const ids = [...new Set(msgs.map((m) => m.user_id))];
  const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
  const gentle = kind !== 'nudge';     // teachers' reminders are a person's choice: no limits
  const day = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  // deno-lint-ignore no-explicit-any
  const subs: any[] = [], recent: any[] = [], lately: any[] = [];
  for (const part of chunks(ids, 100)) {
    const inList = `in.(${part.join(',')})`;
    subs.push(...await rest(`push_subscriptions?select=id,user_id,endpoint,p256dh,auth&disabled_at=is.null&user_id=${inList}`));
    recent.push(...await rest(`push_log?select=user_id,title,body&kind=eq.${kind}&created_at=gte.${since}&user_id=${inList}` +
      '&or=(status.is.null,and(status.gte.200,status.lt.300))'));   // failed sends don't block a retry
    if (gentle) lately.push(...await rest(`push_log?select=user_id,kind,created_at&created_at=gte.${day}&user_id=${inList}` +
      `&kind=not.in.(${QUIET_KINDS.join(',')})&or=(status.is.null,and(status.gte.200,status.lt.300))`));
  }
  const key = (u: string, t: string, b: string) => u + '\u0001' + t + '\u0001' + b;
  const seen = new Set(recent.map((r) => key(r.user_id, r.title || '', r.body || '')));
  // limited: a push in the last 3 h, or pushes of two kinds in the last 24 h (same limits as the daily reminders)
  const gap = Date.now() - 3 * 3600 * 1000;
  const kindsBy = new Map<string, Set<string>>(), lastBy = new Map<string, number>();
  for (const r of lately) {
    if (!kindsBy.has(r.user_id)) kindsBy.set(r.user_id, new Set());
    kindsBy.get(r.user_id)!.add(r.kind);
    lastBy.set(r.user_id, Math.max(lastBy.get(r.user_id) || 0, Date.parse(r.created_at) || 0));
  }
  const limited = (u: string) => gentle && ((lastBy.get(u) || 0) > gap || (kindsBy.get(u)?.size || 0) >= 2);

  const rows: Record<string, unknown>[] = [];
  const targets: Target[] = [];
  const out = msgs.map((m) => {
    const k = key(m.user_id, m.title, m.body);
    if (seen.has(k)) return { i: m.i, user_id: m.user_id, status: 'duplicate', devices: 0, ok: 0, logs: [] as string[] };
    if (limited(m.user_id)) return { i: m.i, user_id: m.user_id, status: 'limited', devices: 0, ok: 0, logs: [] as string[] };
    seen.add(k);
    const logs: string[] = [];
    for (const s of subs.filter((x) => x.user_id === m.user_id)) {
      const id = crypto.randomUUID();
      logs.push(id);
      rows.push({ id, sub_id: s.id, user_id: m.user_id, kind, title: m.title, body: m.body, url: m.url });
      targets.push({ log_id: id, kind, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth, level: null, streak: null,
                     due_words: null, name: null, x_title: m.title, x_body: m.body, x_url: m.url, x_ttl: ttl });
    }
    if (logs.length) lastBy.set(m.user_id, Date.now());   // a second message to the same learner in this call waits
    return { i: m.i, user_id: m.user_id, status: logs.length ? 'sent' : 'no_device', devices: logs.length, ok: 0, logs };
  });
  for (const part of chunks(rows, 500)) await rest('push_log', { method: 'POST', body: JSON.stringify(part), headers: { Prefer: 'return=minimal' } });

  const r = targets.length ? await sendDetailed(targets) : { summary: { sent: 0, ok: 0, gone: 0, failed: 0 }, okIds: new Set<string>() };
  const results = out.map(({ logs, ...o }) => {
    if (o.status !== 'sent') return o;
    const ok = logs.filter((id) => r.okIds.has(id)).length;
    return { ...o, ok, status: ok ? 'sent' : 'failed' };
  });
  console.log('push send', kind, JSON.stringify(r.summary));
  return [{ kind, ...r.summary, results }, 200];
}

// ---- teachers' reminders queued in public.nudges (action 'drain_nudges', pg_cron every 5 min)
async function drainNudges() {
  const now = new Date().toISOString();
  const cutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const patch = (q: string, sentAt: string | null) =>
    rest(`nudges?${q}&select=id`, { method: 'PATCH', body: JSON.stringify({ sent_at: sentAt }), headers: { Prefer: 'return=representation' } });
  // too old to be useful: handled, not sent
  const stale = await patch(`sent_at=is.null&created_at=lt.${cutoff}`, now);
  // claim the fresh ones (setting sent_at first, so an overlapping run can't take the same rows)
  const fresh = await rest(`nudges?select=id&sent_at=is.null&created_at=gte.${cutoff}&order=created_at.asc&limit=300`);
  const summary = { stale: stale.length, claimed: 0, sent: 0, no_device: 0, duplicate: 0, failed: 0 };
  if (!fresh.length) return summary;
  // deno-lint-ignore no-explicit-any
  const claimed: any[] = await rest(`nudges?id=in.(${fresh.map((r: { id: number }) => r.id).join(',')})&sent_at=is.null&select=id,teacher_id,student_id`,
    { method: 'PATCH', body: JSON.stringify({ sent_at: now }), headers: { Prefer: 'return=representation' } });
  summary.claimed = claimed.length;
  if (!claimed.length) return summary;
  try {
    const tIds = [...new Set(claimed.map((c) => c.teacher_id).filter(Boolean))];
    const teachers: { id: string; display_name: string | null }[] = tIds.length ? await rest(`teachers?select=id,display_name&id=in.(${tIds.join(',')})`) : [];
    const name = new Map(teachers.map((t) => [t.id, t.display_name]));
    const [out, status] = await sendTargeted({
      kind: 'nudge', ttl_hours: 12,
      messages: claimed.map((c) => ({ user_id: c.student_id, title: nudgeTitle(name.get(c.teacher_id) || null), body: NUDGE_BODY, url: '/#/home' })),
    });
    if (status !== 200) throw new Error('send ' + status + ' ' + JSON.stringify(out).slice(0, 200));
    // deno-lint-ignore no-explicit-any
    const results = (out as any).results as { i: number; status: string }[];
    const retry: number[] = [];
    for (const r of results) {
      if (r.status in summary) (summary as Record<string, number>)[r.status]++;
      if (r.status === 'failed') retry.push(claimed[r.i].id);
    }
    if (retry.length) await patch(`id=in.(${retry.join(',')})`, null);   // try again next run
  } catch (e) {
    await patch(`id=in.(${claimed.map((c) => c.id).join(',')})`, null).catch(() => {});   // nothing lost
    throw e;
  }
  return summary;
}

async function runScheduled() {
  const total = { sent: 0, ok: 0, gone: 0, failed: 0 };
  await vapid();   // makes the key pair on the very first run, before anyone can subscribe
  for (let round = 0; round < 6; round++) {
    const targets: Target[] = await rpc('push_claim_due', { p_limit: 500 });
    if (!targets || !targets.length) break;
    const r = await sendAll(targets);
    for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += r[k];
    if (targets.length < 500) break;
  }
  console.log('push scheduled', JSON.stringify(total));
  return total;
}

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  // deno-lint-ignore no-explicit-any
  let body: Record<string, any> = {};
  try { body = await req.json(); } catch (_) { /* empty body */ }
  const action = body.action || '';

  try {
    if (action === 'scheduled') {
      const given = req.headers.get('x-push-cron') || '';
      const want = await cronSecret();
      if (!want || given !== want) return json({ error: 'forbidden' }, 403);
      // answer the cron call at once; the sending carries on in the background
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime;
      if (rt && rt.waitUntil) { rt.waitUntil(runScheduled().catch((e) => console.error('push scheduled failed', e))); return json({ started: true }, 202); }
      return json(await runScheduled());
    }

    if (action === 'drain_nudges') {
      if (!(await serverCaller(req))) return json({ error: 'forbidden' }, 403);
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime;
      const run = () => drainNudges().then((r) => { console.log('push drain_nudges', JSON.stringify(r)); return r; });
      if (!body.wait && rt && rt.waitUntil) { rt.waitUntil(run().catch((e) => console.error('push drain_nudges failed', e))); return json({ started: true }, 202); }
      return json(await run());
    }

    if (action === 'send') {
      if (!(await serverCaller(req))) return json({ error: 'forbidden' }, 403);
      const [o, status] = await sendTargeted(body);
      return json(o, status);
    }

    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const user = token ? await userFromToken(token) : null;
    if (!user) return json({ error: 'sign in' }, 401);

    if (action === 'welcome' || action === 'test') {
      const targets: Target[] = await rpc('push_claim_manual', { p_kind: action, p_user: user.id });
      return json(await sendAll(targets || []));
    }

    if (action === 'templates') {
      if ((await rpc('is_admin', {}, token)) !== true) return json({ error: 'forbidden' }, 403);
      return json({ templates: templates() });
    }

    if (action === 'broadcast') {
      const isAdmin = await rpc('is_admin', {}, token);
      if (isAdmin !== true) return json({ error: 'forbidden' }, 403);
      const title = String(body.title || '').trim().slice(0, 80);
      const text = String(body.body || '').trim().slice(0, 240);
      const url = String(body.url || '/#/home').trim();
      if (!title || !text) return json({ error: 'title and body are required' }, 400);
      if (!/^\/[^\s]*$/.test(url)) return json({ error: 'url must start with /' }, 400);
      const level = body.level ? String(body.level).toLowerCase() : null;
      const country = body.country === 'IR' || body.country === 'XX' ? body.country : null;
      const targets: Target[] = await rpc('push_claim_manual', { p_kind: 'broadcast', p_user: null, p_level: level, p_country: country });
      return json(await sendAll(targets || [], { title, body: text, url }));
    }

    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    console.error('push error', e);
    return json({ error: String((e as Error).message || e).slice(0, 300) }, 500);
  }
});
