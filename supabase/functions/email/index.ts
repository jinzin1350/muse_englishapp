// Muse English email sender (Supabase edge function `email`, 2026-12-13, Alireza: "build all of it,
// on Resend's free plan for now"). Same shape as the push function: the rules are in SQL
// (supabase/email.sql: email_claim_due), this file writes the emails and hands them to Resend.
//
// Actions (POST JSON {action, ...}):
//   scheduled    pg_cron every 15 min (header x-push-cron): claims who is due inside the daily budget,
//                sends, reports (email_results). Nothing happens while RESEND_API_KEY is missing or
//                /manage/email has sending paused.
//   status       admin: is the Resend key set, is the webhook secret set, settings
//   templates    admin: every automatic email with sample values (the same compose() real sends use)
//   render       admin: one broadcast draft as HTML, for the live preview on /manage/email
//   test         admin: {kind} -> that email, with sample values, to the admin's own address
//   unsubscribe  {t, via} from /u (the link in every email, and Gmail's one-click button)
//   resubscribe  {t} from /u ("that was a mistake")
//   webhook      Resend events (svix-signed with RESEND_WEBHOOK_SECRET): delivered, bounced, complained
//
// Secrets: RESEND_API_KEY and RESEND_WEBHOOK_SECRET are edge function secrets (set in Supabase);
// email_token_secret (Vault) signs the unsubscribe links. Deployed with verify_jwt = false: every
// action checks its own auth.

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const RESEND_KEY = () => Deno.env.get('RESEND_API_KEY') || '';
const WEBHOOK_SECRET = () => Deno.env.get('RESEND_WEBHOOK_SECRET') || '';
const SITE = 'https://museenglishapp.com';
const CORS = {
  'Access-Control-Allow-Origin': 'https://museenglishapp.com',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const SPACING_MS = 600;   // Resend allows about 2 requests a second

type Settings = { daily_budget: number; paused: boolean; lifecycle_on: boolean; from_name: string; from_addr: string;
                  reply_to: string; postal_address: string | null };
type Row = { log_id: string; user_id: string; kind: string; email: string; name: string | null; level: string | null;
             data: Record<string, number> | null; campaign_id: string | null };
type Campaign = { subject: string; preheader: string | null; body: string; cta_label: string | null; cta_url: string | null };
type Mail = { subject: string; preheader: string; html: string; text: string };

// ------------------------------------------------------------------ Supabase helpers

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
async function rest(path: string) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` } });
  const text = await r.text();
  if (!r.ok) throw new Error(`${path.split('?')[0]} ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
async function settings(): Promise<Settings> {
  const rows = await rest('email_settings?id=eq.1&select=*');
  return rows[0];
}
async function userFromToken(token: string) {
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = await r.json();
  return u && u.id ? u : null;
}

let CRON: string | null = null;
async function cronOk(req: Request) {
  const given = req.headers.get('x-push-cron') || '';
  if (!given) return false;
  if (!CRON) CRON = await rpc('push_secret', { p_name: 'push_cron_secret' });
  return !!CRON && same(given, CRON);
}
function same(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ------------------------------------------------------------------ signed unsubscribe links

const te = new TextEncoder();
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let TOKEN_KEY: CryptoKey | null = null;
async function tokenKey() {
  if (TOKEN_KEY) return TOKEN_KEY;
  const secret = await rpc('email_secret', { p_name: 'email_token_secret' });
  if (!secret) throw new Error('email_token_secret missing');
  TOKEN_KEY = await crypto.subtle.importKey('raw', te.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return TOKEN_KEY;
}
async function sig(userId: string) {
  const s = new Uint8Array(await crypto.subtle.sign('HMAC', await tokenKey(), te.encode('unsub:' + userId)));
  return b64url(s.slice(0, 16));
}
async function unsubToken(userId: string) { return userId + '.' + await sig(userId); }
async function tokenUser(t: string) {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,24})$/i.exec(String(t || '').trim());
  if (!m) return null;
  return same(m[2], await sig(m[1].toLowerCase())) ? m[1].toLowerCase() : null;
}

// ------------------------------------------------------------------ the emails (Persian, right to left)

const fa = (n: number | string) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);
const first = (name: string | null) => (name || '').trim().split(/\s+/)[0].slice(0, 20);
const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// A link back into the app that tells us the email was used: ?e=<email_log id> (the app reports it).
function link(path: string, logId: string) {
  const p = path && path.startsWith('/') ? path : '/#/home';
  const i = p.indexOf('#');
  const base = i >= 0 ? p.slice(0, i) : p, hash = i >= 0 ? p.slice(i) : '';
  return SITE + (base || '/') + (base.includes('?') ? '&' : '?') + 'e=' + logId + hash;
}

