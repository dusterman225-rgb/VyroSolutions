(function () {
  'use strict';
  var cfg = window.FIREBASE_CONFIG || {}, API = String(window.ASSISTANT_API || '').replace(/\/+$/, ''), root = document.getElementById('app');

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

  var S = { user: null, tab: 'home', tasks: [], memories: [], history: [], chats: [], approvals: [], usage: [], unsubs: [], busy: false, notice: '', health: null, draft: { chat: '', task: '', due: '', mem: '' }, authMsg: '', editMem: null, notified: {} };
  var TABS = [['home', 'Home'], ['chat', 'Chat'], ['tasks', 'Tasks'], ['memory', 'Memory'], ['history', 'History'], ['settings', 'Settings']];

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
    var recent = S.chats.slice(0, 8).reverse().map(function (c) { return { role: c.role, text: c.text }; });
    try { await col('chats').add({ role: 'user', text: text.slice(0, 2000), createdAt: SV() }); } catch (e) { S.busy = false; S.notice = nice(e); render(); return; }
    var out, status = 0;
    try {
      var tok = await S.user.getIdToken();
      var r = await fetch(API + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok }, body: JSON.stringify({
        text: text, tz: new Date().getTimezoneOffset(),
        context: { memories: S.memories.slice(0, 40).map(function (m) { return { text: m.text }; }), tasks: S.tasks.slice(0, 60).map(function (t) { return { id: t.id, title: t.title, done: !!t.done, dueAt: t.dueAt || null }; }), recent: recent } }) });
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
  function taskRow(t) {
    return h('div', { class: 'item' + (t.done ? ' done' : '') },
      h('input', { type: 'checkbox', checked: t.done ? true : false, 'aria-label': 'Done', onchange: function (e) { col('tasks').doc(t.id).update(e.target.checked ? { done: true, doneAt: SV() } : { done: false, reminded: false }).catch(function (x) { S.notice = nice(x); render(); }); } }),
      h('div', { class: 'grow' }, h('div', { class: 't', text: t.title }), (t.dueAt ? h('div', { class: 'mute', text: (t.remindAt ? 'Reminder ' : 'Due ') + fmt(t.dueAt) }) : null)),
      h('button', { class: 'small ghost fit', text: 'Delete', onclick: function () { if (confirm('Delete this task?')) col('tasks').doc(t.id).delete().then(function () { return record('task.delete', 'Deleted task: ' + t.title, 'verified', 'you'); }); } }));
  }
  function viewChat() {
    var el = h('div', {}, h('h1', { text: 'Chat' }));
    var list = S.chats.slice().reverse();
    if (!list.length) el.appendChild(h('p', { class: 'mute', text: 'Say hello, or try a quick command like "add task buy milk".' }));
    list.forEach(function (m) { el.appendChild(h('div', { class: 'msg ' + m.role }, m.text, (m.role === 'assistant' && m.via && m.via !== 'error') ? h('div', { class: 'mute', style: 'font-size:.75rem;margin-top:4px', text: 'via ' + m.via }) : null)); });
    if (S.busy) el.appendChild(h('div', { class: 'msg assistant mute', text: 'Thinking...' }));
    var ta = h('textarea', { placeholder: 'Message Vyqil', maxlength: 2000, 'aria-label': 'Message' }); ta.value = S.draft.chat;
    ta.addEventListener('input', function () { S.draft.chat = ta.value; });
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(ta.value); } });
    el.appendChild(h('div', { class: 'chatbox' }, ta, h('button', { text: S.busy ? 'Working...' : 'Send', disabled: S.busy, onclick: function () { sendChat(ta.value); } })));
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
    var nc = h('div', { class: 'card' }, h('h2', { text: 'Reminders' }), h('p', { class: 'mute', text: 'Reminders show on Home and can pop up as a notification while the app is open. Alerts when the app is closed need push notifications, which come in a later step.' }));
    nc.appendChild(h('button', { class: 'ghost', text: ('Notification' in window) ? (Notification.permission === 'granted' ? 'Notifications are on' : 'Turn on notifications') : 'Notifications not supported here', disabled: !('Notification' in window) || Notification.permission === 'granted', onclick: function () { Notification.requestPermission().then(render); } }));
    el.appendChild(nc);
    el.appendChild(h('div', { class: 'card' }, h('h2', { text: 'Your data and privacy' }),
      h('p', { class: 'mute', text: 'Your notes, tasks, chat and history are stored in your own private area of Firebase. The database rules let only your account read or change them. They are encrypted in transit and at rest by Google, but they are not end-to-end encrypted, so Google can technically access stored data. When you use the AI, your message plus a small part of your memory and open tasks is sent to the AI companies the app is connected to. Nothing is sold or used for ads.' }),
      h('div', { class: 'stack' }, h('button', { class: 'ghost', text: 'Download all my data', onclick: exportAll }), h('button', { class: 'danger', text: 'Delete all my data and account', onclick: wipe }), h('button', { class: 'ghost', text: 'Sign out', onclick: function () { auth.signOut(); } }))));
    return el;
  }
  async function loadHealth() { try { var r = await fetch(API + '/api/health'); S.health = await r.json(); } catch (e) { S.health = { error: 'Could not reach the assistant server.' }; } if (S.tab === 'settings') render(); }
  async function exportAll() {
    try {
      var out = { exportedAt: new Date().toISOString(), email: S.user.email };
      for (var n of ['tasks', 'memories', 'history', 'chats', 'approvals', 'usage']) { var s = await col(n).get(); out[n] = s.docs.map(function (d) { var o = d.data(); Object.keys(o).forEach(function (k) { if (o[k] && o[k].toMillis) o[k] = new Date(o[k].toMillis()).toISOString(); }); o.id = d.id; return o; }); }
      var a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })), download: 'vyqil-assistant-data.json' }); document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { S.notice = nice(e); render(); }
  }
  async function wipe() {
    if (prompt('This permanently deletes everything and your account. Type DELETE to confirm.') !== 'DELETE') return;
    try {
      for (var n of ['tasks', 'memories', 'history', 'chats', 'approvals', 'usage']) { var again = true; while (again) { var s = await col(n).limit(400).get(); again = !s.empty; var b = db.batch(); s.docs.forEach(function (d) { b.delete(d.ref); }); if (again) await b.commit(); } }
      try { await S.user.delete(); } catch (e) { alert('Your data is deleted. To remove the account itself, sign out, sign in again and tap this button once more.'); }
      auth.signOut();
    } catch (e) { S.notice = nice(e); render(); }
  }

  // ---------- sign-in screen ----------
  function viewAuth() {
    var em = h('input', { type: 'email', placeholder: 'Email', autocomplete: 'email', 'aria-label': 'Email' }), pw = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password', 'aria-label': 'Password' });
    var msg = h('p', { class: 'err', text: S.authMsg });
    function go(fn) { msg.className = 'err'; msg.textContent = ''; return fn().catch(function (e) { msg.textContent = nice(e); }); }
    return h('div', {}, h('img', { class: 'logo', src: 'icon.svg', alt: '' }), h('h1', { class: 'center', text: 'Vyqil Assistant' }), h('p', { class: 'center mute', text: 'Your tasks, reminders and memory in one place.' }),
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
    var v = { home: viewHome, chat: viewChat, tasks: viewTasks, memory: viewMemory, history: viewHistory, settings: viewSettings }[S.tab]();
    root.appendChild(v);
    var due = dueReminders().length + S.approvals.length;
    root.appendChild(h('nav', { class: 'tabs', 'aria-label': 'Main' }, TABS.map(function (t) {
      return h('button', { class: S.tab === t[0] ? 'on' : '', text: t[1] + (t[0] === 'home' && due ? ' (' + due + ')' : ''), onclick: function () { S.tab = t[0]; S.notice = ''; render(); window.scrollTo(0, 0); } });
    })));
    if (S.tab === 'chat') window.scrollTo(0, document.body.scrollHeight); else window.scrollTo(0, keepScroll);
  }

  // ---------- live data ----------
  function listen(name, q, key) {
    return q.onSnapshot(function (s) { S[key] = s.docs.map(function (d) { var o = d.data(); o.id = d.id; if (o.createdAt === null) o.createdAt = Date.now(); return o; }); render(); }, function (e) { S.notice = nice(e); render(); });
  }
  auth.onAuthStateChanged(function (u) {
    S.unsubs.forEach(function (f) { f(); }); S.unsubs = []; S.user = u; S.tasks = S.memories = S.history = S.chats = S.approvals = S.usage = []; S.tab = 'home'; S.health = null;
    if (u) {
      var ms0 = new Date(); ms0.setDate(1); ms0.setHours(0, 0, 0, 0);
      S.unsubs = [
        listen('tasks', col('tasks').orderBy('createdAt', 'desc').limit(200), 'tasks'),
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
