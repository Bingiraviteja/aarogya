// Live voice nurse client: mic → /voice WebSocket → Gemini Live (server/voice-live.js) → speaker.
// Same contract as the scripted intake in adapter.js. Calls onFail(reason) if it cannot start (mic blocked,
// server without voice), so the adapter can fall back to the scripted conversation.
import { auth } from '../api.js';
import workletUrl from './worklets.js?url';

// Phones (Samsung Internet, iOS Safari) only let a page start audio during a tap. The Talk screen opens after a
// navigation and a fetch, so the tap is long gone by then and both contexts stay suspended: no voice out, no mic in.
// So the two contexts are made once, on a tap (primeAudio, called from a page-wide pointerdown listener), and reused
// for every conversation. A later tap anywhere on the Talk screen wakes them too.
const shared = { mic: null, play: null, loaded: new WeakSet() };

/** Create (or wake) the voice audio contexts. Call it inside a tap handler. */
export function primeAudio() {
  try {
    if (!shared.mic) shared.mic = new AudioContext({ sampleRate: 16000 });
    if (!shared.play) shared.play = new AudioContext({ sampleRate: 24000 });
    for (const c of [shared.mic, shared.play]) if (c.state !== 'running') c.resume().catch(() => {});
  } catch { /* no Web Audio */ }
}

async function loadWorklet(ctx) {
  if (shared.loaded.has(ctx)) return;
  await ctx.audioWorklet.addModule(workletUrl);
  shared.loaded.add(ctx);
}

export function startLiveIntake({ language, script, onLine, onListening, onDone, onEmergency, onBooking, onFail, onStatus }) {
  let ws = null;
  let micCtx = null;
  let playCtx = null;
  let stream = null;
  let playNode = null;
  let micNode = null;
  let source = null;
  let wake = null;
  let live = false;
  let stopped = false;
  let started = false;
  let index = 0;
  const open = { user: null, agent: null }; // the caption line being spoken, per side

  const status = (s) => onStatus && onStatus(s);

  function caption({ role, text, final, line }) {
    const who = role === 'user' ? 'patient' : 'nurse';
    if (line != null) { onLine && onLine({ who, text, index: `v${line}`, partial: !final }); return; }
    if (!open[role]) open[role] = { index: index++, who };
    onLine && onLine({ who, text, index: open[role].index, partial: !final });
    if (final) open[role] = null;
  }

  function teardown(delayPlayback) {
    live = false;
    stream?.getTracks().forEach((t) => t.stop());
    try { source?.disconnect(); micNode?.disconnect(); } catch { /* ignore */ }
    if (micNode) micNode.port.onmessage = null;
    // The contexts stay open for the next conversation; only this one's nodes go.
    const node = playNode;
    setTimeout(() => { try { node?.disconnect(); } catch { /* ignore */ } }, delayPlayback ? 4000 : 0);
    try { wake?.release?.(); } catch { /* ignore */ }
    wake = null;
    onListening && onListening(false);
  }

  function failed(reason) {
    if (stopped) return;
    stopped = true;
    teardown(false);
    try { ws?.close(); } catch { /* ignore */ }
    if (!started) onFail && onFail(reason);
    else status({ error: reason });
  }

  (async () => {
    try {
      status({ connecting: true });
      primeAudio(); // works on laptops (and on a phone if this still runs inside the tap)
      micCtx = shared.mic;
      playCtx = shared.play;
      if (!micCtx || !playCtx) throw new Error('no Web Audio');
      await loadWorklet(micCtx);
      await loadWorklet(playCtx);
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      console.warn('[voice] audio setup failed', e);
      return failed(e?.name === 'NotAllowedError' ? 'mic-blocked' : 'audio');
    }
    if (stopped) return teardown(false);
    playNode = new AudioWorkletNode(playCtx, 'player');
    playNode.connect(playCtx.destination);
    playNode.port.onmessage = (e) => { if (live) { onListening && onListening(!e.data.playing); status({ speaking: !!e.data.playing }); } };
    micNode = new AudioWorkletNode(micCtx, 'mic-capture');
    source = micCtx.createMediaStreamSource(stream);
    source.connect(micNode);

    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const q = new URLSearchParams({ token: auth.token('patient') || '', lang: language || '', script: script || '' });
    ws = new WebSocket(`${proto}://${location.host}/voice?${q}`);
    ws.binaryType = 'arraybuffer';
    micNode.port.onmessage = (e) => { if (live && ws.readyState === 1) ws.send(e.data); };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') { playNode.port.postMessage(e.data, [e.data]); return; }
      const m = JSON.parse(e.data);
      if (m.type === 'ready') { started = true; live = true; onListening && onListening(true); status({ ready: true }); }
      else if (m.type === 'caption') caption(m);
      else if (m.type === 'interrupted') playNode.port.postMessage('clear');
      else if (m.type === 'emergency') onEmergency && onEmergency(m);
      else if (m.type === 'booking') onBooking && onBooking(m);
      else if (m.type === 'intake') {
        stopped = true;
        teardown(true);
        onDone && onDone({ ...m.intake, mode: m.mode });
      } else if (m.type === 'error') {
        if (!started) failed(m.message || 'server');
        else status({ error: m.message });
      }
    };
    ws.onclose = () => { if (!stopped) failed('closed'); };
    ws.onerror = () => { if (!started) failed('server'); };
    try { wake = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
  })();

  return {
    mode: 'live',

    /** Hang up without an intake (leaving the screen). */
    stop() {
      if (stopped) return;
      stopped = true;
      try { ws?.close(); } catch { /* ignore */ }
      teardown(false);
    },
    /** The patient is done: the server ends the conversation and sends back the intake. */
    finish() {
      if (stopped) return;
      live = false;
      onListening && onListening(false);
      status({ finishing: true });
      if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'end' }));
      else failed('closed');
    },
  };
}
