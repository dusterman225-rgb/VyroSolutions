/* VQPhys - "must submit a physically signed copy" option + notices, shared by every Vyqil owner app.
   VQPhys.ui(el, state, onChange)   draws the checkbox + 3 delivery boxes inside el. state = {physicalRequired, physicalMethods:[]}
   VQPhys.fields(state, biz, title) -> fields to store on the document (incl. the generated customer message)
   VQPhys.message(methods, biz, title) -> plain text telling the customer how to deliver the signed copy
   VQPhys.notices(el, o)            owner notices: "Contract e-signed" and "Contract physically signed"
   VQPhys.customerHTML(doc)         customer-side notice box (html string) */
(function () {
  var KEYS = [['email', 'Send via email'], ['mail', 'Send via postal service'], ['hand', 'Physically deliver to contractor']];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function css() {
    if (document.getElementById('vqphcss')) return;
    var s = document.createElement('style'); s.id = 'vqphcss';
    s.textContent = '.vqph{border:1px solid rgba(120,140,170,.35);border-radius:12px;padding:12px;margin:12px 0}.vqph label.ck{display:flex;gap:10px;align-items:flex-start;margin:6px 0;font-size:.95rem;cursor:pointer}.vqph input[type=checkbox]{width:20px;height:20px;flex:none;margin-top:1px}.vqph .sub{margin:4px 0 0 28px}.vqph .hint{font-size:.8rem;opacity:.75;margin:6px 0 0 0}'
      + '.vqnote{display:flex;gap:10px;align-items:center;border-radius:12px;padding:10px 12px;margin:8px 0;font-size:.92rem;border:1px solid rgba(120,140,170,.4)}.vqnote.on{border-color:#2ecc71;background:rgba(46,204,113,.12)}.vqnote.off{opacity:.8}.vqnote.red{border:2px solid #ff4d4d;box-shadow:0 0 10px rgba(255,77,77,.55);opacity:1}button.vqsub{display:flex;align-items:center;justify-content:center;margin-top:12px;width:100%;background:#ff4d4d;color:#fff;border:1px solid #ff4d4d;min-height:44px;padding:0 16px;border-radius:12px;font:700 .8rem system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;line-height:1.2;cursor:pointer;box-shadow:0 0 14px rgba(255,77,77,.35)}button.vqsub:disabled{opacity:.5}.vqnote b{display:block}.vqnote small{display:block;opacity:.8}'
      + '.vqphrow{border:2px solid #ff4d4d!important;box-shadow:0 0 10px rgba(255,77,77,.55)!important}.vqphtag{display:inline-block;background:#ff4d4d;color:#fff;font-weight:700;font-size:.72rem;border-radius:6px;padding:2px 7px;margin-top:3px}.vqphtag.ok{background:#2e7d32}.vqphtag.on{background:#c77800}'
      + '.vqphc{border:2px solid #ff4d4d;box-shadow:0 0 10px rgba(255,77,77,.55);border-radius:12px;padding:12px;margin:12px 0;font-size:.93rem;line-height:1.45}.vqphc b{display:block;margin-bottom:4px}.vqphc ul{margin:6px 0 0 18px;padding:0}';
    document.head.appendChild(s);
  }
  function message(methods, biz, title) {
    methods = methods || []; biz = biz || {};
    var who = biz.name || 'your contractor', L = ['A physically signed copy of ' + (title ? '"' + title + '"' : 'this document') + ' is required. Please deliver it to ' + who + ' one of these ways:'];
    if (methods.indexOf('email') > -1) L.push('Email to: ' + (biz.email || 'the email address your contractor gave you'));
    if (methods.indexOf('mail') > -1) L.push('Mail it to: ' + (biz.address ? String(biz.address).replace(/\s*\n\s*/g, ', ') : 'the address your contractor gave you'));
    if (methods.indexOf('hand') > -1) L.push('Physically deliver to: ' + who + (biz.phone ? ' (call ' + biz.phone + ' to arrange it)' : ''));
    return L.join('\n\n');
  }
  function fields(st, biz, title) {
    st = st || {}; var req = !!st.physicalRequired, m = req ? (st.physicalMethods || []).slice() : [];
    if (req && !m.length) m = ['email'];
    return { physicalRequired: req, physicalOnly: req && !!st.physicalOnly, physicalMethods: m, physicalMessage: req ? message(m, biz, title) : '' };
  }
  // Which contact details the chosen delivery ways need but the business profile does not have yet.
  function missing(st, biz) {
    st = st || {}; biz = biz || {}; var m = st.physicalMethods || [], o = [];
    if (!st.physicalRequired) return o;
    if (m.indexOf('email') > -1 && !biz.email) o.push('business email');
    if (m.indexOf('mail') > -1 && !biz.address) o.push('business address');
    return o;
  }
  function ui(el, st, onChange) {
    css(); st = st || {};
    var m = st.physicalMethods || [], h = '<div class="vqph"><label class="ck"><input type="checkbox" id="vqphReq"' + (st.physicalRequired ? ' checked' : '') + '><span><b>Must submit physically signed copy</b></span></label><div class="sub" id="vqphSub" style="display:' + (st.physicalRequired ? 'block' : 'none') + '">';
    KEYS.forEach(function (k) { h += '<label class="ck"><input type="checkbox" data-m="' + k[0] + '"' + (m.indexOf(k[0]) > -1 ? ' checked' : '') + '><span>' + k[1] + '</span></label>'; });
    h += '<label class="ck"><input type="checkbox" id="vqphOnly"' + (st.physicalOnly ? ' checked' : '') + '><span><b>Physical signature only.</b> The customer does NOT e-sign; they print, sign by hand and deliver it.</span></label>';
    h += '<p class="hint">The customer gets a message with the document telling them how to deliver it. Email shows your business email; postal service shows your business address.</p></div></div>';
    el.innerHTML = h;
    function read() { var o = { physicalRequired: el.querySelector('#vqphReq').checked, physicalOnly: el.querySelector('#vqphReq').checked && el.querySelector('#vqphOnly').checked, physicalMethods: [] }; Array.prototype.forEach.call(el.querySelectorAll('[data-m]'), function (c) { if (c.checked) o.physicalMethods.push(c.getAttribute('data-m')); }); return o; }
    el.querySelector('#vqphReq').addEventListener('change', function () { el.querySelector('#vqphSub').style.display = this.checked ? 'block' : 'none'; if (this.checked && !read().physicalMethods.length) { el.querySelector('[data-m=email]').checked = true; } if (onChange) onChange(read()); });
    el.querySelector('#vqphOnly').addEventListener('change', function () { if (onChange) onChange(read()); });
    Array.prototype.forEach.call(el.querySelectorAll('[data-m]'), function (c) { c.addEventListener('change', function () { if (onChange) onChange(read()); }); });
    return { get: read };
  }
  // o: {esigned, esignedBy, esignedAt, physical, physicalAt}
  function notices(el, o) {
    css(); o = o || {};
    function row(on, t, sub) { return '<div class="vqnote ' + (on ? 'on' : 'off') + '"><span style="font-size:1.3rem">' + (on ? '✅' : '○') + '</span><span><b>' + esc(t) + '</b><small>' + esc(sub) + '</small></span></div>'; }
    el.innerHTML = (o.only ? '' : row(!!o.esigned, 'Contract e-signed', o.esigned ? 'Signed electronically' + (o.esignedBy ? ' by ' + o.esignedBy : '') + (o.esignedAt ? ' on ' + o.esignedAt : '') + '.' : 'Not e-signed yet.'))
      + (function () {
        if (o.physical) return row(true, 'Contract physically signed', 'Physically signed copy received' + (o.physicalAt ? ' on ' + o.physicalAt : '') + '.');
        if (o.required && o.submittedAt) return row(false, 'Customer delivered contract', 'Customer says it was delivered on ' + o.submittedAt + '. Tap Received once you have it.').replace('vqnote off', 'vqnote red');
        if (o.required) return row(false, 'Contract physically signed', 'Physically signed copy required, not received yet.').replace('vqnote off', 'vqnote red');
        return row(false, 'Contract physically signed', 'No physically signed copy received.');
      })();
  }
  function customerHTML(d) {
    d = d || {}; if (!d.physicalRequired) return '';
    css();
    if (d.physicalReceivedAt || d.physicalReceivedOn) return '<div class="vqnote on"><span style="font-size:1.3rem">✅</span><span><b>Physically signed copy received</b><small>' + esc(d.physicalReceivedOn || '') + '</small></span></div>';
    var lines = String(d.physicalMessage || '').split(/\n\s*\n|\n/).filter(function (l) { return l.trim(); }), h = '<div class="vqphc"><b>PHYSICAL SIGNATURE REQUIRED</b>This document must be printed and signed by hand. Signing it online is not enough. ' + esc(lines[0] || '');
    lines.slice(1).forEach(function (l) { h += '<div style="margin-top:12px">' + esc(l) + '</div>'; });
    if (d.physicalSubmittedAt) {
      var at = ''; try { at = (d.physicalSubmittedAt.toDate ? d.physicalSubmittedAt.toDate() : new Date()).toLocaleDateString(); } catch (e) { at = ''; }
      h += '<div style="margin-top:12px"><b>Marked as submitted' + (at ? ' on ' + esc(at) : '') + '</b>This outline stays red until the business confirms they received it.</div>';
    } else h += '<button type="button" class="vqsub" data-vqph-submit="1">My signed copy is on the way</button>';
    return h + '</div>';
  }
  // Wires the Submitted button inside el. ref = Firestore doc ref of the document, notify(text) tells the business.
  function wire(el, d, ref, notify, repaint) {
    var b = el && el.querySelector('[data-vqph-submit]'); if (!b) return;
    b.onclick = function () {
      b.disabled = true;
      ref.update({ physicalSubmittedAt: firebase.firestore.FieldValue.serverTimestamp() }).then(function () {
        d.physicalSubmittedAt = new Date(); 
        var o = document.createElement('div'); o.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:16px';
        o.innerHTML = '<div style="background:#0b1f33;color:#fff;border:2px solid #ff4d4d;border-radius:14px;max-width:420px;width:100%;padding:18px;font:15px/1.45 system-ui,Arial,sans-serif"><h2 style="margin:0 0 8px;font-size:1.15rem">Marked as submitted</h2><p>The outline will remain red until the business clicks Received.</p><button type="button" style="width:100%;background:#ff4d4d;color:#fff;font-weight:700;border:0;border-radius:10px;padding:12px;font-size:1rem">OK</button></div>';
        document.body.appendChild(o); o.querySelector('button').onclick = function () { o.remove(); };
        try { if (notify) notify('Signed copy is on the way: ' + (d.title || 'document') + '. Please mark it received when it arrives.'); } catch (e) { /* ignore */ }
        if (repaint) repaint(); else { el.innerHTML = customerHTML(d); }
      }).catch(function () { b.disabled = false; alert('Could not mark it submitted. Please try again.'); });
    };
  }
  // Pop-up for the customer: shows once per document (until they tap OK) that a physically signed copy is required and how to deliver it.
  // items: [{id, title, d}] where d is the document (needs physicalRequired, physicalMessage, physicalReceivedOn).
  function popup(items) {
    var seen = {}; try { seen = JSON.parse(localStorage.getItem('vqPhysAck') || '{}'); } catch (e) { seen = {}; }
    var todo = (items || []).filter(function (it) { var d = it.d || {}; return d.physicalRequired && !d.physicalReceivedOn && d.physicalMessage && !seen[it.id + ':' + String(d.physicalMessage).length]; });
    if (!todo.length || document.getElementById('vqphpop')) return;
    css();
    var o = document.createElement('div'); o.id = 'vqphpop'; o.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:16px';
    var b = document.createElement('div'); b.style.cssText = 'background:#0b1f33;color:#fff;border:2px solid #00b3ff;border-radius:14px;max-width:460px;width:100%;max-height:85vh;overflow:auto;padding:18px;font:15px/1.45 system-ui,Arial,sans-serif';
    var h = '<h2 style="margin:0 0 8px;font-size:1.15rem">A physically signed copy is required</h2>';
    todo.forEach(function (it) { h += '<div style="margin:10px 0;padding:10px;border:1px solid rgba(255,255,255,.25);border-radius:10px"><b>' + esc(it.title || 'Document') + '</b><div style="white-space:pre-line;margin-top:6px">' + esc(it.d.physicalMessage) + '</div></div>'; });
    h += '<p style="font-size:.85rem;opacity:.85">Signing it online is not enough for this document. You can find this notice again on the document.</p><button type="button" style="width:100%;background:#00b3ff;color:#001018;font-weight:700;border:0;border-radius:10px;padding:12px;font-size:1rem">OK, I understand</button>';
    b.innerHTML = h; o.appendChild(b); document.body.appendChild(o);
    b.querySelector('button').onclick = function () { todo.forEach(function (it) { seen[it.id + ':' + String(it.d.physicalMessage).length] = 1; }); try { localStorage.setItem('vqPhysAck', JSON.stringify(seen)); } catch (e) { /* ignore */ } o.remove(); };
  }
  // Brief confirmation for the customer after they send something to the business: "Sent to <business> for review". Closes itself after about 3 seconds, or when tapped.
  function sent(name) {
    try {
      var old = document.getElementById('vqsentpop'); if (old) old.remove();
      var o = document.createElement('div'); o.id = 'vqsentpop'; o.setAttribute('role', 'status');
      o.style.cssText = 'position:fixed;left:50%;top:22px;transform:translateX(-50%);z-index:2147483647;max-width:92vw;background:#0b1f33;color:#fff;border:2px solid #00b3ff;border-radius:14px;padding:14px 18px;font:15px/1.4 system-ui,Arial,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5);text-align:center;cursor:pointer';
      o.textContent = 'Sent to ' + (name && String(name).trim() ? String(name).trim() : 'the business') + ' for review';
      o.onclick = function () { o.remove(); }; document.body.appendChild(o); setTimeout(function () { if (o.parentNode) o.remove(); }, 3200);
    } catch (e) { /* the message is only a courtesy */ }
  }
  // Marks a document row in the customer's list: red outline until the business marks the signed copy received, and a plain label saying whether a physical signature is needed.
  // act (optional): { ref, notify } puts the red 'on the way' button right in the row, so the customer does not have to open the document first.
  function rowMark(row, d, textEl, act) {
    d = d || {}; css();
    var t = document.createElement('div'), need = !!d.physicalRequired, got = !!(d.physicalReceivedOn || d.physicalReceivedAt);
    t.className = 'vqphtag';
    if (need && !got) { row.classList.add('vqphrow'); t.textContent = d.physicalSubmittedAt ? 'PHYSICAL SIGNATURE: your copy is on the way' : (d.physicalOnly || !d.needsSignature && !d.needsApproval ? 'PHYSICAL SIGNATURE ONLY: print, sign by hand, deliver' : 'PHYSICAL SIGNATURE REQUIRED'); if (d.physicalSubmittedAt) t.className += ' on'; }
    else if (need && got) { t.className += ' ok'; t.textContent = 'Physically signed copy received'; }
    else { t.className += ' ok'; t.textContent = 'Online signature only, no paper copy needed'; t.style.background = '#37506b'; }
    if (textEl) textEl.appendChild(document.createElement('br')); (textEl || row).appendChild(t);
    if (act && act.ref && need && !got && !d.physicalSubmittedAt) {
      var box = document.createElement('div'); box.style.marginTop = '8px';
      box.innerHTML = '<button type="button" class="vqsub" data-vqph-submit="1">My signed copy is on the way</button>';
      box.addEventListener('click', function (e) { e.stopPropagation(); });
      (textEl || row).appendChild(box);
      wire(box, d, act.ref, act.notify, function () { box.remove(); t.textContent = 'PHYSICAL SIGNATURE: your copy is on the way'; t.className += ' on'; });
    }
  }
  function when(t) { try { return t ? (t.toDate ? t.toDate() : new Date(t)).toLocaleDateString() : ''; } catch (e) { return ''; } }
  window.VQPhys = { rowMark: rowMark, sent: sent, when: when, popup: popup, missing: missing, ui: ui, fields: fields, message: message, notices: notices, customerHTML: customerHTML, wire: wire };
})();
