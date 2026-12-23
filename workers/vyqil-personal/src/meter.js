// Counts each person's AI tokens for the month. One small database (a Durable Object) per person.
// Allowance = the monthly plan amount + any tokens they bought this month. Unused tokens do NOT roll over: every month starts fresh.
export const monthKey = (now) => new Date(now).toISOString().slice(0, 7);
export function nextReset(now) { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); }

export class Meter {
  constructor(state) { this.state = state; }
  async read(m) { return { used: (await this.state.storage.get('u:' + m)) || 0, bonus: (await this.state.storage.get('b:' + m)) || 0 }; }
  async fetch(req) {
    const u = new URL(req.url), m = u.searchParams.get('m') || monthKey(Date.now());
    let body = {}; if (req.method === 'POST') { try { body = await req.json(); } catch (e) { body = {}; } }
    const n = Math.max(0, Math.min(1e9, Math.floor(+body.tokens || 0)));
    if (u.pathname === '/add') { const s = await this.read(m); s.used += n; await this.state.storage.put('u:' + m, s.used); return Response.json(s); }
    if (u.pathname === '/vadd' || u.pathname === '/vstate') {   // seconds of voice typing used today (fair-use limit)
      const d = u.searchParams.get('d') || new Date().toISOString().slice(0, 10), k = 'v:' + d;
      let sec = (await this.state.storage.get(k)) || 0;
      if (u.pathname === '/vadd') { sec += Math.max(0, Math.min(600, +body.sec || 0)); await this.state.storage.put(k, sec); }
      return Response.json({ sec: sec });
    }
    if (u.pathname === '/grant') { const s = await this.read(m); s.bonus += n; await this.state.storage.put('b:' + m, s.bonus); return Response.json(s); }
    return Response.json(await this.read(m));
  }
}
const stub = (env, uid) => env.METER.get(env.METER.idFromName('u:' + uid));
export async function meterState(env, uid, now) {
  const total0 = Math.max(1000, +env.MONTHLY_TOKENS || 1000000);
  if (!env.METER) return null;
  const r = await stub(env, uid).fetch('https://meter/state?m=' + monthKey(now)), s = await r.json();
  return { used: s.used, total: total0 + s.bonus, bonus: s.bonus, resetsAt: nextReset(now) };
}
export async function meterAdd(env, uid, now, tokens) {
  if (!env.METER || !(tokens > 0)) return;
  await stub(env, uid).fetch('https://meter/add?m=' + monthKey(now), { method: 'POST', body: JSON.stringify({ tokens: tokens }) });
}
export async function meterGrant(env, uid, now, tokens) {
  await stub(env, uid).fetch('https://meter/grant?m=' + monthKey(now), { method: 'POST', body: JSON.stringify({ tokens: tokens }) });
}

const day = (now) => new Date(now).toISOString().slice(0, 10);
export async function voiceUsed(env, uid, now) {
  if (!env.METER) return 0;
  try { const r = await stub(env, uid).fetch('https://meter/vstate?d=' + day(now)); return (await r.json()).sec || 0; } catch (e) { return 0; }
}
export async function voiceAdd(env, uid, now, sec) {
  if (!env.METER || !(sec > 0)) return;
  try { await stub(env, uid).fetch('https://meter/vadd?d=' + day(now), { method: 'POST', body: JSON.stringify({ sec: sec }) }); } catch (e) { /* counting is best effort */ }
}
