/* Cloudflare Pages Function: Stripe Checkout for Muse English paid classes
 * (Teacher Class Marketplace, Phase 1 — 2026-12-11). Mirrors
 * stripe-checkout.js (VIP), but for a one-time class order:
 *
 *   POST /api/stripe-class-checkout   Authorization: Bearer <Supabase token>
 *     body: { "order_id": "<uuid>" [, "return_to": "book"] }
 *     -> { url }  a Stripe-hosted Checkout session (payment mode)
 *     "return_to": "book" (the /book/ web booking page, 2026-12-24) sends
 *     Stripe's success/cancel URLs back to /book/ instead of the app;
 *     absent or anything else keeps the original app URLs exactly.
 *     -> 503 { error: "not_configured" } until STRIPE_SECRET_KEY exists
 *     -> 400 { error: "iran_region" } for Iran-phone profiles (they pay in
 *        Toman via Support — region from the profile phone, never IP)
 *     -> 404 { error: "order" } when the order is not the caller's / not a
 *        pending CAD Stripe order
 *     -> { url, free: true } when the pending order's amount is 0 (a 100%
 *        discount code): there is nothing to charge, so instead of a
 *        Stripe session the order is activated exactly like the webhook
 *        activates a paid one (order -> paid, its bookings -> booked,
 *        Meet ensured) and url is the caller's normal success URL. This
 *        applies to manual/Toman orders too — a free order never needs a
 *        payment step. Orders with amount > 0 are completely unaffected.
 *
 * The order row (class_orders) is created by the app first, with the price
 * snapshot from CLASS_PRICES in src/app/28-teachers.js; the amount charged
 * here is read back from that row, never from the request body.
 * Activation happens in stripe-webhook.js (checkout.session.completed with
 * metadata.kind = "class_order"): order -> paid, its bookings -> booked.
 * A created session is not a payment.
 *
 * Cloudflare settings: same STRIPE_SECRET_KEY secret as the VIP checkout.
 */

const SB_URL = 'https://hxkxowjbnbfyqiifuydn.supabase.co';
// Public anon key (the same one the app ships); the learner's own token decides what it can do.
const SB_ANON_FALLBACK = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh4a3hvd2pibmJmeXFpaWZ1eWRuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA3NDM5MzQsImV4cCI6MjEwNjMxOTkzNH0.M0fviKDLncJomoldPABR5BDhQjLIdM8WowfoT-FA8ik';

