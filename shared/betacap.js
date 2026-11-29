// Beta cap: each Vyqil app takes at most BETA_CAP new business accounts during its beta test.
// Load this after the Firebase scripts on the page that has the sign-up form:
//   <script>window.VQ_BETA_APP = 'contractor';</script>   (engine apps already have VQ_APP.id, so this line is optional there)
//   <script src="../shared/betacap.js"></script>
// It wraps account creation on the main sign-up login only (customer portals, employee invites and other
// secondary logins are not counted). The count lives in Firestore: betaCounts/{app} = { count, cap }.
// To raise or lower an app's cap later, edit "cap" in that document in the Firebase console.
(function () {
  'use strict';
  var BETA_CAP = 250;
  var MSG = 'Sorry, unfortunately the beta testing trial is full. We will officially launch the Vyqil Community on April 1, 2027. Every new member will continue to receive a 30 day free trial period.';
  function appId() { return String(window.VQ_BETA_APP || (window.VQ_APP && window.VQ_APP.id) || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  // The notice is drawn here (not by the app) so it reads the same in every app.
  function notice() {
    try {
      if (document.getElementById('vqBetaFull')) return;
      var o = document.createElement('div'); o.id = 'vqBetaFull'; o.setAttribute('role', 'alertdialog');
      o.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.72);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px';
      var c = document.createElement('div'); c.style.cssText = 'max-width:420px;background:#fff;color:#111;border-radius:14px;padding:22px;font:16px/1.5 system-ui,sans-serif;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.4)';
      var h = document.createElement('b'); h.textContent = 'The beta is full'; h.style.cssText = 'display:block;font-size:1.15rem;margin-bottom:8px';
      var p = document.createElement('p'); p.textContent = MSG; p.style.margin = '0 0 16px';
      var k = document.createElement('button'); k.type = 'button'; k.textContent = 'OK'; k.style.cssText = 'padding:10px 28px;border:0;border-radius:10px;background:#111;color:#fff;font-size:1rem;cursor:pointer';
      k.onclick = function () { o.remove(); };
      c.appendChild(h); c.appendChild(p); c.appendChild(k); o.appendChild(c); document.body.appendChild(o);
    } catch (e) { /* the error below still carries the message */ }
  }
  function full() { notice(); var e = new Error(MSG); e.code = 'vq/beta-full'; return e; }
  function fs(app) { try { return firebase.firestore(app); } catch (e) { return null; } }

  // Is there still a seat? A missing counter means the cap has not started yet, so there is room.
  async function hasRoom(db, id) {
    try {
      var d = await db.collection('betaCounts').doc(id).get();
      if (!d.exists) return true;
      var x = d.data() || {};
      return (+x.count || 0) < (+x.cap || BETA_CAP);
    } catch (e) { return true; } // never block sign-ups because the check itself could not run
  }
  // Take a seat for this new account. Returns false if the app filled up in the meantime.
  async function claim(db, id, uid) {
    var cRef = db.collection('betaCounts').doc(id), sRef = db.collection('betaSeats').doc(id + '_' + uid);
    try {
      return await db.runTransaction(async function (tx) {
        var d = await tx.get(cRef), cur = d.exists ? (+(d.data() || {}).count || 0) : 0, cap = d.exists ? (+(d.data() || {}).cap || BETA_CAP) : BETA_CAP;
        if (cur >= cap) return false;
        tx.set(sRef, { app: id, uid: uid, at: firebase.firestore.FieldValue.serverTimestamp() });
        if (d.exists) tx.update(cRef, { count: cur + 1, cap: cap }); else tx.set(cRef, { count: 1, cap: BETA_CAP });
        return true;
      });
    } catch (e) { return true; } // if the counter cannot be written, let the person in rather than lock them out
  }

  function install() {
    if (!window.firebase || !firebase.auth || !firebase.auth.Auth) return false;
    var P = firebase.auth.Auth.prototype;
    if (P.__vqBeta) return true; var orig = P.createUserWithEmailAndPassword; if (!orig) return false; P.__vqBeta = true;
    P.createUserWithEmailAndPassword = async function (email, pw) {
      var id = appId(), isMain = !this.app || this.app.name === '[DEFAULT]';
      if (!id || !isMain) return orig.call(this, email, pw);
      var db = fs(this.app); if (!db) return orig.call(this, email, pw);
      if (!(await hasRoom(db, id))) throw full();
      var cred = await orig.call(this, email, pw);
      var ok = await claim(db, id, cred.user.uid);
      if (!ok) { try { await cred.user.delete(); } catch (e) { try { await this.signOut(); } catch (e2) { /* ignore */ } } throw full(); }
      return cred;
    };
    return true;
  }
  if (!install()) { var n = 0, t = setInterval(function () { if (install() || ++n > 50) clearInterval(t); }, 100); }
  window.VQBeta = { cap: BETA_CAP, message: MSG, hasRoom: function () { var db = fs(); return db && appId() ? hasRoom(db, appId()) : Promise.resolve(true); } };
})();
