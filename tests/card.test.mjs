// Tests for the card payments worker (workers/vyqil-card/worker.js). Run:  node --test tests/card.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mod, { Biz, seal, open, verifyStripeSig } from '../workers/vyqil-card/worker.js';

const BIZ = 'bizAAAA1111', OTHER = 'bizBBBB2222';
const MASTER = Buffer.alloc(32, 7).toString('base64');
const env = (x) => Object.assign({ CARD_MASTER_KEY: MASTER, CARD_MASTER_KID: 'k1', CARD_ENABLED: '1', FIREBASE_PROJECT_ID: 'p', ALLOWED_ORIGIN: 'https://site.test' }, x || {});
function state() { const m = new Map(); return { storage: { get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); }, delete: async (k) => m.delete(k), deleteAll: async () => m.clear(), _m: m } }; }
const RK = 'rk_test_' + 'a'.repeat(30) + 'WXYZ', PK = 'pk_test_' + 'b'.repeat(30), WH = 'whsec_' + 'c'.repeat(30);
let stripeCalls = [];
function mockStripe(handler) { stripeCalls = []; globalThis.fetch = async (u, o) => { stripeCalls.push({ u: String(u), o }); return handler(String(u), o || {}); }; }
const okJson = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200 });
async function call(obj, path, body, hdr) {
  return obj.fetch(new Request('https://biz/' + path, { method: 'POST', headers: Object.assign({ 'x-biz': BIZ, 'x-uid': 'u1' }, hdr || {}), body: typeof body === 'string' ? body : JSON.stringify(body || {}) }));
}
const connectBody = { publishable: PK, restricted: RK, webhookSecret: WH };

test('encryption round trip, per-business key, wrong place fails', async () => {
  const e = env(), box = await seal(e, BIZ, 'cred', { secret: 'hello' });
  assert.equal(box.v, 1); assert.ok(!JSON.stringify(box).includes('hello'));
  assert.deepEqual(await open(e, BIZ, 'cred', box), { secret: 'hello' });
  await assert.rejects(open(e, OTHER, 'cred', box));       // another business cannot open it
  await assert.rejects(open(e, BIZ, 'audit', box));        // not usable for another purpose
  const t = Object.assign({}, box, { ct: box.ct.slice(0, -4) + 'AAAA' }); await assert.rejects(open(e, BIZ, 'cred', t));  // tampering is caught
  const b2 = await seal(e, BIZ, 'cred', { secret: 'hello' }); assert.notEqual(b2.ct, box.ct); assert.notEqual(b2.salt, box.salt);
});
test('master key rotation: old boxes still open while the old key is kept', async () => {
  const old = env(), box = await seal(old, BIZ, 'cred', { a: 1 });
  const NEW = Buffer.alloc(32, 9).toString('base64'), e2 = env({ CARD_MASTER_KEY: NEW, CARD_MASTER_KID: 'k2', CARD_MASTER_KEY_PREV: MASTER, CARD_MASTER_KID_PREV: 'k1' });
  assert.deepEqual(await open(e2, BIZ, 'cred', box), { a: 1 });
  assert.equal((await seal(e2, BIZ, 'cred', {})).kid, 'k2');
  await assert.rejects(open(env({ CARD_MASTER_KEY: NEW, CARD_MASTER_KID: 'k2' }), BIZ, 'cred', box));
});
test('a bad master key is refused', async () => { await assert.rejects(seal(env({ CARD_MASTER_KEY: 'AAAA' }), BIZ, 'cred', {}), /not-configured/); });

test('master switch off: nothing can connect or charge, status still answers', async () => {
  const b = new Biz(state(), env({ CARD_ENABLED: '0' }));
  assert.equal((await call(b, 'connect', connectBody)).status, 503);
  assert.equal((await call(b, 'charge', { amountCents: 500, orderRef: 'order-1' })).status, 503);
  const s = await (await call(b, 'status', {})).json(); assert.equal(s.enabled, false); assert.equal(s.connected, false);
});

