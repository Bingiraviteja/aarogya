// Browser audio for the voice loop: one AudioContext (unlocked inside the first tap), one mic stream
// kept open for the whole conversation, a fresh MediaRecorder per turn, end-of-speech detection
// from RMS energy with an adaptive noise floor, playback of server audio, and browser speech as a
// fallback voice.

const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
const TICK_MS = 50;

export const canRecord = () =>
  typeof window.MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

function pickMime() {
  return MIME_CANDIDATES.find((m) => window.MediaRecorder.isTypeSupported?.(m)) || '';
}

function base64ToBuffer(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class VoiceIO {
  ctx = null;
  stream = null;
  micNodes = null; // [source, analyser, mute] for the open stream, disconnected when the mic closes
  epoch = 0; // bumped by closeMic(): a getUserMedia that resolves after that is closed at once
  onMicLost = null; // called if the open microphone ends by itself (permission revoked, device unplugged)
  micAnalyser = null;
  outAnalyser = null;
  buf = null;
  source = null; // current playback node
  endPlayback = null; // resolves the current play() promise

  // Must run synchronously inside a user tap: creates/resumes the context and plays one silent
  // sample, which is what iOS Safari needs before it allows later, non-tap playback.
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.outAnalyser = this.ctx.createAnalyser();
      this.outAnalyser.fftSize = 512;
      this.outAnalyser.connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    const s = this.ctx.createBufferSource();
    s.buffer = this.ctx.createBuffer(1, 1, 22050);
    s.connect(this.ctx.destination);
    s.start(0);
  }

  get micOpen() {
    return Boolean(this.stream?.active);
  }

  async openMic() {
    if (this.micOpen) return;
    const epoch = this.epoch;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (epoch !== this.epoch || this.micOpen) {
      // The conversation was closed (or reset) while the permission prompt was up: release it now.
      stream.getTracks().forEach((tr) => tr.stop());
      if (epoch !== this.epoch) throw new Error('mic_closed');
      return;
    }
    this.stream = stream;
    stream.getAudioTracks().forEach((tr) => {
      tr.onended = () => {
        if (this.stream !== stream) return;
        this.closeMic();
        this.onMicLost?.();
      };
    });
    const src = this.ctx.createMediaStreamSource(stream);
    this.micAnalyser = this.ctx.createAnalyser();
    this.micAnalyser.fftSize = 1024;
    this.buf = new Float32Array(this.micAnalyser.fftSize);
    // Route through a muted gain so every browser keeps processing the analyser without echoing the mic.
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    src.connect(this.micAnalyser);
    this.micAnalyser.connect(mute);
    mute.connect(this.ctx.destination);
    this.micNodes = [src, this.micAnalyser, mute];
  }

  closeMic() {
    this.epoch += 1;
    this.stream?.getTracks().forEach((tr) => {
      tr.onended = null;
      tr.stop();
    });
    this.stream = null;
    this.micNodes?.forEach((n) => n.disconnect());
    this.micNodes = null;
  }

  rms(analyser) {
    analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
    return Math.sqrt(sum / this.buf.length);
  }

  // Soft cue. "open" = short rising chime when the mic opens; "done" = two notes.
  chime(kind = 'open') {
    if (!this.ctx) return;
    const notes = kind === 'done' ? [[523, 0], [784, 0.16]] : [[660, 0], [880, 0.07]];
    const now = this.ctx.currentTime;
    for (const [freq, at] of notes) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, now + at);
      gain.gain.linearRampToValueAtTime(0.07, now + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + (kind === 'done' ? 0.3 : 0.15));
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(now + at);
      osc.stop(now + at + 0.35);
    }
  }

  // Records one turn. Resolves { blob, spoke, endedAt, lastVoiceAt, waitMs } | { silence: true } | { cancelled: true }.
  // Returns { done, stop, cancel }: stop() ends the turn now (tap while listening), cancel() discards it.
  //
  // End of speech is adaptive (SPEC_V3 latency): after clear, continuous speech the turn ends ~0.85 s after the
  // voice stops; a speaker who pauses mid-sentence and carries on is given longer (the longest pause they have
  // made so far + 0.5 s, 1.4 to 2.1 s), and that habit is remembered for the rest of the conversation, so
  // hesitant speakers are never cut off. A lone short sound (under ~0.7 s of voice) also waits longer, unless a
  // short answer is expected (`expectShort`, e.g. "yes" at the read-back).
  // onEnd(): called the instant the turn ends, before the recording is flushed (the kolam reacts at once).
  record({ maxMs = 25000, noSpeechMs = 8000, onLevel, onEnd, expectShort = false, fixedEndMs = null } = {}) {
    const mime = pickMime();
    const rec = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

    let outcome = null;
    let endedAt = 0;
    let spoke = false;
    let loudRun = 0;
    let quietMs = 0;
    let voicedMs = 0;
    let lastVoiceAt = 0;
    let floor = null;
    let level = 0;
    let waitMs = 0;
    const t0 = performance.now();
    let timer = null;
    const habit = this;
    habit.longestPause ||= 0;

    const endWait = () => {
      if (fixedEndMs) return fixedEndMs;
      if (habit.longestPause >= 350) return Math.min(2100, Math.max(1400, habit.longestPause + 500));
      if (expectShort) return 850;
      if (voicedMs < 1500) return 1300; // a first phrase: people often pause to find the next words
      return 950;
    };

    const finish = (o) => {
      if (outcome) return;
      outcome = o;
      endedAt = performance.now();
      clearInterval(timer);
      onLevel?.(0);
      if (o !== 'cancel') onEnd?.(o);
      if (rec.state !== 'inactive') rec.stop();
    };

    const done = new Promise((resolve) => {
      rec.onstop = () => {
        if (outcome === 'cancel') resolve({ cancelled: true });
        else if (outcome === 'silence') resolve({ silence: true });
        else resolve({ blob: new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }), spoke, endedAt, lastVoiceAt: lastVoiceAt || endedAt, waitMs });
      };
    });

    rec.start();
    timer = setInterval(() => {
      const r = this.rms(this.micAnalyser);
      // Noise floor: follows quieter frames quickly, creeps up slowly under steady noise, so a fan or
      // traffic hum stops counting as speech after a few seconds while syllable gaps keep it low.
      floor = floor === null ? Math.min(r, 0.02) : r < floor ? floor * 0.7 + r * 0.3 : floor * 1.01;
      floor = Math.max(floor, 0.002);
      const threshold = Math.max(floor * 2.5, 0.01);
      const loud = r > (spoke ? threshold * 0.8 : threshold);

      level = level * 0.6 + Math.min(1, Math.max(0, (r - floor) / (threshold * 4))) * 0.4;
      onLevel?.(level);

      const now = performance.now();
      const elapsed = now - t0;
      if (loud) {
        loudRun += TICK_MS;
        if (loudRun >= 150) {
          // A pause that the speaker came back from: remember how long they pause.
          if (spoke && quietMs >= 300) habit.longestPause = Math.max(habit.longestPause, quietMs);
          spoke = true;
          quietMs = 0;
        }
        if (spoke) {
          voicedMs += TICK_MS;
          lastVoiceAt = now;
        }
      } else {
        loudRun = 0;
        if (spoke) quietMs += TICK_MS;
      }
      waitMs = endWait();
      if (spoke && quietMs >= waitMs) finish('speech');
      else if (!spoke && elapsed >= noSpeechMs) finish('silence');
      else if (elapsed >= maxMs) finish(spoke ? 'speech' : 'silence');
    }, TICK_MS);

    return { done, stop: () => finish('speech'), cancel: () => finish('cancel') };
  }

  /** Decode ahead of time (the next sentence while this one plays). */
  decode(b64) {
    return this.ctx.decodeAudioData(base64ToBuffer(b64));
  }

  // Plays base64 audio from /api/tts. Resolves true when it played to the end, false if stopped.
  // onStart(durationSeconds) fires as playback begins.
  // Throws if it cannot decode.
  async play(b64OrBuffer, { onStart, onLevel } = {}) {
    this.stopPlayback();
    if (this.ctx.state !== 'running') {
      // Where autoplay is blocked, resume() can stay pending: give up after a moment so the caller can
      // fall back to the browser's voice or large text instead of waiting forever.
      await Promise.race([this.ctx.resume().catch(() => {}), sleep(1500)]);
      if (this.ctx.state !== 'running') throw new Error('audio_blocked');
    }
    const audioBuf = typeof b64OrBuffer === 'string' ? await this.ctx.decodeAudioData(base64ToBuffer(b64OrBuffer)) : b64OrBuffer;
    const src = this.ctx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(this.outAnalyser);
    this.source = src;
    const levels = new Float32Array(this.outAnalyser.fftSize);
    let raf = 0;
    const meter = () => {
      this.outAnalyser.getFloatTimeDomainData(levels);
      let sum = 0;
      for (let i = 0; i < levels.length; i++) sum += levels[i] * levels[i];
      onLevel?.(Math.min(1, Math.sqrt(sum / levels.length) * 6));
      raf = requestAnimationFrame(meter);
    };
    const finished = await new Promise((resolve) => {
      this.endPlayback = () => resolve(false);
      src.onended = () => resolve(true);
      src.start();
      onStart?.(audioBuf.duration);
      if (onLevel) meter();
    });
    cancelAnimationFrame(raf);
    onLevel?.(0);
    this.source = null;
    this.endPlayback = null;
    return finished;
  }

  stopPlayback() {
    try {
      this.source?.stop();
    } catch {
      /* already stopped */
    }
    this.endPlayback?.();
    if (window.speechSynthesis?.speaking) window.speechSynthesis.cancel();
  }

  shutdown() {
    this.longestPause = 0; // the next conversation (kiosk: the next person) starts with no pause habit
    this.stopPlayback();
    this.closeMic();
  }

  /** On unmount: also release the AudioContext (browsers cap how many can exist). */
  dispose() {
    this.shutdown();
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.outAnalyser = null;
  }
}

