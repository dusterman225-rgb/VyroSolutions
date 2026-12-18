import { webcrypto } from 'node:crypto';
import { localIntent, extractWhen, fmtLocal } from '../src/local.js';
import { validateActions, validateAnswer, cleanContext } from '../src/schema.js';
import { chat } from '../src/gateway.js';
import { whoIs, resetKeyCache } from '../src/auth.js';
import worker from '../src/worker.js';
import { PushHub } from '../src/pushhub.js';
import { DatabaseSync } from 'node:sqlite';
const crypto = globalThis.crypto || webcrypto;
let pass = 0, fail = 0;
const t = (name, ok, extra) => { if (ok) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };

// 2026-12-16 18:55 in Los Angeles (UTC-8 -> tz 480)
const NOW = Date.UTC(2026, 11, 17, 2, 55), TZ = 480;
const la = (d, h, m) => Date.UTC(2026, 11, d, h, m || 0) + TZ * 60000;

// ---- quick commands ----
let r = localIntent('remind me to call Sam tomorrow at 3pm', NOW, TZ, {});
t('remind tomorrow 3pm', r && r.actions[0].args.dueAt === la(17, 15) && r.actions[0].args.title === 'Call Sam', r);
t('remind shows exact time', r && /Thu, Dec 17, 3:00 PM/.test(r.reply), r && r.reply);
r = localIntent('remind me in 2 hours to stretch', NOW, TZ, {});
t('remind in 2 hours', r && r.actions[0].args.dueAt === NOW + 7200000 && r.actions[0].args.title === 'Stretch', r);
r = localIntent('add task buy milk', NOW, TZ, {});
t('add task', r && r.actions[0].args.title === 'Buy milk' && r.actions[0].args.dueAt === undefined, r);
r = localIntent('Add a task: pay rent on friday', NOW, TZ, {});
t('task with weekday', r && r.actions[0].args.title === 'Pay rent' && r.actions[0].args.dueAt === la(18, 9), r);
r = localIntent('remind me at 5 to leave', NOW, TZ, {});
t('at 5 passed -> next day 5pm', r && r.actions[0].args.dueAt === la(17, 17), r);
r = localIntent('remind me today at 9am to stretch', NOW, TZ, {});
t('past today is refused, no action', r && r.actions.length === 0 && /passed/.test(r.reply), r);
r = localIntent('remind me to stretch', NOW, TZ, {});
t('no time asks when', r && r.actions.length === 0 && /When/.test(r.reply), r);
r = localIntent('remind me at 25:00 to x', NOW, TZ, {});
t('bad clock', r && r.actions.length === 0, r);
const ctx = { tasks: [{ id: 'a1', title: 'Pay rent', done: false, dueAt: la(18, 9) }, { id: 'a2', title: 'Call Sam', done: false }, { id: 'a3', title: 'Call mom', done: false }, { id: 'a4', title: 'Old', done: true }] };
r = localIntent('mark pay rent as done', NOW, TZ, ctx);
t('complete one', r && r.actions[0].type === 'task.complete' && r.actions[0].args.id === 'a1', r);
r = localIntent('done with call', NOW, TZ, ctx);
t('ambiguous completes nothing', r && r.actions.length === 0 && /Which/.test(r.reply), r);
r = localIntent('finished old', NOW, TZ, ctx);
t('done tasks are not matched', r && r.actions.length === 0, r);
r = localIntent('what are my tasks', NOW, TZ, ctx);
t('list tasks', r && /3 open tasks/.test(r.reply) && /Pay rent \(Fri, Dec 18, 9:00 AM\)/.test(r.reply), r && r.reply);
r = localIntent('remember that I am allergic to peanuts', NOW, TZ, {});
t('remember proposes only', r && r.actions[0].type === 'memory.propose' && /approve/.test(r.reply), r);
t('chat falls through to AI', localIntent('hello there, how are you?', NOW, TZ, {}) === null);
t('fmtLocal', fmtLocal(la(17, 15), TZ) === 'Thu, Dec 17, 3:00 PM', fmtLocal(la(17, 15), TZ));
t('far future refused', extractWhen('in 900 days', NOW, TZ).error);

// ---- the model's answer is checked, never trusted ----
const L1 = [
  { type: 'task.create', args: { title: ' Buy milk ', dueAt: NOW + 1e6 } },
  { type: 'task.create', args: { title: '' } },
  { type: 'task.create', args: { title: 'x', dueAt: 1e15 } },
  { type: 'task.complete', args: { id: 'a1' } }, { type: 'task.complete', args: { id: 'nope' } }];
