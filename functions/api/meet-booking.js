/* Cloudflare Pages Function: Google Meet link for one class booking.
 *
 *   POST /api/meet-booking   { booking_id, action: 'ensure' | 'cancel' }
 *
 * Callers:
 *   - the app (learner books with package credit; teacher/admin marks a
 *     manual order paid; learner cancels) with the user's Supabase JWT —
 *     the caller must be the booking's learner, its teacher, or an admin;
 *   - server callers (Stripe webhook) with the X-Meet-Internal header set
 *     to the MEET_INTERNAL_SECRET Cloudflare secret.
 *
 * 'ensure' creates the Meet space (auto-recording + auto-transcription ON)
 * and stores meet_url / meet_space / meet_status on the booking. Idempotent.
 * 'cancel' ends any live conference in the space and marks the booking's
 * meet_status 'cancelled' (the link stays on the row for the record).
 *
 * Dark until the GOOGLE_MEET_* secrets are set: answers 503
 * {error:'meet_not_configured'} and every caller treats that as a no-op.
 * See functions/_meet.js and google-meet-setup-steps-2026-12-19.md.
 */

import {
  meetConfigured, jsonReply, sbGetBooking, sbPatch,
  getUserFromJwt, callerAllowed, ensureMeetForBooking, meetEndActiveConference,
} from '../_meet.js';

export async function onRequestPost(context) {
  const env = context.env;
  const req = context.request;

  let body;
  try { body = await req.json(); } catch (e) { return jsonReply({ error: 'bad_json' }, 400); }
  const bookingId = String((body && body.booking_id) || '');
  const action = body && body.action === 'cancel' ? 'cancel' : 'ensure';
  if (!bookingId) return jsonReply({ error: 'booking_id_required' }, 400);
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return jsonReply({ error: 'not_configured' }, 503);

  const internal = !!(env.MEET_INTERNAL_SECRET &&
    req.headers.get('X-Meet-Internal') === env.MEET_INTERNAL_SECRET);

  let booking;
  try { booking = await sbGetBooking(env, bookingId); }
  catch (e) { return jsonReply({ error: 'db_failed' }, 500); }
  if (!booking) return jsonReply({ error: 'booking_not_found' }, 404);

  if (!internal) {
    const auth = req.headers.get('Authorization') || '';
    const jwt = auth.indexOf('Bearer ') === 0 ? auth.slice(7) : '';
    if (!jwt) return jsonReply({ error: 'unauthorized' }, 401);
    const user = await getUserFromJwt(env, jwt);
    if (!user) return jsonReply({ error: 'unauthorized' }, 401);
    const allowed = await callerAllowed(env, jwt, user, booking);
    if (!allowed) return jsonReply({ error: 'forbidden' }, 403);
  }

  if (!meetConfigured(env)) return jsonReply({ error: 'meet_not_configured' }, 503);

  try {
    if (action === 'cancel') {
      if (booking.meet_space) await meetEndActiveConference(env, booking.meet_space);
      if (booking.meet_space || booking.meet_url) {
        await sbPatch(env, 'bookings', 'id=eq.' + encodeURIComponent(bookingId), { meet_status: 'cancelled' });
      }
      return jsonReply({ ok: true, action: 'cancel' });
    }
    const out = await ensureMeetForBooking(env, booking);
    return jsonReply(Object.assign({ action: 'ensure' }, out), out.ok ? 200 : 409);
  } catch (e) {
    return jsonReply({ error: 'meet_failed', detail: String((e && e.message) || e).slice(0, 200) }, 502);
  }
}
