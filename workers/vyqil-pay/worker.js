import { tfaRoute, checkProof } from './tfa.js';
// VyqilPay receipts, encrypted. Backend only: the app sends each payment receipt and payment request here instead of writing it to the database directly.
//
// What this worker does
//  - checks WHO is asking (Firebase sign-in token, Google's public keys) and WHAT they are saving (the sender must be the signed-in person,
//    the "from" username must be theirs, and the recipient's address must be one the recipient has registered);
//  - encrypts the private details of the record (usernames, wallet addresses, note, invoice) with AES-256-GCM before they are stored.
//    Each record gets its own key (HKDF from one master key, with a random salt), and the ciphertext is bound to the record's id and its two people,
//    so an encrypted box cannot be copied onto another record;
//  - stores amount, asset, network, status and time in the clear (so the app, the rules and the chain checks keep working);
//  - decrypts a record only for its sender or its recipient: it reads the record from the database AS the person asking, so the database rules decide.
//
// What this does NOT do: it does not hold money or keys (VyqilPay never does), and it does not protect against someone who has BOTH your database and
// this worker's master key. Keep PAY_MASTER_KEY only in Cloudflare (a secret), never in a file or a chat.
//
// Secrets (set in Cloudflare, never in this file):  PAY_MASTER_KEY = random 32 bytes, base64 (pay/keygen.html makes one privately in your browser).
// To rotate: set PAY_MASTER_KEY to the new key, change PAY_MASTER_KID to k2, put the old key in PAY_MASTER_KEY_PREV (and its name k1 in PAY_MASTER_KID_PREV).

const enc = new TextEncoder(), dec = new TextDecoder();
const FS = 'https://firestore.googleapis.com/v1/projects/';

// ---- the records this worker may write, and which fields are private ----
const COLS = {
  payments: {
    plain: ['id', 'fromUid', 'toUid', 'amount', 'asset', 'network', 'status', 'type', 'usdCents', 'priceUsd', 'businessPayment'],
    secret: ['fromUsername', 'toUsername', 'fromWallet', 'recipientAddress', 'note', 'invoice']
  },
  requests: {
    plain: ['fromUid', 'toUid', 'amount', 'usdCents', 'asset', 'network', 'status'],
    secret: ['fromUsername', 'toUsername', 'note']
  }
};

// ---- small helpers ----
function origins(env) { return String(env.ALLOWED_ORIGIN || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
function cors(env, origin) {
  const ok = origins(env).indexOf(origin) >= 0;
  return { 'Access-Control-Allow-Origin': ok ? origin : (origins(env)[0] || ''), 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Vq-2fa', 'Vary': 'Origin' };
}
const SAFE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
function reply(env, origin, obj, status) { return new Response(JSON.stringify(obj), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json' }, SAFE, cors(env, origin)) }); }
function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); }
function unb64(s) { const r = atob(s), o = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
function d64(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return unb64(s); }

// ---- encryption: AES-256-GCM, one key per record (HKDF from the master key + a random salt) ----
function masterFor(env, kid) {
  if (kid === (env.PAY_MASTER_KID || 'k1') && env.PAY_MASTER_KEY) return env.PAY_MASTER_KEY;
  if (env.PAY_MASTER_KEY_PREV && kid === (env.PAY_MASTER_KID_PREV || 'k0')) return env.PAY_MASTER_KEY_PREV;
  return null;
}
async function deriveKey(masterB64, salt, col, id) {
  let raw; try { raw = unb64(masterB64); } catch (e) { throw new Error('not-configured'); }
  if (raw.length !== 32) throw new Error('not-configured');
  const hk = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('vyqil-pay/v1/' + col + '/' + id) }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
function aad(col, id, fromUid, toUid) { return enc.encode('vyqil-pay|' + col + '|' + id + '|' + fromUid + '|' + toUid); }
async function seal(env, col, id, fromUid, toUid, obj) {
  const kid = env.PAY_MASTER_KID || 'k1', m = masterFor(env, kid); if (!m) throw new Error('not-configured');
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(m, salt, col, id);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(col, id, fromUid, toUid) }, key, enc.encode(JSON.stringify(obj)));
  return { v: 1, kid, salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}
async function open(env, col, id, fromUid, toUid, box) {
  if (!box || box.v !== 1) throw new Error('bad-box');
  const m = masterFor(env, box.kid); if (!m) throw new Error('not-configured');
  const key = await deriveKey(m, unb64(box.salt), col, id);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv), additionalData: aad(col, id, fromUid, toUid) }, key, unb64(box.ct));
  return JSON.parse(dec.decode(pt));
}

