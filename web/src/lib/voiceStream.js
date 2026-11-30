// The streaming voice path (SPEC_V3 "Backend as built" → streaming): the microphone streams 16 kHz PCM to
// GET /api/voice over a WebSocket while the patient talks; the server's recogniser decides when they stopped and
// streams back the words, the reply sentence by sentence, and MP3 audio pieces per sentence. This file holds the
// three moving parts; useVoiceLoop wires them into the conversation and falls back to the REST loop when any of
// them is unavailable.

const TARGET_RATE = 16000;
const FRAME = 1600; // 100 ms at 16 kHz

/** Streams the open microphone as 16-bit PCM frames. `muted()` true sends silence (while the reply plays). */
export function startPcm(io, send, { muted, onLevel } = {}) {
  const ctx = io.ctx;
  const src = io.micNodes?.[0];
  if (!ctx || !src || !ctx.createScriptProcessor) return null;
  const sp = ctx.createScriptProcessor(4096, 1, 1);
  const ratio = ctx.sampleRate / TARGET_RATE;
  let pos = 0; // fractional read position carried between blocks
  let out = new Int16Array(FRAME);
  let n = 0;
  let level = 0;
  sp.onaudioprocess = (e) => {
    const input = e.inputBuffer.getChannelData(0);
    const silent = muted?.();
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
    level = level * 0.5 + Math.min(1, Math.sqrt(sum / input.length) * 9) * 0.5;
    onLevel?.(silent ? 0 : level);
    while (pos < input.length - 1) {
      const i = Math.floor(pos);
      const f = pos - i;
      const v = silent ? 0 : input[i] * (1 - f) + input[i + 1] * f;
      out[n++] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
      if (n === FRAME) {
        send(out.buffer);
        out = new Int16Array(FRAME);
        n = 0;
      }
      pos += ratio;
    }
    pos -= input.length;
  };
  // Keep the node pulled by the graph without making a sound.
  const mute = ctx.createGain();
  mute.gain.value = 0;
  src.connect(sp);
  sp.connect(mute);
  mute.connect(ctx.destination);
  return () => {
    sp.onaudioprocess = null;
    try {
      src.disconnect(sp);
    } catch {
      /* already disconnected */
    }
    sp.disconnect();
    mute.disconnect();
  };
}

const b64ToBytes = (b64) => {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
};

/**
 * Plays one reply's MP3 pieces as they arrive, without gaps between pieces or sentences.
 * Where MediaSource can take MP3 (Chrome, Edge, Android), every piece is appended to one stream as it lands, so
 * the voice starts with the first piece. Elsewhere each sentence is decoded when its last piece arrives and
 * scheduled right after the previous one.
 * Events: onStart() when sound begins, onSentence(index) as each sentence starts playing, onLevel(0..1).
 * `done` resolves true when everything played, false if stopped.
 */
export class StreamPlayer {
  constructor(io, { onStart, onSentence, onLevel } = {}) {
    this.io = io;
    this.onStart = onStart;
    this.onSentence = onSentence;
    this.onLevel = onLevel;
    this.pieces = new Map(); // index -> Uint8Array[]
    this.ended = new Set();
    this.finished = false;
    this.started = false;
    this.stopped = false;
    this.bounds = []; // [index, startSeconds] in the stream
    this.done = new Promise((r) => (this.resolve = r));
    this.mse = typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported?.('audio/mpeg');
    if (this.mse) this.setupMse();
    else this.nextAt = 0;
  }

  setupMse() {
    const audio = new Audio();
    const ms = new MediaSource();
    this.audio = audio;
    this.ms = ms;
    this.queue = [];
    this.url = URL.createObjectURL(ms);
    audio.src = this.url;
    this.ready = new Promise((resolve) => ms.addEventListener('sourceopen', () => {
      this.sb = ms.addSourceBuffer('audio/mpeg');
      this.sb.mode = 'sequence';
      this.sb.addEventListener('updateend', () => this.pump());
      resolve();
    }, { once: true }));
    try {
      const node = this.io.ctx.createMediaElementSource(audio);
      node.connect(this.io.outAnalyser);
      this.meterOn = true;
    } catch {
      /* plays directly; no level */
    }
    audio.addEventListener('playing', () => this.begin());
    audio.addEventListener('ended', () => this.finish(true));
    this.ready.then(() => this.pump());
  }

  begin() {
    if (this.started || this.stopped) return;
    this.started = true;
    this.onStart?.();
    this.meter();
  }