type Parts = { subject: string; preheader: string; paras: string[]; cta?: { label: string; path: string }; stats?: [string, string][] };

function compose(kind: string, name: string | null, d: Record<string, number> | null, c?: Campaign): Parts {
  const n = first(name);
  const hi = n ? `سلام ${esc(n)} 👋` : 'سلام 👋';
  d = d || {};
  switch (kind) {
    case 'welcome':
      return {
        subject: n ? `${n}، به Muse English خوش اومدی 🔥` : 'به Muse English خوش اومدی 🔥',
        preheader: 'هر روز ده دقیقه: یه درس کوتاه، چند لغت تازه و یه آزمون',
        paras: [hi,
          'خیلی خوشحالیم که اومدی. اینجا هر روز یه درس کوتاه انگلیسی منتظرته: چند لغت تازه، یه پادکست کوتاه و یه آزمون چنددقیقه‌ای.',
          '<b>برای شروع:</b><br>۱. درس امروز رو باز کن. ده دقیقه کافیه.<br>۲. لغت‌هایی که برات تازه‌ان رو ذخیره کن تا سر وقتش مرورشون کنی.<br>۳. نوتیف‌ها رو روشن کن تا هر روز یادت بندازیم.',
          'اگه سؤالی داشتی، فقط به همین ایمیل جواب بده.'],
        cta: { label: 'شروع درس امروز', path: '/#/home' },
      };
    case 'comeback7': {
      const due = d.due || 0;
      return {
        subject: n ? `${n}، دلمون برات تنگ شده 🧡` : 'دلمون برات تنگ شده 🧡',
        preheader: 'درس امروز فقط ده دقیقه وقتت رو می‌گیره',
        paras: [hi,
          `${fa(d.days || 7)} روزه که سر نزدی. اشکالی نداره؛ برای برگشتن هیچ‌وقت دیر نیست.`,
          'درس امروز آماده‌ست و فقط ده دقیقه وقتت رو می‌گیره.' + (due ? ` ${fa(due)} تا از لغت‌هایی که ذخیره کرده بودی هم وقت مرورشونه.` : '')],
        cta: { label: 'برگشتن به درس‌ها', path: '/#/home' },
      };
    }
    case 'comeback21':
      return {
        subject: n ? `${n}، هنوز جات پیش ما خالیه` : 'هنوز جات پیش ما خالیه',
        preheader: 'لازم نیست از اول شروع کنی',
        paras: [hi,
          'چند هفته‌ست ندیدیمت. تو این مدت هر روز یه درس تازه به Muse English اضافه شده و همه‌شون منتظرتن.',
          'لازم نیست از اول شروع کنی. یه درس کوتاه امروز کافیه تا دوباره راه بیفتی.',
          'اگه چیزی تو اپ اذیتت کرده یا فکر می‌کنی می‌تونه بهتر باشه، به همین ایمیل جواب بده. خودمون می‌خونیمش.'],
        cta: { label: 'یه درس کوتاه', path: '/#/home' },
      };
    case 'weekly': {
      const days = d.days || 0, due = d.due || 0;
      const note = days >= 5 ? 'عالی بود! همین ریتم رو نگه دار.'
        : days >= 2 ? 'خوب پیش رفتی. هفته‌ی بعد یه روز بیشتر امتحان کن؟'
        : 'شروع خوبی بود. این هفته سعی کن دو سه روز سر بزنی، حتی هر بار ده دقیقه.';
      return {
        subject: days >= 5 ? `هفته‌ی عالی! ${fa(days)} روز تمرین کردی 🎉` : `گزارش هفته‌ت: ${fa(days)} روز تمرین 💪`,
        preheader: `${fa(d.minutes || 0)} دقیقه مطالعه · ${fa(d.lessons || 0)} درس · ${fa(d.words || 0)} لغت تازه`,
        paras: [hi, 'این خلاصه‌ی هفت روز گذشته‌ته:', '{stats}', note + (due ? ` ${fa(due)} لغت هم الان منتظر مرورن.` : '')],
        stats: [
          [fa(days) + ' از ۷', 'روز تمرین'],
          [fa(d.minutes || 0), 'دقیقه مطالعه'],
          [fa(d.lessons || 0), 'درس'],
          [fa(d.quizzes || 0), 'آزمون'],
          [fa(d.words || 0), 'لغت تازه'],
          [fa(d.streak || 0), 'روز استریک'],
        ],
        cta: due ? { label: 'مرور لغت‌ها', path: '/#/review' } : { label: 'ادامه‌ی تمرین', path: '/#/home' },
      };
    }
    case 'broadcast': {
      const cc = c!;
      const paras = String(cc.body || '').replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
        .map((p) => esc(p).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>').replace(/\{name\}/g, esc(n)));
      return {
        subject: cc.subject.replace(/\{name\}/g, n).replace(/^[،,\s]+/, ''),
        preheader: cc.preheader || '',
        paras,
        cta: cc.cta_label && cc.cta_url ? { label: cc.cta_label, path: cc.cta_url } : undefined,
      };
    }
  }
  throw new Error('unknown kind ' + kind);
}

const FONT = "Vazirmatn,Tahoma,'Segoe UI',Arial,sans-serif";
function statsHtml(stats: [string, string][]) {
  const cell = (s: [string, string]) =>
    `<td width="33%" style="padding:6px;"><div style="background:#FFF4E6;border-radius:12px;padding:12px 6px;text-align:center;">` +
    `<div style="font:800 20px ${FONT};color:#E8620C;">${esc(s[0])}</div><div style="font:400 13px ${FONT};color:#6B6B7B;">${esc(s[1])}</div></div></td>`;
  const rows = [stats.slice(0, 3), stats.slice(3, 6)].map((r) => '<tr>' + r.map(cell).join('') + '</tr>').join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="rtl" style="margin:4px 0 8px;">${rows}</table>`;
}

function build(p: Parts, logId: string, unsubUrl: string, s: Settings): Mail {
  const paras = p.paras.map((x) => x === '{stats}' && p.stats ? statsHtml(p.stats)
    : `<p dir="auto" style="margin:0 0 14px;">${x}</p>`).join('');
  const href = p.cta ? link(p.cta.path, logId) : '';
  const cta = p.cta ? `<tr><td align="right" style="padding:6px 28px 24px;" dir="rtl"><table role="presentation" cellpadding="0" cellspacing="0"><tr>` +
    `<td style="background:#FF7A1A;border-radius:12px;"><a href="${esc(href)}" style="display:inline-block;padding:13px 28px;font:700 16px ${FONT};color:#ffffff;text-decoration:none;">${esc(p.cta.label)}</a></td>` +
    `</tr></table></td></tr>` : '';
  const who = 'Muse English · info@museenglishapp.com' + (s.postal_address ? ' · ' + s.postal_address : '');
  const html = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light only"><title>${esc(p.subject)}</title></head>` +
    `<body style="margin:0;padding:0;background:#FFF4E6;">` +
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(p.preheader)}${'&#8204;&nbsp;'.repeat(40)}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFF4E6;"><tr><td align="center" style="padding:24px 12px;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="rtl" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;">` +
    `<tr><td style="background:#FF7A1A;padding:16px 24px;text-align:right;" dir="rtl">` +
    `<img src="${SITE}/icons/icon-192.png" width="40" height="40" alt="" style="vertical-align:middle;border-radius:10px;border:0;">` +
    `<span style="font:700 18px ${FONT};color:#ffffff;vertical-align:middle;padding-right:10px;">Muse English</span></td></tr>` +
    `<tr><td dir="rtl" style="padding:26px 28px 6px;font:400 16px/1.9 ${FONT};color:#2B2B3A;text-align:right;">${paras}</td></tr>` +
    cta +
    `<tr><td dir="rtl" style="padding:16px 28px 24px;font:400 12.5px/1.8 ${FONT};color:#8A8A99;text-align:right;border-top:1px solid #F1E6D6;">` +
    `این ایمیل رو گرفتی چون تو Muse English حساب داری. <a href="${esc(unsubUrl)}" style="color:#8A8A99;">دیگه ایمیل نفرستید</a>` +
    `<br><span dir="ltr">${esc(who)}</span></td></tr>` +
    `</table></td></tr></table></body></html>`;
  const strip = (h: string) => h.replace(/<br>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const text = p.paras.map((x) => x === '{stats}' && p.stats ? p.stats.map((s2) => s2[1] + ': ' + s2[0]).join('\n') : strip(x)).join('\n\n') +
    (p.cta ? '\n\n' + p.cta.label + ': ' + href : '') +
    '\n\n---\nدیگه ایمیل نفرستید: ' + unsubUrl + '\n' + who;
  return { subject: p.subject, preheader: p.preheader, html, text };
}


// ------------------------------------------------------------------ Resend

type SendResult = { ok: boolean; provider_id?: string; error?: string; retry?: boolean; bad_address?: boolean; fatal?: boolean };
async function resend(to: string, m: Mail, s: Settings, logId: string, kind: string, unsubUrl: string): Promise<SendResult> {
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_KEY()}`, 'Content-Type': 'application/json', 'Idempotency-Key': 'muse-' + logId },
      body: JSON.stringify({
        from: `${s.from_name} <${s.from_addr}>`, to: [to], reply_to: s.reply_to, subject: m.subject, html: m.html, text: m.text,
        headers: { 'List-Unsubscribe': `<${unsubUrl}>, <mailto:${s.reply_to}?subject=unsubscribe>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        tags: [{ name: 'kind', value: kind }],
      }),
    });
    const text = await r.text();
    let j: Record<string, unknown> = {};
    try { j = JSON.parse(text); } catch (_) { /* not json */ }
    if (r.ok && j.id) return { ok: true, provider_id: String(j.id) };
    const msg = `${r.status} ${String(j.name || '')} ${String(j.message || text).slice(0, 200)}`.trim();
    if (r.status === 429 || r.status >= 500) return { ok: false, error: msg, retry: true };
    if (r.status === 401 || r.status === 403) return { ok: false, error: msg, retry: true, fatal: true };   // key or domain problem
    if (r.status === 422 && /\bto\b|recipient|email address/i.test(String(j.message || ''))) return { ok: false, error: msg, bad_address: true };
    return { ok: false, error: msg };
  } catch (e) {
    return { ok: false, error: 'network ' + String((e as Error).message || e).slice(0, 150), retry: true };
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function runScheduled() {
  if (!RESEND_KEY()) return { skipped: 'RESEND_API_KEY not set' };
  const s = await settings();
  if (s.paused) return { skipped: 'paused' };
  const rows: Row[] = await rpc('email_claim_due', { p_limit: 20 });
  const summary = { claimed: rows.length, sent: 0, failed: 0, retry: 0 };
  if (!rows.length) return summary;
  const camps: Record<string, Campaign> = {};
  const cids = [...new Set(rows.map((r) => r.campaign_id).filter(Boolean))];
  if (cids.length) for (const c of await rest(`email_campaigns?id=in.(${cids.join(',')})&select=id,subject,preheader,body,cta_label,cta_url`)) camps[c.id] = c;
  const results: Record<string, unknown>[] = [];
  let stop = '';
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (stop) { results.push({ id: row.log_id, ok: false, error: 'not sent: ' + stop, retry: true }); summary.retry++; continue; }
    try {
      const unsub = SITE + '/u?t=' + await unsubToken(row.user_id);
      const c = row.campaign_id ? camps[row.campaign_id] : undefined;
      if (row.kind === 'broadcast' && !c) throw new Error('campaign not found');
      const m = build(compose(row.kind, row.name, row.data, c), row.log_id, unsub, s);
      const r = await resend(row.email, m, s, row.log_id, row.kind, unsub);
      results.push({ id: row.log_id, ok: r.ok, provider_id: r.provider_id, error: r.error, subject: m.subject, retry: r.retry, bad_address: r.bad_address });
      if (r.ok) summary.sent++; else if (r.retry) summary.retry++; else summary.failed++;
      if (r.fatal) stop = r.error || 'sending refused';
    } catch (e) {
      results.push({ id: row.log_id, ok: false, error: String((e as Error).message || e).slice(0, 200), retry: true });
      summary.retry++;
    }
    if (i < rows.length - 1 && !stop) await sleep(SPACING_MS);
  }
  await rpc('email_results', { p: results });
  return summary;
}