// ---- who is asking: the Firebase sign-in token (RS256, Google's public keys) ----
let jwks = null, jwksAt = 0;
async function keys() {
  if (jwks && Date.now() - jwksAt < 3600000) return jwks;
  const r = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com', { cf: { cacheTtl: 3600, cacheEverything: true } });
  if (!r.ok) throw new Error('keys');
  jwks = (await r.json()).keys || []; jwksAt = Date.now(); return jwks;
}
async function whoIs(req, env) {
  const t = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const p = t.split('.'); if (p.length !== 3) return null;
  let head, claims;
  try { head = JSON.parse(dec.decode(d64(p[0]))); claims = JSON.parse(dec.decode(d64(p[1]))); } catch (e) { return null; }
  if (head.alg !== 'RS256' || !head.kid) return null;
  const now = Math.floor(Date.now() / 1000), pid = env.FIREBASE_PROJECT_ID;
  if (claims.aud !== pid || claims.iss !== 'https://securetoken.google.com/' + pid || !claims.sub || claims.exp < now || claims.iat > now + 300) return null;
  const jwk = (await keys()).filter(function (k) { return k.kid === head.kid; })[0]; if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, d64(p[2]), enc.encode(p[0] + '.' + p[1]));
  return ok ? { uid: claims.sub, email: String(claims.email || '').toLowerCase(), verified: claims.email_verified === true, token: t } : null;
}

// ---- Firestore (REST), always AS the person asking, so the database rules apply to every read and write ----
function fv(v) {
  if (v.stringValue !== undefined) return v.stringValue; if (v.integerValue !== undefined) return Number(v.integerValue); if (v.doubleValue !== undefined) return v.doubleValue;
  if (v.booleanValue !== undefined) return v.booleanValue; if (v.timestampValue !== undefined) return v.timestampValue; if (v.nullValue !== undefined) return null;
  if (v.arrayValue) return (v.arrayValue.values || []).map(fv); if (v.mapValue) return fields(v.mapValue); return null;
}
function fields(j) { const o = {}; for (const k in (j.fields || {})) o[k] = fv(j.fields[k]); return o; }
function tv(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v }; if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  const m = {}; for (const k in v) m[k] = tv(v[k]); return { mapValue: { fields: m } };
}
async function fsDoc(env, path, token) {
  const r = await fetch(FS + env.FIREBASE_PROJECT_ID + '/databases/(default)/documents/' + path, { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) return null; return fields(await r.json());
}
async function fsCreate(env, token, path, data) {
  const f = {}; for (const k in data) f[k] = tv(data[k]);
  const name = 'projects/' + env.FIREBASE_PROJECT_ID + '/databases/(default)/documents/' + path;
  const r = await fetch(FS + env.FIREBASE_PROJECT_ID + '/databases/(default)/documents:commit', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{ update: { name, fields: f }, updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }], currentDocument: { exists: false } }] })
  });
  if (r.ok) return { ok: true };
  if (r.status === 409) return { ok: true, existed: true };
  return { ok: false, status: r.status };
}

// ---- checks on what is being saved ----
const SOL_SIG = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/, ETH_HASH = /^0x[0-9a-fA-F]{64}$/, SOL_ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, ETH_ADDR = /^0x[0-9a-fA-F]{40}$/, NAME = /^[a-z0-9_]{3,20}$/;
const isStr = function (x, max) { return typeof x === 'string' && x.length <= max; };
function clean(s, max) { return String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max); }
const hits = new Map(); // per person: how many saves in the last minute (best effort; Cloudflare's own rate limit is the hard stop)
function limited(uid) { const now = Date.now(), a = (hits.get(uid) || []).filter(function (t) { return now - t < 60000; }); a.push(now); hits.set(uid, a); if (hits.size > 5000) hits.clear(); return a.length > 40; }
// The directory entry for a username: its owner and the addresses it receives on.
async function dirOf(env, token, name) { if (!NAME.test(name)) return null; const d = await fsDoc(env, 'usernames/' + name, token); return d && d.uid ? d : null; }
function addrsOf(d) { const o = [d.walletAddress]; const r = d.receive || {}; o.push(r.USDC, r.SOL, r.ETH); return o.filter(Boolean); }

