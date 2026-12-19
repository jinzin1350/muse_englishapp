/* Cloudflare Pages Function: Google Meet backfill + transcript fetcher.
 *
 *   POST /api/meet-sync   (header X-Meet-Internal: MEET_INTERNAL_SECRET)
 *
 * Called every ~30 min by ~/workspace/bin/meet-transcripts-watch.py. Two jobs:
 *   1) Backfill: bookings that are 'booked' but have no Meet space yet
 *      (a client/webhook hook was missed) get their space + link, as long
 *      as the class starts within the next 7 days (or started <2h ago).
 *   2) Transcripts: for API-created spaces whose class has ended, pull the
 *      finished transcript (+ recording link) from the Meet API into
 *      class_session_transcripts and mark the booking meet_status
 *      'transcribed'. Classes older than 3 days are not retried.
 *
 * Dark until configured: 503 {error:'meet_not_configured'} (the watcher
 * treats that as silence). If the SQL (google-meet-classes.sql) has not run
 * yet, answers 200 {skipped:'sql_not_run'} — also silence for the watcher.
 */

import {
  meetConfigured, jsonReply, sbGet, ensureMeetForBooking, fetchTranscriptForBooking,
} from '../_meet.js';

function isSqlMissing(e) {
  const m = String((e && e.message) || e);
  return m.indexOf('meet_space') >= 0 || m.indexOf('meet_status') >= 0 ||
    m.indexOf('class_session_transcripts') >= 0 || m.indexOf('PGRST204') >= 0 ||
    m.indexOf('PGRST205') >= 0;
}

export async function onRequestPost(context) {
  const env = context.env;
  if (!env.MEET_INTERNAL_SECRET ||
      context.request.headers.get('X-Meet-Internal') !== env.MEET_INTERNAL_SECRET) {
    return jsonReply({ error: 'unauthorized' }, 401);
  }
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return jsonReply({ error: 'not_configured' }, 503);
  if (!meetConfigured(env)) return jsonReply({ error: 'meet_not_configured' }, 503);

  const now = Date.now();
  const iso = function (ms) { return new Date(ms).toISOString(); };
  const out = { ok: true, ensured: 0, landed: 0, checked: 0, pending: 0, errors: [] };

  /* 1) Backfill missing spaces for confirmed bookings. */
  try {
    const rows = await sbGet(env, 'bookings?meet_space=is.null&meet_url=is.null&status=eq.booked' +
      '&starts_at=gte.' + encodeURIComponent(iso(now - 2 * 3600000)) +
      '&starts_at=lte.' + encodeURIComponent(iso(now + 7 * 86400000)) +
      '&select=*&order=starts_at.asc&limit=10');
    for (const b of rows || []) {
      try {
        const r = await ensureMeetForBooking(env, b);
        if (r.ok && !r.existing) out.ensured++;
      } catch (e) { out.errors.push('ensure:' + b.id + ':' + String((e && e.message) || e).slice(0, 120)); }
    }
  } catch (e) {
    if (isSqlMissing(e)) return jsonReply({ skipped: 'sql_not_run' });
    out.errors.push('backfill:' + String((e && e.message) || e).slice(0, 160));
  }

  /* 2) Fetch transcripts for ended classes. */
  try {
    const rows = await sbGet(env, 'bookings?meet_space=not.is.null&meet_status=eq.created' +
      '&starts_at=lte.' + encodeURIComponent(iso(now - 3600000)) +
      '&starts_at=gte.' + encodeURIComponent(iso(now - 3 * 86400000)) +
      '&select=*&order=starts_at.asc&limit=20');
    const candidates = (rows || []).filter(function (b) {
      const end = new Date(b.starts_at).getTime() + (b.duration_min || 50) * 60000;
      return end < now - 10 * 60000;
    }).slice(0, 5);
    for (const b of candidates) {
      out.checked++;
      try {
        const r = await fetchTranscriptForBooking(env, b);
        if (r.landed) out.landed++; else out.pending++;
      } catch (e) { out.errors.push('transcript:' + b.id + ':' + String((e && e.message) || e).slice(0, 120)); }
    }
  } catch (e) {
    if (isSqlMissing(e)) return jsonReply({ skipped: 'sql_not_run' });
    out.errors.push('transcripts:' + String((e && e.message) || e).slice(0, 160));
  }

  return jsonReply(out);
}