  meter() {
    const an = this.io.outAnalyser;
    if (!an) return;
    const buf = new Float32Array(an.fftSize);
    let last = -1;
    const tick = () => {
      if (this.stopped || this.over) return this.onLevel?.(0);
      an.getFloatTimeDomainData(buf);
      let s = 0;
      for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
      this.onLevel?.(Math.min(1, Math.sqrt(s / buf.length) * 6));
      const tNow = this.mse ? this.audio.currentTime : this.io.ctx.currentTime;
      const cur = [...this.bounds].reverse().find(([, at]) => tNow >= at);
      if (cur && cur[0] !== last) {
        last = cur[0];
        this.onSentence?.(cur[0]);
      }
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  // ---- MediaSource path ----
  pump() {
    if (!this.sb || this.sb.updating || this.stopped) return;
    const next = this.queue.shift();
    if (next) {
      if (next.mark != null) {
        this.bounds.push([next.mark, this.sb.buffered.length ? this.sb.buffered.end(this.sb.buffered.length - 1) : 0]);
        return this.pump();
      }
      try {
        this.sb.appendBuffer(next.bytes);
      } catch {
        this.queue.unshift(next);
        return;
      }
      if (!this.playRequested) {
        this.playRequested = true;
        this.audio.play().catch(() => this.finish(false, true));
      }
      return;
    }
    if (this.finished && this.ms.readyState === 'open') {
      try {
        this.ms.endOfStream();
      } catch {
        /* closing */
      }
      if (!this.playRequested) this.finish(true);
    }
  }

  /** Sentence `index` has a piece of audio. Pieces arrive in sentence order. */
  append(index, b64) {
    if (this.stopped) return;
    const bytes = b64ToBytes(b64);
    if (this.mse) {
      if (!this.pieces.has(index)) {
        this.pieces.set(index, true);
        this.queue.push({ mark: index });
      }
      this.queue.push({ bytes });
      this.pump();
    } else {
      if (!this.pieces.has(index)) this.pieces.set(index, []);
      this.pieces.get(index).push(bytes);
    }
  }

  /** All of sentence `index` has arrived. */
  async end(index) {
    if (this.stopped || this.mse) return;
    const parts = this.pieces.get(index);
    this.pieces.delete(index);
    if (!parts?.length) return;
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
      all.set(p, o);
      o += p.length;
    }
    this.decoding = (this.decoding || Promise.resolve()).then(async () => {
      let buf;
      try {
        buf = await this.io.ctx.decodeAudioData(all.buffer);
      } catch {
        return;
      }
      if (this.stopped) return;
      const ctx = this.io.ctx;
      const at = Math.max(ctx.currentTime + 0.02, this.nextAt);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.io.outAnalyser);
      src.start(at);
      (this.sources ||= []).push(src);
      this.bounds.push([index, at]);
      this.nextAt = at + buf.duration;
      if (!this.started) setTimeout(() => this.begin(), Math.max(0, (at - ctx.currentTime) * 1000));
      src.onended = () => {
        if (this.finished && ctx.currentTime >= this.nextAt - 0.05) this.finish(true);
      };
    });
  }

  /** No more audio is coming for this reply. */
  finishInput() {
    this.finished = true;
    if (this.mse) this.pump();
    else
      (this.decoding || Promise.resolve()).then(() => {
        if (!this.sources?.length) this.finish(true);
        else if (this.io.ctx.currentTime >= this.nextAt - 0.05) this.finish(true);
      });
  }

  finish(played, failed = false) {
    if (this.over) return;
    this.over = true;
    this.failed = failed;
    cancelAnimationFrame(this.raf);
    this.onLevel?.(0);
    if (this.url) setTimeout(() => URL.revokeObjectURL(this.url), 1000);
    this.resolve(played && !this.stopped);
  }

  get playedAny() {
    return this.started;
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    try {
      this.audio?.pause();
    } catch {
      /* gone */
    }
    this.sources?.forEach((s) => {
      try {
        s.stop();
      } catch {
        /* not started */
      }
    });
    this.finish(false);
  }
}

/** Opens /api/voice for a session. Resolves with the socket once the server says "ready", else rejects. */
export function openVoiceSocket(sessionId, token, { timeoutMs = 3000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof WebSocket === 'undefined') return reject(new Error('no_websocket'));
    const q = new URLSearchParams({ sessionId });
    if (token) q.set('token', token);
    if (new URLSearchParams(location.search).get('debug') === '1') q.set('debug', '1');
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/voice?${q}`);
    ws.binaryType = 'arraybuffer';
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('voice_socket_timeout'));
    }, timeoutMs);
    ws.onmessage = (e) => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.type === 'ready') {
        clearTimeout(timer);
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        resolve(ws);
      } else if (m.type === 'error') {
        clearTimeout(timer);
        ws.close();
        reject(new Error(m.error || 'voice_socket_error'));
      }
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error('voice_socket_error'));
    };
    ws.onclose = () => {
      clearTimeout(timer);
      reject(new Error('voice_socket_closed'));
    };
  });
}
