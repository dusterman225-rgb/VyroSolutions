// Phone alerts for the Assistant. One small database (a Durable Object) remembers each person's phones and their upcoming reminders,
// and wakes itself when one is due. Only reminders the person's own app sent are stored: a short title and text, a time, and the phone's address.
import { makeVapid, sendPush } from './webpush.js';

const SUBJECT = 'https://vyqil.com';
const MAX_ITEMS = 100, MAX_DEVICES = 5, HORIZON_MS = 15 * 86400000;

export class PushHub {
  constructor(state, env) {
    this.state = state; this.env = env; this.sql = state.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS devices (endpoint TEXT PRIMARY KEY, uid TEXT, sub TEXT, updated INTEGER)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS rem (endpoint TEXT, rid TEXT, at INTEGER, title TEXT, body TEXT, PRIMARY KEY (endpoint, rid))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS sent (endpoint TEXT, rid TEXT, at INTEGER, PRIMARY KEY (endpoint, rid))');
  }
  async vapid() {
    const row = this.sql.exec("SELECT v FROM kv WHERE k='vapid'").toArray()[0];
    if (row) return JSON.parse(row.v);
    const v = await makeVapid();
    this.sql.exec("INSERT OR REPLACE INTO kv VALUES ('vapid', ?)", JSON.stringify(v));
    return v;
  }
  out(obj, status) { return new Response(JSON.stringify(obj), { status: status || 200 }); }

  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === '/vapid') return this.out({ key: (await this.vapid()).pub });
    const uid = req.headers.get('x-uid'); if (!uid) return this.out({ error: 'signin' }, 401);
    let b; try { b = await req.json(); } catch (e) { return this.out({ error: 'bad-json' }, 400); }
    if (path === '/backup') {   // every two-step record (secrets are already encrypted). Nothing else is exported.
      const rows = this.sql.exec("SELECT k, v FROM kv WHERE k LIKE 'tfa:%'").toArray(), tfa = {};
      rows.forEach(function (r) { try { tfa[r.k.slice(4)] = JSON.parse(r.v); } catch (e) { /* skip */ } });
      return this.out({ service: 'vyqil-personal', exportedAt: new Date().toISOString(), count: rows.length, tfa: tfa });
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
        let st = 0; try { st = await sendPush(JSON.parse(r.sub), { t: 'Your Vyqil Assistant account signed in on a new device', b: 'If this was not you, change your password and turn on two-step sign-in.' }, vapid, SUBJECT, { ttl: 86400, urgency: 'high' }); } catch (e) { st = 0; }
        if (st >= 200 && st < 300) sent++; else if (st === 404 || st === 410) this.drop(r.endpoint);
      }
      return this.out({ ok: true, fresh: true, sent: sent });
    }
    if (path === '/off') {
      const ep = String(b.endpoint || '');
      this.sql.exec('DELETE FROM rem WHERE endpoint IN (SELECT endpoint FROM devices WHERE endpoint=? AND uid=?)', ep, uid);
      this.sql.exec('DELETE FROM sent WHERE endpoint IN (SELECT endpoint FROM devices WHERE endpoint=? AND uid=?)', ep, uid);
      this.sql.exec('DELETE FROM devices WHERE endpoint=? AND uid=?', ep, uid);
      return this.out({ ok: true });
    }
    const sub = b.sub;
    if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 700 || !/^https:\/\//.test(sub.endpoint) || !sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string' || sub.keys.p256dh.length > 200 || sub.keys.auth.length > 100)
      return this.out({ error: 'bad-subscription' }, 400);
    const owner = this.sql.exec('SELECT uid FROM devices WHERE endpoint=?', sub.endpoint).toArray()[0];
    if (owner && owner.uid !== uid) this.drop(sub.endpoint);             // this phone now belongs to someone else (shared phone)
    const count = this.sql.exec('SELECT COUNT(*) c FROM devices WHERE uid=? AND endpoint<>?', uid, sub.endpoint).toArray()[0].c;
    if (count >= MAX_DEVICES) return this.out({ error: 'too-many-devices', message: 'This account already has ' + MAX_DEVICES + ' phones or browsers with alerts on. Turn alerts off on one first.' }, 400);

    if (path === '/test') {
      const last = this.sql.exec('SELECT v FROM kv WHERE k=?', 'test:' + uid).toArray()[0];
      if (last && Date.now() - +last.v < 15000) return this.out({ error: 'wait', message: 'Please wait a few seconds.' }, 429);
      this.sql.exec('INSERT OR REPLACE INTO kv VALUES (?, ?)', 'test:' + uid, String(Date.now()));
      const st = await sendPush({ endpoint: sub.endpoint, keys: sub.keys }, { t: 'Vyqil Assistant alerts are on', b: 'Your reminders will arrive like this, even when the app is closed.' }, await this.vapid(), SUBJECT, { ttl: 300 });
      if (st === 404 || st === 410) this.drop(sub.endpoint);
      return this.out({ status: st, ok: st >= 200 && st < 300 });
    }
    if (path !== '/sync') return this.out({ error: 'not-found' }, 404);

    // /sync: remember this phone and replace its list of upcoming reminders
    const now = Date.now(), items = Array.isArray(b.items) ? b.items.slice(0, MAX_ITEMS) : [];
    this.sql.exec('INSERT OR REPLACE INTO devices (endpoint, uid, sub, updated) VALUES (?, ?, ?, ?)', sub.endpoint, uid, JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }), now);
    this.sql.exec('DELETE FROM rem WHERE endpoint=?', sub.endpoint);
    let n = 0;
    for (const it of items) {
      if (!it || typeof it.id !== 'string' || it.id.length > 80 || typeof it.at !== 'number' || !isFinite(it.at)) continue;
      if (it.at < now - 60000 || it.at > now + HORIZON_MS) continue;
      if (this.sql.exec('SELECT 1 FROM sent WHERE endpoint=? AND rid=?', sub.endpoint, it.id).toArray().length) continue;
      this.sql.exec('INSERT OR REPLACE INTO rem VALUES (?, ?, ?, ?, ?)', sub.endpoint, it.id, Math.floor(it.at), String(it.title || 'Reminder').slice(0, 80), String(it.body || '').slice(0, 160));
      n++;
    }
    this.sql.exec('DELETE FROM sent WHERE at < ?', now - 20 * 86400000);
    await this.plan();
    return this.out({ ok: true, queued: n });
  }

  drop(endpoint) {
    this.sql.exec('DELETE FROM rem WHERE endpoint=?', endpoint); this.sql.exec('DELETE FROM sent WHERE endpoint=?', endpoint); this.sql.exec('DELETE FROM devices WHERE endpoint=?', endpoint);
  }
  async plan(soon) {
    const next = this.sql.exec('SELECT MIN(at) a FROM rem').toArray()[0].a;
    if (next == null) return;
    const when = soon ? Date.now() + 1500 : Math.max(next, Date.now() + 1000);
    const cur = await this.state.storage.getAlarm();
    if (cur == null || when < cur || cur < Date.now()) await this.state.storage.setAlarm(when);
  }
  async alarm() {
    const now = Date.now();
    this.sql.exec('DELETE FROM rem WHERE at < ?', now - 6 * 3600000);        // too late to be useful
    const due = this.sql.exec('SELECT endpoint, rid, at, title, body FROM rem WHERE at <= ? ORDER BY at LIMIT 40', now + 5000).toArray();
    const vapid = due.length ? await this.vapid() : null;
    let retry = false;
    for (const r of due) {
      const dev = this.sql.exec('SELECT sub FROM devices WHERE endpoint=?', r.endpoint).toArray()[0];
      if (!dev) { this.sql.exec('DELETE FROM rem WHERE endpoint=?', r.endpoint); continue; }
      let st = 0;
      try { st = await sendPush(JSON.parse(dev.sub), { t: r.title, b: r.body }, vapid, SUBJECT, { ttl: 6 * 3600 }); } catch (e) { st = 0; }
      if (st >= 200 && st < 300) { this.sql.exec('INSERT OR REPLACE INTO sent VALUES (?, ?, ?)', r.endpoint, r.rid, now); this.sql.exec('DELETE FROM rem WHERE endpoint=? AND rid=?', r.endpoint, r.rid); }
      else if (st === 404 || st === 410) this.drop(r.endpoint);
      else if (st === 400 || st === 401 || st === 403 || st === 413) this.sql.exec('DELETE FROM rem WHERE endpoint=? AND rid=?', r.endpoint, r.rid);   // will never work
      else retry = true;                                                    // busy or offline: try again shortly
    }
    const left = this.sql.exec('SELECT COUNT(*) c FROM rem WHERE at <= ?', Date.now() + 5000).toArray()[0].c;
    if (left && retry) { await this.state.storage.setAlarm(Date.now() + 60000); return; }
    await this.plan(left > 0);
  }
}