async function save(env, who, col, rec) {
  if (!rec || typeof rec !== 'object') return { status: 400, body: { error: 'bad-request' } };
  if (!who.verified) return { status: 403, body: { error: 'verify-email', detail: 'Please verify your email address first.' } };
  if (limited(who.uid)) return { status: 429, body: { error: 'slow-down' } };
  if (rec.fromUid !== who.uid) return { status: 403, body: { error: 'not-allowed' } };
  const asset = rec.asset; if (['USDC', 'SOL', 'ETH'].indexOf(asset) < 0) return { status: 400, body: { error: 'bad-request' } };
  if (!isStr(rec.amount, 40) || !/^\d+(\.\d+)?$/.test(rec.amount) || !isStr(rec.network, 30)) return { status: 400, body: { error: 'bad-request' } };
  if (rec.usdCents != null && !(Number.isInteger(rec.usdCents) && rec.usdCents > 0 && rec.usdCents < 1e11)) return { status: 400, body: { error: 'bad-request' } };
  const mine = await dirOf(env, who.token, String(rec.fromUsername || ''));
  if (!mine || mine.uid !== who.uid) return { status: 403, body: { error: 'not-allowed', detail: 'That username is not yours.' } };

  const priv = { fromUsername: String(rec.fromUsername) }, doc = {};
  let id, toUid = String(rec.toUid || '');
  if (col === 'payments') {
    id = String(rec.id || ''); if (!SOL_SIG.test(id) && !ETH_HASH.test(id)) return { status: 400, body: { error: 'bad-request', detail: 'bad payment id' } };
    if (rec.status !== 'Submitted' || (rec.type && rec.type !== 'Send')) return { status: 400, body: { error: 'bad-request' } };
    if (rec.businessPayment === true) {
      // A payment to a business: there is no person on the other side, the business's own service records it.
      if (toUid !== '') return { status: 400, body: { error: 'bad-request' } };
      priv.toUsername = clean(rec.toUsername, 60); priv.invoice = clean(rec.invoice, 40); doc.businessPayment = true;
    } else {
      const to = await dirOf(env, who.token, String(rec.toUsername || ''));
      // The recipient must be who the sender says, and the money must be going to an address that person registered.
      if (!to || to.uid !== toUid || toUid === who.uid) return { status: 400, body: { error: 'recipient-mismatch' } };
      if (addrsOf(to).indexOf(String(rec.recipientAddress || '')) < 0) return { status: 400, body: { error: 'recipient-mismatch', detail: 'That address is not the one this person receives on.' } };
      priv.toUsername = String(rec.toUsername);
    }
    if (!(asset === 'ETH' ? ETH_ADDR.test(String(rec.recipientAddress || '')) : SOL_ADDR.test(String(rec.recipientAddress || '')))) return { status: 400, body: { error: 'bad-request' } };
    priv.recipientAddress = String(rec.recipientAddress);
    if (rec.fromWallet) { if (!(SOL_ADDR.test(String(rec.fromWallet)) || ETH_ADDR.test(String(rec.fromWallet)))) return { status: 400, body: { error: 'bad-request' } }; priv.fromWallet = String(rec.fromWallet); }
    if (rec.note) priv.note = clean(rec.note, 140);
    priv.checked = true; // the recipient's address was checked against their directory entry when this was saved
    doc.id = id; doc.status = 'Submitted'; doc.type = 'Send'; if (rec.priceUsd != null) { if (typeof rec.priceUsd !== 'number') return { status: 400, body: { error: 'bad-request' } }; doc.priceUsd = rec.priceUsd; }
  } else {
    id = String(rec.id || ''); if (!/^[A-Za-z0-9]{16,40}$/.test(id)) return { status: 400, body: { error: 'bad-request' } };
    if (rec.status !== 'Pending') return { status: 400, body: { error: 'bad-request' } };
    const to = await dirOf(env, who.token, String(rec.toUsername || ''));
    if (!to || to.uid !== toUid || toUid === who.uid) return { status: 400, body: { error: 'recipient-mismatch' } };
    priv.toUsername = String(rec.toUsername); if (rec.note) priv.note = clean(rec.note, 140);
    doc.status = 'Pending';
  }
  doc.fromUid = who.uid; doc.toUid = toUid; doc.amount = rec.amount; doc.asset = asset; doc.network = rec.network;
  if (rec.usdCents != null) doc.usdCents = rec.usdCents;
  let box; try { box = await seal(env, col, id, who.uid, toUid, priv); } catch (e) { return { status: 503, body: { error: 'not-configured' } }; }
  doc.enc = box;
  const w = await fsCreate(env, who.token, col + '/' + id, doc);
  if (!w.ok) return { status: w.status === 403 ? 403 : 502, body: { error: 'not-saved', detail: w.status === 403 ? 'The database rules refused it. Publish the newest vyqilpay-firestore.rules.' : 'The database did not accept it.' } };
  return { status: 200, body: { ok: true, id }, alert: toUid && !(col === 'payments' && rec.businessPayment === true) ? { toUid: toUid, kind: col === 'payments' ? 'payment' : 'request' } : null };
}