// ---------- Browser speech (fallback voice) ----------
function voicesReady() {
  const synth = window.speechSynthesis;
  if (!synth) return Promise.resolve([]);
  const now = synth.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => resolve(synth.getVoices());
    synth.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 700);
  });
}

/** Whether this browser can speak at all (any installed voice). */
export async function hasBrowserVoice() {
  if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance === 'undefined') return false;
  return (await voicesReady()).length > 0;
}

export async function findBrowserVoice(language) {
  const lp = String(language || 'en').toLowerCase().split('-')[0];
  const voices = await voicesReady();
  const norm = (v) => v.lang.replace('_', '-').toLowerCase();
  return voices.find((v) => norm(v) === String(language).toLowerCase()) || voices.find((v) => norm(v).startsWith(lp)) || null;
}

// Speaks with the browser's own voice. Resolves true when finished (or stopped), false if no voice
// exists for the language.
export async function speakWithBrowser(text, language, { onStart, rate = 1 } = {}) {
  const voice = await findBrowserVoice(language);
  if (!voice) return false;
  const synth = window.speechSynthesis;
  synth.cancel();
  return new Promise((resolve) => {
    // Some engines never fire onend (or onstart); never let that freeze the conversation.
    const guard = setTimeout(finish, 4000 + (text.length * 120) / rate);
    function finish() {
      clearTimeout(guard);
      resolve(true);
    }
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = rate;
    u.onend = finish;
    u.onerror = finish;
    synth.speak(u);
    onStart?.();
  });
}
