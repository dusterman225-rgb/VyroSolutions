// Phone alerts for Restaurant, Takeout and Food Truck (same alerts service as the other Vyqil apps).
//  Team phones  : an alert when a customer places an order from their phone (fixed wording, no names or items).
//  Customer     : OPTIONAL. After ordering, the customer can tap "Tell me when it's ready". One alert for that one order, then it is forgotten.
// Needs the Firebase auth script on the page. Works with or without a signed-in staff member (customers use the anonymous sign-in the order page already makes).
(function () {
  var URL_ = function () { return String(window.VYQIL_PUSH_URL || 'https://vyqil-push.dusterman225.workers.dev').replace(/\/$/, ''); };
  var FLAG = 'vq_push_team_';
  function app() { var m = /^\/(restaurant|takeout|foodtruck|retail)\//.exec(location.pathname); return m ? m[1] : 'restaurant'; }
  function flag() { try { return localStorage.getItem(FLAG + app()) === '1'; } catch (e) { return false; } }
  function setFlag(v) { try { if (v) localStorage.setItem(FLAG + app(), '1'); else localStorage.removeItem(FLAG + app()); } catch (e) { /* ignore */ } }
  function supported() { return !!(window.Notification && 'serviceWorker' in navigator && 'PushManager' in window); }
  function iosNeedsInstall() { var ios = /iPhone|iPad|iPod/.test(navigator.userAgent), st = window.navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches); return ios && !st; }
  function reg() { return navigator.serviceWorker.register('sw.js').then(function () { return navigator.serviceWorker.ready; }); }
  function key(b64) { var s = b64.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var r = atob(s), o = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
  function api(path, body) {
    var u = firebase.auth().currentUser; if (!u) return Promise.reject(new Error('Please sign in again.'));
    return u.getIdToken().then(function (tok) {
      return fetch(URL_() + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify(body || {}) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.detail || j.error || ('error ' + r.status)); e.code = j.error; throw e; } return j; }); });
    });
  }
  function subscribe() {
    if (!supported()) return Promise.reject(new Error('This browser cannot receive alerts while it is closed.'));
    if (iosNeedsInstall()) return Promise.reject(new Error('On iPhone, first add this page to your Home Screen (Share, then Add to Home Screen), open it from there, and try again.'));
    return Notification.requestPermission().then(function (p) {
      if (p !== 'granted') throw new Error('Alerts are blocked. Allow notifications for this site in your browser or phone settings, then try again.');
      return reg();
    }).then(function (r) {
      return fetch(URL_() + '/vapid').then(function (x) { return x.json(); }).then(function (v) {
        if (!v.key) throw new Error('The alerts service is not set up yet.');
        return r.pushManager.getSubscription().then(function (old) { return old || r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(v.key) }); });
      });
    }).catch(function (e) {
      if (/Failed to fetch|NetworkError|Load failed/i.test(e && e.message)) throw new Error('Could not reach the alerts service. It may not be set up yet.');
      throw e;
    });
  }
  function current() { return reg().then(function (r) { return r.pushManager.getSubscription(); }); }

  // ---------- team: new customer orders ----------
  function enableTeam(ctx) { return subscribe().then(function (sub) { return api('/join', { sub: sub.toJSON(), as: 'team', bizId: ctx.bizId || (ctx.bizRef && ctx.bizRef.id) || (ctx.biz && ctx.biz.id) }).then(function () { setFlag(true); }); }); }
  function disableTeam() { return current().then(function (sub) { setFlag(false); if (!sub) return; return api('/off', { endpoint: sub.endpoint }).catch(function () { /* unsubscribed below anyway */ }).then(function () { return sub.unsubscribe(); }); }); }
  function teamPanel(ctx) {
    var on = flag() && window.Notification && Notification.permission === 'granted', blocked = window.Notification && Notification.permission === 'denied';
    var shade = document.createElement('div'); shade.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:9999;display:flex;align-items:flex-end;justify-content:center';
    var box = document.createElement('div'); box.style.cssText = 'background:#0b1624;color:#e8f1fb;border:1px solid rgba(75,163,255,.5);border-radius:16px 16px 0 0;padding:18px 16px 22px;width:100%;max-width:520px;max-height:85vh;overflow:auto';
    function p(t, small) { var e = document.createElement('p'); e.textContent = t; e.style.cssText = 'margin:8px 0;' + (small ? 'opacity:.8;font-size:.88rem' : ''); box.appendChild(e); return e; }
    function btn(l, ghost, fn) { var b = document.createElement('button'); b.type = 'button'; b.textContent = l; b.className = 'btn' + (ghost ? ' ghost' : ''); b.style.cssText = 'margin:6px 8px 0 0'; b.onclick = fn; box.appendChild(b); return b; }
    function close() { if (shade.parentNode) shade.parentNode.removeChild(shade); }
    var h = document.createElement('h2'); h.textContent = 'Phone alerts'; h.style.margin = '0 0 6px'; box.appendChild(h);
    if (!supported()) { p('This browser cannot receive alerts while it is closed. Try Chrome on Android, or on iPhone open this page in Safari and add it to your Home Screen.'); btn('Close', true, close); }
    else {
      p(on ? 'On for this phone.' : 'Off.').style.fontWeight = '700';
      p('Get an alert the moment a customer places an order from their phone. The alert only says that a new order is waiting. No names, items or amounts are sent.', true);
      if (iosNeedsInstall()) p('iPhone: open this page in Safari, tap Share, then Add to Home Screen. Open it from your Home Screen and turn alerts on there.', true);
      if (blocked) p('Notifications are blocked for this site. Allow them in your browser or phone settings first.', true).style.color = '#ff8a8a';
      var msg = p('', true); function say(t, bad) { msg.textContent = t; msg.style.color = bad ? '#ff8a8a' : ''; }
      if (on) {
        btn('Send a test alert', false, function () { say('Sending...'); current().then(function (sub) { if (!sub) throw new Error('Alerts are not on yet.'); return api('/test', { sub: sub.toJSON() }); }).then(function (r) { say(r.ok ? 'Sent. It should arrive in a few seconds.' : 'The phone service refused it (' + r.status + ').', !r.ok); }).catch(function (e) { say(e.message || 'Could not send the test.', true); }); });
        btn('Turn off', true, function () { disableTeam().then(close).catch(function () { say('Could not turn off. Try again.', true); }); });
      } else btn('Turn on alerts', false, function (ev) { var b = ev.target; b.disabled = true; say('Setting up...'); enableTeam(ctx).then(function () { close(); alert('Alerts are on.'); }).catch(function (e) { b.disabled = false; say(e.message || 'Could not turn on alerts.', true); }); });
      btn('Close', true, close);
    }
    shade.appendChild(box); shade.addEventListener('click', function (e) { if (e.target === shade) close(); }); document.body.appendChild(shade);
  }
  // A customer placed an order: tell the team's phones. Never blocks or breaks the order.
  function newOrder(bizId, orderId) { try { api('/order/new', { bizId: bizId, orderId: orderId, app: app() }).catch(function () { /* optional */ }); } catch (e) { /* optional */ } }
  // The kitchen marked an order ready: tell the customer's phone if they asked. Never blocks or breaks the kitchen.
  function ready(ctx, o) { try { api('/ready/send', { bizId: ctx.bizId || (ctx.bizRef && ctx.bizRef.id) || (ctx.biz && ctx.biz.id), orderId: o.id, app: app(), kind: o.tableName ? 'table' : 'order' }).catch(function () { /* optional */ }); } catch (e) { /* optional */ } }

  // ---------- customer: optional "tell me when it's ready" ----------
  function customerOffer(mount, bizId, orderId, what, before) {
    if (!mount || !supported()) return;
    var old = document.getElementById('vq-ready-offer'); if (old && old.parentNode) old.parentNode.removeChild(old);
    var box = document.createElement('div'); box.id = 'vq-ready-offer'; box.style.cssText = 'margin:14px 0;padding:12px;border:1px solid rgba(75,163,255,.4);border-radius:12px';
    var t = document.createElement('div'); t.textContent = 'Want a phone alert when your ' + (what || 'order') + ' is ready? (optional)'; t.style.fontWeight = '700'; box.appendChild(t);
    var s = document.createElement('div'); s.style.cssText = 'font-size:.85rem;opacity:.8;margin:6px 0'; s.textContent = 'You get one short alert for this order only. We do not keep your phone afterwards.'; box.appendChild(s);
    var b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = 'Tell me when it\u2019s ready'; box.appendChild(b);
    b.onclick = function () {
      b.disabled = true; s.textContent = 'Setting up...'; s.style.color = '';
      subscribe().then(function (sub) { return api('/ready/join', { sub: sub.toJSON(), bizId: bizId, orderId: orderId, app: app(), kind: 'order' }); })
        .then(function () { b.style.display = 'none'; s.textContent = 'Done. We will send one alert when it is ready. You can close this page.'; })
        .catch(function (e) { b.disabled = false; s.textContent = (e && e.message) || 'Could not turn on the alert. Please watch the pickup screen.'; s.style.color = '#ff8a8a'; });
    };
    if (before && before.parentNode === mount) mount.insertBefore(box, before); else mount.appendChild(box);
  }
  window.VQRest = { teamPanel: teamPanel, newOrder: newOrder, ready: ready, customerOffer: customerOffer, on: flag };
})();
