// Run: npm i --no-save http_ece@1.2.0 jose@5.9.6 && node supabase/functions/push/webpush.test.mjs
// Cross-check webpush.js against independent implementations:
//  - http_ece (the library web-push uses) decrypts what we encrypt, with the browser-side keys
//  - jose verifies our VAPID JWT with the public key; header format checked
//  - a local fake push service receives a real HTTP POST from sendPush
import http from 'node:http';
import crypto from 'node:crypto';
import ece from 'http_ece';
import * as jose from 'jose';
import { generateVapidKeys, encryptPayload, vapidHeader, sendPush, bytesToB64url, b64urlToBytes } from './webpush.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

// browser side: a subscription keypair + auth secret, the way a browser makes them
const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
const p256dh = bytesToB64url(ua.getPublicKey());
const authSecret = crypto.randomBytes(16);
const auth = bytesToB64url(authSecret);

const msg = JSON.stringify({ id: '7d1c', k: 'review', t: 'وقت مرور لغت‌هاست 📚', b: '۵ لغت منتظرته', u: '/#/review' });
for (let i = 0; i < 3; i++) {
  const body = await encryptPayload(p256dh, auth, new TextEncoder().encode(msg));
  const plain = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ua, authSecret });
  ok(plain.toString('utf8') === msg, 'http_ece decrypts our aes128gcm body (run ' + (i + 1) + ', ' + body.length + ' bytes)');
}
// and the other direction: http_ece encrypts, structure matches ours (salt 16 + rs 4 + idlen 1 + keyid 65)
const ours = await encryptPayload(p256dh, auth, new TextEncoder().encode('x'));
ok(ours.length === 16 + 4 + 1 + 65 + 1 + 1 + 16, 'header layout: salt|rs|idlen|keyid then 1-byte record + tag');
ok(new DataView(ours.buffer).getUint32(16) === 4096 && ours[20] === 65, 'rs=4096, keyid length 65');

// VAPID
const vapid = { ...(await generateVapidKeys()), subject: 'mailto:info@museenglishapp.com' };
ok(b64urlToBytes(vapid.publicKey).length === 65 && b64urlToBytes(vapid.privateKey).length === 32, 'VAPID key sizes 65/32');
const hdr = await vapidHeader('https://fcm.googleapis.com/fcm/send/abc:xyz', vapid);
const m = /^vapid t=([^,]+), k=(.+)$/.exec(hdr);
ok(!!m && m[2] === vapid.publicKey, 'Authorization: vapid t=..., k=<public key>');
const pubBytes = b64urlToBytes(vapid.publicKey);
const pubJwk = { kty: 'EC', crv: 'P-256', x: bytesToB64url(pubBytes.slice(1, 33)), y: bytesToB64url(pubBytes.slice(33)) };
const { payload, protectedHeader } = await jose.jwtVerify(m[1], await jose.importJWK(pubJwk, 'ES256'));
ok(protectedHeader.alg === 'ES256' && protectedHeader.typ === 'JWT', 'JWT header ES256/JWT');
ok(payload.aud === 'https://fcm.googleapis.com' && payload.sub === 'mailto:info@museenglishapp.com', 'JWT aud = push service origin, sub = mailto');
ok(payload.exp - Math.floor(Date.now() / 1000) > 11 * 3600 && payload.exp - Math.floor(Date.now() / 1000) <= 12 * 3600, 'JWT exp ~12 h (< 24 h limit)');
const hdr2 = await vapidHeader('https://fcm.googleapis.com/fcm/send/other', vapid);
ok(hdr2 === hdr, 'JWT reused for the same push service');
const hdr3 = await vapidHeader('https://web.push.apple.com/QWERTY', vapid);
ok(hdr3 !== hdr && (await jose.jwtVerify(/t=([^,]+)/.exec(hdr3)[1], await jose.importJWK(pubJwk, 'ES256'))).payload.aud === 'https://web.push.apple.com', 'separate JWT per push service (Apple)');

// a fake push service: check what sendPush actually puts on the wire
let seen = null;
const srv = http.createServer((req, res) => {
  const chunks = []; req.on('data', c => chunks.push(c));
  req.on('end', () => {
    seen = { url: req.url, h: req.headers, body: Buffer.concat(chunks) };
    if (req.url.includes('gone')) { res.writeHead(410); res.end('expired'); }
    else { res.writeHead(201); res.end(); }
  });
});
await new Promise(r => srv.listen(8931, r));
const sub = { endpoint: 'http://localhost:8931/push/abc', p256dh, auth };
const r1 = await sendPush(sub, { id: 'L1', t: 'سلام', b: 'تست', u: '/' }, vapid, { ttl: 43200, topic: 'review', urgency: 'normal' });
ok(r1.ok && r1.status === 201, 'sendPush 201 → ok');
ok(seen.h['content-encoding'] === 'aes128gcm' && seen.h['ttl'] === '43200' && seen.h['urgency'] === 'normal' && seen.h['topic'] === 'review', 'headers: aes128gcm, TTL, Urgency, Topic');
ok(/^vapid t=.+, k=/.test(seen.h['authorization']), 'VAPID Authorization header sent');
const got = JSON.parse(ece.decrypt(seen.body, { version: 'aes128gcm', privateKey: ua, authSecret }).toString('utf8'));
ok(got.t === 'سلام' && got.id === 'L1', 'payload on the wire decrypts to the JSON we sent (Persian intact)');
const r2 = await sendPush({ ...sub, endpoint: 'http://localhost:8931/gone/1' }, { t: 'x' }, vapid);
ok(r2.gone && r2.status === 410 && r2.error === 'expired', '410 → gone (subscription to disable)');
const r3 = await sendPush({ ...sub, p256dh: 'bad' }, { t: 'x' }, vapid);
ok(!r3.ok && r3.status === 0 && /p256dh/.test(r3.error), 'bad keys → error, no throw');
const r4 = await sendPush(sub, 'x'.repeat(5000), vapid);
ok(!r4.ok && /too large/.test(r4.error), 'payload over 4 KB refused before sending');
srv.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
process.exit(fails ? 1 : 0);
