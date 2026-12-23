// Documents flow. Everything goes to the customer's portal first, and one short message tells the customer to look there.
//   estimate sent  -> appears in the portal (customer can Approve / Revise / Decline)
//   estimate approved -> a contract is generated for the contractor to finish and share
//   contract marked signed/received -> a draft invoice is generated from the estimate and contract
// Vyqil has no server on this plan, so the follow-on steps run the next time the contractor opens the dashboard
// (and right away when the contractor taps the button on the contract page).
(function () {
  function first(a) { for (var i = 0; i < arguments.length; i++) { var v = arguments[i]; if (v !== undefined && v !== null && String(v).trim() !== '') return v; } return ''; }
  function today() { return vutil.todayStr(); }

  function portalLink(ctx) {
    var base = location.origin + '/contractor/portal-login.html', slug = ctx.biz.slug || '';
    if (!slug) { try { slug = sessionStorage.getItem('vyroSlug_' + ctx.bizId) || ''; } catch (e) { slug = ''; } }
    return base + (slug ? '?r=' + encodeURIComponent(slug) : '');
  }
  function myName(ctx) { return String(first(ctx.me && ctx.me.name, window.vyro && vyro.who && vyro.who(ctx), ctx.user && ctx.user.displayName, ctx.biz.name)).trim(); }

  // The one message used for every document.
  var PM_NAMES = { link: 'Card or online link', paypal: 'PayPal', venmo: 'Venmo', cashapp: 'Cash App', zelle: 'Zelle', ach: 'Bank transfer', check: 'Check', cash: 'Cash', other: 'Other' };
  function payText(ctx) {
    var L = Array.isArray(ctx.biz.payMethods) ? ctx.biz.payMethods.slice(0, 6) : []; if (!L.length) return '';
    return '\n\nHow to pay:\n' + L.map(function (m) { return '- ' + (PM_NAMES[m.t] || 'Other') + (m.v ? ': ' + m.v : '') + (m.n ? ' (' + m.n + ')' : ''); }).join('\n');
  }
  function message(ctx, to) {
    var link = portalLink(ctx);
    return {
      to: to || '', subject: myName(ctx) + ' sent you a new document',
      body: myName(ctx) + ' sent you a new document for you to review. Please check your customer portal.\n\n' + link + payText(ctx) + '\n\nThank you,\n' + (ctx.biz.name || '')
    };
  }

  function loadPortalJs() {
    if (window.vportal) return Promise.resolve(true);
    return new Promise(function (res) {
      var sc = document.createElement('script'); sc.src = '/contractor/js/portal.js';
      sc.onload = function () { res(!!window.vportal); }; sc.onerror = function () { res(false); }; document.head.appendChild(sc);
    });
  }
  function loadContractJs() {
    var need = [];
    if (!window.vcontract) need.push('/contractor/js/contracts.js');
    if (!window.VYRO_CONTRACT_DEFAULT) need.push('/contractor/js/contract-default.js');
    return Promise.all(need.map(function (src) {
      return new Promise(function (res) { var sc = document.createElement('script'); sc.src = src; sc.onload = function () { res(true); }; sc.onerror = function () { res(false); }; document.head.appendChild(sc); });
    })).then(function () { return !!window.vcontract; });
  }

  // ---------- estimate -> portal ----------
  function estimateText(ctx, e) {
    var L = [];
    L.push('ESTIMATE ' + (e.number || '') + (e.title ? ' - ' + e.title : ''));
    L.push('From: ' + (ctx.biz.name || '') + (ctx.biz.phone ? '   Phone: ' + ctx.biz.phone : ''));
    L.push('Prepared for: ' + (e.customerName || '') + (e.address ? '   ' + e.address : ''));
    if (e.validUntil) L.push('Valid until: ' + e.validUntil);
    L.push('');
    (e.lineItems || []).forEach(function (it) { L.push('  - ' + (it.description || '') + ' (qty ' + it.qty + ', ' + vutil.fmt(Math.round((Number(it.qty) || 0) * (Number(it.unitCents) || 0))) + ')'); });
    L.push('');
    L.push('Subtotal: ' + vutil.fmt(e.subtotalCents || 0));
    if (e.discountCents) L.push('Discount: -' + vutil.fmt(e.discountCents));
    if (e.taxCents) L.push('Tax (' + (e.taxPct || 0) + '%): ' + vutil.fmt(e.taxCents));
    L.push('TOTAL: ' + vutil.fmt(e.totalCents || 0));
    if (e.depositPct) L.push('Deposit requested (' + e.depositPct + '%): ' + vutil.fmt(Math.round((e.totalCents || 0) * e.depositPct / 100)));
    if (e.terms) { L.push(''); L.push('Terms:'); L.push(e.terms); }
    return L.join('\n');
  }

  // Puts the estimate in the customer's portal (creating the portal first if needed). Returns { ok, reason }.
  async function estimateToPortal(ctx, e) {
    try {
      if (e.communityLead) return { ok: false, reason: 'community' };
      var email = String(e.customerEmail || '').trim();
      if (!email) return { ok: false, reason: 'no-email' };
      if (!(await loadPortalJs())) return { ok: false, reason: 'no-portal-code' };
      var r = await vportal.ensure(ctx, e.id, { customerEmail: email, customerName: e.customerName || '', estimateNumber: e.number || '', title: e.title || '', address: e.address || '', status: 'Estimate', customerId: e.customerId || '' });
      if (!r || !r.ok) return { ok: false, reason: (r && r.reason) || 'failed', message: r && r.message };
      await vyro.db.collection('portals').doc(e.id).collection('documents').doc(e.id).set({
        kind: 'estimate', estimateId: e.id, title: 'Estimate ' + (e.number || '') + (e.title ? ' - ' + e.title : ''), body: estimateText(ctx, e),
        businessName: ctx.biz.name || '', sharedAt: vyro.stamp(), needsApproval: true, validUntil: e.validUntil || '',
        returnMethods: Array.isArray(ctx.biz.returnMethods) ? ctx.biz.returnMethods : [], returnNote: ctx.biz.returnNote || ''
      });
      await ctx.bizRef.collection('estimates').doc(e.id).update({ portalShared: true, portalSharedAt: vyro.stamp() });
      if (window.vutil && vutil.pushNotify) vutil.pushNotify(e.id, 'estimate');
      return { ok: true };
    } catch (err) { return { ok: false, reason: 'error', message: String((err && err.message) || err) }; }
  }

  // The customer signs an invoice the same way as a contract: a document in their portal that needs a signature.
  function invoiceBody(ctx, i) {
    var L = ['INVOICE ' + (i.number || ''), (ctx.biz.name || ''), ''];
    if (i.title) L.push('Project: ' + i.title);
    L.push('Issued: ' + (i.issueDate || '') + '   Due: ' + (i.dueDate || ''), 'Bill to: ' + (i.customerName || ''), '');
    (i.lineItems || []).forEach(function (it) { L.push('  - ' + (it.description || '') + ' (qty ' + it.qty + ', ' + vutil.fmt(Math.round((Number(it.qty) || 0) * (Number(it.unitCents) || 0))) + ')'); });
    L.push('', 'Subtotal: ' + vutil.fmt(i.subtotalCents || 0));
    if (i.discountCents) L.push('Discount: -' + vutil.fmt(i.discountCents));
    if (i.taxCents) L.push('Tax (' + (i.taxPct || 0) + '%): ' + vutil.fmt(i.taxCents));
    L.push('TOTAL: ' + vutil.fmt(i.totalCents || 0));
    if (i.terms) { L.push('', 'Terms:', i.terms); }
    L.push('', 'By signing, I confirm I received and agree to this invoice.');
    return L.join('\n');
  }
  async function invoiceSignDoc(ctx, jid, inv) {
    if (!inv.id) return;
    var ref = vyro.db.collection('portals').doc(jid).collection('documents').doc('inv_' + inv.id), cur = await ref.get();
    if (cur.exists && (cur.data().sig || cur.data().approvedAt)) return;     // already signed or approved: never replace the text the customer answered
    var body = invoiceBody(ctx, inv), h = '';
    try { h = Array.prototype.map.call(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body))), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); } catch (e) { /* optional */ }
    await ref.set({
      kind: 'invoice', invoiceId: inv.id, title: 'Invoice ' + (inv.number || '') + (inv.title ? ' - ' + inv.title : ''), body: body, bodyHash: h, businessName: ctx.biz.name || '',
      sharedAt: vyro.stamp(), needsApproval: !inv.physicalOnly, needsSignature: false, signBy: inv.dueDate || '',
      physicalRequired: !!inv.physicalRequired, physicalOnly: !!inv.physicalOnly, physicalMethods: inv.physicalMethods || [], physicalMessage: inv.physicalMessage || '', physicalReceivedOn: cur.exists ? (cur.data().physicalReceivedOn || '') : '',
      returnMethods: Array.isArray(ctx.biz.returnMethods) ? ctx.biz.returnMethods : [], returnNote: ctx.biz.returnNote || ''
    });
  }

  // The job an invoice without a job should live under: the customer's most recent job that is not cancelled, else a standalone "Invoices" job.
  async function jobForInvoice(ctx, inv, email) {
    var cid = inv.customerId || '', jobs = [];
    try { if (cid || email) jobs = (cid ? await vportal.findJobs(ctx, cid, email, email) : []).filter(function (d) { return d.data().status !== 'Cancelled' && !d.data().communityLead; }); } catch (e) { jobs = []; }
    if (jobs.length) { jobs.sort(function (a, b) { var x = a.data().createdAt, y = b.data().createdAt; return (y && y.toMillis ? y.toMillis() : 0) - (x && x.toMillis ? x.toMillis() : 0); }); return jobs[0].id; }
    var key = 'cinv_' + (cid || String(email).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40)), ref = ctx.bizRef.collection('jobs').doc(key), s = await ref.get();
    if (!s.exists) await ref.set({ estimateId: key, estimateNumber: '', customerId: cid, customerName: inv.customerName || '', customerEmail: email, customerPhone: inv.customerPhone || '', address: inv.address || '', title: 'Invoices (not tied to a job)', contractCents: 0, depositPct: 0, status: 'Completed', startDate: '', targetEndDate: '', internalNotes: 'Created automatically to hold invoices made from the Customer page.', createdAt: vyro.stamp(), createdBy: ctx.user.uid, updatedAt: vyro.stamp() });
    return key;
  }

  // Updates the portal copy of the job and its invoices after an invoice is sent.
  async function invoiceToPortal(ctx, inv) {
    try {
      var email = String(inv.customerEmail || '').trim(), jid = inv.estimateId;
      if (!email) return { ok: false, reason: 'no-email' };
      if (!(await loadPortalJs())) return { ok: false, reason: 'no-portal-code' };
      if (!jid) {   // an invoice made from the Customer page has no job: attach it to this customer's job, or make a small "Invoices" job
        jid = await jobForInvoice(ctx, inv, email); if (!jid) return { ok: false, reason: 'no-job' };
        inv.estimateId = jid; try { if (inv.id) await ctx.bizRef.collection('invoices').doc(inv.id).update({ estimateId: jid }); } catch (ue) { /* optional */ }
      }
      var js = await ctx.bizRef.collection('jobs').doc(jid).get();
      if (!js.exists) return { ok: false, reason: 'no-job' };
      if (js.data().communityLead) return { ok: false, reason: 'community' };
      var job = js.data(); job.id = jid; job.customerEmail = job.customerEmail || email;
      var r = await vportal.ensure(ctx, jid, job);
      if (r && r.ok) { try { await invoiceSignDoc(ctx, jid, inv); } catch (se) { /* signing copy is optional */ } }
      if (r && r.ok && window.vutil && vutil.pushNotify) vutil.pushNotify(jid, 'invoice');
      return r && r.ok ? { ok: true } : { ok: false, reason: (r && r.reason) || 'failed', message: r && r.message };
    } catch (err) { return { ok: false, reason: 'error', message: String((err && err.message) || err) }; }
  }

  // ---------- estimate approved -> job -> contract ----------
  async function ensureJob(ctx, e) {
    var jref = ctx.bizRef.collection('jobs').doc(e.id), js = await jref.get();
    if (js.exists) return js.data();
    var j = {
      estimateId: e.id, estimateNumber: e.number || '', customerId: e.customerId || '', customerName: e.customerName || '', customerEmail: e.customerEmail || '', customerPhone: e.customerPhone || '',
      address: e.address || '', title: e.title || '', contractCents: e.totalCents || 0, depositPct: e.depositPct || 0, status: 'Not Started', startDate: '', targetEndDate: '', internalNotes: '',
      createdAt: vyro.stamp(), createdBy: ctx.user.uid, updatedAt: vyro.stamp()
    };
    await jref.set(j); return j;
  }

  async function approveFromPortal(ctx, e, d) {
    await ctx.bizRef.collection('estimates').doc(e.id).update({ status: 'Approved', approvedAt: vyro.stamp(), approvedVia: 'customer portal', acceptedBy: d.approvedBy || '', acceptedAt: d.approvedAt || null, updatedAt: vyro.stamp() });
    e.status = 'Approved'; e.approvedVia = 'customer portal';
    await ensureJob(ctx, e);
    try { await ctx.bizRef.collection('jobs').doc(e.id).collection('updates').add({ text: 'Estimate ' + (e.number || '') + ' approved in the portal by ' + (d.approvedBy || 'the customer'), by: 'Customer portal', kind: 'status', createdAt: vyro.stamp() }); } catch (x) { /* optional */ }
    if (e.publicToken && window.vpublic && vpublic.closeEstimate) { try { await vpublic.closeEstimate(ctx, e.publicToken); } catch (x) { /* optional */ } }
    if (e.leadId) { try { var lr = ctx.bizRef.collection('leads').doc(e.leadId), ls = await lr.get(); if (ls.exists && ['New', 'Contacted', 'Estimate Sent'].indexOf(ls.data().status) > -1) await lr.update({ status: 'Won', statusChangedAt: vyro.stamp(), updatedAt: vyro.stamp() }); } catch (x) { /* optional */ } }
  }

  async function makeContract(ctx, e) {
    if (!(await loadContractJs())) return null;
    await ensureJob(ctx, e);
    var body = '', tname = 'Home improvement contract (starter)';
    try {
      var ts = await ctx.bizRef.collection('templates').get();
      ts.forEach(function (d) { var t = d.data(); if (!body && t.body && /contract|home improvement/i.test(t.name || '') && !/change|lien|receipt|waiver/i.test(t.name || '')) { body = t.body; tname = t.name; } });
    } catch (x) { /* use the starter */ }
    if (!body && window.VYRO_CONTRACT_DEFAULT) body = window.VYRO_CONTRACT_DEFAULT.body;
    if (!body) return null;
    var f = await vcontract.fill(ctx, e.id, body);
    var ref = await ctx.bizRef.collection('contracts').add({
      jobId: e.id, estimateId: e.id, customerName: f.job.customerName || '', title: 'Contract - ' + (f.job.title || ('Estimate ' + (e.number || ''))),
      templateName: tname, body: f.text, status: 'Draft', auto: true, createdAt: vyro.stamp(), updatedAt: vyro.stamp(), createdBy: ctx.user.uid
    });
    await ctx.bizRef.collection('estimates').doc(e.id).update({ contractId: ref.id, autoContractAt: vyro.stamp() });
    return ref.id;
  }

  // ---------- contract signed/received -> draft invoice ----------
  async function makeInvoice(ctx, c, cid) {
    if (/change|lien|receipt|waiver|subcontract/i.test((c.title || '') + ' ' + (c.templateName || ''))) return null;   // only the main contract
    var eid = c.estimateId || c.jobId, es = await ctx.bizRef.collection('estimates').doc(eid).get();
    if (!es.exists) return null;
    try {   // never double-bill: if an invoice for this estimate already exists, do nothing
      var ex = await ctx.bizRef.collection('invoices').where('estimateId', '==', eid).limit(1).get();
      if (!ex.empty) { await ctx.bizRef.collection('contracts').doc(cid).update({ autoInvoiceAt: vyro.stamp() }); return null; }
    } catch (x) { /* continue */ }
    var e = es.data(), dep = Math.round(Number(e.depositPct) || 0), total = e.totalCents || 0, items, billingType, milestone = '';
    var plan = '';
    try { var js = await ctx.bizRef.collection('jobs').doc(eid).get(); if (js.exists) plan = js.data().paymentPlan || ''; } catch (x) { /* optional */ }
    if (dep > 0 && dep < 100) {
      var amt = Math.round(total * dep / 100);
      items = [{ description: 'Deposit (' + dep + '%) - ' + (e.title || 'Estimate ' + (e.number || '')), qty: 1, unitCents: amt }]; billingType = 'deposit'; milestone = 'Deposit';
    } else { items = e.lineItems || []; billingType = 'full'; }
    var sub = items.reduce(function (s, it) { return s + Math.round((Number(it.qty) || 0) * (Number(it.unitCents) || 0)); }, 0);
    var tax = billingType === 'full' ? (e.taxCents || 0) : 0, disc = billingType === 'full' ? (e.discountCents || 0) : 0;
    var d = new Date(); d.setDate(d.getDate() + 14);
    var due = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    var col = ctx.bizRef.collection('invoices'), ref = col.doc(), cref = ctx.bizRef.collection('counters').doc('invoice');
    var data = {
      customerId: e.customerId || '', customerName: e.customerName || '', customerEmail: e.customerEmail || '', customerPhone: e.customerPhone || '', address: e.address || '',
      estimateId: eid, estimateNumber: e.number || '', milestone: milestone, billingType: billingType, contractId: cid, auto: true,
      title: e.title || '', issueDate: today(), dueDate: due, lineItems: items, discountCents: disc, taxPct: billingType === 'full' ? (e.taxPct || 0) : 0,
      subtotalCents: sub, taxCents: tax, totalCents: sub - disc + tax, paidCents: 0, terms: plan ? 'Payment plan: ' + plan : (e.terms || ''), internalNotes: 'Created automatically when the contract was marked signed.',
      status: 'Draft', createdAt: vyro.stamp(), createdBy: ctx.user.uid, updatedAt: vyro.stamp()
    };
    await vyro.db.runTransaction(async function (tx) {
      var cs = await tx.get(cref), n = cs.exists ? cs.data().n + 1 : 1;
      tx.set(cref, { n: n }); data.number = 'INV-' + String(n).padStart(4, '0'); tx.set(ref, data);
    });
    await ctx.bizRef.collection('contracts').doc(cid).update({ invoiceId: ref.id, autoInvoiceAt: vyro.stamp() });
    return { id: ref.id, number: data.number };
  }

  // Runs when a contract is marked signed. Records the dates and makes the draft invoice. Safe to call twice.
  async function afterSigned(ctx, cid) {
    var cs = await ctx.bizRef.collection('contracts').doc(cid).get();
    if (!cs.exists) return null;
    var c = cs.data();
    if (c.status !== 'Signed' || c.invoiceId || c.autoInvoiceAt) return null;
    var out = { dates: true };
    try {   // dates for tracking: the contract's signed date goes on the job, and the job's schedule shows on the calendar
      var jr = ctx.bizRef.collection('jobs').doc(c.jobId), js = await jr.get();
      if (js.exists) { var u = { contractSignedOn: c.signedOn || today(), updatedAt: vyro.stamp() }; if (js.data().status === 'Not Started' && !js.data().startDate) u.status = 'Not Started'; await jr.update(u); }
    } catch (x) { out.dates = false; }
    try { out.invoice = await makeInvoice(ctx, c, cid); } catch (x) { out.error = String((x && x.message) || x); }
    return out;
  }

  // Sends a just-made contract to the customer's portal when it has no [blank] left and the customer already has a portal.
  async function autoShare(ctx, cid) {
    if (!(await loadContractJs())) return false;
    var cref = ctx.bizRef.collection('contracts').doc(cid), cs = await cref.get(); if (!cs.exists) return false;
    var c = cs.data(); c.id = cid;
    if (vcontract.blanks(c.body || '')) return false;
    if (!(await vportal.exists(c.jobId))) return false;
    var d5 = new Date(); d5.setDate(d5.getDate() + 5); var signBy = c.signBy || (d5.getFullYear() + '-' + ('0' + (d5.getMonth() + 1)).slice(-2) + '-' + ('0' + d5.getDate()).slice(-2));
    c.signBy = signBy; await vcontract.share(ctx, cid, c);
    await cref.update({ status: 'Shared', signBy: signBy, sharedAt: vyro.stamp(), updatedAt: vyro.stamp() });
    return true;
  }

  // The Create contract button on the dashboard notice. Returns the new contract id (or the existing one).
  async function createContractFor(ctx, estId) {
    var s = await ctx.bizRef.collection('estimates').doc(estId).get();
    if (!s.exists) return null;
    var e = s.data(); e.id = estId;
    if (e.contractId) return e.contractId;
    return await makeContract(ctx, e);
  }

  // Dashboard sweep. Returns { notes: [ {text, href} ] } for the "What just happened" card.
  async function sync(ctx) {
    var notes = [];
    if (!(ctx.role === 'owner' || ctx.role === 'gm' || ctx.role === 'supervisor')) return { notes: notes };
    try {
      var es = await ctx.bizRef.collection('estimates').get(), ests = [];
      es.forEach(function (d) { var x = d.data(); x.id = d.id; ests.push(x); });
      for (var i = 0; i < ests.length; i++) {
        var e = ests[i];
        if (e.status === 'Sent' && e.portalShared) {
          var ds = null;
          try { ds = await vyro.db.collection('portals').doc(e.id).collection('documents').doc(e.id).get(); } catch (x) { ds = null; }
          if (ds && ds.exists) {
            var d = ds.data();
            if (d.approvedAt) { await approveFromPortal(ctx, e, d); e.status = 'Approved'; e.approvedVia = 'customer portal'; }
            else if (d.response && ['revise', 'declined'].indexOf(d.response) > -1 && e.portalAnswer !== (d.response + '|' + (d.responseReason || ''))) {
              await ctx.bizRef.collection('estimates').doc(e.id).update({ portalAnswer: d.response + '|' + (d.responseReason || '') });
              notes.push({ text: (e.customerName || 'Your customer') + (d.response === 'revise' ? ' asked for changes to' : ' declined') + ' estimate ' + (e.number || '') + ': ' + (d.responseReason || ''), href: 'estimate.html?id=' + e.id });
            }
          }
        }
        // Accepted online (portal or estimate link): the contractor gets a notice with a Create contract button instead of a silent auto-contract.
        var online = e.approvedVia === 'customer portal' || e.approvedVia === 'customer link';
        if (online && e.status === 'Approved' && !e.contractId && !e.autoContractAt) {
          // Batch C: the contract is made at once. It goes to the customer's portal for signing only when nothing is left unfinished.
          var acid = await makeContract(ctx, e), sent = false;
          if (acid) { try { sent = await autoShare(ctx, acid); } catch (xe) { sent = false; } }
          if (acid) notes.push({ text: (e.customerName || 'Your customer') + ' accepted estimate ' + (e.number || '') + (sent ? ' online. The contract was sent to their portal for signing.' : ' online. A contract is ready. Finish the blanks and share it.'), href: 'contract.html?id=' + acid });
          else notes.push({ text: (e.customerName || 'Your customer') + ' accepted estimate ' + (e.number || '') + ' online.', href: 'estimate.html?id=' + e.id, estId: e.id, action: 'Create contract' });
        } else if (e.status === 'Approved' && !e.contractId && !e.autoContractAt) {
          var cid = await makeContract(ctx, e);
          if (cid) notes.push({ text: 'A contract was created for estimate ' + (e.number || '') + '. Finish the blanks and share it.', href: 'contract.html?id=' + cid });
        }
      }
      // Customer approved or rejected a shared invoice in their portal: record it on the invoice and tell the owner once.
      try {
        var sinv = await ctx.bizRef.collection('invoices').where('status', 'in', ['Sent', 'Partially Paid', 'Overdue']).limit(25).get();
        for (var iv = 0; iv < sinv.docs.length; iv++) {
          var iv0 = sinv.docs[iv].data(), ivId = sinv.docs[iv].id; if (!iv0.estimateId) continue;
          var ivd = null; try { ivd = await vyro.db.collection('portals').doc(iv0.estimateId).collection('documents').doc('inv_' + ivId).get(); } catch (x2) { ivd = null; }
          if (!ivd || !ivd.exists) continue; var dd = ivd.data(), tag = dd.approvedAt ? 'approved' : (dd.response || '') + '|' + (dd.responseReason || '');
          if (!dd.approvedAt && !dd.response) continue; if (iv0.portalAnswer === tag) continue;
          await ctx.bizRef.collection('invoices').doc(ivId).update({ portalAnswer: tag, customerApproved: !!dd.approvedAt, customerResponse: dd.approvedAt ? '' : (dd.response || ''), customerReason: dd.approvedAt ? '' : String(dd.responseReason || '').slice(0, 300), updatedAt: vyro.stamp() });
          notes.push({ text: (iv0.customerName || 'Your customer') + (dd.approvedAt ? ' approved' : dd.response === 'revise' ? ' asked for changes to' : ' rejected') + ' invoice ' + (iv0.number || '') + (dd.approvedAt ? '.' : ': ' + (dd.responseReason || '')), href: 'invoice.html?id=' + ivId });
        }
      } catch (ie) { /* invoice answers are optional */ }
      // Customer signed a shared contract electronically in their portal: mark it Signed and tell the owner once.
      try {
        var shc = await ctx.bizRef.collection('contracts').where('status', '==', 'Shared').limit(25).get();
        for (var q = 0; q < shc.docs.length; q++) {
          var sc0 = shc.docs[q].data(); if (!sc0.jobId) continue;
          var pds = await vyro.db.collection('portals').doc(sc0.jobId).collection('documents').doc(shc.docs[q].id).get();
          if (!pds.exists || !pds.data().sig) continue;
          var pd0 = pds.data(), w0 = pd0.signedAt && pd0.signedAt.toDate ? pd0.signedAt.toDate() : new Date(), ds0 = w0.getFullYear() + '-' + ('0' + (w0.getMonth() + 1)).slice(-2) + '-' + ('0' + w0.getDate()).slice(-2);
          await ctx.bizRef.collection('contracts').doc(shc.docs[q].id).update({ status: 'Signed', signedOn: ds0, signedBy: pd0.sig.name, updatedAt: vyro.stamp() });
          notes.push({ text: (pd0.sig.name || sc0.customerName || 'Your customer') + ' signed the contract "' + (sc0.title || 'Contract') + '". Tap to view the signed copy.', href: 'contract.html?id=' + shc.docs[q].id });
        }
      } catch (x) { /* best effort */ }
      var cs = await ctx.bizRef.collection('contracts').where('status', '==', 'Signed').get();
      for (var k = 0; k < cs.docs.length; k++) {
        var c = cs.docs[k].data();
        if (c.invoiceId || c.autoInvoiceAt || !(c.auto || c.autoInvoice)) continue;   // only contracts signed from now on, never old ones
        var r = await afterSigned(ctx, cs.docs[k].id);
        if (r && r.invoice) notes.push({ text: 'Contract signed. Draft invoice ' + r.invoice.number + ' was created. Check it and send it.', href: 'invoice.html?id=' + r.invoice.id });
      }
    } catch (x) { /* best effort; runs again next time */ }
    return { notes: notes };
  }

  // A reminder goes into the customer's portal as a message. Returns { ok } or { ok:false, reason }.
  async function reminderToPortal(ctx, item) {
    try {
      if (!item.portalId || !item.msg) return { ok: false, reason: 'no-portal' };
      var pr = vyro.db.collection('portals').doc(item.portalId), ps = await pr.get();
      if (!ps.exists) return { ok: false, reason: 'no-portal' };
      var text = String(item.msg.body || '').replace(/\n{3,}/g, '\n\n').slice(0, 1000);
      await pr.collection('messages').add({ from: 'contractor', text: text, by: myName(ctx), createdAt: vyro.stamp(), read: false });
      if (window.vutil && vutil.pushNotify) vutil.pushNotify(item.portalId, 'message');
      return { ok: true };
    } catch (err) { return { ok: false, reason: 'error' }; }
  }

  window.vflow = { reminderToPortal: reminderToPortal, message: message, portalLink: portalLink, estimateToPortal: estimateToPortal, invoiceToPortal: invoiceToPortal, makeContract: makeContract, createContractFor: createContractFor, afterSigned: afterSigned, sync: sync };
})();
