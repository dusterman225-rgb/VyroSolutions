// Vyqil card payments worker. The owner's own Stripe account does the card processing; Vyqil only runs the charges the owner authorizes.
// What this file does:
//  - keeps each business's Stripe keys encrypted (AES-256-GCM, a different key per business derived from one master key),
//  - one Durable Object per business, so a business can only ever reach its own record,
//  - checks who is asking (Firebase sign-in) and that they are on that business's team,
//  - never sends a key back to a phone or browser, never writes one to a log,
//  - checks Stripe's signature on every webhook before believing it.
// The master switch CARD_ENABLED must be "1" before anything can be connected or charged.

const enc = new TextEncoder(), dec = new TextDecoder();
const STRIPE = 'https://api.stripe.com/v1';
const ORDER_RE = /^[A-Za-z0-9_-]{4,64}$/, BIZ_RE = /^[A-Za-z0-9]{8,40}$/;

// ---------------- small helpers ----------------
function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); }
function unb64(s) { const r = atob(String(s)), o = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
function d64(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return unb64(s); }
function origins(env) { return String(env.ALLOWED_ORIGIN || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
const SAFE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains', 'Content-Security-Policy': "default-src 'none'" };
function cors(env, origin) {
  const ok = origins(env).indexOf(origin) >= 0;
  return { 'Access-Control-Allow-Origin': ok ? origin : (origins(env)[0] || ''), 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Vq-2fa', 'Vary': 'Origin' };
}
function reply(env, origin, obj, status) { return new Response(JSON.stringify(obj), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json' }, SAFE, cors(env, origin)) }); }
function timingEqual(a, b) { a = String(a); b = String(b); let d = a.length ^ b.length; const n = Math.max(a.length, b.length); for (let i = 0; i < n; i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; }

// ---------------- encryption: AES-256-GCM, a separate key per business (HKDF from the master key) ----------------
function masterFor(env, kid) {
  if (kid === (env.CARD_MASTER_KID || 'k1') && env.CARD_MASTER_KEY) return env.CARD_MASTER_KEY;
  if (env.CARD_MASTER_KEY_PREV && kid === (env.CARD_MASTER_KID_PREV || 'k0')) return env.CARD_MASTER_KEY_PREV;
  return null;
}
async function deriveKey(masterB64, salt, bizId) {
  let raw; try { raw = unb64(masterB64); } catch (e) { throw new Error('not-configured'); }
  if (raw.length !== 32) throw new Error('not-configured');
  const hk = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('vyqil-card/v1/' + bizId) }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
// "what" ties each sealed box to its purpose, so a box cannot be swapped for another one.
async function seal(env, bizId, what, obj) {
  const kid = env.CARD_MASTER_KID || 'k1', m = masterFor(env, kid); if (!m) throw new Error('not-configured');
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(m, salt, bizId);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('vyqil-card|' + bizId + '|' + what) }, key, enc.encode(JSON.stringify(obj)));
  return { v: 1, kid, salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}
async function open(env, bizId, what, box) {
  if (!box || box.v !== 1) throw new Error('bad-box');
  const m = masterFor(env, box.kid); if (!m) throw new Error('not-configured');
  const key = await deriveKey(m, unb64(box.salt), bizId);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv), additionalData: enc.encode('vyqil-card|' + bizId + '|' + what) }, key, unb64(box.ct));
  return JSON.parse(dec.decode(pt));
}

// ---------------- Stripe webhook signature (Stripe-Signature: t=...,v1=...) ----------------
async function verifyStripeSig(secret, rawBody, header, nowSec, toleranceSec) {
  const parts = String(header || '').split(',').map(function (x) { return x.trim().split('='); });
  const t = (parts.filter(function (p) { return p[0] === 't'; })[0] || [])[1], sigs = parts.filter(function (p) { return p[0] === 'v1'; }).map(function (p) { return p[1]; });
  if (!t || !sigs.length || !/^\d+$/.test(t)) return false;
  if (Math.abs((nowSec || Math.floor(Date.now() / 1000)) - Number(t)) > (toleranceSec || 300)) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(t + '.' + rawBody)));
  let hex = ''; for (let i = 0; i < mac.length; i++) hex += ('0' + mac[i].toString(16)).slice(-2);
  return sigs.some(function (s) { return timingEqual(s, hex); });
}

// ---------------- who is asking: the Firebase sign-in token ----------------
let jwks = null, jwksAt = 0;
async function jwkKeys() {
  if (jwks && Date.now() - jwksAt < 3600000) return jwks;
  const r = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com', { cf: { cacheTtl: 3600, cacheEverything: true } });
  if (!r.ok) throw new Error('keys');
  jwks = (await r.json()).keys || []; jwksAt = Date.now(); return jwks;
}
async function verifyToken(t, env) {
  const p = String(t || '').split('.'); if (p.length !== 3) return null;
  let head, claims;
  try { head = JSON.parse(dec.decode(d64(p[0]))); claims = JSON.parse(dec.decode(d64(p[1]))); } catch (e) { return null; }
  if (head.alg !== 'RS256' || !head.kid) return null;
  const now = Math.floor(Date.now() / 1000), pid = env.FIREBASE_PROJECT_ID;
  if (claims.aud !== pid || claims.iss !== 'https://securetoken.google.com/' + pid || !claims.sub || claims.exp < now || claims.iat > now + 300) return null;
  const jwk = (await jwkKeys()).filter(function (k) { return k.kid === head.kid; })[0]; if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, d64(p[2]), enc.encode(p[0] + '.' + p[1]));
  return ok ? { uid: claims.sub, token: t } : null;
}
// The person's role on this business, read back from Firestore AS that person (so the database rules decide).
async function roleOf(env, bizId, who) {
  const r = await fetch('https://firestore.googleapis.com/v1/projects/' + env.FIREBASE_PROJECT_ID + '/databases/(default)/documents/businesses/' + bizId + '/members/' + who.uid, { headers: { Authorization: 'Bearer ' + who.token } });
  if (!r.ok) return null;
  const j = await r.json(); return (j.fields && j.fields.role && j.fields.role.stringValue) || null;
}
const OWNER_LEVEL = ['owner', 'gm'];


