import { whoIs, lastFail } from './auth.js';
import { chat } from './gateway.js';
import { configured, PRICES_VERSION } from './providers.js';
import { meterState, meterAdd, voiceUsed, voiceAdd } from './meter.js';
import { transcribe, MAX_SECONDS, cleanLang, cleanHint } from './stt.js';
import { scan, scanReady, MAX_IMAGE_B64 } from './scan.js';
import { tfaRoute, checkProof } from './tfa.js';

const SAFE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
function out(obj, status, extra) { return new Response(JSON.stringify(obj), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json' }, SAFE, extra || {}) }); }

// The app and this API share one address, so a browser call from another website is refused unless it is listed in ALLOWED_ORIGIN.
function originOk(req, env, url) {
  const o = req.headers.get('Origin'); if (!o) return true;
  return o === url.origin || String(env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean).indexOf(o) >= 0;
}

// Fair-use counters. In memory per server (best effort); if a KV namespace named USAGE is connected, the daily count is kept there too.
const mem = { min: new Map(), day: new Map() };
function perMinuteOk(uid, now) {
  const a = (mem.min.get(uid) || []).filter(t => now - t < 60000);
  if (a.length >= 12) { mem.min.set(uid, a); return false; }
  a.push(now); mem.min.set(uid, a);
  if (mem.min.size > 5000) mem.min.clear();
  return true;
}
async function takeDaily(env, uid, now) {
  const limit = Math.max(1, +env.DAILY_FREE_REQUESTS || 40), day = new Date(now).toISOString().slice(0, 10), key = 'd:' + uid + ':' + day;
  let n = mem.day.get(key) || 0;
  if (env.USAGE) { try { n = Math.max(n, +(await env.USAGE.get(key)) || 0); } catch (e) { /* use the in-memory count */ } }
  if (n >= limit) return false;
  n++; mem.day.set(key, n); if (mem.day.size > 20000) mem.day.clear();
  if (env.USAGE) { try { await env.USAGE.put(key, String(n), { expirationTtl: 172800 }); } catch (e) { /* ignore */ } }
  return true;
}

// Two-step sign-in (authenticator app). Records live in the alert database (the HUB Durable Object).
function tfaStore(env) {
  const hub = env.HUB.get(env.HUB.idFromName('tfa'));
  return async function (op, uid, v) { const r = await hub.fetch('https://hub/tfa', { method: 'POST', headers: { 'x-uid': 'tfa' }, body: JSON.stringify({ op: op, uid: uid, v: v }) }); return (await r.json()).v; };
}
// The owner accounts allowed to use backups: ADMIN_EMAILS (a plain setting, not a secret) lists their sign-in emails, separated by commas.
function adminOk(env, who) {
  const list = String(env.ADMIN_EMAILS || '').toLowerCase().split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  return !!(who && who.verified && who.email && list.indexOf(who.email) >= 0);
}
// True when this person has two-step sign-in on and the request does not carry a valid proof.
async function tfaLocked(env, me, req) {
  if (!env.TFA_MASTER_KEY || !env.HUB) return false;   // not switched on for the server: nobody is locked out
  const rec = await tfaStore(env)('get', me.uid);
  return !!(rec && rec.on && !(await checkProof(env, me.uid, req.headers.get('X-Vq-2fa'))));
}
const LOCKED_REPLY = { error: '2fa-required', detail: 'Enter your two-step code again.' };

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
    if (req.method === 'OPTIONS') {
      const o = req.headers.get('Origin');
      return new Response(null, { status: 204, headers: originOk(req, env, url) && o ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Vq-2fa', 'Vary': 'Origin' } : {} });
    }
    if (!originOk(req, env, url)) return out({ error: 'origin' }, 403);
    const cors = req.headers.get('Origin') && req.headers.get('Origin') !== url.origin ? { 'Access-Control-Allow-Origin': req.headers.get('Origin'), 'Vary': 'Origin' } : {};

    if (url.pathname === '/api/health' && req.method === 'GET')
      return out({ ok: true, service: 'vyqil-personal', twoStep: { code: true, ready: !!env.TFA_MASTER_KEY }, projectSet: !!env.FIREBASE_PROJECT_ID && !/^REPLACE/.test(env.FIREBASE_PROJECT_ID), projectId: String(env.FIREBASE_PROJECT_ID || '').slice(0, 60), models: configured(env), pricesVersion: PRICES_VERSION, stt: !!env.AI }, 200, cors);

    if (url.pathname === '/api/chat' && req.method === 'POST') {
      const me = await whoIs(req, env);
      if (!me) return out({ error: 'sign-in', why: lastFail }, 401, cors);
      if (await tfaLocked(env, me, req)) return out(LOCKED_REPLY, 401, cors);
      const now = Date.now();
      if (!perMinuteOk(me.uid, now)) return out({ error: 'slow-down', message: 'Slow down a little and try again in a minute.' }, 429, cors);
      if (Number(req.headers.get('Content-Length') || 0) > 40000) return out({ error: 'too-big' }, 413, cors);
      let body; try { body = await req.json(); } catch (e) { return out({ error: 'bad-request' }, 400, cors); }
      if (!body || typeof body !== 'object') return out({ error: 'bad-request' }, 400, cors);
      const gate = async () => { if (env.METER) { const s = await meterState(env, me.uid, now); return s.used >= s.total ? 'tokens' : true; } return takeDaily(env, me.uid, now); };
      const r = await chat(env, body, now, fetch, gate);
      if (r.error === 'empty') return out({ error: 'bad-request' }, 400, cors);
      if (env.METER) { try { const t = (r.spent || []).reduce((a, u) => a + (u.inTok | 0) + (u.outTok | 0), 0); await meterAdd(env, me.uid, now, t); r.tokens = await meterState(env, me.uid, now); } catch (e) { /* the answer still goes out */ } }
      const status = (r.error === 'daily-limit' || r.error === 'tokens-out') ? 429 : r.error ? 503 : 200;
      return out(r, status, cors);
    }
    if (url.pathname === '/api/transcribe' && req.method === 'POST') {
      if (!env.AI) return out({ error: 'stt-not-set-up', message: 'Voice typing is not set up on the server yet.' }, 503, cors);
      const me = await whoIs(req, env);
      if (!me) return out({ error: 'sign-in', why: lastFail }, 401, cors);
      if (await tfaLocked(env, me, req)) return out(LOCKED_REPLY, 401, cors);
      const now = Date.now();
      if (!perMinuteOk('v:' + me.uid, now)) return out({ error: 'slow-down', message: 'Slow down a little and try again in a minute.' }, 429, cors);
      if (Number(req.headers.get('Content-Length') || 0) > 4200000) return out({ error: 'too-big' }, 413, cors);
      const buf = await req.arrayBuffer(); if (buf.byteLength > 4200000) return out({ error: 'too-big' }, 413, cors);
      const cap = Math.max(60, +env.VOICE_DAILY_SECONDS || 1800);
      if ((await voiceUsed(env, me.uid, now)) >= cap) return out({ error: 'voice-limit', message: 'You have used today\'s voice typing. It resets tomorrow; you can still type.' }, 429, cors);
      let r; try { r = await transcribe(env, buf, { lang: cleanLang(url.searchParams.get('lang')), hint: cleanHint(url.searchParams.get('hint')) }); } catch (e) { return out({ error: 'stt-failed' }, 502, cors); }
      if (r.error) return out({ error: r.error }, r.error === 'bad-audio' ? 400 : 422, cors);
      await voiceAdd(env, me.uid, now, r.seconds);
      return out({ ok: true, text: r.text, seconds: Math.round(r.seconds * 10) / 10 }, 200, cors);
    }
    if (url.pathname === '/api/scan' && req.method === 'POST') {
      const me = await whoIs(req, env);
      if (!me) return out({ error: 'sign-in', why: lastFail }, 401, cors);
      if (await tfaLocked(env, me, req)) return out(LOCKED_REPLY, 401, cors);
      if (!scanReady(env)) return out({ error: 'scan-not-set-up', message: 'Photo reading is not set up on the server yet. You can still type the details in.' }, 503, cors);
      const now = Date.now();
      if (!perMinuteOk('s:' + me.uid, now)) return out({ error: 'slow-down', message: 'Slow down a little and try again in a minute.' }, 429, cors);
      if (Number(req.headers.get('Content-Length') || 0) > MAX_IMAGE_B64 + 2000) return out({ error: 'too-big' }, 413, cors);
      let body; try { body = await req.json(); } catch (e) { return out({ error: 'bad-request' }, 400, cors); }
      if (!body || typeof body !== 'object') return out({ error: 'bad-request' }, 400, cors);
      let gate; if (env.METER) { const ms = await meterState(env, me.uid, now); gate = ms.used >= ms.total ? 'tokens' : true; } else gate = await takeDaily(env, me.uid, now);
      if (gate === 'tokens') return out({ error: 'tokens-out', message: 'You have used all of this month\'s AI tokens.' }, 429, cors);
      if (gate === false) return out({ error: 'daily-limit', message: 'You have used today\'s AI requests. It resets tomorrow.' }, 429, cors);
      const r = await scan(env, ['receipt', 'warranty', 'policy'].indexOf(body.cat) >= 0 ? body.cat : 'receipt', String(body.mime || ''), body.image, fetch);
      if (env.METER && r.tokens) { try { await meterAdd(env, me.uid, now, r.tokens); } catch (e) { /* the result still goes back */ } }
      if (r.error) return out({ error: r.error, message: r.error === 'unreadable' ? 'I could not read that photo. Try again in better light, closer and flat.' : r.error === 'bad-image' ? 'That picture could not be used. Try taking it again.' : 'The photo could not be read right now. You can type the details in instead.' }, r.error === 'bad-image' ? 400 : 502, cors);
      return out({ ok: true, fields: r.fields }, 200, cors);
    }
    if (url.pathname === '/api/usage' && req.method === 'GET') {
      const me = await whoIs(req, env);
      if (!me) return out({ error: 'sign-in', why: lastFail }, 401, cors);
      if (await tfaLocked(env, me, req)) return out(LOCKED_REPLY, 401, cors);
      return out({ ok: true, tokens: env.METER ? await meterState(env, me.uid, Date.now()) : null }, 200, cors);
    }
    if (['/api/backup/check', '/api/backup/export', '/api/backup/restore'].indexOf(url.pathname) >= 0 && req.method === 'POST') {   // owner only: the two-step records of Assistant accounts
      const me = await whoIs(req, env);
      if (!me) return out({ error: 'sign-in', why: lastFail }, 401, cors);
      if (await tfaLocked(env, me, req)) return out(LOCKED_REPLY, 401, cors);
      const adm = adminOk(env, me);
      if (url.pathname === '/api/backup/check') return out({ admin: adm }, 200, cors);
      if (!adm) return out({ error: 'not-allowed', detail: 'Only the owner account can use backups.' }, 403, cors);
      if (!env.HUB) return out({ error: 'not-set-up', detail: 'Two-step storage is not set up on the server yet.' }, 503, cors);
      if (Number(req.headers.get('Content-Length') || 0) > 600000) return out({ error: 'too-big' }, 413, cors);
      let body = {}; try { body = await req.json(); } catch (e) { body = {}; }
      const hub = env.HUB.get(env.HUB.idFromName('tfa'));
      const hr = url.pathname === '/api/backup/export' ? await hub.fetch('https://hub/backup', { method: 'POST', headers: { 'x-uid': 'tfa' }, body: '{}' })
        : await hub.fetch('https://hub/restore', { method: 'POST', headers: { 'x-uid': 'tfa' }, body: JSON.stringify({ records: body && body.records, dry: !!(body && body.dry) }) });
      let hj = {}; try { hj = await hr.json(); } catch (e) { /* empty */ }
      return out(hj, hr.status, cors);
    }
    if (['/api/2fa/status', '/api/2fa/begin', '/api/2fa/enable', '/api/2fa/verify', '/api/2fa/disable'].indexOf(url.pathname) >= 0 && req.method === 'POST') {
      if (!env.HUB) return out({ error: 'not-set-up', detail: 'Two-step sign-in is not set up on the server yet.' }, 503, cors);
      const me = await whoIs(req, env);
      if (!me) return out({ error: 'sign-in', why: lastFail }, 401, cors);
      if (Number(req.headers.get('Content-Length') || 0) > 2000) return out({ error: 'too-big' }, 413, cors);
      let body; try { body = await req.json(); } catch (e) { return out({ error: 'bad-request' }, 400, cors); }
      const o2 = await tfaRoute(env, me, url.pathname.replace('/api', ''), body && typeof body === 'object' ? body : {}, tfaStore(env));
      return out(o2.body, o2.status, cors);
    }
    if (url.pathname === '/api/push/vapid' && req.method === 'GET') {
      if (!env.HUB) return out({ error: 'push-not-set-up', message: 'Phone alerts are not set up on the server yet.' }, 503, cors);
      const r = await env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub/vapid');
      return out(await r.json(), 200, cors);
    }
    if (['/api/push/sync', '/api/push/off', '/api/push/test'].indexOf(url.pathname) >= 0 && req.method === 'POST') {
      if (!env.HUB) return out({ error: 'push-not-set-up', message: 'Phone alerts are not set up on the server yet.' }, 503, cors);
      const me = await whoIs(req, env);
      if (!me) return out({ error: 'sign-in', why: lastFail }, 401, cors);
      if (await tfaLocked(env, me, req)) return out(LOCKED_REPLY, 401, cors);
      if (Number(req.headers.get('Content-Length') || 0) > 60000) return out({ error: 'too-big' }, 413, cors);
      const text = await req.text(); if (text.length > 60000) return out({ error: 'too-big' }, 413, cors);
      const r = await env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub' + url.pathname.replace('/api/push', ''), { method: 'POST', headers: { 'x-uid': me.uid }, body: text });
      let j = {}; try { j = await r.json(); } catch (e) { /* empty */ }
      return out(j, r.status, cors);
    }
    if (url.pathname === '/api/signin/ping' && req.method === 'POST') {   // new-device sign-in alert (never blocks signing in)
      if (!env.HUB) return out({ ok: true }, 200, cors);
      const me = await whoIs(req, env);
      if (!me) return out({ error: 'sign-in', why: lastFail }, 401, cors);
      if (await tfaLocked(env, me, req)) return out(LOCKED_REPLY, 401, cors);
      let body = {}; try { if (Number(req.headers.get('Content-Length') || 0) < 2000) body = await req.json(); } catch (e) { body = {}; }
      const r = await env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub/signin', { method: 'POST', headers: { 'x-uid': me.uid }, body: JSON.stringify({ device: body && body.device }) });
      let j = {}; try { j = await r.json(); } catch (e) { /* empty */ }
      return out(j, r.status, cors);
    }
    return out({ error: 'not-found' }, 404, cors);
  }
};

export { PushHub } from './pushhub.js';
export { Meter } from './meter.js';
