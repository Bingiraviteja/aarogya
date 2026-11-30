import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import { speechToText, TTS_LANGUAGES, SarvamError, chunkText } from '../sarvam.js';
import { speakStream, canSpeak } from '../providers/tts.js';
import { requireSpeech, wrap, wantsDebug } from './common.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

// POST /api/stt  multipart field "audio" -> { text, language, confidence }
// The MediaRecorder blob is forwarded as-is: Sarvam accepts webm/opus, mp4/aac, wav, ogg, mp3.
router.post('/stt', requireSpeech, upload.single('audio'), wrap(async (req, res) => {
  if (!req.file || !req.file.size) return res.status(400).json({ error: 'no_audio' });
  const mime = (req.file.mimetype || 'application/octet-stream').split(';')[0];
  const ext = mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac') ? 'mp4' : mime.includes('wav') ? 'wav' : mime.includes('ogg') ? 'ogg' : mime.includes('mpeg') ? 'mp3' : 'webm';
  try {
    const t0 = Date.now();
    const out = await speechToText(req.file.buffer, mime, `audio.${ext}`);
    res.json(wantsDebug(req) ? { ...out, timings: { sttMs: Date.now() - t0 } } : out);
  } catch (err) {
    if (err instanceof SarvamError) {
      if (err.status === 400 && /duration/i.test(err.message)) return res.status(413).json({ error: 'audio_too_long', maxSeconds: 30 });
      if (err.status === 400) {
        // Undecodable or empty audio: treat as "nothing heard" so the UI's silence flow handles it.
        console.warn('[stt] audio rejected by provider; returning empty transcript');
        return res.json({ text: '', language: null });
      }
      if (err.status === 429) return res.status(429).json({ error: 'rate_limited' });
    }
    console.error('[stt] failed:', err.status || '', err.code || err.message);
    res.status(502).json({ error: 'stt_failed' });
  }
}));

// Small in-memory cache: the doctor screen replays the same brief, and repeated phrases are common.
const ttsCache = new Map();
const CACHE_MAX = 200;

// POST /api/tts { text, language } -> { audio: base64, mime }
router.post('/tts', requireSpeech, wrap(async (req, res) => {
  const { text, language } = req.body || {};
  if (!text || typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'text_required' });
  if (!TTS_LANGUAGES.includes(language) && !canSpeak(language)) return res.status(422).json({ error: 'tts_unsupported' });

  const key = crypto.createHash('sha1').update(`${language}\n${text}`).digest('hex');
  if (ttsCache.has(key)) return res.json(ttsCache.get(key));
  try {
    // Sentence groups are synthesised in parallel (streaming endpoint, kept-alive connections) and joined.
    const t0 = Date.now();
    const parts = await Promise.all(chunkText(text).map((c) => speakStream(c, language)));
    const payload = { audio: Buffer.concat(parts.map((p) => p.audio)).toString('base64'), mime: 'audio/mpeg' };
    if (wantsDebug(req)) payload.timings = { ttsMs: Date.now() - t0 };
    ttsCache.set(key, payload);
    if (ttsCache.size > CACHE_MAX) ttsCache.delete(ttsCache.keys().next().value);
    res.json(payload);
  } catch (err) {
    if (err instanceof SarvamError && err.status === 400 && /support|beta/i.test(err.message)) return res.status(422).json({ error: 'tts_unsupported' });
    if (err instanceof SarvamError && err.status === 429) return res.status(429).json({ error: 'rate_limited' });
    console.error('[tts] failed:', err.status || '', err.code || err.message);
    res.status(502).json({ error: 'tts_failed' });
  }
}));

// POST /api/tts/stream { text, language } -> audio/mpeg, streamed as it is synthesised (chunked).
// The first bytes arrive in ~0.4 s for a sentence; an <audio> element or MediaSource can start playing them.
router.post('/tts/stream', requireSpeech, wrap(async (req, res) => {
  const { text, language } = req.body || {};
  if (!text || typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'text_required' });
  if (!canSpeak(language)) return res.status(422).json({ error: 'tts_unsupported' });
  const ac = new AbortController();
  res.on('close', () => ac.abort());
  try {
    await speakStream(text, language, (chunk) => {
      if (!res.headersSent) res.set({ 'content-type': 'audio/mpeg', 'cache-control': 'no-store' });
      res.write(chunk);
    }, { signal: ac.signal });
    res.end();
  } catch (err) {
    if (res.headersSent) return res.end();
    if (err instanceof SarvamError && err.status === 429) return res.status(429).json({ error: 'rate_limited' });
    console.error('[tts] stream failed:', err.status || '', err.code || err.message);
    res.status(502).json({ error: 'tts_failed' });
  }
}));

export default router;
