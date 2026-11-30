// Text to speech behind one interface, chosen by env (TTS_PROVIDER = sarvam | elevenlabs; default sarvam).
// Any language the chosen provider cannot speak, and any error, falls back to Sarvam.
//
// ElevenLabs adapter: UNTESTED LIVE (no key was available while it was written). It uses the documented
// streaming endpoint shape POST /v1/text-to-speech/{voice_id}/stream with the flash model, and is only
// tried for the languages listed in ELEVEN_LANGUAGES. Treat it as a starting point, not a verified path.
import { request, readAll, HttpError, warm } from './http.js';
import { textToSpeechStream, TTS_LANGUAGES, hasKey as hasSarvam, warmSarvam } from '../sarvam.js';

const ELEVEN_LANGUAGES = ['en-IN', 'hi-IN', 'ta-IN']; // assumption for the flash model; verify before relying on it

function eleven() {
  if ((process.env.TTS_PROVIDER || 'sarvam').toLowerCase() !== 'elevenlabs') return null;
  if (!process.env.ELEVENLABS_API_KEY || !process.env.ELEVENLABS_VOICE_ID) return null;
  return { model: process.env.ELEVENLABS_MODEL || 'eleven_flash_v2_5', voice: process.env.ELEVENLABS_VOICE_ID };
}

export const ttsName = () => (eleven() ? 'elevenlabs' : hasSarvam() ? 'sarvam' : null);
export const canSpeak = (language) => (eleven() && ELEVEN_LANGUAGES.includes(language)) || (hasSarvam() && TTS_LANGUAGES.includes(language));
export function warmTTS() {
  if (eleven()) warm('api.elevenlabs.io', 1);
  if (hasSarvam()) warmSarvam();
}

async function elevenStream(cfg, text, language, onChunk, signal) {
  const body = Buffer.from(JSON.stringify({ text, model_id: cfg.model, language_code: language.slice(0, 2) }));
  const t0 = Date.now();
  const res = await request(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(cfg.voice)}/stream?output_format=mp3_22050_32`, {
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'content-type': 'application/json', 'content-length': body.length },
    body,
    timeoutMs: 20000,
    signal,
  });
  if (res.statusCode < 200 || res.statusCode >= 300) {
    const buf = await readAll(res);
    let j = null;
    try {
      j = JSON.parse(buf.toString('utf8'));
    } catch {
      /* not JSON */
    }
    throw new HttpError(res.statusCode, j, 'elevenlabs');
  }
  const parts = [];
  let first = null;
  for await (const c of res) {
    if (first === null) first = Date.now() - t0;
    parts.push(c);
    onChunk?.(c);
  }
  console.log(`[tts:elevenlabs] first=${first}ms total=${Date.now() - t0}ms lang=${language} chars=${text.length}`);
  return { audio: Buffer.concat(parts), mime: 'audio/mpeg', firstMs: first };
}

// Streams one piece of text as MP3. Resolves with { audio, mime, firstMs }.
export async function speakStream(text, language, onChunk, { signal } = {}) {
  const cfg = eleven();
  if (cfg && ELEVEN_LANGUAGES.includes(language)) {
    let sent = false;
    try {
      return await elevenStream(cfg, text, language, (c) => {
        sent = true;
        onChunk?.(c);
      }, signal);
    } catch (err) {
      if (sent || signal?.aborted) throw err; // part of the audio already went out: do not mix two voices
      console.warn(`[tts] elevenlabs failed (${err.status || err.message}); using sarvam`);
    }
  }
  if (!hasSarvam()) throw new HttpError(503, { message: 'no speech provider configured' }, 'none');
  return textToSpeechStream(text, language, onChunk, { signal });
}
