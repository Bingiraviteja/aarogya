// Mic: collects 16 kHz float samples and posts 40 ms PCM16 chunks.
class MicCapture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(640); this.n = 0; }
  process(inputs) {
    const ch = inputs[0]?.[0];
    if (ch) for (let i = 0; i < ch.length; i++) {
      const v = Math.max(-1, Math.min(1, ch[i]));
      this.buf[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.buffer.slice(0)); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('mic-capture', MicCapture);

// Speaker: plays queued PCM16 at 24 kHz. "clear" drops everything queued (barge-in).
// {cut: ms} keeps only the first ms of the current stretch of speech and drops the rest (used to remove a
// boilerplate caution the model tacked on): what is already past that point stops at once.
// Her audio arrives at 24 kHz. When the page runs one 48 kHz path for both microphone and speaker, each sample is
// played twice over (with the midpoint filled in) so it sounds the same.
class Player extends AudioWorkletProcessor {
  constructor() {
    super(); this.q = []; this.cur = null; this.pos = 0; this.playing = false; this.played = 0; this.calls = 0;
    this.up = Math.max(1, Math.round(sampleRate / 24000));
    this.port.onmessage = (e) => {
      if (e.data === 'clear') { this.q = []; this.cur = null; this.pos = 0; return; }
      if (e.data && typeof e.data === 'object' && 'cut' in e.data) {
        let left = Math.round(e.data.cut * sampleRate / 1000) - this.played; // samples still allowed to play
        if (left <= 0) { this.q = []; this.cur = null; this.pos = 0; return; }
        if (this.cur) { const rest = this.cur.length - this.pos; if (rest >= left) { this.cur = this.cur.subarray(0, this.pos + left); this.q = []; return; } left -= rest; }
        const keep = []; for (const f of this.q) { if (left <= 0) break; keep.push(f.length > left ? f.subarray(0, left) : f); left -= f.length; }
        this.q = keep; return;
      }
      const i16 = new Int16Array(e.data), up = this.up; const f = new Float32Array(i16.length * up);
      for (let i = 0; i < i16.length; i++) { const a = i16[i] / 0x8000, b = (i + 1 < i16.length ? i16[i + 1] : i16[i]) / 0x8000; for (let k = 0; k < up; k++) f[i * up + k] = a + (b - a) * (k / up); }
      this.q.push(f);
    };
  }
  process(_, outputs) {
    const out = outputs[0][0]; let any = false;
    // A heartbeat once a second, so the page can tell "the speaker path is not running at all" from "nothing to play".
    if (++this.calls % Math.round(sampleRate / 128) === 0) this.port.postMessage({ alive: this.calls, queued: this.q.length });
    if (!out) return true;
    for (let i = 0; i < out.length; i++) {
      if (!this.cur || this.pos >= this.cur.length) { this.cur = this.q.shift() || null; this.pos = 0; }
      if (this.cur) { out[i] = this.cur[this.pos++]; this.played++; any = true; } else out[i] = 0;
    }
    if (any !== this.playing) { this.playing = any; if (!any) this.played = 0; this.port.postMessage({ playing: any }); }
    return true;
  }
}
registerProcessor('player', Player);