// ------------------------------------------------------------------ admin: samples, previews, tests

const SAMPLES: { kind: string; when: string; who: string; data: Record<string, number> }[] = [
  { kind: 'welcome', when: 'After sign-up', who: 'Every new learner, once, soon after signing up (07:00–22:59 their time).', data: {} },
  { kind: 'comeback7', when: '7 days away', who: 'Learners who haven’t opened the app for 7–13 days. Once per absence.', data: { days: 8, due: 6 } },
  { kind: 'comeback21', when: '3 weeks away', who: 'Learners away for 21–45 days: the second and last try. Once per absence.', data: { days: 23 } },
  { kind: 'weekly', when: 'Every 7 days', who: 'Learners who studied at least once in the last 7 days: their week in numbers.',
    data: { days: 4, minutes: 52, lessons: 5, quizzes: 3, words: 14, streak: 3, due: 9 } },
];
function templates(s: Settings) {
  const out = [];
  for (const x of SAMPLES) {
    const m = build(compose(x.kind, 'Sara', x.data), '00000000-0000-4000-8000-000000000000', SITE + '/u?t=sample', s);
    out.push({ kind: x.kind, when: x.when, who: x.who, subject: m.subject, preheader: m.preheader, html: m.html });
  }
  return out;
}

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// ------------------------------------------------------------------ Resend webhook (Svix signature)

