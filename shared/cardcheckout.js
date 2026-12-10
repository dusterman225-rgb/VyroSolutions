// Customer card page. The business's Vyqil app makes a link like  cardcheckout.html#cs=pi_..._secret_...&pk=pk_...&n=Business%20name
// (everything after the # stays in the customer's browser and is never sent to a server). Stripe's own form takes the card.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function say(t, cls) { var m = $('msg'); m.textContent = t; m.className = 'msg ' + (cls || ''); }
  function fatal(t) { $('box').style.display = 'none'; $('amt').textContent = ''; say(t, 'err'); $('box').insertAdjacentHTML('beforebegin', ''); document.querySelector('.biz').textContent = t; }
  var h = {}; location.hash.replace(/^#/, '').split('&').forEach(function (p) { var i = p.indexOf('='); if (i > 0) h[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1)); });
  var cs = h.cs || '', pk = h.pk || '', name = String(h.n || '').slice(0, 80);
  if (!/^pi_[A-Za-z0-9]+_secret_[A-Za-z0-9]+$/.test(cs) || !/^pk_(live|test)_[A-Za-z0-9]{10,200}$/.test(pk)) { fatal('This payment link is not valid. Ask the business for a new one.'); return; }
  if (name) $('biz').textContent = name;
  if (/^pk_test_/.test(pk)) { var t = document.createElement('div'); t.textContent = 'TEST MODE: no real money'; t.style.cssText = 'margin:0 0 12px;padding:6px 12px;border:1px solid #d4af37;border-radius:999px;text-align:center;font-size:.78rem;color:#d4af37'; $('title').parentNode.insertBefore(t, $('title')); }
  var s = document.createElement('script'); s.src = 'https://js.stripe.com/v3/';
  s.onerror = function () { fatal('Could not load the card form. Check your connection and try again.'); };
  s.onload = function () {
    var stripe = window.Stripe(pk), elements = stripe.elements({ clientSecret: cs, appearance: { theme: 'night' } });
    elements.create('payment').mount('#pe');
    function usd(c) { return '$' + (c / 100).toFixed(2); }
    stripe.retrievePaymentIntent(cs).then(function (r) {
      var pi = r.paymentIntent; if (!pi) { fatal('This payment link is not valid. Ask the business for a new one.'); return; }
      $('amt').textContent = usd(pi.amount);
      if (pi.status === 'succeeded') { $('pe').style.display = 'none'; $('pay').style.display = 'none'; say('Paid. Thank you! You can close this page.', 'ok'); return; }
      if (h.back === '1' && pi.status !== 'succeeded') say(pi.status === 'processing' ? 'Your payment is processing.' : 'The payment did not go through. You can try again.', 'err');
      $('pay').disabled = false; $('pay').textContent = 'Pay ' + usd(pi.amount);
    });
    $('pay').addEventListener('click', function () {
      $('pay').disabled = true; say('Processing...');
      stripe.confirmPayment({ elements: elements, redirect: 'if_required', confirmParams: { return_url: location.href.split('#')[0] + '#cs=' + encodeURIComponent(cs) + '&pk=' + encodeURIComponent(pk) + '&n=' + encodeURIComponent(name) + '&back=1' } }).then(function (r) {
        if (r.error) { say(r.error.message || 'The payment did not go through.', 'err'); $('pay').disabled = false; return; }
        $('pe').style.display = 'none'; $('pay').style.display = 'none'; say('Paid. Thank you! You can close this page.', 'ok');
      });
    });
  };
  document.head.appendChild(s);
})();
