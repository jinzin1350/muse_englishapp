/* Shared Google Meet helper for the Teacher Class Marketplace (2026-12-19).
 * Used by functions/api/meet-booking.js and functions/api/meet-sync.js.
 * NOT a route (underscore prefix = module only).
 *
 * Design: ONE Google Workspace account (classes@museenglishapp.com,
 * Business Standard) is the organizer of every class meeting. A Google
 * Cloud service account impersonates it via domain-wide delegation and
 * calls the Google Meet REST API (meet.googleapis.com/v2):
 *   - spaces.create with artifactConfig auto-recording + auto-transcription
 *     switched ON, accessType OPEN so teacher + learner join as guests
 *     without knocking;
 *   - conferenceRecords / transcripts / recordings reads for the watcher.
 *
 * Cloudflare secrets (Pages project -> Settings -> Variables and Secrets):
 *   GOOGLE_MEET_SA_EMAIL      service account email (…@…iam.gserviceaccount.com)
 *   GOOGLE_MEET_SA_PRIVATE_KEY  the service account key's private_key (PEM)
 *   GOOGLE_MEET_ORGANIZER     classes@museenglishapp.com (impersonation target)
 *   SUPABASE_SERVICE_ROLE_KEY Supabase service role key (already used by the
 *                             Stripe webhook)
 *   MEET_INTERNAL_SECRET      shared secret for server-to-server callers
 *                             (Stripe webhook + the transcript watcher cron)
 *
 * Until the GOOGLE_MEET_* secrets exist, meetConfigured() is false and every
 * endpoint answers 503 — the app behaves exactly as before (dark launch).
 * Full setup steps: goals/.../files/google-meet-setup-steps-2026-12-19.md
 */

export const SB_URL = 'https://hxkxowjbnbfyqiifuydn.supabase.co';
const MEET_API = 'https://meet.googleapis.com/v2';
const GOOGLE_SCOPES =
  'https://www.googleapis.com/auth/meetings.space.created ' +
  'https://www.googleapis.com/auth/meetings.space.readonly';
const TRANSCRIPT_CHAR_CAP = 120000;

export function meetConfigured(env) {
  return !!(env && env.GOOGLE_MEET_SA_EMAIL && env.GOOGLE_MEET_SA_PRIVATE_KEY &&
    env.GOOGLE_MEET_ORGANIZER && env.SUPABASE_SERVICE_ROLE_KEY);
}

export function jsonReply(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

/* ---------------- Supabase (service role) ---------------- */

export function sbHeaders(env, extra) {
  const srk = env.SUPABASE_SERVICE_ROLE_KEY || '';
  return Object.assign({
    apikey: srk, Authorization: 'Bearer ' + srk, 'Content-Type': 'application/json',
  }, extra || {});
}

export async function sbGet(env, path) {
  const r = await fetch(SB_URL + '/rest/v1/' + path, { headers: sbHeaders(env) });
  if (!r.ok) {
    const t = await r.text().catch(function () { return ''; });
    const err = new Error('supabase_get_failed:' + r.status + ':' + t.slice(0, 200));
    err.status = r.status;
    throw err;
  }
  return r.json();
}

export async function sbPatch(env, table, filter, fields) {
  const r = await fetch(SB_URL + '/rest/v1/' + table + '?' + filter, {
    method: 'PATCH',
    headers: sbHeaders(env, { Prefer: 'return=minimal' }),
    body: JSON.stringify(fields),
  });
  if (!r.ok) {
    const t = await r.text().catch(function () { return ''; });
    const err = new Error('supabase_patch_failed:' + r.status + ':' + t.slice(0, 200));
    err.status = r.status;
    throw err;
  }
  return true;
}

export async function sbUpsert(env, table, row, onConflict) {
  const r = await fetch(SB_URL + '/rest/v1/' + table + '?on_conflict=' + onConflict, {
    method: 'POST',
    headers: sbHeaders(env, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(row),
  });
  if (!r.ok) {
    const t = await r.text().catch(function () { return ''; });
    const err = new Error('supabase_upsert_failed:' + r.status + ':' + t.slice(0, 200));
    err.status = r.status;
    throw err;
  }
  return true;
}

export async function sbGetBooking(env, bookingId) {
  const rows = await sbGet(env, 'bookings?id=eq.' + encodeURIComponent(bookingId) + '&select=*');
  return (rows && rows[0]) || null;
}

/* Verify a Supabase user JWT; returns {id, email} or null. */
export async function getUserFromJwt(env, jwt) {
  try {
    const r = await fetch(SB_URL + '/auth/v1/user', {
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY || '', Authorization: 'Bearer ' + jwt },
    });
    if (!r.ok) return null;
    const u = await r.json();
    return u && u.id ? { id: u.id, email: u.email || '' } : null;
  } catch (e) { return null; }
}

/* May this signed-in user manage the meeting for this booking?
   The learner, the booking's teacher, or an admin (DB is_admin()). */
export async function callerAllowed(env, jwt, user, booking) {
  if (!user || !booking) return false;
  if (user.id === booking.learner_id) return true;
  try {
    const t = await sbGet(env, 'teachers?user_id=eq.' + encodeURIComponent(user.id) +
      '&id=eq.' + encodeURIComponent(booking.teacher_id) + '&select=id');
    if (t && t.length) return true;
  } catch (e) {}
  try {
    const r = await fetch(SB_URL + '/rest/v1/rpc/is_admin', {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY || '',
        Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json',
      },
      body: '{}',
    });
    if (r.ok) { const v = await r.json(); if (v === true) return true; }
  } catch (e) {}
  return false;
}

