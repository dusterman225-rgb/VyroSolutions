// Phone alerts for customers and tenants, shared by every Vyqil app's customer portal and business screens.
//  VQCust.notify(coll, portalId, kind, app)  tells the other side's phones about a portal (fixed wording is chosen by the alert service).
//  VQCust.dueReminders(scope, bizName, invoices) sets "bill due tomorrow / today" reminders on THIS phone, if the customer turned alerts on.
// Best effort: nothing here ever blocks a page or shows an error. A customer only gets alerts after they tap "Get alerts on this phone" in a portal.
(function () {
  function base() { return String(window.VYQIL_PUSH_URL || 'https://vyqil-push.dusterman225.workers.dev').replace(/\/$/, ''); }
  function token() {
    try { var u = window.firebase && firebase.auth && firebase.auth().currentUser; return u ? u.getIdToken() : Promise.resolve(null); } catch (e) { return Promise.resolve(null); }
  }
  function post(path, body) {
    return token().then(function (t) {
      if (!t) return null;
      return fetch(base() + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + t }, body: JSON.stringify(body), keepalive: true }).then(function (r) { return r.json().catch(function () { return null; }); });
    }).catch(function () { return null; });
  }
  function notify(coll, portalId, kind, app) { if (!portalId) return Promise.resolve(null); return post('/cnotify', { coll: coll, portalId: String(portalId), kind: kind, app: app || '' }); }
  function dayAt(ymd, hr) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '')); if (!m) return 0; return new Date(+m[1], +m[2] - 1, +m[3], hr, 0, 0).getTime(); }
  // invoices: [{ id, label, due: 'YYYY-MM-DD', paid: true/false }]
  function dueReminders(scope, bizName, invoices) {
    try {
      scope = String(scope || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 30); if (!scope || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
      var now = Date.now(), items = [];
      (invoices || []).forEach(function (i) {
        if (!i || i.paid) return; var id = String(i.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24); if (!id) return;
        var d1 = dayAt(i.due, 9) - 86400000, d0 = dayAt(i.due, 9), name = String(i.label || 'An invoice').slice(0, 60);
        if (d1 > now) items.push({ id: scope + ':' + id + ':1', at: d1, title: String(bizName || 'Bill due').slice(0, 60), body: name + ' is due tomorrow.' });
        if (d0 > now) items.push({ id: scope + ':' + id + ':0', at: d0, title: String(bizName || 'Bill due').slice(0, 60), body: name + ' is due today.' });
      });
      navigator.serviceWorker.getRegistration().then(function (reg) { return reg && reg.pushManager ? reg.pushManager.getSubscription() : null; }).then(function (sub) {
        if (!sub) return; return post('/sync', { sub: sub.toJSON(), scope: scope, items: items.slice(0, 40) });
      }).catch(function () { /* optional */ });
    } catch (e) { /* optional */ }
  }
  window.VQCust = { notify: notify, dueReminders: dueReminders };
})();
