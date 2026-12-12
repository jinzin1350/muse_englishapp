// Push receipts (2026-12-12). The push worker (/push/sw.js) posts {id, ev} here when a
// notification arrives on the device (ev 'd') and when it is tapped (ev 'click').
// Same origin as the app, so it works where *.supabase.co is blocked; Cloudflare adds the
// country the device was in, which is how the admin page shows delivery inside Iran.
// Writes only through the push_ack RPC (anon role, updates one push_log row by its random id).

const SB_URL = 'https://hxkxowjbnbfyqiifuydn.supabase.co';
const SB_ANON_FALLBACK = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh4a3hvd2pibmJmeXFpaWZ1eWRuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA3NDM5MzQsImV4cCI6MjEwNjMxOTkzNH0.M0fviKDLncJomoldPABR5BDhQjLIdM8WowfoT-FA8ik';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function onRequestPost(context) {
  const { request, env } = context;
  let body = {};
  try { body = await request.json(); } catch (e) { return new Response(null, { status: 400 }); }
  const id = String(body.id || '');
  const ev = body.ev === 'click' ? 'click' : 'd';
  if (!UUID.test(id)) return new Response(null, { status: 400 });
  const country = (request.cf && request.cf.country) || request.headers.get('cf-ipcountry') || null;
  const url = env.SUPABASE_URL || SB_URL;
  const anon = env.SUPABASE_ANON_KEY || SB_ANON_FALLBACK;
  try {
    await fetch(url + '/rest/v1/rpc/push_ack', {
      method: 'POST',
      headers: { 'apikey': anon, 'Authorization': 'Bearer ' + anon, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_id: id, p_ev: ev, p_country: country }),
    });
  } catch (e) { /* a lost receipt only lowers the count */ }
  return new Response(null, { status: 204 });
}

export async function onRequest() {
  return new Response(null, { status: 405 });
}