// Decrypt records for the person asking. The record is read AS that person, so only its sender or recipient ever gets anything back.
async function openMany(env, who, col, ids) {
  const out = {};
  await Promise.all(ids.slice(0, 60).map(async function (id) {
    if (!/^[A-Za-z0-9]{8,90}$/.test(id)) return;
    const d = await fsDoc(env, col + '/' + id, who.token); if (!d || !d.enc) return;
    try { out[id] = await open(env, col, id, d.fromUid, d.toUid, d.enc); } catch (e) { /* cannot be opened: leave it out */ }
  }));
  return out;
}

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('Origin') || '';
    try {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, origin) });
      // Only the merchant worker (service binding) calls this: the address 'merchant-internal' cannot be reached from the internet, because
      // a request from the internet always carries the real address of this worker. It can only ask for one fixed-wording alert for a paid request.
      if (req.method === 'POST' && new URL(req.url).hostname === 'merchant-internal') {
        if (new URL(req.url).pathname !== '/biz/confirmed' || !env.HUB) return reply(env, origin, { ok: true, sent: 0 });
        let ib = {}; try { ib = await req.json(); } catch (e) { return reply(env, origin, { error: 'bad-json' }, 400); }
        const ir = await env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub/bizconfirmed', { method: 'POST', headers: { 'x-uid': 'merchant' }, body: JSON.stringify({ toUid: String(ib.toUid || '').slice(0, 128), req: String(ib.req || '').slice(0, 64) }) });
        let ij = {}; try { ij = await ir.json(); } catch (e) { /* empty */ }
        return reply(env, origin, ij, ir.status);
      }
      if (req.method === 'GET') {
        if (new URL(req.url).pathname === '/push/vapid') {
          if (!env.HUB) return reply(env, origin, { error: 'push-not-set-up', detail: 'Payment alerts are not set up on the server yet.' }, 503);
          return reply(env, origin, await (await env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub/vapid')).json());
        }
        return reply(env, origin, { ok: true, service: 'vyqil-pay', configured: !!env.PAY_MASTER_KEY, alerts: !!env.HUB, twoStep: { code: true, ready: !!env.TFA_MASTER_KEY }, backupOwnerSet: !!String(env.ADMIN_EMAILS || '').trim() });
      }
      if (req.method !== 'POST') return reply(env, origin, { error: 'POST only' }, 405);
      if (origins(env).indexOf(origin) < 0) return reply(env, origin, { error: 'origin-not-allowed' }, 403);
      const path = new URL(req.url).pathname;
      const PUSHES = ['/push/join', '/push/off', '/push/test'];
      const TFAS = ['/2fa/status', '/2fa/begin', '/2fa/enable', '/2fa/verify', '/2fa/disable'];
      if (['/save', '/open', '/signin/ping', '/backup/check', '/backup/export', '/restore'].concat(PUSHES, TFAS).indexOf(path) < 0) return reply(env, origin, { error: 'not-found' }, 404);
      const len = Number(req.headers.get('Content-Length') || 0); if (len > (path === '/restore' ? 600000 : 20000)) return reply(env, origin, { error: 'too-large' }, 413);
      const who = await whoIs(req, env); if (!who) return reply(env, origin, { error: 'signin', detail: 'Please sign in again.' }, 401);
      let b; try { b = await req.json(); } catch (e) { return reply(env, origin, { error: 'bad-json' }, 400); }
      if (TFAS.indexOf(path) >= 0) {
        if (!env.HUB) return reply(env, origin, { error: 'not-set-up', detail: 'Two-step sign-in is not set up on the server yet.' }, 503);
        const o2 = await tfaRoute(env, who, path, b || {}, tfaStore(env));
        return reply(env, origin, o2.body, o2.status);
      }
      // An account with two-step sign-in on must show its proof on every request below.
      if (await tfaLocked(env, who, req)) return reply(env, origin, { error: '2fa-required', detail: 'Enter your two-step code again.' }, 401);
      if (path === '/backup/check' || path === '/backup/export') {   // owner-only backup of the two-step records (the business data is saved by the merchant worker)
        const adm = adminOk(env, who);
        if (path === '/backup/check') return reply(env, origin, { admin: adm });
        if (!adm) return reply(env, origin, { error: 'not-allowed', detail: 'Only the owner account can download a backup.' }, 403);
        if (!env.HUB) return reply(env, origin, { error: 'not-set-up', detail: 'Alerts and two-step storage are not set up on the server.' }, 503);
        const br = await env.HUB.get(env.HUB.idFromName('tfa')).fetch('https://hub/backup', { method: 'POST', headers: { 'x-uid': 'tfa' }, body: '{}' });
        let bj = {}; try { bj = await br.json(); } catch (e) { /* empty */ }
        return reply(env, origin, bj, br.status);
      }
      if (path === '/restore') {   // owner-only: put back two-step records from a backup (adds only what is missing; the business data is restored by the merchant worker)
        if (!adminOk(env, who)) return reply(env, origin, { error: 'not-allowed', detail: 'Only the owner account can restore a backup.' }, 403);
        if (!env.HUB) return reply(env, origin, { error: 'not-set-up', detail: 'Alerts and two-step storage are not set up on the server.' }, 503);
        const rr = await env.HUB.get(env.HUB.idFromName('tfa')).fetch('https://hub/restore', { method: 'POST', headers: { 'x-uid': 'tfa' }, body: JSON.stringify({ records: b && b.records, dry: !!(b && b.dry) }) });
        let rj = {}; try { rj = await rr.json(); } catch (e) { /* empty */ }
        return reply(env, origin, rj, rr.status);
      }
      if (path === '/signin/ping') {   // new-device sign-in alert (never blocks signing in)
        if (!env.HUB) return reply(env, origin, { ok: true });
        const sr = await env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub/signin', { method: 'POST', headers: { 'x-uid': who.uid }, body: JSON.stringify({ device: b && b.device }) });
        let sj = {}; try { sj = await sr.json(); } catch (e) { /* empty */ }
        return reply(env, origin, sj, sr.status);
      }
      if (PUSHES.indexOf(path) >= 0) {
        if (!env.HUB) return reply(env, origin, { error: 'push-not-set-up', detail: 'Payment alerts are not set up on the server yet.' }, 503);
        const hr = await env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub' + path.replace('/push', ''), { method: 'POST', headers: { 'x-uid': who.uid }, body: JSON.stringify(b || {}) });
        let hj = {}; try { hj = await hr.json(); } catch (e) { /* empty */ }
        return reply(env, origin, hj, hr.status);
      }
      if (!b || !COLS[b.col]) return reply(env, origin, { error: 'bad-request' }, 400);
      if (path === '/save') {
        const o = await save(env, who, b.col, b.rec);
        // Tell the other person (fixed wording, no amounts or names). Never allowed to hold up or break the save.
        if (o.alert && env.HUB) { try { const p = env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub/notify', { method: 'POST', headers: { 'x-uid': who.uid }, body: JSON.stringify(o.alert) }).catch(function () { }); if (ctx && ctx.waitUntil) ctx.waitUntil(p); } catch (e) { /* ignore */ } }
        return reply(env, origin, o.body, o.status);
      }
      const ids = Array.isArray(b.ids) ? b.ids.filter(function (x) { return typeof x === 'string'; }) : [];
      return reply(env, origin, { ok: true, records: await openMany(env, who, b.col, ids) });
    } catch (e) {
      return reply(env, origin, { error: 'busy' }, 500);
    }
  }
};
// ---- two-step sign-in (authenticator app). Records live in the alert database (the HUB Durable Object). ----
// The owner accounts allowed to download backups: ADMIN_EMAILS (a plain setting, not a secret) lists their sign-in emails, separated by commas.
function adminOk(env, who) {
  const list = String(env.ADMIN_EMAILS || '').toLowerCase().split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  return !!(who && who.verified && who.email && list.indexOf(who.email) >= 0);
}
function tfaStore(env) {
  const hub = env.HUB.get(env.HUB.idFromName('tfa'));
  return async function (op, uid, v) { const r = await hub.fetch('https://hub/tfa', { method: 'POST', headers: { 'x-uid': 'tfa' }, body: JSON.stringify({ op: op, uid: uid, v: v }) }); return (await r.json()).v; };
}
async function tfaLocked(env, who, req) {
  if (!env.TFA_MASTER_KEY || !env.HUB) return false;   // not switched on for the server: nobody is locked out
  const rec = await tfaStore(env)('get', who.uid);
  return !!(rec && rec.on && !(await checkProof(env, who.uid, req.headers.get('X-Vq-2fa'))));
}
export { seal, open };
export { PayHub } from './payhub.js';
