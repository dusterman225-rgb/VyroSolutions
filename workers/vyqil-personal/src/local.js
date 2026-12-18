// Quick commands that need no AI: plain code understands them, so they are instant, free and predictable.
// Every time is read in the person's own time zone (tz = Date.getTimezoneOffset() from their device).
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function localParts(ms, tz) { const d = new Date(ms - tz * 60000); return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), wd: d.getUTCDay() }; }
function toMs(y, mo, d, h, mi, tz) { return Date.UTC(y, mo, d, h, mi) + tz * 60000; }
export function fmtLocal(ms, tz) {
  const p = localParts(ms, tz), h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return DAYS[p.wd].slice(0, 3).replace(/^./, function (c) { return c.toUpperCase(); }) + ', ' + MON[p.mo] + ' ' + p.d + ', ' + h12 + ':' + String(p.mi).padStart(2, '0') + ' ' + (p.h < 12 ? 'AM' : 'PM');
}
function clock(h, m, ap) {
  h = +h; m = +(m || 0);
  if (ap) { ap = ap.toLowerCase(); if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0; }
  else if (h >= 1 && h <= 6) h += 12;            // "at 5" means 5 PM; the reply always shows the exact time so a wrong guess is easy to spot
  return h > 23 || m > 59 ? null : { h: h, m: m };
}
const CLK = '(?:\\s+at\\s+(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?)?';

