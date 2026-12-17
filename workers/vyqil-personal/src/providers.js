// One small adapter per AI provider. The model names and prices live in settings, not in the logic.
// PRICES are US dollars per million tokens, from the planning blueprint. VERIFY THEM against each provider's price page before launch.
export const PRICES_VERSION = '2026-12-16-unverified';
export const PRICES = {
  qwen: { in: 0.15, out: 0.47 },
  gemini: { in: 0.10, out: 0.40 },
  deepseek: { in: 0.06, out: 0.10 },
  claude: { in: 1.00, out: 5.00 }
};
const OPENAI_STYLE = {
  qwen: { url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions', key: 'QWEN_API_KEY', model: 'QWEN_MODEL' },
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', key: 'GEMINI_API_KEY', model: 'GEMINI_MODEL' },
  deepseek: { url: 'https://api.deepseek.com/chat/completions', key: 'DEEPSEEK_API_KEY', model: 'DEEPSEEK_MODEL' }
};
export function configured(env) {
  const list = String(env.CASCADE || 'qwen,gemini,deepseek,claude').split(',').map(s => s.trim()).filter(Boolean);
  return list.filter(n => n === 'claude' ? !!env.ANTHROPIC_API_KEY : !!(OPENAI_STYLE[n] && env[OPENAI_STYLE[n].key]));
}
export function costOf(name, inTok, outTok) { const p = PRICES[name] || { in: 0, out: 0 }; return (inTok * p.in + outTok * p.out) / 1e6; }

// Calls one provider. Returns { text, inTok, outTok, model }. Throws on any failure (the gateway then tries the next one).
export async function callProvider(name, env, p, fetchFn, timeoutMs) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs || 20000);
  try {
    if (name === 'claude') {
      const model = env.CLAUDE_MODEL || 'claude-haiku-5-5';
      const r = await fetchFn('https://api.anthropic.com/v1/messages', { method: 'POST', signal: ctl.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: model, max_tokens: p.maxTokens, system: p.system, messages: [{ role: 'user', content: p.user }] }) });
      if (!r.ok) throw new Error('claude ' + r.status);
      const j = await r.json();
      return { text: ((j.content || []).filter(c => c.type === 'text').map(c => c.text).join('')), inTok: (j.usage && j.usage.input_tokens) || 0, outTok: (j.usage && j.usage.output_tokens) || 0, model: model };
    }
    const c = OPENAI_STYLE[name]; if (!c) throw new Error('unknown provider');
    const model = env[c.model];
    const r = await fetchFn(c.url, { method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'authorization': 'Bearer ' + env[c.key] },
      body: JSON.stringify({ model: model, max_tokens: p.maxTokens, temperature: 0.2, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: p.system }, { role: 'user', content: p.user }] }) });
    if (!r.ok) throw new Error(name + ' ' + r.status);
    const j = await r.json(), ch = j.choices && j.choices[0];
    return { text: (ch && ch.message && ch.message.content) || '', inTok: (j.usage && j.usage.prompt_tokens) || 0, outTok: (j.usage && j.usage.completion_tokens) || 0, model: model };
  } finally { clearTimeout(timer); }
}
