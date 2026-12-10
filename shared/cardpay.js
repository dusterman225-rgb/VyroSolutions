// "Card payments with Stripe" settings card, shared by every Vyqil business app (not VyqilPay).
// VQCard.mount(host, { bizId, getToken: async () => firebaseIdToken, ownerLevel: true|false })
// The owner pastes keys from THEIR OWN Stripe account. Vyqil's worker keeps them encrypted and only runs charges the owner authorizes.
// Until VYQIL_CARD_ENABLED is true (shared/cardpay-config.js) the Connect button is shown but disabled.
(function () {
  'use strict';
  var TERMS = '../card-terms.html';
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function base() { return String(window.VYQIL_CARD_URL || '').replace(/\/$/, ''); }
  async function api(path, bizId, getToken, body) {
    var tok = await getToken();
    var r = await fetch(base() + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify(Object.assign({ bizId: bizId }, body || {})) });
    var j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok) { var err = new Error(j.detail || j.error || 'Something went wrong. Please try again.'); err.code = j.error; throw err; }
    return j;
  }
  function mount(host, o) {
    if (!host) return; o = o || {}; host.textContent = '';
    var enabled = window.VYQIL_CARD_ENABLED === true, owner = o.ownerLevel !== false;
    var card = el('div', 'card'); card.style.cssText = 'margin-top:14px'; host.appendChild(card);
    card.appendChild(el('h2', '', 'Card payments with Stripe'));
    var soon = el('div', 'note', enabled ? 'Connect your own Stripe account so customers can pay by card on a Vyqil page.' : 'Coming soon. This is switched off for now. Nothing can be connected or charged yet.');
    soon.style.cssText = 'font-weight:600;margin:6px 0'; card.appendChild(soon);
    card.appendChild(el('p', 'note', 'Your own Stripe account processes the card. Vyqil never holds money or card numbers. Vyqil only runs charges you authorize inside your own Stripe account.'));

    var warn = el('div', 'note'); warn.style.cssText = 'border:1px solid #d4af37;border-radius:10px;padding:10px 12px;margin:10px 0;text-align:left';
    warn.appendChild(el('b', '', 'Read this before you connect'));
    var ul = el('ul'); ul.style.cssText = 'margin:6px 0 0;padding-left:18px';
    ['Your Stripe keys are like a password to your money. Anyone who gets a key can create charges on your account.',
     'Use a RESTRICTED key (starts with rk_) that can only write PaymentIntents. Never paste your full secret key (starts with sk_). Vyqil refuses it.',
     'Keys are encrypted with AES-256-GCM before they are stored. But Vyqil’s server must unlock the key to run a charge, so this is not end-to-end encryption, and no system is unbreakable.',
     'Vyqil is a tool, not a payment company. You are responsible for your Stripe account, your staff, your refunds and disputes, and your keys. Vyqil takes no responsibility for losses.'
    ].forEach(function (t) { ul.appendChild(el('li', '', t)); }); warn.appendChild(ul);
    var lk = el('a', '', 'Read the full privacy warning, risk notice and terms'); lk.href = TERMS; lk.target = '_blank'; lk.rel = 'noopener'; lk.style.cssText = 'display:inline-block;margin-top:8px'; warn.appendChild(lk);
    card.appendChild(warn);

    var status = el('div', 'note', ''); status.style.margin = '8px 0'; card.appendChild(status);
    function field(label, ph, type) { var l = el('label', 'field'), s = el('span', '', label), i = el('input'); i.type = type || 'text'; i.placeholder = ph; i.autocomplete = 'off'; i.autocapitalize = 'off'; i.spellcheck = false; i.maxLength = 320; i.disabled = !enabled || !owner; l.appendChild(s); l.appendChild(i); card.appendChild(l); return i; }
    var pk = field('Publishable key', 'pk_live_... or pk_test_...'), rk = field('Restricted key (write access to PaymentIntents only)', 'rk_live_... or rk_test_...', 'password'), wh = field('Webhook signing secret (optional, lets the POS see "Paid" automatically)', 'whsec_...', 'password');
    var checks = [];
    ['I read the privacy warning, risk notice and terms.', 'I understand Vyqil takes no responsibility for my Stripe account, my keys, my staff or any loss.', 'I created a restricted key with the least access needed, and I will delete or roll it in Stripe if I disconnect.'].forEach(function (t) {
      var l = el('label', 'check'); l.style.cssText = 'display:flex;gap:10px;align-items:flex-start;margin:8px 0;text-align:left'; var c = el('input'); c.type = 'checkbox'; c.style.cssText = 'width:auto;margin-top:3px'; c.disabled = !enabled || !owner; l.appendChild(c); l.appendChild(el('span', '', t)); card.appendChild(l); checks.push(c);
    });
    var go = el('button', 'btn', enabled ? 'Connect Stripe' : 'Connect Stripe (coming soon)'); go.type = 'button'; go.disabled = true; go.style.cssText = 'display:block;width:100%;margin:10px 0 6px'; card.appendChild(go);
    var off = el('button', 'btn ghost', 'Disconnect and delete my keys from Vyqil'); off.type = 'button'; off.style.cssText = 'display:none;width:100%;margin:6px 0'; card.appendChild(off);
    var msg = el('div', 'note', ''); card.appendChild(msg);
    if (!owner) msg.textContent = 'Only the owner or general manager can change card payment settings.';

    function ready() { go.disabled = !(enabled && owner && pk.value.trim() && rk.value.trim() && checks.every(function (c) { return c.checked; })); }
    [pk, rk, wh].forEach(function (i) { i.addEventListener('input', ready); }); checks.forEach(function (c) { c.addEventListener('change', ready); });
    function say(t, bad) { msg.textContent = t; msg.className = 'note' + (bad ? ' err' : ' ok'); }
    function showStatus(s) {
      if (!s || !s.connected) { status.textContent = enabled ? 'Not connected.' : ''; off.style.display = 'none'; return; }
      status.textContent = 'Connected (' + (s.mode === 'live' ? 'LIVE' : 'test mode') + '), key ending ' + s.last4 + (s.hasWebhook ? ', webhook saved.' : ', no webhook saved.'); off.style.display = owner ? 'block' : 'none';
    }
    if (enabled && o.bizId && o.getToken) api('/card/status', o.bizId, o.getToken).then(showStatus, function () { status.textContent = ''; });
    go.addEventListener('click', async function () {
      if (!confirm('Connect this Stripe account?\n\nVyqil will encrypt the keys and use them only to run charges you start. Vyqil takes no responsibility for your Stripe account or keys.')) return;
      go.disabled = true; say('Checking the key with Stripe...');
      try {
        var r = await api('/card/connect', o.bizId, o.getToken, { publishable: pk.value.trim(), restricted: rk.value.trim(), webhookSecret: wh.value.trim() });
        pk.value = rk.value = wh.value = ''; checks.forEach(function (c) { c.checked = false; });
        say('Connected. The keys are stored encrypted and will never be shown again.'); showStatus({ connected: true, mode: r.mode, last4: r.last4, hasWebhook: r.hasWebhook });
      } catch (e) { say(e.message, true); }
      ready();
    });
    off.addEventListener('click', async function () {
      if (!confirm('Delete your Stripe keys from Vyqil?\n\nAlso delete or roll the key in your Stripe dashboard so it cannot be used anywhere else.')) return;
      try { var r = await api('/card/disconnect', o.bizId, o.getToken); showStatus({ connected: false }); say(r.note || 'Disconnected.'); } catch (e) { say(e.message, true); }
    });
  }
  // ---------- start a card payment: shows a link/QR for the customer and waits until Stripe says it is paid ----------
  // VQCard.charge({ bizId, getToken, cents, orderRef, description, bizName, title, onPaid: async (info) => {} })
  function qrSvg(text) {
    if (!window.qrcode) return null; try { var qr = window.qrcode(0, 'M'); qr.addData(text); qr.make(); } catch (e) { return null; }
    var n = qr.getModuleCount(), m = 4, size = n + m * 2, d = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (qr.isDark(r, c)) d += 'M' + (c + m) + ' ' + (r + m) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" width="100%" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }
  function usd(c) { return '$' + (c / 100).toFixed(2); }
  function charge(o) {
    var overlay = el('div'); overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:99999;display:flex;align-items:center;justify-content:center;padding:14px';
    var box = el('div', 'card'); box.style.cssText = 'background:#0D1218;color:#E6EBF0;max-width:420px;width:100%;max-height:92vh;overflow:auto;border:1px solid rgba(201,209,217,.2);border-radius:14px;padding:16px;text-align:center'; overlay.appendChild(box); document.body.appendChild(overlay);
    var alive = true, timer = null;
    function close() { alive = false; if (timer) clearTimeout(timer); overlay.remove(); }
    function btn(t, fn, ghost) { var b = el('button', 'btn' + (ghost ? ' ghost' : ''), t); b.type = 'button'; b.style.cssText = 'display:block;width:100%;margin:8px 0'; b.onclick = fn; box.appendChild(b); return b; }
    box.appendChild(el('h3', '', o.title || 'Pay by card')); box.appendChild(el('div', '', usd(o.cents))).style.cssText = 'font-size:1.8rem;font-weight:700;margin:6px 0';
    var info = el('p', 'note', 'Starting the payment...'); box.appendChild(info);
    btn('Cancel', close, true);
    api('/card/charge', o.bizId, o.getToken, { amountCents: o.cents, orderRef: o.orderRef, description: o.description || '' }).then(function (r) {
      if (!alive) return;
      var dir = location.href.split('#')[0].replace(/[^\/]*$/, ''), url = dir + '../cardcheckout.html#cs=' + encodeURIComponent(r.clientSecret) + '&pk=' + encodeURIComponent(r.publishable) + '&n=' + encodeURIComponent(o.bizName || '');
      url = new URL(url, location.href).href;
      info.textContent = 'The customer scans this with their phone camera, or you send them the link. They pay on a page that uses Stripe\u2019s card form. Keep this window open: it turns to Paid by itself.';
      var svg = qrSvg(url); if (svg) { var q = el('div'); q.style.cssText = 'background:#fff;padding:8px;border-radius:10px;margin:10px auto;max-width:260px'; q.innerHTML = svg; box.insertBefore(q, box.lastChild); }
      var cp = el('button', 'btn ghost', 'Copy the link'); cp.type = 'button'; cp.style.cssText = 'display:block;width:100%;margin:8px 0'; cp.onclick = function () { try { navigator.clipboard.writeText(url); cp.textContent = 'Copied'; } catch (e) { window.prompt('Copy this link:', url); } }; box.insertBefore(cp, box.lastChild);
      var started = Date.now();
      (function poll() {
        if (!alive) return;
        api('/card/order', o.bizId, o.getToken, { orderRef: o.orderRef }).then(function (s) {
          if (!alive) return;
          if (s.status === 'paid') {
            info.textContent = 'Paid by card. Recording it...';
            Promise.resolve(o.onPaid ? o.onPaid({ intentId: r.intentId, orderRef: o.orderRef, cents: o.cents }) : null).then(function () { info.textContent = 'Paid by card: ' + usd(o.cents) + '. Done.'; setTimeout(close, 2500); }, function (e) { info.textContent = 'Paid by card, but it could not be recorded: ' + ((e && e.message) || 'unknown') + '. Mark it paid by hand.'; });
            return;
          }
          if (s.status === 'failed') info.textContent = 'The customer\u2019s card was declined. They can try again on the same page.';
          if (Date.now() - started > 20 * 60000) { info.textContent = 'Stopped waiting. If the customer paid, check your Stripe dashboard and mark it paid by hand.'; return; }
          timer = setTimeout(poll, 3000);
        }, function () { if (alive) timer = setTimeout(poll, 5000); });
      })();
    }, function (e) { if (alive) info.textContent = e.message; });
  }
  window.VQCard = { mount: mount, charge: charge };
})();
