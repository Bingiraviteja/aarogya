// Live voice client for the Talk screen: mic → noise cleaner → /voice WebSocket → Aarogya (server/voice-live.js)
// → speaker. Same contract as the scripted intake in adapter.js. Calls onFail(reason) if it cannot start (mic
// blocked, server without voice), so the adapter can fall back to the scripted conversation.
//
// The audio rules below were learned on real phones (Chrome for Android, Samsung Internet) on 12 Dec 2026 and are
// written up in the voice repo's docs/NOISE.md. Do not "simplify" them:
//   1. ONE audio path at 48 kHz carries both the microphone and Aarogya's voice. Two paths (a 16 kHz mic and a
//      24 kHz speaker) failed three different ways on Android.
//   2. It is made on the first tap anywhere in the app, never closed, and woken again on every start.
//   3. The speaker node is attached only after the microphone is live, and both are woken again after the
//      microphone permission prompt (which puts them to sleep).
//   4. Two seconds after her first audio arrives the phone checks it is really playing, tells the server what it
//      found, and shows a "turn on sound" button if not.
// The microphone is cleaned on the phone (public/mic-cleaner.js: noise suppression plus a gate that lets through
// only a voice close to the phone). In a very loud room the person can hold a button to talk.
import { auth, api } from '../api.js';

const CLEANER_URL = '/mic-cleaner.js';
const WORKLETS_URL = '/audio-worklets.js';
const shared = { ctx: null, loading: null };

/** Create (or wake) the one audio path. Call it inside a tap handler. */
export function primeAudio() {
  try {
    if (!shared.ctx) shared.ctx = new AudioContext({ sampleRate: 48000 });
    if (shared.ctx.state !== 'running' && shared.ctx.state !== 'closed') shared.ctx.resume().catch(() => {});
  } catch { /* no Web Audio */ }
  return shared.ctx;
}

export function loadWorklets(ctx) {
  if (!shared.loading) {
    shared.loading = ctx.audioWorklet.addModule(CLEANER_URL).then(() => ctx.audioWorklet.addModule(WORKLETS_URL))
      .catch((e) => { shared.loading = null; throw e; });
  }
  return shared.loading;
}

