/* Signed copy viewer: shows a signed document with the signature and the signing record, and prints or saves as PDF.
   VQSigned.show({ title, body, sig, signedAt, match, parties }) */
(function () {
  var BASE = (function () { try { var c = document.currentScript; return c && c.src ? c.src.replace(/[^\/]*$/, '') : ''; } catch (e) { return ''; } })() || (location.origin + '/shared/');
  function el(t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  function when(v) { try { var d = v && v.toDate ? v.toDate() : (v instanceof Date ? v : (v ? new Date(v) : null)); return d ? d.toLocaleString() : ''; } catch (e) { return ''; } }
  function css() {
    if (document.getElementById('vqscCss')) return; var s = document.createElement('style'); s.id = 'vqscCss';
    s.textContent = '#vqsc{position:fixed;inset:0;z-index:99999;background:#e9edf2;overflow:auto;padding:12px;padding-top:max(12px,env(safe-area-inset-top));padding-bottom:max(12px,env(safe-area-inset-bottom));font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111}' +
      '#vqsc .vqbar{max-width:820px;margin:0 auto 10px;display:flex;gap:8px;flex-wrap:wrap}' +
      '#vqsc .vqbar button{min-height:44px;padding:0 16px;border-radius:12px;border:1px solid #1f6fb8;background:#1f6fb8;color:#fff;font:700 .8rem system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase}' +
      '#vqsc .vqbar button.g{background:#fff;color:#1f6fb8}' +
      '#vqsc .paper{max-width:820px;margin:0 auto;background:#fff;border-radius:6px;padding:26px 24px;box-shadow:0 2px 12px rgba(0,0,0,.15)}' +
      '#vqsc h1{font-size:20px;margin:0 0 4px}#vqsc h2{font-size:15px;margin:22px 0 8px;border-top:2px solid #111;padding-top:12px}' +
      '#vqsc pre{white-space:pre-wrap;word-wrap:break-word;font:14px/1.55 Georgia,"Times New Roman",serif;margin:12px 0}' +
      '#vqsc .sigimg{max-width:300px;max-height:130px;border-bottom:1px solid #111;display:block;margin:6px 0}' +
      '#vqsc table{width:100%;border-collapse:collapse;font-size:13px}#vqsc td{padding:5px 6px;border-bottom:1px solid #ddd;vertical-align:top;word-break:break-all}#vqsc td:first-child{width:36%;color:#555;word-break:normal}' +
      '#vqsc .ok{color:#0a6b2c;font-weight:700}#vqsc .bad{color:#b00020;font-weight:700}#vqsc .sm{font-size:12px;color:#555}';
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
  /* Builds a real PDF file (no browser print needed), so it works the same on every phone. */
  function ascii(t) { return String(t == null ? '' : t).replace(/\r/g, '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/\t/g, '    ').replace(/[^\x20-\x7e\n\xa0-\xff]/g, '?'); }
  function loadPdfLib(cb, bad) {
    if (window.PDFLib) return cb();
    var sc = document.createElement('script'); sc.src = BASE + 'pdf-lib.min.js'; sc.onload = cb; sc.onerror = bad; document.head.appendChild(sc);
  }
  async function buildPdf(o) {
    var L = window.PDFLib, doc = await L.PDFDocument.create(), F = await doc.embedFont(L.StandardFonts.Helvetica), B = await doc.embedFont(L.StandardFonts.HelveticaBold);
    var W = 612, H = 792, M = 54, CW = W - 2 * M, page = doc.addPage([W, H]), y = H - M;
    function need(h) { if (y - h < M) { page = doc.addPage([W, H]); y = H - M; } }
    function wrap(text, font, size, width) {
      var out = [];
      ascii(text).split('\n').forEach(function (para) {
        if (!para.trim()) { out.push(''); return; }
        var line = '';
        para.split(' ').forEach(function (w) {
          while (font.widthOfTextAtSize(w, size) > width) { var k = w.length; while (k > 1 && font.widthOfTextAtSize(w.slice(0, k), size) > width) k--; if (line) { out.push(line); line = ''; } out.push(w.slice(0, k)); w = w.slice(k); }
          var t = line ? line + ' ' + w : w;
          if (font.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = w; } else line = t;
        });
        out.push(line);
      });
      return out;
    }
    function text(t, font, size, gap, x, width) {
      wrap(t, font, size, width || CW).forEach(function (ln) { need(size + gap); y -= size; if (ln) page.drawText(ln, { x: x || M, y: y, size: size, font: font, color: L.rgb(0.07, 0.07, 0.07) }); y -= gap; });
    }
    text(o.title || 'Document', B, 17, 5);
    if (o.parties) { text(o.parties, F, 9.5, 3); }
    y -= 8; text(o.body || '', F, 10.5, 3.5);
    if (!o.plain) {
      var sg = o.sig || {};
      need(40); y -= 10; page.drawLine({ start: { x: M, y: y }, end: { x: W - M, y: y }, thickness: 1.5, color: L.rgb(0.07, 0.07, 0.07) }); y -= 6;
      text('Electronic signature', B, 12, 6);
      if (sg.drawn && /^data:image\/png;base64,/.test(sg.drawn)) {
        try { var img = await doc.embedPng(sg.drawn), d = img.scale(1), sc = Math.min(200 / d.width, 80 / d.height, 1), w = d.width * sc, h = d.height * sc; need(h + 8); page.drawImage(img, { x: M, y: y - h, width: w, height: h }); y -= h + 4; page.drawLine({ start: { x: M, y: y }, end: { x: M + 210, y: y }, thickness: .8, color: L.rgb(0.07, 0.07, 0.07) }); y -= 6; } catch (e) { /* signature picture is optional */ }
      }
      text(sg.name ? 'Signed by ' + sg.name : 'No signature on file', F, 10.5, 6);
      var rows = [['Signed (server time)', when(o.signedAt)], ['Signer email', sg.email], ['Time zone', sg.tz], ['Signer device', sg.ua], ['Time on signer device', sg.clientTime], ['Disclosure agreed to', sg.consent ? 'Vyqil Electronic Signature Disclosure (' + sg.consent + ')' : ''], ['Document fingerprint (SHA-256)', sg.docHash]];
      if (o.match === true) rows.push(['Text check', 'The text shown here matches what was signed.']); else if (o.match === false) rows.push(['Text check', 'WARNING: the text differs from what was signed.']);
      rows.forEach(function (r) { if (!r[1]) return; var a = wrap(r[0], F, 8.5, 150), b = wrap(r[1], F, 8.5, CW - 160), n = Math.max(a.length, b.length); need(n * 11.5 + 4); var y0 = y; a.forEach(function (ln, i) { page.drawText(ln, { x: M, y: y0 - 8.5 - i * 11.5, size: 8.5, font: F, color: L.rgb(.35, .35, .35) }); }); b.forEach(function (ln, i) { page.drawText(ln, { x: M + 160, y: y0 - 8.5 - i * 11.5, size: 8.5, font: F, color: L.rgb(.07, .07, .07) }); }); y = y0 - n * 11.5 - 4; });
      y -= 6; text('Signed electronically through Vyqil. The signer agreed to the Vyqil Electronic Signature Disclosure (see /esign.html) and to use electronic records and signatures. The fingerprint is calculated from the exact signed text, so any later change can be detected.', F, 8.5, 3);
    }
    return doc.save();
  }
  var IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // A bar at the bottom of the screen. The link in it is its own tap, which every phone accepts as a download.
  function notice(msg, file, name, blob) {
    var old = document.getElementById('vqpdfbar'); if (old) old.remove();
    var b = document.createElement('div'); b.id = 'vqpdfbar';
    b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#0b1f33;color:#fff;border-top:2px solid #00e5ff;padding:12px 14px;font:15px/1.4 system-ui,Arial,sans-serif;display:flex;gap:10px;align-items:center;flex-wrap:wrap';
    var t = document.createElement('span'); t.textContent = msg; t.style.flex = '1 1 160px'; b.appendChild(t);
    if (file) {
      var a = document.createElement('a'); a.href = file; a.download = name; a.textContent = 'Save ' + name; a.style.cssText = 'background:#00e5ff;color:#001018;padding:9px 14px;border-radius:8px;font-weight:700;text-decoration:none';
      b.appendChild(a);
      try { if (blob && navigator.canShare && navigator.share) { var f = new File([blob], name, { type: 'application/pdf' }); if (navigator.canShare({ files: [f] })) { var sh = document.createElement('button'); sh.type = 'button'; sh.textContent = 'Share'; sh.style.cssText = 'background:transparent;color:#fff;border:1px solid #fff;padding:9px 14px;border-radius:8px'; sh.onclick = function () { navigator.share({ files: [f], title: name }).catch(function () { /* cancelled */ }); }; b.appendChild(sh); } } } catch (e) { /* optional */ }
    }
    var x = document.createElement('button'); x.type = 'button'; x.textContent = 'Close'; x.style.cssText = 'background:transparent;color:#fff;border:1px solid #888;padding:9px 14px;border-radius:8px'; x.onclick = function () { b.remove(); }; b.appendChild(x);
    document.body.appendChild(b);
  }
  /* Phones: the system print window ("Save as PDF") is the one save that works in every phone browser and app view.
     The paper is placed in the normal page flow (not a fixed overlay) so every page prints. */
  var MOBILE = /Android|iP(hone|ad|od)|Mobile|;\s*wv\)/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || (navigator.maxTouchPoints > 0 && !!window.matchMedia && matchMedia('(pointer:coarse)').matches);
  function printFlow(o) {
    if (!document.getElementById('vqprintCss')) {
      var st = document.createElement('style'); st.id = 'vqprintCss';
      st.textContent = 'html.vqpm body>*:not(#vqprint){display:none!important}html.vqpm,html.vqpm body{background:#fff!important;height:auto!important;overflow:visible!important}' +
        '#vqprint{display:block;background:#fff;color:#111;padding:14px 16px;padding-top:max(14px,env(safe-area-inset-top));font:15px/1.5 system-ui,Arial,sans-serif}#vqprint .paper{max-width:820px;margin:0 auto}' +
        '#vqprint .nb{max-width:820px;margin:0 auto 12px;display:flex;gap:8px;flex-wrap:wrap}#vqprint .nb button{min-height:44px;padding:0 16px;border-radius:12px;border:1px solid #1f6fb8;background:#1f6fb8;color:#fff;font:700 .8rem system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase}#vqprint .nb button.g{background:#fff;color:#1f6fb8}' +
        '#vqprint h1{font-size:20px;margin:0 0 4px}#vqprint h2{font-size:15px;margin:22px 0 8px;border-top:2px solid #111;padding-top:12px}#vqprint pre{white-space:pre-wrap;word-wrap:break-word;font:14px/1.55 Georgia,"Times New Roman",serif;margin:12px 0}' +
        '#vqprint .sigimg{max-width:300px;max-height:130px;border-bottom:1px solid #111;display:block;margin:6px 0}#vqprint table{width:100%;border-collapse:collapse;font-size:13px}#vqprint td{padding:5px 6px;border-bottom:1px solid #ddd;vertical-align:top;word-break:break-all}#vqprint td:first-child{width:36%;color:#555;word-break:normal}' +
        '#vqprint .ok{color:#0a6b2c;font-weight:700}#vqprint .bad{color:#b00020;font-weight:700}#vqprint .sm{font-size:12px;color:#555}@media print{#vqprint .nb,#vqprint div.nb{display:none!important}#vqprint{padding:0}}';
      document.head.appendChild(st);
    }
    var old = document.getElementById('vqprint'); if (old) old.remove();
    var root = el('div'); root.id = 'vqprint';
    var nb = el('div', 'nb'), pr = el('button', '', 'Download PDF'), bk = el('button', 'g', 'Back'); pr.type = bk.type = 'button';
    function again() { try { window.print(); } catch (e) { /* ignore */ } }
    pr.onclick = again; bk.onclick = function () { root.remove(); document.documentElement.classList.remove('vqpm'); var v2 = document.getElementById('vqsc'); if (v2) v2.style.display = ''; };
    nb.appendChild(pr); nb.appendChild(bk); root.appendChild(nb);
    var hint = el('div', '', 'The save window should open. If it does not, tap Download PDF again, or open your phone browser\u2019s menu and choose Print.'); hint.className = 'nb'; hint.style.cssText = 'font-size:12px;color:#555;display:block'; root.appendChild(hint);
    root.appendChild(buildPaper(o));
    var v = document.getElementById('vqsc'); if (v) v.style.display = 'none';
    document.body.style.overflow = ''; document.body.appendChild(root); document.documentElement.classList.add('vqpm'); window.scrollTo(0, 0);
    setTimeout(again, 350);
  }
  /* Phones and app views: no single save method works everywhere, so offer every route that exists and say which one ran. */
  function mobileSheet(o) {
    var old = document.getElementById('vqpdfbar'); if (old) old.remove();
    var b = document.createElement('div'); b.id = 'vqpdfbar';
    b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#0b1f33;color:#fff;border-top:2px solid #00e5ff;padding:14px;font:15px/1.4 system-ui,Arial,sans-serif;max-height:70vh;overflow:auto';
    var msg = document.createElement('div'); msg.textContent = 'Save "' + (o.title || 'this document') + '": choose one way.'; msg.style.marginBottom = '10px'; b.appendChild(msg);
    var st = document.createElement('div'); st.style.cssText = 'font-size:.85rem;opacity:.85;margin-top:8px;min-height:1.2em'; 
    function btn(label, fn) { var x = document.createElement('button'); x.type = 'button'; x.textContent = label; x.style.cssText = 'display:block;width:100%;margin:6px 0;background:#00e5ff;color:#001018;min-height:44px;padding:0 16px;border-radius:12px;font:700 .8rem system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;border:1px solid #00e5ff'; x.onclick = function () { try { fn(x); } catch (e) { st.textContent = 'That did not work: ' + (e && e.message || e); } }; b.appendChild(x); return x; }
    btn('1. Print or Save as PDF', function () { b.remove(); printFlow(o); });
    if (navigator.share) btn('2. Share the PDF (Drive, Files, WhatsApp...)', function (x) {
      x.disabled = true; st.textContent = 'Making the PDF...';
      loadPdfLib(function () { buildPdf(o).then(function (bytes) {
        var name = (ascii(o.title || 'document').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'document') + '.pdf', f = null;
        try { f = new File([bytes], name, { type: 'application/pdf' }); } catch (e) { f = null; }
        x.disabled = false;
        if (f && navigator.canShare && navigator.canShare({ files: [f] })) navigator.share({ files: [f], title: o.title || 'Document' }).then(function () { st.textContent = 'Shared.'; }, function (e) { st.textContent = 'Sharing was cancelled or blocked: ' + (e && e.name || e); });
        else navigator.share({ title: o.title || 'Document', text: String(o.body || '').slice(0, 6000) }).then(function () { st.textContent = 'Shared as text (this app cannot share PDF files).'; }, function (e) { st.textContent = 'Sharing is blocked in this app: ' + (e && e.name || e); });
      }, function (e) { x.disabled = false; st.textContent = 'Could not make the PDF: ' + (e && e.message || e); }); }, function () { x.disabled = false; st.textContent = 'PDF tool did not load (is shared/pdf-lib.min.js uploaded?).'; });
    });
    btn('Copy the text', function () {
      var t = (o.title || '') + '\n\n' + (o.body || ''), ok = false;
      function fb() { var ta = document.createElement('textarea'); ta.value = t; ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0'; document.body.appendChild(ta); ta.focus(); ta.select(); try { ok = document.execCommand('copy'); } catch (e) { ok = false; } ta.remove(); st.textContent = ok ? 'Copied. Paste it into a note or email.' : 'Could not copy in this app.'; }
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(function () { st.textContent = 'Copied. Paste it into a note or email.'; }, fb); else fb();
    });
    var a = document.createElement('a'); a.href = location.href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Open this page in your phone\u2019s browser'; a.style.cssText = 'display:block;margin:10px 0 4px;color:#00e5ff;text-decoration:underline'; b.appendChild(a);
    b.appendChild(st);
    var x = document.createElement('button'); x.type = 'button'; x.textContent = 'Close'; x.style.cssText = 'margin-top:8px;background:transparent;color:#fff;border:1px solid #888;padding:9px 14px;border-radius:8px'; x.onclick = function () { b.remove(); }; b.appendChild(x);
    document.body.appendChild(b);
  }
  function downloadPdf(o, btn) {
    if (MOBILE) { mobileSheet(o); return; }
    var label = btn ? btn.textContent : ''; if (btn) { btn.disabled = true; btn.textContent = 'Making PDF...'; }
    function done() { if (btn) { btn.disabled = false; btn.textContent = label; } }
    function fail(m) { done(); notice(m); }
    loadPdfLib(function () {
      buildPdf(o).then(function (bytes) {
        var blob = new Blob([bytes], { type: 'application/pdf' }), name = (ascii(o.title || 'document').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'document') + '.pdf';
        var u = URL.createObjectURL(blob);
        if (!IOS) { try { var a = document.createElement('a'); a.href = u; a.download = name; a.style.display = 'none'; document.body.appendChild(a); a.click(); setTimeout(function () { try { a.remove(); } catch (e) { /* ignore */ } }, 1500); } catch (e) { /* the bar below still works */ } }
        notice(IOS ? 'Your PDF is ready. Tap Save to keep it on your phone.' : 'Your PDF was downloaded. Not there? Tap Save.', u, name, blob);
        done();
      }, function (e) { fail('Could not make the PDF: ' + (e && e.message ? e.message : e)); });
    }, function () { fail('Could not load the PDF tool. Make sure shared/pdf-lib.min.js is uploaded, then try again.'); });
  }
  /* One identical Download PDF button everywhere: pass any button (or null to get a new one) and a function that returns { title, body, sig, signedAt, plain }. */
  function attach(btn, getOpts) {
    if (!document.getElementById('vqpdfcss')) { var st = document.createElement('style'); st.id = 'vqpdfcss'; st.textContent = '.vq-pdf{min-height:34px!important;padding:6px 16px!important;font-size:.85rem!important;width:auto!important;display:inline-block;margin:4px 8px 4px 0}'; document.head.appendChild(st); }
    btn = btn || document.createElement('button'); btn.type = 'button'; btn.className = 'btn ghost sm vq-pdf'; btn.textContent = 'Download PDF';
    btn.onclick = function () { downloadPdf(getOpts(), btn); };
    return btn;
  }
  /* Fallback: the same paper as its own page in a new tab, where the browser's own Print / Share > Save as PDF always works. */
  function openTab() {
    var paper = document.querySelector('#vqsc .paper'); if (!paper) return;
    var html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + (paper.querySelector('h1') ? paper.querySelector('h1').textContent.replace(/[<>&]/g, '') : 'Document') + '</title><style>' + PCSS + '</style></head><body>' + paper.innerHTML + '</body></html>';
    try { var u = URL.createObjectURL(new Blob([html], { type: 'text/html' })); var w = window.open(u, '_blank'); if (!w) location.href = u; } catch (e) { /* ignore */ }
  }
  function buildPaper(o) {
    var sg = o.sig || {}, p = el('div', 'paper'); p.appendChild(el('h1', '', o.title || 'Signed document'));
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
    return p;
  }
  function show(o) {
    o = o || {}; css(); var old = document.getElementById('vqsc'); if (old) old.remove();
    var root = el('div'); root.id = 'vqsc';
    var bar = el('div', 'vqbar'), db = el('button', '', 'Download PDF'), cb = el('button', 'g', 'Close'); cb.type = db.type = 'button';
    db.onclick = function () { downloadPdf(o, db); }; cb.onclick = function () { root.remove(); document.body.style.overflow = ''; };
    bar.appendChild(db); bar.appendChild(cb); root.appendChild(bar);
    var p = buildPaper(o);
    root.appendChild(p); document.body.appendChild(root); document.body.style.overflow = 'hidden'; root.scrollTop = 0;
  }
  window.VQSigned = { show: show, print: function () { document.body.style.overflow = ''; window.print(); }, pdf: downloadPdf, attach: attach };
})();