test('connect: stores the key encrypted, never returns it, rejects full secret keys and mismatches', async () => {
  const st = state(), b = new Biz(st, env());
  assert.equal((await call(b, 'connect', Object.assign({}, connectBody, { restricted: 'sk_test_' + 'a'.repeat(30) }))).status, 400);
  assert.equal((await call(b, 'connect', Object.assign({}, connectBody, { restricted: 'rk_live_' + 'a'.repeat(30) }))).status, 400);   // live/test mismatch
  assert.equal((await call(b, 'connect', Object.assign({}, connectBody, { publishable: 'nope' }))).status, 400);
  mockStripe(() => okJson({ data: [] }));
  const r = await call(b, 'connect', connectBody), j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.last4, 'WXYZ'); assert.ok(!JSON.stringify(j).includes(RK));
  assert.equal(stripeCalls[0].o.headers.Authorization, 'Bearer ' + RK);
  const stored = JSON.stringify([...st.storage._m.values()]); assert.ok(!stored.includes(RK) && !stored.includes(WH) && !stored.includes(PK));   // nothing readable on disk
  const s = await (await call(b, 'status', {})).json(); assert.deepEqual([s.connected, s.mode, s.last4, s.hasWebhook], [true, 'test', 'WXYZ', true]); assert.ok(!JSON.stringify(s).includes(RK));
});
test('connect: Stripe rejecting the key or lacking permission is reported, nothing saved', async () => {
  for (const [code, err] of [[401, 'key-invalid'], [403, 'key-permissions']]) {
    const st = state(), b = new Biz(st, env()); mockStripe(() => okJson({ error: { message: 'Invalid API Key provided: ' + RK } }, code));
    const r = await call(b, 'connect', connectBody), j = await r.json(); assert.equal(j.error, err); assert.ok(!JSON.stringify(j).includes(RK)); assert.equal(st.storage._m.has('cred'), false);
  }
});

async function connected() { const st = state(), b = new Biz(st, env()); mockStripe(() => okJson({ data: [] })); await call(b, 'connect', connectBody); return { st, b }; }
test('charge: validates, calls Stripe with an idempotency key, returns only what the page needs', async () => {
  const { b } = await connected();
  assert.equal((await call(b, 'charge', { amountCents: 10, orderRef: 'order-1' })).status, 400);
  assert.equal((await call(b, 'charge', { amountCents: 99999999, orderRef: 'order-1' })).status, 400);
  assert.equal((await call(b, 'charge', { amountCents: 500, orderRef: 'bad ref!' })).status, 400);
  mockStripe(() => okJson({ id: 'pi_1', client_secret: 'pi_1_secret_x' }));
  const r = await call(b, 'charge', { amountCents: 1250, orderRef: 'order-1', description: 'Table 4' }), j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.clientSecret, 'pi_1_secret_x'); assert.equal(j.publishable, PK); assert.ok(!JSON.stringify(j).includes(RK));
  const c = stripeCalls[0]; assert.equal(c.o.headers.Authorization, 'Bearer ' + RK); assert.match(c.o.headers['Idempotency-Key'], /^vq-/); assert.match(String(c.o.body), /amount=1250/);
  assert.equal((await call(b, 'charge', { amountCents: 999, orderRef: 'order-1' })).status, 409);   // same order, different amount
  const o = await (await call(b, 'order', { orderRef: 'order-1' })).json(); assert.equal(o.status, 'pending');
});
test('charge: Stripe errors never leak their message; not connected is refused', async () => {
  const b0 = new Biz(state(), env()); assert.equal((await call(b0, 'charge', { amountCents: 500, orderRef: 'order-2' })).status, 409);
  const { b } = await connected(); mockStripe(() => okJson({ error: { message: 'bad key ' + RK } }, 400));
  const r = await call(b, 'charge', { amountCents: 500, orderRef: 'order-2' }), t = await r.text(); assert.equal(r.status, 502); assert.ok(!t.includes(RK));
});
test('charge is rate limited', async () => {
  const { b } = await connected(); mockStripe(() => okJson({ id: 'pi_x', client_secret: 's' })); let last;
  for (let i = 0; i < 61; i++) last = await call(b, 'charge', { amountCents: 500, orderRef: 'ord-' + i + 'xx' });
  assert.equal(last.status, 429);
});