/* ---------------- Google auth (service account + DWD) ---------------- */

function b64url(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  let s = '';
  bytes.forEach(function (b) { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToDer(pem) {
  const body = pem.replace(/-----BEGIN [^-]+-----/, '').replace(/-----END [^-]+-----/, '')
    .replace(/\\n/g, '').replace(/\s+/g, '');
  const bin = atob(body);
  const der = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) der[i] = bin.charCodeAt(i);
  return der;
}

let tokenCache = { token: '', exp: 0 };

export async function googleAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache.token && tokenCache.exp > now + 60) return tokenCache.token;
  const pem = String(env.GOOGLE_MEET_SA_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(pem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: env.GOOGLE_MEET_SA_EMAIL,
    sub: env.GOOGLE_MEET_ORGANIZER,
    aud: 'https://oauth2.googleapis.com/token',
    scope: GOOGLE_SCOPES,
    iat: now, exp: now + 3600,
  }));
  const signingInput = header + '.' + claims;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signingInput));
  const jwt = signingInput + '.' + b64url(sig);
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + jwt,
  });
  const d = await r.json().catch(function () { return {}; });
  if (!r.ok || !d.access_token) {
    throw new Error('google_token_failed:' + r.status + ':' + String(d.error || '').slice(0, 100));
  }
  tokenCache = { token: d.access_token, exp: now + (d.expires_in || 3600) };
  return tokenCache.token;
}

async function meetFetch(env, path, opts) {
  const token = await googleAccessToken(env);
  const r = await fetch(MEET_API + path, Object.assign({
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  }, opts || {}));
  const d = await r.json().catch(function () { return {}; });
  if (!r.ok) {
    const msg = (d && d.error && d.error.message) || '';
    const err = new Error('meet_api_failed:' + r.status + ':' + String(msg).slice(0, 200));
    err.status = r.status;
    throw err;
  }
  return d;
}

/* ---------------- Meet API ---------------- */

/* Create the class space: link works from creation; recording + transcript
   generation are switched ON in the space config so they start by
   themselves when the meeting runs (see the setup doc for the host-
   privilege caveat Google attaches to auto-generation). */
export async function meetCreateSpace(env) {
  const d = await meetFetch(env, '/spaces', {
    method: 'POST',
    body: JSON.stringify({
      config: {
        accessType: 'OPEN',
        entryPointAccess: 'ALL',
        artifactConfig: {
          recordingConfig: { autoRecordingGeneration: 'ON' },
          transcriptionConfig: { autoTranscriptionGeneration: 'ON' },
        },
      },
    }),
  });
  if (!d || !d.name || !d.meetingUri) throw new Error('meet_create_bad_response');
  return { name: d.name, meetingUri: d.meetingUri, meetingCode: d.meetingCode || '' };
}

/* End the space's live conference (used on cancellation). No active
   conference -> Google answers 400/404; that is fine, report false. */
export async function meetEndActiveConference(env, spaceName) {
  try {
    await meetFetch(env, '/' + spaceName + ':endActiveConference', { method: 'POST', body: '{}' });
    return true;
  } catch (e) { return false; }
}

