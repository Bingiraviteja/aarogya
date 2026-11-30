// Thin client for the three Sarvam APIs we use: speech-to-text, chat, text-to-speech.
// Request shapes and limits are documented (with measurements) in docs/SARVAM_NOTES.md.
// The key never leaves the server and is never logged.

import { request, readAll, warm } from './providers/http.js';

const BASE = 'https://api.sarvam.ai';

export const MODELS = {
  stt: 'saaras:v4',
  chat: 'sarvam-105b-conversations', // tuned for real-time dialogue, no reasoning trace: ~0.3-1 s per turn
  tts: 'bulbul:v4-flash',
};

// Languages Bulbul can speak (anything else -> 422 tts_unsupported, UI falls back to text / browser voice).
export const TTS_LANGUAGES = ['hi-IN', 'en-IN', 'bn-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN'];

// One calm female voice per language. Native personas where Sarvam has one; Ritu's "medical"
// persona otherwise (it pronounced Tamil, Malayalam, Odia and Punjabi correctly in round-trip tests).
export const VOICES = {
  'hi-IN': 'ritu_hi_medical',
  'en-IN': 'ishita_en_medical',
  'kn-IN': 'chaitra_kn_conversation',
  'te-IN': 'kavitha_te_conversation',
  'bn-IN': 'roopa_bn_conversational',
  'mr-IN': 'ishita_mr_conversational',
  'gu-IN': 'pooja_gu_conversational',
};
export const DEFAULT_VOICE = 'ritu_hi_medical';

export const TTS_MAX_CHARS = 2500;

export class SarvamError extends Error {
  constructor(status, body) {
    super(body?.error?.message || `Sarvam HTTP ${status}`);
    this.status = status;
    this.code = body?.error?.code;
  }
}

export function hasKey() {
  return Boolean(process.env.SARVAM_API_KEY);
}

function headers(json = false) {
  const h = { 'api-subscription-key': process.env.SARVAM_API_KEY };
  if (json) h['content-type'] = 'application/json';
  return h;
}

// All calls go through one keep-alive agent (providers/http.js): no new TLS handshake per turn.
async function call(path, init, timeoutMs) {
  let body = init.body;
  const headers = { ...init.headers };
  if (body instanceof FormData) {
    const r = new Response(body); // serialises the multipart body and gives its boundary
    headers['content-type'] = r.headers.get('content-type');
    body = Buffer.from(await r.arrayBuffer());
  } else if (typeof body === 'string') body = Buffer.from(body);
  if (body) headers['content-length'] = body.length;
  const res = await request(BASE + path, { method: init.method || 'POST', headers, body, timeoutMs });
  const buf = await readAll(res);
  let json = null;
  try {
    json = JSON.parse(buf.toString('utf8'));
  } catch {
    /* not JSON */
  }
  if (res.statusCode < 200 || res.statusCode >= 300) throw new SarvamError(res.statusCode, json);
  return json;
}

export const warmSarvam = () => warm('api.sarvam.ai', 3);

// ---------- Speech to text ----------
// Accepts webm/opus, wav, mp4/m4a, ogg, mp3 directly (no server-side conversion needed). Max 30 s.
// mode "codemix" keeps English words in Latin script inside Indic text ("मुझे headache है"),
// which is how people actually speak and what the LLM handles best.
export async function speechToText(buffer, mimeType = 'audio/webm', filename = 'audio.webm') {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimeType }), filename);
  form.append('model', MODELS.stt);
  form.append('mode', 'codemix');
  form.append('language_code', 'unknown'); // auto-detect
  const t0 = Date.now();
  const out = await call('/speech-to-text', { method: 'POST', headers: headers(), body: form }, 20000);
  const text = (out.transcript || '').trim();
  const confidence = typeof out.language_probability === 'number' ? out.language_probability : null;
  console.log(`[stt] ${Date.now() - t0}ms lang=${out.language_code ?? 'none'} p=${confidence ?? '-'} chars=${text.length}`);

  // Saaras returns "" for noise, but for pure digital silence it can hallucinate one short word
  // with a very low language probability (seen: "ஆமாம்." at p≈0.1). Treat that as no speech.
  const looksHallucinated = confidence !== null && confidence < 0.2 && text.length <= 12;
  if (!text || !out.language_code || looksHallucinated) return { text: '', language: null, confidence };
  return { text, language: out.language_code, confidence };
}

