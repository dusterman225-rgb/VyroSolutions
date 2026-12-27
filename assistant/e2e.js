/* Vyqil Assistant: end-to-end encryption of what is stored in the database.
   What it does: your notes, tasks, bills, spending, chat, history and Vault are turned into scrambled text ON YOUR PHONE before they are saved,
   using a secret key that only your passphrase (or your recovery key) can open. The database, Google and Vyqil only ever hold the scrambled text.
   What it does NOT do: messages you send to the AI still travel in readable form to the AI company that answers them (that is how the AI can read them).
   Nothing here is sent anywhere. The passphrase never leaves this device. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : globalThis;
  var subtle = root.crypto && root.crypto.subtle, ITER = 600000, te = new TextEncoder(), td = new TextDecoder();
  var dek = null, meta = null;

  function b64(u8) { var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64(s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var r = atob(s), o = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
  function rnd(n) { return root.crypto.getRandomValues(new Uint8Array(n)); }
  function supported() { return !!subtle; }

  function kdfPass(pass, salt, iter) {
    return subtle.importKey('raw', te.encode(String(pass).normalize('NFKC')), 'PBKDF2', false, ['deriveKey']).then(function (k) {
      return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iter }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
  }
  function kdfRec(bytes, salt) {   // the recovery key is 160 random bits, so a fast key stretch is enough
    return subtle.importKey('raw', bytes, 'HKDF', false, ['deriveKey']).then(function (k) {
      return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: salt, info: te.encode('vqa-e2e recovery') }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
  }
  function seal(key, bytes, aad) { var iv = rnd(12); return subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: te.encode(aad) }, key, bytes).then(function (ct) { return { iv: iv, ct: new Uint8Array(ct) }; }); }
  function open(key, iv, ct, aad) { return subtle.decrypt({ name: 'AES-GCM', iv: iv, additionalData: te.encode(aad) }, key, ct).then(function (b) { return new Uint8Array(b); }); }
  function asDek(raw) { return subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']); }   // not extractable: the key cannot be read back out of the browser

  // ---- recovery key: 20 random bytes shown as 32 letters/digits in groups of four ----
  var A32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  function toCode(bytes) {
    var bits = 0, val = 0, out = '';
    for (var i = 0; i < bytes.length; i++) { val = (val << 8) | bytes[i]; bits += 8; while (bits >= 5) { out += A32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
    return out.match(/.{1,4}/g).join('-');
  }
  function fromCode(str) {
    var s = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, ''); if (s.length !== 32) return null;
    var bits = 0, val = 0, out = [];
    for (var i = 0; i < s.length; i++) { val = (val << 5) | A32.indexOf(s[i]); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
    return new Uint8Array(out);
  }

  var COMMON = ['password', 'passphrase', '1234567890', 'qwertyuiop', 'iloveyou', 'letmein', 'welcome', 'abcdefghij', '0123456789'];
  function passwordProblem(p) {
    p = String(p || '');
    if (p.length < 10) return 'Use at least 10 characters. Three or four random words works well, like "maple orbit tiger lunch".';
    if (/^(.)\1+$/.test(p)) return 'That is one character repeated. Pick something harder to guess.';
    var low = p.toLowerCase(); for (var i = 0; i < COMMON.length; i++) if (low.indexOf(COMMON[i]) >= 0 && p.length < 16) return 'That is easy to guess. Try three or four random words.';
    return '';
  }

  function wrapRaw(raw, pass) {   // returns the passphrase part of the key record
    var salt = rnd(16);
    return kdfPass(pass, salt, ITER).then(function (kek) { return seal(kek, raw, 'vqa-e2e v1 pass'); }).then(function (w) { return { iter: ITER, salt: b64(salt), ivP: b64(w.iv), wp: b64(w.ct) }; });
  }
  function wrapRecovery(raw) {
    var bytes = rnd(20), salt = rnd(16);
    return kdfRec(bytes, salt).then(function (kek) { return seal(kek, raw, 'vqa-e2e v1 rec'); }).then(function (w) { return { code: toCode(bytes), fields: { saltR: b64(salt), ivR: b64(w.iv), wr: b64(w.ct) } }; });
  }
  function rawFromPass(pass, m) {
    return kdfPass(pass, unb64(m.salt), m.iter).then(function (kek) { return open(kek, unb64(m.ivP), unb64(m.wp), 'vqa-e2e v1 pass'); });
  }
  function rawFromCode(code, m) {
    var bytes = fromCode(code); if (!bytes) return Promise.reject(new Error('bad-code'));
    return kdfRec(bytes, unb64(m.saltR)).then(function (kek) { return open(kek, unb64(m.ivR), unb64(m.wr), 'vqa-e2e v1 rec'); });
  }

  // ---- public ----
  function create(pass) {   // first-time setup: returns the record to save and the recovery key to show ONCE
    var raw = rnd(32), rec = null;
    return wrapRaw(raw, pass).then(function (p) { return wrapRecovery(raw).then(function (r) { rec = r; var m = Object.assign({ v: 1 }, p, r.fields); return asDek(raw).then(function (k) { dek = k; return encObj({ ok: 1 }, 'chk'); }).then(function (chk) { m.chk = chk; meta = m; return { meta: m, code: rec.code }; }); }); });
  }
  function unlockPass(pass) { return rawFromPass(pass, meta).then(asDek).then(function (k) { dek = k; return true; }, function () { return false; }); }
  function unlockCode(code) { return rawFromCode(code, meta).then(asDek).then(function (k) { dek = k; return true; }, function () { return false; }); }
  function changePass(oldPass, newPass) {   // returns the changed fields to save, or null if the old passphrase is wrong
    return rawFromPass(oldPass, meta).then(function (raw) { return wrapRaw(raw, newPass).then(function (p) { meta = Object.assign({}, meta, p); return p; }); }, function () { return null; });
  }
  function newRecovery(pass) {   // makes a fresh recovery key; the old one stops working
    return rawFromPass(pass, meta).then(function (raw) { return wrapRecovery(raw).then(function (r) { meta = Object.assign({}, meta, r.fields); return { code: r.code, fields: r.fields }; }); }, function () { return null; });
  }
  function encObj(obj, aad) { var iv = rnd(12); return subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: te.encode(aad) }, dek, te.encode(JSON.stringify(obj))).then(function (ct) { return 'v1.' + b64(iv) + '.' + b64(new Uint8Array(ct)); }); }
  function decObj(str, aad) {
    var p = String(str).split('.'); if (p.length !== 3 || p[0] !== 'v1') return Promise.reject(new Error('format'));
    return subtle.decrypt({ name: 'AES-GCM', iv: unb64(p[1]), additionalData: te.encode(aad) }, dek, unb64(p[2])).then(function (b) { return JSON.parse(td.decode(b)); });
  }

  // ---- "stay unlocked on this phone": the (non-extractable) key is kept in this browser's own storage ----
  function idb() { return new Promise(function (res, rej) { if (!root.indexedDB) return rej(new Error('no idb')); var r = root.indexedDB.open('vqa-e2e', 1); r.onupgradeneeded = function () { r.result.createObjectStore('k'); }; r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
  function remember(uid) { if (!dek) return Promise.resolve(false); return idb().then(function (d) { return new Promise(function (res) { var t = d.transaction('k', 'readwrite'); t.objectStore('k').put(dek, uid); t.oncomplete = function () { res(true); }; t.onerror = function () { res(false); }; }); }, function () { return false; }); }
  function recall(uid) { return idb().then(function (d) { return new Promise(function (res) { var q = d.transaction('k').objectStore('k').get(uid); q.onsuccess = function () { if (q.result) { dek = q.result; res(true); } else res(false); }; q.onerror = function () { res(false); }; }); }, function () { return false; }); }
  function forget(uid) { return idb().then(function (d) { return new Promise(function (res) { var t = d.transaction('k', 'readwrite'); t.objectStore('k').delete(uid); t.oncomplete = function () { res(true); }; t.onerror = function () { res(false); }; }); }, function () { return false; }); }
  function kept(uid) { return idb().then(function (d) { return new Promise(function (res) { var q = d.transaction('k').objectStore('k').count(uid); q.onsuccess = function () { res(q.result > 0); }; q.onerror = function () { res(false); }; }); }, function () { return false; }); }

  function verify() { if (!dek || !meta || !meta.chk) return Promise.resolve(!!dek); return decObj(meta.chk, 'chk').then(function (o) { return !!(o && o.ok); }, function () { return false; }); }   // does the key we hold match this account's record?

  root.E2E = {
    supported: supported, passwordProblem: passwordProblem, toCode: toCode, fromCode: fromCode,
    on: function () { return !!meta; }, ready: function () { return !!dek; }, meta: function () { return meta; }, setMeta: function (m) { meta = m || null; },
    lock: function () { dek = null; }, reset: function () { dek = null; meta = null; },
    verify: verify, create: create, unlockPass: unlockPass, unlockCode: unlockCode, changePass: changePass, newRecovery: newRecovery,
    enc: encObj, dec: decObj, remember: remember, recall: recall, forget: forget, kept: kept
  };
})();
