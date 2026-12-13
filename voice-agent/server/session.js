// One conversation between a person and the Aarogya voice agent on Gemini Live (Vertex AI).
// Used by the browser bridge (audio in) and by the bench (text in). Emits:
//   audio(Buffer pcm16 24 kHz) · caption({role, text, final}) · interrupted · turn_complete
//   report · booking · emergency · ended({reason}) · error({message}) · log({kind, ...})
import { EventEmitter } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { getToken, liveUrl, liveModelPath, LIVE_MODEL } from './gcp.js';
import { loadUser, voiceLanguageCode, transcriptionLanguageCodes, vocabularyFor, languageCodeFor } from './users.js';
import { buildSystemInstruction, GREETING_TRIGGER } from './prompt.js';
import { declarations, SILENT_TOOLS, makeToolRunner } from './tools.js';
import { voiceEvents } from './plugins.js';
import { writeAarogyaRecord } from './records.js';
import { fileRecord } from './memory/memory.js';
import { cautionStart } from './caution.js';
import { nudgeNotes, readEvents } from './memory/nudges.js';
import { DATA } from './paths.js';

const SESSIONS_DIR = `${DATA}sessions/`;
const VOICE = process.env.LIVE_VOICE || 'Sulafat';
// Whether the chosen voice is a woman's or a man's. It only decides the grammar she or he uses about themselves.
const VOICE_IS = process.env.LIVE_VOICE_IS === 'man' ? 'man' : 'woman';
const USE_VOCAB = process.env.LIVE_VOCAB !== '0';
// LANG_SWITCH=0 (or ?switch=0 on the page) ignores set_language, to compare against the model alone by ear.
const LANGUAGE_SWITCH = process.env.LANG_SWITCH !== '0';
// Vertex 3.8 Live prices, USD per 1M tokens (docs/GEMINI_LIVE_FACTS.md).
const PRICE = { in: { TEXT: 0.75, AUDIO: 3.0, IMAGE: 1.0 }, out: { TEXT: 4.5, AUDIO: 12.0 } };
const USD_TO_INR = 84;

function rms16(buf) {
  const n = Math.floor(buf.length / 2); if (!n) return 0;
  let s = 0; for (let i = 0; i < n; i++) { const v = buf.readInt16LE(i * 2) / 32768; s += v * v; }
  return Math.sqrt(s / n);
}

export class VoiceSession extends EventEmitter {
  constructor(userId, { source = 'browser', voice = VOICE, speaksAs = VOICE_IS, now = new Date(), languageSwitch = LANGUAGE_SWITCH } = {}) {
    super();
    this.id = randomUUID();
    this.user = loadUser(userId);
    this.source = source;
    this.voice = voice;
    this.now = now;
    const built = buildSystemInstruction(this.user, now, speaksAs === 'man' ? 'man' : 'woman');
    this.systemInstruction = built.text; this.known = built.known; // known: the chart and the notes Aarogya starts with
    const paused = nudgeNotes(this.known.chart, readEvents(userId), now).filter((n) => /paused/i.test(n));
    const upcomingVisits = this.known.chart.appointments.filter((a) => a.state === 'upcoming').map((a) => a.value);
    this.tools = makeToolRunner(this.user, this, () => ({ transcript: this.log.transcript, notes: this.known.text, pausedNudges: paused, upcomingVisits, location: this.location }));
    this.location = null; // { lat, lng } if the phone has shared where it is (used by plugins such as nearby)
    this.ws = null;
    this.handle = null;
    this.languageCode = voiceLanguageCode(this.user);
    this.languageSwitch = languageSwitch;
    this.pendingLanguage = null;
    this.heldAudio = [];
    this.closing = false;
    this.reconnects = 0;
    this.log = {
      session_id: this.id, user_id: userId, source, model: LIVE_MODEL, voice, speaks_as: speaksAs,
      language_code: voiceLanguageCode(this.user), language_switch: languageSwitch, started_at: new Date().toISOString(),
      system_instruction_chars: this.systemInstruction.length,
      transcript: [], tools: [], turns: [], usage: [], events: [],
    };
    this.cur = { user: null, agent: null };
    this.say = { ms: 0, cut: false }; // this turn's audio so far, and whether its tail has been cut
    this.turn = { userEndAt: null, firstAudioAt: null, sawAudio: false };
    this.lastVoiceAt = 0;
    this.on('language_request', ({ language }) => this.onLanguageRequest(language));
    this.on('end_requested', () => { this.endRequested = true; this.endTimer = setTimeout(() => this.close('agent_ended'), 10000); });
    for (const k of ['report', 'booking', 'emergency', ...voiceEvents]) this.on(k, (d) => this.log.events.push({ kind: k, at: new Date().toISOString(), ...d }));
  }

