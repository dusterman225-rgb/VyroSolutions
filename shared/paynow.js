// A "Pay Now" button for anything a customer owes: tap it and the business's own accepted ways to pay open right below it.
// Vyqil does not handle this money. The customer pays the business directly and the business marks the invoice paid.
//   VQPayNow.button(parent, methods, { biz: 'Business name', amountCents: 12345, note: 'Invoice 12', cls: 'btn' })
(function () {
  function el(t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  function load(fn) {
    if (window.VQPayMethods) return fn();
    var sc = document.createElement('script'); sc.src = (window.VQ_SHARED || '../shared/') + 'paymethods.js'; sc.onload = fn; sc.onerror = function () { fn(); }; document.head.appendChild(sc);
  }
  function button(parent, methods, o) {
    o = o || {}; var wrap = el('div'), b = el('button', o.cls || 'btn', o.label || 'Pay Now'), host = el('div'), open = false;
    b.type = 'button'; host.style.display = 'none'; wrap.appendChild(b); wrap.appendChild(host); parent.appendChild(wrap);
    b.addEventListener('click', function (e) {
      e.stopPropagation(); open = !open; host.style.display = open ? 'block' : 'none'; b.textContent = open ? 'Hide payment options' : (o.label || 'Pay Now');
      if (!open || host.firstChild) return;
      load(function () {
        var shown = null; try { shown = window.VQPayMethods && VQPayMethods.view(host, methods, { title: 'Pay ' + (o.biz || 'this business'), amountCents: o.amountCents || 0, note: o.note || '', intro: 'Choose how you would like to pay. You pay ' + (o.biz || 'the business') + ' directly, and they mark it paid.' }); } catch (x) { shown = null; }
        if (!shown) host.appendChild(el('div', 'note', 'Ask ' + (o.biz || 'the business') + ' how they would like to be paid. They have not added payment options yet.'));
      });
    });
    return wrap;
  }
  window.VQPayNow = { button: button };
})();
