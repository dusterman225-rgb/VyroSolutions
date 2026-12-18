// VyqilPay payment alerts: a phone notification when someone pays you or requests a payment, even when the app is closed.
// The alert only says that something arrived. Amounts, names, notes and wallet details are never in it.
(function () {
  "use strict";
  var FLAG = "vq_pay_alerts";
  var box = document.getElementById("pay-alerts-box");
  if (!box) return;
  function base() { return String((window.VYRO_CONFIG || {}).recordsUrl || "").replace(/\/+$/, ""); }
  function flag() { try { return localStorage.getItem(FLAG) === "1"; } catch (e) { return false; } }
  function setFlag(v) { try { if (v) localStorage.setItem(FLAG, "1"); else localStorage.removeItem(FLAG); } catch (e) { /* ignore */ } }
  function supported() { return !!(window.Notification && "serviceWorker" in navigator && "PushManager" in window); }
  function iosNeedsInstall() { var ios = /iPhone|iPad|iPod/.test(navigator.userAgent), st = window.navigator.standalone || (window.matchMedia && matchMedia("(display-mode: standalone)").matches); return ios && !st; }
  function reg() { return navigator.serviceWorker.register("sw.js").then(function () { return navigator.serviceWorker.ready; }); }
  function key(b) { var x = b.replace(/-/g, "+").replace(/_/g, "/"); while (x.length % 4) x += "="; var r = atob(x), o = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
  function api(path, body) {
    var u = window.firebase && firebase.auth().currentUser; if (!u) return Promise.reject(new Error("Please sign in again."));
    return u.getIdToken().then(function (tok) { return fetch(base() + path, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tok }, body: JSON.stringify(body || {}) }); })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.detail || ("The alerts service said no (" + (j.error || r.status) + ").")); return j; }); });
  }
  function enable() {
    if (!base()) return Promise.reject(new Error("Alerts are not set up yet."));
    if (!supported()) return Promise.reject(new Error("This browser cannot receive alerts while it is closed."));
    if (iosNeedsInstall()) return Promise.reject(new Error("On iPhone, first add VyqilPay to your Home Screen (Share, then Add to Home Screen), open it from there, and turn alerts on again."));
    return Notification.requestPermission().then(function (p) { if (p !== "granted") throw new Error("Alerts are blocked. Allow notifications for this site in your browser or phone settings, then try again."); return reg(); })
      .then(function (r) { return fetch(base() + "/push/vapid").then(function (x) { return x.json(); }).then(function (v) { if (!v.key) throw new Error(v.detail || "The alerts service is not set up yet."); return r.pushManager.getSubscription().then(function (old) { return old || r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(v.key) }); }); }); })
      .then(function (sub) { return api("/push/join", { sub: sub.toJSON() }); }).then(function () { setFlag(true); })
      .catch(function (e) { if (/Failed to fetch|NetworkError|Load failed/i.test(e && e.message)) throw new Error("Could not reach the alerts service."); throw e; });
  }
  function disable() { return reg().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) { setFlag(false); if (!sub) return; return api("/push/off", { endpoint: sub.endpoint }).catch(function () { /* ignore */ }).then(function () { return sub.unsubscribe().catch(function () { /* ignore */ }); }); }); }
  function test() { return reg().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) { if (!sub) throw new Error("Turn alerts on first."); return api("/push/test", { sub: sub.toJSON() }); }); }

  function draw() {
    box.textContent = "";
    var on = flag() && window.Notification && Notification.permission === "granted";
    function mk(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
    box.appendChild(mk("div", "auth-card-title", "PAYMENT ALERTS"));
    box.appendChild(mk("p", "auth-card-text", on ? "On for this phone." : "Get a phone notification when someone pays you or requests a payment, even when VyqilPay is closed. The alert only says something arrived: no amounts, names or notes."));
    if (!supported()) { box.appendChild(mk("p", "auth-card-text", "This browser cannot receive alerts while it is closed. Try Chrome on Android, or on iPhone open this page in Safari and add it to your Home Screen.")); return; }
    if (iosNeedsInstall()) box.appendChild(mk("p", "auth-card-text", "iPhone: open this page in Safari, tap Share, then Add to Home Screen. Open VyqilPay from your Home Screen and turn alerts on there."));
    var msg = mk("p", "auth-card-text", ""); box.appendChild(msg);
    function button(label, cls, fn) { var b = mk("button", cls, label); b.type = "button"; b.onclick = function () { b.disabled = true; fn().then(function () { b.disabled = false; }, function () { b.disabled = false; }); }; box.appendChild(b); }
    if (on) {
      button("SEND A TEST ALERT", "secondary-button", function () { msg.textContent = "Sending..."; return test().then(function (r) { msg.textContent = r.ok ? "Sent. It should arrive in a few seconds." : "The phone service answered " + r.status + ". Try turning alerts off and on again."; }).catch(function (e) { msg.textContent = e.message; }); });
      button("TURN ALERTS OFF", "secondary-button", function () { return disable().then(draw); });
    } else button("TURN ON PAYMENT ALERTS", "primary-button", function () { msg.textContent = "Setting up..."; return enable().then(draw).catch(function (e) { msg.textContent = e.message || "Could not turn alerts on."; }); });
  }
  draw();
  // Alerts belong to the signed-in person: auth.js turns them off for this phone before signing out.
  if (window.firebase) { try { firebase.auth().onAuthStateChanged(function () { draw(); }); } catch (e) { /* ignore */ } }
  window.VQPayAlerts = { disable: disable, on: function () { return flag(); } };
})();