export function startLiveIntake({ language, script, onLine, onListening, onDone, onEmergency, onBooking, onNearby, onFail, onStatus }) {
  let ws = null;
  let ctx = null;
  let stream = null;
  let playNode = null;
  let micNode = null;
  let source = null;
  let wakeLock = null;
  let live = false; // the server is ready and audio is flowing
  let stopped = false; // this conversation is over (finished, left, or could not start)
  let started = false; // the server said ready at least once
  let dropped = false; // the connection went away mid-conversation
  let sessionId = null; // this talk's id on the server, so finishing uses this talk's write-up and no other
  let holdMode = false;
  let index = 0;
  const open = { user: null, agent: null }; // the caption line being spoken, per side
  const said = new Map(); // line key -> {who, text}: what has been said, kept in case the connection drops
  // sound check
  let gotBytes = 0;
  let firstAudioAt = 0;
  let playedSeen = false;
  let playerAlive = 0;

  const status = (s) => onStatus && onStatus(s);
  const sendJson = (o) => { if (ws?.readyState === 1) ws.send(JSON.stringify(o)); };
  const wake = () => { if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {}); };

  function caption({ role, text, final, line }) {
    const who = role === 'user' ? 'patient' : 'nurse';
    let key;
    if (line != null) key = `v${line}`;
    else {
      if (!open[role]) open[role] = { index: index++, who };
      key = open[role].index;
      if (final) open[role] = null;
    }
    if (final) said.set(key, { who, text });
    onLine && onLine({ who, text, index: key, partial: !final });
  }

  function teardown(delayPlayback) {
    live = false;
    stream?.getTracks().forEach((t) => t.stop());
    try { source?.disconnect(); micNode?.disconnect(); } catch { /* ignore */ }
    if (micNode) micNode.port.onmessage = null;
    // The audio path stays for the next conversation; only this one's nodes go. Her last words are left to finish.
    const node = playNode;
    setTimeout(() => { try { node?.disconnect(); } catch { /* ignore */ } }, delayPlayback ? 4000 : 0);
    if (ctx) ctx.onstatechange = null;
    try { wakeLock?.release?.(); } catch { /* ignore */ }
    wakeLock = null;
    holdMode = false;
    onListening && onListening(false);
    status({ sound: false, mic: null });
  }

  function failed(reason) {
    if (stopped) return;
    if (!started) {
      stopped = true;
      teardown(false);
      try { ws?.close(); } catch { /* ignore */ }
      onFail && onFail(reason);
      return;
    }
    // Mid-conversation: what was said is kept. The screen offers to finish with it.
    dropped = true;
    teardown(false);
    try { ws?.close(); } catch { /* ignore */ }
    status({ dropped: true });
  }

  // Two seconds after her first audio: is it actually playing? The phone tells the server either way.
  function soundCheck() {
    if (stopped || !ctx) return;
    sendJson({ type: 'client_report', report: {
      play_state: ctx.state, play_rate: ctx.sampleRate, mic_state: ctx.state, mic_rate: ctx.sampleRate, audio_bytes: gotBytes,
      player_started: playedSeen, player_alive: playerAlive, one_path: true, out_latency: ctx.outputLatency,
      out: ctx.destination?.maxChannelCount, ua: navigator.userAgent.slice(0, 140), app: 'aarogya-app',
    } });
    if (ctx.state !== 'running' || !playedSeen) status({ sound: true });
  }

  (async () => {
    try {
      status({ connecting: true });
      ctx = primeAudio(); // made on an earlier tap; this wakes it (and makes it, on a laptop)
      if (!ctx) throw new Error('no Web Audio');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      await ctx.resume().catch(() => {});
      await loadWorklets(ctx);
    } catch (e) {
      console.warn('[voice] audio setup failed', e);
      return failed(e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'mic-blocked' : 'audio');
    }
    if (stopped) return teardown(false);
    // The microphone permission prompt puts the audio to sleep on a phone: wake it now and whenever it sleeps again.
    wake();
    ctx.onstatechange = () => {
      if (stopped || ctx.state === 'running') return;
      wake();
      setTimeout(() => { if (!stopped && ctx.state !== 'running' && ctx.state !== 'closed') status({ sound: true }); }, 600);
    };
    try {
      playNode = new AudioWorkletNode(ctx, 'player'); // after the microphone is live (rule 3)
      playNode.connect(ctx.destination);
      micNode = new AudioWorkletNode(ctx, 'mic-cleaner');
    } catch (e) {
      console.warn('[voice] audio nodes failed', e);
      return failed('audio');
    }
    playNode.port.onmessage = (e) => {
      const d = e.data || {};
      if ('alive' in d) { playerAlive = d.alive; return; } // once-a-second heartbeat, not a change of state
      if (!('playing' in d)) return;
      if (d.playing) playedSeen = true;
      micNode.port.postMessage({ agentSpeaking: !!d.playing }); // harder for the room to interrupt her
      if (live) { onListening && onListening(!d.playing); status({ speaking: !!d.playing }); }
    };
    source = ctx.createMediaStreamSource(stream);
    source.connect(micNode);

    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const q = new URLSearchParams({ token: auth.token('patient') || '', lang: language || '', script: script || '' });
    ws = new WebSocket(`${proto}://${location.host}/voice?${q}`);
    ws.binaryType = 'arraybuffer';
    micNode.port.onmessage = (e) => {
      const d = e.data;
      if (d instanceof ArrayBuffer) { if (live && ws.readyState === 1) ws.send(d); return; }
      if (!d || typeof d !== 'object') return;
      if ('cleaner' in d && !d.cleaner) status({ cleaner: false, why: d.why });
      const m = d.meter;
      if (m) status({ mic: { open: !!m.open, hold: holdMode, room: m.floorDb > -30 ? 'very-loud' : m.floorDb > -42 ? 'noisy' : 'quiet' } });
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') {
        gotBytes += e.data.byteLength;
        if (!firstAudioAt) { firstAudioAt = Date.now(); setTimeout(soundCheck, 2000); }
        playNode.port.postMessage(e.data, [e.data]);
        return;
      }
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'ready') {
        started = true; live = true;
        sessionId = m.session_id || sessionId;
        onListening && onListening(true);
        status({ ready: true });
        // Only when the nearby tools are switched on for the voice agent (off by default). The location prompt can
        // put the audio to sleep, as the microphone prompt does, so it is woken again after.
        if (m.wants_location && navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            (p) => { wake(); sendJson({ type: 'location', lat: p.coords.latitude, lng: p.coords.longitude }); },
            () => wake(), { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
          );
        }
      } else if (m.type === 'status') status({ note: m.text });
      else if (m.type === 'caption') caption(m);
      else if (m.type === 'interrupted') playNode.port.postMessage('clear');
      else if (m.type === 'cut') playNode.port.postMessage({ cut: m.keep_ms });
      else if (m.type === 'emergency') onEmergency && onEmergency(m);
      else if (m.type === 'booking') onBooking && onBooking(m);
      else if (m.type === 'nearby' || m.type === 'nearby_details') onNearby && onNearby(m);
      else if (m.type === 'intake') {
        stopped = true;
        teardown(true);
        onDone && onDone({ ...m.intake, mode: m.mode });
      } else if (m.type === 'error') {
        if (!started) failed(m.message || 'server');
        else status({ error: m.message });
      }
    };
    ws.onclose = () => { if (!stopped && !dropped) failed('closed'); };
    ws.onerror = () => { if (!started) failed('server'); };
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
  })();

  /** The connection is gone: make the card from what was said so far. */
  async function finishFromLines() {
    stopped = true;
    status({ finishing: true });
    const lines = [...said.values()];
    try {
      const out = await api.post('/api/voice/intake', { lines, language, sessionId }, { role: 'patient' });
      onDone && onDone({ ...out.intake, mode: out.mode || 'call' });
    } catch (e) {
      status({ error: e.message || 'Could not finish. Try again.' });
      stopped = false;
    }
  }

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
      if (dropped || !ws || ws.readyState !== 1) { finishFromLines(); return; }
      live = false;
      onListening && onListening(false);
      status({ finishing: true });
      sendJson({ type: 'end' });
      // If the answer never comes (the connection died without saying so), use what was said.
      setTimeout(() => { if (!stopped) { dropped = true; teardown(false); try { ws?.close(); } catch { /* ignore */ } finishFromLines(); } }, 40000);
    },
    /** Hold to talk, for a room too loud for the automatic gate. The first press switches the mic to hold mode. */
    hold(down) {
      if (!micNode || stopped) return;
      if (down && !holdMode) { holdMode = true; micNode.port.postMessage({ set: { mode: 'hold' } }); }
      if (holdMode) micNode.port.postMessage({ held: !!down });
    },
    /** The "turn on sound" button: put the audio to sleep and wake it, inside the tap. */
    async soundOn() {
      if (!ctx) return;
      try { await ctx.suspend(); await ctx.resume(); } catch { /* ignore */ }
      status({ sound: ctx.state !== 'running' });
      sendJson({ type: 'client_report', report: { tapped_sound_on: true, play_state: ctx.state, mic_state: ctx.state } });
    },
    /** Any tap on the Talk screen wakes the audio. */
    wake,
  };
}
