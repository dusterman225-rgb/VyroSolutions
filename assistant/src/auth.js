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
export function resetKeyCache() { jwks = null; jwksAt = 0; }
export async function whoIs(req, env, fetchFn) {
  fetchFn = fetchFn || fetch;
  const t = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const p = t.split('.'); if (p.length !== 3) return null;
  let head, claims;
  try { head = JSON.parse(dec.decode(d64(p[0]))); claims = JSON.parse(dec.decode(d64(p[1]))); } catch (e) { return null; }
  if (head.alg !== 'RS256' || !head.kid) return null;
  const now = Math.floor(Date.now() / 1000), pid = env.FIREBASE_PROJECT_ID;
  if (!pid || claims.aud !== pid || claims.iss !== 'https://securetoken.google.com/' + pid || !claims.sub || claims.exp < now || claims.iat > now + 300) return null;
  const jwk = (await keys(fetchFn)).filter(function (k) { return k.kid === head.kid; })[0]; if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, d64(p[2]), enc.encode(p[0] + '.' + p[1]));
  return ok ? { uid: claims.sub, verified: claims.email_verified === true } : null;
}