/* Create the space for a booking and store the link on it. Idempotent. */
export async function ensureMeetForBooking(env, booking) {
  if (!booking) return { ok: false, reason: 'no_booking' };
  if (booking.meet_url) return { ok: true, existing: true, meet_url: booking.meet_url };
  if (booking.status !== 'booked') return { ok: false, reason: 'not_booked' };
  const space = await meetCreateSpace(env);
  await sbPatch(env, 'bookings', 'id=eq.' + encodeURIComponent(booking.id), {
    meet_url: space.meetingUri, meet_space: space.name, meet_status: 'created',
  });
  return { ok: true, meet_url: space.meetingUri, space: space.name };
}

function fmtClock(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return '[' + String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0') + ']';
}

/* Pull the finished transcript (+ recording link) for one booking's space
   into class_session_transcripts. Returns {landed} or {landed:false, reason}. */
export async function fetchTranscriptForBooking(env, booking) {
  const recs = await meetFetch(env, '/conferenceRecords?filter=' +
    encodeURIComponent('space.name = "' + booking.meet_space + '"') + '&pageSize=10');
  const ended = (recs.conferenceRecords || []).filter(function (r) { return r.endTime; })
    .sort(function (a, b) { return String(b.startTime).localeCompare(String(a.startTime)); });
  if (!ended.length) return { landed: false, reason: 'no_ended_conference' };
  const conf = ended[0];
  const confStart = new Date(conf.startTime).getTime();

  const trs = await meetFetch(env, '/' + conf.name + '/transcripts');
  const ready = (trs.transcripts || []).filter(function (t) { return t.state === 'FILE_GENERATED'; })
    .sort(function (a, b) { return String(a.startTime).localeCompare(String(b.startTime)); });
  if (!ready.length) return { landed: false, reason: 'transcript_pending' };

  /* Participant display names (best effort). */
  const names = {};
  try {
    const ps = await meetFetch(env, '/' + conf.name + '/participants?pageSize=100');
    (ps.participants || []).forEach(function (p) {
      const u = p.signedinUser || p.anonymousUser || p.phoneUser || {};
      if (p.name && u.displayName) names[p.name] = u.displayName;
    });
  } catch (e) {}

  let text = '';
  let language = '';
  for (const tr of ready) {
    let pageToken = '';
    do {
      const page = await meetFetch(env, '/' + tr.name + '/entries?pageSize=100' +
        (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''));
      (page.transcriptEntries || []).forEach(function (en) {
        if (!en.text) return;
        if (!language && en.languageCode) language = en.languageCode;
        const who = names[en.participant] || 'Participant';
        const off = en.startTime ? fmtClock(new Date(en.startTime).getTime() - confStart) : '';
        text += (off ? off + ' ' : '') + who + ': ' + en.text + '\n';
      });
      pageToken = page.nextPageToken || '';
    } while (pageToken && text.length < TRANSCRIPT_CHAR_CAP);
    if (text.length >= TRANSCRIPT_CHAR_CAP) break;
  }
  if (!text.trim()) return { landed: false, reason: 'transcript_empty' };
  if (text.length > TRANSCRIPT_CHAR_CAP) text = text.slice(0, TRANSCRIPT_CHAR_CAP) + '\n[…]';

  let recordingUrl = null, recordingFileId = null;
  try {
    const rcs = await meetFetch(env, '/' + conf.name + '/recordings');
    const rec = (rcs.recordings || []).filter(function (x) { return x.state === 'FILE_GENERATED'; })[0];
    if (rec && rec.driveDestination) {
      recordingUrl = rec.driveDestination.exportUri || null;
      recordingFileId = rec.driveDestination.file || null;
    }
  } catch (e) {}

  await sbUpsert(env, 'class_session_transcripts', {
    booking_id: booking.id,
    conference_name: conf.name,
    recording_url: recordingUrl,
    recording_file_id: recordingFileId,
    transcript: text,
    language: language || null,
    fetched_at: new Date().toISOString(),
  }, 'booking_id');
  await sbPatch(env, 'bookings', 'id=eq.' + encodeURIComponent(booking.id), { meet_status: 'transcribed' });
  return { landed: true, chars: text.length, recording: !!recordingUrl };
}
