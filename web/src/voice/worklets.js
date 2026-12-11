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

// Speaker: plays queued PCM16 at 24 kHz; "clear" drops everything queued (barge-in).
class Player extends AudioWorkletProcessor {
  constructor() {
    super(); this.q = []; this.cur = null; this.pos = 0; this.playing = false;
    this.port.onmessage = (e) => {
      if (e.data === 'clear') { this.q = []; this.cur = null; this.pos = 0; return; }
      const i16 = new Int16Array(e.data); const f = new Float32Array(i16.length);
      for (let i = 0; i < i16.length; i++) f[i] = i16[i] / 0x8000;
      this.q.push(f);
    };
  }
  process(_, outputs) {
    const out = outputs[0][0]; let any = false;
    for (let i = 0; i < out.length; i++) {
      if (!this.cur || this.pos >= this.cur.length) { this.cur = this.q.shift() || null; this.pos = 0; }
      if (this.cur) { out[i] = this.cur[this.pos++]; any = true; } else out[i] = 0;
    }
    if (any !== this.playing) { this.playing = any; this.port.postMessage({ playing: any }); }
    return true;
  }
}
registerProcessor('player', Player);
