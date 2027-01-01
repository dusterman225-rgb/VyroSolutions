// AI Team for Restaurant, Takeout, Food Truck and Retail: the same assistant as the other Vyqil apps (executive-team roles, tables, charts,
// token meter, new-conversation buttons, voice, talk back, Stop), working on this app's own records through the vyqil-assistant worker.
// Each app's assistant.html loads this and calls VyroAIT.mount(ctx, { app, col, name, tips }).
(function () {
  'use strict';
  var SETTINGS = { price: '$7/month' };
  var $ = function (id) { return document.getElementById(id); };
  function el(t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  function nf(n) { return Math.round(+n || 0).toLocaleString('en-US'); }
  function today() { return new Date().toISOString().slice(0, 10); }
  function clock() { return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
    function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
    function inline(t) { return esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>'); }
    function fmtN(n, u) { var a = Math.abs(n), t = a >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : a >= 1e4 ? Math.round(n / 1e3) + 'k' : a >= 100 ? String(Math.round(n)) : String(Math.round(n * 100) / 100); return (u === '$' ? '$' : '') + t + (u && u !== '$' ? ' ' + String(u).slice(0, 6) : ''); }
    function chartSvg(c) { // a small bar or line chart drawn from the AI's chart block; anything that does not look right is skipped
      try {
        var L = (c.labels || []).slice(0, 12).map(function (x) { return String(x).slice(0, 9); }), V = (c.values || []).slice(0, 12).map(Number);
        if (L.length < 2 || L.length !== V.length || V.some(function (x) { return !isFinite(x); })) return '';
        var W = 320, H = 190, pl = 8, pr = 8, pt = 22, pb = 34, n = V.length, mx = Math.max.apply(null, V.concat([0])), mn = Math.min.apply(null, V.concat([0])), rg = (mx - mn) || 1, u = String(c.unit || '').slice(0, 6);
        var X = function (i) { return pl + (W - pl - pr) * (i + 0.5) / n; }, Y = function (v) { return pt + (H - pt - pb) * (1 - (v - mn) / rg); }, z = Y(0), o = '';
        o += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + z + '" y2="' + z + '" stroke="currentColor" opacity=".25"/>';
        if (c.type === 'line') {
          o += '<polyline fill="none" stroke="var(--blue,#2b7bd8)" stroke-width="2.5" stroke-linejoin="round" points="' + V.map(function (v, i) { return X(i).toFixed(1) + ',' + Y(v).toFixed(1); }).join(' ') + '"/>';
          V.forEach(function (v, i) { o += '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(v).toFixed(1) + '" r="3.5" fill="var(--blue,#2b7bd8)"/>'; });
        } else {
          var bw = Math.min(34, (W - pl - pr) / n * 0.62);
          V.forEach(function (v, i) { var y = Y(v), h = Math.max(1, Math.abs(z - y)); o += '<rect x="' + (X(i) - bw / 2).toFixed(1) + '" y="' + Math.min(y, z).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3" fill="var(--blue,#2b7bd8)"/>'; });
        }
        V.forEach(function (v, i) { o += '<text x="' + X(i).toFixed(1) + '" y="' + (Y(v) - 6).toFixed(1) + '" text-anchor="middle" font-size="9.5" fill="currentColor">' + esc(fmtN(v, u)) + '</text>'; });
        L.forEach(function (l, i) { o += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 14) + '" text-anchor="middle" font-size="9.5" fill="currentColor" opacity=".75">' + esc(l) + '</text>'; });
        return '<figure class="chartbox">' + (c.title ? '<figcaption>' + esc(String(c.title).slice(0, 80)) + '</figcaption>' : '') + '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(String(c.title || 'chart').slice(0, 80)) + '">' + o + '</svg></figure>';
      } catch (e) { return ''; }
    }
    function mdHtml(md) { // small safe markdown to HTML: headings, bullets, numbers, tables, bold, charts
      var lines = String(md).split('\n'), out = [], i = 0, list = null;
      function close() { if (list) { out.push('</' + list + '>'); list = null; } }
      function cells(l) { return l.trim().replace(/^\||\|$/g, '').split('|'); }
      while (i < lines.length) {
        var l = lines[i], m;
        if (/^\s*```chart\s*$/.test(l)) { var jb = []; i++; while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { jb.push(lines[i]); i++; } i++; close(); try { out.push(chartSvg(JSON.parse(jb.join('\n')))); } catch (e) { } continue; }
        if (/^\s*```/.test(l)) { i++; continue; }
        if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
          close(); var h = '<table><tr>' + cells(l).map(function (c) { return '<th>' + inline(c.trim()) + '</th>'; }).join('') + '</tr>'; i += 2;
          while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { h += '<tr>' + cells(lines[i]).map(function (c) { return '<td>' + inline(c.trim()) + '</td>'; }).join('') + '</tr>'; i++; }
          out.push('<div class="tscroll">' + h + '</table></div>'); continue;
        }
        if ((m = /^(#{1,3})\s+(.*)$/.exec(l))) { close(); out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>'); }
        else if ((m = /^\s*[-*•]\s+(.*)$/.exec(l))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push('<li>' + inline(m[1]) + '</li>'); }
        else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(l))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push('<li>' + inline(m[1]) + '</li>'); }
        else if (!l.trim()) close();
        else { close(); out.push('<p>' + inline(l) + '</p>'); }
        i++;
      }
      close(); return out.join('\n');
    }
  var st2 = document.createElement('style'); st2.textContent =
    '.b{max-width:100%}' + '.asttabs{display:flex;gap:6px;margin:8px 0 12px;overflow-x:auto}.asttabs button{flex:1;white-space:nowrap;border:1px solid var(--line,#2f4a68);background:transparent;color:inherit;border-radius:999px;padding:9px 14px;font-size:.86rem}.asttabs button.on{background:var(--blue,#2b7bd8);border-color:transparent;color:#fff}' +
      '.tscroll{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:8px 0}.tscroll table{border-collapse:collapse;min-width:100%;font-size:.86rem}.tscroll th,.tscroll td{padding:7px 10px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line,#2a3442);min-width:84px}.tscroll th{font-size:.74rem;text-transform:uppercase;letter-spacing:.03em;white-space:nowrap;opacity:.85}.chartbox{margin:10px 0;color:inherit}.chartbox figcaption{font-size:.8rem;font-weight:700;margin-bottom:4px}.chartbox svg{width:100%;max-width:420px;height:auto;display:block}' +
      '.asst .b.bot h1,.asst .b.bot h2,.asst .b.bot h3{font-size:1rem;margin:12px 0 4px}.asst .b.bot p{margin:6px 0}.asst .b.bot ul,.asst .b.bot ol{margin:6px 0 6px 18px;padding:0}.asst .b.bot{white-space:normal}' +
      '.roles{display:flex;gap:6px;overflow-x:auto;margin:4px 0}.roles button{white-space:nowrap;border:1px solid var(--line,#2f4a68);background:transparent;color:inherit;border-radius:999px;padding:7px 13px;font-size:.82rem}.roles button.on{background:var(--blue,#2b7bd8);border-color:transparent;color:#fff}' +
      '.astmeter .mbar{height:6px;border-radius:999px;background:rgba(127,127,127,.25);overflow:hidden;margin:5px 0}.astmeter .mbar i{display:block;height:100%;background:var(--blue,#2b7bd8)}.astmeter.low .mbar i{background:#e5484d}' +
      '.astvoice{position:fixed;inset:0;z-index:300;background:rgba(5,7,10,.94);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center}.astvoice .live{min-height:3.2em;max-width:520px;font-size:1.05rem}.astvoice button{border:0;border-radius:999px;padding:12px 30px;font-weight:700}' +
      '.astmeter{font-size:.76rem;opacity:.8;text-align:center;margin:2px 0 6px}.astchoice{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;align-items:center}' +
      '.doc{background:#fff;color:#1a1f29;border-radius:12px;padding:16px 18px;line-height:1.55;font-size:.95rem;max-height:62vh;overflow:auto}.doc h1{font-size:1.25rem;margin:0 0 10px}.doc h2{font-size:1.05rem;margin:16px 0 6px;color:#1b4f8f}.doc h3{font-size:.98rem;margin:12px 0 4px}.doc p{margin:6px 0}.doc ul,.doc ol{margin:6px 0 6px 20px;padding:0}.doc table{border-collapse:collapse;width:100%;margin:8px 0;font-size:.86rem}.doc th,.doc td{border:1px solid #cdd6e3;padding:5px 7px;text-align:left}.doc th{background:#eef3fa}' +
      '.astrow{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line,#1c2530)}.astrow .m{min-width:0}.astrow .m b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.astrow .m span{font-size:.76rem;opacity:.65}' +
      '.astnote{display:flex;gap:8px;align-items:flex-start;padding:7px 0;border-bottom:1px solid var(--line,#1c2530);font-size:.9rem}.astnote span{flex:1}.astnote button{background:none;border:0;color:inherit;opacity:.6;font-size:1.1rem}' + ';' +
    '.bub.md{white-space:normal}.bub.md h1,.bub.md h2,.bub.md h3{font-size:1rem;margin:12px 0 4px}.bub.md p{margin:6px 0}.bub.md ul,.bub.md ol{margin:6px 0 6px 18px;padding:0}' +
    '.aitbar{flex:0 0 auto;padding:6px 14px;border-bottom:1px solid #1c2530;background:#0a0f16}.aitbar .astmeter{margin:6px 0 2px}.aitnew{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;padding:4px 12px}' +
    '.aitnew button,.aitplan button{border:1px solid #2f4a68;background:transparent;color:#cfe6ff;border-radius:999px;padding:7px 13px;font-size:.8rem}.aitplan{padding:16px;text-align:center}.aitplan .btn,.aitplan button.go{background:#2b7bd8;color:#fff;border:0;padding:11px 20px;font-size:.95rem}';
  document.head.appendChild(st2);

  window.VyroAIT = { mount: function (ctx, o) {
    var NAME = o.name || 'Vyqil Assistant', biz = (ctx.biz && ctx.biz.name) || 'your business', bizId = ctx.bizId || (ctx.bizRef && ctx.bizRef.id) || '', APP = o.app, COL = o.col;
    $('hName').textContent = 'AI Team'; $('hSub').textContent = 'AI team for ' + biz; $('hAv').firstChild.nodeValue = 'AI';
    var byo = document.querySelector('details.byo'); if (byo) byo.remove();
    function base() { return String(window.VYQIL_ASSISTANT_URL || 'https://vyqil-assistant.dusterman225.workers.dev').replace(/\/$/, ''); }
    var HK = 'vq_asst_' + APP + '_' + bizId, MK = 'vq_ast_mode', TK = 'vq_ast_talk';
    var hist = [], mode = 'team', busy = false, ready = false, credits = null, ctl = null;
    try { hist = JSON.parse(localStorage.getItem(HK) || '[]'); mode = localStorage.getItem(MK) || 'team'; } catch (e) { hist = []; }
    function saveH() { try { localStorage.setItem(HK, JSON.stringify(hist.slice(-30))); } catch (e) { /* optional */ } }
    function api(path, body, sig) {
      var u = vyro.auth.currentUser; if (!u) return Promise.reject({ friendly: 'Please sign in again.' });
      return u.getIdToken().then(function (tok) {
        return fetch(base() + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify(body), signal: sig }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (j) {
            if (!r.ok) {
              var fr = '', det = j.detail || j.error || ('status ' + r.status);
              if (r.status === 402) { fr = 'The AI Assistant is included with your ' + SETTINGS.price + ' app subscription. Subscribe to turn it on.'; det = ''; }
              else if (r.status === 429 && (j.error === 'credits' || j.error === 'limit')) { fr = 'You have used all of this month\'s tokens' + (j.credits && j.credits.renews ? ' (your allowance starts fresh ' + j.credits.renews + ')' : '') + '. Tap Add tokens to keep going.'; det = ''; }
              else if (r.status === 401 && j.error === '2fa-required') { fr = 'Please enter your two-step code again.'; det = ''; }
              else if (r.status === 401 || r.status === 403) { fr = 'I could not open your records. Please sign out and back in, then try again.'; }
              throw { friendly: fr, detail: det };
            }
            if (j && j.credits) { credits = j.credits; paintMeter(); }
            return j;
          });
        }, function (e) { if (e && e.name === 'AbortError') throw { aborted: true }; throw { friendly: '', detail: 'could not reach the assistant. Check your connection.' }; });
      });
    }
    function errText(e) { return ((e && e.friendly) || 'Sorry, I could not finish that. Please try again in a minute.') + (e && e.detail ? '\n\n[Reason: ' + e.detail + ']' : ''); }

    // ---- top bar: whole team / CEO / COO / CFO ... and the token meter ----
    var bar = el('div', 'aitbar'), roles = el('div', 'roles'), meter = el('div', 'astmeter'); bar.appendChild(roles); bar.appendChild(meter);
    document.body.insertBefore(bar, $('log'));
    var ROLES = [['team', 'Whole team'], ['ceo', 'CEO'], ['coo', 'COO'], ['cfo', 'CFO'], ['cmo', 'Marketing'], ['sales', 'Sales'], ['hr', 'HR']];
    ROLES.forEach(function (r) { var b = el('button', r[0] === mode ? 'on' : '', r[1]); b.type = 'button'; b.onclick = function () { mode = r[0]; try { localStorage.setItem(MK, mode); } catch (e) { /* optional */ } [].forEach.call(roles.children, function (x, i) { x.className = ROLES[i][0] === mode ? 'on' : ''; }); }; roles.appendChild(b); });
    function paintMeter() {
      var c = credits; if (!c || c.unit !== 'tokens') { meter.style.display = 'none'; return; } meter.style.display = '';
      var pct = Math.min(100, Math.round((c.used || 0) / Math.max(1, c.total) * 100)); meter.textContent = ''; meter.className = 'astmeter' + (pct >= 90 ? ' low' : '');
      meter.appendChild(el('div', '', nf(c.used) + ' tokens used / ' + nf(c.total) + ' total' + (c.topup > 0 ? ' (includes ' + nf(c.topup) + ' bought)' : '') + '  \u00b7  starts fresh ' + c.renews));
      var bb = el('div', 'mbar'), fill = el('i'); fill.style.width = pct + '%'; bb.appendChild(fill); meter.appendChild(bb);
      meter.appendChild(el('div', '', 'Unused tokens do not roll over to the next month.'));
      var a = el('a', '', 'Add tokens'); a.href = '#'; a.onclick = function (e) { e.preventDefault(); addTokens(); }; meter.appendChild(a);
    }
    meter.style.display = 'none';
    function pay(kind) {
      var u = vyro.auth.currentUser; var tk = $('err'); tk.textContent = 'Opening PayPal...';
      api(kind === 'top1' || kind === 'top5' ? '/pp/topup' : '/pp/subscribe', { app: APP, appName: NAME, bizId: bizId, kind: kind === 'plan' ? 'assistant' : kind, pack: kind, email: (u && u.email) || '', returnUrl: location.href.split('#')[0] })
        .then(function (d) { if (d && d.url) location.href = d.url; else tk.textContent = 'Could not open checkout. Please try again.'; }, function (e) { tk.textContent = (e && (e.detail || e.friendly)) || 'Could not open checkout. Please try again.'; });
    }
    function addTokens() {
      var ok = confirm('Add 1,000,000 tokens for $1? (Cancel for 5,000,000 tokens for $5.) Unused tokens do not roll over to the next month.'); pay(ok ? 'top1' : 'top5');
    }

    // ---- chat bubbles ----
    function bubble(who, text) {
      var row = vyro.el('div', 'row2 ' + who); if (who === 'bot') row.appendChild(vyro.el('div', 'avatar', 'AI'));
      var b = vyro.el('div', 'bub'); if (who === 'bot') { b.className = 'bub md'; b.innerHTML = mdHtml(text); } else b.appendChild(document.createTextNode(text));
      var ts = vyro.el('span', 'ts', clock()); b.appendChild(ts); row.appendChild(b); $('log').appendChild(row); $('log').scrollTop = $('log').scrollHeight; return { row: row, bub: b, ts: ts };
    }
    function typing() {
      var row = vyro.el('div', 'row2 bot typing'); row.appendChild(vyro.el('div', 'avatar', 'AI'));
      var b = vyro.el('div', 'bub'); b.appendChild(vyro.el('span')); b.appendChild(vyro.el('span')); b.appendChild(vyro.el('span')); row.appendChild(b); $('log').appendChild(row); $('log').scrollTop = $('log').scrollHeight; return { row: row, bub: b };
    }
    function lock(on, why) { $('q').disabled = on; $('send').disabled = on; $('q').placeholder = on ? (why || 'Not available yet') : 'Ask anything about your business...'; }

    // ---- talk back (the phone's own voice) ----
    var TTS = ('speechSynthesis' in window) && typeof SpeechSynthesisUtterance !== 'undefined';
    function talkOn() { try { return localStorage.getItem(TK) === '1'; } catch (e) { return false; } }
    function speak(t) {
      if (!TTS || !talkOn()) return; try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
      var plain = String(t).split('\n').filter(function (l) { return l.trim() && !/^\s*\||^\s*```/.test(l); }).map(function (l) { return l.replace(/^\s*#{1,4}\s+|^\s*[-*]\s+/, '').replace(/[*_`]/g, '').trim(); }), out = '', i = 0;
      while (i < plain.length && out.length + plain[i].length < 450) { out += (out ? ' ' : '') + plain[i] + (/[.!?:]$/.test(plain[i]) ? '' : '.'); i++; }
      if (i < plain.length || /\n\s*\|/.test(t)) out += ' The full answer is on your screen.';
      try { var u = new SpeechSynthesisUtterance(out || 'Done.'); u.lang = navigator.language || 'en-US'; window.speechSynthesis.speak(u); } catch (e) { /* optional */ }
    }
    if (TTS && document.querySelector('.chat-head')) {
      var sp = el('button', '', ''); sp.type = 'button'; sp.style.cssText = 'margin-left:auto;border:1px solid #2f4a68;background:transparent;color:#cfe6ff;border-radius:999px;padding:7px 11px;font-size:.78rem;cursor:pointer';
      var paintSp = function () { sp.textContent = talkOn() ? 'Talk back: on' : 'Talk back: off'; };
      sp.onclick = function () { try { if (talkOn()) { localStorage.removeItem(TK); window.speechSynthesis.cancel(); } else localStorage.setItem(TK, '1'); } catch (e) { /* ignore */ } paintSp(); }; paintSp(); document.querySelector('.chat-head').appendChild(sp);
    }
    (function micWait(n) { var s = $('send'), q = $('q'); if (!s || !q || $('chatMic')) return; if (window.vvoice && window.vvoice.micButton) { var m = window.vvoice.micButton(q); m.id = 'chatMic'; s.parentNode.insertBefore(m, s); } else if (n < 25) setTimeout(function () { micWait(n + 1); }, 300); })(0);

    // ---- save / discard and start a new conversation ----
    var nrow = el('div', 'aitnew'); $('log').parentNode.insertBefore(nrow, $('chips'));
    function paintNew() {
      nrow.textContent = ''; if (hist.length < 2) return;
      var sn = el('button', '', 'Save & start new conversation'); sn.type = 'button';
      sn.onclick = function () {
        var tx = hist.map(function (m) { return (m.role === 'user' ? 'You: ' : 'Assistant: ') + m.content; }).join('\n\n'), name = 'ai-chat-' + today() + '.txt';
        try { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([tx], { type: 'text/plain' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { /* the copy below still works */ }
        try { navigator.clipboard.writeText(tx); } catch (e) { /* optional */ }
        fresh();
      };
      var dn = el('button', '', 'Discard & start new conversation'); dn.type = 'button'; dn.onclick = function () { if (confirm('Discard this conversation? It cannot be brought back.')) fresh(); };
      nrow.appendChild(sn); nrow.appendChild(dn);
    }
    function fresh() { hist = []; saveH(); $('log').textContent = ''; $('chips').textContent = ''; $('chips').style.display = ''; paintNew(); greet(); }
    function greet() {
      bubble('bot', 'Hi, I am your AI team for ' + biz + '. I can see your orders, menu or products, supplies, shifts and closes. Pick CEO, COO, CFO, Marketing, Sales or HR above, or ask the whole team. I can read everything, but I cannot change anything.');
      (o.tips || []).forEach(function (t) { var x = vyro.el('button', '', t.label || t); x.type = 'button'; x.addEventListener('click', function () { $('q').value = t.text || t; go(); }); $('chips').appendChild(x); });
    }

    // ---- starting up: plan check, notice, history ----
    function planCard(why, trial) {
      var c = el('div', 'aitplan'); c.appendChild(el('h3', '', 'Vyqil AI Assistant')); c.appendChild(el('div', '', 'Included with your ' + SETTINGS.price + ' subscription')); c.style.fontSize = '1.1rem';
      c.appendChild(el('p', '', why)); c.appendChild(el('p', '', '2,000,000 tokens every month. $1 buys 1,000,000 more. Unused tokens do not roll over.'));
      if (!trial) { var b = el('button', 'go', 'Subscribe to the app'); b.type = 'button'; b.onclick = function () { location.href = 'index.html'; }; c.appendChild(b); } $('log').appendChild(c);
    }
    lock(true, 'Checking your plan...');
    $('hSub').textContent = 'Checking your plan...';
    api('/status', { app: APP, bizId: bizId, today: today() }).then(function (st) {
      $('hSub').textContent = 'AI team for ' + biz + ' \u00b7 Online';
      var paid = /[?&]paid=1/.test(location.search);
      if (!st.ok && paid && (window.__aitRetry = (window.__aitRetry || 0) + 1) <= 6) { bubble('bot', 'Thank you! Activating your plan... this takes a few seconds.'); setTimeout(function () { location.reload(); }, 3500); return; }
      if (!st.ok) { if (st.why === 'trial') { planCard('The AI Assistant is included with your $7/month subscription. It is off during your 30-day free trial' + (st.daysLeft ? ' (' + st.daysLeft + ' day' + (st.daysLeft === 1 ? '' : 's') + ' left)' : '') + ' and switches on by itself when the trial ends.', true); lock(true, 'Switches on when your trial ends'); return; } planCard('The AI Assistant is included with the $7/month app subscription. Subscribe to the app to turn it on.'); lock(true, 'Subscribe to the app to start'); return; }
      credits = st.credits || null; paintMeter();
      try { document.dispatchEvent(new Event('vyro-assistant-on')); } catch (ev) { }
      afterPlan();
    }, function (e) { $('hSub').textContent = 'Offline'; $('err').textContent = errText(e); });
    function afterPlan() {
      VyroConsent.has('assistant').then(function (has) {
        if (has) { begin(); return; }
        VyroConsent.show('assistant', $('log'), { bizId: bizId, name: vyro.who ? vyro.who(ctx) : '' }, function (res) {
          if (res && res.error) { $('err').textContent = 'Your acceptance could not be saved (' + (res.error || 'no account record') + '). Publish the latest firestore.rules in Firebase, reload this page and accept again.'; return; }
          begin();
        });
      });
    }
    function begin() { ready = true; lock(false); if (hist.length) { hist.forEach(function (m) { bubble(m.role === 'user' ? 'me' : 'bot', m.content); }); $('chips').style.display = 'none'; } else greet(); paintNew(); }

    function go(t0) {
      var t = (t0 || $('q').value).trim(); if (!t || busy || !ready) return;
      busy = true; $('send').disabled = true; $('chips').style.display = 'none'; $('err').textContent = ''; $('q').value = ''; $('q').style.height = 'auto';
      bubble('me', t); hist.push({ role: 'user', content: t });
      var wait = typing(), stp = el('a', '', 'Stop'); stp.href = '#'; stp.style.cssText = 'margin-left:10px;color:inherit;font-size:.78rem'; wait.bub.appendChild(stp);
      ctl = window.AbortController ? new AbortController() : null; stp.onclick = function (e) { e.preventDefault(); if (ctl) ctl.abort(); };
      api('/chat', { app: APP, appName: NAME, bizId: bizId, col: COL, messages: hist.slice(-10), mode: mode, today: today() }, ctl ? ctl.signal : undefined).then(function (d) {
        wait.row.remove(); var text = String(d.reply || '').replace(/\[\[REMEMBER:\s*([^\]]+)\]\]/g, '').trim(); if (!text) throw { detail: 'empty answer' };
        hist.push({ role: 'assistant', content: text }); saveH(); var m = bubble('bot', text); speak(text); paintNew();
        var a = vyro.el('a', '', 'Copy'); a.href = '#'; a.onclick = function (e) { e.preventDefault(); try { navigator.clipboard.writeText(text); a.textContent = 'Copied'; } catch (x) { a.textContent = 'Could not copy'; } }; m.ts.appendChild(a);
      }).catch(function (e) { wait.row.remove(); hist.pop(); if (!(e && e.aborted)) bubble('bot', errText(e)); }).then(function () { busy = false; $('send').disabled = !ready; if (ready) $('q').focus(); });
    }
    $('send').addEventListener('click', function () { go(); });
    $('q').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } });
    $('q').addEventListener('input', function () { this.style.height = 'auto'; this.style.height = Math.min(this.scrollHeight, 120) + 'px'; });
  } };
})();
