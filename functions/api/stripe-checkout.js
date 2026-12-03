/* Cloudflare Pages Function: Stripe Checkout for Muse VIP (CA$6.99/mo + tax).
 * Muse (Sagtole), 2026-12-03, on Alireza's order.
 *
 *   POST /api/stripe-checkout   Authorization: Bearer <Supabase access token>
 *     -> { url }  a Stripe-hosted Checkout session (subscription mode)
 *     -> 503 { error: "not_configured" } until the secrets below exist
 *     -> 400 { error: "iran_region" } for Iran-phone profiles (they pay via
 *        the Iran rail, never Stripe — region comes from the profile phone,
 *        never IP, same rule as the VIP page)
 *     -> 409 { error: "already_vip" }
 *
 * Cloudflare settings (Pages project -> Settings -> Variables and Secrets, Production):
 *   STRIPE_SECRET_KEY   (encrypted secret)  sk_test_… in the sandbox, sk_live_… live
 *   STRIPE_PRICE_ID     optional override; test mode falls back to the sandbox price
 *
 * Activation itself happens in stripe-webhook.js (checkout.session.completed),
 * never here — a created session is not a payment.
 */

const SB_URL = 'https://hxkxowjbnbfyqiifuydn.supabase.co';
// Public anon key (the same one the app ships); the learner's own token decides what it can do.
const SB_ANON_FALLBACK = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh4a3hvd2pibmJmeXFpaWZ1eWRuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA3NDM5MzQsImV4cCI6MjEwNjMxOTkzNH0.M0fviKDLncJomoldPABR5BDhQjLIdM8WowfoT-FA8ik';
// Sandbox (test mode) price for "Muse VIP" $6.99/mo, created 2026-12-03.
const TEST_PRICE_ID = 'price_1Uic1KDFf8Qi1UIeqIF1b1FB';

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

/* Same rule as vipIsIranPhone() on the VIP page: +98 / 0098 / 989… / 09… */
function isIranPhone(phone) {
  if (!phone) return false;
  var p = String(phone)
    .replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); })
    .replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); })
    .replace(/[\s\-()]/g, '');
  if (p.indexOf('+98') === 0 || p.indexOf('0098') === 0) return true;
  if (/^09\d{9}$/.test(p)) return true;
  if (/^989\d{9}$/.test(p)) return true;
  return false;
}

export async function onRequestPost(context) {
  try {
    return await handleCheckout(context);
  } catch (e) {
    return json({ error: 'exception', detail: String((e && e.message) || e) }, 500);
  }
}

async function handleCheckout(context) {
  const env = context.env;
  const req = context.request;
  const key = env.STRIPE_SECRET_KEY || '';
  if (!key) return json({ error: 'not_configured' }, 503);
  const priceId = env.STRIPE_PRICE_ID || (key.indexOf('sk_test') === 0 ? TEST_PRICE_ID : '');
  if (!priceId) return json({ error: 'not_configured' }, 503);

  const auth = req.headers.get('Authorization') || '';
  const token = auth.indexOf('Bearer ') === 0 ? auth.slice(7) : '';
  if (!token) return json({ error: 'auth' }, 401);
  const anon = env.SUPABASE_ANON_KEY || SB_ANON_FALLBACK;
  const sbHeaders = { apikey: anon, Authorization: 'Bearer ' + token };

  const uRes = await fetch(SB_URL + '/auth/v1/user', { headers: sbHeaders });
  if (!uRes.ok) return json({ error: 'auth' }, 401);
  const user = await uRes.json();

  const pRes = await fetch(SB_URL + '/rest/v1/profiles?id=eq.' + user.id + '&select=phone,is_vip', { headers: sbHeaders });
  if (!pRes.ok) return json({ error: 'profile' }, 500);
  const rows = await pRes.json();
  const prof = rows && rows[0];
  if (!prof) return json({ error: 'profile' }, 500);
  if (prof.is_vip) return json({ error: 'already_vip' }, 409);
  if (isIranPhone(prof.phone)) return json({ error: 'iran_region' }, 400);

  const form = new URLSearchParams();
  form.set('mode', 'subscription');
  form.set('line_items[0][price]', priceId);
  form.set('line_items[0][quantity]', '1');
  /* Tax (Alireza's order 2026-12-03): added ON TOP at checkout — the price
     is tax_behavior=exclusive and the product carries the SaaS tax code
     (txcd_10103001). Stripe Tax calculates from the customer's address,
     but only where an active tax registration exists; the head-office +
     Canada GST/HST registration are his Dashboard -> Tax steps. Until
     then sessions still succeed, with zero tax calculated. */
  form.set('automatic_tax[enabled]', 'true');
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
  const session = await sRes.json();
  if (!sRes.ok || !session.url) {
    const err = (session && session.error) || {};
    return json({ error: 'stripe', detail: err.code || 'unknown', message: err.message || '' }, 500);
  }
  return json({ url: session.url });
}
