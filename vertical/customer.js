// Customer side of Vyqil appointments.
//   portal.html : a customer signs in, sees appointments and invoices, and asks for a time.
//   book.html   : anyone with a business's booking link asks for a time (spam-checked), then follows the answer on a status page.
(function () {
  var MODE = document.body.getAttribute('data-mode'), B = window.VQBook, root = document.getElementById('root');
  firebase.initializeApp(window.VYRO_FIREBASE_CONFIG);
  var db = firebase.firestore(), auth = firebase.auth ? firebase.auth() : null, FV = firebase.firestore.FieldValue;
  function el(t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  // Words each kind of business uses. The portal page of an app lives in that app's folder (/salon/portal.html), so the folder name picks the words.
  var WORDS = {
    services: { one: 'service provider', many: 'service providers', appts: 'Visits', req: 'Request a visit', bills: 'Invoices' },
    salon: { one: 'salon', many: 'salons', appts: 'Appointments', req: 'Request an appointment', bills: 'Invoices' },
    photo: { one: 'photographer', many: 'photographers', appts: 'Sessions', req: 'Request a session', bills: 'Invoices' },
    events: { one: 'event planner', many: 'event planners', appts: 'Meetings', req: 'Request a meeting', bills: 'Invoices' },
    caters: { one: 'caterer', many: 'caterers', appts: 'Tastings and meetings', req: 'Request a tasting or meeting', bills: 'Invoices' },
    auto: { one: 'shop', many: 'shops', appts: 'Service visits', req: 'Request a service visit', bills: 'Invoices' },
    lessons: { one: 'teacher', many: 'teachers', appts: 'Lessons', req: 'Request a lesson', bills: 'Bills' },
    realtor: { one: 'agent', many: 'agents', appts: 'Appointments', req: 'Request an appointment', bills: 'Invoices' }
  };
  var W = WORDS[((location.pathname.match(/\/(services|salon|photo|events|caters|auto|lessons|realtor)\//) || [])[1])] || { one: 'business', many: 'businesses', appts: 'Appointments', req: 'Request an appointment', bills: 'Invoices' };
  var APP = (location.pathname.match(/\/(services|salon|photo|events|caters|auto|lessons|realtor)\//) || [])[1] || 'services';
  function lib(file, name, fn) { if (window[name]) return fn(window[name]); var sc = document.createElement('script'); sc.src = '../shared/' + file; sc.onload = function () { fn(window[name]); }; sc.onerror = function () { fn(null); }; document.head.appendChild(sc); }
  function alertTeam(portalId, kind) { lib('custalerts.js', 'VQCust', function (V) { if (V) V.notify('custPortals', portalId, kind, APP); }); }
  function payNow(parent, p, amountCents, note) { lib('paynow.js', 'VQPayNow', function (P) { if (P) P.button(parent, p.payMethods || [], { biz: p.bizName || 'the business', amountCents: amountCents || 0, note: note || '', cls: 'btn' }); }); }
  function money(c) { c = Math.round(+c || 0); return '$' + Math.floor(c / 100).toLocaleString('en-US') + '.' + ('0' + (c % 100)).slice(-2); }
  try { window.VYRO_HELP_APP = 'customer'; window.VYRO_HELP_CHIPS = ['How do I request an appointment?', 'How do I pay?', 'I forgot my password', 'How do I contact support?']; var hc = document.createElement('script'); hc.src = '/shared/helpbot-config.js'; hc.onload = function () { var hb = document.createElement('script'); hb.src = '/shared/helpbot.js'; document.head.appendChild(hb); { var hs = document.createElement('style'); hs.textContent = '#hbBtn{right:10px!important;bottom:10px!important;padding:7px 13px!important;font-size:.8rem!important;box-shadow:0 2px 8px rgba(0,0,0,.35)!important}#hbBox{bottom:52px!important}'; document.head.appendChild(hs); } }; document.head.appendChild(hc); } catch (e) { /* optional */ }
  var qs = new URLSearchParams(location.search), PUSH = String(window.VYQIL_PUSH_URL || 'https://vyqil-push.dusterman225.workers.dev').replace(/\/$/, '');
  function friendly(e) { var m = { 'auth/invalid-credential': 'That email and password do not match.', 'auth/wrong-password': 'That email and password do not match.', 'auth/user-not-found': 'That email and password do not match.', 'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.', 'permission-denied': 'That was not allowed. Please sign in again.', unavailable: 'No connection. Try again.' }; return m[e && (e.code || '')] || (e && e.message) || 'Something went wrong. Try again.'; }
  // ---- new-item outline, dropdowns, red 7-day border and the Download PDF button (same as the Contractor portal) ----
  (function () { var st = document.createElement('style'); st.textContent = '.pcard{border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:14px;margin:10px 0;cursor:pointer;background:rgba(255,255,255,.03)}.pcard.attn{outline:2px solid #00e5ff;outline-offset:2px;box-shadow:0 0 12px rgba(0,229,255,.75),inset 0 0 6px rgba(0,229,255,.25)}.pcard small{display:block;opacity:.8;margin-top:2px}.pflag{display:inline-block;margin:8px 6px 0 0;padding:3px 10px;border-radius:999px;font-size:.75rem;font-weight:700;background:#4ba3ff;color:#031018}.pflag.soft{background:transparent;color:#4ba3ff;border:1px solid #4ba3ff}.vqneon{outline:2px solid #00e5ff;outline-offset:2px;border-radius:10px;box-shadow:0 0 12px rgba(0,229,255,.75),inset 0 0 6px rgba(0,229,255,.25)}.vqurgent{border:2px solid #ff4d4f!important;border-radius:12px;box-shadow:0 0 10px rgba(255,77,79,.45);margin:8px 0}details.vqfold{margin:10px 0;border:1px solid var(--line,#27405c);border-radius:12px;padding:0 10px}details.vqfold>summary{cursor:pointer;font-weight:700;padding:12px 0;list-style:none;display:flex;justify-content:space-between;color:#fff}details.vqfold>summary small{color:#9fb0c4;font-weight:400}'; document.head.appendChild(st); })();
  function aliveOk(id) { try { var t = (JSON.parse(localStorage.getItem('vq_alive') || '{}') || {})[id]; return !!t && Date.now() - t < 43200000; } catch (e) { return false; } }
  function aliveSet(id) { try { var m = JSON.parse(localStorage.getItem('vq_alive') || '{}') || {}; m[id] = Date.now(); localStorage.setItem('vq_alive', JSON.stringify(m)); } catch (e) { /* optional */ } }
  function seenKey(pid) { return 'vqSeenItems_' + pid; }
  function seenGet(pid) { try { return JSON.parse(localStorage.getItem(seenKey(pid)) || '{}') || {}; } catch (e) { return {}; } }
  function seenMark(pid, k) { try { var m = seenGet(pid); m[k] = 1; localStorage.setItem(seenKey(pid), JSON.stringify(m)); } catch (e) { /* optional */ } }
  function soonDue(ds) { if (!ds) return false; var d = new Date(String(ds).slice(0, 10) + 'T00:00:00'); if (isNaN(d)) d = new Date(ds); if (isNaN(d)) return false; var t = new Date(); t.setHours(0, 0, 0, 0); return (d - t) / 86400000 <= 7; }
  function foldList(parent, label, rows) {
    var rest = [];
    rows.forEach(function (r) { if (r.urgent) { r.el.classList.add('vqurgent'); parent.appendChild(r.el); } else rest.push(r.el); });
    if (!rest.length) return;
    var dt = el('details', 'vqfold'), sm = el('summary', '', label); sm.appendChild(el('small', '', rest.length + (rest.length === 1 ? ' item' : ' items'))); dt.appendChild(sm);
    rest.forEach(function (n) { dt.appendChild(n); }); if (rest.some(function (n) { return n.classList.contains('vqneon'); })) dt.classList.add('vqneon');
    parent.appendChild(dt);
  }
  function loadSC(fn) { if (window.VQSigned) return fn(); var sc = document.createElement('script'); sc.src = '../shared/signedcopy.js'; sc.onload = fn; document.head.appendChild(sc); }
  function refreshNeon() { document.querySelectorAll('details.vqfold.vqneon').forEach(function (d) { if (!d.querySelector('.vqneon')) d.classList.remove('vqneon'); }); }
  function shell(title, sub) {
    root.textContent = ''; var w = el('div', 'wrap'); var lg = el('img', 'auth logo wide'); lg.src = 'images/logo.png'; lg.alt = ''; lg.style.cssText = 'display:block;margin:0 0 10px;width:min(46vw,200px);height:auto;mix-blend-mode:screen'; w.appendChild(lg);
    var h = el('h1', '', title); h.style.cssText = 'font-size:1.15rem;text-align:left;letter-spacing:.08em;text-transform:uppercase;color:#fff;margin:6px 0'; w.appendChild(h); if (sub) { var s = el('p', 'hint', sub); s.style.textAlign = 'left'; w.appendChild(s); } root.appendChild(w); return w;
  }
  function field(parent, label, input, note) { parent.appendChild(el('label', 'f', label)); parent.appendChild(input); if (note) parent.appendChild(el('div', 'note', note)); return input; }
  function api(path, body, tok) { var h = { 'Content-Type': 'application/json' }; if (tok) h.Authorization = 'Bearer ' + tok; return fetch(PUSH + path, { method: 'POST', headers: h, body: JSON.stringify(body) }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); }); }
  var msgsAll = [], msgPaint = {}, goneN = 0;
  function msMs(m) { return m.createdAt && m.createdAt.toMillis ? m.createdAt.toMillis() : Date.now(); }
  function notify(kind, id) { if (!auth || !auth.currentUser) return; auth.currentUser.getIdToken().then(function (t) { return api('/community', { kind: kind, requestId: id }, t); }).catch(function () { /* alerts are optional */ }); }
  function loadPM(fn) { if (window.VQPayMethods) return fn(); var sc = document.createElement('script'); sc.src = '../shared/paymethods.js'; sc.onload = fn; document.head.appendChild(sc); }
  function payBox(parent, list) { var holder = el('div'); parent.appendChild(holder); loadPM(function () { try { window.VQPayMethods.view(holder, list, { cls: 'card', intro: 'Pay this business directly with any of these. They will mark your invoice paid.' }); } catch (e) { /* optional */ } }); }
  function tzOf(pg) { return (pg && pg.tz) || 'America/Los_Angeles'; }
  function status(r, pg) {
    var tz = tzOf(pg), c = el('div', 'card'); c.appendChild(el('b', '', r.typeName || 'Appointment')); c.lastChild.style.color = '#fff';
    c.appendChild(el('div', 'hint', B.fmtRange(tz, r.start, r.end)));
    if (r.reason) c.appendChild(el('div', '', r.reason)).style.margin = '6px 0';
    var label = { pending: ['Waiting for a reply', 'warn'], accepted: ['Confirmed', 'ok'], declined: ['Declined', 'bad'], countered: ['New time suggested', 'warn'], canceled: ['Canceled', 'bad'] }[r.status] || [r.status, ''];
    c.appendChild(el('span', 'pill ' + label[1], label[0])); c.lastChild.style.marginLeft = '0';
    if (r.note) c.appendChild(el('div', 'note', 'Message from the business: ' + r.note));
    return c;
  }
  // Optional rental application, shown only on a landlord's request form. Returns a function that gives the filled-in answers (or null).
  function appSection(parent, pg) {
    if (!pg || pg.product !== 'landlord') return function () { return null; };
    var d = el('details', 'card'); d.style.margin = '12px 0'; var sm = el('summary', '', 'Rental application (optional)'); sm.style.cssText = 'cursor:pointer;font-weight:700;color:#fff'; d.appendChild(sm);
    d.appendChild(el('div', 'hint', 'Fill this in if you want to apply. The landlord sees it with your appointment request.')); var f = {};
    function add(k, label, type, ph, area) { var i = el(area ? 'textarea' : 'input'); if (!area) i.type = type || 'text'; i.maxLength = area ? 300 : 80; if (ph) i.placeholder = ph; if (type === 'number') i.inputMode = 'decimal'; field(d, label, i); f[k] = i; }
    add('looking', 'Place or unit you are interested in', 'text', '2 bedroom, Unit 4B'); add('moveIn', 'When do you want to move in', 'date'); add('income', 'Monthly income before taxes ($)', 'number', '3500'); add('employer', 'Employer', 'text'); add('curAddr', 'Current address', 'text'); add('occupants', 'People who would live there', 'number', '2'); add('pets', 'Pets', 'text', 'None, or one cat'); add('refs', 'References (name and phone)', 'text', '', true);
    parent.appendChild(d);
    return function () { var o = {}, any = false; Object.keys(f).forEach(function (k) { var v = String(f[k].value || '').trim(); if (v) { o[k] = v.slice(0, k === 'refs' ? 300 : 80); any = true; } }); return any ? o : null; };
  }
  // Pick a type, a day and a time. Calls onPick({type, s, e}) whenever a time is chosen.
  function picker(parent, pg, onPick) {
    var types = pg.types || [], now = Date.now(), tz = tzOf(pg), sel = el('select'), days = el('div', 'subs'), times = el('div'), picked = null;
    types.forEach(function (t, i) { var o = el('option', '', t.name + ' (' + (t.min >= 60 ? (t.min / 60) + (t.min === 60 ? ' hour' : ' hours') : t.min + ' min') + ')'); o.value = String(i); sel.appendChild(o); });
    if (types.length > 1) field(parent, 'What kind of appointment', sel); else if (types[0]) parent.appendChild(el('div', 'hint', types[0].name));
    parent.appendChild(el('label', 'f', 'Pick a day on the calendar')); parent.appendChild(days); parent.appendChild(el('label', 'f', 'Pick a time')); parent.appendChild(times);
    function drawDays() {
      var type = types[+sel.value || 0]; days.textContent = ''; times.textContent = ''; onPick(null); if (!type) return;
      var list = B.slots(pg, type, now), by = {}, order = []; list.forEach(function (x) { var k = B.ymd(tz, x.s); if (!by[k]) { by[k] = []; order.push(k); } by[k].push(x); });
      if (!order.length) { times.appendChild(el('div', 'empty', 'No open times right now. Please check back later.')); return; }
      var MN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      var f = order[0].split('-'), vy = +f[0], vm = +f[1], last = order[order.length - 1].split('-'), maxIdx = (+last[0]) * 12 + (+last[1]), minIdx = vy * 12 + vm, chosen = null;
      var cal = el('div', 'card'); cal.style.cssText = 'padding:10px;margin:0 0 8px'; days.appendChild(cal);
      function draw() {
        cal.textContent = '';
        var head = el('div'); head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:8px';
        var pv = el('button', 'btn ghost', '‹'), nx = el('button', 'btn ghost', '›'); pv.type = nx.type = 'button'; pv.style.cssText = nx.style.cssText = 'width:44px;padding:6px 0';
        pv.disabled = vy * 12 + vm <= minIdx; nx.disabled = vy * 12 + vm >= maxIdx;
        pv.onclick = function () { vm--; if (vm < 1) { vm = 12; vy--; } draw(); }; nx.onclick = function () { vm++; if (vm > 12) { vm = 1; vy++; } draw(); };
        var tt = el('b', '', MN[vm - 1] + ' ' + vy); tt.style.color = '#fff'; head.appendChild(pv); head.appendChild(tt); head.appendChild(nx); cal.appendChild(head);
        var g = el('div'); g.style.cssText = 'display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center'; cal.appendChild(g);
        ['S', 'M', 'T', 'W', 'T', 'F', 'S'].forEach(function (d) { var h = el('div', 'hint', d); h.style.margin = '0'; g.appendChild(h); });
        var first = new Date(Date.UTC(vy, vm - 1, 1)).getUTCDay(), dim = new Date(Date.UTC(vy, vm, 0)).getUTCDate();
        for (var i = 0; i < first; i++) g.appendChild(el('div'));
        for (var d = 1; d <= dim; d++) (function (d) {
          var k = vy + '-' + ('0' + vm).slice(-2) + '-' + ('0' + d).slice(-2), open = !!by[k], b = el('button', open ? 'btn ghost' : '', String(d)); b.type = 'button';
          b.style.cssText = 'padding:9px 0;min-width:0;border-radius:8px;' + (open ? 'font-weight:700;' : 'background:none;border:0;color:#5b6570;opacity:.55;');
          if (k === chosen) { b.className = 'btn'; b.style.cssText = 'padding:9px 0;min-width:0;border-radius:8px;font-weight:700'; }
          if (open) b.onclick = function () { chosen = k; draw(); drawTimes(type, by[k]); }; else b.disabled = true;
          g.appendChild(b);
        })(d);
        cal.appendChild(el('div', 'hint', 'Days in bold have open times.')).style.marginTop = '8px';
      }
      draw();
    }
    function drawTimes(type, list) {
      times.textContent = ''; onPick(null); var g = el('div', 'qa'); g.style.gridTemplateColumns = 'repeat(2,1fr)';
      list.forEach(function (x) { var b = el('button', 'btn ghost', B.fmtTime(tz, x.s) + ' to ' + B.fmtTime(tz, x.e)); b.type = 'button'; b.onclick = function () { Array.prototype.forEach.call(g.children, function (y) { y.className = 'btn ghost'; }); b.className = 'btn'; onPick({ type: type, s: x.s, e: x.e }); }; g.appendChild(b); }); times.appendChild(g);
    }
    sel.onchange = drawDays; drawDays();
  }

  // ---------------- the customer portal ----------------
  function portal() {
    var box = shell('Customer portal', 'See your appointments and invoices, and ask for a time.');
    var inner = el('div'); box.appendChild(inner);
    function signin() {
      inner.textContent = ''; var c = el('div', 'card'); inner.appendChild(c);
      var em = el('input'); em.type = 'email'; em.autocomplete = 'email'; em.value = qs.get('e') || ''; var pw = el('input'); pw.type = 'password'; pw.autocomplete = 'current-password';
      field(c, 'Email', em); field(c, 'Password', pw); var err = el('div', 'note err'); var go = el('button', 'btn wide', 'Sign in'); go.type = 'button'; var fg = el('button', 'link', 'Forgot your password?'); fg.type = 'button'; c.appendChild(go); c.appendChild(fg); c.appendChild(err);
      go.onclick = function () { err.textContent = ''; go.disabled = true; auth.signInWithEmailAndPassword(em.value.trim(), pw.value).catch(function (e) { err.textContent = friendly(e) + (/do not match/.test(friendly(e)) ? ' First time here? Tap "Forgot your password?" to set your password.' : ''); }).then(function () { go.disabled = false; }); };
      pw.addEventListener('keydown', function (e) { if (e.key === 'Enter') go.click(); });
      fg.onclick = function () { if (!em.value.trim()) { err.textContent = 'Type your email first.'; return; } auth.sendPasswordResetEmail(em.value.trim(), { url: location.origin + location.pathname }).catch(function () { return auth.sendPasswordResetEmail(em.value.trim()); }).then(function () { err.className = 'note'; err.textContent = 'Check your email for a link to set a new password.'; }, function (e) { err.textContent = friendly(e); }); };
    }
    function pushBtn(parent) {
      if (!(window.Notification && 'serviceWorker' in navigator && 'PushManager' in window)) return;
      var b = el('button', 'btn ghost wide', 'Get alerts on this phone'); b.type = 'button'; parent.appendChild(b); var m = el('div', 'note'); parent.appendChild(m);
      function key(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var r = atob(s), o = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
      b.onclick = function () {
        m.textContent = 'Setting up...';
        Notification.requestPermission().then(function (p) { if (p !== 'granted') throw new Error('Alerts are blocked. Allow notifications for this site in your phone settings.'); return navigator.serviceWorker.register('sw.js').then(function () { return navigator.serviceWorker.ready; }); })
          .then(function (r) { return fetch(PUSH + '/vapid').then(function (x) { return x.json(); }).then(function (v) { if (!v.key) throw new Error('Alerts are not set up yet.'); return r.pushManager.getSubscription().then(function (o) { return o || r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(v.key) }); }); }); })
          .then(function (sub) { return auth.currentUser.getIdToken().then(function (t) { return api('/join', { sub: sub.toJSON(), as: 'customer' }, t); }); })
          .then(function (j) { m.textContent = j.ok ? 'Alerts are on for this phone.' : (j.detail || 'Could not turn on alerts.'); }).catch(function (e) { m.textContent = e.message || 'Could not turn on alerts.'; });
      };
    }
    function draw(u) {
      inner.textContent = ''; inner.appendChild(el('div', 'hint', 'Signed in as ' + u.email));
      if (!u.emailVerified) { inner.appendChild(el('div', 'note err', 'Please open the link in the email we sent you to set your password. Then sign in again.')); }
      else {
        var email = String(u.email).toLowerCase(), list = el('div'); inner.appendChild(list); var reqsAll = [], pages = {};
        // Same layout as the Contractor portal: a home list with one card per business (outlined, with the reason, while something needs you), and tapping a card opens that business's page.
        var openKey = null, flagMemo = {};
        function pkey(p) { return p.id || p.bizId; }
        function needsFor(p) {
          var seen = seenGet(p.id), out = { sign: 0, appr: 0, phys: 0, fresh: false }, now = Date.now(), todayS = new Date().toISOString().slice(0, 10);
          (p.invoices || []).forEach(function (n) { if (!seen['i_' + (n.n || n.t || '') + '_' + (n.a || 0)] && n.s !== 'Paid') out.fresh = true; });
          (p.quotes || []).forEach(function (n) { if (!seen['q_' + (n.n || n.t || '') + '_' + (n.a || 0) + '_' + (n.s || '')] && n.s !== 'Accepted' && n.s !== 'Declined') out.fresh = true; });
          (p.showings || []).forEach(function (k) { if (k.s === 'Scheduled' && k.d >= todayS && !seen['sh_' + k.d + '_' + (k.t || '') + '_' + String(k.a || '').slice(0, 20) + '_' + k.s]) out.fresh = true; });
          reqsAll.filter(function (r) { return r.bizId === p.bizId; }).forEach(function (r) { if (r.status !== 'pending' && !seen['a_' + r.id + '_' + r.status]) out.fresh = true; });
          out.msg = 0; msgsAll.forEach(function (x) { if (x.portalId === p.id && x.from === 'business' && !seen['m_' + msMs(x)]) out.msg++; }); if (out.msg) out.fresh = true;
          if (!p.id) return Promise.resolve(out);
          var m = flagMemo[p.id]; if (m && now - m.t < 60000) return Promise.resolve(Object.assign({}, out, m.f, { fresh: out.fresh || m.f.docFresh }));
          return db.collection('custPortals').doc(p.id).collection('docs').get().then(function (sn) {
            var f = { sign: 0, appr: 0, phys: 0, docFresh: false };
            sn.docs.forEach(function (d) { var x = d.data(); if (x.needsSignature && !x.sig) f.sign++; if (x.needsApproval && !x.approvedAt && x.response !== 'declined') f.appr++; if (x.physicalRequired && !x.physicalReceivedOn) f.phys++; if (!seen['x_' + d.id + '_' + ((x.sharedAt && x.sharedAt.seconds) || 0)]) f.docFresh = true; });
            flagMemo[p.id] = { t: now, f: f }; return Object.assign({}, out, f, { fresh: out.fresh || f.docFresh });
          }, function () { return out; });
        }
        function paint(portals) {
          list.textContent = '';
          if (!portals.length) {
            var nc = el('div', 'card'); nc.appendChild(el('div', '', goneN ? 'The business behind your portal has closed its account.' : 'There is no customer portal for ' + email + ' yet.'));
            if (!goneN) nc.appendChild(el('div', 'hint', 'Ask the business to invite this email. If you are a business owner testing, you are still signed in to your business account on this phone. Sign out, then sign in with the customer email you were invited with.'));
            var so = el('button', 'btn wide', 'Sign out and use a different email'); so.type = 'button'; so.style.marginTop = '10px'; so.onclick = function () { auth.signOut(); }; nc.appendChild(so); list.appendChild(nc); return;
          }
          var cur = openKey ? portals.filter(function (p) { return pkey(p) === openKey; })[0] : null;
          if (cur) {
            var bk = el('button', 'link', '\u2190 All my ' + W.many); bk.type = 'button'; bk.onclick = function () { openKey = null; flagMemo = {}; paint(portals); window.scrollTo(0, 0); }; list.appendChild(bk);
            list.appendChild(drawBiz(cur, pages[cur.bizId], reqsAll.filter(function (r) { return r.bizId === cur.bizId; }), u)); return;
          }
          var wrapH = el('div', 'card'); wrapH.appendChild(el('h2', '', portals.length > 1 ? 'Your ' + W.many : 'Your ' + W.one)); list.appendChild(wrapH);
          portals.forEach(function (p) {
            var box = el('div', 'pcard'); box.appendChild(el('b', '', p.bizName || 'Your business')); if (p.bizPhone) box.appendChild(el('small', '', p.bizPhone));
            box.addEventListener('click', function () { openKey = pkey(p); paint(portals); window.scrollTo(0, 0); }); wrapH.appendChild(box);
            needsFor(p).then(function (f) {
              var any = f.sign || f.appr || f.phys || f.fresh || f.msg; if (any) box.classList.add('attn');
              if (f.sign) box.appendChild(el('span', 'pflag', 'Needs your signature' + (f.sign > 1 ? ' (' + f.sign + ')' : '')));
              if (f.appr) box.appendChild(el('span', 'pflag', 'Needs your review' + (f.appr > 1 ? ' (' + f.appr + ')' : '')));
              if (f.phys) box.appendChild(el('span', 'pflag', 'Physically signed copy required' + (f.phys > 1 ? ' (' + f.phys + ')' : '')));
              if (f.msg) box.appendChild(el('span', 'pflag', 'New message' + (f.msg > 1 ? 's (' + f.msg + ')' : '')));
              else if (f.fresh) box.appendChild(el('span', 'pflag soft', 'New update'));
            });
          });
        }
        function startMsgs() {
          if (startMsgs.on) return; startMsgs.on = true;
          db.collection('custMsgs').where('custEmail', '==', email).onSnapshot(function (sn) {
            msgsAll = sn.docs.map(function (d) { var o = d.data(); o.id = d.id; return o; });
            if (openKey) { var f = msgPaint[openKey]; if (f) f(); } else if (portals.length && !document.querySelector('.portal-form-open')) paint(portals);
          }, function () { /* messages are optional */ });
        }
        var portals = []; db.collection('custPortals').where('custEmail', '==', email).get().then(function (sn) {
          portals = sn.docs.map(function (d) { var o = d.data(); o.id = d.id; return o; });
          return Promise.all(portals.map(function (p) { if (aliveOk(p.bizId)) { p._gone = false; return Promise.resolve(); } return db.collection('alive').doc(p.bizId).get().then(function () { p._gone = false; aliveSet(p.bizId); }, function (e) { p._gone = !!(e && e.code === 'permission-denied'); }); })).then(function () { goneN = portals.filter(function (p) { return p._gone; }).length; portals = portals.filter(function (p) { return !p._gone; }); return Promise.all(portals.map(function (p) { return db.collection('bookingPages').doc(p.bizId).get().then(function (d) { pages[p.bizId] = d.exists ? d.data() : null; }); })); });
        }).then(function () { paint(portals); startMsgs(); db.collection('apptRequests').where('email', '==', email).onSnapshot(function (sn) { reqsAll = sn.docs.map(function (d) { var o = d.data(); o.id = d.id; return o; });
            if (!portals.length && reqsAll.length) {
              // Booked through the booking page but not invited to a portal yet: still show their requests and appointments.
              var seenB = {}, syn = []; reqsAll.forEach(function (r) { if (r.bizId && !seenB[r.bizId]) { seenB[r.bizId] = 1; syn.push({ bizId: r.bizId, bizName: r.bizName || 'Your business', custEmail: email }); } });
              Promise.all(syn.map(function (p) { return db.collection('bookingPages').doc(p.bizId).get().then(function (d) { pages[p.bizId] = d.exists ? d.data() : null; }, function () { pages[p.bizId] = null; }); })).then(function () { if (!document.querySelector('.portal-form-open')) paint(syn); });
              return;
            }
            if (!document.querySelector('.portal-form-open')) paint(portals); }, function () { /* list is optional */ }); }, function (e) { inner.appendChild(el('div', 'note err', friendly(e))); });
        pushBtn(inner);
      }
      var out = el('button', 'link', 'Sign out'); out.type = 'button'; out.onclick = function () { auth.signOut(); }; inner.appendChild(out);
    }
    function drawBiz(p, pg, mine, u) {
      var wrap = el('div'), newCard = function () { var n = el('div', 'card'); wrap.appendChild(n); return n; };
      var c = el('div', 'card'); wrap.appendChild(c); var h = el('b', '', p.bizName || 'Your business'); h.style.color = '#fff'; h.style.fontSize = '1.05rem'; c.appendChild(h); if (p.bizPhone) { var a = el('a', '', p.bizPhone); a.href = 'tel:' + p.bizPhone.replace(/[^\d+]/g, ''); a.style.display = 'block'; c.appendChild(a); }
      var tz = tzOf(pg), now = Date.now();
      var open = pg && pg.enabled !== false && (pg.types || []).length;
      if (open) { var rb = el('button', 'btn wide', W.req); rb.type = 'button'; c.appendChild(rb); var fm = el('div'); c.appendChild(fm); rb.onclick = function () { rb.style.display = 'none'; requestForm(fm, p, pg, u); }; }
      var live = mine.filter(function (r) { return r.status === 'pending' || r.status === 'countered' || (r.status === 'accepted' && r.end >= now); }).sort(function (a, b) { return a.start - b.start; });
      var past = mine.filter(function (r) { return live.indexOf(r) < 0; }).sort(function (a, b) { return b.start - a.start; }).slice(0, 5);
      c = newCard(); var hh = el('h2', '', 'Your ' + W.appts.toLowerCase()); c.appendChild(hh); if (!live.length) c.appendChild(el('div', 'hint', 'None coming up.'));
      live.forEach(function (r) {
        var s = status(r, pg); s.style.margin = '8px 0'; var row = el('div', 'btns');
        var akey = 'a_' + r.id + '_' + r.status; if (r.status !== 'pending' && !seenGet(p.id)[akey]) { s.classList.add('vqneon'); s.addEventListener('click', function () { seenMark(p.id, akey); s.classList.remove('vqneon'); }); }
        if (r.status === 'countered' && r.counter) {
          s.appendChild(el('div', '', 'Suggested time: ' + B.fmtRange(tz, r.counter.s, r.counter.e))).style.margin = '6px 0';
          var y = el('button', 'btn sm', 'Accept this time'); y.type = 'button'; y.onclick = function () { y.disabled = true; db.collection('apptRequests').doc(r.id).update({ status: 'accepted', start: r.counter.s, end: r.counter.e, updatedAt: FV.serverTimestamp() }).then(function () { notify('aupd', r.id); }, function (e) { alert(friendly(e)); y.disabled = false; }); }; row.appendChild(y);
        }
        var cn = el('button', 'btn sm ghost', r.status === 'accepted' ? 'Cancel appointment' : 'Cancel request'); cn.type = 'button'; cn.onclick = function () { if (!confirm('Cancel this?')) return; db.collection('apptRequests').doc(r.id).update({ status: 'canceled', updatedAt: FV.serverTimestamp() }).then(function () { notify('aupd', r.id); }, function (e) { alert(friendly(e)); }); }; row.appendChild(cn); s.appendChild(row); c.appendChild(s);
      });
      past.forEach(function (r) { var rr = el('div', 'row'), m = el('div', 'm'); m.appendChild(el('b', '', r.typeName)); m.appendChild(el('span', '', B.fmtRange(tz, r.start, r.end))); rr.appendChild(m); rr.appendChild(el('span', 'pill ' + (r.status === 'accepted' ? 'ok' : 'bad'), r.status === 'accepted' ? 'Done' : r.status)); c.appendChild(rr); });
      if (!open && !live.length && !past.length) c.remove();
      if (p.id) {
        // Messages with the business, the same in every app. New replies stay outlined until tapped.
        c = newCard(); c.appendChild(el('h2', '', 'Messages'));
        c.appendChild(el('div', 'hint', 'Write to ' + (p.bizName || 'the business') + '. They are not watching this page all day' + (p.bizPhone ? ', so for anything urgent call ' + p.bizPhone : '') + '.'));
        var mth = el('div'); mth.style.cssText = 'max-height:260px;overflow:auto;margin-top:8px'; c.appendChild(mth);
        var mi = el('textarea'); mi.maxLength = 1000; mi.rows = 3; mi.placeholder = 'Write a message'; mi.style.marginTop = '8px'; c.appendChild(mi);
        var mb = el('button', 'btn wide', 'Send message'), me = el('div', 'note err'); mb.type = 'button'; c.appendChild(mb); c.appendChild(me); var lastSend = 0;
        var drawMsgs = function () {
          mth.textContent = ''; var a = msgsAll.filter(function (x) { return x.portalId === p.id; }).sort(function (x, y) { return msMs(x) - msMs(y); });
          if (!a.length) mth.appendChild(el('div', 'hint', 'No messages yet.'));
          a.forEach(function (x) {
            var biz = x.from === 'business', mk = 'm_' + msMs(x), d = el('div', 'row'); d.style.display = 'block';
            if (biz && !seenGet(p.id)[mk]) { d.classList.add('vqneon'); d.style.cursor = 'pointer'; d.addEventListener('click', function () { seenMark(p.id, mk); d.classList.remove('vqneon'); refreshNeon(); }); }
            d.appendChild(el('div', '', x.body)); var when = ''; try { when = x.createdAt && x.createdAt.toDate ? ' \u00b7 ' + x.createdAt.toDate().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''; } catch (e5) { when = ''; }
            d.appendChild(el('div', 'hint', (biz ? (p.bizName || 'Business') : 'You') + when)); mth.appendChild(d);
          }); mth.scrollTop = mth.scrollHeight;
        };
        drawMsgs(); msgPaint[p.id] = drawMsgs;
        mb.onclick = function () {
          var body = mi.value.trim(); if (!body) return; if (Date.now() - lastSend < 5000) { me.textContent = 'Please wait a few seconds between messages.'; return; }
          mb.disabled = true; me.textContent = ''; lastSend = Date.now();
          db.collection('custMsgs').add({ portalId: p.id, bizId: p.bizId, custEmail: String(u.email).toLowerCase(), custUid: u.uid, from: 'customer', body: body.slice(0, 1000), status: 'new', createdAt: FV.serverTimestamp() })
            .then(function (ref) { notify('cmsg', ref.id); mi.value = ''; mb.disabled = false; }, function (e) { mb.disabled = false; me.textContent = friendly(e); });
        };
      }
      if ((p.showings || []).length) {
        // Showings the agent scheduled: new or changed ones stay outlined until the customer taps them.
        c = newCard(); c.appendChild(el('h2', '', 'Your showings')); var shSeen = seenGet(p.id), todayS = new Date().toISOString().slice(0, 10);
        (p.showings || []).forEach(function (k) {
          var key = 'sh_' + k.d + '_' + (k.t || '') + '_' + String(k.a || '').slice(0, 20) + '_' + k.s, up = k.s === 'Scheduled' && k.d >= todayS;
          var row = el('div', 'row' + (up && !shSeen[key] ? ' vqneon' : '')), m = el('div', 'm'); m.appendChild(el('b', '', String(k.a || 'Showing').slice(0, 120)));
          var when = ''; try { when = new Date(k.d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); if (k.t) { var hm = k.t.split(':'); when += ' at ' + new Date(2000, 0, 1, +hm[0], +hm[1]).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); } } catch (e4) { when = k.d; }
          m.appendChild(el('span', '', when + (k.s && k.s !== 'Scheduled' ? ' \u00b7 ' + k.s : up ? ' \u00b7 Scheduled' : ''))); row.appendChild(m); row.style.cursor = 'pointer';
          row.addEventListener('click', function () { seenMark(p.id, key); row.classList.remove('vqneon'); refreshNeon(); }); c.appendChild(row);
        });
      }
      if ((p.picks || []).length) {
        c = newCard(); c.appendChild(el('h2', '', 'Properties you may like'));
        (p.picks || []).forEach(function (k) {
          var card = el('div', 'row'); card.style.cssText = 'display:block;padding:0;overflow:hidden;margin:10px 0';
          if (k.img && /^data:image\/jpeg;base64,/.test(k.img)) { var im = el('img'); im.src = k.img; im.alt = ''; im.loading = 'lazy'; im.style.cssText = 'display:block;width:100%;max-height:260px;object-fit:cover'; card.appendChild(im); }
          var bd = el('div'); bd.style.padding = '12px'; var t = el('b', '', String(k.t || 'Property').slice(0, 120)); t.style.color = '#fff'; bd.appendChild(t);
          if (k.pr) { var pr = el('div', '', String(k.pr).slice(0, 40)); pr.style.cssText = 'color:#4B9CD3;font-weight:700;margin-top:2px'; bd.appendChild(pr); }
          if (k.n) { var nn = el('div', 'hint', String(k.n).slice(0, 300)); nn.style.marginTop = '4px'; bd.appendChild(nn); }
          if (k.u && /^https:\/\//i.test(k.u)) { var lk = el('a', 'btn sm', 'View listing'); lk.href = k.u; lk.target = '_blank'; lk.rel = 'noopener noreferrer'; lk.style.cssText = 'display:inline-block;margin-top:8px;text-decoration:none'; bd.appendChild(lk); }
          card.appendChild(bd); c.appendChild(card);
        });
      }
      if ((p.invoices || []).length) {
        // Money summary, the same as the Contractor portal.
        var tot = 0, paidT = 0; p.invoices.forEach(function (n) { tot += +n.a || 0; if (n.s === 'Paid') paidT += +n.a || 0; });
        c = newCard(); c.appendChild(el('h2', '', 'Money'));
        [['Total billed', money(tot)], ['Paid so far', money(paidT)], ['Amount due now', money(tot - paidT)]].forEach(function (q) { var rr = el('div', 'row'); rr.appendChild(el('span', '', q[0])); rr.appendChild(el('b', '', q[1])); c.appendChild(rr); });
      }
      if ((p.invoices || []).length) {
        c = newCard(); c.appendChild(el('h2', '', W.bills)); var seen = seenGet(p.id), invHold = el('div'), invRows = []; c.appendChild(invHold);
        p.invoices.forEach(function (n) {
          var key = 'i_' + (n.n || n.t || '') + '_' + (n.a || 0), isNew = !seen[key] && n.s !== 'Paid';
          var rr = el('div', 'row' + (isNew ? ' vqneon' : '')), m = el('div', 'm'); m.appendChild(el('b', '', (n.n ? '#' + n.n + ' \u00b7 ' : '') + (n.t || 'Invoice'))); m.appendChild(el('span', '', n.d ? 'Due ' + n.d : '')); rr.appendChild(m); rr.appendChild(el('span', 'amt', money(n.a))); rr.appendChild(el('span', 'pill ' + (n.s === 'Paid' ? 'ok' : 'warn'), n.s || ''));
          var inv = function () { return { title: 'Invoice ' + (n.n || ''), body: [p.bizName || '', '', 'Invoice ' + (n.n || '') + (n.t ? ' - ' + n.t : ''), n.d ? 'Due: ' + n.d : '', 'Amount: ' + money(n.a), 'Status: ' + (n.s || '')].filter(function (x, i) { return x !== '' || i < 2; }).join('\n'), plain: true }; };
          rr.style.cursor = 'pointer';
          rr.addEventListener('click', function () { seenMark(p.id, key); rr.classList.remove('vqneon'); refreshNeon(); loadSC(function () { VQSigned.show(inv()); }); });
          var iw = el('div'); iw.appendChild(rr); if (n.s !== 'Paid') { var pw = el('div'); pw.style.cssText = 'padding:0 4px 8px'; iw.appendChild(pw); payNow(pw, p, +n.a || 0, 'Invoice ' + (n.n || '')); }
          invRows.push({ el: iw, urgent: n.s !== 'Paid' && soonDue(n.d) });
        });
        lib('custalerts.js', 'VQCust', function (V) { if (V) V.dueReminders('c' + p.id, p.bizName, p.invoices.map(function (n, ix) { return { id: (n.n || 'x' + ix), label: 'Invoice ' + (n.n || ''), due: n.d, paid: n.s === 'Paid' }; })); });
        foldList(invHold, W.bills, invRows);
      }
      if ((p.payMethods || []).length) payBox(wrap, p.payMethods);
      if ((p.quotes || []).length) {
        var qw = String(p.quoteWord || 'Quote'); c = newCard(); c.appendChild(el('h2', '', qw + 's')); var qseen = seenGet(p.id), qHold = el('div'), qRows = []; c.appendChild(qHold);
        p.quotes.forEach(function (n) {
          var key = 'q_' + (n.n || n.t || '') + '_' + (n.a || 0) + '_' + (n.s || ''), isNew = !qseen[key] && n.s !== 'Accepted' && n.s !== 'Declined';
          var rr = el('div', 'row' + (isNew ? ' vqneon' : '')), m = el('div', 'm'); m.appendChild(el('b', '', (n.n ? '#' + n.n + ' \u00b7 ' : '') + (n.t || qw))); m.appendChild(el('span', '', n.d ? 'Sent ' + n.d : '')); rr.appendChild(m); if (n.a) rr.appendChild(el('span', 'amt', money(n.a))); rr.appendChild(el('span', 'pill ' + (n.s === 'Accepted' || n.s === 'Approved' ? 'ok' : 'warn'), n.s || ''));
          var qd = function () { return { title: qw + ' ' + (n.n || ''), body: [p.bizName || '', '', qw + ' ' + (n.n || '') + (n.t ? ' - ' + n.t : ''), n.d ? 'Date: ' + n.d : '', n.a ? 'Price: ' + money(n.a) : '', 'Status: ' + (n.s || ''), '', 'To accept, tell ' + (p.bizName || 'the business') + (p.bizPhone ? ' (' + p.bizPhone + ')' : '') + '.'].filter(function (x, i) { return x !== '' || i < 2; }).join('\n'), plain: true }; };
          rr.style.cursor = 'pointer'; rr.addEventListener('click', function () { seenMark(p.id, key); rr.classList.remove('vqneon'); refreshNeon(); loadSC(function () { VQSigned.show(qd()); }); });
          qRows.push({ el: rr, urgent: false });
        });
        foldList(qHold, qw + 's', qRows);
      }
      docsSection(wrap, p, u);
      return wrap;
    }
    // Contracts, quotes and invoices the business shared for signing or approval.
    function docsSection(c, p, u) {
      var hold = el('div'); c.appendChild(hold);
      function kindOf(x) { var t = String(x.title || '').toLowerCase(); return /invoice/.test(t) ? 'Invoices to approve' : /quote|estimate|proposal/.test(t) ? 'Quotes to approve' : /lease|contract|agreement/.test(t) ? 'Contracts and agreements' : 'Other documents'; }
      function load() {
        db.collection('custPortals').doc(p.id).collection('docs').get().then(function (sn) {
          hold.textContent = '';
          // The business card at the top of the portal stays outlined (with a short reason) while any document still needs the customer: a signature, an answer, or a physically signed copy.
          var nSign = 0, nAppr = 0, nPhys = 0;
          function flagBiz() {
            var t = []; if (nSign) t.push('Needs your signature' + (nSign > 1 ? ' (' + nSign + ')' : '')); if (nAppr) t.push('Needs your review' + (nAppr > 1 ? ' (' + nAppr + ')' : '')); if (nPhys) t.push('Physically signed copy required' + (nPhys > 1 ? ' (' + nPhys + ')' : ''));
            var f = c.querySelector('.vqdocflag');
            if (!t.length) { if (f) f.remove(); c.classList.remove('vqneon'); return; }
            if (!f) { f = el('div', 'vqdocflag'); f.style.cssText = 'margin-top:6px;font-weight:700;color:#7fdcff'; c.appendChild(f); }
            f.textContent = t.join(' \u00b7 '); c.classList.add('vqneon');
          }
          if (sn.empty) { flagBiz(); return; }
          var groups = {}, order = [], seen = seenGet(p.id);
          function grp(k) { if (!groups[k]) { var cd = el('div', 'card'); cd.appendChild(el('h2', '', k)); var ls = el('div'); cd.appendChild(ls); hold.appendChild(cd); groups[k] = { list: ls, rows: [] }; order.push(k); } return groups[k]; }
          sn.docs.forEach(function (d) {
            var x = d.data(); x.id = d.id; var key = 'x_' + d.id + '_' + ((x.sharedAt && x.sharedAt.seconds) || 0);
            var signNeeded = !!x.needsSignature && !x.sig, apprNeeded = !!x.needsApproval && !x.approvedAt && x.response !== 'declined', needs = signNeeded || apprNeeded;
            if (signNeeded) nSign++; if (apprNeeded) nAppr++; if (x.physicalRequired && !x.physicalReceivedOn) nPhys++; flagBiz();
            var wrap = el('div'), row = el('div', 'row' + (!seen[key] ? ' vqneon' : '')), m = el('div', 'm'); m.appendChild(el('b', '', x.title || 'Document'));
            var st = signNeeded ? 'Needs your signature' + (x.signBy ? ' by ' + x.signBy : '') + (x.signBy && soonDue(x.signBy) && new Date(x.signBy + 'T23:59:59') < new Date() ? ' (past due)' : '')
              : x.sig ? 'Signed by you' : x.approvedAt ? 'Approved by you' : x.response === 'declined' ? 'You rejected this' : x.response === 'revise' ? 'You asked for changes' : apprNeeded ? 'Needs your answer: approve, ask for changes or reject' : (x.physicalRequired && !x.physicalReceivedOn && !x.needsSignature) ? 'Print, sign by hand, then deliver it' : 'Tap to read';
            m.appendChild(el('span', '', st)); try { if (window.VQPhys && (x.needsSignature || x.needsApproval || x.physicalRequired)) VQPhys.rowMark(row, x, m, { ref: db.collection('custPortals').doc(p.id).collection('docs').doc(d.id), notify: function (msg) { return db.collection('custMsgs').add({ portalId: p.id, bizId: p.bizId, custEmail: String(u.email).toLowerCase(), custUid: u.uid, from: 'customer', body: String(msg).slice(0, 1000), status: 'new', createdAt: FV.serverTimestamp() }).then(function (r2) { notify('cmsg', r2.id); }); } }); } catch (rm) { /* optional */ } row.appendChild(m); row.style.cursor = 'pointer'; wrap.appendChild(row);
            var panel = el('div'); panel.style.cssText = 'display:none;padding:10px 4px'; wrap.appendChild(panel); var built = false;
            row.addEventListener('click', function () {
              seenMark(p.id, key); row.classList.remove('vqneon'); refreshNeon();
              panel.style.display = panel.style.display === 'none' ? 'block' : 'none'; if (built) return; built = true;
              var pn = el('div'); pn.innerHTML = window.VQPhys ? VQPhys.customerHTML(x) : ''; panel.appendChild(pn); if (window.VQPhys && VQPhys.wire) VQPhys.wire(pn, x, db.collection('custPortals').doc(p.id).collection('docs').doc(d.id), function (msg) { return db.collection('custMsgs').add({ portalId: p.id, bizId: p.bizId, custEmail: String(u.email).toLowerCase(), custUid: u.uid, from: 'customer', body: String(msg).slice(0, 1000), status: 'new', createdAt: FV.serverTimestamp() }).then(function (r2) { notify('cmsg', r2.id); }); });
              var body = el('pre', 'hint'); body.style.cssText = 'white-space:pre-wrap;word-break:break-word;font-family:inherit;max-height:320px;overflow:auto;margin:8px 0'; body.textContent = x.body || ''; panel.appendChild(body);
              var br = el('div', 'btns'); panel.appendChild(br); var pr = el('button', 'btn ghost sm', 'View and print'); pr.type = 'button'; br.appendChild(pr); pr.onclick = function () { loadSC(function () { VQSigned.show({ title: x.title || 'Document', body: x.body || '', sig: x.sig || null, signedAt: x.signedAt || null, plain: !x.sig }); }); }; var pdf = el('button', 'btn ghost sm', 'Download PDF'); pdf.type = 'button'; br.appendChild(pdf);
              loadSC(function () { VQSigned.attach(pdf, function () { return { title: x.title || 'Document', body: x.body, sig: x.sig || null, signedAt: x.signedAt || null, plain: !x.sig }; }); });
              if (/invoice/i.test(String(x.title || '')) || x.kind === 'invoice') { var pnw = el('div'); pnw.style.cssText = 'margin:8px 0'; panel.appendChild(pnw); payNow(pnw, p, 0, x.title || 'Invoice'); }
              var dref = db.collection('custPortals').doc(p.id).collection('docs').doc(d.id), msg = el('div', 'note err');
              if (signNeeded && window.VQSign) {
                var c1 = el('label', 'row'), i1 = el('input'); i1.type = 'checkbox'; c1.appendChild(i1); c1.appendChild(el('span', '', ' I have read this and I agree to it.'));
                var c2 = el('label', 'row'), i2 = el('input'); i2.type = 'checkbox'; c2.appendChild(i2); c2.appendChild(el('span', '', ' I agree to the Vyqil Electronic Signature Disclosure (see /esign.html) and consent to use electronic records and signatures.'));
                var ni = el('input'); ni.maxLength = 120; ni.autocomplete = 'name'; var sh = el('div'), sb = el('button', 'btn', 'Sign and Agree'); sb.type = 'button';
                panel.appendChild(c1); panel.appendChild(c2); field(panel, 'Type your full name', ni); field(panel, 'Draw your signature', sh); panel.appendChild(sb); panel.appendChild(msg); var pd = VQSign.pad(sh);
                sb.onclick = function () {
                  if (!i1.checked || !i2.checked) { msg.textContent = 'Please tick both boxes.'; return; } if (ni.value.trim().length < 2) { msg.textContent = 'Please type your full name.'; return; } if (pd.empty()) { msg.textContent = 'Please draw your signature.'; return; }
                  sb.disabled = true; msg.textContent = '';
                  VQSign.hash(x.body || '').then(function (h) { var sg = VQSign.record({ name: ni.value.trim(), email: String(u.email).toLowerCase(), drawn: pd.png(), docHash: h }); return dref.update({ sig: sg, signedAt: FV.serverTimestamp() }); })
                    .then(function () { try { VQPhys.sent(p.bizName); } catch (e3) { /* ignore */ } load(); }, function () { sb.disabled = false; msg.textContent = 'Sorry, this could not be signed right now. Ask the business for a paper copy.'; });
                };
              }
              if (apprNeeded) {
                var who = String(p.custName || u.email).slice(0, 80), ok = el('button', 'btn', 'Approve'), ch = el('button', 'btn ghost', 'Ask for changes'), no = el('button', 'btn ghost', 'Reject'); ok.type = ch.type = no.type = 'button';
                var rb = el('div', 'btns'); [ok, ch, no].forEach(function (b) { rb.appendChild(b); }); panel.appendChild(rb); panel.appendChild(msg);
                ok.onclick = function () { ok.disabled = true; dref.update({ approvedBy: who, approvedAt: FV.serverTimestamp() }).then(function () { try { VQPhys.sent(p.bizName); } catch (e3) { /* ignore */ } alertTeam(p.id, 'capprove'); load(); }, function () { ok.disabled = false; msg.textContent = 'Could not save your answer. Try again.'; }); };
                function reply(kind) { var why = prompt(kind === 'declined' ? 'Why are you rejecting this? (a few words)' : 'What would you like changed?'); if (why === null) return; why = why.trim(); if (why.length < 3) { msg.textContent = 'Please add a few words.'; return; }
                  dref.update({ response: kind, responseReason: why.slice(0, 1000), respondedBy: who, respondedAt: FV.serverTimestamp() }).then(function () { try { VQPhys.sent(p.bizName); } catch (e3) { /* ignore */ } alertTeam(p.id, kind === 'declined' ? 'cdecline' : 'crevise'); load(); }, function () { msg.textContent = 'Could not save your answer. Try again.'; }); }
                ch.onclick = function () { reply('revise'); }; no.onclick = function () { reply('declined'); };
              }
            });
            grp(kindOf(x)).rows.push({ el: wrap, urgent: needs && (signNeeded || soonDue(x.signBy)) });
          });
          try { if (window.VQPhys) VQPhys.popup(sn.docs.map(function (q) { return { id: 'x_' + q.id, title: q.data().title, d: q.data() }; })); } catch (pe) { /* optional */ }
          order.forEach(function (k) { foldList(groups[k].list, k, groups[k].rows); });
        }, function () { /* no documents or no access */ });
      }
      load();
    }
    function requestForm(parent, p, pg, u) {
      parent.className = 'portal-form-open'; parent.textContent = ''; var pick = null; var f = el('div'); parent.appendChild(f);
      picker(f, pg, function (x) { pick = x; });
      var why = el('textarea'); why.maxLength = 300; why.placeholder = 'A few words about what you need'; field(f, 'Reason for the appointment', why);
      var ph = el('input'); ph.type = 'tel'; ph.maxLength = 30; field(f, 'Your phone (optional)', ph);
      var getApp = appSection(f, pg);
      var err = el('div', 'note err'); f.appendChild(err); var row = el('div', 'btns'), go = el('button', 'btn', 'Send request'), no = el('button', 'btn ghost', 'Cancel'); go.type = no.type = 'button'; row.appendChild(go); row.appendChild(no); f.appendChild(row);
      no.onclick = function () { parent.className = ''; parent.textContent = ''; parent.parentNode.querySelector('.btn.wide').style.display = ''; };
      go.onclick = function () {
        if (!pick) { err.textContent = 'Choose a day and a time.'; return; } if (!why.value.trim()) { err.textContent = 'Add a few words about the reason.'; return; }
        go.disabled = true; err.textContent = '';
        db.collection('apptRequests').add(Object.assign({ bizId: p.bizId, portalId: p.id, email: String(u.email).toLowerCase(), name: String(p.custName || u.email).slice(0, 80), phone: ph.value.trim().slice(0, 30), typeId: pick.type.id, typeName: pick.type.name, start: pick.s, end: pick.e, reason: why.value.trim().slice(0, 300), status: 'pending', source: 'portal', uid: u.uid, createdAt: FV.serverTimestamp() }, (function () { var a = getApp(); return a ? { app: a } : {}; })()))
          .then(function (ref) { notify('areq', ref.id); parent.className = ''; parent.textContent = ''; parent.appendChild(el('div', 'note', 'Sent. You will get an alert and see the answer here.')); }, function (e) { go.disabled = false; err.textContent = friendly(e); });
      };
    }
    function navOn() { if (window.VQPortalNav) return window.VQPortalNav.start(); var sc = el('script'); sc.src = '../shared/portalnav.js'; sc.onload = function () { window.VQPortalNav.start(); }; document.head.appendChild(sc); }
    auth.onAuthStateChanged(function (u) { if (!u) signin(); else { navOn(); draw(u); } });
  }

  // ---------------- public booking page and status page ----------------
  function book() {
    var rid = qs.get('r'), bizId = qs.get('b');
    if (rid) return statusPage(rid);
    var box = shell('Request an appointment');
    if (!/^[A-Za-z0-9]{8,40}$/.test(bizId || '')) { box.appendChild(el('div', 'card', 'This booking link is not valid.')); return; }
    db.collection('bookingPages').doc(bizId).get().then(function (d) {
      var pg = d.exists ? d.data() : null;
      if (!pg || pg.enabled === false || !(pg.types || []).length) { box.appendChild(el('div', 'card', 'This business is not taking appointment requests here right now.')); return; }
      box.querySelector('h1').textContent = pg.bizName || 'Request an appointment';
      if (pg.who !== 'anyone') { var c0 = el('div', 'card'); c0.appendChild(el('div', '', 'This business takes appointment requests from its customers only.')); var a = el('a', '', 'Customer sign in'); a.href = 'portal.html'; a.style.display = 'block'; a.style.marginTop = '8px'; c0.appendChild(a); box.appendChild(c0); return; }
      var cfg = window.VQ_BOOKING || {}, c = el('div', 'card'); box.appendChild(c); var pick = null, token = '';
      c.appendChild(el('div', 'hint', 'Pick a time that works for you. ' + (pg.bizName || 'The business') + ' will accept it or suggest another. Nothing is booked until they accept.'));
      picker(c, pg, function (x) { pick = x; });
      var nm = el('input'); nm.maxLength = 80; field(c, 'Your name', nm); var ph = el('input'); ph.type = 'tel'; ph.maxLength = 30; field(c, 'Your phone', ph, 'How the business reaches you about this request.'); var em = el('input'); em.type = 'email'; em.maxLength = 120; field(c, 'Your email (optional)', em);
      var why = el('textarea'); why.maxLength = 300; why.placeholder = 'A few words about what you need'; field(c, 'Reason for the appointment', why);
      var getApp = appSection(c, pg);
      var ts = el('div'); ts.style.margin = '12px 0'; c.appendChild(ts);
      if (cfg.turnstileKey) { var s = el('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.onload = function () { try { window.turnstile.render(ts, { sitekey: cfg.turnstileKey, theme: 'dark', callback: function (t) { token = t; } }); } catch (e) { /* shown below */ } }; document.head.appendChild(s); }
      else token = 'none';
      var err = el('div', 'note err'); c.appendChild(err); var go = el('button', 'btn wide', 'Send request'); go.type = 'button'; c.appendChild(go);
      go.onclick = function () {
        if (!pick) { err.textContent = 'Choose a day and a time.'; return; } if (!nm.value.trim() || !ph.value.trim()) { err.textContent = 'Add your name and phone.'; return; } if (!why.value.trim()) { err.textContent = 'Add a few words about the reason.'; return; } if (!token) { err.textContent = 'Please complete the spam check.'; return; }
        go.disabled = true; err.textContent = 'Sending...';
        api('/book', { bizId: bizId, typeId: pick.type.id, start: pick.s, end: pick.e, name: nm.value.trim(), phone: ph.value.trim(), email: em.value.trim(), reason: why.value.trim(), app: getApp(), token: token }).then(function (j) {
          if (j.ok && j.id) { location.href = 'book.html?r=' + encodeURIComponent(j.id); return; }
          go.disabled = false; err.textContent = j.detail || (j.error === 'taken' ? 'That time was just taken. Please pick another.' : 'Could not send. Please try again.'); try { window.turnstile.reset(); token = ''; } catch (e) { /* ignore */ }
        }, function () { go.disabled = false; err.textContent = 'No connection. Try again.'; });
      };
    }, function () { box.appendChild(el('div', 'card', 'Could not load this page. Try again.')); });
  }
  function statusPage(rid) {
    var box = shell('Your appointment request'); var inner = el('div'); box.appendChild(inner);
    box.appendChild(el('p', 'hint', 'Keep this page. Come back to it to see the answer.')).style.textAlign = 'center';
    db.collection('apptRequests').doc(rid).onSnapshot(function (d) {
      inner.textContent = ''; if (!d.exists) { inner.appendChild(el('div', 'card', 'We could not find this request.')); return; }
      var r = d.data(); db.collection('bookingPages').doc(r.bizId).get().then(function (g) {
        var pg = g.exists ? g.data() : null; inner.textContent = ''; var h = el('h2', '', pg ? pg.bizName : 'Business'); inner.appendChild(h); var c = status(r, pg); inner.appendChild(c);
        if (pg && pg.bizPhone) { var a = el('a', 'btn ghost wide', 'Call ' + pg.bizPhone); a.href = 'tel:' + pg.bizPhone.replace(/[^\d+]/g, ''); inner.appendChild(a); }
        var row = el('div', 'btns');
        if (r.status === 'countered' && r.counter) { c.appendChild(el('div', '', 'Suggested time: ' + B.fmtRange(tzOf(pg), r.counter.s, r.counter.e))).style.margin = '6px 0'; var y = el('button', 'btn sm', 'Accept this time'); y.type = 'button'; y.onclick = function () { y.disabled = true; db.collection('apptRequests').doc(rid).update({ status: 'accepted', start: r.counter.s, end: r.counter.e, updatedAt: FV.serverTimestamp() }).catch(function (e) { alert(friendly(e)); y.disabled = false; }); }; row.appendChild(y); }
        if (r.status === 'pending' || r.status === 'countered' || r.status === 'accepted') { var cn = el('button', 'btn sm ghost', 'Cancel'); cn.type = 'button'; cn.onclick = function () { if (confirm('Cancel this?')) db.collection('apptRequests').doc(rid).update({ status: 'canceled', updatedAt: FV.serverTimestamp() }).catch(function (e) { alert(friendly(e)); }); }; row.appendChild(cn); }
        c.appendChild(row);
      });
    }, function () { inner.appendChild(el('div', 'card', 'We could not load this request.')); });
  }
  if (MODE === 'portal') portal(); else book();
})();
