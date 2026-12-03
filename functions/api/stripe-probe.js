/* TEMPORARY diagnostic #2 (Muse, 2026-12-03): full replica of the
 * stripe-checkout flow with stage markers, to find which step kills the
 * worker. DELETE after diagnosis. */
const SB_URL = 'https://hxkxowjbnbfyqiifuydn.supabase.co';
const SB_ANON_FALLBACK = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh4a3hvd2pibmJmeXFpaWZ1eWRuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA3NDM5MzQsImV4cCI6MjEwNjMxOTkzNH0.M0fviKDLncJomoldPABR5BDhQjLIdM8WowfoT-FA8ik';

export async function onRequestPost(context) {
  const env = context.env;
  const out = { stage: 'start' };
  try {
    const key = env.STRIPE_SECRET_KEY || '';
    const priceId = env.STRIPE_PRICE_ID || '';
    const auth = context.request.headers.get('Authorization') || '';
    const token = auth.indexOf('Bearer ') === 0 ? auth.slice(7) : '';
    const sbHeaders = { apikey: SB_ANON_FALLBACK, Authorization: 'Bearer ' + token };
    out.stage = 'auth';
    const uRes = await fetch(SB_URL + '/auth/v1/user', { headers: sbHeaders });
    out.auth_status = uRes.status;
    const user = await uRes.json();
    out.user_id = user.id;
    out.stage = 'profile';
    const pRes = await fetch(SB_URL + '/rest/v1/profiles?id=eq.' + user.id + '&select=phone,is_vip', { headers: sbHeaders });
    out.profile_status = pRes.status;
    const rows = await pRes.json();
    out.phone = rows && rows[0] && rows[0].phone;
    out.stage = 'stripe';
    const form = new URLSearchParams();
    form.set('mode', 'subscription');
    form.set('line_items[0][price]', priceId);
    form.set('line_items[0][quantity]', '1');
    form.set('client_reference_id', user.id);
    form.set('metadata[user_id]', user.id);
    form.set('subscription_data[metadata][user_id]', user.id);
    if (user.email) form.set('customer_email', user.email);
    form.set('success_url', 'https://museenglishapp.com/#/vip');
    form.set('cancel_url', 'https://museenglishapp.com/#/vip');
    const sRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    out.stripe_status = sRes.status;
    const session = await sRes.json();
    if (!sRes.ok || !session.url) {
      const err = (session && session.error) || {};
      return new Response(JSON.stringify({ error: 'stripe', detail: err.code || 'unknown', message: err.message || '' }),
        { status: 502, headers: { 'Content-Type': 'application/json' } });
    }
    out.stage = 'done';
  } catch (e) {
    out.caught = String((e && e.message) || e);
  }
  return new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json' } });
}