// Finds a time phrase in the text. Returns { at, matched } or { error } or null.
export function extractWhen(text, now, tz) {
  const t = String(text).toLowerCase(); let m;
  const base = localParts(now, tz);
  if ((m = t.match(/\bin (\d+|an?|half an?) ?(minutes?|mins?|hours?|hrs?|days?|weeks?)\b/))) {
    const n = /^half/.test(m[1]) ? 0.5 : /^an?$/.test(m[1]) ? 1 : +m[1], u = m[2][0];
    const per = u === 'm' ? 60000 : u === 'h' ? 3600000 : u === 'd' ? 86400000 : 604800000;
    if (!(n > 0) || n * per > 366 * 86400000) return { error: 'That is too far away. Tell me a time within a year.' };
    return { at: Math.round(now + n * per), matched: m[0] };
  }
  if ((m = t.match(new RegExp('\\b(tomorrow|today|tonight|this evening|this morning|this afternoon)\\b' + CLK)))) {
    const word = m[1]; let day = base.d + (word === 'tomorrow' ? 1 : 0), c;
    if (m[2]) { c = clock(m[2], m[3], m[4]); if (!c) return { error: 'I could not read that time.' }; }
    else c = word === 'tomorrow' ? { h: 9, m: 0 } : word === 'tonight' || word === 'this evening' ? { h: 20, m: 0 } : word === 'this morning' ? { h: 9, m: 0 } : word === 'this afternoon' ? { h: 15, m: 0 } : { h: base.h + 1, m: 0 };
    const at = toMs(base.y, base.mo, day, c.h, c.m, tz);
    if (at <= now) return { error: 'That time has already passed today.' };
    return { at: at, matched: m[0] };
  }
  if ((m = t.match(new RegExp('\\b(?:on\\s+)?(next\\s+)?(' + DAYS.join('|') + ')\\b' + CLK)))) {
    const want = DAYS.indexOf(m[2]); let add = (want - base.wd + 7) % 7;
    if (add === 0 || m[1]) add = add === 0 ? 7 : add;
    const c = m[3] ? clock(m[3], m[4], m[5]) : { h: 9, m: 0 }; if (!c) return { error: 'I could not read that time.' };
    return { at: toMs(base.y, base.mo, base.d + add, c.h, c.m, tz), matched: m[0] };
  }
  if ((m = t.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/))) {
    const c = clock(m[1], m[2], m[3]); if (!c) return { error: 'I could not read that time.' };
    let at = toMs(base.y, base.mo, base.d, c.h, c.m, tz); if (at <= now) at += 86400000;
    return { at: at, matched: m[0] };
  }
  return null;
}
function cleanTitle(text, matched) {
  let s = String(text);
  if (matched) { const i = s.toLowerCase().indexOf(matched); if (i >= 0) s = s.slice(0, i) + ' ' + s.slice(i + matched.length); }
  s = s.replace(/\s+/g, ' ').trim().replace(/^(to|about|that|for)\s+/i, '').replace(/\s+(to|at|on|for|by|in)$/i, '').replace(/[.,;:\s]+$/, '').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const openTasks = ctx => ((ctx && ctx.tasks) || []).filter(t => !t.done);

export function localIntent(text, now, tz, ctx) {
  const raw = String(text || '').trim().replace(/\s+/g, ' '); let m;
  tz = Number.isFinite(+tz) ? +tz : 0;
  if (!raw) return null;
  if ((m = raw.match(/^(?:please\s+)?remind me\s+(.+)$/i))) {
    const w = extractWhen(m[1], now, tz);
    if (w && w.error) return { reply: w.error, actions: [] };
    if (!w) return { reply: 'When should I remind you? For example: "remind me to call Sam tomorrow at 3pm".', actions: [] };
    const title = cleanTitle(m[1], w.matched);
    if (!title) return { reply: 'What should I remind you about?', actions: [] };
    return { reply: 'Okay. I will set a reminder "' + title + '" for ' + fmtLocal(w.at, tz) + '. Check the time shown in your history.', actions: [{ type: 'task.create', args: { title: title.slice(0, 200), dueAt: w.at, remindAt: w.at } }] };
  }
  if ((m = raw.match(/^(?:please\s+)?(?:add|create|new)\s+(?:a\s+|an\s+)?(?:task|todo|to-do)\s*(?::|to|for|-)?\s*(.+)$/i))) {
    const w = extractWhen(m[1], now, tz);
    if (w && w.error) return { reply: w.error, actions: [] };
    const title = cleanTitle(m[1], w && w.matched);
    if (!title) return { reply: 'What is the task?', actions: [] };
    const args = { title: title.slice(0, 200) }; if (w) args.dueAt = w.at;
    return { reply: 'Adding the task "' + title + '"' + (w ? ', due ' + fmtLocal(w.at, tz) : '') + '.', actions: [{ type: 'task.create', args: args }] };
  }
  if ((m = raw.match(/^(?:please\s+)?mark\s+(.+?)\s+(?:as\s+)?(?:done|complete|completed|finished)$/i)) || (m = raw.match(/^(?:please\s+)?(?:done with|finished|completed?|i finished|i completed)\s+(.+)$/i))) {
    const q = m[1].toLowerCase().replace(/^(?:the\s+|my\s+)/, '').replace(/\s+(?:task|todo)$/, '').trim();
    const hits = openTasks(ctx).filter(t => String(t.title).toLowerCase().includes(q));
    if (hits.length === 1) return { reply: 'Marking "' + hits[0].title + '" as done.', actions: [{ type: 'task.complete', args: { id: hits[0].id } }] };
    if (!hits.length) return { reply: 'I could not find an open task matching "' + m[1] + '".', actions: [] };
    return { reply: 'More than one task matches: ' + hits.slice(0, 5).map(t => '"' + t.title + '"').join(', ') + '. Which one?', actions: [] };
  }
  if ((m = raw.match(/^(?:please\s+)?(?:(?:add|save|take|make|write|create)\s+(?:a\s+|new\s+)?note|note)(?=[\s:-])\s*(?::|-|that)?\s*(.+)$/i))) {
    const txt = m[1].trim().slice(0, 1000);
    if (!txt) return { reply: 'What should the note say?', actions: [] };
    return { reply: 'Saving a note.', actions: [{ type: 'note.create', args: { text: txt } }] };
  }
  if (/^(?:please\s+)?(?:(?:give me|show me|what(?:'s| is))\s+)?(?:my\s+|the\s+)?(?:daily\s+)?(?:briefing|brief|agenda|day|today)(?:\s+(?:please|today))?\??$/i.test(raw) || /^what(?:'s| is| do i have)\b.*\b(?:today|my day)\b/i.test(raw) && raw.length < 60) {
    return { reply: briefing(ctx, now, tz), actions: [] };
  }
  if ((m = raw.match(/^(?:please\s+)?remember(?:\s+that)?\s+(.+)$/i))) {
    const txt = m[1].trim().slice(0, 300);
    return { reply: 'I can save that to your memory once you approve it: "' + txt + '".', actions: [{ type: 'memory.propose', args: { text: txt } }] };
  }
  if (/^(?:what(?:'s| is| are)?|show|list|view|do i have|any)\b.*\b(tasks?|to-?dos?|reminders?)\b/i.test(raw) && raw.length < 80) {
    const ot = openTasks(ctx);
    if (!ot.length) return { reply: 'You have no open tasks.', actions: [] };
    const lines = ot.slice(0, 10).map(t => '- ' + t.title + (t.dueAt ? ' (' + fmtLocal(t.dueAt, tz) + ')' : ''));
    return { reply: 'You have ' + ot.length + ' open task' + (ot.length === 1 ? '' : 's') + ':\n' + lines.join('\n') + (ot.length > 10 ? '\n...and ' + (ot.length - 10) + ' more.' : ''), actions: [] };
  }
  return null;
}

// A plain-language summary of the day, built by code (no AI, no cost) from the open tasks the app sent.
export function briefing(ctx, now, tz) {
  const p = localParts(now, tz), dayStart = now - (p.h * 60 + p.mi) * 60000 - (now % 60000), dayEnd = dayStart + 86400000, weekEnd = dayStart + 8 * 86400000;
  const ot = openTasks(ctx), L = t => '- ' + t.title + (t.dueAt ? ' (' + fmtLocal(t.dueAt, tz) + ')' : '');
  const over = ot.filter(t => t.dueAt && t.dueAt < dayStart), today = ot.filter(t => t.dueAt && t.dueAt >= dayStart && t.dueAt < dayEnd).sort((a, b) => a.dueAt - b.dueAt);
  const soon = ot.filter(t => t.dueAt && t.dueAt >= dayEnd && t.dueAt < weekEnd).sort((a, b) => a.dueAt - b.dueAt), nodate = ot.filter(t => !t.dueAt);
  if (!ot.length) return 'Nothing is open right now. Enjoy the free day, or tell me something to add.';
  const out = ['Your day:'];
  if (over.length) out.push('Overdue (' + over.length + '):\n' + over.slice(0, 6).map(L).join('\n'));
  out.push(today.length ? 'Today (' + today.length + '):\n' + today.slice(0, 8).map(L).join('\n') : 'Nothing is scheduled for today.');
  if (soon.length) out.push('Next 7 days (' + soon.length + '):\n' + soon.slice(0, 6).map(L).join('\n'));
  if (nodate.length) out.push(nodate.length + ' task' + (nodate.length === 1 ? '' : 's') + ' with no date.');
  return out.join('\n\n');
}
