// Hides personal details before a message is sent to an AI company, then puts them back in the answer.
// The AI sees placeholders such as [EMAIL_1] instead of the real value. This only catches details that follow a pattern
// (emails, phone numbers, card numbers, ID-style numbers, long account numbers, web addresses with secrets, wallet addresses and key-like strings).
// It does NOT catch names, addresses or private details written as ordinary sentences, and it never claims to.
const RULES = [
  ['KEY', /\b(?:sk|pk|rk|xox[bap]|ghp|gho|AIza|alch|AKIA)[-_A-Za-z0-9]{16,}\b/g],
  ['EMAIL', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ['URL', /\bhttps?:\/\/[^\s<>"']*[?&#](?:token|key|secret|sig|password|auth|code)=[^\s<>"']*/gi],
  ['WALLET', /\b0x[a-fA-F0-9]{40}\b|\b[1-9A-HJ-NP-Za-km-z]{43,44}\b/g],
  ['SSN', /\b\d{3}-\d{2}-\d{4}\b/g],
  ['CARD', /\b(?:\d[ -]?){12,18}\d\b/g, luhn],
  ['PHONE', /(?<![\w.])\+?\d[\d\s().-]{7,}\d(?![\w])/g, phone],
  ['NUMBER', /\b\d{9,17}\b/g]
];
function luhn(s) { const d = s.replace(/\D/g, ''); if (d.length < 13 || d.length > 19) return false; let sum = 0, alt = false; for (let i = d.length - 1; i >= 0; i--) { let n = +d[i]; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; } return sum % 10 === 0; }
function phone(s) { const n = s.replace(/\D/g, '').length; return n >= 9 && n <= 15 && !/^\d{4}-\d{2}-\d{2}/.test(s.trim()); }

// One shared map for a whole request so the same value always gets the same placeholder.
export function makeRedactor() {
  const byValue = new Map(), byTag = new Map(), counts = {};
  function hide(text) {
    let s = String(text == null ? '' : text);
    for (const [kind, re, ok] of RULES) {
      s = s.replace(re, function (m) {
        if (ok && !ok(m)) return m;
        if (byValue.has(m)) return byValue.get(m);
        counts[kind] = (counts[kind] || 0) + 1;
        const tag = '[' + kind + '_' + counts[kind] + ']';
        byValue.set(m, tag); byTag.set(tag, m); return tag;
      });
    }
    return s;
  }
  function restore(text) { return typeof text === 'string' && byTag.size ? text.replace(/\[[A-Z]+_\d+\]/g, t => byTag.has(t) ? byTag.get(t) : t) : text; }
  function restoreDeep(v) {
    if (typeof v === 'string') return restore(v);
    if (Array.isArray(v)) return v.map(restoreDeep);
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = restoreDeep(v[k]); return o; }
    return v;
  }
  return { hide: hide, restore: restore, restoreDeep: restoreDeep, count: function () { return byTag.size; } };
}