// Two-step sign-in lock: if this person turned on authenticator-app codes, the request must carry the proof the code screen gave them.
// Asks vyqil-push (service binding PUSH). If PUSH is not connected at all, 2FA is not set up for this worker and requests go through.
// If PUSH is connected but cannot answer, the request is refused ('2fa-unavailable') rather than letting it through unchecked.
const tfaSeen = {};
async function tfaOk(req, env, token, origin) {
  if (!env.PUSH) return true;
  const proof = req.headers.get('X-Vq-2fa') || '', ck = token.slice(-24) + '|' + proof, hit = tfaSeen[ck];
  if (hit && hit > Date.now()) return true;
  try {
    const r = await env.PUSH.fetch('https://push/2fa/status', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({ proof: proof }) });
    if (r.status !== 200) {
      if (r.status < 500) return true;   // 4xx: the request itself was not a valid sign-in; the worker's own checks decide
      let e0 = {}; try { e0 = await r.json(); } catch (x) { /* empty */ }
      return e0.error === 'not-set-up' ? true : 'down';   // two-step not switched on at the alert worker: nobody has it on yet
    }
    const j = await r.json();
    if (!j.enrolled || j.proofOk) { tfaSeen[ck] = Date.now() + 60000; const ks = Object.keys(tfaSeen); if (ks.length > 500) delete tfaSeen[ks[0]]; return true; }
    return false;
  } catch (e) { return 'down'; }
}

