// Web Push sender with no dependencies: WebCrypto only, so the same file runs in the Supabase
// edge runtime (Deno), Cloudflare Workers and Node 20+.
//   RFC 8291  Message Encryption for Web Push (aes128gcm)
//   RFC 8292  VAPID (ES256 JWT in the Authorization header)
// Muse English push system, 2026-12-12.

const te = new TextEncoder();

export function b64urlToBytes(s) {
  s = String(s).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64url(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concat(...parts) {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

/* VAPID keys: { publicKey: base64url(65-byte uncompressed point), privateKey: base64url(32-byte d) } */
export async function generateVapidKeys() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  return { publicKey: bytesToB64url(pub), privateKey: jwk.d };
}

async function vapidSigningKey(publicKey, privateKey) {
  const pub = b64urlToBytes(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID public key must be a 65-byte uncompressed P-256 point');
  const jwk = { kty: 'EC', crv: 'P-256', x: bytesToB64url(pub.slice(1, 33)), y: bytesToB64url(pub.slice(33, 65)), d: privateKey, ext: true };
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

/* One JWT per push-service origin is enough for a whole run (it is valid for 12 h). */
export async function vapidHeader(endpoint, vapid) {
  const aud = new URL(endpoint).origin;
  vapid._cache = vapid._cache || {};
  const hit = vapid._cache[aud];
  const now = Math.floor(Date.now() / 1000);
  if (hit && hit.exp - now > 3600) return hit.header;
  if (!vapid._key) vapid._key = await vapidSigningKey(vapid.publicKey, vapid.privateKey);
  const exp = now + 12 * 3600;
  const head = bytesToB64url(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = bytesToB64url(te.encode(JSON.stringify({ aud, exp, sub: vapid.subject })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, vapid._key, te.encode(head + '.' + body)));
  const header = 'vapid t=' + head + '.' + body + '.' + bytesToB64url(sig) + ', k=' + vapid.publicKey;
  vapid._cache[aud] = { exp, header };
  return header;
}

/* RFC 8291: encrypt `plaintext` (Uint8Array) for one subscription. Returns the full aes128gcm body. */
export async function encryptPayload(p256dh, auth, plaintext) {
  const uaPublic = b64urlToBytes(p256dh);
  const authSecret = b64urlToBytes(auth);
  if (uaPublic.length !== 65) throw new Error('bad p256dh');
  if (authSecret.length < 16) throw new Error('bad auth');

  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));

  // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" || 0x00 || ua_public || as_public, 32)
  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = concat(te.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hmac(prkKey, concat(keyInfo, new Uint8Array([1])));

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(te.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(te.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);

  const record = concat(plaintext, new Uint8Array([2]));   // 0x02 = last (and only) record, no padding
  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, record));

  const rs = 4096;
  if (record.length + 16 > rs) throw new Error('payload too large');
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, rs, false);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, cipher);
}

/* Send one push. sub = { endpoint, p256dh, auth }; payload = object (JSON-encoded) or string.
   opts: { ttl, urgency, topic }. Resolves { status, ok, gone, error } and never throws. */
export async function sendPush(sub, payload, vapid, opts = {}) {
  try {
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const body = await encryptPayload(sub.p256dh, sub.auth, te.encode(text));
    const headers = {
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
      'TTL': String(opts.ttl != null ? opts.ttl : 43200),
      'Urgency': opts.urgency || 'normal',
      'Authorization': await vapidHeader(sub.endpoint, vapid),
    };
    if (opts.topic) headers['Topic'] = String(opts.topic).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
    const res = await fetch(sub.endpoint, { method: 'POST', headers, body });
    let error = null;
    if (res.status >= 300) { try { error = (await res.text()).slice(0, 300); } catch (e) { error = null; } }
    else { try { await res.body?.cancel(); } catch (e) {} }
    return { status: res.status, ok: res.status >= 200 && res.status < 300, gone: res.status === 404 || res.status === 410, error };
  } catch (e) {
    return { status: 0, ok: false, gone: false, error: String((e && e.message) || e).slice(0, 300) };
  }
}
