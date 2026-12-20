// VyqilCaters: catering jobs, menu, clients, staff shifts, vendors, expenses and invoices. Runs on the shared Vyqil engine (../vertical/engine.js).
window.VQ_APP = {
  community: { product: 'caters', inbound: { addKind: 'client', addDefaults: {}, addLabel: 'Add as client', inboxTitle: 'Catering requests near you', listTitle: 'My catering in the community', catLabel: 'Catering you offer' } },
  id: 'caters', name: 'VyqilCaters', who: 'For caterers and food service businesses', tag: 'Catering jobs, menus, staff, costs and invoices in one place.', alertText: 'catering dates, deposits and supplier payments',
  tabKinds: ['job', 'client', 'menu'],
  kinds: {
    client: { label: 'Client', plural: 'Clients', icon: '👤', stage: 'status', closed: function (r) { return r.status === 'Past client'; },
      title: function (r) { return r.company || r.name || 'Client'; },
      fields: [{ k: 'name', l: 'Contact name', t: 'text', req: 1 }, { k: 'company', l: 'Company (if any)', t: 'text' }, { k: 'phone', l: 'Phone', t: 'tel' }, { k: 'email', l: 'Email', t: 'email', hint: 'Used to send them the client portal link.' }, { k: 'status', l: 'Status', t: 'select', o: ['Inquiry', 'Active client', 'Past client'], req: 1 }, { k: 'source', l: 'How they found you', t: 'select', o: ['Referral', 'Vyqil Community', 'Instagram or Facebook', 'Google', 'Venue or planner', 'Repeat customer', 'Other'] }, { k: 'diet', l: 'Dietary needs to remember', t: 'area', hint: 'Allergies, vegetarian, halal, kosher, and so on.' }, { k: 'notes', l: 'Notes', t: 'area' }],
      sub: function (r) { return [r.company ? r.name : '', r.phone, r.email].filter(Boolean).join(' · '); } },
    job: { label: 'Catering job', plural: 'Catering jobs', icon: '🍽️', stage: 'status', closed: function (r) { return r.status === 'Done' || r.status === 'Cancelled'; },
      sort: function (a, b) { return (a.date || '9999') < (b.date || '9999') ? -1 : 1; },
      checklist: { tpl: 'prep', base: 'date', name: 'prep checklist' },
      title: function (r) { return r.title || 'Catering job'; },
      fields: [{ k: 'title', l: 'Job name', t: 'text', req: 1, h: 'Smith wedding dinner, Acme lunch' }, { k: 'client', l: 'Client', t: 'link', to: 'client', req: 1 }, { k: 'type', l: 'Kind of event', t: 'select', o: ['Wedding', 'Corporate lunch or meeting', 'Birthday or party', 'Holiday party', 'Fundraiser or gala', 'Funeral or memorial', 'Graduation', 'Drop-off order', 'Other'], req: 1 }, { k: 'date', l: 'Event date', t: 'date', req: 1, cal: 1, alert: { hour: 8 }, lbl: 'Catering job', hint: 'It goes on your calendar with a reminder that morning.' }, { k: 'time', l: 'Serve time', t: 'time' }, { k: 'style', l: 'Service style', t: 'select', o: ['Drop-off', 'Buffet', 'Plated', 'Family style', 'Food stations', 'Appetizers and cocktail', 'Boxed meals', 'Other'] }, { k: 'venue', l: 'Venue', t: 'text' }, { k: 'venueAddress', l: 'Venue address', t: 'text' }, { k: 'guests', l: 'Headcount', t: 'number' }, { k: 'perHead', l: 'Price per person', t: 'money', hint: 'Use "Total from headcount" on the job to fill in the total.' }, { k: 'total', l: 'Total price', t: 'money' }, { k: 'deposit', l: 'Deposit received', t: 'money' }, { k: 'status', l: 'Status', t: 'select', o: ['Inquiry', 'Quoted', 'Booked', 'Prep', 'Done', 'Cancelled'], req: 1 }, { k: 'menuText', l: 'Menu for this job', t: 'area', hint: 'One dish per line.' }, { k: 'diet', l: 'Allergies and dietary needs', t: 'area' }, { k: 'notes', l: 'Notes', t: 'area' }],
      sub: function (r) { return [r.date ? Q.u.fmtDate(r.date) : '', r.guests ? r.guests + ' guests' : '', r.venue].filter(Boolean).join(' · '); }, amount: function (r) { return r.total || ''; },
      actions: [
        { l: 'Total from headcount', group: 'Quote and bill', show: function (r) { return r.guests && r.perHead; }, run: async function (r) { var t = Math.round((+r.guests || 0) * (+r.perHead || 0)); await Q.recs().doc(r.id).update({ total: t, updatedAt: Q.FV.serverTimestamp() }); Q.tools.showText('Total updated', r.guests + ' guests x ' + Q.u.money(r.perHead) + ' = ' + Q.u.money(t)); } },
        { l: 'Quote or job summary to share', group: 'Quote and bill', run: function (r) { A.fn.summary(r); } },
        { l: 'Prep and shopping sheet', group: 'Quote and bill', run: function (r) { A.fn.prepSheet(r); } },
        { l: 'Text the client', group: 'Quote and bill', show: function (r) { var c = r.client ? Q.get(r.client) : null; return !!(c && c.phone); }, run: function (r) { var c = Q.get(r.client); location.href = Q.tools.smsUrl(c.phone, ''); } },
        { l: 'Create an invoice for this job', group: 'Quote and bill', run: function (r) { var left = Math.max(0, (r.total || 0) - (r.deposit || 0)); Q.openForm('invoice', null, { client: r.client, job: r.id, date: Q.u.today(), amount: left || r.total || '' }); } },
        { l: 'Add a staff shift', group: 'Staff and costs', run: function (r) { Q.openForm('shift', null, { job: r.id }); } },
        { l: 'Add a cost for this job', group: 'Staff and costs', run: function (r) { Q.openForm('expense', null, { job: r.id, date: Q.u.today() }); } }
      ] },
    menu: { label: 'Menu item', plural: 'Menu', icon: '🥘', stage: 'category',
      fields: [{ k: 'name', l: 'Dish name', t: 'text', req: 1 }, { k: 'category', l: 'Category', t: 'select', o: ['Appetizer', 'Salad', 'Entree', 'Side', 'Dessert', 'Drink', 'Package or combo', 'Other'], req: 1 }, { k: 'price', l: 'Price per person', t: 'money' }, { k: 'cost', l: 'Your cost per person', t: 'money', hint: 'Ingredients per serving. Shows your food cost percent.' }, { k: 'diet', l: 'Dietary tags', t: 'text', h: 'Vegetarian, gluten free, contains nuts' }, { k: 'notes', l: 'Description or recipe notes', t: 'area' }],
      amount: function (r) { return r.price || ''; }, sub: function (r) { var p = +r.price || 0, c = +r.cost || 0; return [r.category, p && c ? 'food cost ' + Math.round(c / p * 100) + '%' : '', r.diet].filter(Boolean).join(' · '); } },
    tasting: { label: 'Tasting', plural: 'Tastings', icon: '🥄', stage: 'status', closed: function (r) { return r.status === 'Done' || r.status === 'Cancelled'; },
      sort: function (a, b) { return (a.date || '9999') < (b.date || '9999') ? -1 : 1; },
      title: function (r) { var c = r.client ? Q.get(r.client) : null; return 'Tasting' + (c ? ' · ' + Q.title(c) : ''); },
      fields: [{ k: 'client', l: 'Client', t: 'link', to: 'client', req: 1 }, { k: 'job', l: 'Catering job', t: 'link', to: 'job' }, { k: 'date', l: 'Date', t: 'date', req: 1, cal: 1, alert: { hour: 8 }, lbl: 'Tasting' }, { k: 'time', l: 'Time', t: 'time' }, { k: 'status', l: 'Status', t: 'select', o: ['Scheduled', 'Done', 'Cancelled'], req: 1 }, { k: 'notes', l: 'Dishes to serve, feedback', t: 'area' }],
      sub: function (r) { return [r.date ? Q.u.fmtDate(r.date) : '', r.time ? Q.u.fmtTime(r.time) : ''].filter(Boolean).join(' · '); } },
    shift: { label: 'Staff shift', plural: 'Staff schedule', icon: '🧑‍🍳', stage: 'role',
      sort: function (a, b) { return (a.start || '') < (b.start || '') ? -1 : 1; },
      title: function (r) { return (r.who || 'Staff') + (r.role ? ' · ' + r.role : ''); },
      fields: [{ k: 'job', l: 'Catering job', t: 'link', to: 'job', req: 1 }, { k: 'who', l: 'Who', t: 'text', req: 1 }, { k: 'role', l: 'Role', t: 'select', o: ['Chef or cook', 'Server', 'Bartender', 'Driver', 'Setup', 'Cleanup', 'Manager', 'Other'], req: 1 }, { k: 'phone', l: 'Phone', t: 'tel' }, { k: 'start', l: 'Start time', t: 'time' }, { k: 'hours', l: 'Hours', t: 'number' }, { k: 'pay', l: 'Pay for this shift', t: 'money' }, { k: 'notes', l: 'Notes', t: 'area' }],
      amount: function (r) { return r.pay || ''; }, sub: function (r) { var j = r.job ? Q.get(r.job) : null; return [j ? Q.title(j) : '', j && j.date ? Q.u.fmtDate(j.date) : '', r.start ? Q.u.fmtTime(r.start) : ''].filter(Boolean).join(' · '); },
      actions: [{ l: 'Text this person', show: function (r) { return !!r.phone; }, run: function (r) { var j = r.job ? Q.get(r.job) : null; location.href = Q.tools.smsUrl(r.phone, 'Hi ' + String(r.who || '').split(/\s+/)[0] + ', you are on for ' + (j ? Q.title(j) : 'a catering job') + (j && j.date ? ' on ' + Q.u.fmtDate(j.date) : '') + (r.start ? ' at ' + Q.u.fmtTime(r.start) : '') + '.'); } }] },
    vendor: { label: 'Supplier', plural: 'Suppliers and rentals', icon: '🚚', stage: 'category',
      fields: [{ k: 'name', l: 'Business name', t: 'text', req: 1 }, { k: 'category', l: 'What they supply', t: 'select', o: ['Produce', 'Meat and seafood', 'Dairy and eggs', 'Bakery', 'Beverages and bar', 'Dry goods', 'Rentals and equipment', 'Disposables and packaging', 'Staffing', 'Other'], req: 1 }, { k: 'contact', l: 'Contact person', t: 'text' }, { k: 'phone', l: 'Phone', t: 'tel' }, { k: 'email', l: 'Email', t: 'email' }, { k: 'notes', l: 'Notes', t: 'area', hint: 'Order days, minimums, account number.' }],
      sub: function (r) { return [r.phone, r.email].filter(Boolean).join(' · '); } },
    expense: { label: 'Cost', plural: 'Costs and expenses', icon: '🧾', stage: 'category', sort: function (a, b) { return (a.date || '') < (b.date || '') ? 1 : -1; },
      title: function (r) { return (r.category || 'Cost') + (r.note ? ' · ' + r.note : ''); },
      fields: [{ k: 'date', l: 'Date', t: 'date', req: 1 }, { k: 'amount', l: 'Amount', t: 'money', req: 1 }, { k: 'category', l: 'Category', t: 'select', o: ['Food and ingredients', 'Staff and wages', 'Rentals and equipment', 'Disposables and packaging', 'Fuel and delivery', 'Licenses and insurance', 'Marketing', 'Software', 'Other'], req: 1 }, { k: 'note', l: 'What it was for', t: 'text' }, { k: 'vendor', l: 'Supplier', t: 'link', to: 'vendor' }, { k: 'job', l: 'For which job (if any)', t: 'link', to: 'job', hint: 'Link it to a job to see that job’s profit.' }],
      amount: function (r) { return r.amount || ''; }, sub: function (r) { var j = r.job ? Q.get(r.job) : null; return [r.date ? Q.u.fmtDate(r.date) : '', j ? Q.title(j) : ''].filter(Boolean).join(' · '); }, addMenu: ['expense', 'job', 'invoice'] },
    invoice: { label: 'Invoice', plural: 'Invoices', icon: '💵', stage: 'status', closed: function (r) { return r.status === 'Paid' || r.status === 'Void'; }, sort: function (a, b) { return (a.date || '') < (b.date || '') ? 1 : -1; },
      title: function (r) { return (r.client ? Q.title(Q.get(r.client)) : 'Invoice') + (r.number ? ' #' + r.number : ''); },
      fields: [{ k: 'client', l: 'Client', t: 'link', to: 'client', req: 1 }, { k: 'job', l: 'Catering job', t: 'link', to: 'job' }, { k: 'number', l: 'Invoice number', t: 'text' }, { k: 'date', l: 'Date', t: 'date', req: 1 }, { k: 'amount', l: 'Amount', t: 'money', req: 1 }, { k: 'due', l: 'Due date', t: 'date', cal: 1, alert: { hour: 9 }, lbl: 'Invoice due' }, { k: 'status', l: 'Status', t: 'select', o: ['Unpaid', 'Paid', 'Void'], req: 1 }, { k: 'notes', l: 'Notes', t: 'area', hint: 'Deposit, final balance, what it covers.' }],
      amount: function (r) { return r.amount || 0; }, sub: function (r) { return r.due ? 'Due ' + Q.u.fmtDate(r.due) : ''; } }
  },
  // Prep checklist. Each step is due this many days from the job date (negative = before).
  checklists: {
    prep: [['Sign the contract and collect the deposit', -45], ['Confirm headcount and dietary needs', -21], ['Finalize the menu with the client', -14], ['Book staff and rentals', -14], ['Order specialty ingredients', -7], ['Final headcount from client', -5], ['Confirm venue access, kitchen and parking', -3], ['Place the main food orders', -3], ['Prep and shopping sheet printed', -2], ['Prep ahead and pack the van', -1], ['Event day: serve', 0], ['Send the final invoice and ask for a review', 2]].map(function (x) { return { t: x[0], off: x[1] }; })
  },
  stats: [
    { l: 'Jobs this week', fn: function (rs, t) { var e = Q.u.addDays(t, 7); return rs.filter(function (r) { return r.kind === 'job' && r.date >= t && r.date <= e && r.status !== 'Cancelled' && r.status !== 'Done'; }).length; } },
    { l: 'Quotes waiting', fn: function (rs) { return rs.filter(function (r) { return r.kind === 'job' && r.status === 'Quoted'; }).length; } },
    { l: 'Unpaid', fn: function (rs) { var s = 0; rs.forEach(function (r) { if (r.kind === 'invoice' && r.status === 'Unpaid') s += r.amount || 0; }); return Q.u.money(s); } }
  ],
  watch: []
};

