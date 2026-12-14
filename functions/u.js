// /u — the "stop these emails" link at the bottom of every Muse English email (2026-12-13).
//   GET  ?t=<signed token>  a small page with one button (a link checker opening it changes nothing)
//   POST ?t=<signed token>  Gmail / Apple Mail one-click unsubscribe (RFC 8058, body
//                           "List-Unsubscribe=One-Click"); the page's own buttons post JSON {op, t}
// The token is checked by the `email` edge function (HMAC with a Vault secret); this file only
// forwards. Server-side fetch, so it works from Iran without a VPN too.

const UPSTREAM = 'https://hxkxowjbnbfyqiifuydn.supabase.co/functions/v1/email';

export async function onRequestPost(context) {
  const req = context.request;
  const url = new URL(req.url);
  let t = url.searchParams.get('t') || '';
  let op = 'off', via = 'one-click';
  if ((req.headers.get('content-type') || '').includes('application/json')) {
    try {
      const b = await req.json();
      t = String(b.t || t);
      op = b.op === 'on' ? 'on' : 'off';
      via = 'link';
    } catch (e) { /* fall through with the query token */ }
  }
  const r = await fetch(UPSTREAM, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: op === 'on' ? 'resubscribe' : 'unsubscribe', t: t, via: via }),
  });
  return new Response(await r.text(), {
    status: r.status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export async function onRequestGet() {
  return new Response(PAGE, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

const PAGE = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>ایمیل‌های Muse English</title>
<link rel="icon" href="/icons/icon-32.png">
<style>
  :root { --orange:#FF7A1A; --ink:#2B2B3A; --muted:#6B6B7B; --cream:#FFF4E6; }
  * { box-sizing:border-box; }
  body { margin:0; min-height:100vh; background:var(--cream); color:var(--ink);
         font:16px/1.9 Vazirmatn, Tahoma, "Segoe UI", Arial, sans-serif; display:flex; align-items:center; justify-content:center; padding:24px 16px; }
  .card { width:100%; max-width:440px; background:#fff; border-radius:20px; box-shadow:0 10px 30px rgba(160,90,20,.12); overflow:hidden; }
  .top { background:var(--orange); color:#fff; padding:16px 22px; display:flex; align-items:center; gap:10px; font-weight:700; font-size:18px; }
  .top img { width:36px; height:36px; border-radius:9px; }
  .in { padding:24px 22px 26px; }
  h1 { font-size:20px; margin:0 0 8px; line-height:1.6; }
  p { margin:0 0 16px; color:var(--muted); }
  button { font:inherit; font-weight:700; border:0; border-radius:12px; padding:12px 18px; cursor:pointer; width:100%; }
  .go { background:var(--orange); color:#fff; }
  .soft { background:transparent; color:var(--muted); text-decoration:underline; padding:8px; margin-top:6px; font-weight:400; }
  button:focus-visible, a:focus-visible { outline:3px solid #2B6CB0; outline-offset:2px; }
  button[disabled] { opacity:.6; cursor:default; }
  a.home { display:block; text-align:center; margin-top:14px; color:var(--orange); font-weight:700; text-decoration:none; }
  [hidden] { display:none !important; }
</style>
</head>
<body>
<main class="card">
  <div class="top"><img src="/icons/icon-192.png" alt=""><span>Muse English</span></div>
  <div class="in">
    <section id="ask">
      <h1>دیگه ایمیل آموزشی نفرستیم؟</h1>
      <p>یادآوری‌ها، گزارش هفتگی و خبرهای Muse English دیگه به ایمیلت نمی‌آد. هر وقت خواستی، از پروفایل اپ دوباره روشنش کن.</p>
      <button class="go" id="off">آره، دیگه نفرستید</button>
    </section>
    <section id="done" hidden>
      <h1>انجام شد ✓</h1>
      <p>دیگه ایمیل آموزشی برات نمی‌فرستیم.</p>
      <button class="soft" id="on">اشتباه زدم، دوباره بفرستید</button>
    </section>
    <section id="back" hidden>
      <h1>برگشتی 🧡</h1>
      <p>ایمیل‌ها دوباره برات می‌آد.</p>
    </section>
    <section id="bad" hidden>
      <h1>این لینک درست کار نمی‌کنه</h1>
      <p>از لینک پایین همون ایمیل استفاده کن، یا از پروفایل اپ ایمیل‌ها رو خاموش کن. اگه نشد، به <a href="mailto:info@museenglishapp.com" dir="ltr">info@museenglishapp.com</a> بنویس تا خاموشش کنیم.</p>
    </section>
    <p id="err" role="alert" hidden style="color:#B42318;margin:12px 0 0">الان نشد. چند لحظه بعد دوباره امتحان کن.</p>
    <a class="home" href="/">برگشت به Muse English</a>
  </div>
</main>
<script>
(function () {
  var t = new URLSearchParams(location.search).get('t') || '';
  var show = function (id) { ['ask', 'done', 'back', 'bad'].forEach(function (x) { document.getElementById(x).hidden = x !== id; }); };
  if (!/^[0-9a-f-]{36}\\.[A-Za-z0-9_-]{20,24}$/i.test(t)) { show('bad'); return; }
  function send(op, btn, next) {
    var err = document.getElementById('err');
    err.hidden = true; btn.disabled = true;
    fetch('/u', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: op, t: t }) })
      .then(function (r) {
        btn.disabled = false;
        if (r.status === 400) { show('bad'); return; }
        if (!r.ok) { err.hidden = false; return; }
        show(next);
      })
      .catch(function () { btn.disabled = false; err.hidden = false; });
  }
  document.getElementById('off').addEventListener('click', function () { send('off', this, 'done'); });
  document.getElementById('on').addEventListener('click', function () { send('on', this, 'back'); });
})();
</script>
</body>
</html>`;
