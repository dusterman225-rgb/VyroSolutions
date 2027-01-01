// Owner backup (VyqilPay). Only an owner account sees the button: the servers decide, using the ADMIN_EMAILS setting on each worker.
// Saves one Excel file with a tab for each kind of information. Nothing leaves this phone except the file you save.
(function () {
  var CFG = function () { return window.VYRO_CONFIG || {}; };
  function pb() { return String(CFG().recordsUrl || 'https://vyqil-pay.dusterman225.workers.dev').replace(/\/+$/, ''); }
  function mb() { return String(CFG().merchantUrl || 'https://vyqil-merchant.dusterman225.workers.dev').replace(/\/+$/, ''); }
  function mk(t, cls, x, s) { var n = document.createElement(t); if (cls) n.className = cls; if (x) n.textContent = x; if (s) n.style.cssText = s; return n; }
  function post(url, token, body) { return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: body ? JSON.stringify(body) : '{}' }).then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); }); }
  function iso(v) { var n = Number(v); return n > 1e11 ? new Date(n).toISOString().replace('T', ' ').slice(0, 19) : v; }
  function fix(list, keys) { return (list || []).map(function (o) { var c = Object.assign({}, o); keys.forEach(function (k) { if (c[k] != null) c[k] = iso(c[k]); }); return c; }); }
  function sheets(pay, mer) {
    var X = window.VQXlsx, now = new Date().toISOString();
    var tf = pay && pay.tfa ? Object.keys(pay.tfa).map(function (uid) { var r = pay.tfa[uid] || {}; return { user_id: uid, two_step_on: !!r.on, record_encrypted: JSON.stringify(r) }; }) : [];
    return [
      { name: 'About', rows: [['Vyqil backup'], ['Saved', now], ['Businesses', mer ? (mer.merchants || []).length : 'not included'], ['Payment requests', mer ? (mer.requests || []).length : 'not included'], ['Two-step records', pay ? tf.length : 'not included'],
        [''], ['Webhook secrets are not in this file. API keys appear only as one-way hashes. Two-step secrets are encrypted and need your server key to be useful.'], ['Keep this file away from your Cloudflare and Google logins, and delete old copies.']] },
      { name: 'Businesses', rows: X.rowsFrom(fix(mer && mer.merchants, ['created']), ['handle', 'name', 'wallet', 'verified', 'threshold', 'hook_url', 'created', 'uid']) },
      { name: 'Payment requests', rows: X.rowsFrom(fix(mer && mer.requests, ['created', 'expires', 'confirmed_at', 'finalized_at']), ['id', 'uid', 'ref', 'cents', 'status', 'created', 'confirmed_at', 'sig', 'payer', 'invoice', 'note']) },
      { name: 'Refunds', rows: X.rowsFrom(fix(mer && mer.refunds, ['created', 'checked']), ['id', 'req', 'uid', 'units', 'status', 'reason', 'by', 'created', 'sig']) },
      { name: 'Staff', rows: X.rowsFrom(fix(mer && mer.staff, ['created']), ['email', 'name', 'role', 'merchant', 'uid', 'created']) },
      { name: 'API keys (hashes)', rows: X.rowsFrom(fix(mer && mer.apikeys, ['created', 'last']), ['label', 'uid', 'created', 'last', 'hash']) },
      { name: 'Activity log', rows: X.rowsFrom(fix(mer && mer.events, ['at']), ['n', 'req', 'uid', 'type', 'at']) },
      { name: 'Two-step (encrypted)', rows: X.rowsFrom(tf, ['user_id', 'two_step_on', 'record_encrypted']) }
    ];
  }
  // ---- restore: read a saved backup file, show what it would add, then add it. Only missing items are added; nothing that exists now is changed or removed. ----
  var LABEL = { merchants: 'businesses', requests: 'payment requests', refunds: 'refunds', staff: 'staff', apikeys: 'API keys' };
  function parseBackup(all) {
    var X = window.VQXlsx, get = function (n) { return X.objects(all[n]); }, tf = {};
    get('Two-step (encrypted)').forEach(function (r) { try { var rec = JSON.parse(r.record_encrypted); if (r.user_id && rec && typeof rec === 'object') tf[String(r.user_id)] = rec; } catch (e) { /* cut or damaged row: skipped */ } });
    return { mer: { merchants: get('Businesses'), requests: get('Payment requests'), refunds: get('Refunds'), staff: get('Staff'), apikeys: get('API keys (hashes)') }, tfa: tf };
  }
  function summary(m, t, dry) {
    var parts = [], skipped = 0, bad = 0;
    if (m) Object.keys(LABEL).forEach(function (k) { var n = (m.added || {})[k] || 0; if (n) parts.push(n + ' ' + LABEL[k]); skipped += (m.skipped && m.skipped[k]) || 0; bad += (m.bad && m.bad[k]) || 0; });
    if (t && t.added) parts.push(t.added + ' two-step record' + (t.added === 1 ? '' : 's')); if (t) { skipped += t.skipped || 0; bad += t.bad || 0; }
    return (dry ? 'This file would add: ' : 'Restored: ') + (parts.length ? parts.join(', ') : 'nothing new') + '. ' + skipped + ' already there (left as they are)' + (bad ? ', ' + bad + ' rows could not be used' : '') + '.';
  }
  function restoreCard(c, user) {
    var box = mk('div', '', '', 'margin-top:14px'), msg = mk('div', 'auth-card-text', '', 'margin-top:8px'), file = mk('input'); file.type = 'file'; file.accept = '.xlsx'; file.style.display = 'none';
    box.appendChild(mk('div', 'auth-card-title', 'RESTORE FROM A BACKUP FILE'));
    box.appendChild(mk('div', 'auth-card-text', 'Pick a backup file you saved from here. It first shows what it would add. It only adds what is missing: nothing that exists now is changed or removed. Webhook addresses are not in backups, so set those again. The activity log is history and is not restored. Two-step records are only added for people who have none now.'));
    var pick = mk('button', 'secondary-button', 'CHOOSE BACKUP FILE'); pick.type = 'button'; var go = mk('button', 'secondary-button', 'RESTORE NOW', 'display:none;margin-top:8px'); go.type = 'button';
    pick.onclick = function () { file.value = ''; file.click(); };
    var data = null;
    function run(dry) {
      return user.getIdToken(true).then(function (t) {
        return Promise.all([post(mb() + '/m/restore', t, Object.assign({ dry: dry }, data.mer)), Object.keys(data.tfa).length ? post(pb() + '/restore', t, { records: data.tfa, dry: dry }) : Promise.resolve(null)]);
      }).then(function (r) {
        var m = r[0], t = r[1], bad = [];
        if (m._status !== 200) bad.push('business data (' + (m.detail || m.error || m._status) + ')');
        if (t && t._status !== 200) bad.push('two-step records (' + (t.detail || t.error || t._status) + ')');
        return { m: m._status === 200 ? m : null, t: t && t._status === 200 ? t : null, bad: bad };
      });
    }
    file.onchange = function () {
      var f = file.files && file.files[0]; if (!f) return; go.style.display = 'none'; data = null; msg.textContent = 'Reading the file...';
      window.VQXlsx.read(f).then(function (all) {
        data = parseBackup(all);
        if (!all['Businesses'] && !all['Two-step (encrypted)']) throw new Error('That does not look like a backup saved from here.');
        msg.textContent = 'Checking what it would add...';
        return run(true);
      }).then(function (r) {
        msg.textContent = summary(r.m, r.t, true) + (r.bad.length ? ' Could not check: ' + r.bad.join('; ') + '.' : '');
        if (r.m || r.t) go.style.display = '';
      }).catch(function (e) { msg.textContent = (e && e.message) || 'Could not read that file.'; });
    };
    go.onclick = function () {
      if (!data || !confirm('Add everything missing from this backup file? Nothing that exists now will be changed.')) return;
      go.disabled = true; msg.textContent = 'Restoring...';
      run(false).then(function (r) { msg.textContent = summary(r.m, r.t, false) + (r.bad.length ? ' Not restored: ' + r.bad.join('; ') + '.' : ''); go.style.display = 'none'; data = null; })
        .catch(function (e) { msg.textContent = (e && e.message) || 'Could not restore.'; }).then(function () { go.disabled = false; });
    };
    box.appendChild(pick); box.appendChild(file); box.appendChild(go); box.appendChild(msg); c.appendChild(box);
  }
  function card(box, user) {
    box.textContent = '';
    if (!user || !user.getIdToken || !window.VQXlsx) return;
    user.getIdToken().then(function (t) { return post(pb() + '/backup/check', t); }).then(function (j) {
      if (!j || j._status !== 200 || !j.admin) return;   // not an owner account: show nothing
      var c = mk('div', '', '', 'margin-top:6px'), msg = mk('div', 'auth-card-text', '', 'margin-top:8px');
      c.appendChild(mk('div', 'auth-card-title', 'OWNER BACKUP'));
      c.appendChild(mk('div', 'auth-card-text', 'Saves your businesses, payment requests, refunds, staff, activity log and two-step records as one Excel file with a tab for each. Do this every week or so and keep the file somewhere safe.'));
      var b = mk('button', 'secondary-button', 'DOWNLOAD BACKUP (EXCEL)'); b.type = 'button';
      b.onclick = function () {
        b.disabled = true; msg.textContent = 'Preparing...';
        user.getIdToken(true).then(function (t) { return Promise.all([post(pb() + '/backup/export', t), post(mb() + '/m/backup', t)]); }).then(function (r) {
          var p = r[0], m = r[1], bad = [];
          if (p._status !== 200) bad.push('two-step records (' + (p.detail || p.error || p._status) + ')');
          if (m._status !== 200) bad.push('business data (' + (m.detail || m.error || m._status) + ')');
          if (bad.length === 2) throw new Error('Nothing could be saved: ' + bad.join('; '));
          window.VQXlsx.save('vyqil-backup-' + new Date().toISOString().slice(0, 10) + '.xlsx', sheets(p._status === 200 ? p : null, m._status === 200 ? m : null));
          msg.textContent = bad.length ? 'Saved, but missing: ' + bad.join('; ') : 'Saved. Keep this file safe.';
        }).catch(function (e) { msg.textContent = (e && e.message) || 'Could not make the backup.'; }).then(function () { b.disabled = false; });
      };
      c.appendChild(b); c.appendChild(msg); restoreCard(c, user); box.appendChild(c);
    }).catch(function () { /* no button */ });
  }
  window.VQBackup = { card: card };
})();