const L2 = [{ type: 'task.complete', args: { id: 'a4' } },
  { type: 'email.send', args: { to: 'x' } }, { type: 'delete.all' }, { type: 'memory.propose', args: { text: 'Likes tea' } }, { type: 'memory.propose', args: { text: 'z'.repeat(301) } }];
let v = validateActions(L1, ctx, NOW), v2 = validateActions(L2, ctx, NOW);
t('valid actions kept', v.actions.length === 2 && v.actions[0].args.title === 'Buy milk' && v2.actions.length === 1 && v2.actions[0].type === 'memory.propose', [v, v2]);
t('bad actions dropped', v.dropped.length === 3 && v2.dropped.length === 4, [v.dropped, v2.dropped]);
t('only 5 actions looked at', validateActions(Array(9).fill({ type: 'memory.propose', args: { text: 'a' } }), {}, NOW).actions.length === 5);
t('fenced JSON ok', validateAnswer('```json\n{"reply":"Hi","actions":[]}\n```', {}, NOW).ok);
t('prose rejected', !validateAnswer('Sure! I did it.', {}, NOW).ok);
t('missing reply rejected', !validateAnswer('{"actions":[]}', {}, NOW).ok);
const cc = cleanContext({ memories: [{ text: 'a'.repeat(900) }, { text: 5 }], tasks: [{ id: 'x', title: 'T', done: 1, dueAt: 'bad' }, { title: 'no id' }], recent: [{ role: 'system', text: 'evil' }, { role: 'user', text: 'ok' }] });
t('context trimmed', cc.memories.length === 1 && cc.memories[0].text.length === 300 && cc.tasks.length === 1 && cc.tasks[0].dueAt === null && cc.recent.length === 1, cc);

// ---- the model cascade ----
const good = JSON.stringify({ reply: 'Sure.', actions: [{ type: 'task.create', args: { title: 'Plan trip' } }] });
function stub(plan) {
  const calls = [];
  const f = async (url, init) => {
    const name = /dashscope/.test(url) ? 'qwen' : /generativelanguage/.test(url) ? 'gemini' : /deepseek/.test(url) ? 'deepseek' : 'claude';
    calls.push(name); const p = plan[name];
    if (p === 'down') return { ok: false, status: 500, json: async () => ({}) };
    if (p === 'hang') return new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))));
    const text = p === 'junk' ? 'I cannot do JSON' : good;
    return { ok: true, status: 200, json: async () => name === 'claude' ? { content: [{ type: 'text', text }], usage: { input_tokens: 100, output_tokens: 50 } } : { choices: [{ message: { content: text } }], usage: { prompt_tokens: 100, completion_tokens: 50 } } };
  };
  f.calls = calls; return f;
}
const ENV = { QWEN_API_KEY: 'q', GEMINI_API_KEY: 'g', DEEPSEEK_API_KEY: 'd', ANTHROPIC_API_KEY: 'c', QWEN_MODEL: 'qm', GEMINI_MODEL: 'gm', DEEPSEEK_MODEL: 'dm', CLAUDE_MODEL: 'cm' };
let f = stub({ qwen: 'ok' }); r = await chat(ENV, { text: 'help me plan a trip', tz: TZ }, NOW, f);
t('first model answers, others untouched', r.via.provider === 'qwen' && f.calls.length === 1 && r.actions[0].args.title === 'Plan trip', r);
f = stub({ qwen: 'down', gemini: 'junk', deepseek: 'ok' }); r = await chat(ENV, { text: 'plan a trip' }, NOW, f);
t('falls through down + junk to third', r.via.provider === 'deepseek' && f.calls.join() === 'qwen,gemini,deepseek', f.calls);
t('rejected answer still costed', r.spent.length === 2 && r.spent[0].provider === 'gemini' && r.spent[0].costUsd > 0, r.spent);
f = stub({ qwen: 'down', gemini: 'down', deepseek: 'down', claude: 'ok' }); r = await chat(ENV, { text: 'plan a trip' }, NOW, f);
t('claude is the last fallback', r.via.provider === 'claude' && f.calls.length === 4, f.calls);
f = stub({ qwen: 'down', gemini: 'down', deepseek: 'down', claude: 'down' }); r = await chat(ENV, { text: 'plan a trip' }, NOW, f);
t('all fail -> honest error, no answer made up', r.error === 'ai-unavailable' && !r.reply, r);
r = await chat({}, { text: 'plan a trip' }, NOW, stub({}));
t('no keys -> not set up', r.error === 'ai-not-set-up', r);
r = await chat({}, { text: 'add task buy milk' }, NOW, stub({}));
t('quick command works with no AI', r.actions[0].args.title === 'Buy milk', r);
f = stub({ qwen: 'ok' }); r = await chat(ENV, { text: 'plan a trip' }, NOW, f, async () => false);
t('daily limit stops before any paid call', r.error === 'daily-limit' && f.calls.length === 0, r);
f = stub({ qwen: 'ok' }); r = await chat(ENV, { text: 'add task buy milk' }, NOW, f, async () => false);
t('quick commands ignore the daily limit', !r.error && f.calls.length === 0, r);
f = stub({ qwen: 'hang', gemini: 'ok' }); const e2 = Object.assign({}, ENV);
const t0 = Date.now(); r = await Promise.race([chat(e2, { text: 'plan a trip' }, NOW, f), new Promise(res => setTimeout(() => res({ timeout: true }), 30000))]);
t('a hung model times out and the next answers', r.via && r.via.provider === 'gemini' && Date.now() - t0 < 25000, r);
f = stub({ gemini: 'ok' }); r = await chat(Object.assign({}, ENV, { CASCADE: 'gemini,qwen' }), { text: 'plan a trip' }, NOW, f);
t('order comes from settings', r.via.provider === 'gemini' && f.calls.length === 1);

