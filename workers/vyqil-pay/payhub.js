// VyqilPay payment alerts. Remembers each person's phones (after they turn alerts on) and sends a short, fixed-wording alert
// when a payment or a request is made to them. No amounts, names, notes or wallet details are ever put in an alert or stored here.
import { makeVapid, sendPush } from './webpush.js';

const SUBJECT = 'https://vyqil.com/pay';
const MAX_DEVICES = 5;
const WORDS = {
  payment: { t: 'You received a payment', b: 'Open VyqilPay to see it.' },
  request: { t: 'New payment request', b: 'Open VyqilPay to review it.' },
  bizconfirmed: { t: 'Payment confirmed', b: 'A payment to your business was confirmed. Open VyqilPay to see it.' }
};

export class PayHub {
  constructor(state, env) {
    this.state = state; this.env = env; this.sql = state.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS devices (endpoint TEXT PRIMARY KEY, uid TEXT, sub TEXT, updated INTEGER)');
  }
  async vapid() {
    const row = this.sql.exec("SELECT v FROM kv WHERE k='vapid'").toArray()[0];
    if (row) return JSON.parse(row.v);
    const v = await makeVapid();
    this.sql.exec("INSERT OR REPLACE INTO kv VALUES ('vapid', ?)", JSON.stringify(v));
    return v;
  }
  out(obj, status) { return new Response(JSON.stringify(obj), { status: status || 200 }); }
  drop(endpoint) { this.sql.exec('DELETE FROM devices WHERE endpoint=?', endpoint); }

  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === '/vapid') return this.out({ key: (await this.vapid()).pub });
    const uid = req.headers.get('x-uid'); if (!uid) return this.out({ error: 'signin' }, 401);
    let b; try { b = await req.json(); } catch (e) { return this.out({ error: 'bad-json' }, 400); }

    if (path === '/backup') {   // every two-step record (secrets are already encrypted). Nothing else is exported.
      const rows = this.sql.exec("SELECT k, v FROM kv WHERE k LIKE 'tfa:%'").toArray(), tfa = {};
      rows.forEach(function (r) { try { tfa[r.k.slice(4)] = JSON.parse(r.v); } catch (e) { /* skip */ } });
      return this.out({ service: 'vyqil-pay', exportedAt: new Date().toISOString(), count: rows.length, tfa: tfa });
    }
    if (path === '/restore') {   // put back two-step records from a backup: only for people who have none now (never overwrites); b.dry only counts
      const recs = b && b.records && typeof b.records === 'object' ? b.records : {}, res = { ok: true, dry: !!b.dry, added: 0, skipped: 0, bad: 0 };
      Object.keys(recs).slice(0, 5000).forEach((u) => {
        const r = recs[u];
        if (!u || u.length > 128 || !r || typeof r !== 'object' || r.on !== true || typeof r.sec !== 'string' || JSON.stringify(r).length > 4000) { res.bad++; return; }
        if (this.sql.exec('SELECT 1 FROM kv WHERE k=?', 'tfa:' + u).toArray()[0]) { res.skipped++; return; }
        res.added++; if (!b.dry) this.sql.exec('INSERT OR IGNORE INTO kv VALUES (?, ?)', 'tfa:' + u, JSON.stringify(r));
      });
      return this.out(res);
    }
    if (path === '/tfa') {   // two-step sign-in records (the secret is already encrypted before it gets here)
      const k = 'tfa:' + String(b.uid || '').slice(0, 128);
      if (b.op === 'set') { this.sql.exec('INSERT OR REPLACE INTO kv VALUES (?, ?)', k, JSON.stringify(b.v || {})); return this.out({ ok: true }); }
      if (b.op === 'del') { this.sql.exec('DELETE FROM kv WHERE k=?', k); return this.out({ ok: true }); }
      const row = this.sql.exec('SELECT v FROM kv WHERE k=?', k).toArray()[0]; return this.out({ v: row ? JSON.parse(row.v) : null });
    }
    if (path === '/signin') {   // new-device sign-in alert: only a short fingerprint of each device that has signed in is kept
      const id = String(b.device || '');
      if (!/^[A-Za-z0-9_-]{16,64}$/.test(id)) return this.out({ ok: true, fresh: false });
      const dig = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uid + '|' + id)));
      const h = Array.from(dig).slice(0, 12).map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
      const k = 'sd:' + uid, row = this.sql.exec('SELECT v FROM kv WHERE k=?', k).toArray()[0];
      let list = null; try { list = row ? JSON.parse(row.v) : null; } catch (e) { list = null; }
      if (!Array.isArray(list)) { this.sql.exec('INSERT OR REPLACE INTO kv VALUES (?, ?)', k, JSON.stringify([h])); return this.out({ ok: true, first: true }); }   // the first device is the starting point: no alert
      if (list.indexOf(h) >= 0) return this.out({ ok: true, fresh: false });
      list.push(h); if (list.length > 40) list = list.slice(-40);
      this.sql.exec('INSERT OR REPLACE INTO kv VALUES (?, ?)', k, JSON.stringify(list));
      const ak = 'sa:' + uid, now = Date.now(), last = +((this.sql.exec('SELECT v FROM kv WHERE k=?', ak).toArray()[0] || {}).v || 0);
      if (now - last < 600000) return this.out({ ok: true, fresh: true, sent: 0 });   // at most one alert every 10 minutes
      this.sql.exec('INSERT OR REPLACE INTO kv VALUES (?, ?)', ak, String(now));
      const rows = this.sql.exec('SELECT endpoint, sub FROM devices WHERE uid=? LIMIT 5', uid).toArray();
      const vapid = rows.length ? await this.vapid() : null; let sent = 0;
      for (const r of rows) {
        let st = 0; try { st = await sendPush(JSON.parse(r.sub), { t: 'Your VyqilPay account signed in on a new device', b: 'If this was not you, change your password and turn on two-step sign-in.' }, vapid, SUBJECT, { ttl: 86400, urgency: 'high' }); } catch (e) { st = 0; }
        if (st >= 200 && st < 300) sent++; else if (st === 404 || st === 410) this.drop(r.endpoint);
      }
      return this.out({ ok: true, fresh: true, sent: sent });
    }
    if (path === '/bizconfirmed') {   // from the merchant worker (checked by the payments worker): one alert per paid request, at most 120 an hour per business
      const to = String(b.toUid || ''), rid = String(b.req || '');
      if (!to || !/^[A-Za-z0-9_-]{4,64}$/.test(rid)) return this.out({ ok: true, sent: 0 });
      const now = Date.now(), ck = 'bc:' + rid;
      if (this.sql.exec('SELECT 1 FROM kv WHERE k=?', ck).toArray()[0]) return this.out({ ok: true, sent: 0, skipped: 'already' });
      this.sql.exec('INSERT OR REPLACE INTO kv VALUES (?, ?)', ck, String(now));
      this.sql.exec("DELETE FROM kv WHERE k LIKE 'bc:%' AND CAST(v AS INTEGER) < ?", now - 86400000);
      const hour = Math.floor(now / 3600000), rk = 'rb:' + to + ':' + hour, c = +((this.sql.exec('SELECT v FROM kv WHERE k=?', rk).toArray()[0] || {}).v || 0);
      this.sql.exec("DELETE FROM kv WHERE k LIKE 'rb:%' AND k NOT LIKE ?", 'rb:%:' + hour);
      if (c >= 120) return this.out({ ok: true, sent: 0, skipped: 'limit' });
      this.sql.exec('INSERT OR REPLACE INTO kv VALUES (?, ?)', rk, String(c + 1));
      const rows = this.sql.exec('SELECT endpoint, sub FROM devices WHERE uid=? LIMIT 5', to).toArray();
      const vapid = rows.length ? await this.vapid() : null; let sent = 0;
      for (const r of rows) {
        let st = 0; try { st = await sendPush(JSON.parse(r.sub), WORDS.bizconfirmed, vapid, SUBJECT, { ttl: 86400, urgency: 'normal' }); } catch (e) { st = 0; }
        if (st >= 200 && st < 300) sent++; else if (st === 404 || st === 410) this.drop(r.endpoint);
      }
      return this.out({ ok: true, sent: sent });
    }
    if (path === '/off') {
      this.sql.exec('DELETE FROM devices WHERE endpoint=? AND uid=?', String(b.endpoint || ''), uid);
      return this.out({ ok: true });
    }
    if (path === '/notify') {
      // uid = the sender (already checked by the payments worker). b.toUid = who to alert.
      const to = String(b.toUid || ''), kind = WORDS[b.kind] ? b.kind : null;
      if (!to || !kind || to === uid) return this.out({ ok: true, sent: 0 });
      const now = Date.now(), hour = Math.floor(now / 3600000);
      this.sql.exec("DELETE FROM kv WHERE k LIKE 'rl:%' AND k NOT LIKE ?", 'rl:%:' + hour);
      const rk = 'rl:' + uid + ':' + hour, c = +((this.sql.exec('SELECT v FROM kv WHERE k=?', rk).toArray()[0] || {}).v || 0);
      if (c >= 30) return this.out({ error: 'slow-down' }, 429);
      this.sql.exec('INSERT OR REPLACE INTO kv VALUES (?, ?)', rk, String(c + 1));
      const dk = 'dup:' + uid + ':' + to + ':' + kind, last = +((this.sql.exec('SELECT v FROM kv WHERE k=?', dk).toArray()[0] || {}).v || 0);
      if (now - last < 20000) return this.out({ ok: true, sent: 0, skipped: 'recent' });
      this.sql.exec('INSERT OR REPLACE INTO kv VALUES (?, ?)', dk, String(now));
      this.sql.exec("DELETE FROM kv WHERE k LIKE 'dup:%' AND CAST(v AS INTEGER) < ?", now - 3600000);
      const rows = this.sql.exec('SELECT endpoint, sub FROM devices WHERE uid=? LIMIT 5', to).toArray();
      const vapid = rows.length ? await this.vapid() : null; let sent = 0;
      for (const r of rows) {
        let st = 0; try { st = await sendPush(JSON.parse(r.sub), WORDS[kind], vapid, SUBJECT, { ttl: 86400, urgency: 'normal' }); } catch (e) { st = 0; }
        if (st >= 200 && st < 300) sent++; else if (st === 404 || st === 410) this.drop(r.endpoint);
      }
      return this.out({ ok: true, sent: sent });
    }

    const sub = b.sub;
    if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 700 || !/^https:\/\//.test(sub.endpoint) || !sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string' || sub.keys.p256dh.length > 200 || sub.keys.auth.length > 100)
      return this.out({ error: 'bad-subscription' }, 400);
    const owner = this.sql.exec('SELECT uid FROM devices WHERE endpoint=?', sub.endpoint).toArray()[0];
    if (owner && owner.uid !== uid) this.drop(sub.endpoint);               // this phone now belongs to someone else (shared phone)
    const count = this.sql.exec('SELECT COUNT(*) c FROM devices WHERE uid=? AND endpoint<>?', uid, sub.endpoint).toArray()[0].c;
    if (count >= MAX_DEVICES) return this.out({ error: 'too-many-devices', detail: 'This account already has ' + MAX_DEVICES + ' phones or browsers with alerts on. Turn alerts off on one first.' }, 400);
    if (path === '/join') {
      this.sql.exec('INSERT OR REPLACE INTO devices (endpoint, uid, sub, updated) VALUES (?, ?, ?, ?)', sub.endpoint, uid, JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }), Date.now());
      return this.out({ ok: true });
    }
    if (path === '/test') {
      const last = this.sql.exec('SELECT v FROM kv WHERE k=?', 'test:' + uid).toArray()[0];
      if (last && Date.now() - +last.v < 15000) return this.out({ error: 'wait', detail: 'Please wait a few seconds.' }, 429);
      this.sql.exec('INSERT OR REPLACE INTO kv VALUES (?, ?)', 'test:' + uid, String(Date.now()));
      const st = await sendPush({ endpoint: sub.endpoint, keys: sub.keys }, { t: 'VyqilPay alerts are on', b: 'You will get an alert like this when someone pays you.' }, await this.vapid(), SUBJECT, { ttl: 300 });
      if (st === 404 || st === 410) this.drop(sub.endpoint);
      return this.out({ status: st, ok: st >= 200 && st < 300 });
    }
    return this.out({ error: 'not-found' }, 404);
  }
}
