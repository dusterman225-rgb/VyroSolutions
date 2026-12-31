// Authenticator-app two-step sign-in (the screen shown at sign-in, and the set-up card on the Account page).
// Needs the vyqil-push worker with the TFA_MASTER_KEY secret. If the worker cannot be reached the person is let in, so a server outage never locks a business out.
(function () {
  function base() { return String(window.VYQIL_PUSH_URL || 'https://vyqil-push.dusterman225.workers.dev').replace(/\/$/, ''); }
  function pkey(u) { return 'vq2fa_' + u.uid; }
  function getProof(u) { try { var p = JSON.parse(localStorage.getItem(pkey(u)) || 'null'); return p && p.exp > Date.now() ? p.proof : ''; } catch (e) { return ''; } }
  function setProof(u, proof, exp) { try { localStorage.setItem(pkey(u), JSON.stringify({ proof: proof, exp: exp })); localStorage.setItem('vq2fa_cur', u.uid); } catch (e) { /* storage blocked: asked again next time */ } }
  function clearProof(u) { try { localStorage.removeItem(pkey(u)); } catch (e) { /* ignore */ } }
  function call(u, path, body) {
    return u.getIdToken().then(function (t) {
      return fetch(base() + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(body || {}) });
    }).then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); });
  }

  // The locked servers (push, card, assistant) ask for the proof on every request from an account that has two-step sign-in on.
  // When one says the proof ran out, the page reloads and shows the code screen again.
  var LOCKED = /^https:\/\/(vyqil-push|vyqil-card|vyqil-assistant)\.[a-z0-9-]+\.workers\.dev\//;
  if (!window.__vq2faFetch && window.fetch) {
    window.__vq2faFetch = true; var f0 = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      if (!LOCKED.test(url)) return f0(input, init);
      var proof = ''; try { var uid = localStorage.getItem('vq2fa_cur'); var p = uid && JSON.parse(localStorage.getItem('vq2fa_' + uid) || 'null'); if (p && p.exp > Date.now()) proof = p.proof; } catch (e) { proof = ''; }
      if (proof) { init = Object.assign({}, init || {}); var h = new Headers(init.headers || (typeof input !== 'string' && input.headers) || {}); h.set('X-Vq-2fa', proof); init.headers = h; }
      return f0(input, init).then(function (r) {
        if (r.status === 401 && !/\/2fa\//.test(url)) { r.clone().json().then(function (j) { if (j && j.error === '2fa-required') { try { localStorage.removeItem('vq2fa_' + localStorage.getItem('vq2fa_cur')); } catch (e) { /* ignore */ } location.reload(); } }, function () { /* not json */ }); }
        return r;
      });
    };
  }
  function mk(t, x, s) { var n = document.createElement(t); if (x) n.textContent = x; if (s) n.style.cssText = s; return n; }
  var BS = 'display:block;width:100%;box-sizing:border-box;min-height:46px;margin:10px 0;border-radius:12px;font:600 16px system-ui,Arial,sans-serif;cursor:pointer;';

  function gate(u, done) {
    if (!u || u.isAnonymous || !u.email) { done(u); return; }
    call(u, '/2fa/status', { proof: getProof(u) }).then(function (s) {
      if (s && s._status === 200 && s.enrolled && s.proofOk) { try { localStorage.setItem('vq2fa_cur', u.uid); } catch (e) { /* ignore */ } }
      if (!s || s._status !== 200 || !s.enrolled || s.proofOk) { done(u); return; }
      screen(u, done);
    }, function () { done(u); });
  }
  function screen(u, done) {
    if (document.getElementById('vq2fa')) return;
    var o = mk('div', '', 'position:fixed;inset:0;z-index:99999;background:#05070a;color:#eef3f8;overflow:auto;font-family:system-ui,Arial,sans-serif'); o.id = 'vq2fa';
    var w = mk('div', '', 'max-width:440px;margin:0 auto;padding:48px 20px;text-align:center'); o.appendChild(w);
    w.appendChild(mk('h1', 'Enter your code', 'font-size:1.5rem;margin:0 0 10px'));
    w.appendChild(mk('p', 'Open your authenticator app and type the 6-digit code for Vyqil. Lost your phone? Use one of your backup codes instead.', 'color:#9fb0c4;line-height:1.5'));
    var inp = mk('input', '', 'width:100%;box-sizing:border-box;padding:14px;border-radius:12px;border:1px solid #27405c;background:#0d141c;color:#eef3f8;font:600 24px system-ui,Arial,sans-serif;text-align:center;letter-spacing:.2em;margin:14px 0');
    inp.setAttribute('inputmode', 'text'); inp.setAttribute('autocomplete', 'one-time-code'); inp.setAttribute('maxlength', '12'); inp.setAttribute('aria-label', 'Authentication code');
    var lab = mk('label', '', 'display:flex;gap:10px;align-items:center;justify-content:center;color:#9fb0c4;font-size:.95rem;margin:6px 0'), cb = mk('input'); cb.type = 'checkbox'; lab.appendChild(cb); lab.appendChild(mk('span', 'Trust this phone for 30 days'));
    var msg = mk('div', '', 'min-height:22px;margin:10px 0;color:#9fd6fb;font-size:.9rem'), ok = mk('button', 'Verify', BS + 'background:#4B9CD3;color:#04121f;border:0'), out = mk('button', 'Sign out', BS + 'background:none;color:#eef3f8;border:1px solid #27405c');
    ok.type = out.type = 'button'; w.appendChild(inp); w.appendChild(lab); w.appendChild(msg); w.appendChild(ok); w.appendChild(out); document.body.appendChild(o); try { inp.focus(); } catch (e) { /* ignore */ }
    function go() {
      var code = inp.value.trim(); if (!code) return; ok.disabled = true; msg.style.color = '#9fd6fb'; msg.textContent = 'Checking...';
      call(u, '/2fa/verify', { code: code, trust: cb.checked }).then(function (r) {
        if (r && r.ok) { setProof(u, r.proof, r.exp); o.remove(); done(u); return; }
        ok.disabled = false; msg.style.color = '#ffb4b4'; msg.textContent = (r && r.detail) || 'Could not check the code. Try again.'; inp.value = '';
      }, function () { ok.disabled = false; msg.style.color = '#ffb4b4'; msg.textContent = 'No connection. Try again.'; });
    }
    ok.onclick = go; inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    out.onclick = function () { o.remove(); clearProof(u); try { firebase.auth().signOut(); } catch (e) { /* ignore */ } };
  }

  // The set-up card for the Account page: shows whether it is on, and turns it on or off.
  function card(box, u) {
    box.textContent = '';
    var note = mk('div', '', 'color:#9fb0c4;font-size:.9rem;margin:6px 0'), err = mk('div', '', 'color:#ffb4b4;min-height:1.2em;font-size:.9rem'), area = mk('div'); box.appendChild(note); box.appendChild(err); box.appendChild(area);
    function btn(t, ghost, fn) { var b = mk('button', t); b.type = 'button'; b.className = 'btn' + (ghost ? ' ghost' : ''); b.onclick = fn; return b; }
    function fieldCode(ph) { var i = mk('input'); i.placeholder = ph; i.setAttribute('inputmode', 'text'); i.setAttribute('autocomplete', 'one-time-code'); i.maxLength = 12; return i; }
    function paint() {
      area.textContent = ''; err.textContent = '';
      call(u, '/2fa/status', {}).then(function (s) {
        if (s._status === 503) { note.textContent = 'Two-step sign-in is not switched on for the site yet.'; return; }
        if (s._status !== 200) { note.textContent = 'Could not check right now. Try again in a moment.'; return; }
        if (s.enrolled) {
          note.textContent = 'Two-step sign-in is ON. You will be asked for a code from your authenticator app when you sign in.';
          var c = fieldCode('Code or backup code to turn it off'); area.appendChild(c);
          area.appendChild(btn('Turn off', true, function () { err.textContent = ''; call(u, '/2fa/disable', { code: c.value.trim() }).then(function (r) { if (r.ok) { clearProof(u); paint(); } else err.textContent = r.detail || 'Could not turn it off.'; }); }));
        } else {
          note.textContent = 'Add a second step: after your password, sign-in also asks for a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy and others). No text messages are used.';
          area.appendChild(btn('Set up authenticator app', false, begin));
        }
      }, function () { note.textContent = 'No connection. Try again.'; });
    }
    function begin() {
      area.textContent = ''; err.textContent = '';
      call(u, '/2fa/begin', {}).then(function (r) {
        if (!r.ok) { err.textContent = r.detail || 'Could not start.'; paint(); return; }
        area.appendChild(mk('p', '1. On your phone, tap the button to open your authenticator app. If nothing opens, add an account by hand and type the key below.', 'font-size:.95rem'));
        var a = mk('a', 'Open authenticator app'); a.href = r.uri; a.className = 'btn'; area.appendChild(a);
        var key = mk('div', r.secret, 'font:600 18px ui-monospace,Menlo,monospace;letter-spacing:.08em;word-break:break-all;padding:12px;border:1px dashed #27405c;border-radius:10px;margin:10px 0;user-select:all'); area.appendChild(key);
        area.appendChild(mk('p', '2. Type the 6-digit code the app shows for Vyqil.', 'font-size:.95rem'));
        var c = fieldCode('6-digit code'); area.appendChild(c);
        area.appendChild(btn('Turn on', false, function () { err.textContent = ''; call(u, '/2fa/enable', { code: c.value.trim() }).then(function (e) { if (e.ok) { setProof(u, e.proof, e.exp); backups(e.backupCodes); } else err.textContent = e.detail || 'Could not turn it on.'; }); }));
        area.appendChild(btn('Cancel', true, paint));
      });
    }
    function backups(list) {
      area.textContent = ''; note.textContent = 'Two-step sign-in is ON.';
      area.appendChild(mk('p', 'Save these backup codes somewhere safe, like a password manager. Each works once if you lose your phone. They are shown only now.', 'font-size:.95rem'));
      var box2 = mk('div', list.join('\n'), 'white-space:pre;font:600 18px ui-monospace,Menlo,monospace;padding:12px;border:1px dashed #27405c;border-radius:10px;margin:10px 0;user-select:all'); area.appendChild(box2);
      area.appendChild(btn('Copy codes', true, function () { try { navigator.clipboard.writeText(list.join('\n')); } catch (e) { /* press and hold instead */ } }));
      area.appendChild(btn('I saved them', false, paint));
    }
    box.appendChild(mk('p', 'New-device alert: when your account is signed in on a device that has not been used before, your phone gets an alert. This needs phone alerts turned on in your app, and it only works on a phone or browser that has them on.', 'color:#8B96A3;font-size:.85rem;margin-top:14px'));
    paint();
  }
  // New-device sign-in alert (after the code check, so the server accepts it). Fire and forget; never blocks anything.
  var pinged = {};
  function ping(u) {
    if (!u || u.isAnonymous || !u.email || pinged[u.uid]) return; pinged[u.uid] = 1;
    try { if (sessionStorage.getItem('vq_ping_' + u.uid)) return; sessionStorage.setItem('vq_ping_' + u.uid, '1'); } catch (e) { /* no storage: ask again, the server ignores repeats */ }
    var id = ''; try { id = localStorage.getItem('vq_dev') || ''; } catch (e) { id = ''; }
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(id)) { var a = new Uint8Array(16); crypto.getRandomValues(a); id = btoa(String.fromCharCode.apply(null, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); try { localStorage.setItem('vq_dev', id); } catch (e) { /* storage blocked: no alert possible */ } }
    try { call(u, '/signin', { device: id }).then(function () { }, function () { }); } catch (e) { /* ignore */ }
  }
  function gateAndPing(u, done) { gate(u, function (x) { try { done(x); } finally { setTimeout(function () { ping(u); }, 2000); } }); }
  window.VQ2FA = { gate: gateAndPing, card: card };
})();