// ---- sign-in token check ----
const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = Object.assign(await crypto.subtle.exportKey('jwk', kp.publicKey), { kid: 'k1' });
const b64u = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
async function token(claims, kid, key) {
  const h = b64u({ alg: 'RS256', kid: kid || 'k1', typ: 'JWT' }), p = b64u(claims);
  const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key || kp.privateKey, Buffer.from(h + '.' + p))).toString('base64url');
  return h + '.' + p + '.' + sig;
}
const PID = 'asst-test', sec = Math.floor(Date.now() / 1000);
const okClaims = { aud: PID, iss: 'https://securetoken.google.com/' + PID, sub: 'user1', iat: sec - 10, exp: sec + 3600, email_verified: true };
const jwksFetch = async () => ({ ok: true, json: async () => ({ keys: [jwk] }) });
const reqWith = tk => new Request('https://x.test/api/chat', { headers: { Authorization: 'Bearer ' + tk } });
const E1 = { FIREBASE_PROJECT_ID: PID };
t('good token', (await whoIs(reqWith(await token(okClaims)), E1, jwksFetch)).uid === 'user1');
resetKeyCache();
t('wrong project refused', (await whoIs(reqWith(await token(Object.assign({}, okClaims, { aud: 'other' }))), E1, jwksFetch)) === null);
t('expired refused', (await whoIs(reqWith(await token(Object.assign({}, okClaims, { exp: sec - 5 }))), E1, jwksFetch)) === null);
const kp2 = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
t('wrong signing key refused', (await whoIs(reqWith(await token(okClaims, 'k1', kp2.privateKey)), E1, jwksFetch)) === null);
const good1 = await token(okClaims), parts = good1.split('.');
t('tampered claims refused', (await whoIs(reqWith(parts[0] + '.' + b64u(Object.assign({}, okClaims, { sub: 'admin' })) + '.' + parts[2]), E1, jwksFetch)) === null);
t('alg none refused', (await whoIs(reqWith(b64u({ alg: 'none', kid: 'k1' }) + '.' + parts[1] + '.'), E1, jwksFetch)) === null);
t('project not set refused', (await whoIs(reqWith(good1), {}, jwksFetch)) === null);

