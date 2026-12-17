/* Contracts, quotes and signed invoices for the engine apps (Realtor, Photo, Events, Services).
   Same idea as Vyqil Contractor: the owner shares a document to the customer's portal, the customer e-signs (or approves) it there,
   and the owner can require a physically signed copy (email / postal service / hand delivery) and records when it arrives.
   Documents live at custPortals/{portalId}/docs/{recordId}. */
(function () {
  var A = window.VQ_APP, Q = window.Q;
  if (!A || !Q || !A.kinds || !A.portal || !window.VQPhys) return;
  var K = A.kinds, CK = A.portal.kind, el = Q.u.el, U = Q.u;
  var TITLES = { realtor: 'Client representation agreement', photo: 'Photography services agreement', events: 'Event planning agreement', services: 'Service agreement' };
  var TITLE = TITLES[A.id] || 'Service agreement';
  var SCOPE = { realtor: 'Representation of the Client in buying, selling or leasing real estate', photo: 'Photography services, delivery of edited images and usage rights', events: 'Planning and coordination of the event', services: 'The services described below' }[A.id] || 'The services described below';

  function biz() { var p = (Q.S.biz && Q.S.biz.profile) || {}; return { name: (Q.S.biz && Q.S.biz.name) || '', email: p.email, address: p.address, phone: p.phone }; }
  function plus(n) { return U.addDays(U.today(), n); }
  function template() {
    return [TITLE.toUpperCase(), '', 'This agreement is between [BUSINESS NAME] ("we") and [CUSTOMER NAME] ("you").', '',
      '1. WORK. ' + SCOPE + ': [describe exactly what is included].',
      '2. PRICE. [Total price and what it covers].',
      '3. PAYMENT. [Deposit amount and due date]. [Balance and due date]. Late payments may be charged [late fee].',
      '4. SCHEDULE. [Start date, key dates and deadlines].',
      '5. CHANGES. Changes to the work or price must be agreed in writing by both of us.',
      '6. CANCELLATION. [Cancellation and refund terms].',
      '7. ENTIRE AGREEMENT. This is the whole agreement. It is governed by the laws of [State].', '',
      'Signed electronically by both parties.'].join('\n');
  }
  function sha(txt) { return crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(txt || ''))).then(function (d) { return Array.prototype.map.call(new Uint8Array(d), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }); }
  function custOf(r) { var id = r[CK] || r.customer || r.client; return id ? Q.get(id) : null; }
  function physState(r) { var m = []; if (r.physEmail) m.push('email'); if (r.physMail) m.push('mail'); if (r.physHand) m.push('hand'); return { physicalRequired: !!r.physReq, physicalOnly: !!r.physReq && !!r.physOnly, physicalMethods: m }; }
  function physFields(kind) {
    var d = 'Physically signed copy';
    return [{ k: 'physReq', l: 'Must submit physically signed copy', t: 'check', drop: d }, { k: 'physEmail', l: 'Send via email', t: 'check', drop: d }, { k: 'physMail', l: 'Send via postal service', t: 'check', drop: d }, { k: 'physHand', l: 'Physically deliver to us', t: 'check', drop: d }, { k: 'physOnly', l: 'Physical signature only (customer does NOT e-sign)', t: 'check', drop: d }];
  }
  function ref(c, id) { return Q.db.collection('custPortals').doc(c.portalId).collection('docs').doc(id); }
  function plain(kind, r) {
    var kd = K[kind], L = [kd.label.toUpperCase(), '', Q.tools.letterhead(), '', kd.title(r)];
    var s = kd.sub ? kd.sub(r) : ''; if (s) L.push(s); var a = kd.amount ? kd.amount(r) : ''; if (a) L.push('Amount: ' + U.money(a));
    if (r.details) L.push('', r.details); if (r.notes) L.push('', r.notes);
    if (kind === 'invoice') L.push('', 'By signing, I confirm I received and agree to this invoice.');
    return L.filter(function (x) { return x !== undefined && x !== null; }).join('\n');
  }
  function notices(kind, r) {
    var n = kind === 'contract' ? ['Contract e-signed', 'Contract physically signed'] : [kind === 'quote' ? 'Quote approved online' : 'Invoice e-signed', kind === 'quote' ? 'Quote physically signed' : 'Invoice physically signed'];
    var done = kind === 'quote' ? !!r.approvedBy : !!r.esignedBy;
    return (done ? '✅ ' + n[0] : '○ Not ' + n[0].toLowerCase().replace('contract ', '').replace('quote ', '').replace('invoice ', '') + ' yet') + '  ·  ' + (r.physicalReceivedOn ? '✅ ' + n[1] : '○ ' + (r.physReq ? 'Physical copy required' : 'Not physically signed'));
  }
  async function share(kind, r) {
    var c = custOf(r);
    if (!c) { Q.toast('Choose the customer on this ' + K[kind].label.toLowerCase() + ' first.'); return; }
    if (!c.portalId) { Q.toast('Invite ' + (c.name || 'the customer') + ' to the portal first, so they can see it there.'); return; }
    var pmiss = VQPhys.missing(physState(r), biz()); if (pmiss.length && !confirm('Your ' + pmiss.join(' and ') + ' is not in your business profile, so the customer will not see it on the physical copy notice. Add it first.\n\nShare anyway?')) return;
    if (r.esignedBy && !confirm('This is already signed. Sharing again replaces it and removes the signature. Continue?')) return;
    var body = kind === 'contract' ? String(r.body || '').replace(/\[BUSINESS NAME\]/g, biz().name || '[BUSINESS NAME]').replace(/\[CUSTOMER NAME\]/g, c.name || '[CUSTOMER NAME]') : plain(kind, r);
    var left = (body.match(/\[[A-Za-z][^\]]*\]/g) || []).length;
    if (kind === 'contract' && left && !confirm(left + ' [BRACKET] item' + (left === 1 ? ' is' : 's are') + ' still unfinished. Share anyway?')) return;
    var title = kind === 'contract' ? (r.title || TITLE) : K[kind].label + ' ' + (r.number || r.prospect || '');
    var signBy = kind === 'contract' ? (r.signBy || plus(5)) : (r.due || r.date || '');
    try {
      var h = await sha(body);
      await ref(c, r.id).set(Object.assign(VQPhys.fields(physState(r), biz(), title), {
        kind: kind, title: String(title).slice(0, 160), body: body.slice(0, 39000), bodyHash: h, bizName: biz().name || '', sharedAt: Q.FV.serverTimestamp(),
        needsSignature: kind !== 'quote' && !(r.physReq && r.physOnly), needsApproval: kind === 'quote', signBy: signBy, physicalReceivedOn: ''
      }));
      var up = { docShared: true, esignedBy: '', esignedAt: '', approvedBy: '', physicalReceivedOn: '' };
      if (kind === 'contract') { up.status = 'Shared'; up.signBy = signBy; } else if (kind === 'quote') up.status = 'Sent';
      await Q.tools.upd(r.id, up); Q.toast('Shared. ' + (c.name || 'The customer') + ' can open it in their portal.');
    } catch (e) { console.error(e); var cd = e && (e.code || e.message); Q.toast('Could not share: ' + Q.friendly(e) + (cd ? ' (' + String(cd).slice(0, 120) + ')' : '')); }
  }
  var sending = {};
  function sendNow(kind, r) { sending[r.id] = 1; setTimeout(function () { delete sending[r.id]; }, 2500); return share(kind, r); }
  // After saving: say so, and explain how it reaches the customer.
  function savedNotice(kind, shareLabel, r) {
    if (sending[r.id] || r.docShared) return; var c = custOf(r), ok = !!(c && c.portalId), lab = K[kind].label.toLowerCase();
    Q.modal(function (s, close) {
      s.appendChild(el('h3', '', K[kind].label + ' saved')); s.appendChild(el('p', '', 'Your ' + lab + ' is saved. The customer has not received it yet.')); s.appendChild(el('p', 'hint', 'To send it to the customer:'));
      ['Open this ' + lab + ' and tap "' + shareLabel + '".', 'The customer signs in to their portal and opens it there. They can read it, print it and ' + (kind === 'quote' ? 'approve it' : 'e-sign it') + '.', 'Customers do not get a phone alert. Text or email them after sending so they know to look.', 'Tap "Check signature status" any time to see where it stands.'].forEach(function (x, i) { s.appendChild(el('p', 'hint', (i + 1) + '. ' + x)); });
      if (!c) s.appendChild(el('p', 'note err', 'Choose the customer on this ' + lab + ' first.')); else if (!ok) s.appendChild(el('p', 'note err', (c.name || 'This customer') + ' is not in the portal yet. Invite them first, so they can see it there.'));
      var b = el('div', 'btns'), go = el('button', 'btn', 'Send it to the customer portal now'), x = el('button', 'btn ghost', 'Done'); go.type = x.type = 'button'; if (ok) b.appendChild(go); b.appendChild(x); s.appendChild(b);
      go.onclick = function () { close(); sendNow(kind, r); }; x.onclick = close;
    });
  }
  async function check(kind, r, quiet) {
    var c = custOf(r); if (!c || !c.portalId || !r.docShared) { if (!quiet) Q.toast('Share it first.'); return null; }
    try {
      var s = await ref(c, r.id).get(); if (!s.exists) { if (!quiet) Q.toast('It is no longer in their portal.'); return null; }
      var d = s.data(), up = {}, when = d.signedAt && d.signedAt.toDate ? d.signedAt.toDate().toLocaleDateString() : '';
      if (d.sig && !r.esignedBy) { up.esignedBy = d.sig.name; up.esignedAt = when; if (kind === 'contract') up.status = 'Signed'; }
      if (d.approvedAt && !r.approvedBy) { up.approvedBy = d.approvedBy || 'customer'; up.status = 'Accepted'; }
      if (d.response === 'declined' && r.status !== 'Declined') up.status = 'Declined';
      if (d.physicalSubmittedAt && !d.physicalReceivedOn && !r.physOnWay) up.physOnWay = new Date().toISOString().slice(0, 10);
      if (Object.keys(up).length) { await Q.tools.upd(r.id, up); Object.assign(r, up); }
      return d;
    } catch (e) { if (!quiet) Q.toast(Q.friendly(e)); return null; }
  }
  function statusModal(kind, r) {
    check(kind, r).then(function (d) {
      if (!d) return;
      Q.modal(function (s, close) {
        s.appendChild(el('h3', '', d.title || K[kind].label)); var nt = el('div'); s.appendChild(nt);
        var n = { esigned: !!d.sig || !!r.approvedBy, esignedBy: (d.sig && d.sig.name) || d.approvedBy, esignedAt: d.signedAt && d.signedAt.toDate ? d.signedAt.toDate().toLocaleDateString() : (d.approvedAt && d.approvedAt.toDate ? d.approvedAt.toDate().toLocaleDateString() : ''), physical: !!d.physicalReceivedOn, physicalAt: d.physicalReceivedOn, submittedAt: VQPhys.when(d.physicalSubmittedAt), required: !!d.physicalRequired, only: !!d.physicalOnly };
        VQPhys.notices(nt, n);
        if (d.response === 'revise' || d.response === 'declined') s.appendChild(el('p', 'hint', (d.response === 'declined' ? 'Declined' : 'Asked for changes') + ': ' + (d.responseReason || '')));
        var b = el('div', 'btns'); s.appendChild(b);
        if (d.sig) { var vb = el('button', 'btn', 'View signed copy'); vb.type = 'button'; vb.onclick = function () { VQSigned.show({ title: d.title, body: d.body, sig: d.sig, signedAt: d.signedAt }); }; b.appendChild(vb); }
        var x = el('button', 'btn ghost', 'Close'); x.type = 'button'; x.onclick = close; b.appendChild(x);
      });
    });
  }
  async function gotPhysical(kind, r) {
    var c = custOf(r); if (!c || !c.portalId) return; var ds = U.today();
    try { await ref(c, r.id).update({ physicalReceivedOn: ds, physicalReceivedAt: Q.FV.serverTimestamp() }); await Q.tools.upd(r.id, { physicalReceivedOn: ds }); r.physicalReceivedOn = ds; Q.toast('Recorded. The customer can see it was received.'); } catch (e) { Q.toast(Q.friendly(e)); }
  }
  function addActions(kind, shareLabel) {
    var kd = K[kind]; if (!kd) return; kd.actions = kd.actions || [];
    kd.actions.unshift({ l: shareLabel, saveFirst: true, top: true, note: 'The customer opens it in their portal: they can read it, print it and ' + (kind === 'quote' ? 'approve it.' : 'e-sign it.'), run: function (r) { return sendNow(kind, r); } },
      { l: 'Check signature status', show: function (r) { return !!r.docShared; }, run: function (r) { statusModal(kind, r); } },
      { l: 'Mark physically signed copy received', show: function (r) { return !!(r.docShared && r.physReq && !r.physicalReceivedOn); }, run: function (r) { gotPhysical(kind, r); } });
    var prevSaved = kd.onSaved; kd.onSaved = function (r, prev) { if (prevSaved) { try { prevSaved(r, prev); } catch (e) { /* optional */ } } savedNotice(kind, shareLabel, r); };
    var os = kd.sub; if (kind !== 'contract') kd.sub = function (r) { var b = os ? os(r) : ''; return r.docShared ? [b, notices(kind, r)].filter(Boolean).join(' · ') : b; };
    if (kind !== 'contract') { var have = kd.fields.some(function (f) { return f.k === 'physReq'; }); if (!have) physFields().forEach(function (f) { kd.fields.push(f); }); }
  }

  // ---- the Contract kind ----
  K.contract = { label: 'Contract', plural: 'Contracts', icon: '✍️', stage: 'status', closed: function (r) { return r.status === 'Signed'; }, sort: function (a, b) { return (b.createdAt && b.createdAt.seconds || 0) - (a.createdAt && a.createdAt.seconds || 0); },
    fields: [{ k: 'customer', l: 'Customer', t: 'link', to: CK, req: 1 }, { k: 'title', l: 'Contract title', t: 'text', req: 1, d: TITLE },
      { k: 'status', l: 'Status', t: 'select', o: ['Draft', 'Shared', 'Signed'], req: 1, d: 'Draft' },
      { k: 'signBy', l: 'Customer must sign by (red border in their portal until signed)', t: 'date', d: function () { return plus(5); } },
      { k: 'body', l: 'Contract text (fill in every [BRACKET])', t: 'area', d: template }].concat(physFields()),
    title: function (r) { return (r.title || TITLE) + (custOf(r) ? ' · ' + (custOf(r).name || '') : ''); }, sub: function (r) { return notices('contract', r); },
    actions: [{ l: 'Download PDF', run: function (r) { var go = function () { VQSigned.pdf({ title: r.title || TITLE, body: r.body || '', plain: true }); }; if (window.VQSigned) go(); else { var s = document.createElement('script'); s.src = '../shared/signedcopy.js'; s.onload = go; document.head.appendChild(s); } } }] };
  addActions('contract', 'Share for signing');
  K.contract.addMenu = ['contract', CK];
  addActions('quote', 'Send to customer portal for approval');
  addActions('invoice', 'Send to customer portal to sign');

  // ---- menu entry ----
  var oldMenu = A.menu;
  A.menu = function () { var m = oldMenu ? oldMenu() : []; try { if (m[0] && m[0].items && !JSON.stringify(m).match(/'?tab"?:"contract"/)) m[0].items.push({ l: 'Contracts', tab: 'contract' }); } catch (e) { /* ignore */ } return m; };

  // ---- keep notices fresh, and tell the business on the home screen when a customer answers a document ----
  function ackKey() { return 'vq_docack_' + (Q.S && Q.S.biz ? Q.S.biz.id : ''); }
  function acks() { try { return JSON.parse(localStorage.getItem(ackKey()) || '{}') || {}; } catch (e) { return {}; } }
  function setAck(k) { try { var m = acks(); m[k] = 1; var ks = Object.keys(m); if (ks.length > 300) delete m[ks[0]]; localStorage.setItem(ackKey(), JSON.stringify(m)); } catch (e) { /* optional */ } }
  function answerOf(kind, r) { return r.esignedBy ? 'signed' : r.approvedBy ? 'approved' : (r.status === 'Declined' && r.docShared) ? 'declined' : ''; }
  function answered() {
    var a = acks(), out = [];
    ['contract', 'quote', 'invoice'].forEach(function (k) { if (!K[k]) return; Q.byKind(k).forEach(function (r) { var w = answerOf(k, r); if (r.docShared && w) { var key = k + ':' + r.id + ':' + w; if (!a[key]) out.push({ kind: k, r: r, what: w, key: key }); } if (r.docShared && r.physOnWay && !r.physicalReceivedOn) { var k2 = k + ':' + r.id + ':onway'; if (!a[k2]) out.push({ kind: k, r: r, what: 'onway', key: k2 }); } }); });
    return out;
  }
  Q.banners.push(function (v) {
    answered().slice(0, 4).forEach(function (x) {
      var who = x.what === 'onway' ? ((custOf(x.r) && custOf(x.r).name) || 'the customer') : x.what === 'signed' ? x.r.esignedBy : x.what === 'approved' ? x.r.approvedBy : (custOf(x.r) && custOf(x.r).name) || 'the customer';
      var b = el('button', 'vq-note blue'); b.type = 'button'; b.appendChild(el('span', 'dot', '1'));
      var t = el('div', 't'); t.appendChild(el('b', '', x.what === 'onway' ? 'Signed copy is on the way' : x.what === 'declined' ? 'Customer declined' : x.what === 'signed' ? 'Customer signed' : 'Customer approved')); t.appendChild(el('span', '', (K[x.kind].title ? K[x.kind].title(x.r) : K[x.kind].label) + (who ? ' · ' + who : ''))); b.appendChild(t); b.appendChild(el('span', 'go', '\u203a'));
      b.onclick = function () { setAck(x.key); b.remove(); Q.openForm(x.kind, x.r); }; v.appendChild(b);
    });
  });
  Q.onStart.push(function () {
    setTimeout(function () {
      try { if (localStorage.getItem(ackKey()) === null) { answered().forEach(function (x) { setAck(x.key); }); localStorage.setItem(ackKey(), JSON.stringify(acks())); } } catch (e) { /* optional */ }
      var before = answered().length; var jobs = [];
      ['contract', 'quote', 'invoice'].forEach(function (k) { if (!K[k]) return; Q.byKind(k).filter(function (r) { return r.docShared && ((!r.esignedBy && !r.approvedBy) || (r.physReq && !r.physicalReceivedOn)); }).slice(0, 15).forEach(function (r) { jobs.push({ k: k, r: r }); }); });
      // Live: when a customer answers while the app is open, update the record and show the notice at once.
      jobs.forEach(function (j) {
        var c = custOf(j.r); if (!c || !c.portalId) return; var first = true;
        ref(c, j.r.id).onSnapshot(function () { if (first) { first = false; check(j.k, j.r, true).then(nudge); return; } check(j.k, j.r, true).then(nudge); }, function () { /* optional */ });
      });
      function nudge() { var n = answered().length; if (n > before) { before = n; Q.toast('A customer answered a document. See your home screen.'); if (Q.render && !document.querySelector('.modal')) Q.render(); } }
    }, 5000);
  });
})();
