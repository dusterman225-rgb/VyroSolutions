/* Signed copy viewer: shows a signed document with the signature and the signing record, and prints or saves as PDF.
   VQSigned.show({ title, body, sig, signedAt, match, parties }) */
(function () {
  function el(t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  function when(v) { try { var d = v && v.toDate ? v.toDate() : (v instanceof Date ? v : (v ? new Date(v) : null)); return d ? d.toLocaleString() : ''; } catch (e) { return ''; } }
  function css() {
    if (document.getElementById('vqscCss')) return; var s = document.createElement('style'); s.id = 'vqscCss';
    s.textContent = '#vqsc{position:fixed;inset:0;z-index:99999;background:#e9edf2;overflow:auto;padding:12px;font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111}' +
      '#vqsc .bar{max-width:820px;margin:0 auto 10px;display:flex;gap:8px;flex-wrap:wrap}' +
      '#vqsc .bar button{min-height:44px;padding:0 16px;border-radius:10px;border:1px solid #1f6fb8;background:#1f6fb8;color:#fff;font-weight:700;font-size:15px}' +
      '#vqsc .bar button.g{background:#fff;color:#1f6fb8}' +
      '#vqsc .paper{max-width:820px;margin:0 auto;background:#fff;border-radius:6px;padding:26px 24px;box-shadow:0 2px 12px rgba(0,0,0,.15)}' +
      '#vqsc h1{font-size:20px;margin:0 0 4px}#vqsc h2{font-size:15px;margin:22px 0 8px;border-top:2px solid #111;padding-top:12px}' +
      '#vqsc pre{white-space:pre-wrap;word-wrap:break-word;font:14px/1.55 Georgia,"Times New Roman",serif;margin:12px 0}' +
      '#vqsc .sigimg{max-width:300px;max-height:130px;border-bottom:1px solid #111;display:block;margin:6px 0}' +
      '#vqsc table{width:100%;border-collapse:collapse;font-size:13px}#vqsc td{padding:5px 6px;border-bottom:1px solid #ddd;vertical-align:top;word-break:break-all}#vqsc td:first-child{width:36%;color:#555;word-break:normal}' +
      '#vqsc .ok{color:#0a6b2c;font-weight:700}#vqsc .bad{color:#b00020;font-weight:700}#vqsc .sm{font-size:12px;color:#555}' +
      '@media print{html,body{height:auto!important;overflow:visible!important;background:#fff!important}body>*:not(#vqsc){display:none!important}#vqsc{position:static!important;inset:auto!important;background:#fff;padding:0;overflow:visible}#vqsc .bar{display:none}#vqsc .paper{box-shadow:none;max-width:none;padding:0}}';
    document.head.appendChild(s);
  }
  var PCSS = 'body{margin:0;padding:18px;font:14px/1.5 Georgia,"Times New Roman",serif;color:#111;background:#fff}h1{font:700 20px system-ui,Arial,sans-serif;margin:0 0 4px}h2{font:700 15px system-ui,Arial,sans-serif;margin:22px 0 8px;border-top:2px solid #111;padding-top:12px}pre{white-space:pre-wrap;word-wrap:break-word;font:14px/1.55 Georgia,"Times New Roman",serif;margin:12px 0}.sigimg{max-width:300px;max-height:130px;border-bottom:1px solid #111;display:block;margin:6px 0}table{width:100%;border-collapse:collapse;font:12px system-ui,Arial,sans-serif}td{padding:5px 6px;border-bottom:1px solid #ddd;vertical-align:top;word-break:break-all}td:first-child{width:36%;color:#555;word-break:normal}.ok{color:#0a6b2c;font-weight:700}.bad{color:#b00020;font-weight:700}.sm{font:12px system-ui,Arial,sans-serif;color:#555}';
  /* Prints the paper from its own clean page (iframe), so the host page's print styles can never blank it. */
  function printPaper() {
    var paper = document.querySelector('#vqsc .paper'); if (!paper) return;
    var html = '<!doctype html><html><head><meta charset="utf-8"><title>' + (paper.querySelector('h1') ? paper.querySelector('h1').textContent.replace(/[<>&]/g, '') : 'Document') + '</title><style>' + PCSS + '</style></head><body>' + paper.innerHTML + '</body></html>';
    var f = document.createElement('iframe'); f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
    document.body.appendChild(f);
    var d = f.contentWindow.document; d.open(); d.write(html); d.close();
    var done = false;
    function go() {
      if (done) return; done = true;
      try { f.contentWindow.focus(); f.contentWindow.print(); }
      catch (e) { var w = window.open('', '_blank'); if (w) { w.document.open(); w.document.write(html); w.document.close(); setTimeout(function () { try { w.print(); } catch (x) {} }, 400); } }
      setTimeout(function () { try { f.remove(); } catch (e) {} }, 60000);
    }
    var imgs = d.images, n = imgs.length, left = n;
    if (!n) { setTimeout(go, 150); return; }
    for (var i = 0; i < n; i++) { if (imgs[i].complete) left--; else imgs[i].onload = imgs[i].onerror = function () { if (--left <= 0) go(); }; }
    if (left <= 0) setTimeout(go, 150); else setTimeout(go, 2500);
  }
  /* Fallback: the same paper as its own page in a new tab, where the browser's own Print / Share > Save as PDF always works. */
  function openTab() {
    var paper = document.querySelector('#vqsc .paper'); if (!paper) return;
    var html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + (paper.querySelector('h1') ? paper.querySelector('h1').textContent.replace(/[<>&]/g, '') : 'Document') + '</title><style>' + PCSS + '</style></head><body>' + paper.innerHTML + '</body></html>';
    try { var u = URL.createObjectURL(new Blob([html], { type: 'text/html' })); var w = window.open(u, '_blank'); if (!w) location.href = u; } catch (e) { /* ignore */ }
  }
  function show(o) {
    o = o || {}; css(); var old = document.getElementById('vqsc'); if (old) old.remove();
    var sg = o.sig || {}, root = el('div'); root.id = 'vqsc';
    var bar = el('div', 'bar'), pb = el('button', '', 'Print or save as PDF'), cb = el('button', 'g', 'Close'); pb.type = cb.type = 'button';
    pb.onclick = function () { document.body.style.overflow = ''; window.print(); };
    var nb = el('button', 'g', 'Open in new tab'); nb.type = 'button'; nb.onclick = function () { openTab(); }; cb.onclick = function () { root.remove(); document.body.style.overflow = ''; };
    bar.appendChild(pb); bar.appendChild(nb); bar.appendChild(cb); root.appendChild(bar);
    var p = el('div', 'paper'); p.appendChild(el('h1', '', o.title || 'Signed document'));
    if (o.parties) p.appendChild(el('div', 'sm', o.parties));
    p.appendChild(el('pre', '', o.body || ''));
    if (!o.plain) {
    p.appendChild(el('h2', '', 'Electronic signature'));
    if (sg.drawn && /^data:image\/png;base64,/.test(sg.drawn)) { var im = el('img', 'sigimg'); im.alt = 'Signature'; im.src = sg.drawn; p.appendChild(im); }
    p.appendChild(el('div', '', sg.name ? 'Signed by ' + sg.name : 'No signature on file'));
    var t = el('table'); function row(a, b, cls) { if (!b) return; var r = el('tr'); r.appendChild(el('td', '', a)); var d = el('td', cls || '', b); r.appendChild(d); t.appendChild(r); }
    row('Signed (server time)', when(o.signedAt)); row('Signer email', sg.email); row('Time zone', sg.tz); row('Signer device', sg.ua);
    row('Time on signer device', sg.clientTime);
    row('Disclosure agreed to', sg.consent ? 'Vyqil Electronic Signature Disclosure (' + sg.consent + ')' : '');
    row('Document fingerprint (SHA-256)', sg.docHash);
    if (o.match === true) row('Text check', 'The text shown here matches what was signed.', 'ok'); else if (o.match === false) row('Text check', 'WARNING: the text differs from what was signed.', 'bad');
    p.appendChild(t);
    p.appendChild(el('div', 'sm', 'Signed electronically through Vyqil. The signer agreed to the Vyqil Electronic Signature Disclosure (see /esign.html) and to use electronic records and signatures. The fingerprint is calculated from the exact signed text, so any later change can be detected.'));
    }
    root.appendChild(p); document.body.appendChild(root); document.body.style.overflow = 'hidden'; root.scrollTop = 0;
  }
  window.VQSigned = { show: show, print: function () { document.body.style.overflow = ''; window.print(); } };
})();
