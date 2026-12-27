// Who is asking: checks the Firebase sign-in token (RS256, signed with Google's public keys).
const dec = new TextDecoder(), enc = new TextEncoder();
function d64(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const r = atob(s), o = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
let jwks = null, jwksAt = 0;
async function keys(fetchFn) {
  if (jwks && Date.now() - jwksAt < 3600000) return jwks;
  const r = await fetchFn('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com', { cf: { cacheTtl: 3600, cacheEverything: true } });
  if (!r.ok) throw new Error('keys');
  jwks = (await r.json()).keys || []; jwksAt = Date.now(); return jwks;
}
export let lastFail = '';
export function resetKeyCache() { jwks = null; jwksAt = 0; }
export async function whoIs(req, env, fetchFn) {
  fetchFn = fetchFn || fetch;
  const t = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  lastFail = '';
  const p = t.split('.'); if (p.length !== 3) { lastFail = 'no-token'; return null; }
  let head, claims;
  try { head = JSON.parse(dec.decode(d64(p[0]))); claims = JSON.parse(dec.decode(d64(p[1]))); } catch (e) { lastFail = 'unreadable-token'; return null; }
  if (head.alg !== 'RS256' || !head.kid) { lastFail = 'wrong-token-type'; return null; }
  const now = Math.floor(Date.now() / 1000), pid = env.FIREBASE_PROJECT_ID;
  if (!pid) { lastFail = 'worker-project-id-missing'; return null; }
  if (claims.aud !== pid) { lastFail = 'project-mismatch: worker has "' + String(pid).slice(0, 60) + '" but sign-in is for "' + String(claims.aud).slice(0, 60) + '"'; return null; }
  if (claims.iss !== 'https://securetoken.google.com/' + pid || !claims.sub) { lastFail = 'bad-issuer'; return null; }
  if (claims.exp < now) { lastFail = 'token-expired'; return null; }
  if (claims.iat > now + 300) { lastFail = 'clock-skew'; return null; }
  const jwk = (await keys(fetchFn)).filter(function (k) { return k.kid === head.kid; })[0]; if (!jwk) { lastFail = 'signing-key-not-found'; return null; }
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, d64(p[2]), enc.encode(p[0] + '.' + p[1]));
  if (!ok) lastFail = 'bad-signature';
  return ok ? { uid: claims.sub, email: String(claims.email || '').toLowerCase(), verified: claims.email_verified === true } : null;
}
