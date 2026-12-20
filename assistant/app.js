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

  var S = { user: null, tab: 'home', tasks: [], notes: [], noteQ: '', editNote: null, memories: [], history: [], chats: [], approvals: [], usage: [], unsubs: [], busy: false, notice: '', health: null, draft: { chat: '', task: '', due: '', mem: '', nt: '', ntx: '' }, authMsg: '', editMem: null, notified: {} };
  var TABS = [['home', 'Home'], ['chat', 'Chat'], ['tasks', 'Tasks'], ['notes', 'Notes'], ['memory', 'Memory'], ['history', 'History'], ['settings', 'Settings']];

  function col(n) { return db.collection('users').doc(S.user.uid).collection(n); }

  // ---------- the action pipeline: do it, read it back from the server, then write it to the history ----------
  async function record(type, summary, status, via) {
    try { await col('history').add({ type: type, summary: String(summary).slice(0, 300), status: status, via: String(via || 'you').slice(0, 30), createdAt: SV() }); } catch (e) { /* history is best effort */ }
  }
  async function perform(a, via) {
    var g = a.args || {};
    try {
      if (a.type === 'task.create') {
        var ref = await col('tasks').add({ title: g.title, done: false, dueAt: g.dueAt || null, remindAt: g.remindAt || null, reminded: false, source: String(via).slice(0, 30), createdAt: SV() });
        var back = await ref.get({ source: 'server' });
        if (!back.exists || back.data().title !== g.title) throw new Error('could not confirm');
        await record(a.type, 'Created task: ' + g.title + (g.remindAt ? ' (reminder ' + fmt(g.remindAt) + ')' : g.dueAt ? ' (due ' + fmt(g.dueAt) + ')' : ''), 'verified', via);
      } else if (a.type === 'task.complete') {
        var tr = col('tasks').doc(g.id); await tr.update({ done: true, doneAt: SV() });
        var tb = await tr.get({ source: 'server' }); if (!tb.exists || tb.data().done !== true) throw new Error('could not confirm');
        await record(a.type, 'Completed task: ' + tb.data().title, 'verified', via);
      } else if (a.type === 'note.create') {
        var nref = await col('notes').add({ title: g.title || '', text: g.text, source: String(via).slice(0, 30), createdAt: SV() });
        var nb = await nref.get({ source: 'server' });
        if (!nb.exists || nb.data().text !== g.text) throw new Error('could not confirm');
        await record(a.type, 'Saved a note: ' + g.text.slice(0, 80), 'verified', via);
      } else if (a.type === 'memory.propose') {
        await col('approvals').add({ text: g.text, status: 'pending', via: String(via).slice(0, 30), createdAt: SV() });
        await record(a.type, 'Waiting for your approval to remember: ' + g.text, 'pending', via);
      }
      return true;
    } catch (e) { await record(a.type, 'Could not do it (' + nice(e) + ')', 'failed', via); return false; }
  }
  async function approve(ap) {
    try {
      var ref = await col('memories').add({ text: ap.text, source: 'approved', createdAt: SV() });
      var back = await ref.get({ source: 'server' }); if (!back.exists) throw new Error('could not confirm');
      await col('approvals').doc(ap.id).update({ status: 'approved' });
      await record('memory.save', 'Saved to memory: ' + ap.text, 'verified', 'you');
    } catch (e) { S.notice = nice(e); render(); }
  }
  async function reject(ap) {
    try { await col('approvals').doc(ap.id).update({ status: 'rejected' }); await record('memory.save', 'You said no to remembering: ' + ap.text, 'rejected', 'you'); } catch (e) { S.notice = nice(e); render(); }
  }

  // ---------- chat ----------
  async function sendChat(text) {
    text = text.trim(); if (!text || S.busy) return;
    S.busy = true; S.draft.chat = ''; S.notice = ''; render();
    var relNotes = relevantNotes(text), recent = S.chats.slice(0, 8).reverse().map(function (c) { return { role: c.role, text: c.text }; });
    try { await col('chats').add({ role: 'user', text: text.slice(0, 2000), createdAt: SV() }); } catch (e) { S.busy = false; S.notice = nice(e); render(); return; }
    var out, status = 0;
    try {
      var tok = await S.user.getIdToken();
      var r = await fetch(API + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok }, body: JSON.stringify({
        text: text, tz: new Date().getTimezoneOffset(),
        context: { notes: relNotes, memories: S.memories.slice(0, 40).map(function (m) { return { text: m.text }; }), tasks: S.tasks.slice(0, 60).map(function (t) { return { id: t.id, title: t.title, done: !!t.done, dueAt: t.dueAt || null }; }), recent: recent } }) });
      status = r.status; out = await r.json();
    } catch (e) { out = { error: 'network', message: 'I could not reach the assistant. Check your connection and try again.' }; }
    (out.spent || []).forEach(function (u) { col('usage').add({ provider: String(u.provider).slice(0, 20), model: String(u.model || '').slice(0, 60), inTok: u.inTok | 0, outTok: u.outTok | 0, costUsd: +u.costUsd || 0, createdAt: SV() }).catch(function () { }); });
    if (out.error || !out.reply) {
      var why = status === 401 ? 'Your sign-in expired. Sign out and back in.' : (out.message || 'Something went wrong. Try again.');
      try { await col('chats').add({ role: 'assistant', text: why, via: 'error', createdAt: SV() }); } catch (e) { /* ignore */ }
    } else {
      var via = out.via && out.via.local ? 'quick command' : (out.via && out.via.provider) || 'ai';
      try { await col('chats').add({ role: 'assistant', text: String(out.reply).slice(0, 2000), via: via, createdAt: SV() }); } catch (e) { /* ignore */ }
      for (var i = 0; i < (out.actions || []).length; i++) await perform(out.actions[i], via);
    }
    S.busy = false; render();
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
    function build() {
      var now = Date.now() + 20000, to = Date.now() + 14 * 86400000;
      return S.tasks.filter(function (t) { return !t.done && t.remindAt && t.remindAt > now && t.remindAt < to; }).slice(0, 100).map(function (t) { return { id: t.id + '|' + t.remindAt, at: t.remindAt, title: 'Reminder', body: String(t.title).slice(0, 160) }; });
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
  function viewHome() {
    var el = h('div', {}), name = (S.user.displayName || S.user.email || '').split(/[ @]/)[0];
    el.appendChild(h('h1', { text: 'Hello' + (name ? ', ' + name : '') }));
    if (S.notice) el.appendChild(h('p', { class: 'err', text: S.notice }));
    dueReminders().forEach(function (t) {
      el.appendChild(h('div', { class: 'banner' }, h('b', { text: 'Reminder: ' + t.title }), h('div', { class: 'mute', text: 'Was due ' + fmt(t.remindAt) }),
        h('div', { class: 'row', style: 'margin-top:8px' },
          h('button', { class: 'small', text: 'Done', onclick: function () { col('tasks').doc(t.id).update({ done: true, doneAt: SV(), reminded: true }); } }),
          h('button', { class: 'small ghost', text: 'Snooze 10 min', onclick: function () { delete S.notified[t.id]; col('tasks').doc(t.id).update({ remindAt: Date.now() + 600000 }); } }),
          h('button', { class: 'small ghost', text: 'Got it', onclick: function () { col('tasks').doc(t.id).update({ reminded: true }); } }))));
    });
    if (S.approvals.length) {
      var c = h('div', { class: 'card' }, h('h2', { text: 'Needs your approval' }));
      S.approvals.forEach(function (ap) {
        c.appendChild(h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { text: 'Remember: ' + ap.text }), h('div', { class: 'mute', text: 'The assistant proposed this. Nothing is saved until you approve.' }),
          h('div', { class: 'row', style: 'margin-top:6px' }, h('button', { class: 'small', text: 'Approve', onclick: function () { approve(ap); } }), h('button', { class: 'small ghost', text: 'No', onclick: function () { reject(ap); } })))));
      });
      el.appendChild(c);
    }
    el.appendChild(briefingCard());
    var end = new Date(); end.setHours(23, 59, 59, 999);
    var open = S.tasks.filter(function (t) { return !t.done; });
    var today = open.filter(function (t) { return !t.dueAt || t.dueAt <= end.getTime(); }).slice(0, 8);
    var card = h('div', { class: 'card' }, h('h2', { text: 'Today' }));
    if (!today.length) card.appendChild(h('p', { class: 'mute', text: 'Nothing due today. Try: "remind me to call Sam tomorrow at 3pm".' }));
    today.forEach(function (t) { card.appendChild(taskRow(t)); });
    el.appendChild(card);
    el.appendChild(h('div', { class: 'card' }, h('h2', { text: 'Ask Vyqil' }), h('p', { class: 'mute', text: 'Quick commands work instantly: "add task buy milk", "remind me in 2 hours to stretch", "remember that I like tea", "what are my tasks".' }),
      h('button', { text: 'Open chat', onclick: function () { S.tab = 'chat'; render(); } })));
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
      h('input', { type: 'checkbox', checked: t.done ? true : false, 'aria-label': 'Done', onchange: function (e) { col('tasks').doc(t.id).update(e.target.checked ? { done: true, doneAt: SV() } : { done: false, reminded: false }).catch(function (x) { S.notice = nice(x); render(); }); } }),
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
    send: '<path d="M5 12l14-7-5 15-3-6z"/>'
  };
  function icon(n) { var d = document.createElement('span'); d.className = 'ico'; d.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[n] || '') + '</svg>'; return d; }
  function inline(parent, txt) {
    String(txt).split(/(\*\*[^*]+\*\*|`[^`]+`)/g).forEach(function (p) {
      if (!p) return;
      if (/^\*\*[^*]+\*\*$/.test(p)) parent.appendChild(h('strong', { text: p.slice(2, -2) }));
      else if (/^`[^`]+`$/.test(p)) parent.appendChild(h('code', { text: p.slice(1, -1) }));
      else parent.appendChild(document.createTextNode(p));
    });
  }
  function md(text) {
    var box = h('div', { class: 'md' }), list = null, para = [];
    function flushP() { if (para.length) { var p = h('p'); inline(p, para.join(' ')); box.appendChild(p); para = []; } }
    function endList() { list = null; }
    String(text).replace(/\r/g, '').split('\n').forEach(function (raw) {
      var line = raw.replace(/\s+$/, ''), m;
      if (!line.trim()) { flushP(); endList(); return; }
      if ((m = /^\s*#{1,4}\s+(.*)$/.exec(line))) { flushP(); endList(); var hh = h('h4'); inline(hh, m[1].replace(/\*\*/g, '')); box.appendChild(hh); return; }
      if ((m = /^\s*(?:[-*\u2022])\s+(.*)$/.exec(line))) { flushP(); if (!list || list.tagName !== 'UL') { list = h('ul'); box.appendChild(list); } var li = h('li'); inline(li, m[1]); list.appendChild(li); return; }
      if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) { flushP(); if (!list || list.tagName !== 'OL') { list = h('ol'); box.appendChild(list); } var lo = h('li'); inline(lo, m[1]); list.appendChild(lo); return; }
      if (/^\s*[-_*]{3,}\s*$/.test(line)) { flushP(); endList(); box.appendChild(h('hr')); return; }
      endList(); para.push(line.trim());
    });
    flushP(); return box;
  }
  function viewChat() {
    var el = h('div', { class: 'chatview' }, h('h1', { text: 'Chat' }));
    var list = S.chats.slice().reverse();
    if (!list.length) {
      el.appendChild(h('div', { class: 'empty' }, h('div', { class: 'big', text: 'How can I help?' }), h('p', { class: 'mute', text: 'Plan a trip, draft a message, or run a quick command like "add task buy milk".' })));
      var sug = h('div', { class: 'sugs' });
      ['Plan a 5-day trip to Fiji for 3 people', 'Add task call the dentist tomorrow', 'Help me write a polite follow-up email'].forEach(function (q) { sug.appendChild(h('button', { class: 'sug', text: q, onclick: function () { sendChat(q); } })); });
      el.appendChild(sug);
    }
    list.forEach(function (m) {
      if (m.role === 'assistant') el.appendChild(h('div', { class: 'msg assistant' + (m.via === 'error' ? ' bad' : '') }, md(m.text), (m.via && m.via !== 'error') ? h('div', { class: 'via', text: m.via === 'quick command' ? 'Quick command' : 'Vyqil Assistant' }) : null));
      else el.appendChild(h('div', { class: 'msg user', text: m.text }));
    });
    if (S.busy) el.appendChild(h('div', { class: 'msg assistant' }, h('div', { class: 'typing' }, h('i'), h('i'), h('i'))));
    var ta = h('textarea', { placeholder: 'Message Vyqil', maxlength: 2000, rows: 1, 'aria-label': 'Message' }); ta.value = S.draft.chat;
    function grow() { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; }
    ta.addEventListener('input', function () { S.draft.chat = ta.value; grow(); });
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(ta.value); } });
    var sb = h('button', { class: 'sendbtn', 'aria-label': 'Send', disabled: S.busy, onclick: function () { sendChat(ta.value); } }); sb.appendChild(icon('send'));
    el.appendChild(h('div', { class: 'composer' }, h('div', { class: 'composer-in' }, ta, sb)));
    setTimeout(grow, 0);
    el.appendChild(h('p', { class: 'mute fine', text: 'Do not type passwords, bank logins or card numbers. Quick commands like "add task" stay on our server. Other messages are sent to an AI company to be answered. Emails, phone numbers and card-style numbers are hidden from the AI first, but names and details written in normal sentences are not.' }));
    return el;
  }
  function viewTasks() {
    var el = h('div', {}, h('h1', { text: 'Tasks' }));
    var tin = h('input', { placeholder: 'New task', maxlength: 200, 'aria-label': 'New task' }), din = h('input', { type: 'datetime-local', 'aria-label': 'Reminder time (optional)' });
    tin.value = S.draft.task; din.value = S.draft.due;
    tin.addEventListener('input', function () { S.draft.task = tin.value; }); din.addEventListener('input', function () { S.draft.due = din.value; });
    el.appendChild(h('div', { class: 'card' }, tin, h('div', { class: 'mute', text: 'Optional reminder time:' }), din, h('button', { text: 'Add task', onclick: async function () {
      var title = tin.value.trim(); if (!title) return;
      var when = din.value ? new Date(din.value).getTime() : null; S.draft.task = ''; S.draft.due = '';
      var args = { title: title }; if (when && isFinite(when)) { args.dueAt = when; args.remindAt = when; }
      await perform({ type: 'task.create', args: args }, 'you'); render();
    } })));
    var open = S.tasks.filter(function (t) { return !t.done; }), done = S.tasks.filter(function (t) { return t.done; });
    var c = h('div', { class: 'card' }, h('h2', { text: 'Open (' + open.length + ')' }));
    if (!open.length) c.appendChild(h('p', { class: 'mute', text: 'No open tasks.' }));
    open.forEach(function (t) { c.appendChild(taskRow(t)); }); el.appendChild(c);
    if (done.length) { var d = h('div', { class: 'card' }, h('h2', { text: 'Done (' + done.length + ')' })); done.slice(0, 30).forEach(function (t) { d.appendChild(taskRow(t)); }); el.appendChild(d); }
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
          h('button', { class: 'small fit', text: 'Save', onclick: function () { var v = ex.value.trim(); if (!v) return; col('notes').doc(n.id).update({ title: et.value.trim().slice(0, 100), text: v.slice(0, 4000), updatedAt: SV() }).then(function () { S.editNote = null; return record('note.edit', 'Changed a note', 'verified', 'you'); }).catch(function (e) { S.notice = nice(e); render(); }); } }),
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
      try { var r = await col('memories').add({ text: t.slice(0, 300), source: 'you', createdAt: SV() }); var b = await r.get({ source: 'server' }); await record('memory.save', 'Saved to memory: ' + t, b.exists ? 'verified' : 'failed', 'you'); } catch (e) { S.notice = nice(e); }
      render();
    } })));
    var c = h('div', { class: 'card' }, h('h2', { text: 'Saved (' + S.memories.length + ')' }));
    if (!S.memories.length) c.appendChild(h('p', { class: 'mute', text: 'Nothing saved yet.' }));
    S.memories.forEach(function (m) {
      if (S.editMem === m.id) {
        var inp = h('input', { maxlength: 300 }); inp.value = m.text;
        c.appendChild(h('div', { class: 'item' }, h('div', { class: 'grow' }, inp), h('button', { class: 'small fit', text: 'Save', onclick: function () { var v = inp.value.trim(); if (!v) return; col('memories').doc(m.id).update({ text: v.slice(0, 300) }).then(function () { S.editMem = null; return record('memory.edit', 'Changed a memory: ' + v, 'verified', 'you'); }); } }), h('button', { class: 'small ghost fit', text: 'Cancel', onclick: function () { S.editMem = null; render(); } })));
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
  function viewSettings() {
    var el = h('div', {}, h('h1', { text: 'Settings' }));
    var tot = { n: 0, i: 0, o: 0, c: 0 }, by = {};
    S.usage.forEach(function (u) { tot.n++; tot.i += u.inTok || 0; tot.o += u.outTok || 0; tot.c += u.costUsd || 0; var b = by[u.provider] = by[u.provider] || { n: 0, c: 0 }; b.n++; b.c += u.costUsd || 0; });
    var cc = h('div', { class: 'card' }, h('h2', { text: 'AI use this month' }), h('p', { text: tot.n + ' AI calls · ' + tot.i + ' tokens in · ' + tot.o + ' out · about ' + money(tot.c) }));
    Object.keys(by).forEach(function (k) { cc.appendChild(h('span', { class: 'chip', text: k + ': ' + by[k].n + ' (' + money(by[k].c) + ')' })); });
    cc.appendChild(h('p', { class: 'mute', text: 'Estimates from the prices in the code, which must be checked against each provider. Quick commands cost nothing.' }));
    el.appendChild(cc);
    var hc = h('div', { class: 'card' }, h('h2', { text: 'Assistant status' }));
    if (!S.health) { hc.appendChild(h('p', { class: 'mute', text: 'Checking...' })); loadHealth(); }
    else if (S.health.error) hc.appendChild(h('p', { class: 'err', text: S.health.error }));
    else {
      hc.appendChild(h('p', { text: S.health.projectSet ? 'Server is set up.' : 'Server is missing FIREBASE_PROJECT_ID (see README).', class: S.health.projectSet ? 'ok' : 'err' }));
      hc.appendChild(h('p', { text: S.health.models.length ? 'AI models connected: ' + S.health.models.join(', ') : 'No AI model is connected yet. Quick commands still work.' }));
    }
    el.appendChild(hc);
    var pc = h('div', { class: 'card stack' }, h('h2', { text: 'Phone alerts' }), h('p', { class: 'mute', text: PUSH.on() ? 'On for this phone. Your reminders arrive even when the app is closed.' : 'Get your reminders as phone notifications, even when the app is closed. Each alert holds the reminder text you wrote and the time; the server keeps that until the alert is sent.' }));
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
    el.appendChild(h('div', { class: 'card' }, h('h2', { text: 'Your data and privacy' }),
      h('p', { class: 'mute', text: 'Your notes, tasks, chat and history are stored in your own private area of Firebase. The database rules let only your account read or change them. They are encrypted in transit and at rest by Google, but they are not end-to-end encrypted, so Google can technically access stored data. When you use the AI, your message plus a small part of your memory, notes and open tasks is sent to the AI company that answers it. Before that, emails, phone numbers, card-style numbers and similar details are replaced with placeholders, but names and details written in normal sentences are not hidden. Quick commands such as "add task" are handled on our server and are not sent to an AI company. Nothing is sold or used for ads.' }),
      h('div', { class: 'stack' }, h('button', { class: 'ghost', text: 'Download all my data', onclick: exportAll }), h('button', { class: 'danger', text: 'Delete all my data and account', onclick: wipe }), h('button', { class: 'ghost', text: 'Sign out', onclick: function () { PUSH.disable().catch(function () { }).then(function () { auth.signOut(); }); } }))));
    return el;
  }
  async function loadHealth() { try { var r = await fetch(API + '/api/health'); S.health = await r.json(); } catch (e) { S.health = { error: 'Could not reach the assistant server.' }; } if (S.tab === 'settings') render(); }
  async function exportAll() {
    try {
      var out = { exportedAt: new Date().toISOString(), email: S.user.email };
      for (var n of ['tasks', 'notes', 'memories', 'history', 'chats', 'approvals', 'usage']) { var s = await col(n).get(); out[n] = s.docs.map(function (d) { var o = d.data(); Object.keys(o).forEach(function (k) { if (o[k] && o[k].toMillis) o[k] = new Date(o[k].toMillis()).toISOString(); }); o.id = d.id; return o; }); }
      var a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })), download: 'vyqil-assistant-data.json' }); document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { S.notice = nice(e); render(); }
  }
  async function wipe() {
    if (prompt('This permanently deletes everything and your account. Type DELETE to confirm.') !== 'DELETE') return;
    try {
      await PUSH.disable().catch(function () { });
      for (var n of ['tasks', 'notes', 'memories', 'history', 'chats', 'approvals', 'usage']) { var again = true; while (again) { var s = await col(n).limit(400).get(); again = !s.empty; var b = db.batch(); s.docs.forEach(function (d) { b.delete(d.ref); }); if (again) await b.commit(); } }
      try { await S.user.delete(); } catch (e) { alert('Your data is deleted. To remove the account itself, sign out, sign in again and tap this button once more.'); }
      auth.signOut();
    } catch (e) { S.notice = nice(e); render(); }
  }

  // ---------- sign-in screen ----------
  function viewAuth() {
    var em = h('input', { type: 'email', placeholder: 'Email', autocomplete: 'email', 'aria-label': 'Email' }), pw = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password', 'aria-label': 'Password' });
    var msg = h('p', { class: 'err', text: S.authMsg });
    function go(fn) { msg.className = 'err'; msg.textContent = ''; return fn().catch(function (e) { msg.textContent = nice(e); }); }
    return h('div', { class: 'auth' }, h('img', { class: 'logo', src: 'icon.svg', alt: '' }), h('h1', { class: 'center', text: 'Vyqil Assistant' }), h('p', { class: 'center mute', text: 'Your tasks, reminders and memory in one place.' }),
      h('div', { class: 'card stack' },
        h('button', { text: 'Continue with Google', onclick: function () { go(function () { return auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); }); } }),
        h('div', { class: 'mute center', text: 'or use email' }), em, pw, msg,
        h('button', { class: 'ghost', text: 'Sign in', onclick: function () { go(function () { return auth.signInWithEmailAndPassword(em.value.trim(), pw.value); }); } }),
        h('button', { class: 'ghost', text: 'Create account', onclick: function () { go(function () { return auth.createUserWithEmailAndPassword(em.value.trim(), pw.value); }); } }),
        h('button', { class: 'ghost', text: 'Forgot password', onclick: function () { go(function () { return auth.sendPasswordResetEmail(em.value.trim()).then(function () { msg.className = 'ok'; msg.textContent = 'If that email has an account, a reset link is on its way.'; }); }); } })));
  }

  // ---------- shell ----------
  function render() {
    var keepScroll = window.scrollY; clear(root);
    if (!S.user) { root.appendChild(viewAuth()); return; }
    var v = { home: viewHome, chat: viewChat, tasks: viewTasks, notes: viewNotes, memory: viewMemory, history: viewHistory, settings: viewSettings }[S.tab]();
    root.appendChild(v);
    var due = dueReminders().length + S.approvals.length;
    root.appendChild(h('nav', { class: 'tabs', 'aria-label': 'Main' }, TABS.map(function (t) {
      return h('button', { class: S.tab === t[0] ? 'on' : '', 'aria-label': t[1], onclick: function () { S.tab = t[0]; S.notice = ''; render(); window.scrollTo(0, 0); } }, icon(t[0]), h('span', { class: 'lbl', text: t[1] }), (t[0] === 'home' && due) ? h('span', { class: 'dot', text: String(due) }) : null);
    })));
    if (S.tab === 'chat') window.scrollTo(0, document.body.scrollHeight); else window.scrollTo(0, keepScroll);
  }

  // ---------- live data ----------
  function listen(name, q, key) {
    return q.onSnapshot(function (s) { S[key] = s.docs.map(function (d) { var o = d.data(); o.id = d.id; if (o.createdAt === null) o.createdAt = Date.now(); return o; }); if (key === 'tasks') PUSH.soon(); render(); }, function (e) { S.notice = nice(e); render(); });
  }
  auth.onAuthStateChanged(function (u) {
    S.unsubs.forEach(function (f) { f(); }); S.unsubs = []; S.user = u; S.tasks = S.notes = S.memories = S.history = S.chats = S.approvals = S.usage = []; S.tab = 'home'; S.health = null;
    if (u) {
      var ms0 = new Date(); ms0.setDate(1); ms0.setHours(0, 0, 0, 0);
      S.unsubs = [
        listen('tasks', col('tasks').orderBy('createdAt', 'desc').limit(200), 'tasks'),
        listen('notes', col('notes').orderBy('createdAt', 'desc').limit(300), 'notes'),
        listen('memories', col('memories').orderBy('createdAt', 'desc').limit(200), 'memories'),
        listen('history', col('history').orderBy('createdAt', 'desc').limit(60), 'history'),
        listen('chats', col('chats').orderBy('createdAt', 'desc').limit(30), 'chats'),
        listen('approvals', col('approvals').where('status', '==', 'pending').limit(20), 'approvals'),
        listen('usage', col('usage').where('createdAt', '>=', ms0).limit(1000), 'usage')
      ];
    }
    render();
  });
  render();
})();
