(function () {
  'use strict';
  var cfg = window.FIREBASE_CONFIG || {}, API = String(window.ASSISTANT_API || '').trim().replace(/\/+$/, '').replace(/^(?!https?:\/\/)(?=.)/, 'https://'), root = document.getElementById('app');

  // ---------- tiny helpers (everything shown on screen is built with textContent, never raw HTML) ----------
  function h(tag, a) {
    var e = document.createElement(tag); a = a || {};
    Object.keys(a).forEach(function (k) {
      if (k === 'class') e.className = a[k]; else if (k === 'text') e.textContent = a[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), a[k]); else if (a[k] !== undefined && a[k] !== null && a[k] !== false) e.setAttribute(k, a[k] === true ? '' : a[k]);
    });
    (function add(list) { for (var i = 0; i < list.length; i++) { var c = list[i]; if (c == null || c === false) continue; if (Array.isArray(c)) add(c); else e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); } })(Array.prototype.slice.call(arguments, 2));
    return e;
  }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }
  function ms(t) { return t && t.toMillis ? t.toMillis() : (typeof t === 'number' ? t : Date.now()); }
  function fmt(t) { return new Date(t).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function money(n) { return '$' + (n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2)); }
  function nice(e) {
    var c = e && e.code || '';
    if (/wrong-password|invalid-credential|user-not-found/.test(c)) return 'That email and password do not match.';
    if (/email-already/.test(c)) return 'That email already has an account. Try signing in.';
    if (/weak-password/.test(c)) return 'Use a password with at least 6 characters.';
    if (/invalid-email/.test(c)) return 'That email does not look right.';
    if (/popup-closed|cancelled/.test(c)) return 'Sign-in was cancelled.';
    if (/too-many/.test(c)) return 'Too many tries. Wait a minute and try again.';
    if (/network/.test(c)) return 'No connection. Check your internet and try again.';
    if (/permission-denied/.test(c)) return 'The database refused that. Publish the rules file (see README) and try again.';
    return (e && e.message) ? String(e.message).slice(0, 140) : 'Something went wrong.';
  }

  // ---------- setup check ----------
  if (!cfg.apiKey || /REPLACE/.test(cfg.apiKey) || !API || /REPLACE/.test(API) || !window.firebase) {
    root.appendChild(h('div', { class: 'card' }, h('h1', { text: 'Almost ready' }),
      h('p', { text: 'Open assistant/firebase-config.js in your repo and paste in your new Firebase web app settings and your new worker address (the README shows where). Then upload it again.' })));
    return;
  }
  try { if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () { }); } catch (e) { /* optional */ }
  firebase.initializeApp(cfg);
  var auth = firebase.auth(), db = firebase.firestore(), SV = function () { return firebase.firestore.FieldValue.serverTimestamp(); };

  var S = { locked: false, lockMode: '', encUi: '', encCode: '', encMsg: '', encProg: '', badCount: 0, saved: [], user: null, tab: 'home', tasks: [], notes: [], vault: [], vq: '', vedit: null, noteQ: '', editNote: null, memories: [], history: [], chats: [], approvals: [], usage: [], unsubs: [], busy: false, notice: '', health: null, draft: { chat: '', task: '', due: '', mem: '', nt: '', ntx: '' }, authMsg: '', editMem: null, notified: {}, bills: [], expenses: [], budget: 0, sub: '', from: null, pl: 'tasks', tf: 'all', fin: 'bills', cal: { y: new Date().getFullYear(), m: new Date().getMonth() }, calSel: 0, focusTask: false, welcome: true, authMode: 'in' };
  var NAV = [['home', 'Home', 'home'], ['planner', 'Planner', 'planner'], ['chat', 'AI', 'ai'], ['finance', 'Finance', 'finance'], ['more', 'More', 'more']];
  var MORE_TABS = ['notes', 'memory', 'history', 'settings', 'timer', 'calc', 'focus', 'vault'];

  function col(n) { return db.collection('users').doc(S.user.uid).collection(n); }

  // ---------- end-to-end encryption: every save and read of personal data goes through these (see e2e.js) ----------
  var SECRET_COLS = ['tasks', 'notes', 'memories', 'history', 'chats', 'approvals', 'bills', 'expenses', 'saved', 'vault'];   // usage (token counts only) stays readable
  function isStamp(v) { return !!v && typeof v === 'object' && !v.toMillis && !Array.isArray(v) && !!(v._methodName || (v.constructor && /FieldValue/i.test(v.constructor.name))); }
  function plainKey(name, k) { return k === 'createdAt' || k === 'updatedAt' || (name === 'approvals' && k === 'status'); }   // times (to sort) and the approval status stay readable
  function aadOf(name, id) { return S.user.uid + '|' + name + '|' + id; }
  function guardLocked() { if (E2E.on() && !E2E.ready()) throw new Error('Your data is locked. Unlock it first.'); }
  async function pack(name, id, obj) {
    guardLocked(); if (!E2E.on()) return obj;
    var plain = {}, sec = {};
    Object.keys(obj).forEach(function (k) { var v = obj[k]; if (plainKey(name, k)) plain[k] = v; else sec[k] = isStamp(v) ? Date.now() : (v && v.toMillis ? v.toMillis() : v); });
    plain.enc = await E2E.enc(sec, aadOf(name, id)); return plain;
  }
  async function wAdd(name, obj) { var ref = col(name).doc(); await ref.set(await pack(name, ref.id, obj)); return ref; }
  async function wPatch(name, id, patch) {
    if (!E2E.on()) return col(name).doc(id).update(patch);
    guardLocked();
    var plain = {}, sec = {}, hasSec = false;
    Object.keys(patch).forEach(function (k) { if (plainKey(name, k)) plain[k] = patch[k]; else { sec[k] = isStamp(patch[k]) ? Date.now() : patch[k]; hasSec = true; } });
    if (!hasSec) return col(name).doc(id).update(plain);
    var cur = (S[name] || []).filter(function (x) { return x.id === id; })[0];
    if (!cur || !cur._e) throw new Error('This item is still being protected. Try again in a moment.');
    var body = {}; Object.keys(cur).forEach(function (k) { if (k !== 'id' && k !== '_e' && k !== '_bad' && !plainKey(name, k)) body[k] = cur[k]; });
    Object.keys(sec).forEach(function (k) { body[k] = sec[k]; });
    plain.enc = await E2E.enc(body, aadOf(name, id));
    return col(name).doc(id).update(plain);
  }
  var BAD = { title: '(could not unlock)', text: '', name: '(could not unlock)', label: '(could not unlock)', summary: '(could not unlock)', item: '(could not unlock)', store: '', warranty: '', returns: '', role: 'assistant', amount: 0, price: 0, kind: 'bill', repeat: 'once', dueAt: 0, paidThrough: 0, done: false, cat: 'Other' };
  async function openDoc(name, d) {
    if (d.exists === false) return null;
    var o = d.data(); o.id = d.id; if (o.createdAt === null) o.createdAt = Date.now();
    if (typeof o.enc === 'string') {
      try { var inner = await E2E.dec(o.enc, aadOf(name, d.id)); delete o.enc; Object.keys(inner).forEach(function (k) { o[k] = inner[k]; }); o._e = 1; }
      catch (e) { delete o.enc; Object.keys(BAD).forEach(function (k) { if (o[k] === undefined) o[k] = BAD[k]; }); o._bad = 1; S.badCount = (S.badCount || 0) + 1; }
    }
    return o;
  }
  async function readBack(name, ref) { return openDoc(name, await ref.get({ source: 'server' })); }
  function keysRef() { return db.collection('users').doc(S.user.uid).collection('keys').doc('main'); }
  // Changing or removing the encryption key needs a fresh sign-in (the database rules check this too). So someone who only got hold of an open,
  // older session cannot switch encryption off, swap the key or lock you out. Asks for the account password again (or the Google pop-up).
  function askPassword() {
    return new Promise(function (resolve) {
      var inp = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Account password', 'aria-label': 'Account password' }), msg = h('p', { class: 'err', text: '' });
      var ov = h('div', { style: 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:20px' });
      function end(v) { try { ov.remove(); } catch (e) { /* gone */ } resolve(v); }
      var ok = h('button', { text: 'Confirm', onclick: function () { if (!inp.value) { msg.textContent = 'Type your password.'; return; } end(inp.value); } }), no = h('button', { class: 'linkbtn', text: 'Cancel', onclick: function () { end(null); } });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') ok.click(); });
      ov.appendChild(h('div', { class: 'card stack', style: 'max-width:380px;width:100%' }, h('b', { text: 'Confirm it is you' }), h('p', { class: 'mute', text: 'For your safety, type your account password again before changing or removing your encryption.' }), inp, msg, ok, no));
      document.body.appendChild(ov); setTimeout(function () { try { inp.focus(); } catch (e) { /* ignore */ } }, 50);
    });
  }
  async function freshLogin() {
    try { var r0 = await S.user.getIdTokenResult(true); if (Date.now() - Date.parse(r0.authTime) < 200000) return true; } catch (e) { /* ask below */ }
    var viaGoogle = (S.user.providerData || []).some(function (p) { return p && p.providerId === 'google.com'; });
    if (viaGoogle) await S.user.reauthenticateWithPopup(new firebase.auth.GoogleAuthProvider());
    else {
      var pw = await askPassword(); if (!pw) throw new Error('Cancelled. Nothing was changed.');
      try { await S.user.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(S.user.email, pw)); } catch (e) { throw new Error('That password is not right. Nothing was changed.'); }
    }
    await S.user.getIdToken(true); return true;
  }
  function finRef() { return db.collection('users').doc(S.user.uid).collection('settings').doc('finance'); }

  // ---------- the action pipeline: do it, read it back from the server, then write it to the history ----------
  async function record(type, summary, status, via) {
    try { await wAdd('history', { type: type, summary: String(summary).slice(0, 300), status: status, via: String(via || 'you').slice(0, 30), createdAt: SV() }); } catch (e) { /* history is best effort */ }
  }
  async function perform(a, via) {
    var g = a.args || {};
    try {
      if (a.type === 'task.create') {
        var ref = await wAdd('tasks', { title: g.title, done: false, dueAt: g.dueAt || null, remindAt: g.remindAt || null, reminded: false, source: String(via).slice(0, 30), createdAt: SV() });
        var back = await readBack('tasks', ref);
        if (!back || back.title !== g.title) throw new Error('could not confirm');
        await record(a.type, 'Created task: ' + g.title + (g.remindAt ? ' (reminder ' + fmt(g.remindAt) + ')' : g.dueAt ? ' (due ' + fmt(g.dueAt) + ')' : ''), 'verified', via);
        if (via !== 'quick command') TALK.confirm('Task added: ' + g.title + (g.remindAt ? '. Reminder set.' : '.'));
      } else if (a.type === 'task.complete') {
        await wPatch('tasks', g.id, { done: true, doneAt: SV() });
        var tb = await readBack('tasks', col('tasks').doc(g.id)); if (!tb || tb.done !== true) throw new Error('could not confirm');
        await record(a.type, 'Completed task: ' + tb.title, 'verified', via);
        if (via !== 'quick command') TALK.confirm('Task completed.');
      } else if (a.type === 'note.create') {
        var nref = await wAdd('notes', { title: g.title || '', text: g.text, source: String(via).slice(0, 30), createdAt: SV() });
        var nb = await readBack('notes', nref);
        if (!nb || nb.text !== g.text) throw new Error('could not confirm');
        await record(a.type, 'Saved a note: ' + g.text.slice(0, 80), 'verified', via);
        if (via !== 'quick command') TALK.confirm('Note added.');
      } else if (a.type === 'memory.propose') {
        await wAdd('approvals', { text: g.text, status: 'pending', via: String(via).slice(0, 30), createdAt: SV() });
        await record(a.type, 'Waiting for your approval to remember: ' + g.text, 'pending', via);
        if (via !== 'quick command') TALK.confirm('I need your approval to remember that.');
      }
      return true;
    } catch (e) { await record(a.type, 'Could not do it (' + nice(e) + ')', 'failed', via); TALK.confirm('Sorry, that did not work.'); return false; }
  }
  async function approve(ap) {
    try {
      var ref = await wAdd('memories', { text: ap.text, source: 'approved', createdAt: SV() });
      var back = await ref.get({ source: 'server' }); if (!back.exists) throw new Error('could not confirm');
      await wPatch('approvals', ap.id, { status: 'approved' });
      await record('memory.save', 'Saved to memory: ' + ap.text, 'verified', 'you');
    } catch (e) { S.notice = nice(e); render(); }
  }
  async function reject(ap) {
    try { await wPatch('approvals', ap.id, { status: 'rejected' }); await record('memory.save', 'You said no to remembering: ' + ap.text, 'rejected', 'you'); } catch (e) { S.notice = nice(e); render(); }
  }

  // ---------- chat ----------
  async function sendChat(text) {
    text = text.trim(); if (!text || S.busy || S.locked) return;
    var vox = !!S.vox; S.vox = false;
    S.busy = true; S.draft.chat = ''; S.notice = ''; render();
    var relNotes = relevantNotes(text), recent = S.chats.slice(0, 8).reverse().map(function (c) { return { role: c.role, text: c.text }; });
    wAdd('chats', { role: 'user', text: text.slice(0, 2000), createdAt: SV() }).catch(function (e) { S.notice = nice(e); render(); });
    var out, status = 0, ctl = ('AbortController' in window) ? new AbortController() : null; S.ctl = ctl;
    try {
      var tok = await S.user.getIdToken();
      var r = await fetch(API + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok }, signal: ctl ? ctl.signal : undefined, body: JSON.stringify({
        text: text, voice: vox, tz: new Date().getTimezoneOffset(),
        context: { vault: relevantVault(text), notes: relNotes, memories: S.memories.slice(0, 40).map(function (m) { return { text: m.text }; }), tasks: S.tasks.slice(0, 60).map(function (t) { return { id: t.id, title: t.title, done: !!t.done, dueAt: t.dueAt || null }; }), recent: recent } }) });
      status = r.status; out = await r.json();
    } catch (e) { out = (e && e.name === 'AbortError') ? { aborted: true } : { error: 'network', message: 'I could not reach the assistant. Check your connection and try again.' }; }
    S.ctl = null;
    if (out && out.tokens) S.tokens = out.tokens;
    if (out.aborted) { S.busy = false; render(); return; }
    (out.spent || []).forEach(function (u) { col('usage').add({ provider: String(u.provider).slice(0, 20), model: String(u.model || '').slice(0, 60), inTok: u.inTok | 0, outTok: u.outTok | 0, costUsd: +u.costUsd || 0, createdAt: SV() }).catch(function () { }); });
    if (out.error || !out.reply) {
      var why = status === 401 ? 'The server refused your sign-in' + (out.why ? ' (' + out.why + ')' : '') + '. Sign out and back in; if it keeps happening, send this message to support.' : (out.message || 'Something went wrong. Try again.');
      wAdd('chats', { role: 'assistant', text: why, via: 'error', createdAt: SV() }).catch(function () { /* ignore */ });
    } else {
      var via = out.via && out.via.local ? 'quick command' : (out.via && out.via.provider) || 'ai';
      if (via === 'quick command') TALK.confirm(String(out.reply)); else TALK.reply(String(out.reply));
      var trip = (out.actions || []).filter(function (a) { return a.type === 'trip.search'; })[0];
      var doc = { role: 'assistant', text: String(out.reply).slice(0, 7500), via: via, createdAt: SV() };
      if (trip && tripCard(trip.args)) doc.trip = trip.args;
      wAdd('chats', doc).catch(function () { /* ignore */ });
      S.busy = false; render();
      if (doc.trip && autoTrip()) { try { window.open(tripLinks(doc.trip)[0][1], '_blank', 'noopener'); } catch (e) { /* the buttons are still there */ } }
      for (var i = 0; i < (out.actions || []).length; i++) { if (out.actions[i].type !== 'trip.search') await perform(out.actions[i], via); }
    }
    S.busy = false; render();
  }

  // ---------- Trip search buttons: the app builds every web address itself from checked facts ----------
  function tripLinks(t) {
    var q = encodeURIComponent, n = (t.adults || 1) + (t.children || 0), rooms = Math.max(1, Math.ceil(n / 4)), L = [];
    L.push(['Google Flights', 'https://www.google.com/travel/flights?q=' + q('Flights' + (t.origin ? ' from ' + t.origin : '') + ' to ' + t.dest + ' on ' + t.depart + (t.ret ? ' through ' + t.ret : ''))]);
    if (t.ret) {
      L.push(['Google Hotels', 'https://www.google.com/travel/hotels?q=' + q('Hotels in ' + t.dest + ' from ' + t.depart + ' to ' + t.ret + ' for ' + n + ' guests')]);
      L.push(['Airbnb', 'https://www.airbnb.com/s/' + q(t.dest) + '/homes?checkin=' + t.depart + '&checkout=' + t.ret + '&adults=' + (t.adults || 1) + '&children=' + (t.children || 0)]);
      L.push(['Booking.com', 'https://www.booking.com/searchresults.html?ss=' + q(t.dest) + '&checkin=' + t.depart + '&checkout=' + t.ret + '&group_adults=' + n + '&group_children=0&no_rooms=' + rooms]);
    }
    L.push(['Things to do', 'https://www.google.com/search?q=' + q('things to do in ' + t.dest + (t.children ? ' with kids' : ''))]);
    return L;
  }
  function tripDate(d) { try { return new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); } catch (e) { return d; } }
  function tripCard(t) {
    if (!t || typeof t.dest !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.depart || '')) return null;
    var who = (t.adults || 1) + ' adult' + ((t.adults || 1) === 1 ? '' : 's') + (t.children ? ', ' + t.children + ' child' + (t.children === 1 ? '' : 'ren') : '');
    var box = h('div', { class: 'tripcard' }, h('b', { text: 'Search these exact dates' }), h('div', { class: 'mute', text: t.dest + ' · ' + tripDate(t.depart) + (t.ret ? ' to ' + tripDate(t.ret) : ' (one way)') + ' · ' + who }));
    var row = h('div', { class: 'triplinks' });
    tripLinks(t).forEach(function (l) { row.appendChild(h('a', { class: 'tripbtn', href: l[1], target: '_blank', rel: 'noopener noreferrer', text: l[0] })); });
    box.appendChild(row);
    box.appendChild(h('div', { class: 'mute fine', text: 'Prices appear on each site, not here. Check the traveler count and dates there before you book. Booking.com counts everyone as an adult here, so add the children\'s ages on that site.' }));
    return box;
  }
  function autoTrip() { try { return localStorage.getItem('vqa_autotrip') === '1'; } catch (e) { return false; } }

  // ---------- VyqilVault: purchases with the warranty and return text the person saved ----------
  var VSTOP = /^(that|this|with|have|from|what|when|does|will|need|want|bought|buy|last|month|week|year|return|returns|warranty|covered|coverage|cover|policy|refund|exchange|purchase|about|there|they|them|your|mine|much|long|many|still|under|please|can|how|the|and|for|you|are|was|did|get|got)$/;
  function relevantVault(text) {
    var words = String(text).toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length > 2 && !VSTOP.test(w); });
    if (!words.length || !S.vault.length) return [];
    function score(v) { var hay = ((v.item || '') + ' ' + (v.store || '')).toLowerCase(), sc = 0; words.forEach(function (w) { if (hay.indexOf(w) >= 0) sc++; }); return sc; }
    var hits = S.vault.map(function (v) { return { v: v, sc: score(v) }; }).filter(function (x) { return x.sc > 0; }).sort(function (a, b) { return b.sc - a.sc || (b.v.boughtAt || 0) - (a.v.boughtAt || 0); }).map(function (x) { return x.v; });
    var buys = hits.filter(function (v) { return v.kind === 'purchase'; }).slice(0, 3), out = buys.slice();
    S.vault.forEach(function (v) { if (v.kind === 'policy' && out.length < 6 && (hits.indexOf(v) >= 0 || buys.some(function (b) { return b.store.toLowerCase() === v.store.toLowerCase(); }))) out.push(v); });
    return out.slice(0, 6).map(function (v) { return { kind: v.kind, item: v.item || '', store: v.store, boughtAt: v.boughtAt || 0, price: v.price || 0, warranty: v.warranty || '', returns: v.returns || '' }; });
  }
  function viewVault() {
    var el = h('div', {}, h('h1', { text: 'Vault' }), h('p', { class: 'mute', text: 'Save purchases with the warranty and return text from your receipt or the store. Ask the AI things like "Is my fridge still under warranty?" or "Can I return the headphones?" It answers only from what you saved here and never guarantees a return or coverage.' }));
    var ed = S.vedit && S.vedit !== 'new' ? S.vault.filter(function (v) { return v.id === S.vedit; })[0] : null;
    var isPol = S.vkind === 'policy';
    var kindSel = h('select', { 'aria-label': 'Type' }, h('option', { value: 'purchase', text: 'Purchase' }), h('option', { value: 'policy', text: 'Store policy' })); kindSel.value = ed ? ed.kind : (S.vkind || 'purchase');
    kindSel.addEventListener('change', function () { S.vkind = kindSel.value; S.vedit = S.vedit || 'new'; render(); });
    var d = S.vpre || ed || {}, pol = (ed ? ed.kind : kindSel.value) === 'policy';
    var item = h('input', { placeholder: 'What you bought (for example: LG refrigerator)', maxlength: 80, 'aria-label': 'Item' }); item.value = d.item || '';
    var store = h('input', { placeholder: 'Store or maker', maxlength: 80, 'aria-label': 'Store' }); store.value = d.store || '';
    var dt = h('input', { type: 'date', 'aria-label': 'Date bought' }); dt.value = d.boughtAt ? new Date(d.boughtAt).toISOString().slice(0, 10) : '';
    var pr = h('input', { type: 'number', step: '0.01', min: '0', placeholder: 'Price (optional)', 'aria-label': 'Price' }); pr.value = d.price || '';
    var wa = h('textarea', { rows: 4, maxlength: 3000, placeholder: 'Warranty terms: paste the text from the warranty card or manual', 'aria-label': 'Warranty text' }); wa.value = d.warranty || '';
    var rt = h('textarea', { rows: 4, maxlength: 3000, placeholder: 'Return policy: paste the store\'s return policy', 'aria-label': 'Return policy text' }); rt.value = d.returns || '';
    var f = h('div', { class: 'card stack' }, h('h2', { text: ed ? 'Edit' : 'Add to Vault' }), S.vpre && S.vpre.fromScan ? h('p', { class: 'chatnote', text: 'Read from your photo by AI. It can make mistakes, so check every box before you save.' + (S.vpre.unclear ? ' The photo was hard to read, so look extra carefully.' : '') }) : null, ed ? null : kindSel, pol ? null : item, store, pol ? null : dt, pol ? null : pr, pol ? null : wa, rt,
      h('button', { text: 'Save', onclick: async function () {
        var st = store.value.trim().slice(0, 80); if (!st) { S.notice = 'Add the store or maker.'; render(); return; }
        if (!pol && !item.value.trim()) { S.notice = 'Add what you bought.'; render(); return; }
        var rec = { kind: pol ? 'policy' : 'purchase', item: pol ? '' : item.value.trim().slice(0, 80), store: st, boughtAt: (!pol && dt.value) ? new Date(dt.value + 'T12:00:00').getTime() : 0, price: pol ? 0 : Math.max(0, +pr.value || 0), warranty: pol ? '' : wa.value.trim().slice(0, 3000), returns: rt.value.trim().slice(0, 3000) };
        try {
          if (ed) { rec.updatedAt = SV(); await wPatch('vault', ed.id, rec); } else { rec.createdAt = SV(); await wAdd('vault', rec); }
          S.vedit = null; S.vkind = null; S.vpre = null; S.notice = 'Saved to your Vault.';
        } catch (e) { S.notice = nice(e); }
        render();
      } }), (S.vedit || S.vault.length === 0) ? null : null);
    if (S.vedit) { f.appendChild(h('button', { class: 'small ghost', text: 'Cancel', onclick: function () { S.vedit = null; S.vkind = null; S.vpre = null; render(); } })); el.appendChild(f); }
    else {
      el.appendChild(h('button', { text: 'Add a purchase or store policy', onclick: function () { S.vedit = 'new'; S.vpre = null; render(); } }));
      el.appendChild(scanCard());
    }
    if (S.notice) el.appendChild(h('p', { class: 'chatnote', role: 'status', text: S.notice }));
    var q = h('input', { type: 'search', placeholder: 'Search Vault', 'aria-label': 'Search Vault' }); q.value = S.vq;
    q.addEventListener('input', function () { S.vq = q.value; var pos = q.selectionStart; render(); var nq = root.querySelector('input[type=search]'); if (nq) { nq.focus(); try { nq.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } } });
    el.appendChild(q);
    var words = S.vq.toLowerCase().split(/\s+/).filter(Boolean);
    var list = S.vault.filter(function (v) { var hay = ((v.item || '') + ' ' + v.store).toLowerCase(); return words.every(function (w) { return hay.indexOf(w) >= 0; }); });
    var c = h('div', { class: 'card' }, h('h2', { text: 'Saved (' + list.length + ')' }));
    if (!list.length) c.appendChild(h('p', { class: 'mute', text: 'Nothing here yet.' }));
    list.forEach(function (v) {
      var sub = v.kind === 'policy' ? 'Store policy' : ((v.boughtAt ? 'Bought ' + new Date(v.boughtAt).toLocaleDateString() : 'Date not saved') + (v.price ? ' · $' + (+v.price).toFixed(2) : ''));
      var have = [v.warranty ? 'warranty saved' : (v.kind === 'purchase' ? 'no warranty text' : ''), v.returns ? 'return policy saved' : 'no return policy'].filter(Boolean).join(' · ');
      c.appendChild(h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 't', text: v.kind === 'policy' ? v.store : v.item + ' (' + v.store + ')' }), h('div', { class: 'mute', text: sub }), h('div', { class: 'mute', text: have })),
        h('div', { class: 'stack' }, h('button', { class: 'small ghost fit', text: 'Edit', onclick: function () { S.vedit = v.id; render(); } }),
          h('button', { class: 'small ghost fit', text: 'Delete', onclick: function () { if (confirm('Delete this from your Vault?')) col('vault').doc(v.id).delete(); } }))));
    });
    el.appendChild(c);
    el.appendChild(h('p', { class: 'mute fine', text: 'Vault text is stored only in your private area. When you ask the AI about a purchase, the matching records are sent to an AI company to answer, with emails, phone numbers and card-style numbers hidden first. Do not save card numbers or account logins here. Terms can change, so always confirm with the store or maker.' }));
    return el;
  }

  // Take or pick a photo, shrink it on the phone, have the AI read it, then let the person check the text before saving.
  var SCAN_CATS = [['receipt', 'Receipt'], ['warranty', 'Warranty or manual'], ['policy', 'Return policy']];
  function shrink(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        var q = 0.8, d = c.toDataURL('image/jpeg', q); while (d.length > 1500000 && q > 0.35) { q -= 0.15; d = c.toDataURL('image/jpeg', q); }
        if (d.length > 1500000) rej(new Error('big')); else res(d.split(',')[1]);
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('img')); };
      img.src = url;
    });
  }
  function mergeScan(f, cat) {
    var word = function (s) { return String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length > 2; }); };
    var base = { fromScan: true, unclear: f.unclear, kind: cat === 'policy' ? 'policy' : 'purchase', item: f.item, store: f.store, boughtAt: f.date ? new Date(f.date + 'T12:00:00').getTime() : 0, price: f.price, warranty: f.warranty, returns: f.returns };
    if (cat === 'policy') { base.item = ''; base.warranty = ''; return { id: null, rec: base }; }
    var iw = word(f.item), match = null;
    S.vault.forEach(function (v) { if (match || v.kind !== 'purchase' || (f.store && v.store.toLowerCase() !== f.store.toLowerCase())) return; var vw = word(v.item); if (iw.some(function (w) { return vw.indexOf(w) >= 0; })) match = v; });
    if (!match) return { id: null, rec: base };
    var j = function (a, b) { return !b ? a : (!a ? b : (a.indexOf(b) >= 0 ? a : (a + '\n\n' + b).slice(0, 3000))); };
    return { id: match.id, rec: Object.assign({}, match, { fromScan: true, unclear: f.unclear, boughtAt: match.boughtAt || base.boughtAt, price: match.price || base.price, warranty: j(match.warranty || '', f.warranty), returns: j(match.returns || '', f.returns) }) };
  }
  function scanCard() {
    var cat = S.scanCat || 'receipt', sel = h('select', { 'aria-label': 'What is in the photo' }, SCAN_CATS.map(function (c) { return h('option', { value: c[0], text: c[1] }); })); sel.value = cat;
    sel.addEventListener('change', function () { S.scanCat = sel.value; });
    var fi = h('input', { type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none', 'aria-label': 'Take or choose a photo' });
    var btn = h('button', { text: S.scanBusy ? 'Reading the photo…' : 'Take or choose a photo', disabled: S.scanBusy, onclick: function () {
      if (!sessionStorage.getItem('vq-scan-ok')) { if (!confirm('The photo is sent to an AI company to be read, then thrown away. Only the text is saved. The Assistant is not end-to-end encrypted and I cannot hide details inside a photo, so avoid showing card numbers, full addresses or logins. Continue?')) return; try { sessionStorage.setItem('vq-scan-ok', '1'); } catch (e) { /* ask again next time */ } }
      fi.click();
    } });
    fi.addEventListener('change', async function () {
      var file = fi.files && fi.files[0]; if (!file) return; var c = sel.value; S.scanCat = c; S.scanBusy = true; S.notice = ''; render();
      try {
        var b64 = await shrink(file), tok = await S.user.getIdToken();
        var r = await fetch(API + '/api/scan', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok }, body: JSON.stringify({ cat: c, mime: 'image/jpeg', image: b64 }) });
        var j = await r.json();
        if (!j.ok) { S.notice = j.message || 'The photo could not be read. You can type the details in instead.'; }
        else { var m = mergeScan(j.fields, c); S.vpre = m.rec; S.vedit = m.id || 'new'; S.vkind = m.rec.kind; S.notice = m.id ? 'Matched a purchase you already saved and added the new text to it. Check it, then save.' : ''; }
      } catch (e) { S.notice = (e && e.message === 'big') ? 'That photo is too large. Try again a little further back.' : 'The photo could not be read. Check your connection or type the details in.'; }
      S.scanBusy = false; render();
    });
    return h('div', { class: 'card stack' }, h('h2', { text: 'Add from a photo' }), h('p', { class: 'mute', text: 'Pick what the photo shows, then take it. The AI reads it into text and you check it before it is saved. The photo itself is not kept.' }), sel, btn, fi);
  }

  function relevantNotes(text) {
    var words = String(text).toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length > 3; });
    if (!words.length) return [];
    return S.notes.map(function (n) {
      var hay = ((n.title || '') + ' ' + n.text).toLowerCase(), sc = 0; words.forEach(function (w) { if (hay.indexOf(w) >= 0) sc++; });
      return { n: n, sc: sc };
    }).filter(function (x) { return x.sc > 0; }).sort(function (a, b) { return b.sc - a.sc; }).slice(0, 5).map(function (x) { return { title: x.n.title || '', text: x.n.text.slice(0, 400) }; });
  }

  // ---------- phone alerts (reminders that arrive when the app is closed) ----------
  var PUSH = (function () {
    var FLAG = 'vqa_push', last = '', timer = null;
    function flag() { try { return localStorage.getItem(FLAG) === '1'; } catch (e) { return false; } }
    function setFlag(v) { try { if (v) localStorage.setItem(FLAG, '1'); else localStorage.removeItem(FLAG); } catch (e) { /* ignore */ } }
    function supported() { return !!(window.Notification && 'serviceWorker' in navigator && 'PushManager' in window); }
    function iosNeedsInstall() { var ios = /iPhone|iPad|iPod/.test(navigator.userAgent), st = window.navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches); return ios && !st; }
    function reg() { return navigator.serviceWorker.register('sw.js').then(function () { return navigator.serviceWorker.ready; }); }
    function current() { return reg().then(function (r) { return r.pushManager.getSubscription(); }); }
    function key(b) { var x = b.replace(/-/g, '+').replace(/_/g, '/'); while (x.length % 4) x += '='; var r = atob(x), o = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
    function api(path, body) {
      if (!S.user) return Promise.reject(new Error('Please sign in again.'));
      return S.user.getIdToken().then(function (tok) { return fetch(API + '/api/push' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok }, body: JSON.stringify(body || {}) }); })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.message || ('The alerts service said no (' + (j.error || r.status) + ').')); return j; }); });
    }
    function pushPriv() { return !!(window.E2E && E2E.on()) && localStorage.getItem('vqa_pushdetail') !== '1'; }
    function build() {
      var now = Date.now() + 20000, to = Date.now() + 14 * 86400000;
      var billItems = []; S.bills.forEach(function (b) { var d = nextDue(b); if (!d) return; var amt = ' ' + cash(b.amount); [[d - 86400000, 'Bill due tomorrow'], [d, 'Bill due today']].forEach(function (p, k) { if (p[0] > now && p[0] < to) billItems.push({ id: 'bill|' + b.id + '|' + d + '|' + k, at: p[0], title: b.kind === 'subscription' ? p[1].replace('Bill', 'Renewal') : p[1], body: pushPriv() ? 'A bill is due' : String(b.name).slice(0, 120) + amt }); }); });
      return billItems.concat(S.tasks.filter(function (t) { return !t.done && t.remindAt && t.remindAt > now && t.remindAt < to; }).map(function (t) { return { id: t.id + '|' + t.remindAt, at: t.remindAt, title: 'Reminder', body: pushPriv() ? 'You have a reminder' : String(t.title).slice(0, 160) }; })).slice(0, 100);
    }
    function sync(force) {
      if (!flag() || !supported() || Notification.permission !== 'granted' || !S.user) return Promise.resolve(false);
      return current().then(function (sub) {
        if (!sub) { setFlag(false); return false; }
        var items = build(), sig = JSON.stringify(items); if (!force && sig === last) return true;
        return api('/sync', { sub: sub.toJSON(), items: items }).then(function () { last = sig; return true; });
      }).catch(function () { return false; });
    }
    function enable() {
      if (!supported()) return Promise.reject(new Error('This browser cannot receive alerts while it is closed.'));
      if (iosNeedsInstall()) return Promise.reject(new Error('On iPhone, first add this app to your Home Screen (Share, then Add to Home Screen), open it from there, and turn alerts on again.'));
      return Notification.requestPermission().then(function (p) { if (p !== 'granted') throw new Error('Alerts are blocked. Allow notifications for this site in your browser or phone settings, then try again.'); return reg(); })
        .then(function (r) { return fetch(API + '/api/push/vapid').then(function (x) { return x.json(); }).then(function (v) { if (!v.key) throw new Error(v.message || 'The alerts service is not set up yet.'); return r.pushManager.getSubscription().then(function (old) { return old || r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(v.key) }); }); }); })
        .then(function (sub) { return api('/sync', { sub: sub.toJSON(), items: build() }).then(function () { setFlag(true); last = ''; return sync(true); }); })
        .catch(function (e) { if (/Failed to fetch|NetworkError|Load failed/i.test(e && e.message)) throw new Error('Could not reach the alerts service.'); throw e; });
    }
    function disable() { return current().then(function (sub) { setFlag(false); last = ''; if (!sub) return; return api('/off', { endpoint: sub.endpoint }).catch(function () { /* ignore */ }).then(function () { return sub.unsubscribe().catch(function () { /* ignore */ }); }); }); }
    function test() { return current().then(function (sub) { if (!sub) throw new Error('Turn alerts on first.'); return api('/test', { sub: sub.toJSON() }); }); }
    return { on: function () { return flag() && window.Notification && Notification.permission === 'granted'; }, supported: supported, iosNeedsInstall: iosNeedsInstall, enable: enable, disable: disable, test: test, soon: function () { clearTimeout(timer); timer = setTimeout(function () { sync(false); }, 3000); } };
  })();

  // ---------- reminders (shown and notified while the app is open) ----------
  function dueReminders() { var n = Date.now(); return S.tasks.filter(function (t) { return !t.done && t.remindAt && t.remindAt <= n && !t.reminded; }); }
  function checkReminders() {
    var d = dueReminders(), changed = false;
    d.forEach(function (t) {
      if (!S.notified[t.id]) {
        S.notified[t.id] = 1; changed = true;
        try { if ('Notification' in window && Notification.permission === 'granted') new Notification('Reminder', { body: t.title }); } catch (e) { /* ignore */ }
      }
    });
    if (changed && S.tab === 'home') render();
  }
  setInterval(function () { if (S.user) checkReminders(); }, 20000);

  // ---------- views ----------
  // ---------- money and date helpers ----------
  function dayStart(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function dstr(t) { return new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); }
  function cash(n) { n = +n || 0; return '$' + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function occAt(b, i) {
    var d = new Date(b.dueAt);
    if (b.repeat === 'monthly') { var m = d.getMonth() + i, y = d.getFullYear(), last = new Date(y, m + 1, 0).getDate(); return new Date(y, m, Math.min(d.getDate(), last), d.getHours(), d.getMinutes()).getTime(); }
    if (b.repeat === 'yearly') { var y2 = d.getFullYear() + i, last2 = new Date(y2, d.getMonth() + 1, 0).getDate(); return new Date(y2, d.getMonth(), Math.min(d.getDate(), last2), d.getHours(), d.getMinutes()).getTime(); }
    return b.dueAt;
  }
  function nextDue(b) {
    if (!b.dueAt) return null;
    if (b.repeat !== 'monthly' && b.repeat !== 'yearly') return (b.paidThrough && b.paidThrough >= b.dueAt) ? null : b.dueAt;
    var floor = b.kind === 'subscription' ? dayStart(Date.now()) : (b.paidThrough ? b.paidThrough + 1 : 0);
    for (var i = 0; i < 1500; i++) { var o = occAt(b, i); if (o >= floor) return o; }
    return null;
  }
  function billOn(b, ds) {
    var de = ds + 86400000, d0 = new Date(b.dueAt), d1 = new Date(ds), i;
    if (b.repeat === 'monthly') i = (d1.getFullYear() - d0.getFullYear()) * 12 + d1.getMonth() - d0.getMonth();
    else if (b.repeat === 'yearly') i = d1.getFullYear() - d0.getFullYear(); else return b.dueAt >= ds && b.dueAt < de;
    if (i < 0) return false; var o = occAt(b, i); return o >= ds && o < de;
  }
  function perMonth(b) { return b.repeat === 'yearly' ? (b.amount || 0) / 12 : (b.amount || 0); }
  function dueLabel(t) {
    var d = Math.round((dayStart(t) - dayStart(Date.now())) / 86400000);
    return d < 0 ? 'Overdue by ' + (-d) + ' day' + (d === -1 ? '' : 's') : d === 0 ? 'Due today' : d === 1 ? 'Due tomorrow' : 'Due ' + dstr(t);
  }
  function greeting() { var hr = new Date().getHours(); return hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'; }
  function openChat(text) { if (S.tab !== 'chat') S.from = S.tab; S.tab = 'chat'; S.notice = ''; render(); window.scrollTo(0, document.body.scrollHeight); if (text) sendChat(text); }
  function go(tab, sub) { S.tab = tab; if (sub) S.sub = sub; S.notice = ''; render(); window.scrollTo(0, 0); }
  function seg(opts, cur, fn) { return h('div', { class: 'seg' }, opts.map(function (o) { return h('button', { class: cur === o[0] ? 'on' : '', text: o[1], onclick: function () { fn(o[0]); } }); })); }
  function pageHead(title, ic, right) { return h('div', { class: 'pagehead' }, h('span', { class: 'bigico' }, icon(ic)), h('h1', { text: title }), right || null); }
  function tile(ic, label, fn, cls) { var b = h('button', { class: 'tile ' + (cls || ''), onclick: fn }, h('span', { class: 'tico' }, icon(ic)), h('span', { class: 'tl', text: label })); return b; }

  // ---------- voice: the browser's own speech-to-text (used only as a backup, and for the hands-free "AI" wake word) ----------
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function voiceBrowser(onText) {
    if (!SR) { S.notice = 'Voice input is not supported in this browser. Chrome on Android works best.'; render(); return; }
    // Keeps listening through pauses: it restarts itself when the browser stops it, and only sends after a long silence or when you tap Done.
    var rec = null, fin = '', interim = '', done = false, silenceT = null, startedAt = Date.now(), restarts = 0, SILENCE = 3500;
    HF.pause('voice'); TALK.stop();
    var live = h('div', { class: 'live', text: '' }), vt = h('div', { class: 'vtitle', text: 'Listening...' });
    function text() { return (fin + ' ' + interim).replace(/\s+/g, ' ').trim(); }
    var doneBtn = h('button', { class: 'vdone', text: 'Done', onclick: function () { finish(true); } });
    var ov = h('div', { class: 'voice', role: 'dialog', 'aria-label': 'Listening' }, vt, live,
      h('div', { class: 'mic' }, h('div', { class: 'ring' }), h('div', { class: 'ring r2' }), h('span', { class: 'micico' }, icon('mic'))),
      doneBtn,
      h('p', { class: 'vnote', text: 'Take your time. It keeps listening through pauses. Tap Done when you finish. Your browser turns your voice into text with its own speech service; nothing is saved as audio here.' }),
      h('button', { class: 'xbtn', 'aria-label': 'Cancel', text: '\u00d7', onclick: function () { finish(false); } }));
    document.body.appendChild(ov);
    function bump() { clearTimeout(silenceT); if (text()) silenceT = setTimeout(function () { finish(true); }, SILENCE); }
    function finish(send) { if (done) return; done = true; clearTimeout(silenceT); if (rec) { rec.onend = null; rec.onerror = null; rec.onresult = null; try { rec.abort(); } catch (e) { /* ignore */ } } ov.remove(); HF.resume('voice'); var t = text(); if (send && t) { TALK.ack(); onText(t); } }
    function begin() {
      if (done) return;
      rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 1;
      rec.onresult = function (e) {
        interim = '';
        for (var k = e.resultIndex; k < e.results.length; k++) { var r = e.results[k]; if (r.isFinal) fin += ' ' + r[0].transcript; else interim += r[0].transcript; }
        live.textContent = text(); bump();
      };
      rec.onerror = function (e) {
        var c = e && e.error;
        if (c === 'not-allowed' || c === 'service-not-allowed') { finish(false); S.notice = 'Allow the microphone for this site to use voice.'; render(); return; }
        if (c === 'audio-capture') { finish(false); S.notice = 'No microphone was found.'; render(); return; }
        // no-speech, network blips and aborted: just keep going
      };
      rec.onend = function () {
        if (done) return;
        if (interim) { fin += ' ' + interim; interim = ''; }
        if (!text() && Date.now() - startedAt > 12000) { finish(false); S.notice = 'I did not hear anything. Try again.'; render(); return; }
        if (++restarts > 60) { finish(true); return; }
        setTimeout(begin, 120);
      };
      try { rec.start(); } catch (err) { setTimeout(begin, 300); }
    }
    begin();
  }

  // ---------- voice typing ----------
  // The microphone records your voice and the server turns it into text (Cloudflare speech-to-text). It only stops when YOU stop:
  // after a pause you choose in Settings, or when you tap Done. It does not use the browser's speech service, which is what cut people off and beeped.
  // If the server does not have voice typing yet, or this browser cannot record, it falls back to the browser's own speech service.
  var STT = { ok: null, rate: 16000 };
  function probeStt(cb) {
    if (STT.ok !== null) { if (cb) cb(); return; }
    fetch(API + '/api/health').then(function (r) { return r.json(); }).then(function (j) { STT.ok = !!(j && j.stt); }, function () { STT.ok = null; }).then(function () { if (cb) cb(); });
  }
  function canRecord() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext)); }
  var PAUSES = [['fast', 'Fast', 1100], ['short', 'Short', 1600], ['normal', 'Normal', 2400], ['long', 'Long', 4200]];
  function pauseKey() { try { var k = localStorage.getItem('vqa_vpause'); return PAUSES.some(function (p) { return p[0] === k; }) ? k : 'short'; } catch (e) { return 'short'; } }
  function pauseMs() { var k = pauseKey(); return PAUSES.filter(function (p) { return p[0] === k; })[0][2]; }
  function setPause(k) { try { localStorage.setItem('vqa_vpause', k); } catch (e) { /* ignore */ } }
  // accuracy settings (saved on this phone only)
  var VLANGS = [['phone', 'Same as my phone'], ['en', 'English'], ['es', 'Spanish'], ['auto', 'Detect']], KNOWN_LANGS = ['en', 'es', 'fr', 'de', 'pt', 'it'];
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function langKey() { var k = lsGet('vqa_vlang'); return VLANGS.some(function (x) { return x[0] === k; }) ? k : 'phone'; }
  function langCode() {   // '' lets the speech model detect the language
    var k = langKey(); if (k === 'auto') return '';
    if (k !== 'phone') return k;
    var c = String(navigator.language || 'en').slice(0, 2).toLowerCase(); return KNOWN_LANGS.indexOf(c) >= 0 ? c : '';
  }
  function hintOn() { var v = lsGet('vqa_vhint'); return v === null ? !(window.E2E && E2E.on()) : v === '1'; }
  function reviewOn() { return lsGet('vqa_vreview') === '1'; }
  // a short list of your own words (store, bill and task names) so the speech model spells them right
  function voiceHint() {
    if (!hintOn()) return '';
    var seen = {}, out = [], len = 0;
    function add(w) { w = String(w || '').replace(/[\r\n,]+/g, ' ').trim().slice(0, 40); var k = w.toLowerCase(); if (!w || seen[k] || len + w.length + 2 > 200) return; seen[k] = 1; out.push(w); len += w.length + 2; }
    add('Vyqil'); add('VyqilPay');
    (S.bills || []).slice(0, 12).forEach(function (b) { add(b.name); });
    (S.vault || []).slice(0, 12).forEach(function (v) { add(v.store); add(v.item); });
    (S.tasks || []).filter(function (t) { return !t.done; }).slice(0, 8).forEach(function (t) { add(t.title); });
    return out.join(', ');
  }
  function voice(onText0) {
    var onText = function (t) { S.vox = true; onText0(t); };
    if (STT.ok === false || !canRecord()) { voiceBrowser(onText); return; }
    if (STT.ok === null) { probeStt(function () { if (STT.ok) voiceServer(onText); else voiceBrowser(onText); }); return; }
    voiceServer(onText);
  }
  // 16,000 samples a second, 16-bit, mono WAV from the recorded pieces
  function toWav(chunks, rate) {
    var n = 0, i, j; for (i = 0; i < chunks.length; i++) n += chunks[i].length;
    var all = new Float32Array(n), o = 0; for (i = 0; i < chunks.length; i++) { all.set(chunks[i], o); o += chunks[i].length; }
    var peak = 0; for (i = 0; i < n; i += 7) { var av = all[i] < 0 ? -all[i] : all[i]; if (av > peak) peak = av; }
    var gain = (peak > 0.004 && peak < 0.6) ? Math.min(6, 0.7 / peak) : 1;   // lifts a quiet voice, never past clipping
    if (gain !== 1) for (i = 0; i < n; i++) all[i] *= gain;
    var ratio = rate / STT.rate, len = Math.floor(n / ratio), pcm = new Int16Array(len);
    for (i = 0; i < len; i++) {
      var a = Math.floor(i * ratio), b = Math.min(n, Math.max(a + 1, Math.floor((i + 1) * ratio))), sum = 0;
      for (j = a; j < b; j++) sum += all[j];
      var v = sum / (b - a); v = v < -1 ? -1 : v > 1 ? 1 : v; pcm[i] = v < 0 ? v * 32768 : v * 32767;
    }
    var buf = new ArrayBuffer(44 + len * 2), dv = new DataView(buf);
    function w(p, s) { for (var k = 0; k < s.length; k++) dv.setUint8(p + k, s.charCodeAt(k)); }
    w(0, 'RIFF'); dv.setUint32(4, 36 + len * 2, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, STT.rate, true); dv.setUint32(28, STT.rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, len * 2, true);
    for (i = 0; i < len; i++) dv.setInt16(44 + i * 2, pcm[i], true);
    return buf;
  }
  function voiceServer(onText) {
    HF.pause('voice'); TALK.stop();
    var AC = window.AudioContext || window.webkitAudioContext, PAUSE = pauseMs(), MAXMS = 90000, NOSPEECH = 9000;
    var ctx = null, stream = null, src = null, proc = null, chunks = [], rate = 48000, done = false, heard = false, firstLoud = -1, lastLoud = -1, silentMs = 0, totalMs = 0, calMs = 0, calSum = 0, calN = 0, floor = 0.01;
    var vt = h('div', { class: 'vtitle', text: 'Listening...' }), live = h('div', { class: 'live', text: 'Speak when you are ready.' });
    var mic = h('div', { class: 'mic' }, h('div', { class: 'ring' }), h('div', { class: 'ring r2' }), h('span', { class: 'micico' }, icon('mic')));
    var doneBtn = h('button', { class: 'vdone', text: 'Done', onclick: function () { finish(true); } });
    var ov = h('div', { class: 'voice', role: 'dialog', 'aria-label': 'Listening' }, vt, live, mic, doneBtn,
      h('p', { class: 'vnote', text: 'Take your time. A short pause will not cut you off; it sends after about ' + (PAUSE / 1000).toFixed(1) + ' seconds of quiet, or when you tap Done. Your recording (and, if you allow it in Settings, a short list of your own words like store and bill names) is sent to Cloudflare\'s speech-to-text to become words. Vyqil does not keep the audio.' }),
      h('button', { class: 'xbtn', 'aria-label': 'Cancel', text: '\u00d7', onclick: function () { finish(false); } }));
    document.body.appendChild(ov);
    function release() {
      try { if (proc) { proc.onaudioprocess = null; proc.disconnect(); } } catch (e) { /* ignore */ }
      try { if (src) src.disconnect(); } catch (e) { /* ignore */ }
      try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ }
      try { if (ctx && ctx.close) ctx.close(); } catch (e) { /* ignore */ }
      proc = src = stream = ctx = null;
    }
    function leave(note) { ov.remove(); HF.resume('voice'); if (note) { S.notice = note; render(); } }
    function finish(send) {
      if (done) return; done = true; release();
      if (!send || !chunks.length || !heard) { leave(send && !heard ? 'I did not hear anything. Try again.' : ''); return; }
      TALK.ack();
      vt.textContent = 'Turning your voice into text...'; live.textContent = ''; doneBtn.remove(); mic.style.transform = '';
      // keep a little room before and after the speech: long silent tails make speech models invent words
      var from = firstLoud > 12 ? firstLoud - 6 : 0, to = Math.min(chunks.length, (lastLoud < 0 ? chunks.length : lastLoud + 8));
      var wav = toWav(chunks.slice(from, to), rate); chunks = [];
      var qs = '', lg = langCode(), hn = voiceHint(); if (lg) qs += (qs ? '&' : '?') + 'lang=' + lg; if (hn) qs += (qs ? '&' : '?') + 'hint=' + encodeURIComponent(hn);
      S.user.getIdToken().then(function (tok) {
        return fetch(API + '/api/transcribe' + qs, { method: 'POST', headers: { 'Content-Type': 'audio/wav', 'Authorization': 'Bearer ' + tok }, body: wav });
      }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j }; }); })
        .then(function (x) {
          if (x.s === 200 && x.j.ok) { var t = String(x.j.text || '').trim(); leave(t ? '' : 'I could not make out any words. Try again, a little closer to the microphone.'); if (t) onText(t); return; }
          if (x.j.error === 'no-speech') { leave('I could not hear any speech. Try again, a little closer to the microphone.'); return; }
          if (x.j.error === 'stt-not-set-up') { STT.ok = false; leave('Voice typing is not set up on the server yet, so the browser\'s own speech will be used. Tap the microphone again.'); return; }
          leave(x.j.message || (x.j.error === 'sign-in' ? 'Please sign in again.' : 'Could not turn your voice into text. Try again.'));
        }, function () { leave('Could not reach the server. Check your connection and try again.'); });
    }
    function onAudio(e) {
      if (done) return;
      var d = e.inputBuffer.getChannelData(0), n = d.length, c = new Float32Array(n), sum = 0, i;
      for (i = 0; i < n; i++) { var s = d[i]; c[i] = s; sum += s * s; }
      chunks.push(c);
      var rms = Math.sqrt(sum / n), ms = n / rate * 1000; totalMs += ms;
      if (calMs < 600) { calMs += ms; calSum += rms; calN++; floor = Math.min(0.03, calSum / calN); }   // learns the room noise in the first moments
      var thr = Math.max(0.014, floor * 2.6);
      mic.style.transform = 'scale(' + (1 + Math.min(1, rms * 9) * 0.22).toFixed(2) + ')';
      if (calMs >= 600 && rms > thr) { if (!heard) { heard = true; firstLoud = chunks.length - 1; live.textContent = 'I am listening...'; } lastLoud = chunks.length - 1; silentMs = 0; }
      else if (heard) { silentMs += ms; }
      if (heard && silentMs >= PAUSE) finish(true);
      else if (!heard && totalMs > NOSPEECH) finish(true);
      else if (totalMs > MAXMS) finish(true);
    }
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }).then(function (st) {
      if (done) { try { st.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ } return; }
      stream = st;
      try {
        ctx = new AC(); if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
        rate = ctx.sampleRate; src = ctx.createMediaStreamSource(st); proc = ctx.createScriptProcessor(4096, 1, 1);
        proc.onaudioprocess = onAudio; src.connect(proc); proc.connect(ctx.destination);
      } catch (err) { done = true; release(); leave(''); voiceBrowser(onText); }
    }, function (err) {
      var denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      done = true; release(); leave(denied ? 'Allow the microphone for this site to use voice.' : 'No microphone was found.');
    });
  }

  // ---------- talk back (reads answers and confirmations aloud with the phone's own voice) ----------
  var TALK = (function () {
    var K1 = 'vqa_talk_ai', K2 = 'vqa_talk_confirm';
    function get(k) { try { return localStorage.getItem(k) === '1'; } catch (e) { return false; } }
    function set(k, v) { try { if (v) localStorage.setItem(k, '1'); else localStorage.removeItem(k); } catch (e) { /* ignore */ } }
    function ok() { return !!(window.speechSynthesis && window.SpeechSynthesisUtterance); }
    var pill = null, cnt = 0;
    function showPill(on) {
      if (on && !pill) { pill = h('button', { class: 'stoppill', 'aria-label': 'Stop talking', text: 'Stop talking', onclick: function () { stop(); } }); document.body.appendChild(pill); }
      if (!on && pill) { pill.remove(); pill = null; }
    }
    function say(t) {
      if (!ok() || !t) return;
      try {
        var u = new SpeechSynthesisUtterance(String(t).slice(0, 700)); u.lang = navigator.language || 'en-US'; u.rate = 1.05; cnt++;
        var end = function () { cnt = Math.max(0, cnt - 1); if (!cnt) showPill(false); };
        u.onstart = function () { showPill(true); }; u.onend = end; u.onerror = end;
        window.speechSynthesis.speak(u);
      } catch (e) { /* ignore */ }
    }
    function stop() { try { if (ok()) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } cnt = 0; showPill(false); }
    function plain(md) {
      var keep = [], long = false;
      String(md).replace(/\r/g, '').split('\n').forEach(function (l) {
        if (/^\s*\|/.test(l)) { long = true; return; }
        l = l.replace(/^\s*#{1,4}\s+/, '').replace(/^\s*[-*\u2022]\s+/, '').replace(/^\s*\d+[.)]\s+/, '').replace(/[*_`#]/g, '').replace(/\u2192/g, ' to ').trim();
        if (l) keep.push(l);
      });
      var out = '', i = 0; while (i < keep.length && out.length + keep[i].length < 450) { out += (out ? ' ' : '') + keep[i] + (/[.!?:]$/.test(keep[i]) ? '' : '.'); i++; }
      if (!out && keep[0]) { out = keep[0].slice(0, 400); i = 1; }
      if (long || i < keep.length) out += ' The full answer is on your screen.';
      return out;
    }
    (function () { if (!ok()) return; try { window.speechSynthesis.getVoices(); } catch (e) { /* ignore */ } var warmed = false; function warm() { if (warmed) return; warmed = true; try { var u = new SpeechSynthesisUtterance(' '); u.volume = 0; window.speechSynthesis.speak(u); } catch (e) { /* ignore */ } } document.addEventListener('pointerdown', warm, { once: true }); })();
    return {
      supported: ok, stop: stop, speaking: function () { return cnt > 0; }, aiOn: function () { return get(K1); }, confOn: function () { return get(K2); },
      setAi: function (v) { set(K1, v); if (!v) stop(); }, setConf: function (v) { set(K2, v); },
      sayNow: function (t, cb) { if (!ok()) { if (cb) cb(); return; } stop(); try { var u = new SpeechSynthesisUtterance(String(t)); u.lang = navigator.language || 'en-US'; var d = false, fin = function () { if (d) return; d = true; showPill(false); if (cb) cb(); }; u.onstart = function () { showPill(true); }; u.onend = fin; u.onerror = fin; window.speechSynthesis.speak(u); setTimeout(fin, 6000); } catch (e) { if (cb) cb(); } },
      // Instant "I heard you": a short tone and buzz right when you stop talking, plus a spoken "Got it" when talk-back is on.
      ack: function () {
        try { if (navigator.vibrate) navigator.vibrate(25); } catch (e) { /* ignore */ }
        try { var AC = window.AudioContext || window.webkitAudioContext, c = new AC(), o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.06; o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.09); setTimeout(function () { try { c.close(); } catch (e) { /* ignore */ } }, 400); } catch (e) { /* no sound is fine */ }
        if (get(K1) && ok()) { try { window.speechSynthesis.cancel(); var u = new SpeechSynthesisUtterance('Got it.'); u.lang = navigator.language || 'en-US'; u.rate = 1.15; window.speechSynthesis.speak(u); } catch (e) { /* ignore */ } }
      },
      reply: function (text) { if (get(K1)) { stop(); say(plain(text)); } },
      confirm: function (msg) { if (get(K2)) say(msg); },
      test: function () { stop(); say('Hi, this is how I will sound.'); }
    };
  })();

  // ---------- hands-free commands (while the app is open, say "AI", "add note", "add task" ...) ----------
  var HF = window.HF = (function () {
    var KEY = 'vqa_hf', quick = null, done = {}, WAKEONLY = /^(?:hey |ok |okay )?(?:ai|a i|a\.i|eye|assistant|vyqil|(?:add |new |make |take |write )(?:a )?note|(?:add |new |create )(?:a )?(?:task|reminder)|stop)$/, rec = null, want = false, paused = {}, running = false, fails = 0, tmr = null;
    function flag() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
    function setFlag(v) { try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch (e) { /* ignore */ } }
    function norm(t) { return String(t).toLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim(); }
    // Says the question out loud, then listens for one answer (the mic is released while it talks so it never hears itself).
    var actx = null;
    function chime() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); var o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = 880; g.gain.value = 0.12; o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.09); } catch (e) { /* ignore */ } }
    function ask(q, onAnswer) {
      end(); paused.ask = 1; chime();
      var card = h('div', { class: 'voice', role: 'dialog' }, h('div', { class: 'vtitle', text: q }), h('div', { class: 'mic' }, h('div', { class: 'ring' }), h('div', { class: 'ring r2' }), h('span', { class: 'micico' }, icon('mic'))));
      document.body.appendChild(card);
      TALK.sayNow(q, function () { card.remove(); delete paused.ask; voice(onAnswer); });
    }
    function cap(x) { x = String(x); return x.charAt(0).toUpperCase() + x.slice(1); }
    function handle(raw) {
      var t = norm(raw), m;
      if (TALK.speaking() && !/^(stop|be quiet|shut up|cancel)( talking| that)?$/.test(t)) return false;
      if (/^(stop|be quiet|shut up|cancel)( talking| that)?$/.test(t)) { TALK.stop(); if (S.ctl) { try { S.ctl.abort(); } catch (e) { /* ignore */ } } return true; }
      if ((m = /^(?:hey |ok |okay )?(?:ai|a i|a\.i|eye|assistant|vyqil)(?: (.+))?$/.exec(t))) { if (m[1]) openChat(m[1]); else ask('What can I help you with?', function (x) { openChat(x); }); return true; }
      if ((m = /^(?:add |new |make |take |write )(?:a )?note(?: (?:that |saying )?(.+))?$/.exec(t))) {
        var addNote = function (x) { perform({ type: 'note.create', args: { text: cap(x).slice(0, 4000) } }, 'voice').then(function () { render(); }); };
        if (m[1]) addNote(m[1]); else ask('What should the note say?', addNote); return true;
      }
      if ((m = /^(?:add |new |create )(?:a )?(?:task|reminder)(?: (.+))?$/.exec(t))) { if (m[1]) sendChat('add task ' + m[1]); else ask('What is the task?', function (x) { sendChat('add task ' + x); }); return true; }
      if ((m = /^remind me (.+)$/.exec(t))) { sendChat('remind me ' + m[1]); return true; }
      if ((m = /^(?:open |go to |show )(?:my )?(home|planner|calendar|tasks|finance|bills|spending|notes|saved|settings|more)$/.exec(t))) {
        var w = m[1]; if (w === 'tasks') { S.pl = 'tasks'; go('planner'); } else if (w === 'calendar') { S.pl = 'calendar'; go('planner'); } else if (w === 'bills') { S.fin = 'bills'; go('finance'); } else if (w === 'spending') { S.fin = 'spending'; go('finance'); } else go(w);
        return true;
      }
      return false;
    }
    function begin() {
      if (!want || running || Object.keys(paused).length || !SR || document.hidden || !S.user) return;
      try {
        rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.continuous = true; rec.interimResults = true; running = true;
        rec.onresult = function (e) {
          fails = 0;
          for (var k = e.resultIndex; k < e.results.length; k++) {
            var r = e.results[k], tx = r[0].transcript;
            if (r.isFinal) { clearTimeout(quick); if (done[k] !== tx) { done[k] = tx; try { handle(tx); } catch (x) { /* ignore */ } } }
            else if (WAKEONLY.test(norm(tx))) { // a wake word on its own: act after a very short pause, without waiting for the final result
              clearTimeout(quick); (function (kk, tt) { quick = setTimeout(function () { if (done[kk] !== tt) { done[kk] = tt; try { handle(tt); } catch (x) { /* ignore */ } } }, 350); })(k, tx);
            } else clearTimeout(quick);
          }
        };
        rec.onerror = function (e) { var c = e && e.error; if (c === 'not-allowed' || c === 'service-not-allowed') { want = false; setFlag(false); S.notice = 'Hands-free needs microphone access. Allow it for this site, then turn it on again.'; } };
        rec.onend = function () { running = false; rec = null; done = {}; clearTimeout(quick); if (want) { fails++; clearTimeout(tmr); tmr = setTimeout(begin, Math.min(8000, 300 * fails)); } };
        rec.start();
      } catch (e) { running = false; }
    }
    function end() { try { if (rec) { rec.onend = null; rec.abort(); } } catch (e) { /* ignore */ } rec = null; running = false; clearTimeout(tmr); }
    document.addEventListener('visibilitychange', function () { if (document.hidden) end(); else if (want && !Object.keys(paused).length) begin(); });
    return {
      supported: function () { return !!SR; }, on: flag,
      enable: function (v) { setFlag(v); want = v; if (v) begin(); else end(); },
      sync: function () { if (flag() && !want) { want = true; } if (want && S.user) begin(); },
      pause: function (k) { paused[k || 'x'] = 1; end(); },
      resume: function (k) { delete paused[k || 'x']; if (want && !Object.keys(paused).length) { clearTimeout(tmr); tmr = setTimeout(begin, 400); } }
    };
  })();

  // ---------- timer and calculator ----------
  var TIMER = { end: 0, label: '', iv: null };
  function timerStart(mins, label) {
    TIMER.end = Date.now() + mins * 60000; TIMER.label = label || 'Timer'; clearInterval(TIMER.iv);
    TIMER.iv = setInterval(function () {
      var left = TIMER.end - Date.now(), d = document.getElementById('tdisp');
      if (left <= 0) {
        clearInterval(TIMER.iv); TIMER.end = 0; try { if (navigator.vibrate) navigator.vibrate([300, 150, 300]); } catch (e) { /* ignore */ }
        try { if ('Notification' in window && Notification.permission === 'granted') new Notification(TIMER.label + ' finished'); } catch (e) { /* ignore */ }
        S.notice = TIMER.label + ' finished.'; render(); return;
      }
      if (d) d.textContent = mmss(left);
    }, 500);
    render();
  }
  function mmss(ms) { var s = Math.max(0, Math.ceil(ms / 1000)), m = Math.floor(s / 60); s = s % 60; return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s; }
  function viewTimer(focus) {
    var el = h('div', {}, subHead(focus ? 'Focus session' : 'Timer', focus ? 'history' : 'history'));
    var c = h('div', { class: 'card center' });
    if (TIMER.end > Date.now()) {
      c.appendChild(h('div', { class: 'mute', text: TIMER.label })); c.appendChild(h('div', { class: 'bigtime', id: 'tdisp', text: mmss(TIMER.end - Date.now()) }));
      c.appendChild(h('button', { class: 'ghost', text: 'Cancel', onclick: function () { clearInterval(TIMER.iv); TIMER.end = 0; render(); } }));
    } else {
      c.appendChild(h('div', { class: 'bigtime', text: focus ? '25:00' : '00:00' }));
      var mins = focus ? [25, 45, 60] : [1, 5, 10, 15, 30];
      c.appendChild(h('div', { class: 'chips' }, mins.map(function (m) { return h('button', { class: 'pill', text: m + ' min', onclick: function () { timerStart(m, focus ? 'Focus session' : m + ' minute timer'); } }); })));
      var cu = h('input', { type: 'number', min: 1, max: 600, placeholder: 'Or type minutes', 'aria-label': 'Minutes' });
      c.appendChild(cu); c.appendChild(h('button', { text: 'Start', onclick: function () { var v = +cu.value; if (v >= 1 && v <= 600) timerStart(v, v + ' minute timer'); } }));
      c.appendChild(h('p', { class: 'mute fine', text: 'The timer runs while this page is open. For alerts when the app is closed, set a reminder instead.' }));
    }
    el.appendChild(c); return el;
  }
  var CALC = { cur: '0', acc: null, op: null, fresh: true };
  function viewCalc() {
    var el = h('div', {}, subHead('Calculator', 'history')), disp = h('div', { class: 'cdisp', text: CALC.cur });
    function press(k) {
      if (/\d|\./.test(k)) { if (CALC.fresh) { CALC.cur = k === '.' ? '0.' : k; CALC.fresh = false; } else if (!(k === '.' && CALC.cur.indexOf('.') >= 0) && CALC.cur.length < 14) CALC.cur += k; }
      else if (k === 'C') { CALC = { cur: '0', acc: null, op: null, fresh: true }; }
      else if (k === '\u00b1') { CALC.cur = String(-parseFloat(CALC.cur) || 0); }
      else if (k === '%') { CALC.cur = String(parseFloat(CALC.cur) / 100); CALC.fresh = true; }
      else { // + - x / =
        var v = parseFloat(CALC.cur);
        if (CALC.acc !== null && CALC.op && !CALC.fresh) { var a = CALC.acc; v = CALC.op === '+' ? a + v : CALC.op === '-' ? a - v : CALC.op === '\u00d7' ? a * v : (v === 0 ? NaN : a / v); }
        if (!isFinite(v)) { CALC = { cur: 'Cannot divide by 0', acc: null, op: null, fresh: true }; disp.textContent = CALC.cur; return; }
        v = Math.round(v * 1e10) / 1e10; CALC.cur = String(v); CALC.acc = v; CALC.op = k === '=' ? null : k; CALC.fresh = true;
      }
      disp.textContent = CALC.cur;
    }
    var keys = ['C', '\u00b1', '%', '/', '7', '8', '9', '\u00d7', '4', '5', '6', '-', '1', '2', '3', '+', '0', '.', '='];
    var grid = h('div', { class: 'keys' }, keys.map(function (k) { var kk = k === '/' ? '\u00f7' : k; return h('button', { class: 'key' + (/[+\-\u00d7\u00f7=]/.test(kk) ? ' op' : ''), text: kk, onclick: function () { press(k === '/' ? '/' : k); } }); }));
    el.appendChild(h('div', { class: 'card' }, disp, grid)); return el;
  }
  function subHead(title) { return h('div', { class: 'subhead' }, h('button', { class: 'back', 'aria-label': 'Back', onclick: function () { go('more'); } }, icon('back')), h('h1', { text: title })); }

  // ---------- Home ----------
  function viewHome() {
    var el = h('div', {}), name = (S.user.displayName || S.user.email || '').split(/[ @]/)[0], ini = (name || 'V').charAt(0).toUpperCase();
    el.appendChild(h('div', { class: 'hello' }, h('div', { class: 'avatar', text: ini }), h('button', { class: 'gear', 'aria-label': 'Settings', onclick: function () { go('settings'); } }, icon('settings'))));
    el.appendChild(h('h1', { class: 'greet', text: greeting() + (name ? ', ' + name : '') + '!' }));
    el.appendChild(h('p', { class: 'sub', text: 'How can I help you today?' }));
    var ask = h('input', { placeholder: 'Ask me anything...', maxlength: 2000, 'aria-label': 'Ask Vyqil' });
    ask.addEventListener('keydown', function (e) { if (e.key === 'Enter' && ask.value.trim()) openChat(ask.value.trim()); });
    var mic = h('button', { class: 'micbtn', 'aria-label': 'Speak', onclick: function () { voice(function (t) { if (reviewOn()) { S.vox = false; S.draft.chat = t; openChat(''); } else openChat(t); }); } }, icon('mic'));
    el.appendChild(h('div', { class: 'askbar' }, ask, mic));
    if (S.notice) el.appendChild(h('p', { class: 'err', text: S.notice }));
    dueReminders().forEach(function (t) {
      el.appendChild(h('div', { class: 'banner' }, h('b', { text: 'Reminder: ' + t.title }), h('div', { class: 'mute', text: 'Was due ' + fmt(t.remindAt) }),
        h('div', { class: 'row', style: 'margin-top:8px' },
          h('button', { class: 'small', text: 'Done', onclick: function () { wPatch('tasks', t.id, { done: true, doneAt: SV(), reminded: true }).catch(function (e) { S.notice = nice(e); render(); }); } }),
          h('button', { class: 'small ghost', text: 'Snooze 10 min', onclick: function () { delete S.notified[t.id]; wPatch('tasks', t.id, { remindAt: Date.now() + 600000 }).catch(function (e) { S.notice = nice(e); render(); }); } }),
          h('button', { class: 'small ghost', text: 'Got it', onclick: function () { wPatch('tasks', t.id, { reminded: true }).catch(function (e) { S.notice = nice(e); render(); }); } }))));
    });
    if (S.approvals.length) {
      var c = h('div', { class: 'card' }, h('h2', { text: 'Needs your approval' }));
      S.approvals.forEach(function (ap) {
        c.appendChild(h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { text: 'Remember: ' + ap.text }), h('div', { class: 'mute', text: 'The assistant proposed this. Nothing is saved until you approve.' }),
          h('div', { class: 'row', style: 'margin-top:6px' }, h('button', { class: 'small', text: 'Approve', onclick: function () { approve(ap); } }), h('button', { class: 'small ghost', text: 'No', onclick: function () { reject(ap); } })))));
      });
      el.appendChild(c);
    }
    el.appendChild(h('div', { class: 'tiles' },
      tile('tasks', 'Manage Tasks', function () { S.pl = 'tasks'; go('planner'); }),
      tile('planner', 'Check Calendar', function () { S.pl = 'calendar'; go('planner'); }),
      tile('bell', 'Set a Reminder', function () { S.pl = 'tasks'; S.focusTask = true; go('planner'); }),
      tile('notes', 'Add a Note', function () { go('notes'); }),
      tile('finance', 'Review Bills', function () { S.fin = 'bills'; go('finance'); }),
      tile('more', 'More Tools', function () { go('more'); })));
    var end = new Date(); end.setHours(23, 59, 59, 999);
    var open = S.tasks.filter(function (t) { return !t.done; });
    var today = open.filter(function (t) { return t.dueAt && t.dueAt <= end.getTime(); }).sort(function (a, b) { return a.dueAt - b.dueAt; }).slice(0, 6);
    var soonBills = S.bills.map(function (b) { return { b: b, d: nextDue(b) }; }).filter(function (x) { return x.d && x.d <= Date.now() + 7 * 86400000; }).sort(function (a, b) { return a.d - b.d; }).slice(0, 4);
    var card = h('div', { class: 'card' }, h('h2', { text: "Today's priorities" }));
    if (!today.length && !soonBills.length) card.appendChild(h('p', { class: 'mute', text: 'Nothing due today. Try: "remind me to call Sam tomorrow at 3pm".' }));
    today.forEach(function (t) { card.appendChild(taskRow(t)); });
    soonBills.forEach(function (x) { card.appendChild(h('div', { class: 'item bill', onclick: function () { S.fin = 'bills'; go('finance'); } }, h('span', { class: 'bico' }, icon('finance')), h('div', { class: 'grow' }, h('div', { class: 't', text: x.b.name }), h('div', { class: 'mute' + (x.d < dayStart(Date.now()) ? ' err' : ''), text: dueLabel(x.d) })), h('b', { text: cash(x.b.amount) }))); });
    el.appendChild(card);
    el.appendChild(briefingCard());
    return el;
  }

  // ---------- Planner (tasks and calendar) ----------
  function viewPlanner() {
    var el = h('div', {}, pageHead('Planner', 'planner'));
    el.appendChild(seg([['tasks', 'Tasks'], ['calendar', 'Calendar']], S.pl, function (v) { S.pl = v; render(); }));
    el.appendChild(S.pl === 'calendar' ? calendarView() : viewTasks());
    return el;
  }
  function viewTasks() {
    var el = h('div', {});
    var tin = h('input', { placeholder: 'Add a task or reminder', maxlength: 200, 'aria-label': 'New task' }), din = h('input', { type: 'datetime-local', 'aria-label': 'Due or reminder time (optional)' });
    tin.value = S.draft.task; din.value = S.draft.due;
    tin.addEventListener('input', function () { S.draft.task = tin.value; }); din.addEventListener('input', function () { S.draft.due = din.value; });
    el.appendChild(h('div', { class: 'card' }, tin, h('div', { class: 'mute', text: 'Optional reminder time:' }), din, h('button', { text: 'Add task', onclick: async function () {
      var title = tin.value.trim(); if (!title) return;
      var when = din.value ? new Date(din.value).getTime() : null; S.draft.task = ''; S.draft.due = '';
      var args = { title: title }; if (when && isFinite(when)) { args.dueAt = when; args.remindAt = when; }
      await perform({ type: 'task.create', args: args }, 'you'); render();
    } })));
    if (S.focusTask) { S.focusTask = false; setTimeout(function () { try { tin.focus(); } catch (e) { /* ignore */ } }, 50); }
    el.appendChild(h('div', { class: 'chips scroll' }, [['all', 'All'], ['today', 'Today'], ['upcoming', 'Upcoming'], ['done', 'Completed']].map(function (f) { return h('button', { class: 'pill' + (S.tf === f[0] ? ' on' : ''), text: f[1], onclick: function () { S.tf = f[0]; render(); } }); })));
    var end = new Date(); end.setHours(23, 59, 59, 999); var e = end.getTime();
    var open = S.tasks.filter(function (t) { return !t.done; }).sort(function (a, b) { return (a.dueAt || 9e15) - (b.dueAt || 9e15); }), done = S.tasks.filter(function (t) { return t.done; });
    var list = S.tf === 'today' ? open.filter(function (t) { return t.dueAt && t.dueAt <= e; }) : S.tf === 'upcoming' ? open.filter(function (t) { return !t.dueAt || t.dueAt > e; }) : S.tf === 'done' ? done.slice(0, 50) : open.concat(done.slice(0, 20));
    var c = h('div', { class: 'card' });
    if (!list.length) c.appendChild(h('p', { class: 'mute', text: S.tf === 'done' ? 'Nothing completed yet.' : 'Nothing here.' }));
    list.forEach(function (t) { c.appendChild(taskRow(t)); });
    el.appendChild(c); return el;
  }
  function calendarView() {
    var el = h('div', {}), y = S.cal.y, m = S.cal.m, first = new Date(y, m, 1), days = new Date(y, m + 1, 0).getDate(), todayS = dayStart(Date.now());
    var title = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    function shift(n) { var d = new Date(y, m + n, 1); S.cal = { y: d.getFullYear(), m: d.getMonth() }; render(); }
    var c = h('div', { class: 'card' }, h('div', { class: 'calhead' }, h('button', { class: 'back', 'aria-label': 'Previous month', onclick: function () { shift(-1); } }, icon('back')), h('b', { text: title }), h('button', { class: 'back fwd', 'aria-label': 'Next month', onclick: function () { shift(1); } }, icon('back'))));
    var grid = h('div', { class: 'cal' });
    ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].forEach(function (d) { grid.appendChild(h('div', { class: 'dow', text: d })); });
    for (var i = 0; i < first.getDay(); i++) grid.appendChild(h('div', { class: 'blank' }));
    for (var d = 1; d <= days; d++) (function (d) {
      var ds = new Date(y, m, d).getTime(), de = ds + 86400000;
      var hasT = S.tasks.some(function (t) { return t.dueAt && t.dueAt >= ds && t.dueAt < de; }), hasB = S.bills.some(function (b) { return b.dueAt && billOn(b, ds); });
      grid.appendChild(h('button', { class: 'day' + (ds === todayS ? ' today' : '') + (ds === S.calSel ? ' sel' : ''), onclick: function () { S.calSel = ds; render(); } }, h('span', { text: String(d) }), h('span', { class: 'dots' }, hasT ? h('i', { class: 'dt' }) : null, hasB ? h('i', { class: 'db' }) : null)));
    })(d);
    c.appendChild(grid); c.appendChild(h('div', { class: 'legend' }, h('i', { class: 'dt' }), h('span', { text: 'Tasks and reminders' }), h('i', { class: 'db' }), h('span', { text: 'Bills' })));
    el.appendChild(c);
    var sel = S.calSel || todayS, se = sel + 86400000;
    var dc = h('div', { class: 'card' }, h('h2', { text: sel === todayS ? 'Today, ' + dstr(sel) : dstr(sel) }));
    var tl = S.tasks.filter(function (t) { return t.dueAt && t.dueAt >= sel && t.dueAt < se; }), bl = S.bills.filter(function (b) { return b.dueAt && billOn(b, sel); });
    if (!tl.length && !bl.length) dc.appendChild(h('p', { class: 'mute', text: 'Nothing scheduled.' }));
    tl.forEach(function (t) { dc.appendChild(taskRow(t)); });
    bl.forEach(function (b) { dc.appendChild(h('div', { class: 'item bill' }, h('span', { class: 'bico' }, icon('finance')), h('div', { class: 'grow' }, h('div', { class: 't', text: b.name }), h('div', { class: 'mute', text: (b.kind === 'subscription' ? 'Subscription' : 'Bill') + (b.repeat && b.repeat !== 'once' ? ' · ' + b.repeat : '') })), h('b', { text: cash(b.amount) }))); });
    el.appendChild(dc); return el;
  }

  // ---------- Finance (bills, subscriptions, spending) ----------
  function viewFinance() {
    var el = h('div', {}, pageHead('Finance', 'finance'));
    el.appendChild(seg([['bills', 'Bills & subscriptions'], ['spending', 'Spending']], S.fin, function (v) { S.fin = v; render(); }));
    el.appendChild(S.fin === 'spending' ? spendingView() : billsView());
    el.appendChild(h('p', { class: 'mute fine', text: 'These are your own records for planning. Nothing here is connected to your bank, and amounts are not financial advice.' }));
    return el;
  }
  function billsView() {
    var el = h('div', {}), now = Date.now(), items = S.bills.map(function (b) { return { b: b, d: nextDue(b) }; });
    var in30 = items.filter(function (x) { return x.b.kind !== 'subscription' && x.d && x.d <= now + 30 * 86400000; }).reduce(function (s, x) { return s + (x.b.amount || 0); }, 0);
    var subs = S.bills.filter(function (b) { return b.kind === 'subscription'; }).reduce(function (s, b) { return s + perMonth(b); }, 0);
    var over = items.filter(function (x) { return x.b.kind !== 'subscription' && x.d && x.d < dayStart(now); }).length;
    el.appendChild(h('div', { class: 'stats' },
      h('div', { class: 'stat' }, h('div', { class: 'mute', text: 'Bills due, next 30 days' }), h('div', { class: 'sv', text: cash(in30) })),
      h('div', { class: 'stat' }, h('div', { class: 'mute', text: 'Subscriptions / month' }), h('div', { class: 'sv', text: cash(subs) }))));
    if (over) el.appendChild(h('div', { class: 'banner' }, h('b', { text: over + ' overdue bill' + (over === 1 ? '' : 's') }), h('div', { class: 'mute', text: 'Mark them paid once you have paid them.' })));
    var nm = h('input', { placeholder: 'Name (e.g. Rent, Netflix)', maxlength: 80, 'aria-label': 'Name' }), am = h('input', { type: 'number', inputmode: 'decimal', min: 0, step: '0.01', placeholder: 'Amount', 'aria-label': 'Amount' });
    var kd = h('select', { 'aria-label': 'Type' }, h('option', { value: 'bill', text: 'Bill' }), h('option', { value: 'subscription', text: 'Subscription' }));
    var rp = h('select', { 'aria-label': 'Repeats' }, h('option', { value: 'monthly', text: 'Repeats monthly' }), h('option', { value: 'yearly', text: 'Repeats yearly' }), h('option', { value: 'once', text: 'One time' }));
    var dt = h('input', { type: 'date', 'aria-label': 'Next due date' }), msg = h('p', { class: 'err' });
    el.appendChild(h('div', { class: 'card stack' }, h('h2', { text: 'Add a bill or subscription' }), nm, h('div', { class: 'row' }, am, kd), rp, h('div', { class: 'mute', text: 'Next due date:' }), dt, msg, h('button', { text: 'Save', onclick: async function () {
      var name = nm.value.trim(), amt = parseFloat(am.value), when = dt.value ? new Date(dt.value + 'T09:00:00').getTime() : 0;
      if (!name) { msg.textContent = 'Give it a name.'; return; } if (!(amt >= 0)) { msg.textContent = 'Enter an amount.'; return; } if (!when || !isFinite(when)) { msg.textContent = 'Pick the next due date.'; return; }
      try { var r = await wAdd('bills', { name: name.slice(0, 80), amount: Math.round(amt * 100) / 100, kind: kd.value, repeat: rp.value, dueAt: when, paidThrough: 0, createdAt: SV() }); var b = await r.get({ source: 'server' }); await record('bill.create', 'Added ' + kd.value + ': ' + name + ' ' + cash(amt), b.exists ? 'verified' : 'failed', 'you'); nm.value = ''; am.value = ''; dt.value = ''; msg.textContent = ''; PUSH.soon(); TALK.confirm('Added ' + name + '.'); }
      catch (e) { msg.textContent = nice(e); }
    } })));
    var c = h('div', { class: 'card' }, h('h2', { text: 'Coming up (' + items.length + ')' }));
    if (!items.length) c.appendChild(h('p', { class: 'mute', text: 'No bills or subscriptions yet. Add your first one above.' }));
    items.slice().sort(function (a, b) { return (a.d || 9e15) - (b.d || 9e15); }).forEach(function (x) {
      var b = x.b, late = x.d && x.d < dayStart(now) && b.kind !== 'subscription';
      c.appendChild(h('div', { class: 'item bill' }, h('span', { class: 'bico' + (b.kind === 'subscription' ? ' sub' : '') }, icon('finance')),
        h('div', { class: 'grow' }, h('div', { class: 't', text: b.name }), h('div', { class: 'mute' + (late ? ' err' : ''), text: (b.kind === 'subscription' ? 'Subscription' : 'Bill') + ' · ' + (x.d ? (b.kind === 'subscription' ? 'Renews ' + dstr(x.d) : dueLabel(x.d)) : 'Paid') + (b.repeat && b.repeat !== 'once' ? ' · ' + b.repeat : '') })),
        h('div', { class: 'stack end' }, h('b', { text: cash(b.amount) }),
          (b.kind !== 'subscription' && x.d) ? h('button', { class: 'small', text: 'Mark paid', onclick: function () { wPatch('bills', b.id, { paidThrough: x.d }).then(function () { PUSH.soon(); return record('bill.paid', 'Marked paid: ' + b.name + ' ' + cash(b.amount), 'verified', 'you').then(function () { TALK.confirm('Marked paid: ' + b.name + '.'); }); }).catch(function (e) { S.notice = nice(e); render(); }); } }) : null,
          h('button', { class: 'small ghost', text: 'Delete', onclick: function () { if (confirm('Delete ' + b.name + '?')) col('bills').doc(b.id).delete().then(function () { PUSH.soon(); return record('bill.delete', 'Deleted: ' + b.name, 'verified', 'you'); }); } }))));
    });
    el.appendChild(c); return el;
  }
  var CATS = ['Food', 'Home', 'Transport', 'Fun', 'Health', 'Shopping', 'Other'];
  function spendingView() {
    var el = h('div', {}), spent = S.expenses.reduce(function (s, x) { return s + (x.amount || 0); }, 0), bud = S.budget || 0;
    var pct = bud > 0 ? Math.min(100, Math.round(spent / bud * 100)) : 0;
    var bc = h('div', { class: 'card' }, h('h2', { text: 'This month' }), h('div', { class: 'sv', text: cash(spent) + (bud ? ' of ' + cash(bud) : '') }));
    if (bud) { bc.appendChild(h('div', { class: 'bar' + (spent > bud ? ' over' : '') }, h('i', { style: 'width:' + pct + '%' }))); bc.appendChild(h('div', { class: 'mute' + (spent > bud ? ' err' : ''), text: spent > bud ? 'Over budget by ' + cash(spent - bud) : cash(bud - spent) + ' left' })); }
    var bi = h('input', { type: 'number', inputmode: 'decimal', min: 0, placeholder: 'Monthly budget', 'aria-label': 'Monthly budget' }); if (bud) bi.value = bud;
    bc.appendChild(h('div', { class: 'row', style: 'margin-top:10px' }, bi, h('button', { class: 'small fit', text: 'Set budget', onclick: function () { var v = parseFloat(bi.value); if (!(v >= 0)) return; pack('settings', 'finance', { budget: Math.round(v * 100) / 100 }).then(function (d) { return finRef().set(d); }).catch(function (e) { S.notice = nice(e); render(); }); } })));
    el.appendChild(bc);
    var lb = h('input', { placeholder: 'What was it? (e.g. Groceries)', maxlength: 80, 'aria-label': 'Expense' }), am = h('input', { type: 'number', inputmode: 'decimal', min: 0, step: '0.01', placeholder: 'Amount', 'aria-label': 'Amount' });
    var ct = h('select', { 'aria-label': 'Category' }, CATS.map(function (c) { return h('option', { value: c, text: c }); })), msg = h('p', { class: 'err' });
    el.appendChild(h('div', { class: 'card stack' }, h('h2', { text: 'Add an expense' }), lb, h('div', { class: 'row' }, am, ct), msg, h('button', { text: 'Add expense', onclick: async function () {
      var l = lb.value.trim(), a = parseFloat(am.value); if (!l) { msg.textContent = 'Say what it was.'; return; } if (!(a >= 0)) { msg.textContent = 'Enter an amount.'; return; }
      try { await wAdd('expenses', { label: l.slice(0, 80), amount: Math.round(a * 100) / 100, cat: ct.value, createdAt: SV() }); lb.value = ''; am.value = ''; msg.textContent = ''; } catch (e) { msg.textContent = nice(e); }
    } })));
    var by = {}; S.expenses.forEach(function (x) { by[x.cat || 'Other'] = (by[x.cat || 'Other'] || 0) + (x.amount || 0); });
    var c = h('div', { class: 'card' }, h('h2', { text: 'Expenses this month (' + S.expenses.length + ')' }));
    Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }).forEach(function (k) { c.appendChild(h('span', { class: 'chip', text: k + ' ' + cash(by[k]) })); });
    if (!S.expenses.length) c.appendChild(h('p', { class: 'mute', text: 'No expenses yet this month.' }));
    S.expenses.slice().sort(function (a, b) { return ms(b.createdAt) - ms(a.createdAt); }).slice(0, 40).forEach(function (x) {
      c.appendChild(h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 't', text: x.label }), h('div', { class: 'mute', text: (x.cat || 'Other') + ' · ' + dstr(ms(x.createdAt)) })), h('b', { text: cash(x.amount) }), h('button', { class: 'small ghost fit', 'aria-label': 'Delete', text: '\u00d7', onclick: function () { col('expenses').doc(x.id).delete(); } })));
    });
    el.appendChild(c); return el;
  }

  // ---------- More ----------
  function viewMore() {
    var el = h('div', {}, pageHead('More', 'more'));
    if (S.notice) el.appendChild(h('p', { class: 'err', text: S.notice }));
    el.appendChild(h('h2', { class: 'sect', text: 'Smart tools' }));
    el.appendChild(h('div', { class: 'tiles' }, tile('timer', 'Timer', function () { go('timer'); }), tile('bell', 'Add Reminder', function () { S.pl = 'tasks'; S.focusTask = true; go('planner'); }),
      tile('notes', 'Quick Note', function () { go('notes'); }), tile('calc', 'Calculator', function () { go('calc'); }), tile('focus', 'Focus Session', function () { go('focus'); }), tile('ai', 'Ask AI', function () { openChat(); })));
    el.appendChild(h('h2', { class: 'sect', text: 'Your space' }));
    var rows = [['notes', 'Notes', 'Search and edit what you saved', 'notes'], ['memory', 'Memory', 'What the assistant remembers about you', 'memory'], ['history', 'Action history', 'Everything the assistant did, verified', 'history'], ['vault', 'Vault', 'Purchases, warranties and return policies', 'notes'], ['saved', 'Saved', 'Itineraries and answers you saved', 'notes'], ['settings', 'Settings', 'Phone alerts, privacy, your data', 'settings']];
    el.appendChild(h('div', { class: 'card list' }, rows.map(function (r) { return h('button', { class: 'lrow', onclick: function () { go(r[0]); } }, h('span', { class: 'lico' }, icon(r[3])), h('span', { class: 'ltxt' }, h('b', { text: r[1] }), h('small', { text: r[2] })), h('span', { class: 'chev' }, icon('chev'))); })));
    return el;
  }
  function briefingCard() {
    var d0 = new Date(); d0.setHours(0, 0, 0, 0); var ds = d0.getTime(), de = ds + 86400000, we = ds + 8 * 86400000, now = Date.now();
    var ot = S.tasks.filter(function (t) { return !t.done; });
    var over = ot.filter(function (t) { return t.dueAt && t.dueAt < ds; }), today = ot.filter(function (t) { return t.dueAt && t.dueAt >= ds && t.dueAt < de; }), soon = ot.filter(function (t) { return t.dueAt && t.dueAt >= de && t.dueAt < we; }), nod = ot.filter(function (t) { return !t.dueAt; });
    var c = h('div', { class: 'card' }, h('h2', { text: 'Your day' }));
    function block(label, list, cls) {
      if (!list.length) return;
      c.appendChild(h('div', { class: 'mute ' + (cls || ''), style: 'margin-top:8px', text: label + ' (' + list.length + ')' }));
      list.slice().sort(function (a, b) { return (a.dueAt || 0) - (b.dueAt || 0); }).slice(0, 5).forEach(function (t) { c.appendChild(h('div', { text: '• ' + t.title + (t.dueAt ? ' · ' + fmt(t.dueAt) : '') })); });
    }
    block('Overdue', over, 'err'); block('Today', today); block('Next 7 days', soon);
    if (!over.length && !today.length && !soon.length) c.appendChild(h('p', { class: 'mute', text: ot.length ? 'Nothing is scheduled for the next week.' : 'Nothing is open. A free day.' }));
    var extra = [];
    if (nod.length) extra.push(nod.length + ' task' + (nod.length === 1 ? '' : 's') + ' with no date');
    var td = S.tasks.filter(function (t) { return t.done && t.doneAt && ms(t.doneAt) >= ds; }).length; if (td) extra.push(td + ' finished today');
    if (S.notes.length) extra.push(S.notes.length + ' note' + (S.notes.length === 1 ? '' : 's'));
    if (extra.length) c.appendChild(h('p', { class: 'mute', style: 'margin-top:10px', text: extra.join(' · ') }));
    return c;
  }
  function taskRow(t) {
    return h('div', { class: 'item' + (t.done ? ' done' : '') },
      h('input', { type: 'checkbox', checked: t.done ? true : false, 'aria-label': 'Done', onchange: function (e) { wPatch('tasks', t.id, e.target.checked ? { done: true, doneAt: SV() } : { done: false, reminded: false }).then(function () { if (e.target.checked) TALK.confirm('Task completed.'); }).catch(function (x) { S.notice = nice(x); render(); }); } }),
      h('div', { class: 'grow' }, h('div', { class: 't', text: t.title }), (t.dueAt ? h('div', { class: 'mute', text: (t.remindAt ? 'Reminder ' : 'Due ') + fmt(t.dueAt) }) : null)),
      h('button', { class: 'small ghost fit', text: 'Delete', onclick: function () { if (confirm('Delete this task?')) col('tasks').doc(t.id).delete().then(function () { return record('task.delete', 'Deleted task: ' + t.title, 'verified', 'you'); }); } }));
  }

  // ---------- look and feel helpers ----------
  var ICONS = {
    home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    tasks: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>',
    notes: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    memory: '<path d="M12 3a6 6 0 0 0-6 6c0 2 1 3 2 4v3h8v-3c1-1 2-2 2-4a6 6 0 0 0-6-6zM9 20h6"/>',
    history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
    send: '<path d="M5 12l14-7-5 15-3-6z"/>',
    planner: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17M9 15l2 2 4-4"/>',
    ai: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    finance: '<path d="M4 7a2 2 0 0 1 2-2h11v4"/><path d="M4 7v11a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H6a2 2 0 0 1-2-2z"/><circle cx="16" cy="14.5" r="1.2"/>',
    more: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    chev: '<path d="M9 5l7 7-7 7"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>',
    calc: '<rect x="5" y="3" width="14" height="18" rx="3"/><path d="M8 7h8M8 12h2M12 12h4M8 16h2M12 16h4"/>',
    focus: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>'
  };
  function icon(n) { var d = document.createElement('span'); d.className = 'ico'; d.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[n] || '') + '</svg>'; return d; }
  function inline(parent, txt) {
    String(txt).replace(/\u2192|\u27a1\ufe0f?/g, '->').split(/(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`)/g).forEach(function (p) {
      if (!p) return;
      if (/^(\*\*[^*]+\*\*|__[^_]+__)$/.test(p)) parent.appendChild(h('strong', { text: p.slice(2, -2) }));
      else if (/^`[^`]+`$/.test(p)) parent.appendChild(h('code', { text: p.slice(1, -1) }));
      else parent.appendChild(document.createTextNode(p.replace(/\*/g, '')));
    });
  }
  function md(text) {
    var box = h('div', { class: 'md' }), list = null, para = [], tbl = null, trows = [], tdiv = false;
    function flushT() { if (!trows.length) return; var w = h('div', { class: 'tscroll' }), t = h('table'), hd = tdiv ? trows[0] : null, body = tdiv ? trows.slice(1) : trows; if (hd) { var th = h('thead'), hr = h('tr'); hd.forEach(function (c) { var e = h('th'); inline(e, c); hr.appendChild(e); }); th.appendChild(hr); t.appendChild(th); } var tb = h('tbody'); body.forEach(function (r) { var tr = h('tr'); r.forEach(function (c) { var e = h('td'); inline(e, c); tr.appendChild(e); }); tb.appendChild(tr); }); t.appendChild(tb); w.appendChild(t); box.appendChild(w); trows = []; tdiv = false; }
    function flushP() { if (para.length) { var p = h('p'); inline(p, para.join(' ')); box.appendChild(p); para = []; } }
    function endList() { flushT(); list = null; tbl = null; }
    String(text).replace(/\r/g, '').split('\n').forEach(function (raw) {
      var line = raw.replace(/\s+$/, ''), m;
      if (!line.trim()) { flushP(); endList(); return; }
      if (/^\s*\|?[\s:|-]{3,}\|?\s*$/.test(line) && line.indexOf('-') >= 0) { if (trows.length === 1) tdiv = true; return; } // table divider row
      if ((m = /^\s*#{1,4}\s+(.*)$/.exec(line))) { flushP(); endList(); var hh = h('h4'); inline(hh, m[1].replace(/\*\*/g, '')); box.appendChild(hh); return; }
      if ((m = /^\s*\*\*([^*]{2,70})\*\*:?\s*$/.exec(line))) { flushP(); endList(); var hb = h('h4'); inline(hb, m[1]); box.appendChild(hb); return; }
      if (/^\s*\|.*\|\s*$/.test(line)) { flushP(); list = null; trows.push(line.trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); })); return; }
      flushT();
      if ((m = /^\s*(?:[-*\u2022\u25aa\u25cf])\s+(.*)$/.exec(line))) { flushP(); tbl = null; if (!list || list.tagName !== 'UL') { list = h('ul'); box.appendChild(list); } var li = h('li'); inline(li, m[1]); list.appendChild(li); return; }
      if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) { flushP(); tbl = null; if (!list || list.tagName !== 'OL') { list = h('ol'); box.appendChild(list); } var lo = h('li'); inline(lo, m[1]); list.appendChild(lo); return; }
      if (/^\s*[-_*]{3,}\s*$/.test(line)) { flushP(); endList(); box.appendChild(h('hr')); return; }
      endList(); para.push(line.trim());
    });
    flushP(); flushT(); return box;
  }
  function viewChat() {
    var el = h('div', { class: 'chatview' }, h('div', { class: 'chathead' }, S.from ? h('button', { class: 'back', 'aria-label': 'Back', onclick: function () { go(S.from); S.from = null; } }, icon('back')) : null, h('span', { class: 'aibadge' }, icon('ai')), h('h1', { text: 'Vyqil AI' })));
    if (S.notice) el.appendChild(h('p', { class: 'chatnote', role: 'status', text: S.notice }));
    var list = S.chats.slice().reverse();
    if (!list.length) {
      el.appendChild(h('div', { class: 'empty' }, h('div', { class: 'big', text: 'How can I help?' }), h('p', { class: 'mute', text: 'Plan a trip, draft a message, or run a quick command like "add task buy milk".' })));
      var sug = h('div', { class: 'sugs' });
      ['Plan a 5-day trip to Fiji for 3 people', 'Remind me to call the dentist tomorrow at 9am', 'What do I have to do today?', 'Help me write a polite follow-up email'].forEach(function (q) { sug.appendChild(h('button', { class: 'sug', text: q, onclick: function () { sendChat(q); } })); });
      el.appendChild(sug);
    }
    list.forEach(function (m) {
      if (m.role === 'assistant') el.appendChild(h('div', { class: 'msg assistant' + (m.via === 'error' ? ' bad' : '') }, md(m.text), tripCard(m.trip), (m.via && m.via !== 'error') ? h('div', { class: 'via', text: m.via === 'quick command' ? 'Quick command' : 'Vyqil Assistant' }) : null, (m.via && m.via !== 'error' && m.via !== 'quick command' && String(m.text).length > 120) ? h('button', { class: 'small ghost savebtn', text: 'Save', onclick: function (ev) { var b = ev.currentTarget; saveAnswer(m.text).then(function () { b.textContent = 'Saved'; b.disabled = true; }, function () { b.textContent = 'Could not save'; }); } }) : null));
      else el.appendChild(h('div', { class: 'msg user', text: m.text }));
    });
    if (S.busy) el.appendChild(h('div', { class: 'msg assistant' }, h('div', { class: 'typing' }, h('i'), h('i'), h('i')), h('div', { class: 'mute fine', text: 'Got it. Working on it...' }), h('button', { class: 'small ghost stopreq', text: 'Stop', onclick: function () { TALK.stop(); if (S.ctl) { try { S.ctl.abort(); } catch (e) { /* ignore */ } } } })));
    if (list.length >= 2 && !S.busy) {
      el.appendChild(h('div', { class: 'newrow' },
        h('button', { class: 'small', text: 'Save & start new conversation', onclick: function () { newChat(true); } }),
        h('button', { class: 'small ghost', text: 'Discard & start new conversation', onclick: function () { if (confirm('Discard this conversation? It will be deleted and cannot be brought back.')) newChat(false); } })));
    }
    var ml = meterLine(); if (ml) el.appendChild(ml);
    var ta = h('textarea', { placeholder: 'Message Vyqil', maxlength: 2000, rows: 1, 'aria-label': 'Message' }); ta.value = S.draft.chat;
    function grow() { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; }
    ta.addEventListener('input', function () { S.draft.chat = ta.value; grow(); });
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(ta.value); } });
    var sb = h('button', { class: 'sendbtn', 'aria-label': 'Send', disabled: S.busy, onclick: function () { sendChat(ta.value); } }); sb.appendChild(icon('send'));
    var mb = h('button', { class: 'micbtn', 'aria-label': 'Speak', onclick: function () { voice(function (t) { if (reviewOn()) { S.vox = false; S.draft.chat = ((S.draft.chat || '') + ' ' + t).trim(); render(); } else sendChat(t); }); } }, icon('mic'));
    el.appendChild(h('div', { class: 'composer' }, h('div', { class: 'composer-in' }, mb, ta, sb)));
    setTimeout(grow, 0);
    el.appendChild(h('p', { class: 'mute fine', text: 'Do not type passwords, bank logins or card numbers. Quick commands like "add task" stay on our server. Other messages are sent to an AI company to be answered. Emails, phone numbers and card-style numbers are hidden from the AI first, but names and details written in normal sentences are not.' }));
    return el;
  }
  function nf(n) { return Math.round(+n || 0).toLocaleString('en-US'); }
  function loadTokens() {
    if (!S.user || !API) return;
    S.user.getIdToken().then(function (tok) { return fetch(API + '/api/usage', { headers: { 'Authorization': 'Bearer ' + tok } }); })
      .then(function (r) { return r.json(); }).then(function (j) { if (j && j.tokens) { S.tokens = j.tokens; if (S.tab === 'settings' || S.tab === 'chat' || S.tab === 'home') render(); } }).catch(function () { /* the meter is optional */ });
  }
  function meterLine() {
    var t = S.tokens; if (!t) return null;
    var pct = Math.min(100, Math.round(t.used / Math.max(1, t.total) * 100));
    return h('div', { class: 'meter' + (pct >= 90 ? ' low' : ''), 'aria-label': 'AI tokens used' }, h('div', { class: 'mtxt', text: nf(t.used) + ' tokens used / ' + nf(t.total) + ' total' }), h('div', { class: 'mbar' }, h('i', { style: 'width:' + pct + '%' })));
  }
  async function newChat(save) {
    try {
      var snap = await col('chats').orderBy('createdAt').get(), msgs = await Promise.all(snap.docs.map(function (d) { return openDoc('chats', d); }));
      if (save && msgs.length) {
        var tx = msgs.map(function (m) { return (m.role === 'user' ? '**You:** ' : '**Assistant:** ') + String(m.text).replace(/\n{3,}/g, '\n\n'); }).join('\n\n');
        if (tx.length > 7400) tx = '(Earlier part left out, saved the most recent part.)\n\n' + tx.slice(tx.length - 7300);
        var first = msgs.filter(function (m) { return m.role === 'user'; })[0];
        await wAdd('saved', { title: ('Chat: ' + (first ? first.text : 'conversation')).replace(/[*_`#|\n]/g, ' ').slice(0, 80), text: tx, createdAt: SV() });
      }
      for (var i = 0; i < snap.docs.length; i += 400) { var b = db.batch(); snap.docs.slice(i, i + 400).forEach(function (d) { b.delete(d.ref); }); await b.commit(); }
      TALK.stop(); S.notice = save ? 'Saved in More, Saved. New conversation started.' : 'Conversation discarded. New conversation started.';
    } catch (e) { S.notice = nice(e); }
    render();
  }
  function saveAnswer(text) {
    var t = String(text), m = /^\s*#{1,4}\s+(.*)$/m.exec(t), ttl = (m ? m[1] : t.split('\n')[0]).replace(/[*_`#|]/g, '').trim().slice(0, 80) || 'Saved answer';
    return wAdd('saved', { title: ttl, text: t.slice(0, 7500), createdAt: SV() });
  }
  function viewSaved() {
    var el = h('div', {}, h('h1', { text: 'Saved' }), h('p', { class: 'mute', text: 'Itineraries and answers you saved from the chat. Tables scroll sideways on small screens.' }));
    if (!S.saved.length) el.appendChild(h('div', { class: 'card' }, h('p', { class: 'mute', text: 'Nothing saved yet. In the chat, tap Save under an answer.' })));
    S.saved.forEach(function (x) {
      var body = h('div', { class: 'in' }, md(x.text), h('div', { class: 'row2' },
        h('button', { class: 'small', text: 'Copy', onclick: function (ev) { var b = ev.currentTarget; try { navigator.clipboard.writeText(x.text).then(function () { b.textContent = 'Copied'; }); } catch (e) { b.textContent = 'Could not copy'; } } }),
        h('button', { class: 'small ghost', text: 'Delete', onclick: function () { if (confirm('Delete "' + x.title + '"?')) col('saved').doc(x.id).delete(); } })));
      el.appendChild(h('details', { class: 'card savedcard' }, h('summary', { text: x.title }), body));
    });
    return el;
  }
  function viewNotes() {
    var el = h('div', {}, h('h1', { text: 'Notes' }));
    var ti = h('input', { placeholder: 'Title (optional)', maxlength: 100, 'aria-label': 'Note title' }), ta = h('textarea', { placeholder: 'Write a note', maxlength: 4000, rows: 3, 'aria-label': 'Note text' });
    ti.value = S.draft.nt; ta.value = S.draft.ntx;
    ti.addEventListener('input', function () { S.draft.nt = ti.value; }); ta.addEventListener('input', function () { S.draft.ntx = ta.value; });
    el.appendChild(h('div', { class: 'card stack' }, ti, ta, h('button', { text: 'Save note', onclick: async function () {
      var tx = ta.value.trim(); if (!tx) return; var ttl = ti.value.trim().slice(0, 100); S.draft.nt = ''; S.draft.ntx = '';
      await perform({ type: 'note.create', args: ttl ? { text: tx.slice(0, 4000), title: ttl } : { text: tx.slice(0, 4000) } }, 'you'); render();
    } })));
    var q = h('input', { type: 'search', placeholder: 'Search notes', 'aria-label': 'Search notes' }); q.value = S.noteQ;
    q.addEventListener('input', function () { S.noteQ = q.value; var pos = q.selectionStart; render(); var nq = root.querySelector('input[type=search]'); if (nq) { nq.focus(); try { nq.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } } });
    el.appendChild(q);
    var words = S.noteQ.toLowerCase().split(/\s+/).filter(Boolean);
    var list = S.notes.filter(function (n) { var hay = ((n.title || '') + ' ' + n.text).toLowerCase(); return words.every(function (w) { return hay.indexOf(w) >= 0; }); });
    var c = h('div', { class: 'card' }, h('h2', { text: (words.length ? 'Found ' : 'Saved ') + '(' + list.length + ')' }));
    if (!list.length) c.appendChild(h('p', { class: 'mute', text: words.length ? 'No notes match.' : 'No notes yet. You can also say "note: ..." in chat.' }));
    list.forEach(function (n) {
      if (S.editNote === n.id) {
        var et = h('input', { maxlength: 100 }), ex = h('textarea', { maxlength: 4000, rows: 4 }); et.value = n.title || ''; ex.value = n.text;
        c.appendChild(h('div', { class: 'item' }, h('div', { class: 'grow stack' }, et, ex), h('div', { class: 'stack' },
          h('button', { class: 'small fit', text: 'Save', onclick: function () { var v = ex.value.trim(); if (!v) return; wPatch('notes', n.id, { title: et.value.trim().slice(0, 100), text: v.slice(0, 4000), updatedAt: SV() }).then(function () { S.editNote = null; return record('note.edit', 'Changed a note', 'verified', 'you'); }).catch(function (e) { S.notice = nice(e); render(); }); } }),
          h('button', { class: 'small ghost fit', text: 'Cancel', onclick: function () { S.editNote = null; render(); } }))));
      } else c.appendChild(h('div', { class: 'item' }, h('div', { class: 'grow' }, n.title ? h('div', { class: 't', text: n.title }) : null, h('div', { style: 'white-space:pre-wrap;word-break:break-word', text: n.text }), h('div', { class: 'mute', text: fmt(ms(n.createdAt)) })),
        h('div', { class: 'stack' }, h('button', { class: 'small ghost fit', text: 'Edit', onclick: function () { S.editNote = n.id; render(); } }),
          h('button', { class: 'small ghost fit', text: 'Delete', onclick: function () { if (confirm('Delete this note?')) col('notes').doc(n.id).delete().then(function () { return record('note.delete', 'Deleted a note', 'verified', 'you'); }); } }))));
    });
    el.appendChild(c); return el;
  }
  function viewMemory() {
    var el = h('div', {}, h('h1', { text: 'Memory' }), h('p', { class: 'mute', text: 'Only what you approve is kept here. You can edit or delete anything, any time. The assistant sees these notes when it answers.' }));
    var min = h('input', { placeholder: 'Add something to remember', maxlength: 300, 'aria-label': 'New memory' }); min.value = S.draft.mem; min.addEventListener('input', function () { S.draft.mem = min.value; });
    el.appendChild(h('div', { class: 'card' }, min, h('button', { text: 'Save', onclick: async function () {
      var t = min.value.trim(); if (!t) return; S.draft.mem = '';
      try { var r = await wAdd('memories', { text: t.slice(0, 300), source: 'you', createdAt: SV() }); var b = await r.get({ source: 'server' }); await record('memory.save', 'Saved to memory: ' + t, b.exists ? 'verified' : 'failed', 'you'); } catch (e) { S.notice = nice(e); }
      render();
    } })));
    var c = h('div', { class: 'card' }, h('h2', { text: 'Saved (' + S.memories.length + ')' }));
    if (!S.memories.length) c.appendChild(h('p', { class: 'mute', text: 'Nothing saved yet.' }));
    S.memories.forEach(function (m) {
      if (S.editMem === m.id) {
        var inp = h('input', { maxlength: 300 }); inp.value = m.text;
        c.appendChild(h('div', { class: 'item' }, h('div', { class: 'grow' }, inp), h('button', { class: 'small fit', text: 'Save', onclick: function () { var v = inp.value.trim(); if (!v) return; wPatch('memories', m.id, { text: v.slice(0, 300) }).then(function () { S.editMem = null; return record('memory.edit', 'Changed a memory: ' + v, 'verified', 'you'); }); } }), h('button', { class: 'small ghost fit', text: 'Cancel', onclick: function () { S.editMem = null; render(); } })));
      } else c.appendChild(h('div', { class: 'item' }, h('div', { class: 'grow', text: m.text }),
        h('button', { class: 'small ghost fit', text: 'Edit', onclick: function () { S.editMem = m.id; render(); } }),
        h('button', { class: 'small ghost fit', text: 'Delete', onclick: function () { if (confirm('Delete this memory?')) col('memories').doc(m.id).delete().then(function () { return record('memory.delete', 'Deleted a memory', 'verified', 'you'); }); } })));
    });
    el.appendChild(c); return el;
  }
  function viewHistory() {
    var el = h('div', {}, h('h1', { text: 'History' }), h('p', { class: 'mute', text: 'Everything the assistant did or proposed. "Verified" means the app read it back from the database to confirm.' }));
    var c = h('div', { class: 'card' });
    if (!S.history.length) c.appendChild(h('p', { class: 'mute', text: 'Nothing yet.' }));
    S.history.forEach(function (x) {
      var label = x.status === 'pending' ? 'waiting' : x.status;
      c.appendChild(h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { text: x.summary }), h('div', { class: 'mute', text: fmt(ms(x.createdAt)) + ' · ' + (x.via || 'you') })), h('span', { class: 'badge ' + x.status, text: label })));
    });
    el.appendChild(c); return el;
  }
  // ---------- lock screen and encryption settings ----------
  function stayOn() { return lsGet('vqa_e2e_stay') !== '0'; }
  function pushDetail() { return lsGet('vqa_pushdetail') === '1'; }
  function inputPw(ph, ac) { return h('input', { type: 'password', placeholder: ph, autocomplete: ac || 'off', 'aria-label': ph }); }
  function finishUnlock(ok, msg, busyBtn) {
    if (!ok) { msg.textContent = 'That did not match. Check it and try again.'; busyBtn.disabled = false; busyBtn.textContent = busyBtn.dataset.t; return; }
    (stayOn() ? E2E.remember(S.user.uid) : E2E.forget(S.user.uid)).then(function () { S.locked = false; startListeners(S.user); afterUnlock(); render(); });
  }
  function viewLock() {
    if (S.locked === 'offline') return h('div', { class: 'auth' }, h('div', { class: 'wbadge' }, icon('ai')), h('h1', { class: 'center', text: 'Could not check your privacy setting' }), h('p', { class: 'center mute', text: 'Your data stays closed until the app can check whether encryption is on. Check your connection and try again.' }),
      h('div', { class: 'card stack' }, h('button', { text: 'Try again', onclick: function () { bootData(S.user); } }), h('button', { class: 'linkbtn', text: 'Sign out', onclick: function () { E2E.forget(S.user.uid); try { if (window.VQ2FA && S.user) window.VQ2FA.clear(S.user); } catch (e0) { /* ignore */ } auth.signOut(); } })));
    var rec = S.lockMode === 'rec', msg = h('p', { class: 'err', text: '' }), pw = rec ? h('input', { placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX', autocomplete: 'off', autocapitalize: 'characters', 'aria-label': 'Recovery key' }) : inputPw('Your passphrase', 'current-password');
    var go2 = h('button', { text: 'Unlock', 'data-t': 'Unlock', onclick: function () { if (!pw.value.trim()) return; go2.disabled = true; go2.textContent = 'Unlocking...'; msg.textContent = ''; (rec ? E2E.unlockCode(pw.value) : E2E.unlockPass(pw.value)).then(function (ok) { finishUnlock(ok, msg, go2); }); } });
    pw.addEventListener('keydown', function (e) { if (e.key === 'Enter') go2.click(); });
    return h('div', { class: 'auth' }, h('div', { class: 'wbadge' }, icon('ai')), h('h1', { class: 'center', text: 'Your data is locked' }),
      h('p', { class: 'center mute', text: rec ? 'Type the recovery key you saved when you turned encryption on.' : 'Type your encryption passphrase. It never leaves this phone, and nobody at Vyqil can reset it.' }),
      h('div', { class: 'card stack' }, pw, msg, go2,
        h('button', { class: 'linkbtn', text: rec ? 'Use my passphrase instead' : 'I forgot my passphrase: use my recovery key', onclick: function () { S.lockMode = rec ? '' : 'rec'; render(); } }),
        h('button', { class: 'linkbtn', text: 'I lost both: erase my data and start over', onclick: eraseAndStartOver }),
        h('button', { class: 'linkbtn', text: 'Sign out', onclick: function () { E2E.forget(S.user.uid); try { if (window.VQ2FA && S.user) window.VQ2FA.clear(S.user); } catch (e0) { /* ignore */ } auth.signOut(); } })));
  }
  async function eraseAndStartOver() {
    if (prompt('Without your passphrase or recovery key your saved data cannot be opened by anyone. This ERASES all of it (notes, tasks, bills, chat, Vault) and turns encryption off so you can start fresh. Type ERASE to confirm.') !== 'ERASE') return;
    try { await wipeCollections(); await E2E.forget(S.user.uid); E2E.reset(); S.locked = false; S.lockMode = ''; startListeners(S.user); render(); } catch (e) { alert(nice(e)); }
  }
  function copyText(t, btn) { try { navigator.clipboard.writeText(t).then(function () { btn.textContent = 'Copied'; }, function () { btn.textContent = 'Copy failed: select it by hand'; }); } catch (e) { btn.textContent = 'Copy failed: select it by hand'; } }
  function saveFile(name, text) { var a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: name }); document.body.appendChild(a); a.click(); a.remove(); }
  // Two-step sign-in (authenticator app). Protects the AI, voice and alert services; the card is drawn by tfa.js.
  function tfaCard() {
    var c = h('div', { class: 'card stack' }, h('h2', { text: 'Two-step sign-in' }));
    // One box is kept between screen redraws, so a setup in progress is not wiped when the screen refreshes.
    if (!S.tfaBox || S.tfaUid !== (S.user && S.user.uid)) {
      S.tfaBox = h('div', { class: 'stack' }); S.tfaUid = S.user && S.user.uid;
      if (window.VQ2FA && S.user) { try { window.VQ2FA.card(S.tfaBox, S.user); } catch (e) { S.tfaBox.appendChild(h('p', { class: 'mute', text: 'Could not load this right now.' })); } }
      else S.tfaBox.appendChild(h('p', { class: 'mute', text: 'Sign in to set this up.' }));
    }
    c.appendChild(S.tfaBox);
    c.appendChild(h('p', { class: 'mute', text: 'With this on, the AI, voice and phone-alert features each need a code from your authenticator app, even if someone knows your password. It does not hide data already stored in your database; the end-to-end encryption card below does that.' }));
    return c;
  }
  function encCard() {
    var c = h('div', { class: 'card stack' }, h('h2', { text: 'Encryption (end to end)' }));
    if (!E2E.supported()) { c.appendChild(h('p', { class: 'mute', text: 'This browser cannot do encryption. Try Chrome on Android or Safari on iPhone.' })); return c; }
    var msg = h('p', { class: 'err', text: S.encMsg || '' });
    if (S.encUi === 'code') {
      var codeConf = h('input', { placeholder: 'Last 4 characters', maxlength: 4, autocomplete: 'off', autocapitalize: 'characters', 'aria-label': 'Last 4 characters of the recovery key' }), cb = h('button', { class: 'small', text: 'Copy' });
      cb.onclick = function () { copyText(S.encCode, cb); };
      c.appendChild(h('p', { text: 'Encryption is on. This is your recovery key. It is shown ONE time. If you forget your passphrase it is the only other way in.' }));
      c.appendChild(h('div', { class: 'recov', text: S.encCode }));
      c.appendChild(h('div', { class: 'row' }, cb, h('button', { class: 'small ghost', text: 'Download as a file', onclick: function () { saveFile('vyqil-recovery-key.txt', 'Vyqil Assistant recovery key\n\n' + S.encCode + '\n\nKeep this somewhere safe and private. Anyone with it and your account can read your data.\n'); } })));
      c.appendChild(h('p', { class: 'mute', text: 'Save it in a password manager or print it. Do not keep it only in this phone\'s notes next to your passphrase. To check you saved it, type the last 4 characters.' }));
      c.appendChild(codeConf);
      var cont = h('button', { text: 'I saved it', onclick: function () { if (codeConf.value.trim().toUpperCase() !== S.encCode.replace(/-/g, '').slice(-4)) { msg.textContent = 'Those are not the last 4 characters of the key above.'; return; } S.encCode = ''; S.encUi = ''; S.encMsg = ''; render(); } });
      c.appendChild(msg); c.appendChild(cont);
      c.appendChild(h('p', { class: 'mute', text: S.encProg || '' }));
      return c;
    }
    if (!E2E.on()) {
      c.appendChild(h('p', { class: 'mute', text: 'Right now your notes, tasks, bills, spending, chat, history and Vault are stored in your private area of the database, protected by Google but readable by Google and by Vyqil\'s database administrators if they ever looked.' }));
      c.appendChild(h('p', { class: 'mute', text: 'Turning this on scrambles all of it on this phone before it is saved, with a key only your passphrase can open. Then nobody at Google or Vyqil can read what is stored.' }));
      if (S.encUi === 'setup') {
        var p1 = inputPw('New passphrase (10+ characters)', 'new-password'), p2 = inputPw('Type it again', 'new-password'), ack = h('input', { type: 'checkbox', 'aria-label': 'I understand' }), go2 = h('button', { text: 'Turn on encryption' });
        go2.onclick = async function () {
          msg.textContent = ''; var pr = E2E.passwordProblem(p1.value); if (pr) { msg.textContent = pr; return; } if (p1.value !== p2.value) { msg.textContent = 'The two passphrases do not match.'; return; } if (!ack.checked) { msg.textContent = 'Please tick the box to confirm you understand.'; return; }
          go2.disabled = true; go2.textContent = 'Setting up... (a few seconds)';
          try {
            var made = await E2E.create(p1.value), rec = Object.assign({}, made.meta, { migrated: false });
            await freshLogin(); await keysRef().set(rec); E2E.setMeta(rec);
            if (stayOn()) await E2E.remember(S.user.uid); else await E2E.forget(S.user.uid);
            S.encCode = made.code; S.encUi = 'code'; S.encProg = 'Encrypting your existing data...'; render();
            migrateAll(function (n) { S.encProg = 'Encrypting your existing data... ' + n + ' items'; }).then(function (n) { S.encProg = 'Done: ' + n + ' existing items are now encrypted.'; if (S.tab === 'settings') render(); }, function (e) { S.encProg = 'Part of your data is not encrypted yet (' + nice(e) + '). Open the app again and it will finish.'; if (S.tab === 'settings') render(); });
          } catch (e) { E2E.reset(); msg.textContent = nice(e); go2.disabled = false; go2.textContent = 'Turn on encryption'; }
        };
        c.appendChild(p1); c.appendChild(p2);
        c.appendChild(h('label', { class: 'swrow' }, h('span', { class: 'swtxt' }, h('small', { text: 'I understand: if I forget my passphrase AND lose my recovery key, my saved data cannot be recovered by anyone, including Vyqil.' })), h('span', {}, ack)));
        c.appendChild(msg); c.appendChild(go2); c.appendChild(h('button', { class: 'linkbtn', text: 'Cancel', onclick: function () { S.encUi = ''; render(); } }));
      } else c.appendChild(h('button', { text: 'Set up encryption', onclick: function () { S.encUi = 'setup'; S.encMsg = ''; render(); } }));
      c.appendChild(encHonest()); return c;
    }
    // encryption is on
    c.appendChild(h('p', { class: 'ok', text: E2E.ready() ? 'On. Your data is encrypted and unlocked on this phone.' : 'On, but locked.' }));
    if (S.encProg) c.appendChild(h('p', { class: 'mute', text: S.encProg }));
    if (S.badCount) c.appendChild(h('p', { class: 'err', text: S.badCount + ' item(s) could not be opened with this key. They may have been saved under an older recovery key or changed by something else.' }));
    function sw2(title, note, on, fn) { var inp = h('input', { type: 'checkbox', role: 'switch', 'aria-label': title }); inp.checked = on; inp.addEventListener('change', function () { fn(inp.checked); }); return h('label', { class: 'swrow' }, h('span', { class: 'swtxt' }, h('b', { text: title }), h('small', { text: note })), h('span', { class: 'sw' }, inp, h('i'))); }
    c.appendChild(sw2('Stay unlocked on this phone', 'Keeps the key in this browser\'s private storage so you do not retype the passphrase each time. If someone could use this unlocked phone, they could read your data. Turn off to type the passphrase every time.', stayOn(), function (v) { lsSet('vqa_e2e_stay', v ? '1' : '0'); (v ? E2E.remember(S.user.uid) : E2E.forget(S.user.uid)); }));
    c.appendChild(sw2('Show details in phone alerts', 'Alerts (reminders, bills due) are sent through our alert service so they can reach a closed app, which means their text is readable there. Off: alerts say only "You have a reminder" or "A bill is due", with no names or amounts.', pushDetail(), function (v) { lsSet('vqa_pushdetail', v ? '1' : '0'); PUSH.soon(); }));
    var form = null;
    if (S.encUi === 'pass') {
      var o = inputPw('Current passphrase', 'current-password'), n1 = inputPw('New passphrase (10+ characters)', 'new-password'), n2 = inputPw('Type the new one again', 'new-password'), gb = h('button', { text: 'Change passphrase' });
      gb.onclick = async function () { msg.textContent = ''; var pr = E2E.passwordProblem(n1.value); if (pr) { msg.textContent = pr; return; } if (n1.value !== n2.value) { msg.textContent = 'The two new passphrases do not match.'; return; } gb.disabled = true; gb.textContent = 'Working...'; var f = await E2E.changePass(o.value, n1.value); if (!f) { msg.textContent = 'The current passphrase is not right.'; gb.disabled = false; gb.textContent = 'Change passphrase'; return; } try { await freshLogin(); await keysRef().update(f); S.encUi = ''; S.encMsg = ''; S.notice = 'Passphrase changed. Your recovery key still works.'; render(); } catch (e) { msg.textContent = nice(e); gb.disabled = false; gb.textContent = 'Change passphrase'; } };
      form = h('div', { class: 'stack' }, o, n1, n2, msg, gb, h('button', { class: 'linkbtn', text: 'Cancel', onclick: function () { S.encUi = ''; render(); } }));
    } else if (S.encUi === 'newrec') {
      var o2 = inputPw('Your passphrase', 'current-password'), gb2 = h('button', { text: 'Make a new recovery key' });
      gb2.onclick = async function () { msg.textContent = ''; gb2.disabled = true; gb2.textContent = 'Working...'; var r = await E2E.newRecovery(o2.value); if (!r) { msg.textContent = 'That passphrase is not right.'; gb2.disabled = false; gb2.textContent = 'Make a new recovery key'; return; } try { await freshLogin(); await keysRef().update(r.fields); S.encCode = r.code; S.encUi = 'code'; S.encProg = 'The old recovery key no longer works.'; render(); } catch (e) { msg.textContent = nice(e); gb2.disabled = false; gb2.textContent = 'Make a new recovery key'; } };
      form = h('div', { class: 'stack' }, h('p', { class: 'mute', text: 'The old recovery key will stop working.' }), o2, msg, gb2, h('button', { class: 'linkbtn', text: 'Cancel', onclick: function () { S.encUi = ''; render(); } }));
    }
    if (form) c.appendChild(form);
    else c.appendChild(h('div', { class: 'stack' },
      h('button', { class: 'ghost', text: 'Lock now', onclick: function () { E2E.forget(S.user.uid).then(function () { E2E.lock(); S.unsubs.forEach(function (f) { f(); }); S.unsubs = []; S.tasks = S.notes = S.vault = S.memories = S.history = S.chats = S.approvals = S.bills = S.expenses = S.saved = []; S.budget = 0; S.locked = true; S.lockMode = ''; render(); }); } }),
      h('button', { class: 'ghost', text: 'Change passphrase', onclick: function () { S.encUi = 'pass'; S.encMsg = ''; render(); } }),
      h('button', { class: 'ghost', text: 'Make a new recovery key', onclick: function () { S.encUi = 'newrec'; S.encMsg = ''; render(); } })));
    c.appendChild(encHonest()); return c;
  }
  function encHonest() {
    return h('div', { class: 'honest' }, h('b', { text: 'What this does and does not do' }),
      h('p', { class: 'mute', text: 'Protected: the contents of your notes, tasks, reminders, bills, spending, chat, history, saved items, memory, budget and Vault are scrambled on your phone before they are saved. The database, Google and Vyqil hold only scrambled text.' }),
      h('p', { class: 'mute', text: 'Not protected: (1) When you ask the AI something, that message and a small part of your notes, tasks and memory are sent in readable form to the AI company so it can answer. Emails, phone numbers and card-style numbers are hidden first; photos cannot be. (2) Voice recordings go to Cloudflare to become text. (3) Phone alerts go through our alert service (see the switch above). (4) When items were created, how many you have, and how large they are stay visible, and so does your AI token usage. (5) The app itself is served from vyqil.com, so you trust that the app code is not changed. (6) If you forget your passphrase and lose your recovery key, your data is gone for good.' }));
  }
  function viewSettings() {
    var el = h('div', {}, h('h1', { text: 'Settings' }), h('div', { class: 'card profile' }, h('div', { class: 'avatar big', text: ((S.user.displayName || S.user.email || 'V').charAt(0)).toUpperCase() }), h('div', {}, h('b', { text: S.user.displayName || (S.user.email || '').split('@')[0] }), h('div', { class: 'mute', text: S.user.email || '' }))));
    var tot = { n: 0, i: 0, o: 0, c: 0 }, by = {};
    S.usage.forEach(function (u) { tot.n++; tot.i += u.inTok || 0; tot.o += u.outTok || 0; tot.c += u.costUsd || 0; var b = by[u.provider] = by[u.provider] || { n: 0, c: 0 }; b.n++; b.c += u.costUsd || 0; });
    var cc = h('div', { class: 'card' }, h('h2', { text: 'AI use this month' }), h('p', { text: tot.n + ' AI calls · ' + tot.i + ' tokens in · ' + tot.o + ' out · about ' + money(tot.c) }));
    Object.keys(by).forEach(function (k) { cc.appendChild(h('span', { class: 'chip', text: k + ': ' + by[k].n + ' (' + money(by[k].c) + ')' })); });
    cc.appendChild(h('p', { class: 'mute', text: 'Estimates from the prices in the code, which must be checked against each provider. Quick commands cost nothing.' }));
    el.appendChild(cc);
    el.appendChild(h('div', { class: 'card' }, h('h2', { text: 'Contact us' }), h('p', { class: 'mute', text: 'Something not working, or a question the assistant could not answer? Send us a support ticket.' }), h('a', { class: 'btn', href: '/support.html?app=assistant&back=/assistant/', text: 'Contact support' })));
    var hc = h('div', { class: 'card' }, h('h2', { text: 'Assistant status' }));
    if (!S.health) { hc.appendChild(h('p', { class: 'mute', text: 'Checking...' })); loadHealth(); }
    else if (S.health.error) hc.appendChild(h('p', { class: 'err', text: S.health.error }));
    else {
      hc.appendChild(h('p', { text: S.health.projectSet ? 'Server is set up.' : 'Server is missing FIREBASE_PROJECT_ID (see README).', class: S.health.projectSet ? 'ok' : 'err' }));
      hc.appendChild(h('p', { text: S.health.models.length ? 'AI models connected: ' + S.health.models.join(', ') : 'No AI model is connected yet. Quick commands still work.' }));
    }
    el.appendChild(hc);
    var tc = h('div', { class: 'card stack' }, h('h2', { text: 'AI tokens' }));
    if (S.tokens) {
      tc.appendChild(meterLine());
      tc.appendChild(h('p', { class: 'mute', text: 'Your plan includes ' + nf(S.tokens.total - S.tokens.bonus) + ' tokens a month' + (S.tokens.bonus ? ', plus ' + nf(S.tokens.bonus) + ' you added' : '') + '. It starts fresh on ' + new Date(S.tokens.resetsAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric' }) + '. Every question and answer uses tokens; a short answer uses a few hundred and a long itinerary a few thousand. Quick commands like "add task" use none.' }));
      tc.appendChild(h('p', { class: 'mute', text: 'Unused tokens do not roll over to the next month.' }));
      tc.appendChild(h('button', { class: 'small', disabled: true, text: 'Buy 1,000,000 more tokens for $1 (coming soon)' }));
    } else tc.appendChild(h('p', { class: 'mute', text: 'The token counter appears once the assistant server has the new update.' }));
    el.appendChild(tc);
    function vsw(title, note, on, fn) { var inp = h('input', { type: 'checkbox', role: 'switch', 'aria-label': title }); inp.checked = on; inp.addEventListener('change', function () { fn(inp.checked); }); return h('label', { class: 'swrow' }, h('span', { class: 'swtxt' }, h('b', { text: title }), h('small', { text: note })), h('span', { class: 'sw' }, inp, h('i'))); }
    var vc = h('div', { class: 'card stack' }, h('h2', { text: 'Voice typing' }),
      h('p', { class: 'mute', text: 'How long you can pause while talking before it sends. A longer pause means it never cuts you off mid-thought. You can always tap Done to send sooner.' }),
      seg(PAUSES.map(function (p) { return [p[0], p[1] + ' (' + (p[2] / 1000).toFixed(1) + 's)']; }), pauseKey(), function (k) { setPause(k); render(); }),
      h('p', { class: 'mute', text: 'Language you speak. Choosing it (instead of Detect) is the biggest single boost to accuracy, because short clips are easy to mistake for another language.' }),
      seg(VLANGS, langKey(), function (k) { lsSet('vqa_vlang', k); render(); }),
      vsw('Help it spell my words', 'Sends a short list of your own words (store, bill and task names, up to about 200 characters) with the recording to Cloudflare so names come out right. Off if you would rather it never sees them.', hintOn(), function (v) { lsSet('vqa_vhint', v ? '1' : '0'); }),
      vsw('Show what I said before sending', 'The words are put in the message box so you can fix them first. Applies to the microphone buttons on Home and in the chat, not to hands-free.', reviewOn(), function (v) { lsSet('vqa_vreview', v ? '1' : '0'); }),
      h('p', { class: 'mute', text: STT.ok ? 'Voice typing is on: your recording is sent to Cloudflare\'s speech-to-text to become words, and Vyqil does not save the audio.' : 'The server does not have the new voice typing yet, so the browser\'s own speech service is used.' }));
    el.appendChild(vc);
    var tk = h('div', { class: 'card stack' }, h('h2', { text: 'Talk back' }));
    if (!TALK.supported()) tk.appendChild(h('p', { class: 'mute', text: 'This browser cannot speak out loud. Try Chrome on Android or Safari on iPhone.' }));
    else {
      function sw(title, note, on, fn) { var inp = h('input', { type: 'checkbox', role: 'switch', 'aria-label': title }); inp.checked = on; inp.addEventListener('change', function () { fn(inp.checked); if (inp.checked) TALK.test(); }); return h('label', { class: 'swrow' }, h('span', { class: 'swtxt' }, h('b', { text: title }), h('small', { text: note })), h('span', { class: 'sw' }, inp, h('i'))); }
      tk.appendChild(sw('AI talk back', 'The assistant reads its answers out loud. Long answers like itineraries: it reads the start and tells you the rest is on your screen.', TALK.aiOn(), TALK.setAi));
      tk.appendChild(sw('Confirmation talk back', 'Says a short confirmation out loud when something is done, like "Note added" or "Task added". Works on its own, without AI talk back.', TALK.confOn(), TALK.setConf));
      tk.appendChild(h('p', { class: 'mute', text: 'Uses your phone\'s own voice. These switches are saved on this phone only. Turn the phone volume up and switch off silent mode.' }));
    }
    if (TALK.supported() && HF.supported()) {
      var hfi = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Hands-free commands' }); hfi.checked = HF.on();
      hfi.addEventListener('change', function () { HF.enable(hfi.checked); });
      tk.appendChild(h('label', { class: 'swrow' }, h('span', { class: 'swtxt' }, h('b', { text: 'Hands-free commands' }), h('small', { text: 'While this app is open on screen, say "AI" and it answers "What can I help you with?", then say your request. Same for "add note" and "add task". You can also say it all at once: "add note buy eggs", "remind me to call Sam at 3", "open planner", or "stop". Anything else you say is ignored.' })), h('span', { class: 'sw' }, hfi, h('i'))));
      tk.appendChild(h('p', { class: 'mute', text: 'This keeps the microphone on while the app is open, so it uses more battery and your phone shows its microphone indicator. Your browser sends what it hears to its speech service to turn it into text; nothing is saved as audio here. It pauses when the app is hidden or the screen is off. On Android you may hear a small beep as it restarts.' }));
    }
    el.appendChild(tk);
    var trc = h('div', { class: 'card stack' }, h('h2', { text: 'Trips' })), tin = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Try to open trip searches automatically' }); tin.checked = autoTrip();
    tin.addEventListener('change', function () { try { localStorage.setItem('vqa_autotrip', tin.checked ? '1' : '0'); } catch (e) { /* ignore */ } });
    trc.appendChild(h('label', { class: 'swrow' }, h('span', { class: 'swtxt' }, h('b', { text: 'Try to open searches automatically' }), h('span', { class: 'mute', text: 'After a trip plan, tries to open Google Flights by itself. Your phone may block this; the buttons under the plan always work. Saved on this phone only.' })), tin));
    el.appendChild(trc);
    var pc = h('div', { class: 'card stack' }, h('h2', { text: 'Phone alerts' }), h('p', { class: 'mute', text: PUSH.on() ? 'On for this phone. Your reminders arrive even when the app is closed.' : 'Get your reminders as phone notifications, even when the app is closed. Each alert holds the reminder or bill text and the time; the server keeps that until the alert is sent.' }));
    if (!PUSH.supported()) pc.appendChild(h('p', { class: 'mute', text: 'This browser cannot receive alerts while it is closed. Try Chrome on Android, or on iPhone open the page in Safari and add it to your Home Screen.' }));
    else {
      if (PUSH.iosNeedsInstall()) pc.appendChild(h('p', { class: 'mute', text: 'iPhone: open this page in Safari, tap Share, then Add to Home Screen. Open it from your Home Screen and turn alerts on there.' }));
      var pm = h('p', { class: 'mute', text: '' });
      pc.appendChild(pm);
      if (PUSH.on()) {
        pc.appendChild(h('button', { class: 'ghost', text: 'Send a test alert', onclick: function () { pm.textContent = 'Sending...'; PUSH.test().then(function (r) { pm.textContent = r.ok ? 'Sent. It should arrive in a few seconds.' : 'The phone service answered ' + r.status + '. Try turning alerts off and on again.'; }).catch(function (e) { pm.textContent = e.message; }); } }));
        pc.appendChild(h('button', { class: 'ghost', text: 'Turn alerts off', onclick: function () { PUSH.disable().then(render); } }));
      } else pc.appendChild(h('button', { text: 'Turn on phone alerts', onclick: function () { pm.textContent = 'Setting up...'; PUSH.enable().then(function () { render(); }).catch(function (e) { pm.textContent = e.message || 'Could not turn alerts on.'; }); } }));
    }
    el.appendChild(pc);
    var nc = h('div', { class: 'card' }, h('h2', { text: 'Reminders' }), h('p', { class: 'mute', text: 'Reminders also show on Home, and pop up as a notification while the app is open.' }));
    nc.appendChild(h('button', { class: 'ghost', text: ('Notification' in window) ? (Notification.permission === 'granted' ? 'Notifications are on' : 'Turn on notifications') : 'Notifications not supported here', disabled: !('Notification' in window) || Notification.permission === 'granted', onclick: function () { Notification.requestPermission().then(render); } }));
    el.appendChild(nc);
    el.appendChild(tfaCard());
    el.appendChild(ownerBackupCard());
    el.appendChild(encCard());
    el.appendChild(h('div', { class: 'card' }, h('h2', { text: 'Your data and privacy' }),
      h('p', { class: 'mute', text: 'Your notes, tasks, bills, spending, chat and history are stored in your own private area of Firebase. The database rules let only your account read or change them. They are encrypted in transit and at rest by Google. Unless you turn on end-to-end encryption above, Google can technically access stored data; with it on, only scrambled text is stored. When you use the AI, your message plus a small part of your memory, notes and open tasks is sent to the AI company that answers it. Before that, emails, phone numbers, card-style numbers and similar details are replaced with placeholders, but names and details written in normal sentences are not hidden. If you use the microphone, the speech service built into your browser turns your voice into text first. Quick commands such as "add task" are handled on our server and are not sent to an AI company. Nothing is sold or used for ads.' }),
      h('div', { class: 'stack' }, h('button', { class: 'ghost', text: 'Download all my data (Excel, one tab for each)', onclick: exportExcel }), h('button', { class: 'ghost', text: 'Download all my data (JSON file)', onclick: exportAll }), h('button', { class: 'danger', text: 'Delete all my data and account', onclick: wipe }), h('button', { class: 'ghost', text: 'Sign out', onclick: function () { PUSH.disable().catch(function () { }).then(function () { return E2E.forget(S.user.uid); }).then(function () { try { if (window.VQ2FA && S.user) window.VQ2FA.clear(S.user); } catch (e0) { /* ignore */ } auth.signOut(); }); } }))));
    return el;
  }
  // Owner only (the server decides, using ADMIN_EMAILS): back up and restore the two-step records of Assistant accounts. Nothing else is in it.
  function ownerBackupCard() {
    var c = h('div', { class: 'card' }); c.style.display = 'none';
    if (S.adm === false || !S.user || !window.VQXlsx) return c;
    var msg = h('p', { class: 'mute', text: '' }), data = null, go = null;
    function call(path, body) { return S.user.getIdToken(true).then(function (t) { return fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + t }, body: JSON.stringify(body || {}) }); }).then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); }); }
    function draw() {
      c.style.display = ''; c.textContent = '';
      c.appendChild(h('h2', { text: 'Owner backup: two-step records' }));
      c.appendChild(h('p', { class: 'mute', text: 'Saves the two-step sign-in records of Assistant accounts as an Excel file (the secrets stay encrypted and are useless without your server key). Restore only adds records for people who have none now; it never changes or removes anything. Keep the file away from your Cloudflare and Google logins.' }));
      var fi = document.createElement('input'); fi.type = 'file'; fi.accept = '.xlsx'; fi.style.display = 'none';
      var dl = h('button', { class: 'ghost', text: 'Download two-step backup (Excel)', onclick: function () {
        msg.textContent = 'Preparing...';
        call('/api/backup/export').then(function (j) {
          if (j._status !== 200) throw new Error(j.detail || j.error || 'Could not make the backup.');
          var rows = Object.keys(j.tfa || {}).map(function (u) { var r = j.tfa[u] || {}; return { user_id: u, two_step_on: !!r.on, record_encrypted: JSON.stringify(r) }; });
          VQXlsx.save('vyqil-assistant-twostep-backup-' + new Date().toISOString().slice(0, 10) + '.xlsx', [{ name: 'About', rows: [['Vyqil Assistant two-step backup'], ['Saved', new Date().toISOString()], ['Records', rows.length]] }, { name: 'Two-step (encrypted)', rows: VQXlsx.rowsFrom(rows, ['user_id', 'two_step_on', 'record_encrypted']) }]);
          msg.textContent = 'Saved. Keep this file safe.';
        }).catch(function (e) { msg.textContent = (e && e.message) || 'Could not make the backup.'; });
      } });
      go = h('button', { class: 'ghost', text: 'Restore now', onclick: function () {
        if (!data || !confirm('Add the missing two-step records from this file? Nothing that exists now will be changed.')) return;
        msg.textContent = 'Restoring...';
        call('/api/backup/restore', { records: data }).then(function (j) { if (j._status !== 200) throw new Error(j.detail || j.error || 'Could not restore.'); msg.textContent = 'Restored ' + (j.added || 0) + ' record(s). ' + (j.skipped || 0) + ' already there (left as they are)' + (j.bad ? ', ' + j.bad + ' rows could not be used' : '') + '.'; go.style.display = 'none'; data = null; })
          .catch(function (e) { msg.textContent = (e && e.message) || 'Could not restore.'; });
      } }); go.style.display = 'none';
      var pick = h('button', { class: 'ghost', text: 'Choose a backup file to restore', onclick: function () { fi.value = ''; fi.click(); } });
      fi.onchange = function () {
        var f = fi.files && fi.files[0]; if (!f) return; go.style.display = 'none'; data = null; msg.textContent = 'Reading the file...';
        VQXlsx.read(f).then(function (all) {
          var recs = {}; VQXlsx.objects(all['Two-step (encrypted)']).forEach(function (r) { try { var rec = JSON.parse(r.record_encrypted); if (r.user_id && rec && typeof rec === 'object') recs[String(r.user_id)] = rec; } catch (e) { /* skipped */ } });
          if (!all['Two-step (encrypted)']) throw new Error('That does not look like a two-step backup saved from here.');
          data = recs; return call('/api/backup/restore', { records: recs, dry: true });
        }).then(function (j) { if (j._status !== 200) throw new Error(j.detail || j.error || 'Could not check the file.'); msg.textContent = 'This file would add ' + (j.added || 0) + ' record(s). ' + (j.skipped || 0) + ' already there (left as they are)' + (j.bad ? ', ' + j.bad + ' rows could not be used' : '') + '.'; if (j.added) go.style.display = ''; })
          .catch(function (e) { msg.textContent = (e && e.message) || 'Could not read that file.'; });
      };
      c.appendChild(h('div', { class: 'stack' }, dl, pick, go)); c.appendChild(fi); c.appendChild(msg);
    }
    S.user.getIdToken().then(function (t) { return fetch(API + '/api/backup/check', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + t }, body: '{}' }); })
      .then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (j) { if (j && j.admin) { S.adm = true; draw(); } else S.adm = false; }).catch(function () { /* no card */ });
    return c;
  }
  async function loadHealth() { try { var r = await fetch(API + '/api/health'); S.health = await r.json(); } catch (e) { S.health = { error: 'Could not reach the assistant server.' }; } if (S.tab === 'settings') render(); }
  async function exportExcel() {   // the same data as the JSON file, but one Excel tab for each kind (notes, tasks, bills ...)
    try {
      if (!window.VQXlsx) { S.notice = 'The Excel maker did not load. Fully close and reopen the app.'; render(); return; }
      var sheets = [{ name: 'About', rows: [['Vyqil Assistant data'], ['Saved', new Date().toISOString()], ['Email', S.user.email]] }];
      for (var n of ['tasks', 'notes', 'memories', 'history', 'chats', 'approvals', 'usage', 'bills', 'expenses', 'saved', 'vault']) {
        var s = await col(n).get();
        var list = (await Promise.all(s.docs.map(function (d) { return openDoc(n, d); }))).map(function (o) { delete o._e; delete o._bad; Object.keys(o).forEach(function (k) { if (o[k] && o[k].toMillis) o[k] = new Date(o[k].toMillis()).toISOString(); }); return o; });
        sheets.push({ name: n.charAt(0).toUpperCase() + n.slice(1), rows: VQXlsx.rowsFrom(list) });
      }
      VQXlsx.save('vyqil-assistant-data.xlsx', sheets);
    } catch (e) { S.notice = nice(e); render(); }
  }
  async function exportAll() {
    try {
      var out = { exportedAt: new Date().toISOString(), email: S.user.email };
      for (var n of ['tasks', 'notes', 'memories', 'history', 'chats', 'approvals', 'usage', 'bills', 'expenses', 'saved', 'vault']) { var s = await col(n).get(); out[n] = (await Promise.all(s.docs.map(function (d) { return openDoc(n, d); }))).map(function (o) { delete o._e; delete o._bad; Object.keys(o).forEach(function (k) { if (o[k] && o[k].toMillis) o[k] = new Date(o[k].toMillis()).toISOString(); }); return o; }); }
      var a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })), download: 'vyqil-assistant-data.json' }); document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { S.notice = nice(e); render(); }
  }
  async function wipeCollections() {   // deletes everything stored for this person, including the encryption key record
    await freshLogin();   // before anything is deleted: removing the key record needs a fresh sign-in
    for (var n of ['tasks', 'notes', 'memories', 'history', 'chats', 'approvals', 'usage', 'bills', 'expenses', 'saved', 'vault']) { var again = true; while (again) { var s = await col(n).limit(400).get(); again = !s.empty; var b = db.batch(); s.docs.forEach(function (d) { b.delete(d.ref); }); if (again) await b.commit(); } }
    try { await finRef().delete(); } catch (e) { /* none */ }
    try { await keysRef().delete(); } catch (e) { /* none */ }
  }
  async function wipe() {
    if (prompt('This permanently deletes everything and your account. Type DELETE to confirm.') !== 'DELETE') return;
    try {
      await PUSH.disable().catch(function () { });
      await wipeCollections(); await E2E.forget(S.user.uid);
      try { await S.user.delete(); } catch (e) { alert('Your data is deleted. To remove the account itself, sign out, sign in again and tap this button once more.'); }
      try { if (window.VQ2FA && S.user) window.VQ2FA.clear(S.user); } catch (e0) { /* ignore */ } auth.signOut();
    } catch (e) { S.notice = nice(e); render(); }
  }

  // ---------- sign-in screen ----------
  function viewWelcome() {
    return h('div', { class: 'welcome' }, h('div', { class: 'wbadge' }, icon('ai')), h('h1', { text: 'Vyqil Assistant' }), h('p', { class: 'sub', text: 'Your personal assistant, always here for you.' }),
      h('div', { class: 'wfeat' }, ['Tasks, reminders and a calendar', 'Bills, subscriptions and spending', 'Ask by typing or talking'].map(function (t) { return h('div', { class: 'wf', text: t }); })),
      h('div', { class: 'wbtns' }, h('button', { text: 'Get Started', onclick: function () { S.welcome = false; S.authMode = 'create'; render(); } }), h('button', { class: 'linkbtn', text: 'Sign In', onclick: function () { S.welcome = false; S.authMode = 'in'; render(); } })));
  }
  function viewAuth() {
    var create = S.authMode === 'create';
    var em = h('input', { type: 'email', placeholder: 'Email', autocomplete: 'email', 'aria-label': 'Email' }), pw = h('input', { type: 'password', placeholder: 'Password', autocomplete: create ? 'new-password' : 'current-password', 'aria-label': 'Password' });
    var msg = h('p', { class: 'err', text: S.authMsg });
    function go2(fn) { msg.className = 'err'; msg.textContent = ''; return fn().catch(function (e) { msg.textContent = nice(e); }); }
    return h('div', { class: 'auth' }, h('div', { class: 'wbadge' }, icon('ai')), h('h1', { class: 'center', text: create ? 'Create your account' : 'Welcome back' }), h('p', { class: 'center mute', text: 'Your tasks, reminders, bills and memory in one place.' }),
      h('div', { class: 'card stack' },
        h('button', { class: 'ghost', text: 'Continue with Google', onclick: function () { go2(function () { return auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); }); } }),
        h('div', { class: 'mute center', text: 'or use email' }), em, pw, msg,
        h('button', { text: create ? 'Create account' : 'Sign in', onclick: function () { go2(function () { return create ? auth.createUserWithEmailAndPassword(em.value.trim(), pw.value) : auth.signInWithEmailAndPassword(em.value.trim(), pw.value); }); } }),
        h('button', { class: 'linkbtn', text: create ? 'I already have an account' : 'Create a new account', onclick: function () { S.authMode = create ? 'in' : 'create'; render(); } }),
        h('button', { class: 'linkbtn', text: 'Forgot password', onclick: function () { go2(function () { return auth.sendPasswordResetEmail(em.value.trim()).then(function () { msg.className = 'ok'; msg.textContent = 'If that email has an account, a reset link is on its way.'; }); }); } }),
        h('button', { class: 'linkbtn', text: 'Back', onclick: function () { S.welcome = true; render(); } })));
  }

  // ---------- shell ----------
  function render() {
    var keepScroll = window.scrollY; clear(root);
    if (!S.user) { root.appendChild(S.welcome ? viewWelcome() : viewAuth()); return; }
    if (S.locked) { root.appendChild(viewLock()); return; }
    var v = { home: viewHome, planner: viewPlanner, chat: viewChat, finance: viewFinance, more: viewMore, notes: viewNotes, vault: viewVault, saved: viewSaved, memory: viewMemory, history: viewHistory, settings: viewSettings, timer: function () { return viewTimer(false); }, focus: function () { return viewTimer(true); }, calc: viewCalc }[S.tab]();
    if (['notes', 'vault', 'saved', 'memory', 'history', 'settings'].indexOf(S.tab) >= 0) v.insertBefore(h('button', { class: 'backlink', onclick: function () { go('more'); } }, icon('back'), h('span', { text: 'More' })), v.firstChild);
    root.appendChild(v);
    var due = dueReminders().length + S.approvals.length;
    root.appendChild(h('nav', { class: 'tabs', 'aria-label': 'Main' }, NAV.map(function (t) {
      var on = S.tab === t[0] || (t[0] === 'more' && MORE_TABS.indexOf(S.tab) >= 0);
      return h('button', { class: (on ? 'on ' : '') + (t[0] === 'chat' ? 'ai' : ''), 'aria-label': t[0] === 'chat' ? 'AI assistant' : t[1], 'aria-current': on ? 'page' : null, onclick: function () { if (t[0] === 'chat') { openChat(); return; } S.tab = t[0]; S.notice = ''; render(); window.scrollTo(0, 0); } },
        h('span', { class: 'ico-wrap' }, icon(t[2])), h('span', { class: 'lbl', text: t[1] }), (t[0] === 'home' && due) ? h('span', { class: 'dot', text: String(due) }) : null);
    })));
    if (S.tab === 'chat' && S.chats.length) window.scrollTo(0, document.body.scrollHeight); else window.scrollTo(0, keepScroll);
    HF.sync();
  }
  probeStt();

  // ---------- live data ----------
  function listen(name, q, key) {
    var seq = 0;
    return q.onSnapshot(function (s) { var my = ++seq; Promise.all(s.docs.map(function (d) { return openDoc(name, d); })).then(function (arr) { if (my !== seq || !S.user) return; S[key] = arr; if (key === 'tasks' || key === 'bills') PUSH.soon(); render(); }); }, function (e) { S.notice = nice(e); render(); });
  }
  function startListeners(u) {
    var ms0 = new Date(); ms0.setDate(1); ms0.setHours(0, 0, 0, 0);
    S.unsubs.forEach(function (f) { f(); });
    var finSeq = 0;
    S.unsubs = [
      listen('tasks', col('tasks').orderBy('createdAt', 'desc').limit(200), 'tasks'),
      listen('notes', col('notes').orderBy('createdAt', 'desc').limit(300), 'notes'),
      listen('memories', col('memories').orderBy('createdAt', 'desc').limit(200), 'memories'),
      listen('history', col('history').orderBy('createdAt', 'desc').limit(60), 'history'),
      listen('chats', col('chats').orderBy('createdAt', 'desc').limit(30), 'chats'),
      listen('approvals', col('approvals').where('status', '==', 'pending').limit(20), 'approvals'),
      listen('usage', col('usage').where('createdAt', '>=', ms0).limit(1000), 'usage'),
      listen('vault', col('vault').orderBy('createdAt', 'desc').limit(200), 'vault'),
      listen('saved', col('saved').orderBy('createdAt', 'desc').limit(100), 'saved'),
      listen('bills', col('bills').orderBy('createdAt', 'desc').limit(200), 'bills'),
      listen('expenses', col('expenses').where('createdAt', '>=', ms0).limit(500), 'expenses'),
      db.collection('users').doc(u.uid).collection('settings').doc('finance').onSnapshot(function (d) { var my = ++finSeq; openDoc('settings', d).then(function (o) { if (my !== finSeq || !S.user) return; S.budget = o ? (+o.budget || 0) : 0; render(); }); }, function () { /* optional */ })
    ];
  }
  // Finds out whether this account has encryption on. If it does and this phone does not hold the key, the lock screen appears and nothing is read.
  async function bootData(u) {
    var uid = u.uid; S.locked = false; S.badCount = 0;
    try {
      var kd = await db.collection('users').doc(uid).collection('keys').doc('main').get();
      if (!S.user || S.user.uid !== uid) return;
      E2E.reset();
      if (kd.exists) {
        E2E.setMeta(kd.data());
        var got = await E2E.recall(uid); if (got && !(await E2E.verify())) { E2E.lock(); await E2E.forget(uid); got = false; }
        if (!got) { S.locked = true; render(); return; }
      }
    } catch (e) {
      if (!S.user || S.user.uid !== uid) return;
      if (e && e.code === 'permission-denied') E2E.reset();   // the database rules do not know about encryption yet: carry on without it
      else { S.locked = 'offline'; render(); return; }
    }
    startListeners(u); afterUnlock();
  }
  // If a setup was interrupted, finish encrypting what is left (once, quietly).
  function afterUnlock() { var m = E2E.meta(); if (E2E.on() && E2E.ready() && m && m.migrated === false) migrateAll(function () { }).catch(function () { /* tried again next time */ }); }
  async function migrateAll(progress) {
    guardLocked(); var done = 0, uid = S.user.uid;
    for (var ni = 0; ni < SECRET_COLS.length; ni++) {
      var name = SECRET_COLS[ni], snap = await col(name).get(), todo = snap.docs.filter(function (d) { return typeof d.data().enc !== 'string'; });
      for (var i = 0; i < todo.length; i += 100) {
        var b = db.batch(), part = todo.slice(i, i + 100);
        for (var k = 0; k < part.length; k++) b.set(part[k].ref, await pack(name, part[k].id, part[k].data()));
        await b.commit(); done += part.length; progress(done);
      }
    }
    var fs = await finRef().get(); if (fs.exists && typeof fs.data().enc !== 'string') { await finRef().set(await pack('settings', 'finance', fs.data())); done++; progress(done); }
    await keysRef().update({ migrated: true }); var m = E2E.meta(); if (m) m.migrated = true;
    return done;
  }
  auth.onAuthStateChanged(function (u) {
    S.unsubs.forEach(function (f) { f(); }); S.unsubs = []; S.tokens = null; S.user = u; S.tfaBox = null; S.tasks = S.notes = S.vault = S.memories = S.history = S.chats = S.approvals = S.usage = S.bills = S.expenses = S.saved = []; S.budget = 0; S.tab = 'home'; if (u) S.welcome = false; S.health = null;
    S.locked = false; S.encUi = ''; S.encCode = ''; E2E.reset();
    // Two-step sign-in: if it is on, the code screen comes first; nothing is read or sent until it passes.
    if (u) { var go1 = function () { if (!S.user || S.user.uid !== u.uid) return; setTimeout(loadTokens, 0); bootData(u); }; if (window.VQ2FA) { try { window.VQ2FA.gate(u, go1); } catch (e) { go1(); } } else go1(); }
    render();
  });
  render();
})();
