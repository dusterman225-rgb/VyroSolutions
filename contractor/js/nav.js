// Contractor navigation: a floating bottom bar on every signed-in page, and a grid of tiles on the home screen.
// Both are built from one list of links (below), filtered by the person's role the same way the Menu is.
// The old Menu drop-down is gone. Beta, Phone alerts, Switch business and Sign out are tiles in the Account group at the bottom of the home screen.
(function () {
  if (window.vnav) return;
  function el(t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  var NS = 'http://www.w3.org/2000/svg';
  // Simple line icons (24x24). Each is a list of path strings.
  var IC = {
    home: ['M3 11l9-8 9 8', 'M5 10v10h5v-6h4v6h5V10'],
    person: ['M12 12a4 4 0 100-8 4 4 0 000 8z', 'M4 21c0-4 4-6 8-6s8 2 8 6'],
    people: ['M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7z', 'M2 20c0-3.5 3.2-5.5 7-5.5s7 2 7 5.5', 'M16 4.3a3.5 3.5 0 010 6.4', 'M18 14.7c2.4.6 4 2.2 4 5.3'],
    leads: ['M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z'],
    doc: ['M6 3h9l4 4v14H6z', 'M14 3v5h5', 'M9 13h7M9 17h7'],
    plus: ['M12 5v14M5 12h14'],
    hammer: ['M14 4l6 6-3 3-6-6z', 'M11 7L4 14l3 3 7-7', 'M5 20h8'],
    chat: ['M4 5h16v11H9l-5 4z'],
    dollar: ['M12 3v18', 'M16 7.5c0-1.6-1.8-2.5-4-2.5s-4 1-4 2.8c0 3.7 8 2 8 5.7 0 1.8-1.8 3-4 3s-4-1-4-2.7'],
    bill: ['M3 6h18v12H3z', 'M12 15a3 3 0 100-6 3 3 0 000 6z'],
    repeat: ['M4 12a8 8 0 0114-5l2 2', 'M20 4v5h-5', 'M20 12a8 8 0 01-14 5l-2-2', 'M4 20v-5h5'],
    chart: ['M4 20V4', 'M4 20h16', 'M8 16v-5M12 16V8M16 16v-8'],
    wallet: ['M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H3z', 'M3 7l2-3h12', 'M16 14h2'],
    clock: ['M12 21a9 9 0 100-18 9 9 0 000 18z', 'M12 7v5l3 2'],
    users: ['M12 12a4 4 0 100-8 4 4 0 000 8z', 'M4 21c0-4 4-6 8-6s8 2 8 6', 'M2 9h3M19 9h3'],
    data: ['M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3z', 'M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6', 'M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3'],
    spark: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z', 'M19 17l.8 2.2L22 20l-2.2.8L19 23'],
    scan: ['M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3', 'M4 12h16'],
    help: ['M12 21a9 9 0 100-18 9 9 0 000 18z', 'M9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1.2-1.5 2.5', 'M12 17.5v.1'],
    biz: ['M4 21V8l8-5 8 5v13', 'M9 21v-6h6v6'],
    link: ['M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1', 'M14 10a4 4 0 00-5.7 0l-3 3A4 4 0 0011 18.7l1-1'],
    globe: ['M12 21a9 9 0 100-18 9 9 0 000 18z', 'M3 12h18', 'M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18'],
    bell: ['M6 17V11a6 6 0 0112 0v6l2 2H4z', 'M10 21a2 2 0 004 0'],
    flag: ['M5 21V4', 'M5 4h12l-2 4 2 4H5'],
    card: ['M3 6h18v12H3z', 'M3 10h18', 'M7 15h4'],
    info: ['M12 21a9 9 0 100-18 9 9 0 000 18z', 'M12 11v6', 'M12 7.5v.1'],
    check: ['M12 21a9 9 0 100-18 9 9 0 000 18z', 'M8 12.5l3 3 5-6'],
    swap: ['M4 8h14l-3-3', 'M20 16H6l3 3'],
    logout: ['M10 4H5v16h5', 'M15 8l4 4-4 4', 'M9 12h10']
  };
  function icon(name, size) {
    var s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size || 26); s.setAttribute('height', size || 26);
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
    (IC[name] || IC.doc).forEach(function (d) { var p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.appendChild(p); });
    return s;
  }

  // Every page a person can open from the home screen, with who may see it. Same rules as the Menu.
  function links(ctx) {
    var role = ctx.role, money = role === 'owner' || role === 'supervisor', owner = role === 'owner', ownerGm = owner || role === 'gm';
    var g = [
      ['Work', [['Leads', 'leads.html', 'leads', 'leads'], ['Estimates', 'estimates.html', 'doc', 'estimates'], ['New estimate', 'estimate.html', 'plus'], ['Active jobs', 'jobs.html', 'hammer', 'jobs']]],
      ['Community', [['Community', 'community.html', 'globe', 'community']]],
      ['Customers', [['Customers', 'customers.html', 'people', 'customers'], money && ['Contracts', 'documents.html', 'doc', 'contracts'], ['Messages', 'messages.html', 'chat', 'messages']]],
      ['Money', money ? [['Invoices', 'invoices.html', 'dollar', 'invoices'], ['Expenses and bills', 'expenses.html', 'bill', 'expenses'], ['Recurring bills', 'recurring.html', 'repeat', 'recurring'], owner && ['Finances', 'finances.html', 'chart', 'finances'], owner && ['Pay with Vyqil', 'paysettings.html', 'wallet', 'paysettings']] : []],
      ['Tools', [['Time and mileage', 'timelog.html', 'clock', 'timelog'], money && ['Subcontractors', 'subs.html', 'users', 'subs'], ownerGm && ['Data and activity', 'data.html', 'data', 'data']]],
      ['Assistant', [['Vyqil Assistant', 'ai.html', 'spark', 'ai'], ['Scan a document', 'ai.html#scan', 'scan'], ['Quick help', 'assistant.html', 'help', 'assistant']]],
      ['Business', [['Business profile', 'profile.html', 'biz', 'profile'], ['Team', 'team.html', 'users', 'team'], owner && ['Sign-in link', 'signinlink.html', 'link', 'signinlink']]]
    ];
    if (role !== 'owner' && role !== 'gm' && role !== 'supervisor') {   // field employee: only their own jobs, messages and hours
      g = [['My work', [['My jobs', 'jobs.html', 'hammer', 'jobs'], ['Messages', 'messages.html', 'chat', 'messages'], ['Time clock', 'timeclock.html', 'clock', 'timeclock']]]];
    } else g[4][1].push(['Time clock', 'timeclock.html', 'clock', 'timeclock']);
    return g.map(function (x) { return [x[0], x[1].filter(Boolean)]; }).filter(function (x) { return x[1].length; });
  }

  // Account tiles: these used to live in the Menu drop-down. The Menu's own items still exist on the home page (hidden), and a tile presses the matching one,
  // so Beta, Phone alerts and the Get started checklist keep working exactly as before. [label, link or '', icon, id of the hidden item]
  function account() {
    return [['Phone alerts', '', 'bell', 'miAlerts'], ['Send feedback', '', 'flag', 'miFb'], ['Subscription', '', 'card', 'miSubscr'], ['About the Beta', '', 'info', 'miAbout'], ['Get started checklist', '', 'check', 'miStart'], ['Contact us', '/support.html?app=contractor&back=/contractor/app.html', 'chat'], ['Switch business', '/dashboard.html', 'swap'], ['Sign out', '', 'logout', 'out']];
  }

  // The bottom bar. Employees get the same short list the old home buttons gave them.
  function barItems(ctx) {
    var emp = ctx.role !== 'owner' && ctx.role !== 'gm' && ctx.role !== 'supervisor';
    return emp
      ? [['Home', 'app.html', 'home', 'home'], ['Jobs', 'jobs.html', 'hammer', 'jobs'], ['Messages', 'messages.html', 'chat', 'messages'], ['Clock', 'timeclock.html', 'clock', 'timeclock']]
      : [['Home', 'app.html', 'home', 'home'], ['Clients', 'customers.html', 'people', 'customers'], ['Leads', 'leads.html', 'leads', 'leads'], ['Jobs', 'jobs.html', 'hammer', 'jobs'], ['Estimate', 'estimate.html', 'plus', 'estimate'], ['Messages', 'messages.html', 'chat', 'messages']];
  }
  function here() {
    var f = (location.pathname.split('/').pop() || 'app.html').replace(/\.html$/, '');
    var map = { app: 'home', estimates: 'estimate', estimate: 'estimate', job: 'jobs', jobs: 'jobs', newjob: 'jobs', addjob: 'jobs', customer: 'customers', customers: 'customers', leads: 'leads' };
    return map[f] || f;
  }

  var CSS = '.vnav-bar{position:fixed;left:0;right:0;bottom:0;z-index:40;display:flex;justify-content:center;padding:0 10px calc(10px + env(safe-area-inset-bottom));pointer-events:none}' +
    '.vnav-in{pointer-events:auto;display:flex;width:100%;max-width:500px;background:rgba(12,17,23,.94);border:1px solid rgba(201,209,217,.2);border-radius:22px;box-shadow:0 8px 28px rgba(0,0,0,.55),0 0 18px rgba(75,156,211,.25);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);padding:6px 2px}' +
    '.vnav-in a{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;gap:3px;padding:6px 0;border-radius:14px;text-decoration:none;color:#8B96A3;font-size:.6rem;font-weight:700;position:relative;line-height:1.1}' +
    '.vnav-in a svg{width:23px;height:23px}.vnav-in a span.l{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.vnav-in a.on{color:#4B9CD3;background:rgba(75,156,211,.14)}' +
    '.vnav-in a .nb{position:absolute;top:1px;left:calc(50% + 6px);min-width:16px;padding:0 4px;border-radius:999px;background:#d4af37;color:#111;font-size:.62rem;line-height:16px;text-align:center}' +
    'body.vnav-pad{padding-bottom:96px}body.vnav-typing .vnav-bar{display:none}' +
    '@media print{.vnav-bar{display:none!important}body.vnav-pad{padding-bottom:0}}' +
    '.vnav-grid h3{margin:18px 0 8px;font-size:.7rem;letter-spacing:.14em;text-transform:uppercase;opacity:.65;font-weight:600}' +
    '.vnav-tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px}' +
    '.vnav-tiles a{display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:12px;min-height:92px;padding:14px;border-radius:16px;text-decoration:none;color:#e6ebf1;background:linear-gradient(180deg,rgba(75,156,211,.16),rgba(12,17,23,.95));border:1px solid rgba(75,156,211,.35);font-weight:700;font-size:.92rem;position:relative}' +
    '.vnav-tiles a svg{width:28px;height:28px;color:#4B9CD3}' +
    '.vnav-tiles a:active{transform:scale(.97)}' +
    '.vnav-tiles a .nb{position:absolute;top:10px;right:10px;min-width:18px;padding:1px 6px;border-radius:999px;background:#d4af37;color:#111;font-size:.7rem;text-align:center}';

  function css() { if (document.getElementById('vnavCss')) return; var s = document.createElement('style'); s.id = 'vnavCss'; s.textContent = CSS; document.head.appendChild(s); }

  var badges = {};
  function paintBadges() {
    Object.keys(badges).forEach(function (k) {
      Array.prototype.forEach.call(document.querySelectorAll('[data-vn="' + k + '"]'), function (a) {
        var b = a.querySelector('.nb'); if (!badges[k]) { if (b) b.remove(); return; }
        if (!b) { b = el('span', 'nb'); a.appendChild(b); }
        b.textContent = badges[k] > 99 ? '99+' : String(badges[k]);
      });
    });
  }

  window.vnav = {
    icon: icon,
    links: links,
    // Show a count on the bar and tile with this key (for example messages).
    badge: function (key, n) { badges[key] = Number(n) || 0; paintBadges(); },
    bar: function (ctx) {
      if (document.getElementById('vnavBar')) return;
      css();
      var bar = el('div', 'vnav-bar'); bar.id = 'vnavBar'; var inn = el('nav', 'vnav-in'); inn.setAttribute('aria-label', 'Main');
      var cur = here();
      barItems(ctx).forEach(function (x) {
        var a = el('a', cur === x[3] ? 'on' : ''); a.href = x[1]; a.setAttribute('data-vn', x[3]);
        if (cur === x[3]) a.setAttribute('aria-current', 'page');
        a.appendChild(icon(x[2], 23)); a.appendChild(el('span', 'l', x[0])); inn.appendChild(a);
      });
      bar.appendChild(inn); document.body.appendChild(bar); document.body.classList.add('vnav-pad');
      // The on-screen keyboard would squash the page against the bar, so hide the bar while typing.
      function typing(e) { var t = e.target && e.target.tagName; if (t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || (e.target && e.target.isContentEditable)) document.body.classList.add('vnav-typing'); }
      document.addEventListener('focusin', typing);
      document.addEventListener('focusout', function () { setTimeout(function () { var a = document.activeElement, t = a && a.tagName; if (!(t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || (a && a.isContentEditable))) document.body.classList.remove('vnav-typing'); }, 60); });
      paintBadges();
    },
    // The home screen grid: one tile for every link the person can use.
    tiles: function (ctx, box) {
      css(); box.textContent = ''; box.className = 'vnav-grid';
      links(ctx).forEach(function (g) {
        box.appendChild(el('h3', '', g[0]));
        var grid = el('div', 'vnav-tiles');
        g[1].forEach(function (x) {
          var a = el('a'); a.href = x[1]; if (x[3]) a.setAttribute('data-vn', x[3]);
          a.appendChild(icon(x[2], 28)); a.appendChild(el('span', '', x[0])); grid.appendChild(a);
        });
        box.appendChild(grid);
      });
      box.appendChild(el('h3', '', 'Account'));
      var ag = el('div', 'vnav-tiles');
      account().forEach(function (x) {
        var a = el('a'); a.href = x[1] || '#'; a.setAttribute('data-vn', 'acct-' + x[0].toLowerCase().replace(/[^a-z]+/g, ''));
        if (x[3]) a.addEventListener('click', function (e) { e.preventDefault(); var t = document.getElementById(x[3]); if (t) t.click(); });
        a.appendChild(icon(x[2], 28)); a.appendChild(el('span', '', x[0])); ag.appendChild(a);
      });
      box.appendChild(ag);
      paintBadges();
    }
  };
})();
