// Customer portals: the logo and the phone's Back button take a signed-in customer to the portal home, not to a sign-in screen.
//   VQPortalNav.start()   call once the customer is signed in.
//   VQPortalNav.logos()   makes every logo on the page a link to the portal home (call again after a screen is redrawn).
(function () {
  var home = location.pathname + location.search;
  function logos() {
    Array.prototype.forEach.call(document.querySelectorAll('img.logo'), function (im) {
      if (im.getAttribute('data-vqhome')) return; im.setAttribute('data-vqhome', '1'); im.style.cursor = 'pointer';
      im.setAttribute('role', 'link'); im.setAttribute('tabindex', '0'); im.setAttribute('aria-label', 'Home');
      function go() { location.href = home; } im.addEventListener('click', go); im.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    });
  }
  var t = null; try { new MutationObserver(function () { clearTimeout(t); t = setTimeout(logos, 150); }).observe(document.body, { childList: true, subtree: true }); } catch (e) { /* optional */ }
  var started = false;
  function start() {
    logos(); if (started) return; started = true;
    // The first Back press brings them to the portal home. A second Back press leaves the page as normal (nobody is trapped).
    var used = false; try { used = sessionStorage.getItem('vqNavGuard') === '1'; } catch (e) { used = true; }
    if (used || !window.history || !history.pushState) return;
    try { history.pushState({ vqPortal: 1 }, '', location.href); } catch (e) { return; }
    window.addEventListener('popstate', function () { try { sessionStorage.setItem('vqNavGuard', '1'); } catch (e) { /* ignore */ } location.replace(home); }, { once: true });
  }
  window.VQPortalNav = { start: start, logos: logos };
})();