// ---------- Text to speech ----------
// Markdown or stray symbols would be read aloud, so strip them first.
// Long numbers (mobile numbers, shown as "98450 00022") are spaced out so the voice reads them digit by digit.
export function cleanForSpeech(text) {
  return String(text || '')
    .replace(/\d[\d ]{4,}\d/g, (m) => (m.replace(/ /g, '').length >= 6 ? m.replace(/ /g, '').split('').join(' ') : m))
    .replace(/[*_#`>|~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Split text into at most `maxParts` pieces at sentence ends, each within Bulbul's 2,500-character limit.
// Bulbul's latency grows with text length, so synthesising 2-4 sentence groups in parallel and
// joining the MP3s cut a 170-character reply from ~2.6 s to ~1.5 s in our tests. The cap keeps us
// well inside the 60 requests/minute TTS limit.
export function chunkText(text, maxParts = 4, max = TTS_MAX_CHARS) {
  const sentences = (text.match(/[^.!?।॥\n]+[.!?।॥]*\s*/g) || [text]).map((x) => x.trim()).filter(Boolean);
  const target = Math.max(60, Math.ceil(text.length / maxParts));
  const chunks = [];
  let cur = '';
  for (const sentence of sentences) {
    for (let i = 0; i < sentence.length; i += max) {
      const piece = sentence.slice(i, i + max);
      if (cur && (cur.length + piece.length + 1 > max || cur.length >= target)) {
        chunks.push(cur);
        cur = '';
      }
      cur = cur ? `${cur} ${piece}` : piece;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

// Returns MP3 bytes (22.05 kHz). MP3 is ~3x smaller than WAV at the same latency and plays everywhere.
// MP3 frames are self-contained, so chunks can simply be concatenated.
export async function textToSpeech(text, language) {
  const clean = cleanForSpeech(text);
  const t0 = Date.now();
  const parts = await Promise.all(
    chunkText(clean).map((chunk) =>
      call(
        '/text-to-speech',
        {
          method: 'POST',
          headers: headers(true),
          body: JSON.stringify({
            text: chunk,
            language_code: language,
            model: MODELS.tts,
            speaker: VOICES[language] || DEFAULT_VOICE,
            output_audio_codec: 'mp3',
            speech_sample_rate: 22050,
            pace: 0.95, // a touch slower: many patients are elderly or anxious
          }),
        },
        20000
      )
    )
  );
  const audio = Buffer.concat(parts.map((p) => Buffer.from(p.audios[0], 'base64')));
  console.log(`[tts] ${Date.now() - t0}ms lang=${language} chars=${clean.length} chunks=${parts.length} bytes=${audio.length}`);
  return { audio, mime: 'audio/mpeg' };
}

// Streaming synthesis (POST /text-to-speech/stream): MP3 bytes arrive while the sentence is still being
// synthesised; the first bytes came after 0.35-0.42 s for a one-sentence Hindi reply, against 1.1-1.8 s for the
// whole clip from the REST endpoint. `onChunk(buffer)` gets each piece; resolves with the whole MP3.
export async function textToSpeechStream(text, language, onChunk, { signal } = {}) {
  const clean = cleanForSpeech(text);
  const body = Buffer.from(JSON.stringify({ text: clean, language_code: language, model: MODELS.tts, speaker: VOICES[language] || DEFAULT_VOICE, output_audio_codec: 'mp3', speech_sample_rate: 22050, pace: 0.95 }));
  const t0 = Date.now();
  const res = await request(`${BASE}/text-to-speech/stream`, { headers: { ...headers(true), 'content-length': body.length }, body, timeoutMs: 20000, signal });
  if (res.statusCode < 200 || res.statusCode >= 300) {
    const buf = await readAll(res);
    let j = null;
    try {
      j = JSON.parse(buf.toString('utf8'));
    } catch {
      /* not JSON */
    }
    throw new SarvamError(res.statusCode, j);
  }
  const parts = [];
  let first = null;
  for await (const c of res) {
    if (first === null) first = Date.now() - t0;
    parts.push(c);
    onChunk?.(c);
  }
  const audio = Buffer.concat(parts);
  console.log(`[tts:stream] first=${first}ms total=${Date.now() - t0}ms lang=${language} chars=${clean.length} bytes=${audio.length}`);
  return { audio, mime: 'audio/mpeg', firstMs: first };
}
