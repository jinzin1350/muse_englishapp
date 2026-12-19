/* Cloudflare Pages Function: Stripe webhook -> Muse VIP activation.
 * Muse (Sagtole), 2026-12-03, on Alireza's order.
 *
 *   POST /api/stripe-webhook   (called by Stripe only; signature-verified)
 *
 * Events handled:
 *   checkout.session.completed   -> is_vip = true  (+ store Stripe ids)
 *   checkout.session.completed (mode=payment, metadata.kind=class_order)
 *                                -> class_orders paid + its bookings booked
 *   invoice.paid                 -> is_vip = true  (renewals keep VIP on)
 *   customer.subscription.deleted-> is_vip = false
 *   customer.subscription.updated-> is_vip follows the subscription status
 *
 * Cloudflare settings (Pages project -> Settings -> Variables and Secrets, Production):
 *   STRIPE_WEBHOOK_SECRET     (encrypted secret)  whsec_… of THIS endpoint
 *   SUPABASE_SERVICE_ROLE_KEY (encrypted secret)  Supabase -> Project Settings -> API
 *
 * Needs profiles.stripe_customer_id + profiles.stripe_subscription_id
 * (stripe-vip-columns.sql, run by Alireza). All updates are idempotent —
 * Stripe retries webhooks, and setting the same values twice is harmless.
 */

const SB_URL = 'https://hxkxowjbnbfyqiifuydn.supabase.co';

function reply(text, status) {
  return new Response(text, { status: status || 200, headers: { 'Content-Type': 'application/json' } });
}

async function hmacHex(secret, data) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, enc.encode(data));
  return Array.from(new Uint8Array(sig)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verifySignature(secret, header, body) {
  if (!header) return false;
  let t = '', v1 = '';
  header.split(',').forEach(function (part) {
    const kv = part.split('=');
    if (kv[0] === 't') t = kv[1];
    if (kv[0] === 'v1') v1 = kv[1];
  });
  if (!t || !v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = await hmacHex(secret, t + '.' + body);
  return timingSafeEqual(expected, v1);
}

export async function onRequestPost(context) {
  const env = context.env;
  const whSecret = env.STRIPE_WEBHOOK_SECRET || '';
  const srk = env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!whSecret || !srk) return reply('{"error":"not_configured"}', 503);

  const body = await context.request.text();
  const ok = await verifySignature(whSecret, context.request.headers.get('Stripe-Signature'), body);
  if (!ok) return reply('{"error":"bad_signature"}', 400);

  let evt;
  try { evt = JSON.parse(body); } catch (e) { return reply('{"error":"bad_json"}', 400); }
  const obj = (evt && evt.data && evt.data.object) || {};

  const sbHeaders = {
    apikey: srk, Authorization: 'Bearer ' + srk,
    'Content-Type': 'application/json', Prefer: 'return=minimal',
  };
  async function patchProfile(filter, fields) {
    const r = await fetch(SB_URL + '/rest/v1/profiles?' + filter, {
      method: 'PATCH', headers: sbHeaders, body: JSON.stringify(fields),
    });
    return r.ok;
  }
  async function patchTable(table, filter, fields) {
    const r = await fetch(SB_URL + '/rest/v1/' + table + '?' + filter, {
      method: 'PATCH', headers: sbHeaders, body: JSON.stringify(fields),
    });
    return r.ok;
  }

  try {
    if (evt.type === 'checkout.session.completed' && obj.mode === 'payment' &&
        obj.metadata && obj.metadata.kind === 'class_order') {
      /* Paid class order (Teacher Class Marketplace, Phase 1): flip the
         order to paid and its held bookings to booked. Idempotent — the
         status filters make Stripe retries no-ops. */
      const oid = obj.metadata.order_id || obj.client_reference_id || '';
      if (oid) {
        const ok1 = await patchTable('class_orders', 'id=eq.' + oid + '&status=eq.pending', {
          status: 'paid', paid_at: new Date().toISOString(),
        });
        const ok2 = await patchTable('bookings', 'order_id=eq.' + oid + '&status=eq.pending_payment', {
          status: 'booked',
        });
        if (!ok1 || !ok2) return reply('{"error":"db_update_failed"}', 500);
        /* Google Meet (2026-12-19): create the meeting space for each
           booking that just became booked. Best-effort only — a Meet
           failure must never fail the Stripe webhook (Stripe would retry
           the whole event); /api/meet-sync also backfills missing links. */
        try {
          const internal = env.MEET_INTERNAL_SECRET || '';
          if (internal) {
            const br = await fetch(SB_URL + '/rest/v1/bookings?order_id=eq.' + oid +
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
      }
    } else if (evt.type === 'checkout.session.completed' && obj.mode === 'subscription') {
      const uid = obj.client_reference_id || (obj.metadata && obj.metadata.user_id) || '';
      if (uid) {
        const okp = await patchProfile('id=eq.' + uid, {
          is_vip: true,
          stripe_customer_id: obj.customer || null,
          stripe_subscription_id: obj.subscription || null,
        });
        /* 2026-12-16: a failed DB write must NOT answer 200 — the first real
           VIP payment (Alireza himself) was silently lost this way because
           the PATCH result was ignored. 500 makes Stripe retry and surfaces
           the failure in the dashboard. */
        if (!okp) return reply('{"error":"db_update_failed"}', 500);
      }
    } else if (evt.type === 'invoice.paid' && obj.subscription) {
      const okp = await patchProfile('stripe_subscription_id=eq.' + obj.subscription, { is_vip: true });
      if (!okp) return reply('{"error":"db_update_failed"}', 500);
    } else if (evt.type === 'customer.subscription.deleted') {
      const okp = await patchProfile('stripe_subscription_id=eq.' + obj.id, { is_vip: false });
      if (!okp) return reply('{"error":"db_update_failed"}', 500);
    } else if (evt.type === 'customer.subscription.updated') {
      const on = obj.status === 'active' || obj.status === 'trialing' || obj.status === 'past_due';
      const okp = await patchProfile('stripe_subscription_id=eq.' + obj.id, { is_vip: on });
      if (!okp) return reply('{"error":"db_update_failed"}', 500);
    }
  } catch (e) {
    return reply('{"error":"handler_failed"}', 500);
  }
  return reply('{"received":true}', 200);
}