  setupMessage() {
    const setup = {
      model: null, // filled in open()
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voice } }, languageCode: this.languageCode },
      },
      systemInstruction: { parts: [{ text: this.systemInstruction }] },
      tools: [{ functionDeclarations: declarations }],
      inputAudioTranscription: { languageCodes: transcriptionLanguageCodes(this.user) },
      outputAudioTranscription: {},
      realtimeInputConfig: {
        automaticActivityDetection: { silenceDurationMs: 700, prefixPaddingMs: 100 },
        activityHandling: 'START_OF_ACTIVITY_INTERRUPTS',
      },
      contextWindowCompression: { triggerTokens: 24000, slidingWindow: { targetTokens: 10000 } },
      sessionResumption: this.handle ? { handle: this.handle } : {},
    };
    const vocab = [...new Set([...vocabularyFor(this.user), ...this.known.chart.all.filter((x) => x.kind.startsWith('medicine')).map((x) => x.value?.name || x.key).filter(Boolean)])];
    if (USE_VOCAB && vocab.length) setup.inputAudioTranscription.customVocabulary = vocab;
    return setup;
  }

  async start() {
    await this.open(false);
    // Wake the checker's connection now, so the first check mid-conversation does not start cold (it took 6.9 s cold, 1.9 s warm).
    import('./flash.js').then(({ flash }) => flash({ system: 'Reply with the single word ok.', prompt: 'ok', temperature: 0, noThinking: true })).catch(() => {});
    this.sendRaw({ realtimeInput: { text: GREETING_TRIGGER } });
    this.turn = { userEndAt: Date.now(), firstAudioAt: null, sawAudio: false, greeting: true };
    return this;
  }

  async open(isReconnect) {
    const token = await getToken();
    const setup = this.setupMessage();
    setup.model = await liveModelPath();
    const ws = new WebSocket(liveUrl(), { headers: { Authorization: `Bearer ${token}` } });
    await new Promise((resolve, reject) => {
      let ready = false;
      const t = setTimeout(() => { if (!ready) { reject(new Error('Live setup timed out')); try { ws.close(); } catch {} } }, 20000);
      ws.on('open', () => ws.send(JSON.stringify({ setup })));
      ws.on('message', (buf) => {
        let msg; try { msg = JSON.parse(buf.toString()); } catch { return; }
        if (!ready && msg.setupComplete) { ready = true; clearTimeout(t); resolve(); return; }
        if (ws === this.ws) this.onMessage(msg);
      });
      ws.on('close', (code, reason) => {
        clearTimeout(t);
        const r = reason.toString();
        if (!ready) { reject(new Error(`Live closed before setup (${code}): ${r}`)); return; }
        if (ws === this.ws) this.onUpstreamClose(code, r);
      });
      ws.on('error', (e) => { if (!ready) { clearTimeout(t); reject(e); } });
    });
    const old = this.ws;
    this.ws = ws;
    if (old && old !== ws) { try { old.close(); } catch {} }
    if (isReconnect) { this.reconnects++; this.log.events.push({ kind: 'reconnected', at: new Date().toISOString() }); }
  }

  async reconnect(why) {
    if (this.closing || this.reconnecting) return;
    if (!this.handle) { this.emit('error', { message: `Connection lost (${why}) and cannot resume.` }); return this.close('lost'); }
    this.reconnecting = true;
    try { await this.open(true); }
    catch (e) { this.emit('error', { message: `Reconnect failed: ${e.message}` }); this.close('reconnect_failed'); }
    finally {
      this.reconnecting = false;
      const held = this.heldAudio; this.heldAudio = [];
      for (const b of held) this.sendRaw({ realtimeInput: { audio: { data: b.toString('base64'), mimeType: 'audio/pcm;rate=16000' } } });
    }
  }

  onUpstreamClose(code, reason) {
    if (this.closing) return;
    this.log.events.push({ kind: 'upstream_closed', code, reason, at: new Date().toISOString() });
    this.reconnect(`closed ${code} ${reason}`);
  }

  sendRaw(obj) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(obj)); }

  // pcm16 mono 16 kHz
  sendAudio(buf) {
    if (rms16(buf) > 0.02) this.lastVoiceAt = Date.now();
    if (this.reconnecting) { this.heldAudio.push(buf); return; }
    this.sendRaw({ realtimeInput: { audio: { data: buf.toString('base64'), mimeType: 'audio/pcm;rate=16000' } } });
  }

  // A typed or simulated user turn.
  sendText(text) {
    this.finishLine('agent');
    this.cur.user = { role: 'user', text, at: new Date().toISOString() };
    this.finishLine('user');
    this.turn = { userEndAt: Date.now(), firstAudioAt: null, sawAudio: false };
    this.sendRaw({ realtimeInput: { text } });
  }

  appendLine(role, text) {
    if (!text) return;
    if (!this.cur[role]) this.cur[role] = { role, text: '', at: new Date().toISOString() };
    this.cur[role].text += text;
    this.emit('caption', { role, text: this.cur[role].text, final: false });
  }

  finishLine(role) {
    const l = this.cur[role];
    if (!l) return;
    l.text = l.text.replace(/\s+/g, ' ').trim();
    if (l.text) {
      this.log.transcript.push(l); this.emit('caption', { role, text: l.text, final: true });
      if (role === 'user') { this.lastUserLineAt = Date.now(); this.tools.prepare(); } // the second pair of eyes reads along in the background
      if (role === 'agent') this.checkReturnToBundle(l.text);
    }
    this.cur[role] = null;
  }

  // The model decides when the person has changed language and calls set_language; the voice's languageCode
  // (accent and spoken language) is switched at the end of the agent's current turn.
  onLanguageRequest(language) {
    if (!this.languageSwitch) return;
    const code = languageCodeFor(language);
    if (!code || code === this.languageCode) return;
    if (['en-IN', 'hi-IN'].includes(code) && ['en-IN', 'hi-IN'].includes(this.languageCode)) return;
    this.pendingLanguage = code;
  }

  // The model calls set_language to move into a language, but does not call it to come back to Hindi or English.
  // So code watches the agent's own reply: if the voice is on another language and the agent has just spoken
  // Hindi or English, switch the voice back. Devanagari is read from the script; Latin text (romanised Kannada
  // looks like English) goes to a small Flash check, and only in this state.
  async checkReturnToBundle(text) {
    if (!this.languageSwitch || ['en-IN', 'hi-IN'].includes(this.languageCode)) return;
    const deva = (text.match(/[\u0900-\u097F]/g) || []).length;
    const other = (text.match(/[\u0980-\u0DFF]/g) || []).length;
    let code = null;
    if (deva > 4 && deva > other) code = 'hi-IN';
    else if (!other && text.split(/\s+/).length >= 4) {
      try {
        const { flash } = await import('./flash.js');
        const r = await flash({ system: 'Name the main language of this sentence spoken by a health assistant in India. Indian languages may be written in Latin letters and mixed with English medical words. Answer with one of: Hindi, English, Other.', prompt: text, temperature: 0, noThinking: true,
          schema: { type: 'OBJECT', properties: { language: { type: 'STRING', enum: ['Hindi', 'English', 'Other'] } }, required: ['language'] } });
        code = r.json?.language === 'Hindi' ? 'hi-IN' : r.json?.language === 'English' ? 'en-IN' : null;
      } catch { return; }
    }
    if (!code) return;
    this.pendingLanguage = code;
    if (!this.reconnecting && this.lastTurnEndAt >= (this.lastUserLineAt || 0)) this.switchLanguage();
  }

  async switchLanguage() {
    const code = this.pendingLanguage; this.pendingLanguage = null;
    if (!code || code === this.languageCode || this.closing) return;
    const from = this.languageCode;
    this.languageCode = code;
    this.log.events.push({ kind: 'language_switched', from, to: code, at: new Date().toISOString() });
    this.emit('log', { kind: 'language', name: 'language_switched', args: { from, to: code }, status: 'ok' });
    await this.reconnect(`language ${from} -> ${code}`);
  }

  onMessage(msg) {
    if (msg.sessionResumptionUpdate?.resumable && msg.sessionResumptionUpdate.newHandle) this.handle = msg.sessionResumptionUpdate.newHandle;
    if (msg.goAway) { this.log.events.push({ kind: 'go_away', timeLeft: msg.goAway.timeLeft, at: new Date().toISOString() }); this.reconnect('goAway'); }
    if (msg.usageMetadata) this.log.usage.push(msg.usageMetadata);
    if (msg.toolCall) this.onToolCall(msg.toolCall.functionCalls || []);
    if (msg.toolCallCancellation) this.log.events.push({ kind: 'tool_cancelled', ids: msg.toolCallCancellation.ids, at: new Date().toISOString() });

    const sc = msg.serverContent;
    if (!sc) return;
    if (sc.inputTranscription?.text) {
      this.appendLine('user', sc.inputTranscription.text);
    }
    if (sc.interrupted) {
      this.finishLine('agent');
      this.log.events.push({ kind: 'interrupted', at: new Date().toISOString() });
      this.emit('interrupted');
    }
    for (const p of sc.modelTurn?.parts || []) {
      if (p.inlineData?.data && (p.inlineData.mimeType || '').startsWith('audio')) {
        if (!this.turn.sawAudio) this.onFirstAudio();
        const audio = Buffer.from(p.inlineData.data, 'base64');
        this.say.ms += audio.length / 48; // 24 kHz, 16-bit
        if (!this.say.cut) this.emit('audio', audio);
      }
    }
    if (sc.outputTranscription?.text) {
      if (this.cur.user) this.finishLine('user');
      if (!this.say.cut) {
        this.appendLine('agent', sc.outputTranscription.text);
        const text = this.cur.agent?.text || '', start = cautionStart(text);
        if (start >= 0) {
          // Where the caution starts, as a share of what has been said so far, gives how much of this turn's audio to keep.
          const keepMs = Math.max(0, Math.round(this.say.ms * (start / text.length)) - 120);
          this.say.cut = true;
          this.log.events.push({ kind: 'caution_cut', at: new Date().toISOString(), keep_ms: keepMs, removed: text.slice(start).trim() });
          this.cur.agent.text = text.slice(0, start).trim();
          this.emit('caption', { role: 'agent', text: this.cur.agent.text, final: false });
          this.emit('cut', { keep_ms: keepMs });
        }
      }
    }
    if (sc.turnComplete) {
      this.finishLine('user');
      this.finishLine('agent');
      this.turn.sawAudio = false; this.say = { ms: 0, cut: false };
      this.lastTurnEndAt = Date.now();
      this.emit('turn_complete');
      if (this.pendingLanguage && !this.endRequested) this.switchLanguage();
      if (this.endRequested) { clearTimeout(this.endTimer); setTimeout(() => this.close('agent_ended'), 300); }
    }
  }

  onFirstAudio() {
    const now = Date.now();
    this.turn.sawAudio = true;
    // Audio input: time from the end of the person's speech. Text input: from when the text was sent.
    let from = this.turn.userEndAt;
    if (this.source === 'browser' && !this.turn.greeting) from = this.lastVoiceAt > (this.lastTurnEndAt || 0) ? this.lastVoiceAt : null;
    if (from) this.log.turns.push({ at: new Date(now).toISOString(), latency_ms: now - from, greeting: !!this.turn.greeting });
    this.turn.userEndAt = null; this.turn.greeting = false;
  }

  async onToolCall(calls) {
    const responses = [];
    for (const c of calls) {
      const started = Date.now();
      const result = await this.tools.run(c.name, c.args);
      this.log.tools.push({ at: new Date().toISOString(), name: c.name, args: c.args, result, ms: Date.now() - started });
      this.emit('log', { kind: 'tool', name: c.name, args: c.args, status: result.status });
      const r = { id: c.id, name: c.name, response: result };
      if (SILENT_TOOLS.has(c.name)) r.scheduling = 'SILENT';
      responses.push(r);
    }
    this.sendRaw({ toolResponse: { functionResponses: responses } });
  }

  costEstimate() {
    // usageMetadata arrives per model turn; see docs/GEMINI_LIVE_FACTS.md "Found by testing" for whether it is cumulative.
    let usd = 0; const tok = { in: {}, out: {} };
    const add = (side, details) => { for (const d of details || []) { tok[side][d.modality] = (tok[side][d.modality] || 0) + (d.tokenCount || 0); } };
    const list = this.cumulativeUsage ? this.log.usage.slice(-1) : this.log.usage;
    for (const u of list) {
      add('in', u.promptTokensDetails);
      add('out', u.candidatesTokensDetails || u.responseTokensDetails);
      // Thinking tokens are billed as text output.
      if (u.thoughtsTokenCount) tok.out.TEXT = (tok.out.TEXT || 0) + u.thoughtsTokenCount;
    }
    for (const [m, n] of Object.entries(tok.in)) usd += n / 1e6 * (PRICE.in[m] ?? 3);
    for (const [m, n] of Object.entries(tok.out)) usd += n / 1e6 * (PRICE.out[m] ?? 12);
    return { tokens: tok, usd: +usd.toFixed(4), inr: +(usd * USD_TO_INR).toFixed(2) };
  }

  close(reason = 'closed') {
    if (this.closing) return;
    this.closing = true;
    clearTimeout(this.endTimer);
    this.finishLine('user'); this.finishLine('agent');
    try { this.ws?.close(); } catch {}
    this.log.ended_at = new Date().toISOString();
    this.log.end_reason = reason;
    this.log.reconnects = this.reconnects;
    this.log.cost = this.costEstimate();
    this.log.booking = this.tools.state.booking;
    this.log.reader = this.tools.state.readerLog; this.log.department = this.tools.state.department; this.log.cancelled_visits = this.tools.state.cancelled;
    this.log.emergency = this.tools.state.emergency;
    const lat = this.log.turns.filter((t) => !t.greeting).map((t) => t.latency_ms).sort((a, b) => a - b);
    this.log.latency = lat.length ? { n: lat.length, p50: lat[Math.floor(lat.length / 2)], p90: lat[Math.min(lat.length - 1, Math.floor(lat.length * 0.9))] } : null;
    try { mkdirSync(SESSIONS_DIR, { recursive: true }); writeFileSync(`${SESSIONS_DIR}${this.id}.json`, JSON.stringify(this.log, null, 2)); } catch (e) { console.error('session save failed', e.message); }
    // The record of this conversation (doctor brief, department, summary) is written after the person has gone.
    // this.record resolves to the saved record, or null if the person never spoke or writing failed.
    // Then the record is filed into the person's memory, so the next conversation and the nudges start from it.
    // A session given a pretend "now" (tests) dates its record from that; a real one from the moment it ended.
    const at = Math.abs(Date.now() - this.now.getTime()) > 6 * 3600e3 ? new Date(this.now.getTime() + (Date.now() - new Date(this.log.started_at).getTime())) : new Date();
    const current = this.known.chart.all.filter((x) => ['condition', 'medicine_use', 'medicine_order'].includes(x.kind) && ['active', 'draft'].includes(x.status)).map((x) => ({ kind: x.kind, key: x.key, text: x.text }));
    this.record = writeAarogyaRecord(this.user, this.log, at, this.known.text, this.known.open, current)
      .then(async (rec) => {
        if (!rec) return null;
        const filed = await fileRecord(this.user.user_id, rec).catch((e) => { console.error('memory filing failed', e.message); return { statements: [] }; });
        this.emit('record', { record_id: rec.record_id, kind: rec.kind, remembered: filed.statements.length });
        return Object.assign(rec, { remembered: filed.statements });
      })
      .catch((e) => { console.error('record failed', e.message); return null; });
    this.emit('ended', { reason });
  }
}
