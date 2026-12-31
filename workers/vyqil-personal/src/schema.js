// The AI proposes; this code decides what is allowed. Nothing the model says is trusted until it passes here.
const clean = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
const TEN_YEARS = 10 * 365 * 86400000;

export function parseModelJson(text) {
  let s = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
}

// Returns { actions, dropped } with only allowed, well-formed actions. ctx lists what really exists (for ids).
export function validateActions(list, ctx, now) {
  const out = [], dropped = [];
  if (!Array.isArray(list)) return { actions: out, dropped };
  const ids = {}; ((ctx && ctx.tasks) || []).forEach(t => { if (!t.done) ids[t.id] = 1; });
  const okTime = v => v == null || (typeof v === 'number' && Number.isFinite(v) && v > now - 86400000 && v < now + TEN_YEARS);
  list.slice(0, 5).forEach(function (a) {
    const t = a && a.type, g = (a && a.args) || {};
    if (t === 'task.create') {
      const title = typeof g.title === 'string' ? clean(g.title) : '';
      if (!title || title.length > 200) return dropped.push('task title missing or too long');
      if (!okTime(g.dueAt) || !okTime(g.remindAt)) return dropped.push('task time out of range');
      const args = { title: title }; if (g.dueAt != null) args.dueAt = Math.round(g.dueAt); if (g.remindAt != null) args.remindAt = Math.round(g.remindAt);
      out.push({ type: t, args: args });
    } else if (t === 'task.complete') {
      if (typeof g.id !== 'string' || !ids[g.id]) return dropped.push('task to complete was not found');
      out.push({ type: t, args: { id: g.id } });
    } else if (t === 'memory.propose') {
      const text = typeof g.text === 'string' ? clean(g.text) : '';
      if (!text || text.length > 300) return dropped.push('memory text missing or too long');
      out.push({ type: t, args: { text: text } });
    } else if (t === 'note.create') {
      const text = typeof g.text === 'string' ? clean(g.text) : '';
      if (!text || text.length > 1000) return dropped.push('note text missing or too long');
      const args = { text: text }; if (typeof g.title === 'string' && clean(g.title)) args.title = clean(g.title).slice(0, 100);
      out.push({ type: t, args: args });
    } else if (t === 'trip.search') {
      // Only checked facts become search buttons; the app builds the links itself, so the AI can never invent a web address.
      const day = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
      const dest = typeof g.dest === 'string' ? clean(g.dest).slice(0, 80) : '', origin = typeof g.origin === 'string' ? clean(g.origin).slice(0, 60) : '';
      if (!dest || /[<>]/.test(dest + origin)) return dropped.push('trip destination missing');
      if (!day(g.depart)) return dropped.push('trip start date missing or invalid');
      const dep = Date.parse(g.depart + 'T00:00:00Z');
      if (dep < now - 2 * 86400000 || dep > now + 2 * 366 * 86400000) return dropped.push('trip date out of range');
      const args = { dest: dest, depart: g.depart, adults: 1, children: 0 };
      if (origin) args.origin = origin;
      if (g.ret != null && g.ret !== '') {
        if (!day(g.ret)) return dropped.push('trip end date invalid');
        const rt = Date.parse(g.ret + 'T00:00:00Z'); if (rt < dep || rt - dep > 60 * 86400000) return dropped.push('trip end date out of range');
        args.ret = g.ret;
      }
      const n = (v, lo, hi, d) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;
      args.adults = n(g.adults, 1, 9, 1); args.children = n(g.children, 0, 8, 0);
      out.push({ type: t, args: args });
    } else dropped.push('unknown action ' + String(t).slice(0, 30));
  });
  return { actions: out, dropped };
}

// Checks the whole model answer. Returns { ok, value } or { ok:false, why }.
export function validateAnswer(text, ctx, now) {
  const j = parseModelJson(text);
  if (!j || typeof j !== 'object') return { ok: false, why: 'not JSON' };
  if (typeof j.reply !== 'string' || !clean(j.reply)) return { ok: false, why: 'no reply' };
  const reply = clean(j.reply).slice(0, 7500);
  const v = validateActions(j.actions, ctx, now);
  return { ok: true, value: { reply: reply, actions: v.actions, dropped: v.dropped } };
}

// Limits the context a client sends, so nobody can push huge or strange data through the gateway.
export function cleanContext(c) {
  c = c && typeof c === 'object' ? c : {};
  const arr = (x, n) => Array.isArray(x) ? x.slice(0, n) : [];
  return {
    memories: arr(c.memories, 40).filter(m => m && typeof m.text === 'string').map(m => ({ text: clean(m.text).slice(0, 300) })),
    notes: arr(c.notes, 5).filter(n => n && typeof n.text === 'string').map(n => ({ title: typeof n.title === 'string' ? clean(n.title).slice(0, 100) : '', text: clean(n.text).slice(0, 400) })),
    tasks: arr(c.tasks, 60).filter(t => t && typeof t.id === 'string' && typeof t.title === 'string').map(t => ({ id: t.id.slice(0, 40), title: clean(t.title).slice(0, 200), done: !!t.done, dueAt: Number.isFinite(t.dueAt) ? t.dueAt : null })),
    vault: arr(c.vault, 6).filter(v => v && typeof v.store === 'string' && (v.kind === 'purchase' || v.kind === 'policy')).map(v => ({
      kind: v.kind, item: typeof v.item === 'string' ? clean(v.item).slice(0, 80) : '', store: clean(v.store).slice(0, 80),
      boughtAt: Number.isFinite(v.boughtAt) && v.boughtAt > 0 ? v.boughtAt : 0, price: Number.isFinite(v.price) ? v.price : 0,
      warranty: typeof v.warranty === 'string' ? clean(v.warranty).slice(0, 2500) : '', returns: typeof v.returns === 'string' ? clean(v.returns).slice(0, 2500) : ''
    })),
    recent: arr(c.recent, 8).filter(r => r && (r.role === 'user' || r.role === 'assistant') && typeof r.text === 'string').map(r => ({ role: r.role, text: clean(r.text).slice(0, r.role === 'user' ? 2000 : 1800) }))
  };
}
