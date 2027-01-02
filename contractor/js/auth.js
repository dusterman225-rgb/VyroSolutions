(function () {
  firebase.initializeApp(window.VYRO_FIREBASE_CONFIG);
  var auth = firebase.auth();
  var db = firebase.firestore();
  var stamp = firebase.firestore.FieldValue.serverTimestamp;
  var busy = false;

  function friendly(err) {
    var map = {
      'auth/email-already-in-use': 'That email already has an account. Sign in with it, then use the invitation on the home screen.',
      'auth/invalid-email': 'That email address does not look right.',
      'auth/weak-password': 'Choose a stronger password (at least 10 characters).',
      'auth/invalid-credential': 'Email or password is incorrect.',
      'auth/wrong-password': 'Email or password is incorrect.',
      'auth/user-not-found': 'Email or password is incorrect.',
      'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
      'auth/network-request-failed': 'No connection. Check your internet and try again.',
      'permission-denied': 'Permission denied. Check the Firestore rules were published, or you may not have access.',
      'vyro/email-in-use': 'That email already has a Vyqil login with a different password. Type that login\'s password here to add this business to it, or go to the sign in page and tap "Forgot your password?".',
      'vyro/no-business': 'No business found for this account. You may have been removed from the team.'
    };
    if (window.vyroSigningOut && err && err.code === 'permission-denied') return 'Signing out...';
    return map[err && err.code] || 'Something went wrong. Please try again.';
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  // Creates a login and a business. If the email already has a Vyqil login (for example a customer or an employee who now
  // owns a business), the same password signs in and the new business is added to that one login.
  async function signUp(email, password, businessName, product) {
    busy = true;
    try {
      var cred, existing = false, bizRefId = '';
      try { cred = await auth.createUserWithEmailAndPassword(email, password); }
      catch (e0) {
        if (e0 && e0.code === 'auth/email-already-in-use') {
          try { cred = await auth.signInWithEmailAndPassword(email, password); existing = true; }
          catch (e1) { throw { code: 'vyro/email-in-use' }; }
        } else { throw e0; }
      }
      try {
        var uid = cred.user.uid;
        var bizRef = db.collection('businesses').doc(); bizRefId = bizRef.id;
        var batch = db.batch();
        batch.set(bizRef, { name: businessName, ownerUid: uid, product: product || 'contractor', createdAt: stamp() });
        batch.set(bizRef.collection('members').doc(uid), { role: 'owner', email: email.toLowerCase(), createdAt: stamp() });
        var ud = { email: email.toLowerCase(), bizId: bizRef.id, bizIds: firebase.firestore.FieldValue.arrayUnion(bizRef.id) };
        if (!existing) ud.createdAt = stamp();
        batch.set(db.collection('users').doc(uid), ud, { merge: true });
        await batch.commit();
      } catch (e) {
        if (!existing) { try { await cred.user.delete(); } catch (_) {} }
        throw e;
      }
      try { await makeBrand(bizRefId, businessName, product || 'contractor'); } catch (_) {}
      if (!existing) { try { await cred.user.sendEmailVerification(); } catch (_) { /* optional */ } }
      return cred.user;
    } finally { busy = false; }
  }

  function randomPassword() {
    var a = new Uint8Array(24); crypto.getRandomValues(a);
    return Array.from(a, function (x) { return x.toString(36).padStart(2, '0'); }).join('') + 'Aa1!';
  }

  // Firebase emails a link that lets the person choose their own password.
  async function sendLoginEmail(email) {
    try {
      await auth.sendPasswordResetEmail(email, { url: location.origin + location.pathname.replace(/[^\/]*$/, '') + 'login.html' });
    } catch (e) {
      await auth.sendPasswordResetEmail(email);
    }
  }

  // Owner or supervisor adds a team member. A brand new email gets a login with a random password nobody sees.
  // An email that already has a Vyqil account gets an INVITATION instead; they accept it after signing in.
  async function addMember(bizId, email, name, role, extra) {
    email = String(email || '').trim().toLowerCase();
    var app2 = firebase.initializeApp(window.VYRO_FIREBASE_CONFIG, 'second-' + Date.now());
    var a2 = app2.auth();
    var d2 = app2.firestore();
    var uid = null;
    try {
      await a2.setPersistence(firebase.auth.Auth.Persistence.NONE);
      var cred;
      try {
        cred = await a2.createUserWithEmailAndPassword(email, randomPassword());
      } catch (e) {
        if (e && e.code === 'auth/email-already-in-use') { return await invitePerson(bizId, email, name, role, extra); }
        throw e;
      }
      uid = cred.user.uid;
      try {
        await d2.collection('users').doc(uid).set({ email: email, bizId: bizId, bizIds: [bizId], createdAt: stamp() });
        var mdoc = { role: role, email: email, name: name, addedBy: auth.currentUser.uid, createdAt: stamp() };
        if (extra) { Object.keys(extra).forEach(function (k) { mdoc[k] = extra[k]; }); }
        await db.collection('businesses').doc(bizId).collection('members').doc(uid).set(mdoc);
      } catch (e) {
        try { await d2.collection('users').doc(uid).delete(); } catch (_) {}
        try { await cred.user.delete(); } catch (_) {}
        throw e;
      }
      var emailSent = true;
      try { await sendLoginEmail(email); } catch (e) { emailSent = false; }
      return { uid: uid, emailSent: emailSent };
    } finally {
      try { await a2.signOut(); } catch (_) {}
      try { await app2.delete(); } catch (_) {}
    }
  }

  // ---- people who work for more than one business ----
  async function invitePerson(bizId, email, name, role, extra) {
    var b = await db.collection('businesses').doc(bizId).get();
    var inv = { email: email, bizId: bizId, bizName: (b.data() && b.data().name) || '', product: (b.data() && b.data().product) || '',
      role: role, name: name || '', addedBy: auth.currentUser.uid, createdAt: stamp() };
    if (extra && extra.title) inv.title = extra.title;
    if (extra && extra.perms) inv.perms = extra.perms;
    await db.collection('invites').doc(email + '__' + bizId).set(inv);
    return { invited: true, emailSent: false };
  }
  async function myInvites() {
    var u = auth.currentUser; if (!u || !u.email) return [];
    var s = await db.collection('invites').where('email', '==', u.email.toLowerCase()).get();
    var out = []; s.forEach(function (d) { var x = d.data(); x.id = d.id; out.push(x); }); return out;
  }
  async function acceptInvite(inv) {
    var u = auth.currentUser;
    var mdoc = { role: inv.role, email: u.email.toLowerCase(), name: inv.name || '', addedBy: inv.addedBy, inviteId: inv.id, createdAt: stamp() };
    if (inv.title) mdoc.title = inv.title; if (inv.perms) mdoc.perms = inv.perms;
    await db.collection('businesses').doc(inv.bizId).collection('members').doc(u.uid).set(mdoc);
    await db.collection('users').doc(u.uid).set({ bizId: inv.bizId, bizIds: firebase.firestore.FieldValue.arrayUnion(inv.bizId) }, { merge: true });
    try { await db.collection('invites').doc(inv.id).delete(); } catch (_) {}
  }
  async function declineInvite(inv) { await db.collection('invites').doc(inv.id).delete(); }
  // Businesses this login belongs to (current one first).
  async function myWorkplaces(ctx) {
    var ud = await db.collection('users').doc(auth.currentUser.uid).get();
    var ids = (ud.data() && ud.data().bizIds) || []; var cur = ctx && ctx.bizId;
    if (cur && ids.indexOf(cur) < 0) ids = ids.concat([cur]);
    var out = [];
    await Promise.all(ids.map(async function (id) {
      try {
        var r = await Promise.all([db.collection('businesses').doc(id).get(), db.collection('businesses').doc(id).collection('members').doc(auth.currentUser.uid).get()]);
        if (r[0].exists && r[1].exists) out.push({ id: id, name: r[0].data().name || 'Business', product: r[0].data().product || '', role: r[1].data().role });
      } catch (_) {}
    }));
    return out;
  }
  function homeFor(w) {
    var p = w.product || Object.keys(w.apps || {}).filter(function (k) { return w.apps[k]; })[0] || '';
    return p === 'restaurant' ? '/restaurant/index.html' : p === 'takeout' ? '/takeout/index.html' : p === 'foodtruck' ? '/foodtruck/index.html' : p === 'retail' ? '/retail/index.html' : p === 'contractor' ? '/contractor/app.html' : '/dashboard.html';
  }
  async function switchWorkplace(id, fromId) {
    var add = [id]; if (fromId) add.push(fromId);
    await db.collection('users').doc(auth.currentUser.uid).set({ bizId: id, bizIds: firebase.firestore.FieldValue.arrayUnion.apply(null, add) }, { merge: true });
  }
  // Draws "your workplaces" and "invitations" into a container element.
  async function mountSwitcher(ctx, box, opts) {
    try {
      var list = await myWorkplaces(ctx), inv = await myInvites();
      box.textContent = '';
      inv.forEach(function (i) {
        var c = el('div', 'card'); c.appendChild(el('div', 'note', (i.bizName || 'A business') + ' invited you to join as ' + i.role + '.'));
        var a = el('button', 'btn', 'Accept and switch'); a.type = 'button';
        a.addEventListener('click', async function () { a.disabled = true; try { await acceptInvite(i); location.reload(); } catch (e) { c.appendChild(el('div', 'note err', friendly(e))); a.disabled = false; } });
        var d = el('button', 'btn ghost', 'Decline'); d.type = 'button';
        d.addEventListener('click', async function () { try { await declineInvite(i); c.remove(); } catch (e) {} });
        c.appendChild(a); c.appendChild(d); box.appendChild(c);
      });
      var owned = list.filter(function (w) { return w.role === 'owner'; });
      var chain = !!(opts && opts.chainUrl) && owned.length > 1 && ctx.role === 'owner';
      if (list.length > 1) {
        list.sort(function (x, y) { return x.name.localeCompare(y.name); });
        var c2 = el('div', 'card'); c2.appendChild(el('div', 'note', chain ? 'Your locations. Pick one to work in, or see them all together.' : 'You work at more than one business. Switch workplace:'));
        var sel = document.createElement('select'); sel.style.width = '100%';
        list.forEach(function (w) { var o = document.createElement('option'); o.value = w.id; o.textContent = w.name + ({ restaurant: ' \u00b7 Restaurant', takeout: ' \u00b7 Takeout', foodtruck: ' \u00b7 Food Truck', retail: ' \u00b7 Retail', contractor: ' \u00b7 Contractor' }[w.product] || '') + (w.id === ctx.bizId ? ' (current)' : ''); if (w.id === ctx.bizId) o.selected = true; sel.appendChild(o); });
        if (chain) { var oa = document.createElement('option'); oa.value = '__all'; oa.textContent = 'All locations (summary)'; sel.appendChild(oa); }
        sel.addEventListener('change', async function () {
          if (sel.value === '__all') { location.href = opts.chainUrl; return; }
          if (sel.value === ctx.bizId) return;
          sel.disabled = true; try {
            await switchWorkplace(sel.value, ctx.bizId);
            var pick = list.filter(function (w) { return w.id === sel.value; })[0], here = pick && (pick.product === APP || (pick.apps && pick.apps[APP]) || (!pick.product && APP === 'contractor'));
            if (here || !pick) { location.reload(); } else { location.href = homeFor(pick); }   // a different kind of business opens in its own app
          } catch (e) { sel.disabled = false; }
        });
        c2.appendChild(sel); box.appendChild(c2);
      }
    } catch (e) { /* the switcher is optional */ }
  }


  // Separate sign-ins: contractor team, restaurant team, and customers each use their own door.
  async function signInAs(kind, email, pw) {
    busy = true;
    try {
      var cred = await auth.signInWithEmailAndPassword(email, pw);
      var ud = await db.collection('users').doc(cred.user.uid).get();
      var data = ud.exists ? ud.data() : {}, bizId = data.bizId, want = kind === 'restaurant' ? 'restaurant' : 'contractor';
      async function hasApp(id, w) {
        try { var b = await db.collection('businesses').doc(id).get(); if (!b.exists) return false; var d = b.data(); return (d.product || 'contractor') === w || !!(d.apps && d.apps[w]); } catch (e) { return false; }
      }
      var wrong = null;
      if (!bizId) {
        wrong = 'This is a customer account, not a business or team login. Use the customer sign in.';
      } else {
        if (!(await hasApp(bizId, want))) {
          // Someone who works for both kinds of business: switch them to the right one.
          var ids = (data.bizIds || []).filter(function (x) { return x !== bizId; }), found = null;
          for (var i = 0; i < ids.length && !found; i++) { if (await hasApp(ids[i], want)) found = ids[i]; }
          if (found) { await db.collection('users').doc(cred.user.uid).set({ bizId: found, bizIds: firebase.firestore.FieldValue.arrayUnion(bizId, found) }, { merge: true }); }
          else { wrong = 'This login has no ' + (want === 'restaurant' ? 'restaurant' : 'contractor') + ' business on it. Use the sign in for your business type, or ask the owner to turn this app on.'; }
        }
      }
      if (wrong) { await auth.signOut(); busy = false; throw { msg: wrong }; }
      busy = false;
      return cred.user;
    } catch (e) { busy = false; throw e; }
  }

  function signIn(email, password) { return auth.signInWithEmailAndPassword(email, password); }
  function resetPassword(email) { return auth.sendPasswordResetEmail(email); }
  // Owners go back to the owner sign-in. Employees go back to their business's own sign-in link.
  function loginUrl() { try { return localStorage.getItem('vyro_login_url') || '/login.html'; } catch (e) { return '/login.html'; } }
  function signOut() { try { document.documentElement.style.visibility = 'hidden'; setTimeout(function () { document.documentElement.style.visibility = ''; }, 5000); } catch (e) { /* ignore */ } window.vyroSigningOut = true; try { sessionStorage.removeItem('vyroHelp'); } catch (e) { /* ignore */ } try { Object.keys(sessionStorage).forEach(function (k) { if (k.indexOf('vyroConsentS_') === 0) sessionStorage.removeItem(k); }); } catch (e) { /* ignore */ } try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('vyroByo_') === 0) localStorage.removeItem(k); }); } catch (e) { /* ignore */ } return auth.signOut(); }

  // ---- The email must be confirmed before the app opens. Accounts made before 18 Nov 2026 are exempt so nobody is locked out. ----
  // Two-step sign-in (authenticator app): runs after the email check. Skipped for anonymous visitors.
  function vq2fa(cu, cb) {
    if (window.VQ2FA) { window.VQ2FA.gate(cu, cb); return; }
    var s = document.createElement('script'); s.src = '/shared/tfa.js'; s.onload = function () { window.VQ2FA.gate(cu, cb); }; s.onerror = function () { cb(cu); }; document.head.appendChild(s);
  }
  function vqGate(u, done0) {
    var done = function (x) { var cu = x || u; if (cu && !cu.isAnonymous && cu.email) vq2fa(cu, done0); else done0(cu); };
    var made = u && u.metadata && u.metadata.creationTime ? Date.parse(u.metadata.creationTime) : 0;
    if (!u || u.emailVerified || u.isAnonymous || !u.email || (made && made < Date.parse('2026-11-18T00:00:00Z'))) { done(u); return; }
    if (document.getElementById('vqVerify')) return;
    var o = document.createElement('div'); o.id = 'vqVerify'; o.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#05070a;color:#eef3f8;overflow:auto;font-family:system-ui,Arial,sans-serif';
    var w = document.createElement('div'); w.style.cssText = 'max-width:440px;margin:0 auto;padding:48px 20px;text-align:center'; o.appendChild(w);
    function mk(t, x, s) { var n = document.createElement(t); if (x) n.textContent = x; if (s) n.style.cssText = s; return n; }
    w.appendChild(mk('h1', 'Confirm your email', 'font-size:1.5rem;margin:0 0 10px'));
    w.appendChild(mk('p', 'We sent a link to ' + u.email + '. Open it, then come back here and tap the button below. Check your spam folder if you cannot find it.', 'color:#9fb0c4;line-height:1.5'));
    var msg = mk('div', '', 'min-height:22px;margin:14px 0;color:#9fd6fb;font-size:.9rem');
    var bs = 'display:block;width:100%;box-sizing:border-box;min-height:46px;margin:10px 0;border-radius:12px;font:600 16px system-ui,Arial,sans-serif;cursor:pointer;';
    var ok = mk('button', 'I have confirmed my email', bs + 'background:#4B9CD3;color:#04121f;border:0'), again = mk('button', 'Send the email again', bs + 'background:none;color:#eef3f8;border:1px solid #27405c'), out = mk('button', 'Sign out', bs + 'background:none;color:#9fb0c4;border:0');
    ok.type = again.type = out.type = 'button'; w.appendChild(msg); w.appendChild(ok); w.appendChild(again); w.appendChild(out); document.body.appendChild(o);
    var finished = false;
    function check(quiet) {
      return u.reload().then(function () {
        var cu = auth.currentUser || u;
        if (cu.emailVerified) { if (finished) return; finished = true; document.removeEventListener('visibilitychange', onVis); o.remove(); done(cu); }
        else if (!quiet) { msg.style.color = '#ffb4b4'; msg.textContent = 'Not confirmed yet. Open the link in the email first.'; }
      }, function () { if (!quiet) { msg.style.color = '#ffb4b4'; msg.textContent = 'Could not check. Try again.'; } });
    }
    function onVis() { if (!document.hidden) check(true); }
    document.addEventListener('visibilitychange', onVis);
    ok.onclick = function () { msg.style.color = '#9fd6fb'; msg.textContent = 'Checking...'; check(false); };
    again.onclick = function () { again.disabled = true; u.sendEmailVerification().then(function () { msg.style.color = '#9fd6fb'; msg.textContent = 'Sent. It can take a minute to arrive.'; }, function (e) { msg.style.color = '#ffb4b4'; msg.textContent = e && e.code === 'auth/too-many-requests' ? 'Too many tries. Wait a few minutes.' : 'Could not send. Try again.'; }).then(function () { setTimeout(function () { again.disabled = false; }, 30000); }); };
    out.onclick = function () { finished = true; document.removeEventListener('visibilitychange', onVis); o.remove(); try { auth.signOut(); } catch (x) { /* ignore */ } };
  }
  function requireAuth(cb) {
    var handled = false, wait = null;
    auth.onAuthStateChanged(function (u) {
      if (!u) {
        // Right after signing in, the saved login can take a moment to be read. Give it a few seconds before sending the person back to sign in.
        if (handled || window.vyroSigningOut) { if (window.vyroSigningOut || !auth.currentUser) location.replace(loginUrl()); return; }
        if (!wait) wait = setTimeout(function () { wait = null; if (!handled && !auth.currentUser) location.replace(loginUrl()); }, 3000);
        return;
      }
      if (wait) { clearTimeout(wait); wait = null; }
      if (handled) return; handled = true;
      if (/portal/.test(location.pathname)) { cb(u); } else { vqGate(u, cb); }
    });
  }
  function redirectIfSignedIn() {
    auth.onAuthStateChanged(async function (u) {
      if (!u || busy) return;
      // Contractors and team members go to the app; customers (no business) go to their portal.
      var dest = 'app.html';
      try { var d = await db.collection('users').doc(u.uid).get(); if (!d.exists || !d.data().bizId) dest = 'portal.html'; } catch (e) { /* default */ }
      location.replace(dest);
    });
  }

  var APP = 'contractor';
  var RESERVED = ['login', 'logout', 'signup', 'admin', 'api', 'app', 'www', 'help', 'support', 'restaurant', 'takeout', 'foodtruck', 'contractor', 'network', 'vyro', 'vyrosystems', 'index', 'portal', 'settings', 'home', 'static', 'css', 'js', 'images', 'shared', 'docs', 'workers', 'retail', 'crm', 'account', 'dashboard', 'business', 'legal', 'go', 'index', 'pricing', 'about', 'packages', 'privacy', 'terms', 'security', 'contact', 'status', 'icons', 'tests', 'sw', 'manifest'];
  function slugify(n) { var s = String(n || '').toLowerCase().replace(/['\u2019]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '').slice(0, 26); if (s.length < 3) s = (s + 'biz').slice(0, 3) + Math.floor(100 + Math.random() * 900); return s; }
  async function brandFree(slug, bizId) {
    if (RESERVED.indexOf(slug) >= 0) return false;
    var d = await db.collection('publicBrands').doc(slug).get();
    return !d.exists || d.data().bizId === bizId;
  }
  async function makeBrand(bizId, name, product, colors) {
    try {
      var base = slugify(name), slug = base;
      for (var i = 2; i < 40 && !(await brandFree(slug, bizId)); i++) { slug = base.slice(0, 26) + i; }
      var doc = { name: name, bizId: bizId, product: product || APP, tagline: '', createdAt: stamp(), updatedAt: stamp() };
      if (colors && colors.accent) { doc.accent = colors.accent; doc.bg = colors.bg; doc.text = colors.text; }
      await db.collection('publicBrands').doc(slug).set(doc);
      await db.collection('businesses').doc(bizId).update({ slug: slug });
      return slug;
    } catch (e) { return ''; }   // best effort: the owner can set it up later in Settings
  }

  // Make this business the current one, but only if the signed-in person is really on its team. Returns their role, or ''.
  async function enterBusiness(bizId) {
    var u = auth.currentUser; if (!u || !bizId) return '';
    try {
      var m = await db.collection('businesses').doc(bizId).collection('members').doc(u.uid).get();
      if (!m.exists) return '';
      await db.collection('users').doc(u.uid).set({ bizId: bizId, bizIds: firebase.firestore.FieldValue.arrayUnion(bizId) }, { merge: true });
      return m.data().role || 'employee';
    } catch (e) { return ''; }
  }
  // The signed-in person's role in their current business.
  async function currentRole() {
    var u = auth.currentUser; if (!u) return '';
    try { var d = await db.collection('users').doc(u.uid).get(), id = d.data() && d.data().bizId; if (!id) return ''; var m = await db.collection('businesses').doc(id).collection('members').doc(u.uid).get(); return m.exists ? (m.data().role || '') : ''; } catch (e) { return ''; }
  }

  async function loadContext(user) {
    var u = await db.collection('users').doc(user.uid).get();
    if (!u.exists || !u.data().bizId) { throw { code: 'vyro/no-business' }; }
    var bizRef = db.collection('businesses').doc(u.data().bizId);
    var res = await Promise.all([bizRef.get(), bizRef.collection('members').doc(user.uid).get()]);
    if (res[0].exists && res[1].exists) {
    var bizData0 = res[0].exists ? res[0].data() : null;
    if (bizData0 && !((bizData0.product || 'contractor') === APP || (bizData0.apps && bizData0.apps[APP]))) {
      // Signed in to another app with this same login? The shared "current business" may point at that app's business. Switch to this app's one.
      var others = (u.data().bizIds || []).filter(function (x) { return x !== bizRef.id; });
      for (var oi = 0; oi < others.length; oi++) {
        try {
          var rr = db.collection('businesses').doc(others[oi]), pair = await Promise.all([rr.get(), rr.collection('members').doc(user.uid).get()]);
          if (pair[0].exists && pair[1].exists && ((pair[0].data().product || 'contractor') === APP || (pair[0].data().apps && pair[0].data().apps[APP]))) {
            await db.collection('users').doc(user.uid).set({ bizId: rr.id }, { merge: true }); bizRef = rr; res = pair; break;
          }
        } catch (e) { /* try the next one */ }
      }
    }
    }
    if (!res[0].exists || !res[1].exists) { throw { code: 'vyro/no-business' }; }
    if (res[0].data().status === 'closed') { throw { code: 'vyro/closed', message: 'This business is closed. The owner can reopen it in Vyqil Network.' }; }
    try { var rl = res[1].data().role, sg = (res[0].data()).slug; window.VYRO_HELP_ROLE = rl; if (rl === 'owner' || rl === 'gm') localStorage.removeItem('vyro_login_url'); else localStorage.setItem('vyro_login_url', '/team-login.html')  } catch (e) { /* ignore */ }
    return { user: user, bizId: bizRef.id, bizRef: bizRef, biz: res[0].data(), me: res[1].data(), role: res[1].data().role };
  }

  // Sign-in required, then loads the business. Errors show in the element with id="err".
  function start(cb) {
    requireAuth(async function (user) {
      try {
        var ctx = await loadContext(user);
        if (window.VYRO_STAFF_ONLY && ctx.role !== 'owner' && ctx.role !== 'gm' && ctx.role !== 'supervisor') {
          Array.prototype.forEach.call(document.querySelectorAll('.wrap > *'), function (n) {
            if (!n.classList.contains('brand') && !n.classList.contains('back') && n.id !== 'err') n.style.display = 'none';
          });
          var ee = document.getElementById('err');
          if (ee) ee.textContent = 'Only the owner or a supervisor can use this page.';
          return;
        }
        try { var es = document.createElement('script'); es.src = '/shared/errlog.js'; es.onload = function () { try { window.vyroErr.install(ctx); } catch (x) {} }; document.head.appendChild(es); } catch (x) { /* problem log is optional */ }
        try { var ei = document.createElement('script'); ei.src = '/shared/idle.js'; ei.onload = function () { try { window.vyroIdle.start(ctx, function () { return signOut().then(function () { location.href = loginUrl(); }); }); } catch (x) {} }; document.head.appendChild(ei); } catch (x) { /* idle sign-out is optional */ }
        try { var em = document.createElement('script'); em.src = '/contractor/js/menu.js'; em.onload = function () { try { window.vmenu.mount(ctx); } catch (x) { /* menu is optional */ } }; document.head.appendChild(em); } catch (x) { /* menu is optional */ }
        try { var en = function () { try { window.vnav.bar(ctx); } catch (x) { /* bottom bar is optional */ } }; if (window.vnav) en(); else { var nv = document.createElement('script'); nv.src = '/contractor/js/nav.js'; nv.onload = en; document.head.appendChild(nv); } } catch (x) { /* bottom bar is optional */ }
        try { var ev = document.createElement('script'); ev.src = '/contractor/js/voice.js'; ev.onload = function () { try { window.vvoice.mount(ctx); } catch (x) { /* voice is optional */ } }; document.head.appendChild(ev); } catch (x) { /* voice is optional */ }
        await cb(ctx);
      } catch (err) {
        if (err && err.code === 'vyro/no-business' && !/portal/.test(location.pathname)) { location.replace('portal.html'); return; }
        var e = document.getElementById('err');
        if (e) { e.textContent = friendly(err); }
      }
    });
  }

  // Change log (best effort). Owners can read it in the rules; nobody can edit or delete entries.
  function audit(ctx, action, detail) {
    try {
      return ctx.bizRef.collection('audit').add({
        action: String(action).slice(0, 60), detail: String(detail || '').slice(0, 300),
        by: ctx.user.uid, byEmail: ctx.user.email || '', role: ctx.role, at: stamp()
      }).catch(function () { /* never block the real action */ });
    } catch (e) { return Promise.resolve(); }
  }

  function nameOf(m) { if (!m) return ''; if (m.name) return m.name; var e = String(m.email || ''); var l = e.split('@')[0].replace(/[._-]+/g, ' ').trim(); return l ? l.replace(/\b\w/g, function (c) { return c.toUpperCase(); }) : 'Team member'; }
  function who(ctx) { return nameOf(ctx.me || { email: ctx.user.email }); }
  window.vyro = { loginUrl: loginUrl, enterBusiness: enterBusiness, currentRole: currentRole, slugify: slugify, brandFree: brandFree, makeBrand: makeBrand, RESERVED: RESERVED, nameOf: nameOf, who: who, audit: audit, auth: auth, db: db, stamp: stamp, friendly: friendly, el: el,
    signUp: signUp, addMember: addMember, mountSwitcher: mountSwitcher, myInvites: myInvites, acceptInvite: acceptInvite, sendLoginEmail: sendLoginEmail,
    signIn: signIn, signInAs: signInAs, resetPassword: resetPassword, signOut: signOut,
    requireAuth: requireAuth, redirectIfSignedIn: redirectIfSignedIn,
    loadContext: loadContext, start: start };

  // Staff pages: the logo goes to the dashboard and a small Log out button sits on every page. Customer and portal pages are left alone.
  try {
    if (!/(^|\/)(login|signup|index|choose|accept|estimate-view|invoice-view|portal|portal-login|portal-doc|customer)(\.html)?\/?$/.test(location.pathname)) {
      var chrome = function (u) {
        if (!u || u.isAnonymous || document.getElementById('vqLogout')) return;
        if (!document.querySelector('.brand, .topbar')) return;
        Array.prototype.forEach.call(document.querySelectorAll('img.mark-small'), function (im) {
          if (im.closest('a')) return; var a = document.createElement('a'); a.href = 'app.html'; a.setAttribute('aria-label', 'Go to dashboard'); im.parentNode.insertBefore(a, im); a.appendChild(im); a.style.cssText = 'display:inline-block;line-height:0';
        });
      };
      var go = function () { auth.onAuthStateChanged(chrome); };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
    }
  } catch (e) { /* optional */ }

  // Help chat on every page. It remembers the conversation while the person moves between pages.
  try {
    if (!window.__vyroHelpbot && !/assistant(\.html)?\/?$/.test(location.pathname)) {
      var addScript = function (src, done) {
        var s = document.createElement('script'); s.src = src; if (done) s.onload = done; document.head.appendChild(s);
      };
      addScript('/shared/helpbot-config.js', function () { addScript('js/helpbot.js'); });
    }
  } catch (e) { /* the help chat is optional */ }
})();

// ---- Required boxes glow blue while empty (same look as Estimates: js/needs.js). Pages that already call vneeds.watch themselves are left alone. ----
(function () {
  var REQ = { 'customers.html': ['#name'], 'leads.html': ['#name'], 'profile.html': ['#name'], 'subs.html': ['#name'], 'team.html': ['#mname', '#memail'], 'timelog.html': ['#amt', '#date'], 'community.html': ['#place'] };
  function markReq() {
    var f = (location.pathname.split('/').pop() || '').toLowerCase(), list = REQ[f]; if (!list || window.__reqWatching) return; window.__reqWatching = true;
    function go() { try { vneeds.watch(list); } catch (e) { /* cosmetic */ } }
    if (window.vneeds) go(); else { var sc = document.createElement('script'); sc.src = 'js/needs.js'; sc.onload = go; document.head.appendChild(sc); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', markReq); else markReq();
})();

/* Vyqil dropdowns: every list looks the same (blue and black) */
(function () { if (window.__vqSelLoad) return; window.__vqSelLoad = 1; var s = document.createElement('script'); s.src = '/shared/vqselect.js'; document.head.appendChild(s); })();