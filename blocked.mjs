// Kheti Nova: हटाए गए सदस्यों की सूची (Netlify Database में)
// पासवर्ड कहीं नहीं लिखना पड़ता: Netlify कनेक्शन अपने-आप देता है।
import { getDatabase } from '@netlify/database';
import { purgeCache } from '@netlify/functions';

const KN_PUB = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE6nZ3rEH2pWpSBrSwwefC0BoA/OzDHjyfW33jvWTPQQixAN7XZOIHG8ra/htkbEHy7Zz5SnufLQiTlQX9xhX8aQ=='; // सार्वजनिक key: सिर्फ़ एडमिन की मुहर जाँचती है
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,PUT,OPTIONS', 'access-control-allow-headers': 'content-type' };
const reply = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...cors, ...extra } });
const bytes = t => Uint8Array.from(Buffer.from(t, 'base64url'));

async function read(text) {
  try {
    const [body, sig] = String(text).split('.');
    const key = await crypto.subtle.importKey('spki', bytes(KN_PUB), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes(sig), new TextEncoder().encode('block.' + body))) return null;
    return JSON.parse(Buffer.from(body, 'base64url').toString());
  } catch (e) { return null; }
}

export default async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'GET' && req.method !== 'PUT') return reply({ error: 'method' }, 405);
  try {
    const db = getDatabase();
    const rows = await db.sql`SELECT value FROM kn_store WHERE key = 'blocked'`;
    const old = rows[0]?.value ?? null;
    // CDN में रखी जाती है, ताकि हर विज़िटर पर डेटाबेस न जगे (Netlify credits बचते हैं)
    if (req.method === 'GET') return reply(old, 200, { 'cache-control': 'public, max-age=0, must-revalidate', 'netlify-cdn-cache-control': 'public, durable, max-age=86400', 'netlify-cache-tag': 'blocked' });
    const text = await req.json().catch(() => null);
    if (typeof text !== 'string' || text.length > 100000) return reply({ error: 'bad' }, 400);
    const next = await read(text);
    if (!next) return reply({ error: 'signature' }, 403);
    const prev = old && await read(old);
    if (prev && prev.t >= next.t) return reply({ error: 'old' }, 409);
    await db.sql`INSERT INTO kn_store (key, value) VALUES ('blocked', ${text}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
    await purgeCache({ tags: ['blocked'] });
    return reply({ ok: true });
  } catch (e) {
    console.error(e);
    return reply({ error: 'database' }, 500);
  }
};

export const config = { path: '/api/blocked.json' };
