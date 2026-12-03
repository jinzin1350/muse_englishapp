/* TEMPORARY diagnostic #4 (Muse, 2026-12-03): bisect the platform-502
 * trigger. ?mode=json200 | text502 | json502nomsg | json502msg
 * DELETE after diagnosis. */
export async function onRequestGet(context) {
  const env = context.env;
  const mode = new URL(context.request.url).searchParams.get('mode') || 'json200';
  const key = env.STRIPE_SECRET_KEY || '';
  const priceId = env.STRIPE_PRICE_ID || '';
  const form = new URLSearchParams();
  form.set('mode', 'subscription');
  form.set('line_items[0][price]', priceId);
  form.set('line_items[0][quantity]', '1');
  form.set('success_url', 'https://museenglishapp.com/#/vip');
  form.set('cancel_url', 'https://museenglishapp.com/#/vip');
  const sRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const J = function (obj, status) {
    return new Response(JSON.stringify(obj), { status: status, headers: { 'Content-Type': 'application/json' } });
  };
  if (mode === 'text502') {
    const t = await sRes.text();
    return J({ error: 'stripe', body: t.slice(0, 250) }, 502);
  }
  const session = await sRes.json();
  const err = (session && session.error) || {};
  if (mode === 'json200') return J({ detail: err.code || 'unknown', message: err.message || '' }, 200);
  if (mode === 'json502nomsg') return J({ error: 'stripe', detail: err.code || 'unknown' }, 502);
  return J({ error: 'stripe', detail: err.code || 'unknown', message: err.message || '' }, 502);
}
