// Muse English push sender (Supabase edge function `push`, 2026-12-12).
//
// Actions (POST JSON {action, ...}):
//   scheduled  from pg_cron every 15 min (header x-push-cron = vault push_cron_secret):
//              lesson 08-10, streak 18-19, review 19-21 by each learner's clock (push_claim_due)
//   welcome    signed-in learner, right after subscribing: one confirmation to the new device
//   test       signed-in learner: a test to all of their devices
//   broadcast  admin only: {title, body, url, level?, country? ('IR' | 'XX' = outside Iran)}
//   templates  admin only: every automatic message with sample values (for /manage/push)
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
                level: string | null; streak: number | null; due_words: number | null; name: string | null };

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
function compose(t: Target, extra: { title?: string; body?: string; url?: string } = {}) {
  const n = first(t.name);
  switch (t.kind) {
    case 'lesson':
      return { t: n ? `${n}، درس امروزت آماده‌ست ☀️` : 'درس امروزت آماده‌ست ☀️',
               b: 'لغت‌ها، پادکست و آزمون امروز منتظرته. ده دقیقه کافیه.', u: '/#/home', ttl: 6 * 3600 };
    case 'streak': {
      const s = t.streak || 1;
      return s >= 2
        ? { t: `🔥 استریک ${fa(s)} روزه‌ات در خطره`, b: 'امروز هنوز تمرین نکردی. یه آزمون کوتاه بزن تا زنجیره‌ات نشکنه.', u: '/#/home', ttl: 5 * 3600 }
        : { t: '🔥 دیروز شروع کردی، امروز هم بیا', b: 'با یه آزمون کوتاه، استریکت دو روزه می‌شه.', u: '/#/home', ttl: 5 * 3600 };
    }
    case 'review': {
      const d = t.due_words || 1;
      return { t: '📚 وقت مرور لغت‌هاست', b: `${fa(d)} لغت امروز منتظر مروره. چند دقیقه بیشتر طول نمی‌کشه.`, u: '/#/review', ttl: 4 * 3600 };
    }
    case 'welcome':
      return { t: '✓ نوتیف‌ها روشن شد', b: 'هر روز یادت می‌ندازیم درس و مرور لغت‌هات رو انجام بدی.', u: '/#/home', ttl: 3600 };
    case 'test':
      return { t: '🔔 نوتیف آزمایشی', b: 'اگه این رو می‌بینی، نوتیف‌ها روی این دستگاه کار می‌کنه.', u: '/#/home', ttl: 3600 };
    default:
      return { t: extra.title || 'Muse English', b: extra.body || '', u: extra.url || '/#/home', ttl: 12 * 3600 };
  }
}

// Every automatic message, for /manage/push (admin only): made by the same compose() the sends use,
// with sample values, plus when it goes and to whom (the rules themselves are in push_claim_due, SQL).
function templates() {
  const base: Target = { log_id: '', kind: '', endpoint: '', p256dh: '', auth: '', level: 'b1', streak: 0, due_words: 0, name: null };
  const rows: { kind: string; time: string; who: string; sample: Partial<Target> }[] = [
    { kind: 'lesson', time: '08:00', who: 'Has picked a level, and has not opened a lesson or done a quiz today. With a nickname the title starts with it.', sample: { name: 'Sara' } },
    { kind: 'streak', time: '18:00', who: 'Streak of 2 days or more that breaks tonight: active yesterday, nothing done today.', sample: { streak: 5 } },
    { kind: 'streak', time: '18:00', who: 'Started yesterday (1-day streak), nothing done today.', sample: { streak: 1 } },
    { kind: 'review', time: '19:00', who: 'At least one saved word is due for review today, and no streak notification today. The number is their real count.', sample: { due_words: 7 } },
    { kind: 'welcome', time: 'on', who: 'Right after notifications are turned on: the new device only, once.', sample: {} },
    { kind: 'test', time: 'test', who: 'Profile › Send a test notification, or the test button on this page: all of that learner\u2019s devices.', sample: {} },
  ];
  return rows.map((r) => {
    const m = compose({ ...base, kind: r.kind, ...r.sample } as Target);
    return { kind: r.kind, time: r.time, who: r.who, title: m.t, body: m.b, url: m.u, ttl_h: m.ttl / 3600 };
  });
}

async function sendAll(targets: Target[], extra: { title?: string; body?: string; url?: string } = {}) {
  const keys = await vapid();
  const results: Record<string, unknown>[] = [];
  let i = 0;
  async function worker() {
    while (i < targets.length) {
      const t = targets[i++];
      const m = compose(t, extra);
      const payload = { id: t.log_id, k: t.kind, t: m.t, b: m.b, u: m.u, tag: t.kind === 'broadcast' ? 'muse-' + t.log_id.slice(0, 8) : 'muse-' + t.kind };
      const r = await sendPush({ endpoint: t.endpoint, p256dh: t.p256dh, auth: t.auth }, payload, keys,
        { ttl: m.ttl, urgency: 'normal', topic: t.kind });
      results.push({ id: t.log_id, status: r.status, error: r.error, gone: r.gone, title: m.t, body: m.b, url: m.u });
    }
  }
  await Promise.all(Array.from({ length: Math.min(20, targets.length) }, worker));
  for (let k = 0; k < results.length; k += 200) await rpc('push_results', { p: results.slice(k, k + 200) });
  const ok = results.filter((r) => (r.status as number) >= 200 && (r.status as number) < 300).length;
  return { sent: results.length, ok, gone: results.filter((r) => r.gone).length, failed: results.length - ok };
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
  let body: Record<string, string> = {};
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
