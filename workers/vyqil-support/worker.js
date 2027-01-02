// Vyqil support tickets. The support form (vyqil.com/support) posts here; the ticket is emailed to the owner's inbox.
// Sending uses Cloudflare Email Routing's send_email binding (free). Setup is in wrangler.jsonc.
// Secrets (Cloudflare dashboard, type Secret): SUPPORT_TO (the inbox that receives tickets), TURNSTILE_SECRET (optional, turns on the human check).
import { EmailMessage } from 'cloudflare:email';

const TYPES = ['Account or sign-in', 'Billing or payments', 'Something is not working', 'How do I...?', 'Request a feature', 'Report a problem with a person or business', 'Other'];
const APPS = ['Vyqil (main site)', 'VyqilPay', 'Vyqil Assistant', 'Veil Messenger', 'Contractor', 'Landlord', 'Services', 'Realtor', 'Salon', 'Auto', 'Photo', 'Lessons', 'Events', 'Caters', 'Restaurant', 'Food Truck', 'Takeout', 'Retail', 'Other'];
const hits = new Map();       // ip -> [timestamps]; best effort per server instance

function cors(env, req) {
  const o = req.headers.get('Origin') || '', ok = String(env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
  return { 'Access-Control-Allow-Origin': ok.includes(o) ? o : ok[0] || '', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' };
}
const json = (o, s, h) => new Response(JSON.stringify(o), { status: s || 200, headers: Object.assign({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, h || {}) });
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
const line = (s, n) => clean(s, n).replace(/[\r\n]+/g, ' ');
const b64 = (s) => { const u = new TextEncoder().encode(s); let t = ''; for (let i = 0; i < u.length; i += 0x8000) t += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(t); };
const wrap76 = (s) => s.replace(/(.{76})/g, '$1\r\n');
const hdr = (s) => (/^[\x20-\x7E]*$/.test(s) ? s : '=?UTF-8?B?' + b64(s) + '?=');

async function human(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  if (!token) return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: String(token).slice(0, 2100), remoteip: ip }) });
    return !!(await r.json()).success;
  } catch (e) { return false; }
}

export default {
  async fetch(req, env) {
    const h = cors(env, req), url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (url.pathname !== '/ticket' || req.method !== 'POST') return json({ ok: false, error: 'not-found' }, 404, h);
    const origin = req.headers.get('Origin') || '';
    if (origin && !String(env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim()).includes(origin)) return json({ ok: false, error: 'origin' }, 403, h);
    if (!env.SUPPORT_TO || !env.SUPPORT_MAIL) return json({ ok: false, error: 'not-set-up' }, 503, h);
    const ip = req.headers.get('CF-Connecting-IP') || 'x', now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
    if (recent.length >= 5) return json({ ok: false, error: 'slow-down' }, 429, h);
    let b; try { const raw = await req.text(); if (raw.length > 8000) throw 0; b = JSON.parse(raw); } catch (e) { return json({ ok: false, error: 'bad-request' }, 400, h); }
    if (b.hp) return json({ ok: true, id: 'T-0' }, 200, h);                // honeypot: pretend success
    const name = line(b.name, 80), email = line(b.email, 120).toLowerCase(), msg = clean(b.message, 1500), app = APPS.includes(b.app) ? b.app : 'Other';
    const types = (Array.isArray(b.types) ? b.types : []).filter((t) => TYPES.includes(t)).slice(0, 7);
    if (!name) return json({ ok: false, error: 'name' }, 400, h);
    if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(email)) return json({ ok: false, error: 'email' }, 400, h);
    if (!types.length) return json({ ok: false, error: 'types' }, 400, h);
    if (msg.length < 10) return json({ ok: false, error: 'message' }, 400, h);
    if (!(await human(env, b.token, ip))) return json({ ok: false, error: 'human' }, 400, h);
    recent.push(now); hits.set(ip, recent); if (hits.size > 500) hits.clear();

    const id = 'T-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
    const from = String(env.SUPPORT_FROM || 'support@vyqil.com');
    const body = ['Ticket ' + id, '', 'Name: ' + name, 'Email: ' + email, 'App: ' + app, 'Support needed: ' + types.join('; '), '', 'Description:', msg, '', '---',
      'Sent from: ' + line(b.page, 200), 'Signed-in business: ' + line(b.biz, 80), 'Country: ' + (req.headers.get('CF-IPCountry') || '?'), 'Browser: ' + line(req.headers.get('User-Agent'), 160)].join('\r\n');
    const subject = '[Vyqil support ' + id + '] ' + types[0] + ' - ' + app;
    const raw = ['From: Vyqil Support <' + from + '>', 'To: ' + env.SUPPORT_TO, 'Reply-To: ' + (line(name, 60).replace(/[^\x20-\x7E]/g, '').replace(/[<>",:;@()\\]/g, '').trim() || 'Customer') + ' <' + email + '>', 'Subject: ' + hdr(subject),
      'Date: ' + new Date().toUTCString(), 'Message-ID: <' + id + '.' + Date.now() + '@vyqil.com>', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(body))].join('\r\n');
    try { await env.SUPPORT_MAIL.send(new EmailMessage(from, env.SUPPORT_TO, raw)); }
    catch (e) { return json({ ok: false, error: 'send-failed' }, 502, h); }
    return json({ ok: true, id }, 200, h);
  }
};
export { TYPES, APPS };
