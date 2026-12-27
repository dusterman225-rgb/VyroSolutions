// Authenticator-app (TOTP) two-step sign-in, built in-house. Works with Google Authenticator, Microsoft Authenticator, Authy, 1Password and so on.
// The secret is stored encrypted (AES-256-GCM, key made from the TFA_MASTER_KEY secret and the person's id). Backup codes are stored only as hashes.
// A correct code gives back a signed "proof" that lasts 12 hours (30 days if the person trusts the device). Servers can check it with checkProof().
const enc = new TextEncoder();
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32(bytes) { let bits = 0, v = 0, o = ''; for (const b of bytes) { v = (v << 8) | b; bits += 8; while (bits >= 5) { o += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits > 0) o += B32[(v << (5 - bits)) & 31]; return o; }
function unb32(s) { let bits = 0, v = 0; const o = []; for (const ch of String(s).toUpperCase().replace(/[^A-Z2-7]/g, '')) { v = (v << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { o.push((v >>> (bits - 8)) & 255); bits -= 8; } } return new Uint8Array(o); }
function b64(u8) { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64(s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const r = atob(s), o = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
function hex(u8) { return Array.from(u8).map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
async function hkdf(env, info, usage) {
  const base = await crypto.subtle.importKey('raw', enc.encode(String(env.TFA_MASTER_KEY || '')), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('vyqil-2fa'), info: enc.encode(info) }, base, usage === 'sign' ? { name: 'HMAC', hash: 'SHA-256', length: 256 } : { name: 'AES-GCM', length: 256 }, false, usage === 'sign' ? ['sign', 'verify'] : ['encrypt', 'decrypt']);
}
async function seal(env, uid, text) { const k = await hkdf(env, 'secret:' + uid), iv = crypto.getRandomValues(new Uint8Array(12)); return b64(iv) + '.' + b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, k, enc.encode(text)))); }
async function unseal(env, uid, s) { const p = String(s).split('.'), k = await hkdf(env, 'secret:' + uid); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(p[0]) }, k, unb64(p[1]))); }
async function sha(text) { return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)))); }
async function hotp(secret, step) {
  const k = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']), m = new Uint8Array(8); let n = step; for (let i = 7; i >= 0; i--) { m[i] = n & 255; n = Math.floor(n / 256); }
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', k, m)), o = h[19] & 15, code = ((h[o] & 127) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1000000;
  return ('000000' + code).slice(-6);
}
// Returns the time step that matched (so the same code cannot be used twice), or -1.
async function totpStep(secret, code, after) {
  const now = Math.floor(Date.now() / 30000);
  for (const d of [0, -1, 1]) { const st = now + d; if (st > (after || 0) && (await hotp(secret, st)) === code) return st; }
  return -1;
}
export async function makeProof(env, uid, trust) {
  const exp = Date.now() + (trust ? 30 * 86400000 : 12 * 3600000), msg = uid + '.' + exp, sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hkdf(env, 'proof', 'sign'), enc.encode(msg)));
  return { proof: exp + '.' + b64(sig), exp: exp };
}
export async function checkProof(env, uid, proof) {
  if (!env.TFA_MASTER_KEY) return false;
  const p = String(proof || '').split('.'); const exp = Number(p[0]); if (!exp || exp < Date.now() || !p[1]) return false;
  try { return await crypto.subtle.verify('HMAC', await hkdf(env, 'proof', 'sign'), unb64(p[1]), enc.encode(uid + '.' + exp)); } catch (e) { return false; }
}
function newBackupCodes() { const o = []; for (let i = 0; i < 8; i++) { const b = crypto.getRandomValues(new Uint8Array(5)); o.push(b32(b).slice(0, 8).toLowerCase().replace(/(.{4})/, '$1-')); } return o; }
// ops: status, begin, enable, verify, disable. The record lives in the Durable Object ("get"/"set"/"del" on /tfa).
export async function tfaRoute(env, who, path, body, store) {
  const bad = function (error, detail, status) { return { status: status || 400, body: { error: error, detail: detail || '' } }; };
  if (!env.TFA_MASTER_KEY) return bad('not-set-up', 'Two-step sign-in is not set up on the server yet.', 503);
  const uid = who.uid, rec = (await store('get', uid)) || {}, code = String(body.code || '').replace(/[\s-]/g, '').toLowerCase();
  if (path === '/2fa/status') return { status: 200, body: { ok: true, enrolled: !!rec.on, proofOk: !rec.on || (await checkProof(env, uid, body.proof)) } };
  const now = Date.now();
  if (rec.lockUntil && rec.lockUntil > now && path !== '/2fa/begin') return bad('locked', 'Too many wrong codes. Try again in a few minutes.', 429);
  const fail = async function () { rec.fails = (rec.fails || 0) + 1; if (rec.fails >= 6) { rec.lockUntil = now + 600000; rec.fails = 0; } await store('set', uid, rec); return bad('wrong-code', 'That code is not right. Check the code in your authenticator app and try again.', 400); };
  if (path === '/2fa/begin') {
    if (rec.on) return bad('already-on', 'Two-step sign-in is already on. Turn it off first to set it up again.');
    const sec = crypto.getRandomValues(new Uint8Array(20)); rec.pend = await seal(env, uid, b32(sec)); await store('set', uid, rec);
    const label = encodeURIComponent('VyqilAssistant:' + (who.email || uid)), s = b32(sec);
    return { status: 200, body: { ok: true, secret: s.replace(/(.{4})/g, '$1 ').trim(), uri: 'otpauth://totp/' + label + '?secret=' + s + '&issuer=VyqilAssistant&algorithm=SHA1&digits=6&period=30' } };
  }
  if (path === '/2fa/enable') {
    if (rec.on || !rec.pend) return bad('not-started', 'Start the setup again.');
    const sec = unb32(await unseal(env, uid, rec.pend)), st = await totpStep(sec, code, 0); if (st < 0) return fail();
    const codes = newBackupCodes(); rec.sec = rec.pend; delete rec.pend; rec.on = true; rec.last = st; rec.fails = 0; rec.bk = []; for (const c of codes) rec.bk.push(await sha(uid + ':' + c.replace('-', ''))); rec.at = now;
    await store('set', uid, rec); const pr = await makeProof(env, uid, false);
    return { status: 200, body: { ok: true, backupCodes: codes, proof: pr.proof, exp: pr.exp } };
  }
  if (!rec.on) return bad('not-enrolled', 'Two-step sign-in is not on for this account.');
  // verify and disable both need a real code (or an unused backup code)
  let good = false;
  if (/^\d{6}$/.test(code)) { const st = await totpStep(unb32(await unseal(env, uid, rec.sec)), code, rec.last || 0); if (st >= 0) { rec.last = st; good = true; } }
  else if (/^[a-z2-7]{8}$/.test(code)) { const h = await sha(uid + ':' + code), i = (rec.bk || []).indexOf(h); if (i >= 0) { rec.bk.splice(i, 1); good = true; } }
  if (!good) return fail();
  rec.fails = 0; delete rec.lockUntil;
  if (path === '/2fa/disable') { await store('del', uid); return { status: 200, body: { ok: true } }; }
  if (path === '/2fa/verify') { await store('set', uid, rec); const pr = await makeProof(env, uid, body.trust === true); return { status: 200, body: { ok: true, proof: pr.proof, exp: pr.exp, backupLeft: (rec.bk || []).length } }; }
  return bad('not-found', '', 404);
}
