// The streaming voice path: one WebSocket per conversation (protocol in docs/SPEC_V3.md, "Backend as built").
//
//   browser mic (16 kHz PCM) -> this socket -> Sarvam real-time speech-to-text (its voice-activity detection ends
//   the patient's turn) -> the intake turn, model output streamed -> each reply sentence to streaming speech ->
//   audio back on this socket while later sentences are still being written.
//
// The REST endpoints (/api/stt, /api/turn, /api/turn/stream, /api/tts) stay as the fallback.
import { WebSocketServer, WebSocket } from 'ws';
import { getSession } from '../sessions.js';
import { runTurn, speechQueue, attachPatientFromToken } from './conversation.js';
import { hasKey } from '../sarvam.js';
import { hasLLM } from '../providers/llm.js';

const STT_URL = 'wss://api.sarvam.ai/speech-to-text-realtime/ws';
// How long a pause ends the patient's turn. Sarvam's VAD reports the end ~0.1-0.15 s after this. 700 ms keeps
// natural pauses inside a sentence; STT_SILENCE_MS can tune it.
const silenceMs = () => Number(process.env.STT_SILENCE_MS) || 700;
// Extra wait after a one- or two-word utterance, in case the patient paused mid-sentence.
const holdMs = () => Number(process.env.STT_SHORT_HOLD_MS) || 600;

function openStt(onEvent) {
  const qs = new URLSearchParams({ language_code: 'auto', model: 'saaras:v4', mode: 'codemix', stream_type: 'fast', sample_rate: '16000', encoding: 'linear16', silence_duration_ms: String(silenceMs()) });
  const ws = new WebSocket(`${STT_URL}?${qs}`, { headers: { 'api-subscription-key': process.env.SARVAM_API_KEY } });
  ws.on('message', (data) => {
    try {
      onEvent(JSON.parse(String(data)));
    } catch {
      /* ignore non-JSON */
    }
  });
  return ws;
}

export function attachVoice(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/api/voice') return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => handle(ws, url));
  });
}

