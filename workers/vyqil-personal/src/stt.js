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

export async function transcribe(env, wav) {
  const w = parseWav(wav); if (!w) return { error: 'bad-audio' };
  if (w.seconds < 0.3) return { error: 'too-short' };
  if (w.seconds > MAX_SECONDS + 2) return { error: 'too-long' };
  const texts = [];
  for (const p of pieces(w.pcm, w.rate)) {
    const r = await env.AI.run(MODEL, { audio: b64(wavFrom(p, w.rate)), vad_filter: true });
    const t = r && typeof r.text === 'string' ? r.text.trim() : '';
    if (t) texts.push(t);
  }
  return { text: texts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 4000), seconds: w.seconds };
}