const PRODUCT_NAMES = {
  trial: 'Muse English — Trial class (15 min)',
  single: 'Muse English — Private class (50 min)',
  pack4: 'Muse English — Pack of 4 private classes',
  pack8: 'Muse English — Pack of 8 private classes',
  group_single: 'Muse English — Group class seat (1 session, 60 min)',
  group_pack4: 'Muse English — Group class seat (pack of 4 sessions)',
  group_pack8: 'Muse English — Group class seat (pack of 8 sessions)',
};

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

  const auth = req.headers.get('Authorization') || '';
  const token = auth.indexOf('Bearer ') === 0 ? auth.slice(7) : '';
  if (!token) return json({ error: 'auth' }, 401);
  const anon = env.SUPABASE_ANON_KEY || SB_ANON_FALLBACK;
  const sbHeaders = { apikey: anon, Authorization: 'Bearer ' + token };

  const uRes = await fetch(SB_URL + '/auth/v1/user', { headers: sbHeaders });
  if (!uRes.ok) return json({ error: 'auth' }, 401);
  const user = await uRes.json();

  let body = {};
  try { body = await req.json(); } catch (e) {}
  const orderId = String((body && body.order_id) || '');
  if (!/^[0-9a-fA-F-]{36}$/.test(orderId)) return json({ error: 'order' }, 404);

  /* RLS scopes this read to the caller's own orders. */
  const oRes = await fetch(SB_URL + '/rest/v1/class_orders?id=eq.' + orderId +
    '&select=id,learner_id,product,amount,currency,method,status', { headers: sbHeaders });
  if (!oRes.ok) return json({ error: 'order' }, 500);
  const orows = await oRes.json();
  const order = orows && orows[0];
  if (!order || order.learner_id !== user.id || order.status !== 'pending') {
    return json({ error: 'order' }, 404);
  }

  /* Zero-total order (100% discount code): activate it as a free order
     instead of opening a CA$0 Stripe session, which Stripe rejects. */
  if (!(Number(order.amount) > 0)) {
    return await activateFreeOrder(context, order, user, body);
  }

  if (order.currency !== 'CAD' || order.method !== 'stripe') {
    return json({ error: 'order' }, 404);
  }

  const pRes = await fetch(SB_URL + '/rest/v1/profiles?id=eq.' + user.id + '&select=phone', { headers: sbHeaders });
  if (!pRes.ok) return json({ error: 'profile' }, 500);
  const prows = await pRes.json();
  const prof = prows && prows[0];
  if (prof && isIranPhone(prof.phone)) return json({ error: 'iran_region' }, 400);

  const form = new URLSearchParams();
  form.set('mode', 'payment');
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', 'cad');
  form.set('line_items[0][price_data][unit_amount]', String(order.amount));
  form.set('line_items[0][price_data][product_data][name]', PRODUCT_NAMES[order.product] || 'Muse English — Private class');
  /* Same tax posture as the VIP checkout: exclusive tax via Stripe Tax,
     calculated only where an active registration exists (currently none). */
  form.set('automatic_tax[enabled]', 'true');
  form.set('client_reference_id', order.id);
  form.set('metadata[kind]', 'class_order');
  form.set('metadata[order_id]', order.id);
  form.set('metadata[user_id]', user.id);
  form.set('payment_intent_data[metadata][kind]', 'class_order');
  form.set('payment_intent_data[metadata][order_id]', order.id);
  if (user.email) form.set('customer_email', user.email);
  if (body && body.return_to === 'book') {
    /* Web booking (/book/): return to the page that created the order. */
    form.set('success_url', 'https://museenglishapp.com/book/?paid=1&order_id=' + order.id);
    form.set('cancel_url', 'https://museenglishapp.com/book/?cancelled=1&order_id=' + order.id);
  } else {
    form.set('success_url', 'https://museenglishapp.com/#/my-classes');
    form.set('cancel_url', 'https://museenglishapp.com/#/teachers');
  }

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

/* Zero-total orders: flip the order to paid and its held bookings to
   booked with the service role — the exact writes stripe-webhook.js does
   on checkout.session.completed — then answer with the caller's normal
   success URL so the client lands where a paid checkout would land. */
async function activateFreeOrder(context, order, user, body) {
  const env = context.env;
  const srk = env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!srk) return json({ error: 'not_configured' }, 503);
  const sbHeaders = {
    apikey: srk, Authorization: 'Bearer ' + srk,
    'Content-Type': 'application/json', Prefer: 'return=minimal',
  };
  async function patchTable(table, filter, fields) {
    const r = await fetch(SB_URL + '/rest/v1/' + table + '?' + filter, {
      method: 'PATCH', headers: sbHeaders, body: JSON.stringify(fields),
    });
    return r.ok;
  }
  const ok1 = await patchTable('class_orders', 'id=eq.' + order.id + '&status=eq.pending', {
    status: 'paid', paid_at: new Date().toISOString(),
  });
  const ok2 = await patchTable('bookings', 'order_id=eq.' + order.id + '&status=eq.pending_payment', {
    status: 'booked',
  });
  if (!ok1 || !ok2) return json({ error: 'db_update_failed' }, 500);
  /* Google Meet: same best-effort ensure as the webhook — a Meet failure
     must never fail the activation; /api/meet-sync also backfills. */
  try {
    const internal = env.MEET_INTERNAL_SECRET || '';
    if (internal) {
      const br = await fetch(SB_URL + '/rest/v1/bookings?order_id=eq.' + order.id +
        '&status=eq.booked&select=id', { headers: sbHeaders });
      if (br.ok) {
        const rows = await br.json();
        const origin = new URL(context.request.url).origin;
        for (const row of rows) {
          await fetch(origin + '/api/meet-booking', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Meet-Internal': internal },
            body: JSON.stringify({ booking_id: row.id, action: 'ensure' }),
          }).catch(function () {});
        }
      }
    }
  } catch (e) {}
  const url = (body && body.return_to === 'book')
    ? 'https://museenglishapp.com/book/?paid=1&order_id=' + order.id
    : 'https://museenglishapp.com/#/my-classes';
  return json({ url: url, free: true });
}