function handle(client, url) {
  const send = (o) => client.readyState === WebSocket.OPEN && client.send(JSON.stringify(o));
  if (!hasKey() || !hasLLM()) {
    send({ type: 'error', error: 'key_not_set' });
    return client.close(1011, 'key_not_set');
  }
  const s = getSession(url.searchParams.get('sessionId'), 'intake');
  if (!s) {
    send({ type: 'error', error: 'session_not_found' });
    return client.close(1008, 'session_not_found');
  }
  attachPatientFromToken(s, url.searchParams.get('token'));

  let stt = null;
  let sttOpen = false;
  let backlog = [];
  let busy = false;
  const queue = []; // finished utterances waiting for the current turn to finish
  let endAt = null; // when the recogniser said speech ended

  const startStt = () => {
    stt = openStt(onStt);
    stt.on('open', () => {
      sttOpen = true;
      for (const b of backlog) stt.send(b);
      backlog = [];
    });
    stt.on('close', (code, reason) => {
      console.log(`[voice] speech-to-text socket closed ${code} ${String(reason || '').slice(0, 120)}`);
      sttOpen = false;
      stt = null;
      if (client.readyState === WebSocket.OPEN && code !== 1000) send({ type: 'stt_closed', code, reason: String(reason || '').slice(0, 120) });
    });
    stt.on('error', (e) => console.warn('[voice] stt socket error:', e.message));
  };
  const toStt = (pcm) => {
    const msg = JSON.stringify({ event: 'audio_input', audio: pcm.toString('base64') });
    if (sttOpen) stt.send(msg);
    else {
      backlog.push(msg);
      if (!stt) startStt();
    }
  };

  let held = null; // a very short utterance waiting to see whether the patient continues

  function onStt(ev) {
    if (process.env.VOICE_DEBUG && ev.event !== 'transcript.partial') console.log('[voice] stt event', JSON.stringify(ev).slice(0, 200));
    if (ev.event === 'vad.speech_start') {
      // The patient carried on after a pause: keep the held fragment and join it to what comes next.
      if (held) clearTimeout(held.timer);
      send({ type: 'speech_start' });
    }
    else if (ev.event === 'vad.speech_end') {
      endAt = Date.now();
      send({ type: 'speech_end' });
    } else if (ev.event === 'transcript.partial') send({ type: 'partial', text: ev.text });
    else if (ev.event === 'transcript.final') {
      const text = String(ev.text || '').trim();
      const confidence = typeof ev.language_confidence === 'number' ? ev.language_confidence : null;
      // Same rule as the REST recogniser: a very short low-confidence result on near silence is not speech.
      const noise = !text || (confidence !== null && confidence < 0.2 && text.length <= 12);
      const sttMs = endAt ? Date.now() - endAt : null;
      send({ type: 'transcript', text: noise ? '' : text, language: noise ? null : ev.language || null, confidence, sttMs });
      if (!noise) {
        const full = held ? `${held.text} ${text}` : text;
        if (held) clearTimeout(held.timer);
        held = null;
        const u = { text: full, language: ev.language || null, confidence, endAt, sttMs };
        // One or two words may be the start of a sentence ("I have ... [pause] ..."), so wait a little
        // longer before answering; a longer utterance is answered at once.
        if (full.split(/\s+/).length <= 2) held = { text: full, timer: setTimeout(() => { held = null; enqueue(u); }, holdMs()) };
        else enqueue(u);
      }
      endAt = null;
    } else if (ev.event === 'error') {
      console.warn('[voice] stt error:', ev.code, ev.message);
      send({ type: 'error', error: 'stt_failed', fatal: Boolean(ev.is_fatal) });
    }
  }

  function enqueue(u) {
    queue.push(u);
    if (!busy) next();
  }

  async function next() {
    if (!queue.length) return;
    busy = true;
    // Utterances that finished while the last turn ran are answered together, as one message.
    const items = queue.splice(0);
    const u = { ...items.at(-1), text: items.map((x) => x.text).join(' ') };
    const started = u.endAt || Date.now();
    const timings = { start: started };
    const voice = speechQueue(send);
    try {
      const out = await runTurn(s, { text: u.text, language: u.language, confidence: u.confidence, event: u.event }, { timings, onSentence: voice.say, onReply: voice.sayRest });
      if (!voice.count()) voice.sayRest(out.reply, out.language, 0);
      delete out.timings;
      send({ type: 'turn', ...out });
      await voice.finished();
      timings.sttMs = u.sttMs;
      timings.firstAudioMs = voice.firstAudioMs(started);
      console.log(`[timing:voice] stt=${u.sttMs ?? '-'} firstSentence=${timings.firstSentenceMs ?? '-'} firstAudio=${timings.firstAudioMs ?? '-'} (ms after the recogniser marked the end of speech) llm=${(timings.llm || []).map((a) => `${a.ms}/${a.ttft}`).join('+')}`);
      send({ type: 'end', timings });
    } catch (err) {
      console.error('[voice] turn failed:', err.message);
      send({ type: 'error', error: 'turn_failed' });
    }
    busy = false;
    if (queue.length) next();
  }

  client.on('message', (data, isBinary) => {
    if (isBinary) return toStt(Buffer.from(data)); // raw 16-bit little-endian mono PCM at 16 kHz
    let m;
    try {
      m = JSON.parse(String(data));
    } catch {
      return;
    }
    if (m.type === 'audio' && m.audio) toStt(Buffer.from(m.audio, 'base64'));
    else if (m.type === 'text' && typeof m.text === 'string') enqueue({ text: m.text.trim(), language: m.language || null, confidence: null, event: m.text.trim() ? null : 'silence' });
    else if (m.type === 'silence' || m.type === 'unclear') enqueue({ text: '', event: m.type });
    else if (m.type === 'language') s.preferredLanguage = /^[a-z]{2,3}-[A-Z]{2}$/.test(m.language || '') ? m.language : null; // picked on screen; null = auto
    else if (m.type === 'ping') send({ type: 'pong' });
  });
  client.on('close', () => {
    if (held) clearTimeout(held.timer);
    if (stt && stt.readyState === WebSocket.OPEN) {
      try {
        stt.send(JSON.stringify({ event: 'end' }));
      } catch {
        /* closing anyway */
      }
      stt.close();
    }
  });
  send({ type: 'ready', sessionId: s.id, knownPatient: Boolean(s.knownPatient) });
  startStt(); // connect now, so the first words are not delayed by the handshake
}