(function () {
  'use strict';
  var A = window.VQ_APP, K = A.kinds;
  function U() { return Q.u; }
  function el(t, c, x) { return U().el(t, c, x); }
  function money(c) { return U().money(c); }
  function fmt(d) { return d ? U().fmtDate(d) : ''; }
  function jName(id) { var j = id ? Q.get(id) : null; return j ? Q.title(j) : ''; }
  function sms(phone, body) { if (phone) window.location.href = 'sms:' + String(phone).replace(/[^\d+]/g, '') + (body ? (/iPhone|iPad|iPod/.test(navigator.userAgent) ? '&body=' : '?body=') + encodeURIComponent(body) : ''); }
  function addHelper(rec, o) { var cur = String(rec.helpers || ''); if (cur.indexOf(o.bizName) >= 0) return null; return { helpers: (cur ? cur + ', ' : '') + o.bizName }; }
  A.fn = A.fn || {};

  // ---------- money for one job: costs linked to it, staff pay, invoices ----------
  function costOf(jobId, rs) { var s = 0; (rs || Q.S.recs).forEach(function (r) { if (r.kind === 'expense' && r.job === jobId) s += r.amount || 0; if (r.kind === 'shift' && r.job === jobId) s += r.pay || 0; }); return s; }

  // ---------- watch list: things that need attention ----------
  A.watch.push({ l: 'Quotes for jobs in the next 14 days (not booked yet)', noun: 'quote', fn: function (rs, t) { return rs.filter(function (r) { return r.kind === 'job' && r.status === 'Quoted' && r.date && r.date >= t && r.date <= U().addDays(t, 14); }); }, sub: function (r) { return fmt(r.date) + ' · ' + (r.total ? money(r.total) : 'no price yet'); } });
  A.watch.push({ l: 'Booked jobs within 21 days with no deposit', noun: 'job', fn: function (rs, t) { return rs.filter(function (r) { return r.kind === 'job' && (r.status === 'Booked' || r.status === 'Prep') && !(r.deposit > 0) && r.date && r.date >= t && r.date <= U().addDays(t, 21); }); }, sub: function (r) { return fmt(r.date) + ' · no deposit recorded'; } });
  A.watch.push({ l: 'Jobs within 10 days with no staff scheduled', noun: 'job', fn: function (rs, t) { return rs.filter(function (j) { return j.kind === 'job' && j.date && j.date >= t && j.date <= U().addDays(t, 10) && (j.status === 'Booked' || j.status === 'Prep') && !rs.some(function (s) { return s.kind === 'shift' && s.job === j.id; }); }); }, sub: function (r) { return fmt(r.date) + ' · ' + (r.guests || '?') + ' guests'; } });
  A.watch.push({ l: 'Unpaid invoices past due', noun: 'invoice', fn: function (rs, t) { return rs.filter(function (r) { return r.kind === 'invoice' && r.status === 'Unpaid' && r.due && r.due < t; }); }, sub: function (r) { return 'Due ' + fmt(r.due) + ' · ' + money(r.amount); } });
  A.watch.push({ l: 'Jobs past their date: update the status', noun: 'job', fn: function (rs, t) { return rs.filter(function (r) { return r.kind === 'job' && r.date && r.date < t && r.status !== 'Done' && r.status !== 'Cancelled'; }); }, sub: function (r) { return 'Was ' + fmt(r.date) + '. Mark it Done or Cancelled.'; } });

  // ---------- share a plain-text quote / job summary ----------
  A.fn.summary = function (j) {
    var c = j.client ? Q.get(j.client) : null, lines = [(Q.title(j)) + (j.type ? ' (' + j.type + ')' : '')];
    if (c) lines.push('For: ' + Q.title(c));
    if (j.date) lines.push('Date: ' + fmt(j.date) + (j.time ? ' at ' + U().fmtTime(j.time) : ''));
    if (j.venue) lines.push('Venue: ' + j.venue + (j.venueAddress ? ', ' + j.venueAddress : ''));
    if (j.style) lines.push('Service: ' + j.style);
    if (j.guests) lines.push('Headcount: ' + j.guests);
    if (j.menuText) lines.push('', 'Menu:', String(j.menuText).split('\n').map(function (x) { return '  ' + x.trim(); }).filter(function (x) { return x.trim(); }).join('\n'));
    if (j.diet) lines.push('', 'Dietary needs: ' + j.diet);
    if (j.perHead) lines.push('', 'Price per person: ' + money(j.perHead));
    if (j.total) lines.push('Total: ' + money(j.total));
    if (j.deposit) lines.push('Deposit received: ' + money(j.deposit), 'Balance: ' + money(Math.max(0, (j.total || 0) - j.deposit)));
    Q.tools.showText('Job summary', lines.join('\n'));
  };

  // ---------- prep and shopping sheet: the menu, headcount, staff and notes on one page ----------
  A.fn.prepSheet = function (j) {
    var lines = ['PREP SHEET: ' + Q.title(j), (j.date ? fmt(j.date) : 'No date') + (j.time ? ' serve at ' + U().fmtTime(j.time) : '') + (j.guests ? ' · ' + j.guests + ' guests' : '')];
    if (j.venue) lines.push('At: ' + j.venue + (j.venueAddress ? ', ' + j.venueAddress : ''));
    if (j.diet) lines.push('', 'ALLERGIES AND DIETARY: ' + j.diet);
    var menu = String(j.menuText || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    if (menu.length) { lines.push('', 'MENU'); menu.forEach(function (m) { lines.push('  [ ] ' + m + (j.guests ? '  (for ' + j.guests + ')' : '')); }); }
    var sh = Q.byKind('shift').filter(function (s) { return s.job === j.id; });
    if (sh.length) { lines.push('', 'STAFF'); sh.forEach(function (s) { lines.push('  ' + (s.start ? U().fmtTime(s.start) + '  ' : '') + s.who + ' (' + (s.role || '') + ')' + (s.hours ? ' ' + s.hours + ' hrs' : '')); }); }
    if (j.notes) lines.push('', 'NOTES: ' + j.notes);
    Q.tools.showText('Prep sheet', lines.join('\n'));
  };

  // ---------- Tools and settings hub ----------
  A.hub = function (v) {
    var n = function (k) { return Q.byKind(k).length + ' total'; }, open = Q.tools.open;
    Q.tools.hubGroup(v, 'Catering', [['Catering jobs', n('job'), open('job')], ['Clients', n('client'), open('client')], ['Tastings', n('tasting'), open('tasting')], ['Menu', n('menu'), open('menu')]]);
    Q.tools.hubGroup(v, 'Team and suppliers', [['Staff schedule', n('shift'), open('shift')], ['Suppliers and rentals', n('vendor'), open('vendor')]]);
    Q.tools.hubGroup(v, 'Finances', [['Invoices', n('invoice'), open('invoice')], ['Costs and expenses', n('expense'), open('expense')], ['Reports and tax summary', 'Profit per job, food cost', function () { Q.S.tab = 'reports'; Q.render(); }]]);
  };

  // ---------- Community: search near the venue ----------
  A.community.place = function (r) { return r && (r.venueAddress || r.venue) ? r : null; };
  A.community.placeText = function (r) { return r.venueAddress || r.venue; };
  A.community.places = function () { return Q.byKind('job').filter(function (e) { return e.venueAddress || e.venue; }); };
  A.community.chosen = { events: addHelper, services: addHelper, photo: addHelper, contractor: addHelper };
  A.community.inbound.addDefaults = { status: 'Inquiry', source: 'Vyqil Community' };
  K.job.addMenu = ['job', 'client', 'shift', 'expense', 'tasting'];
  K.client.addMenu = ['client', 'job', 'invoice'];
  K.shift.addMenu = ['shift', 'job'];
  var jf = K.job.fields, ni = jf.map(function (f) { return f.k; }).indexOf('notes');
  jf.splice(ni < 0 ? jf.length : ni, 0, { k: 'helpers', l: 'Hired through Vyqil', t: 'text', hint: 'Filled in when you choose a Vyqil business from "Find a Vyqil".' });
  [['Find an event planner', 'events', 'Wedding', 'Event planner needed'], ['Find a cleaning crew', 'services', 'House cleaning', 'Cleanup after an event'], ['Find a photographer', 'photo', 'Events', 'Photographer needed']].forEach(function (x) {
    K.job.actions.push({ l: x[0], group: 'Find a Vyqil', saveFirst: true, run: function (r) { Q.community.find(r, { target: x[1], cat: x[2], title: x[3] + ': ' + (r.title || 'an event') }); } });
  });
  K.client.actions = (K.client.actions || []).concat([
    { l: 'Call', show: function (r) { return !!r.phone; }, run: function (r) { window.location.href = 'tel:' + String(r.phone).replace(/[^\d+]/g, ''); } },
    { l: 'Text', show: function (r) { return !!r.phone; }, run: function (r) { sms(r.phone); } },
    { l: 'Create a catering job for this client', run: function (r) { Q.openForm('job', null, { client: r.id, status: 'Inquiry' }); } }]);

  // ---------- reports: profit per job, food cost, who owes you, tax summary ----------
  function paid() { return Q.byKind('invoice').filter(function (i) { return i.status === 'Paid'; }).map(function (i) { var d = U().isDate(i.paidOn) ? i.paidOn : i.date; return { date: d || '', amount: i.amount || 0 }; }).filter(function (x) { return U().isDate(x.date); }); }
  function exps() { return Q.byKind('expense').filter(function (e) { return U().isDate(e.date); }); }
  function sum(rows) { var s = 0; rows.forEach(function (x) { s += x.amount || 0; }); return s; }
  function summaryFor(year) { var by = {}, ex = 0; exps().filter(function (e) { return e.date.slice(0, 4) === year; }).forEach(function (e) { by[e.category || 'Other'] = (by[e.category || 'Other'] || 0) + (e.amount || 0); ex += e.amount || 0; }); return { year: year, income: sum(paid().filter(function (x) { return x.date.slice(0, 4) === year; })), expenses: ex, by: by }; }
  function reportsView(v) {
    var TL = Q.tools, now = new Date(), ym = U().ymd(now).slice(0, 7), td = U().today(), inc = paid(), ex = exps();
    v.appendChild(el('h2', '', 'Reports')); var st = el('div', 'stat'), owed = 0;
    Q.byKind('invoice').forEach(function (i) { if (i.status === 'Unpaid') owed += i.amount || 0; });
    [[money(sum(inc.filter(function (x) { return x.date.slice(0, 7) === ym; }))), 'Received this month'], [money(sum(ex.filter(function (e) { return e.date.slice(0, 7) === ym; }))), 'Costs'], [money(owed), 'Owed to you']].forEach(function (x) { var d = el('div'); d.appendChild(el('b', '', x[0])); d.appendChild(el('span', '', x[1])); st.appendChild(d); });
    v.appendChild(st);
    v.appendChild(el('h2', '', 'Who owes you')); var c1 = el('div', 'card'); v.appendChild(c1); var ag = [0, 0, 0];
    Q.byKind('invoice').forEach(function (i) { if (i.status !== 'Unpaid') return; var days = i.due && U().isDate(i.due) ? U().diff(td, i.due) : 0; ag[days > 60 ? 2 : days > 30 ? 1 : 0] += i.amount || 0; });
    [['Current or up to 30 days late', ag[0]], ['31 to 60 days late', ag[1]], ['Over 60 days late', ag[2]]].forEach(function (x) { var r = el('div', 'row'), m = el('div', 'm'); m.appendChild(el('b', '', x[0])); r.appendChild(m); r.appendChild(el('span', 'amt', money(x[1]))); c1.appendChild(r); });
    v.appendChild(el('h2', '', 'Last 6 months')); var c2 = el('div', 'card'); v.appendChild(c2); var months = [];
    for (var i = 5; i >= 0; i--) months.push(U().ymd(new Date(now.getFullYear(), now.getMonth() - i, 1)).slice(0, 7));
    var data = months.map(function (m) { return { m: m, i: sum(inc.filter(function (x) { return x.date.slice(0, 7) === m; })), e: sum(ex.filter(function (x) { return x.date.slice(0, 7) === m; })) }; }), mx = 0; data.forEach(function (d) { mx = Math.max(mx, d.i, d.e); });
    data.forEach(function (d) { var w = el('div'); w.style.margin = '8px 0'; w.appendChild(el('b', '', TL.monthLabel(d.m))); w.appendChild(TL.bar(d.i, mx, '#2bd08a')); w.appendChild(el('div', 'hint', 'Received ' + money(d.i))); w.appendChild(TL.bar(d.e, mx, '#e5484d')); w.appendChild(el('div', 'hint', 'Costs ' + money(d.e) + ' · Net ' + money(d.i - d.e))); c2.appendChild(w); });
    v.appendChild(el('h2', '', 'Profit per job (recent jobs)')); var c3 = el('div', 'card'); v.appendChild(c3);
    var jobs = Q.byKind('job').filter(function (j) { return j.status !== 'Cancelled' && j.status !== 'Inquiry'; }).sort(function (a, b) { return (b.date || '') < (a.date || '') ? -1 : 1; }).slice(0, 10); if (!jobs.length) c3.appendChild(el('div', 'empty', 'Add jobs, costs and staff shifts to see this.'));
    jobs.forEach(function (j) { var billed = 0; Q.byKind('invoice').forEach(function (i) { if (i.job === j.id && i.status !== 'Void') billed += i.amount || 0; }); var price = Math.max(billed, j.total || 0), cost = costOf(j.id), r = el('div', 'row'), m = el('div', 'm'); m.appendChild(el('b', '', Q.title(j))); m.appendChild(el('span', '', 'Price ' + money(price) + ' · Costs ' + money(cost) + ' · Profit ' + money(price - cost) + (price ? ' (' + Math.round((price - cost) / price * 100) + '%)' : ''))); r.appendChild(m); c3.appendChild(r); });
    v.appendChild(el('h2', '', 'Tax summary')); var c5 = el('div', 'card'); v.appendChild(c5); var ys = el('select');
    for (var y = now.getFullYear(); y >= now.getFullYear() - 3; y--) { var o = el('option', '', String(y)); o.value = String(y); ys.appendChild(o); } c5.appendChild(ys);
    var b = el('div', 'btns'), sv = el('button', 'btn', 'View and share'), dl = el('button', 'btn ghost', 'Download CSV'); sv.type = dl.type = 'button'; b.appendChild(sv); b.appendChild(dl); c5.appendChild(b);
    sv.onclick = function () { var s = summaryFor(ys.value), t = 'Income and costs ' + s.year + '\n\nIncome (paid invoices): ' + money(s.income) + '\n\nCosts: ' + money(s.expenses) + '\n'; Object.keys(s.by).sort().forEach(function (k) { t += '  ' + k + ': ' + money(s.by[k]) + '\n'; }); TL.showText('Income and costs ' + s.year, t + '\nNet: ' + money(s.income - s.expenses) + '\n\nA record of what you entered, not tax advice.'); };
    dl.onclick = function () { var s = summaryFor(ys.value), rows = [['Year', 'Item', 'Amount'], [s.year, 'Income', (s.income / 100).toFixed(2)]]; Object.keys(s.by).sort().forEach(function (k) { rows.push([s.year, k, (s.by[k] / 100).toFixed(2)]); }); rows.push([s.year, 'Net', ((s.income - s.expenses) / 100).toFixed(2)]); TL.download('caters-summary-' + s.year + '.csv', TL.csv(rows)); };
    c5.appendChild(el('div', 'note', 'Income counts invoices you marked paid. Staff pay entered on shifts shows in Profit per job but is not in the tax summary unless you also add it as a cost. This is a record of what you entered, not tax advice.'));
  }
  function boot() { Q.views.reports = reportsView; Q.extras = Q.extras || []; Q.extras.push(function (v) { if (Q.tools && Q.tools.profileCard) Q.tools.profileCard(v); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();

// Menu, quick buttons and starter checklist.
(function () {
  var A = window.VQ_APP;
  A.menu = function () {
    return [
      { h: 'Catering', items: [{ l: 'Catering jobs', tab: 'job' }, { l: 'Clients', tab: 'client' }, { l: 'Tastings', tab: 'tasting' }, { l: 'Menu', tab: 'menu' }] },
      { h: 'Team and suppliers', items: [{ l: 'Staff schedule', tab: 'shift' }, { l: 'Suppliers and rentals', tab: 'vendor' }] },
      { h: 'Community', items: Q.communityMenu ? Q.communityMenu() : [] },
      { h: 'Finances', items: [{ l: 'Invoices', tab: 'invoice' }, { l: 'Costs and expenses', tab: 'expense' }, { l: 'Reports and tax summary', tab: 'reports' }, { l: 'Pay with Vyqil setup', run: function () { var p = Q.payMenu()[0]; if (p) p.run(); } }] }
    ];
  };
  A.quick = [{ l: 'New job', form: 'job' }, { l: 'New client', form: 'client' }, { l: 'New menu item', form: 'menu' }];
  A.starter = function () {
    return [
      { id: 'menu', t: 'Add your menu', h: 'Dishes with a price per person and your cost per person.', kind: 'menu', form: 'menu' },
      { id: 'client', t: 'Add a client', h: 'Name, phone, email and dietary needs.', kind: 'client', form: 'client' },
      { id: 'job', t: 'Create a catering job', h: 'Date, headcount, price per person and venue. Then add the prep checklist inside it.', kind: 'job', form: 'job' },
      { id: 'vendor', t: 'Add your suppliers', h: 'Produce, meat, bakery, rentals and staffing.', kind: 'vendor', form: 'vendor' },
      { id: 'shift', t: 'Schedule staff for a job', h: 'Who is working, their role and pay.', kind: 'shift', form: 'shift' },
      { id: 'inv', t: 'Send your first invoice', h: 'Deposit or final balance.', kind: 'invoice', form: 'invoice' },
      { id: 'cinv', t: 'Invite clients to their portal', h: 'One tap emails an invite to every client who is not in yet.', done: function (rs) { var p = Q.portalPending ? Q.portalPending() : []; return !p.length && rs.some(function (r) { return r.kind === 'client' && r.portalId; }); }, run: function () { if (Q.portalInviteAll) Q.portalInviteAll(); } },
      { id: 'pay', t: 'Set up Pay with Vyqil', h: 'Optional. Collect invoices by QR code, paid in dollar coins.', done: function () { return !!(Q.S.biz && Q.S.biz.payWallet); }, run: function () { if (Q.pay) Q.pay.setup(); } },
      { id: 'comm', t: 'Set up Vyqil Community', h: 'Be found by nearby Vyqil businesses and event planners, and find them.', manual: true, run: function () { if (Q.community) Q.community.listing(); } },
      { id: 'alerts', t: 'Turn on phone alerts', h: 'Get job, deposit and payment alerts when the app is closed.', manual: true, run: function () { Q.push.panel(); } }
    ];
  };
})();

// Client portal: clients see their invoices and can request appointments (tastings, consultations).
window.VQ_APP.portal = { kind: 'client', invoices: function (c, recs) {
  return recs.filter(function (r) { return r.kind === 'invoice' && r.client === c.id && r.status !== 'Void'; }).sort(function (a, b) { return (a.date || '') < (b.date || '') ? 1 : -1; }).map(function (r) { return { n: String(r.number || ''), t: 'Invoice', a: r.amount || 0, s: r.status || '', d: r.due || r.date || '' }; });
} };

// Pay with Vyqil: clients can pay invoices by QR code in dollar coins.
(function () {
  var A = window.VQ_APP;
  A.pay = { items: [
    { kind: 'invoice', contact: function (r) { var c = r.client ? Q.get(r.client) : null; return c ? { phone: c.phone, email: c.email } : {}; }, label: function (r) { return 'Invoice' + (r.number ? ' #' + r.number : ''); }, show: function (r) { return r.status !== 'Paid' && r.status !== 'Void'; },
      onPaid: async function (r, found, req) {
        var cur = Q.get(r.id); if ((cur && cur.status === 'Paid') || (cur && cur.paySig === found.signature)) throw { code: 'vq/already' };
        await Q.recs().doc(r.id).update({ status: 'Paid', paidOn: Q.u.today(), paySig: found.signature, payNote: ('Pay with Vyqil, USDC' + (req.net === 'mainnet' ? '' : ' (TEST)')).slice(0, 80), updatedAt: Q.FV.serverTimestamp() });
      } }
  ] };
})();