// ---------------- the router ----------------
export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    try {
      const url = new URL(req.url), path = url.pathname;
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: Object.assign({}, SAFE, cors(env, origin)) });
      if (req.method === 'GET') return reply(env, origin, { ok: true, service: 'vyqil-card', enabled: env.CARD_ENABLED === '1' });
      if (req.method !== 'POST') return reply(env, origin, { error: 'POST only' }, 405);

      // Stripe's server calls this one. No sign-in, so the signature is the only proof.
      const hm = path.match(/^\/card\/hook\/([A-Za-z0-9]{8,40})$/);
      if (hm) {
        const raw = await req.text(); if (raw.length > 200000) return reply(env, origin, { error: 'too-big' }, 413);
        const stub = env.BIZ.get(env.BIZ.idFromName(hm[1]));
        const r = await stub.fetch('https://biz/hook', { method: 'POST', headers: { 'stripe-signature': req.headers.get('Stripe-Signature') || '', 'x-biz': hm[1] }, body: raw });
        return reply(env, origin, await r.json(), r.status);
      }

      if (origins(env).indexOf(origin) < 0) return reply(env, origin, { error: 'origin-not-allowed' }, 403);
      const route = { '/card/status': 'status', '/card/connect': 'connect', '/card/disconnect': 'disconnect', '/card/charge': 'charge', '/card/order': 'order', '/card/audit': 'audit' }[path];
      if (!route) return reply(env, origin, { error: 'not-found' }, 404);
      let body; try { body = await req.json(); } catch (e) { return reply(env, origin, { error: 'bad-json' }, 400); }
      const bizId = String(body.bizId || ''); if (!BIZ_RE.test(bizId)) return reply(env, origin, { error: 'bad-business' }, 400);
      const who = await verifyToken((req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, ''), env);
      if (!who) return reply(env, origin, { error: 'signin', detail: 'Please sign in again.' }, 401);
      const tf = await tfaOk(req, env, who.token, origin);
      // If the two-step check cannot answer, money and key actions are refused; reading the status and placing a customer order are not.
      // A person who has two-step on and sends no valid proof is still refused everywhere (the !tf line below).
      if (tf === 'down' && ['connect', 'disconnect', 'charge', 'audit'].indexOf(route) >= 0) return reply(env, origin, { error: '2fa-unavailable', detail: 'The two-step check is not answering. Try again in a minute.' }, 503);
      if (!tf) return reply(env, origin, { error: '2fa-required', detail: 'Enter your two-step code again.' }, 401);
      const role = await roleOf(env, bizId, who);
      if (!role) return reply(env, origin, { error: 'not-allowed', detail: 'You are not on this business team.' }, 403);
      const ownerLevel = OWNER_LEVEL.indexOf(role) >= 0;
      if ((route === 'connect' || route === 'disconnect' || route === 'audit') && !ownerLevel) return reply(env, origin, { error: 'owner-only', detail: 'Only the owner or general manager can do this.' }, 403);
      const stub = env.BIZ.get(env.BIZ.idFromName(bizId));
      const r = await stub.fetch('https://biz/' + route, { method: 'POST', headers: { 'x-uid': who.uid, 'x-biz': bizId, 'x-owner': ownerLevel ? '1' : '0' }, body: JSON.stringify(body) });
      return reply(env, origin, await r.json(), r.status);
    } catch (e) {
      return reply(env, origin, { error: 'busy' }, 500);   // never include details: they could echo something private
    }
  }
};