// ---- the whole worker ----
globalThis.fetch = async (url, init) => /googleapis.com\/service_accounts/.test(url) ? jwksFetch() : { ok: false, status: 500, json: async () => ({}) };
resetKeyCache();
const W = { FIREBASE_PROJECT_ID: PID, ASSETS: { fetch: async () => new Response('page') } };
const call = (path, o, env) => worker.fetch(new Request('https://app.test' + path, o), env || W);
let res = await call('/api/health'); let j = await res.json();
t('health', res.status === 200 && j.ok && j.projectSet && Array.isArray(j.models) && !JSON.stringify(j).match(/KEY|secret/i), j);
res = await call('/'); t('app pages come from assets', (await res.text()) === 'page');
res = await call('/api/chat', { method: 'POST', body: '{}' }); t('no token -> 401', res.status === 401);
const H = async (extra) => Object.assign({ Authorization: 'Bearer ' + await token(Object.assign({}, okClaims, { sub: 'u-' + Math.random() })), 'Content-Type': 'application/json' }, extra || {});
res = await call('/api/chat', { method: 'POST', headers: await H(), body: JSON.stringify({ text: 'add task buy milk', tz: 480 }) }); j = await res.json();
t('signed-in quick command', res.status === 200 && j.actions[0].args.title === 'Buy milk', j);
res = await call('/api/chat', { method: 'POST', headers: await H({ Origin: 'https://evil.test' }), body: JSON.stringify({ text: 'hi' }) });
t('other website refused', res.status === 403);
res = await call('/api/chat', { method: 'POST', headers: await H({ Origin: 'https://app.test' }), body: JSON.stringify({ text: 'add task a' }) });
t('own website allowed', res.status === 200);
res = await call('/api/chat', { method: 'POST', headers: await H({ 'Content-Length': '90000' }), body: '{}' }); t('oversize -> 413', res.status === 413);
res = await call('/api/chat', { method: 'POST', headers: await H(), body: 'not json' }); t('bad json -> 400', res.status === 400);
res = await call('/api/chat', { method: 'POST', headers: await H(), body: JSON.stringify({ text: '' }) }); t('empty -> 400', res.status === 400);
res = await call('/api/chat', { method: 'POST', headers: await H(), body: JSON.stringify({ text: 'how is the weather' }) }); j = await res.json();
t('AI not connected message', res.status === 503 && j.error === 'ai-not-set-up', j);
res = await call('/api/nothing'); t('unknown api -> 404', res.status === 404);
// per-minute limit: one person, 15 quick commands
const hdr = await H(); let c429 = 0;
for (let i = 0; i < 15; i++) { const q = await call('/api/chat', { method: 'POST', headers: hdr, body: JSON.stringify({ text: 'add task t' + i }) }); if (q.status === 429) c429++; }
t('per-minute limit', c429 === 3, c429);
// daily limit with a model connected
globalThis.fetch = async (url) => /googleapis.com\/service_accounts/.test(url) ? jwksFetch() : { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: good } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }) };
const W2 = Object.assign({}, W, { QWEN_API_KEY: 'q', QWEN_MODEL: 'm', CASCADE: 'qwen', DAILY_FREE_REQUESTS: '2' });
const hdr2 = await H(); const st = [];
for (let i = 0; i < 3; i++) st.push((await call('/api/chat', { method: 'POST', headers: hdr2, body: JSON.stringify({ text: 'help me plan' + i }) }, W2)).status);
t('daily limit', st.join() === '200,200,429', st);

// ---- notes and briefing ----
r = localIntent('note: buy a gift for Mia', NOW, TZ, {});
t('note command', r && r.actions[0] && r.actions[0].type === 'note.create' && r.actions[0].args.text === 'buy a gift for Mia', r);
r = localIntent('add a note that the gate code is 4411', NOW, TZ, {});
t('add a note that', r && r.actions[0] && r.actions[0].args.text === 'the gate code is 4411', r);
t('"notes" alone is not a command', localIntent('notes', NOW, TZ, {}) === null);
const bctx = { tasks: [
  { id: 'a', title: 'Late thing', done: false, dueAt: la(15, 12) },
  { id: 'b', title: 'Today thing', done: false, dueAt: la(16, 21) },
  { id: 'c', title: 'Soon thing', done: false, dueAt: la(19, 10) },
  { id: 'd', title: 'No date', done: false, dueAt: null },
  { id: 'e', title: 'Finished', done: true, dueAt: la(16, 20) }] };