async function webhook(req: Request, raw: string) {
  const secret = WEBHOOK_SECRET();
  if (!secret) return json({ error: 'webhook not configured' }, 503);
  const id = req.headers.get('svix-id') || '', ts = req.headers.get('svix-timestamp') || '', sigs = req.headers.get('svix-signature') || '';
  if (!id || !ts || !sigs || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return json({ error: 'bad signature' }, 401);
  const keyBytes = Uint8Array.from(atob(secret.replace(/^whsec_/, '')), (ch) => ch.charCodeAt(0));
  const k = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const want = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', k, te.encode(`${id}.${ts}.${raw}`)))));
  if (!sigs.split(' ').some((p) => same(p.replace(/^v1,/, ''), want))) return json({ error: 'bad signature' }, 401);
  let ev: { type?: string; data?: { email_id?: string } } = {};
  try { ev = JSON.parse(raw); } catch (_) { return json({ error: 'bad json' }, 400); }
  if (ev.type && ev.data && ev.data.email_id) await rpc('email_event', { p_provider_id: ev.data.email_id, p_type: ev.type });
  return json({ ok: true });
}

// ------------------------------------------------------------------ entry

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const raw = await req.text();
  const url = new URL(req.url);
  try {
    if (url.searchParams.get('a') === 'webhook' || req.headers.get('svix-id')) return await webhook(req, raw);
    // deno-lint-ignore no-explicit-any
    let body: Record<string, any> = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch (_) { /* empty */ }
    const action = body.action || '';

    if (action === 'scheduled') {
      if (!(await cronOk(req))) return json({ error: 'forbidden' }, 403);
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime;
      const run = () => runScheduled().then((r) => { console.log('email scheduled', JSON.stringify(r)); return r; });
      if (!body.wait && rt && rt.waitUntil) { rt.waitUntil(run().catch((e) => console.error('email scheduled failed', e))); return json({ started: true }, 202); }
      return json(await run());
    }

    if (action === 'unsubscribe' || action === 'resubscribe') {
      const uid = await tokenUser(body.t);
      if (!uid) return json({ error: 'bad link' }, 400);
      const via = action === 'resubscribe' ? 'link' : (body.via === 'one-click' ? 'one-click' : 'link');
      await rpc('email_set_pref_for', { p_user: uid, p_on: action === 'resubscribe', p_via: via });
      return json({ ok: true, on: action === 'resubscribe' });
    }

    // everything below: admins only
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const user = token ? await userFromToken(token) : null;
    if (!user) return json({ error: 'sign in' }, 401);
    if ((await rpc('is_admin', {}, token)) !== true) return json({ error: 'forbidden' }, 403);
    const s = await settings();

    if (action === 'status') return json({ key: !!RESEND_KEY(), webhook: !!WEBHOOK_SECRET(), settings: s });
    if (action === 'templates') return json({ templates: templates(s) });
    // deno-lint-ignore no-explicit-any
    const draftOf = (b: any): Campaign => ({ subject: String(b.subject || '').slice(0, 150), preheader: String(b.preheader || '').slice(0, 150),
      body: String(b.body || '').slice(0, 6000), cta_label: b.cta_label ? String(b.cta_label).slice(0, 40) : null,
      cta_url: b.cta_url && /^\/\S*$/.test(String(b.cta_url)) ? String(b.cta_url) : null });
    if (action === 'render') {
      const m = build(compose('broadcast', String(body.sample_name || 'Sara'), null, draftOf(body)), '00000000-0000-4000-8000-000000000000', SITE + '/u?t=sample', s);
      return json({ subject: m.subject, html: m.html });
    }
    if (action === 'test') {
      // {kind} for an automatic email with sample numbers, or {draft: {...}} for a broadcast being written
      if (!RESEND_KEY()) return json({ error: 'The Resend key is not set yet (Supabase → Edge Functions → Secrets → RESEND_API_KEY).' }, 400);
      const draft = body.draft ? draftOf(body.draft) : null;
      if (draft && (!draft.subject || !draft.body)) return json({ error: 'subject and body are required' }, 400);
      const kind = draft ? 'broadcast' : (SAMPLES.some((x) => x.kind === body.kind) ? body.kind : 'welcome');
      const sample = SAMPLES.find((x) => x.kind === kind);
      const logId: string = await rpc('email_claim_test', { p_user: user.id, p_kind: kind });
      const unsub = SITE + '/u?t=' + await unsubToken(user.id);
      const nm = (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || 'Sara';
      const m = build(compose(kind, nm, sample ? sample.data : null, draft || undefined), logId, unsub, s);
      const r = await resend(user.email, { ...m, subject: '[TEST] ' + m.subject }, s, logId, 'test', unsub);
      await rpc('email_results', { p: [{ id: logId, ok: r.ok, provider_id: r.provider_id, error: r.error, subject: '[TEST] ' + m.subject }] });
      return json(r.ok ? { ok: true, to: user.email } : { ok: false, error: r.error }, r.ok ? 200 : 502);
    }
    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    console.error('email error', e);
    return json({ error: String((e as Error).message || e).slice(0, 300) }, 500);
  }
});
