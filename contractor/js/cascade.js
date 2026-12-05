// Shared helpers: delete jobs/customers properly, and archive/restore customers.
(function () {
  var ACTIVE = ['Not Started', 'In Progress', 'On Hold'];

  // Portals live in js/portal.js; load it on demand so any page can clean up.
  function withPortal() {
    if (window.vportal) return Promise.resolve(true);
    return new Promise(function (res) {
      var s = document.createElement('script'); s.src = 'js/portal.js';
      s.onload = function () { res(!!window.vportal); }; s.onerror = function () { res(false); };
      document.head.appendChild(s);
    });
  }
  async function dropPortalForJob(jobId) {
    try { if (await withPortal()) await vportal.removeForJob(jobId); } catch (e) { /* portal cleanup is best-effort */ }
  }
  async function dropPortalsForCustomer(bizRef, customerId) {
    try { if (await withPortal()) await vportal.removeForCustomer({ bizRef: bizRef }, customerId); } catch (e) { /* best-effort */ }
  }

  // Deletes a job and its update log. Marks the estimate "dismissed" so the Jobs page does not re-create it.
  async function deleteJob(bizRef, jobId) {
    var jref = bizRef.collection('jobs').doc(jobId);
    await dropPortalForJob(jobId);
    var us = await jref.collection('updates').get();
    var docs = us.docs.slice();
    while (docs.length) {
      var batch = vyro.db.batch();
      docs.splice(0, 400).forEach(function (d) { batch.delete(d.ref); });
      await batch.commit();
    }
    await jref.delete();
    try { await bizRef.collection('estimates').doc(jobId).update({ jobDismissed: true }); } catch (e) { /* estimate may not exist */ }
  }

  async function jobsOfCustomer(bizRef, customerId) {
    var s = await bizRef.collection('jobs').where('customerId', '==', customerId).get();
    return s.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; });
  }

  // Deletes the customer completely: their jobs (with updates and portal), estimates, invoices (with payments), contracts and the customer record.
  // Paid invoices are protected by the rules (financial records), so those are counted and kept.
  async function deleteCustomer(bizRef, customerId) {
    var jobs = await jobsOfCustomer(bizRef, customerId), jobIds = jobs.map(function (j) { return j.id; }), kept = 0;
    async function sweep(name, field, vals, subs) {
      var seen = {};
      for (var v = 0; v < vals.length; v++) {
        var snap = await bizRef.collection(name).where(field, '==', vals[v]).get();
        for (var i = 0; i < snap.docs.length; i++) {
          var d = snap.docs[i]; if (seen[d.id]) continue; seen[d.id] = 1;
          try {
            if (name === 'estimates' && d.data().publicToken && window.vpublic && vpublic.closeEstimate) { try { await vpublic.closeEstimate({ bizRef: bizRef }, d.data().publicToken); } catch (x) { /* optional */ } }
            await d.ref.delete();
            for (var k = 0; k < (subs || []).length; k++) { var ss = await d.ref.collection(subs[k]).get(); for (var z = 0; z < ss.docs.length; z++) { try { await ss.docs[z].ref.delete(); } catch (x) { /* ignore */ } } }
          } catch (e) { kept++; }
        }
      }
    }
    await sweep('estimates', 'customerId', [customerId]);
    await sweep('invoices', 'customerId', [customerId], ['payments']);
    await sweep('contracts', 'customerId', [customerId]);
    for (var q = 0; q < jobIds.length; q++) {
      await sweep('estimates', 'jobId', [jobIds[q]]); await sweep('invoices', 'estimateId', [jobIds[q]], ['payments']); await sweep('contracts', 'jobId', [jobIds[q]]);
      try { await bizRef.collection('estimates').doc(jobIds[q]).delete(); } catch (e) { /* may not exist */ }
    }
    for (var i2 = 0; i2 < jobs.length; i2++) await deleteJob(bizRef, jobs[i2].id);
    await bizRef.collection('customers').doc(customerId).delete();
    return jobs.length + (kept ? ' (' + kept + ' paid or protected record' + (kept === 1 ? '' : 's') + ' kept)' : '');
  }

  async function setArchived(bizRef, customerId, flag) {
    if (flag) await dropPortalsForCustomer(bizRef, customerId);
    await bizRef.collection('customers').doc(customerId).update({
      archived: !!flag, archivedAt: flag ? vyro.stamp() : null, updatedAt: vyro.stamp()
    });
  }

  // Called after a job's status changes: finished work archives the customer, restarted work restores them.
  async function afterJobStatus(bizRef, customerId, newStatus, thisJobId) {
    if (!customerId) return;
    if (newStatus === 'Completed') {
      var jobs = await jobsOfCustomer(bizRef, customerId);
      var otherActive = jobs.some(function (j) { return j.id !== thisJobId && ACTIVE.indexOf(j.status) > -1; });
      if (!otherActive) await setArchived(bizRef, customerId, true);
    } else if (ACTIVE.indexOf(newStatus) > -1) {
      await setArchived(bizRef, customerId, false);
    }
  }

  window.vcascade = { dropPortalsForCustomer: dropPortalsForCustomer, ACTIVE: ACTIVE, deleteJob: deleteJob, deleteCustomer: deleteCustomer,
                      jobsOfCustomer: jobsOfCustomer, setArchived: setArchived, afterJobStatus: afterJobStatus };
})();