r = localIntent('briefing', NOW, TZ, bctx);
t('briefing sections', r && /Overdue \(1\)/.test(r.reply) && /Late thing/.test(r.reply) && /Today \(1\)/.test(r.reply) && /Today thing/.test(r.reply) && /Next 7 days \(1\)/.test(r.reply) && /1 task with no date/.test(r.reply) && !/Finished/.test(r.reply), r && r.reply);
t('briefing empty', /Nothing is open/.test(localIntent("what's my day", NOW, TZ, { tasks: [] }).reply));
t('briefing has no actions', r.actions.length === 0);
let nv = validateActions([{ type: 'note.create', args: { text: 'hello', title: 'T' } }, { type: 'note.create', args: { text: 'x'.repeat(1001) } }, { type: 'note.create', args: {} }], {}, NOW);
t('note.create validated', nv.actions.length === 1 && nv.actions[0].args.title === 'T' && nv.dropped.length === 2, nv);
const cc2 = cleanContext({ notes: [{ title: 't', text: 'y'.repeat(900) }, { text: 5 }, null, { text: 'ok' }] });
t('notes context limited', cc2.notes.length === 2 && cc2.notes[0].text.length === 400, cc2.notes.length);

// ---- phone alerts (the reminder hub) ----
function makeHub() {
  const db = new DatabaseSync(':memory:'); let alarm = null;
  const sql = { exec(q, ...p) { const st = db.prepare(q); if (/^\s*select/i.test(q)) return { toArray: () => st.all(...p).map(x => Object.assign({}, x)) }; st.run(...p); return { toArray: () => [] }; } };
  return { hub: new PushHub({ storage: { sql, getAlarm: async () => alarm, setAlarm: async (x) => { alarm = x; } } }, {}), alarm: () => alarm, sql };
}
async function newDevice(n) {
  const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return { endpoint: 'https://push.test/' + n, keys: { p256dh: Buffer.from(await crypto.subtle.exportKey('raw', k.publicKey)).toString('base64url'), auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url') } };
}
const hreq = (path, uid, body) => new Request('https://hub' + path, { method: 'POST', headers: uid ? { 'x-uid': uid } : {}, body: typeof body === 'string' ? body : JSON.stringify(body || {}) });
{
  const H1 = makeHub(), now0 = Date.now(), pushes = []; let pushStatus = 201;
  globalThis.fetch = async (url, init) => { pushes.push({ url: String(url), auth: init && init.headers && init.headers.Authorization }); return { status: pushStatus }; };
  const vj = await (await H1.hub.fetch(new Request('https://hub/vapid'))).json();
  t('push key made', typeof vj.key === 'string' && vj.key.length > 80);
  t('push key stays the same', (await (await H1.hub.fetch(new Request('https://hub/vapid'))).json()).key === vj.key);
  const d1 = await newDevice('a');
  t('no sign-in refused', (await H1.hub.fetch(hreq('/sync', null, { sub: d1 }))).status === 401);
  t('bad subscription refused', (await H1.hub.fetch(hreq('/sync', 'u1', { sub: { endpoint: 'http://x', keys: {} } }))).status === 400);
  let rr = await (await H1.hub.fetch(hreq('/sync', 'u1', { sub: d1, items: [
    { id: 'due|1', at: now0 + 2000, title: 'Reminder', body: 'Call Sam' }, { id: 'far|1', at: now0 + 3600000, title: 'Reminder', body: 'Later' },
    { id: 'x'.repeat(90), at: now0 + 2000 }, { id: 'old|1', at: now0 - 600000 }, { id: 'toofar', at: now0 + 40 * 86400000 }, { id: 'nan', at: 'soon' }] }))).json();
  t('only good reminders queued', rr.queued === 2, rr);
  t('wake-up planned for the first reminder', H1.alarm() != null && H1.alarm() <= now0 + 3000 && H1.alarm() >= now0, H1.alarm() - now0);
  await H1.hub.alarm();
  t('due reminder sent to the phone', pushes.length === 1 && pushes[0].url === d1.endpoint && /^vapid t=/.test(pushes[0].auth || ''), pushes);
  t('later reminder still waiting', H1.sql.exec('SELECT COUNT(*) c FROM rem').toArray()[0].c === 1);
  rr = await (await H1.hub.fetch(hreq('/sync', 'u1', { sub: d1, items: [{ id: 'due|1', at: now0 + 2000, title: 'Reminder', body: 'Call Sam' }] }))).json();
  t('a sent reminder is not sent twice', rr.queued === 0, rr);
  // a phone that unsubscribed is forgotten
  const d2 = await newDevice('b'); await H1.hub.fetch(hreq('/sync', 'u2', { sub: d2, items: [{ id: 'g|1', at: Date.now() + 1500, title: 'Reminder', body: 'x' }] }));
  pushStatus = 410; await H1.hub.alarm();
  t('gone phone is removed', H1.sql.exec('SELECT COUNT(*) c FROM devices WHERE endpoint=?', d2.endpoint).toArray()[0].c === 0);
  pushStatus = 201;
  // a phone handed to someone else does not keep the old owner's reminders
  const d3 = await newDevice('c'); await H1.hub.fetch(hreq('/sync', 'u3', { sub: d3, items: [{ id: 'p|1', at: Date.now() + 600000, title: 'Reminder', body: 'private' }] }));
  await H1.hub.fetch(hreq('/sync', 'u4', { sub: d3, items: [] }));
  t('shared phone: old owner reminders dropped', H1.sql.exec('SELECT COUNT(*) c FROM rem WHERE endpoint=?', d3.endpoint).toArray()[0].c === 0 && H1.sql.exec('SELECT uid FROM devices WHERE endpoint=?', d3.endpoint).toArray()[0].uid === 'u4');
  // device limit
  let lastS = 0; for (let i = 0; i < 6; i++) lastS = (await H1.hub.fetch(hreq('/sync', 'u5', { sub: await newDevice('m' + i), items: [] }))).status;
  t('sixth phone refused', lastS === 400, lastS);
  // turning off
  const d6 = await newDevice('o'); await H1.hub.fetch(hreq('/sync', 'u6', { sub: d6, items: [{ id: 'o|1', at: Date.now() + 600000 }] }));
  await H1.hub.fetch(hreq('/off', 'intruder', { endpoint: d6.endpoint }));
  t('someone else cannot turn off my phone', H1.sql.exec('SELECT COUNT(*) c FROM devices WHERE endpoint=?', d6.endpoint).toArray()[0].c === 1);
  await H1.hub.fetch(hreq('/off', 'u6', { endpoint: d6.endpoint }));
  t('owner turns it off', H1.sql.exec('SELECT COUNT(*) c FROM devices WHERE endpoint=?', d6.endpoint).toArray()[0].c === 0 && H1.sql.exec('SELECT COUNT(*) c FROM rem WHERE endpoint=?', d6.endpoint).toArray()[0].c === 0);
  // test alert and its rate limit
  const d7 = await newDevice('t'), before = pushes.length;
  const t1 = await H1.hub.fetch(hreq('/test', 'u7', { sub: d7 })), t2 = await H1.hub.fetch(hreq('/test', 'u7', { sub: d7 }));
  t('test alert sent once, then slowed', t1.status === 200 && pushes.length === before + 1 && t2.status === 429, [t1.status, t2.status]);
  // through the whole worker
  const WH = { FIREBASE_PROJECT_ID: PID, HUB: { idFromName: () => 'x', get: () => ({ fetch: (u, i) => H1.hub.fetch(new Request(u, i)) }) } };
  globalThis.fetch = async (url) => /googleapis.com\/service_accounts/.test(url) ? jwksFetch() : { status: 201 };
  resetKeyCache();
  const wc = (path, o, env) => worker.fetch(new Request('https://app.test' + path, o), env || WH);
  let wr = await wc('/api/push/vapid'); t('vapid route', wr.status === 200 && (await wr.json()).key === vj.key);
  wr = await wc('/api/push/sync', { method: 'POST', body: '{}' }); t('sync needs sign-in', wr.status === 401);
  const dd = await newDevice('w');
  wr = await wc('/api/push/sync', { method: 'POST', headers: await H(), body: JSON.stringify({ sub: dd, items: [{ id: 'w|1', at: Date.now() + 600000, title: 'Reminder', body: 'Hi' }] }) }); j = await wr.json();
  t('sync route works', wr.status === 200 && j.queued === 1, j);
  wr = await wc('/api/push/sync', { method: 'POST', headers: await H({ Origin: 'https://evil.test' }), body: '{}' }); t('sync from other website refused', wr.status === 403);
  wr = await wc('/api/push/sync', { method: 'POST', headers: await H(), body: 'x'.repeat(61000) }); t('sync too big refused', wr.status === 413);
  wr = await wc('/api/push/sync', { method: 'POST', headers: await H() , body: '{}' }, { FIREBASE_PROJECT_ID: PID }); t('no hub -> clear message', wr.status === 503 && (await wr.json()).error === 'push-not-set-up');
}

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