// ---------------- one Durable Object per business ----------------
export class Biz {
  constructor(state, env) { this.state = state; this.env = env; this.hits = {}; }
  enabled() { return this.env.CARD_ENABLED === '1'; }
  limited(uid, name, max, windowMs) {
    const k = uid + '|' + name, now = Date.now(), a = (this.hits[k] || []).filter(function (t) { return now - t < windowMs; });
    if (a.length >= max) { this.hits[k] = a; return true; } a.push(now); this.hits[k] = a; return false;
  }
  json(obj, status) { return new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json' } }); }
  async audit(bizId, uid, action, ok) {
    try {
      const box = await this.state.storage.get('audit'); let list = [];
      if (box) { try { list = await open(this.env, bizId, 'audit', box); } catch (e) { list = []; } }
      list.push({ at: new Date().toISOString(), uid: String(uid).slice(0, 40), action, ok: !!ok }); if (list.length > 50) list = list.slice(-50);
      await this.state.storage.put('audit', await seal(this.env, bizId, 'audit', list));
    } catch (e) { /* the audit log must never stop a payment */ }
  }
  async cred(bizId) { const box = await this.state.storage.get('cred'); if (!box) return null; return open(this.env, bizId, 'cred', box); }

  async fetch(req) {
    const path = new URL(req.url).pathname.slice(1), bizId = req.headers.get('x-biz') || '', uid = req.headers.get('x-uid') || '';
    if (!BIZ_RE.test(bizId)) return this.json({ error: 'bad-business' }, 400);
    if (path === 'hook') return this.hook(bizId, req);
    let body = {}; try { body = JSON.parse(await req.text() || '{}'); } catch (e) { return this.json({ error: 'bad-json' }, 400); }
    try {
      if (path === 'status') {
        const c = await this.cred(bizId);
        return this.json({ enabled: this.enabled(), connected: !!c, mode: c ? c.mode : null, last4: c ? c.last4 : null, savedAt: c ? c.savedAt : null, hasWebhook: !!(c && c.whsec) });
      }
      if (path === 'audit') { const box = await this.state.storage.get('audit'); return this.json({ entries: box ? await open(this.env, bizId, 'audit', box) : [] }); }
      if (path === 'disconnect') {
        await this.state.storage.deleteAll();
        await this.audit(bizId, uid, 'disconnect', true);
        return this.json({ ok: true, note: 'Deleted from Vyqil. Also delete or roll the key in your Stripe dashboard so it cannot be used anywhere else.' });
      }
      if (!this.enabled()) return this.json({ error: 'not-enabled', detail: 'Card payments are not turned on yet.' }, 503);
      if (path === 'connect') return this.connect(bizId, uid, body);
      if (path === 'charge') return this.charge(bizId, uid, body);
      if (path === 'order') return this.order(bizId, uid, body);
      return this.json({ error: 'not-found' }, 404);
    } catch (e) {
      return this.json({ error: e && e.message === 'not-configured' ? 'not-configured' : 'busy' }, 500);
    }
  }

  async connect(bizId, uid, b) {
    if (this.limited(uid, 'connect', 6, 3600000)) return this.json({ error: 'slow-down', detail: 'Too many tries. Try again later.' }, 429);
    const pk = String(b.publishable || '').trim(), rk = String(b.restricted || '').trim(), wh = String(b.webhookSecret || '').trim();
    if (/^sk_(live|test)_/.test(rk)) return this.json({ error: 'full-key', detail: 'That is a full secret key. Vyqil only accepts a RESTRICTED key (starts with rk_).' }, 400);
    const pm = pk.match(/^pk_(live|test)_[A-Za-z0-9]{10,200}$/), rm = rk.match(/^rk_(live|test)_[A-Za-z0-9]{10,300}$/);
    if (!pm) return this.json({ error: 'bad-publishable', detail: 'The publishable key should start with pk_live_ or pk_test_.' }, 400);
    if (!rm) return this.json({ error: 'bad-restricted', detail: 'The restricted key should start with rk_live_ or rk_test_.' }, 400);
    if (pm[1] !== rm[1]) return this.json({ error: 'mode-mismatch', detail: 'One key is live and the other is test. Use two live keys or two test keys.' }, 400);
    if (wh && !/^whsec_[A-Za-z0-9]{10,200}$/.test(wh)) return this.json({ error: 'bad-webhook', detail: 'The webhook secret should start with whsec_.' }, 400);
    // Prove the key works and can create payments: list one payment (a read-only call).
    let sr; try { sr = await fetch(STRIPE + '/payment_intents?limit=1', { headers: { Authorization: 'Bearer ' + rk, 'Stripe-Version': this.env.STRIPE_VERSION || '2024-06-20' } }); } catch (e) { return this.json({ error: 'stripe-unreachable', detail: 'Could not reach Stripe. Try again.' }, 502); }
    if (sr.status === 401) { await this.audit(bizId, uid, 'connect', false); return this.json({ error: 'key-invalid', detail: 'Stripe did not accept that key.' }, 400); }
    if (sr.status === 403) return this.json({ error: 'key-permissions', detail: 'The key works but is missing permission. Give it Write access to PaymentIntents only.' }, 400);
    if (!sr.ok) return this.json({ error: 'stripe-unreachable', detail: 'Stripe gave an unexpected answer. Try again.' }, 502);
    const box = await seal(this.env, bizId, 'cred', { mode: rm[1], publishable: pk, restricted: rk, whsec: wh || '', last4: rk.slice(-4), savedAt: new Date().toISOString(), by: uid });
    await this.state.storage.put('cred', box);
    await this.audit(bizId, uid, 'connect', true);
    return this.json({ ok: true, mode: rm[1], last4: rk.slice(-4), hasWebhook: !!wh });
  }

  async charge(bizId, uid, b) {
    if (this.limited(uid, 'charge', 60, 60000)) return this.json({ error: 'slow-down' }, 429);
    const amount = Number(b.amountCents), max = Number(this.env.MAX_CENTS || 1000000), ref = String(b.orderRef || '');
    if (!Number.isInteger(amount) || amount < 50 || amount > max) return this.json({ error: 'bad-amount', detail: 'Amount must be a whole number of cents, from 50 up to ' + max + '.' }, 400);
    if (!ORDER_RE.test(ref)) return this.json({ error: 'bad-order', detail: 'Order reference must be 4 to 64 letters, numbers, - or _.' }, 400);
    const c = await this.cred(bizId); if (!c) return this.json({ error: 'not-connected', detail: 'Card payments are not connected for this business.' }, 409);
    const existing = await this.getOrder(bizId, ref);
    if (existing) {
      if (existing.amount !== amount) return this.json({ error: 'order-exists', detail: 'That order reference was already used for a different amount.' }, 409);
      if (existing.status === 'paid') return this.json({ error: 'already-paid', detail: 'That order is already paid.' }, 409);
    }
    const form = new URLSearchParams(); form.set('amount', String(amount)); form.set('currency', 'usd'); form.set('automatic_payment_methods[enabled]', 'true');
    form.set('metadata[vyqil_order]', ref); form.set('metadata[vyqil_biz]', bizId);
    const desc = String(b.description || '').replace(/[\r\n<>]/g, ' ').slice(0, 100); if (desc) form.set('description', desc);
    let sr; try {
      sr = await fetch(STRIPE + '/payment_intents', { method: 'POST', body: form, headers: { Authorization: 'Bearer ' + c.restricted, 'Idempotency-Key': 'vq-' + bizId + '-' + ref + '-' + amount, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': this.env.STRIPE_VERSION || '2024-06-20' } });
    } catch (e) { return this.json({ error: 'stripe-unreachable', detail: 'Could not reach Stripe. Nothing was charged.' }, 502); }
    let pi = {}; try { pi = await sr.json(); } catch (e) { /* fall through */ }
    if (!sr.ok || !pi.id || !pi.client_secret) {
      await this.audit(bizId, uid, 'charge', false);
      return this.json({ error: 'stripe-declined', detail: sr.status === 401 ? 'Stripe no longer accepts the saved key. Reconnect Stripe.' : 'Stripe could not start this payment. Nothing was charged.' }, 502);   // Stripe's own message is not passed on: it can echo part of a key
    }
    await this.putOrder(bizId, ref, { ref, amount, intent: pi.id, status: 'pending', at: new Date().toISOString() });
    await this.audit(bizId, uid, 'charge', true);
    return this.json({ ok: true, clientSecret: pi.client_secret, intentId: pi.id, publishable: c.publishable, mode: c.mode });
  }
  async getOrder(bizId, ref) { const box = await this.state.storage.get('o:' + ref); return box ? open(this.env, bizId, 'order:' + ref, box) : null; }
  async putOrder(bizId, ref, o) {
    await this.state.storage.put('o:' + ref, await seal(this.env, bizId, 'order:' + ref, o));
    // keep only the newest 500 orders
    const list = (await this.state.storage.get('olist')) || []; if (list.indexOf(ref) < 0) list.push(ref);
    while (list.length > 500) { const old = list.shift(); await this.state.storage.delete('o:' + old); }
    await this.state.storage.put('olist', list);
  }
  async order(bizId, uid, b) {
    if (this.limited(uid, 'order', 120, 60000)) return this.json({ error: 'slow-down' }, 429);
    const ref = String(b.orderRef || ''); if (!ORDER_RE.test(ref)) return this.json({ error: 'bad-order' }, 400);
    const o = await this.getOrder(bizId, ref); if (!o) return this.json({ error: 'no-order' }, 404);
    return this.json({ ok: true, status: o.status, amount: o.amount, at: o.at, paidAt: o.paidAt || null });
  }

  // Stripe calls this when a payment finishes. Believed only if the signature matches the secret the owner saved.
  async hook(bizId, req) {
    const raw = await req.text();
    let c = null; try { c = await this.cred(bizId); } catch (e) { return this.json({ error: 'busy' }, 500); }
    if (!c || !c.whsec) return this.json({ error: 'not-configured' }, 400);
    if (!(await verifyStripeSig(c.whsec, raw, req.headers.get('stripe-signature'), 0, 300))) return this.json({ error: 'bad-signature' }, 400);
    let ev; try { ev = JSON.parse(raw); } catch (e) { return this.json({ error: 'bad-json' }, 400); }
    const pi = ev && ev.data && ev.data.object;
    if (!ev.id || !pi || typeof pi !== 'object') return this.json({ ok: true, ignored: true });
    const seen = (await this.state.storage.get('seen')) || []; if (seen.indexOf(ev.id) >= 0) return this.json({ ok: true, duplicate: true });
    if (ev.type === 'payment_intent.succeeded' || ev.type === 'payment_intent.payment_failed') {
      const ref = pi.metadata && pi.metadata.vyqil_order;
      if (ref && ORDER_RE.test(ref)) {
        const o = await this.getOrder(bizId, ref);
        // The amount and payment id must match what we started. Anything else is ignored.
        if (o && o.intent === pi.id && ((ev.type === 'payment_intent.succeeded' && pi.amount_received === o.amount) || ev.type === 'payment_intent.payment_failed')) {
          if (ev.type === 'payment_intent.succeeded') { o.status = 'paid'; o.paidAt = new Date().toISOString(); } else if (o.status !== 'paid') o.status = 'failed';
          await this.putOrder(bizId, ref, o);
        }
      }
    }
    seen.push(ev.id); while (seen.length > 200) seen.shift(); await this.state.storage.put('seen', seen);
    return this.json({ ok: true });
  }
}

export { seal, open, verifyStripeSig, deriveKey };