async function sign(secret, body, t) { const mac = crypto.createHmac('sha256', secret).update(t + '.' + body).digest('hex'); return 't=' + t + ',v1=' + mac; }
test('webhook signature: accepts good, rejects bad, old and tampered', async () => {
  const body = '{"a":1}', now = Math.floor(Date.now() / 1000);
  assert.equal(await verifyStripeSig(WH, body, await sign(WH, body, now)), true);
  assert.equal(await verifyStripeSig(WH, body, await sign('whsec_other', body, now)), false);
  assert.equal(await verifyStripeSig(WH, body + ' ', await sign(WH, body, now)), false);
  assert.equal(await verifyStripeSig(WH, body, await sign(WH, body, now - 4000)), false);
  assert.equal(await verifyStripeSig(WH, body, ''), false);
});
test('webhook: marks the order paid only for the right amount and payment, ignores duplicates and forgeries', async () => {
  const { b } = await connected(); mockStripe(() => okJson({ id: 'pi_9', client_secret: 's' })); await call(b, 'charge', { amountCents: 2000, orderRef: 'order-9' });
  const ev = (id, amt, pid) => JSON.stringify({ id, type: 'payment_intent.succeeded', data: { object: { id: pid, amount_received: amt, metadata: { vyqil_order: 'order-9' } } } });
  const hook = async (body, secret) => call(b, 'hook', body, { 'stripe-signature': await sign(secret || WH, body, Math.floor(Date.now() / 1000)) });
  assert.equal((await hook(ev('evt_1', 2000, 'pi_9'), 'whsec_wrong')).status, 400);
  await hook(ev('evt_2', 1, 'pi_9')); assert.equal((await (await call(b, 'order', { orderRef: 'order-9' })).json()).status, 'pending');   // wrong amount
  await hook(ev('evt_3', 2000, 'pi_other')); assert.equal((await (await call(b, 'order', { orderRef: 'order-9' })).json()).status, 'pending');   // wrong payment id
  assert.equal((await hook(ev('evt_4', 2000, 'pi_9'))).status, 200); assert.equal((await (await call(b, 'order', { orderRef: 'order-9' })).json()).status, 'paid');
  assert.equal((await (await hook(ev('evt_4', 2000, 'pi_9'))).json()).duplicate, true);
  assert.equal((await call(b, 'charge', { amountCents: 2000, orderRef: 'order-9' })).status, 409);   // already paid
});
test('disconnect wipes everything stored', async () => {
  const { st, b } = await connected(); const r = await call(b, 'disconnect', {}); assert.equal(r.status, 200);
  const s = await (await call(b, 'status', {})).json(); assert.equal(s.connected, false);
  assert.deepEqual([...st.storage._m.keys()], ['audit']);   // only the encrypted log of the disconnect remains
});
test('audit log is encrypted on disk and holds no keys', async () => {
  const { st, b } = await connected(); const j = await (await call(b, 'audit', {})).json(); assert.ok(j.entries.length >= 1);
  assert.ok(!JSON.stringify(j).includes(RK)); assert.ok(!JSON.stringify(st.storage._m.get('audit')).includes('connect'));
});

test('router: wrong website, missing sign-in and bad business are refused before anything else', async () => {
  const e = env({ BIZ: { idFromName: () => 'x', get: () => { throw new Error('should not be reached'); } } });
  const post = (path, origin, body, auth) => mod.fetch(new Request('https://w' + path, { method: 'POST', headers: Object.assign({ Origin: origin, 'Content-Type': 'application/json' }, auth ? { Authorization: auth } : {}), body: JSON.stringify(body) }), e);
  assert.equal((await post('/card/status', 'https://evil.test', { bizId: BIZ })).status, 403);
  assert.equal((await post('/card/status', 'https://site.test', { bizId: 'x' })).status, 400);
  assert.equal((await post('/card/status', 'https://site.test', { bizId: BIZ })).status, 401);
  assert.equal((await post('/card/status', 'https://site.test', { bizId: BIZ }, 'Bearer a.b.c')).status, 401);
  const g = await mod.fetch(new Request('https://w/'), e); const gj = await g.json(); assert.equal(gj.service, 'vyqil-card'); assert.ok(g.headers.get('Strict-Transport-Security'));
});
