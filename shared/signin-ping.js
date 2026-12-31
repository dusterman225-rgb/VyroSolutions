// New-device sign-in alert for apps that do not use the two-step screen. Tells the alert server which device this is
// (a random id kept on this device). The server keeps only a short fingerprint of it, and sends a phone alert the first time a NEW device
// signs in to the account (only if that person turned alerts on). Fire and forget: it never blocks or changes signing in.
(function () {
  var done = {};
  function base() { return String(window.VYQIL_PUSH_URL || 'https://vyqil-push.dusterman225.workers.dev').replace(/\/$/, ''); }
  function devId() {
    var id = ''; try { id = localStorage.getItem('vq_dev') || ''; } catch (e) { id = ''; }
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      var a = new Uint8Array(16); crypto.getRandomValues(a);
      id = btoa(String.fromCharCode.apply(null, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      try { localStorage.setItem('vq_dev', id); } catch (e) { /* storage blocked: no alert possible */ }
    }
    return id;
  }
  window.VQPing = function (u) {
    try {
      if (!u || u.isAnonymous || !u.email || done[u.uid]) return; done[u.uid] = 1;
      try { if (sessionStorage.getItem('vq_ping_' + u.uid)) return; sessionStorage.setItem('vq_ping_' + u.uid, '1'); } catch (e) { /* no storage: ask again, the server ignores repeats */ }
      setTimeout(function () {
        u.getIdToken().then(function (t) {
          return fetch(base() + '/signin', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ device: devId() }) });
        }).then(function () { }, function () { });
      }, 2000);
    } catch (e) { /* never blocks anything */ }
  };
})();
