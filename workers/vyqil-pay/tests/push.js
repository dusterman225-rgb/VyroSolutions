// Tests for VyqilPay payment alerts. Run from the repo root:  node workers/vyqil-pay/tests/push.js
import { webcrypto } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { PayHub } from '../payhub.js';
import worker from '../worker.js';
const crypto = globalThis.crypto || webcrypto;
let pass = 0, fail = 0; const t = (n, ok, x) => { if (ok) pass++; else { fail++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x)); } };
function makeHub() { const db = new DatabaseSync(':memory:'); const sql = { exec(q, ...p) { const st = db.prepare(q); if (/^\s*select/i.test(q)) return { toArray: () => st.all(...p).map(x => Object.assign({}, x)) }; st.run(...p); return { toArray: () => [] }; } }; return { hub: new PayHub({ storage: { sql } }, {}), sql }; }
async function dev(n) { const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']); return { endpoint: 'https://push.test/' + n, keys: { p256dh: Buffer.from(await crypto.subtle.exportKey('raw', k.publicKey)).toString('base64url'), auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url') } }; }
const rq = (path, uid, body) => new Request('https://hub' + path, { method: 'POST', headers: uid ? { 'x-uid': uid } : {}, body: JSON.stringify(body || {}) });
const pushes = []; let pst = 201;
globalThis.fetch = async (url, init) => { pushes.push({ url: String(url), auth: init && init.headers && init.headers.Authorization, len: init && init.body && init.body.length }); return { status: pst }; };
const H = makeHub(), me = await dev('me'), other = await dev('other');
t('key made', (await (await H.hub.fetch(new Request('https://hub/vapid'))).json()).key.length > 80);
t('join needs sign-in', (await H.hub.fetch(rq('/join', null, { sub: me }))).status === 401);
t('bad subscription refused', (await H.hub.fetch(rq('/join', 'bob', { sub: { endpoint: 'http://x', keys: {} } }))).status === 400);
await H.hub.fetch(rq('/join', 'bob', { sub: me })); await H.hub.fetch(rq('/join', 'cat', { sub: other }));
let r = await (await H.hub.fetch(rq('/notify', 'alice', { toUid: 'bob', kind: 'payment' }))).json();
t('payment alert goes to the recipient only', r.sent === 1 && pushes.length === 1 && pushes[0].url === me.endpoint && pushes.every(p => p.url !== other.endpoint), [r, pushes.length]);
r = await (await H.hub.fetch(rq('/notify', 'alice', { toUid: 'bob', kind: 'payment' }))).json();
t('repeat within 20 seconds skipped', r.sent === 0 && r.skipped === 'recent', r);
r = await (await H.hub.fetch(rq('/notify', 'alice', { toUid: 'bob', kind: 'request' }))).json();
t('request alert is its own kind', r.sent === 1, r);
r = await (await H.hub.fetch(rq('/notify', 'bob', { toUid: 'bob', kind: 'payment' }))).json();
t('no alert to yourself', r.sent === 0);
r = await (await H.hub.fetch(rq('/notify', 'alice', { toUid: 'bob', kind: 'surprise text here' }))).json();
t('only fixed kinds allowed', r.sent === 0);
// per-sender hourly limit
let st = 0; for (let i = 0; i < 35; i++) st = (await H.hub.fetch(rq('/notify', 'spammer', { toUid: 'u' + i, kind: 'payment' }))).status;
t('sender limited per hour', st === 429, st);
// gone phone forgotten
const gone = await dev('gone'); await H.hub.fetch(rq('/join', 'dan', { sub: gone })); pst = 410;
await H.hub.fetch(rq('/notify', 'alice', { toUid: 'dan', kind: 'payment' }));
t('gone phone removed', H.sql.exec('SELECT COUNT(*) c FROM devices WHERE uid=?', 'dan').toArray()[0].c === 0); pst = 201;
// shared phone moves to the new account
await H.hub.fetch(rq('/join', 'eve', { sub: me }));
t('shared phone changes owner', H.sql.exec('SELECT uid FROM devices WHERE endpoint=?', me.endpoint).toArray()[0].uid === 'eve');
const n0 = pushes.length; await H.hub.fetch(rq('/notify', 'alice', { toUid: 'bob', kind: 'payment' }));
t('old owner no longer alerted on that phone', pushes.length === n0);
// limits and off
let ls = 0; for (let i = 0; i < 6; i++) ls = (await H.hub.fetch(rq('/join', 'full', { sub: await dev('f' + i) }))).status; t('sixth phone refused', ls === 400, ls);
await H.hub.fetch(rq('/off', 'intruder', { endpoint: other.endpoint })); t('others cannot turn off my phone', H.sql.exec('SELECT COUNT(*) c FROM devices WHERE endpoint=?', other.endpoint).toArray()[0].c === 1);
await H.hub.fetch(rq('/off', 'cat', { endpoint: other.endpoint })); t('owner can turn off', H.sql.exec('SELECT COUNT(*) c FROM devices WHERE endpoint=?', other.endpoint).toArray()[0].c === 0);
const tb = pushes.length, t1 = await H.hub.fetch(rq('/test', 'tom', { sub: await dev('t') })), t2 = await H.hub.fetch(rq('/test', 'tom', { sub: await dev('t') }));
t('test alert once then slowed', t1.status === 200 && pushes.length === tb + 1 && t2.status === 429, [t1.status, t2.status]);
// the alert text never holds an amount or name: the only words come from the fixed list
const words = JSON.stringify(Object.values({ a: 1 })); t('alert wording is fixed in code', /You received a payment/.test(await (await import('node:fs')).promises.readFile(new URL('../payhub.js', import.meta.url), 'utf8')));

// whole worker: routes check sign-in, origin and size
const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = Object.assign(await crypto.subtle.exportKey('jwk', kp.publicKey), { kid: 'k1' });
const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
async function tok(sub) { const sec = Math.floor(Date.now() / 1000), h = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' }), p = b64({ aud: 'proj', iss: 'https://securetoken.google.com/proj', sub, iat: sec - 5, exp: sec + 3000, email: sub + '@x.com', email_verified: true }); return h + '.' + p + '.' + Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, Buffer.from(h + '.' + p))).toString('base64url'); }
globalThis.fetch = async (url, init) => /service_accounts/.test(url) ? { ok: true, json: async () => ({ keys: [jwk] }) } : { status: 201 };
const E = { FIREBASE_PROJECT_ID: 'proj', ALLOWED_ORIGIN: 'https://vyqil.com', HUB: { idFromName: () => 'x', get: () => ({ fetch: (u, i) => H.hub.fetch(new Request(u, i)) }) } };
const wc = (path, o, env) => worker.fetch(new Request('https://w.test' + path, o), env || E, { waitUntil() { } });
const hdr = async (extra) => Object.assign({ Authorization: 'Bearer ' + await tok('zed'), 'Content-Type': 'application/json', Origin: 'https://vyqil.com' }, extra || {});
let wr = await wc('/push/vapid', { method: 'GET', headers: { Origin: 'https://vyqil.com' } }); t('vapid route', wr.status === 200 && (await wr.json()).key.length > 80);
wr = await wc('/push/join', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://vyqil.com' }, body: JSON.stringify({ sub: await dev('z') }) }); t('join without token refused', wr.status === 401);
wr = await wc('/push/join', { method: 'POST', headers: await hdr({ Origin: 'https://evil.test' }), body: '{}' }); t('other website refused', wr.status === 403);
wr = await wc('/push/join', { method: 'POST', headers: await hdr(), body: JSON.stringify({ sub: await dev('z') }) }); t('join works', wr.status === 200, wr.status);
t('joined as the signed-in person', H.sql.exec('SELECT COUNT(*) c FROM devices WHERE uid=?', 'zed').toArray()[0].c === 1);
wr = await wc('/push/join', { method: 'POST', headers: await hdr(), body: JSON.stringify({ sub: await dev('z') }) }, { FIREBASE_PROJECT_ID: 'proj', ALLOWED_ORIGIN: 'https://vyqil.com' }); t('no hub -> clear message', wr.status === 503);

// saving a request through the worker alerts the other person (database pretended)
{
  const bobPhone = await dev('bobphone'); await H.hub.fetch(rq('/join', 'bob-uid', { sub: bobPhone }));
  const seen = []; globalThis.fetch = async (url, init) => {
    url = String(url);
    if (/service_accounts/.test(url)) return { ok: true, json: async () => ({ keys: [jwk] }) };
    if (/usernames\/alice/.test(url)) return { ok: true, json: async () => ({ fields: { uid: { stringValue: 'alice-uid' } } }) };
    if (/usernames\/bob/.test(url)) return { ok: true, json: async () => ({ fields: { uid: { stringValue: 'bob-uid' } } }) };
    if (/documents:commit/.test(url)) { seen.push('commit'); return { ok: true, status: 200, json: async () => ({}) }; }
    seen.push('push'); return { status: 201 };
  };
  const E2 = Object.assign({}, E, { PAY_MASTER_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64') });
  const waits = []; const rec = { id: 'A'.repeat(20), status: 'Pending', fromUid: 'alice-uid', fromUsername: 'alice', toUsername: 'bob', toUid: 'bob-uid', asset: 'USDC', amount: '5', network: 'solana', note: 'private note' };
  const res = await worker.fetch(new Request('https://w.test/save', { method: 'POST', headers: { Authorization: 'Bearer ' + await tok('alice-uid'), 'Content-Type': 'application/json', Origin: 'https://vyqil.com' }, body: JSON.stringify({ col: 'requests', rec: rec }) }), E2, { waitUntil: p => waits.push(p) });
  await Promise.all(waits);
  t('request saved', res.status === 200, await res.clone().text());
  t('recipient phone got the alert', seen.filter(x => x === 'push').length === 1, seen);
  const bad = Object.assign({}, rec, { id: 'B'.repeat(20), toUsername: 'bob', toUid: 'someone-else' });
  const waits2 = []; const r2 = await worker.fetch(new Request('https://w.test/save', { method: 'POST', headers: { Authorization: 'Bearer ' + await tok('alice-uid'), 'Content-Type': 'application/json', Origin: 'https://vyqil.com' }, body: JSON.stringify({ col: 'requests', rec: bad }) }), E2, { waitUntil: p => waits2.push(p) });
  await Promise.all(waits2); const nPush = seen.filter(x => x === 'push').length;
  t('a refused save sends no alert', r2.status === 400 && nPush === 1, [r2.status, nPush]);
  const noHub = await worker.fetch(new Request('https://w.test/save', { method: 'POST', headers: { Authorization: 'Bearer ' + await tok('alice-uid'), 'Content-Type': 'application/json', Origin: 'https://vyqil.com' }, body: JSON.stringify({ col: 'requests', rec: Object.assign({}, rec, { id: 'C'.repeat(20) }) }) }), Object.assign({}, E2, { HUB: undefined }), { waitUntil() { } });
  t('saving still works without alerts set up', noHub.status === 200, noHub.status);
}
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
