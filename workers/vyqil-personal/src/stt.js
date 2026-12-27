// Turns a short voice recording into text using Cloudflare's speech-to-text (Whisper) through the AI binding.
// The app sends a plain WAV (16,000 samples a second, mono, 16-bit) because every speech engine reads it the same way.
// Nothing is stored here: the audio is read, transcribed and dropped.
export const MODEL = '@cf/openai/whisper-large-v3-turbo';
export const MAX_SECONDS = 100;
const CHUNK_SECONDS = 25;   // long recordings are cut into pieces and joined again

export function parseWav(buf) {
  const u = new Uint8Array(buf);
  if (u.length < 48) return null;
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  const tag = (o) => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let pos = 12, rate = 0, bits = 0, ch = 0, fmt = 0, data = null;
  while (pos + 8 <= u.length) {
    const id = tag(pos), size = dv.getUint32(pos + 4, true), body = pos + 8;
    if (id === 'fmt ') { fmt = dv.getUint16(body, true); ch = dv.getUint16(body + 2, true); rate = dv.getUint32(body + 4, true); bits = dv.getUint16(body + 14, true); }
    else if (id === 'data') { data = u.subarray(body, Math.min(u.length, body + size)); break; }
    pos = body + size + (size & 1);
  }
  if (!data || fmt !== 1 || ch !== 1 || bits !== 16 || rate < 8000 || rate > 48000) return null;
  const even = data.length - (data.length % 2);
  return { rate: rate, pcm: data.subarray(0, even), seconds: even / 2 / rate };
}

export function wavFrom(pcm, rate) {
  const out = new Uint8Array(44 + pcm.length), dv = new DataView(out.buffer);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, pcm.length, true);
  out.set(pcm, 44); return out;
}

export function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }

export function pieces(pcm, rate) {
  const step = CHUNK_SECONDS * rate * 2, out = [];
  for (let i = 0; i < pcm.length; i += step) { const p = pcm.subarray(i, Math.min(pcm.length, i + step)); if (p.length > rate * 2 * 0.3) out.push(p); }   // skip scraps under 0.3 s
  return out;
}

// ---- accuracy helpers ----
export const LANGS = ['en', 'es', 'fr', 'de', 'pt', 'it'];
export function cleanLang(v) { v = String(v || '').toLowerCase().slice(0, 5); return LANGS.indexOf(v) >= 0 ? v : ''; }   // '' = let the model detect the language
export function cleanHint(v) { return String(v || '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220); }
export function rmsOf(pcm) {   // loudness of a 16-bit recording, 0 (silence) to 1 (full scale)
  const dv = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength - (pcm.byteLength % 2)), n = dv.byteLength / 2; if (!n) return 0;
  let sum = 0; for (let i = 0; i < n; i++) { const v = dv.getInt16(i * 2, true) / 32768; sum += v * v; }
  return Math.sqrt(sum / n);
}
export const SILENT = 0.0025;   // below this the clip is treated as silence and is not sent to the model at all
// Speech models invent stock phrases when they are fed silence or room noise. A clip that is quiet and comes back as only one of these is dropped.
const PHANTOM = /^(?:\W*(?:thank you(?: so much)?(?: for watching)?|thanks(?: for watching)?|thanks for listening|you|bye(?:-bye)?|okay|ok|yeah|uh|um|hmm|so|please subscribe(?: to (?:my|the) channel)?|subtitles by .*|www\..*))?\W*$/i;
export function tidy(text, level) {
  let t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (level < 0.02 && PHANTOM.test(t)) return '';
  t = t.replace(/\b(\w+(?:\s+\w+){0,3}?)(?:[\s,.]+\1\b){3,}/gi, '$1');   // "the the the the" or a looping phrase becomes one
  t = t.replace(/\bvyqil\s*pay\b/gi, 'VyqilPay').replace(/\b(?:vick?[ie]l|vy?k[iey]l|vi[ck]?[kq]u?[iey]l|vyquil|vyqel|viquil|vikil|vikal|vickel|vickal|bikil)(?=\b)/gi, 'Vyqil').replace(/\bvyqilpay\b/gi, 'VyqilPay');
  return t.trim();
}
async function runModel(env, wavB64, opts) {
  const base = { audio: wavB64, vad_filter: true }, extra = {};
  if (opts && opts.lang) extra.language = opts.lang;
  if (opts && opts.hint) extra.initial_prompt = opts.hint;
  if (Object.keys(extra).length) { try { return await env.AI.run(MODEL, Object.assign({}, base, extra)); } catch (e) { /* the model did not accept the extras: try again plain */ } }
  return env.AI.run(MODEL, base);
}

export async function transcribe(env, wav, opts) {
  const w = parseWav(wav); if (!w) return { error: 'bad-audio' };
  if (w.seconds < 0.3) return { error: 'too-short' };
  if (w.seconds > MAX_SECONDS + 2) return { error: 'too-long' };
  if (rmsOf(w.pcm) < SILENT) return { error: 'no-speech' };
  const texts = [];
  for (const p of pieces(w.pcm, w.rate)) {
    const level = rmsOf(p); if (level < SILENT) continue;
    const r = await runModel(env, b64(wavFrom(p, w.rate)), opts);
    const t = tidy(r && typeof r.text === 'string' ? r.text : '', level);
    if (t) texts.push(t);
  }
  return { text: texts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 4000), seconds: w.seconds };
}
