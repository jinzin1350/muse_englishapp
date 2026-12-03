/* TEMPORARY diagnostic (Muse, 2026-12-03): why does stripe-checkout 502?
 * Does a bare fetch to Stripe with the configured key and returns what
 * Stripe says. No secrets in the output. DELETE after diagnosis. */
export async function onRequestGet(context) {
  const env = context.env;
  const key = env.STRIPE_SECRET_KEY || '';
  const priceId = env.STRIPE_PRICE_ID || '';
  const out = {
    key_prefix: key ? key.slice(0, 8) : '(missing)',
    key_len: key.length,
    price_id: priceId || '(missing)',
  };
  try {
    const form = new URLSearchParams();
    form.set('mode', 'subscription');
    form.set('line_items[0][price]', priceId);
    form.set('line_items[0][quantity]', '1');
    form.set('success_url', 'https://museenglishapp.com/#/vip');
    form.set('cancel_url', 'https://museenglishapp.com/#/vip');
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    out.stripe_status = r.status;
    out.stripe_body = (await r.text()).slice(0, 300);
  } catch (e) {
    out.fetch_error = String((e && e.message) || e);
  }
  return new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json' } });
}
