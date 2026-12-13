// Aarogya as a live interpreter between a doctor and a patient who do not share a language (half B, "translate"
// mode). The app decides that translation is needed and says so at the start; the model is never asked to guess.
// Design: docs/TRANSLATION.md.
//
//   const it = new Interpreter({ setup: 'online' | 'clinic', doctorLanguage: 'English', patientLanguage: 'Hindi' });
//   await it.start();
//   it.sendAudio(pcm16k, 'doctor' | 'patient')   // online: each phone's own stream
//   it.sendAudio(pcm16k, 'room')                 // clinic: the one phone on the table
//   await it.setMode('listen' | 'translate')     // switch mid-consultation
//   const { lines, recordLines } = await it.close();   // recordLines → records.writeDoctorRecord({ lines })
//
// Events:
//   audio      { to: 'patient'|'doctor'|'room', pcm }       translated speech, pcm16 mono 24 kHz
//   translating{ to, line_id }                              first audio of a translation (the app may duck the original)
//   caption    { line_id, speaker, kind: 'original'|'translation', lang, text, final }
//   line       a finished line { id, speaker, lang, text, translation, translated_to, ... }
//   mode       { mode }   · error { message, channel }   · ended { reason }
//
// Engines:
//   live       gemini-3.8-live, asia-south1, the lead's prompts (prompt/interpreter_*.md). Online: two one-way sessions.
//              Clinic: one two-way session.
//   translate  gemini-3.5-live-translate-preview (Vertex, global endpoint only; preview). A dedicated speech-to-
//              speech model with one target language per session and echoTargetLanguage=false (silent when the
//              input is already in the target language). Online: two one-way sessions. Clinic: two sessions that
//              both hear the room, one with target = patient language, one with target = doctor language.
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { getToken, getProject, liveUrl, liveModelPath, LIVE_MODEL } from './gcp.js';
import { languageCodeFor } from './users.js';
import { flash } from './flash.js';
import { cautionStart, CAUTION } from './caution.js';

const PROMPTS = fileURLToPath(new URL('../prompt/', import.meta.url));
export const TRANSLATE_MODEL = process.env.TRANSLATE_MODEL || 'gemini-3.5-live-translate-preview';
const USD_TO_INR = 84;
// USD per 1M tokens. Live 3.8: docs/GEMINI_LIVE_FACTS.md. Live Translate 3.5: Vertex pricing page, 12 Dec 2026.
const PRICE = {
  live: { in: { TEXT: 0.75, AUDIO: 3.0 }, out: { TEXT: 4.5, AUDIO: 12.0 } },
  translate: { in: { TEXT: 3.5, AUDIO: 3.5 }, out: { TEXT: 21.0, AUDIO: 21.0 } },
};

// Gate settings for one phone lying on a clinic table (two people, one of them a metre away). The default gate
// learns ONE person's level and turns away voices 18 dB quieter; at a table that shuts the farther person out.
// Measured with bench/interpreter_gate_offline.mjs; see docs/TRANSLATION.md.
export const TABLE_GATE = { voiceWindowDb: 60, marginDb: 6, lowMarginDb: 4, hangMs: 700 };

// A lone greeting or acknowledgement ("hello", "okay", "hmm", "theek hai", "sari") carries nothing the other person
// needs, and hearing every one of them echoed in another language is tiring. The instruction to stay silent on these
// did not hold, so code does it. Words that ANSWER something ("yes", "no", "haan", "howdu", "illa") are never in this
// list: they are passed on.
const SMALL_TALK = new RegExp(`^(${[
  'hello+', 'hallo', 'hi', 'hey', 'ok', 'okay', 'o ?k', 'k', 'h+m+', 'uh+', 'um+', 'acha+', 'achha+', 'accha+', 'theek hai', 'thik hai', 'teek hai', 'sari', 'aaythu', 'aythu', 'ayitu', 'teeke', 'tike', 'right', 'alright', 'fine',
  'हेलो', 'हैलो', 'हलो', 'ओके', 'ठीक है', 'ठीक', 'अच्छा', 'हम्म',
  'ಹಲೋ', 'ಹೆಲೋ', 'ಓಕೆ', 'ಸರಿ', 'ಆಯ್ತು', 'ಟೀಕೆ', 'ಹ್ಮ್', 'ಠೀಕ್ ಹೈ', 'ಥೀಕ್ ಹೈ', 'ಟೀಕ್ ಹೈ', 'ಅಚ್ಛಾ', 'ಅಚ್ಚಾ', 'सरी', 'आयतु',   // the same words heard in the other script
  'ஹலோ', 'சரி', 'ஓகே', 'హలో', 'సరే', 'ఓకే',
].join('|')})$`, 'iu');
const isSmallTalk = (text) => SMALL_TALK.test((text || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim());
// A real sentence takes longer than this to say in translation; a one-word echo does not.
const SMALL_TALK_MAX_MS = 900;

const fill = (t, v) => t.replace(/\{\{(\w+)\}\}/g, (_, k) => v[k] ?? `{{${k}}}`);
const short = (code) => code.split('-')[0];

// Which language a piece of text is in, from its script. Latin text is taken as English (the doctor's language in
// most consultations); romanised Hindi or Kannada would be misread, which is why the record is relabelled at the end.
export function scriptLanguage(text) {
  const deva = (text.match(/[ऀ-ॿ]/g) || []).length, kan = (text.match(/[ಀ-೿]/g) || []).length;
  const tam = (text.match(/[஀-௿]/g) || []).length, tel = (text.match(/[ఀ-౿]/g) || []).length;
  const lat = (text.match(/[A-Za-z]/g) || []).length;
  const best = [['hi', deva], ['kn', kan], ['ta', tam], ['te', tel], ['en', lat * 0.5]].sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : null;
}

// One upstream Live connection: hears one stream, speaks one or two languages.
class Channel extends EventEmitter {
  constructor({ name, engine, system, voiceCode, hearCodes, target, vocabulary }) {
    super();
    Object.assign(this, { name, engine, system, voiceCode, hearCodes, target, vocabulary });
    this.ws = null; this.handle = null; this.usage = []; this.closing = false; this.reconnecting = false; this.held = [];
  }

  async url() {
    if (this.engine === 'live') return { url: liveUrl(), model: await liveModelPath() };
    const p = await getProject();
    return { url: 'wss://aiplatform.googleapis.com/ws/google.cloud.aiplatform.v1.LlmBidiService/BidiGenerateContent',
      model: `projects/${p}/locations/global/publishers/google/models/${TRANSLATE_MODEL}` };
  }

  setup(model) {
    const s = {
      model,
      generationConfig: { responseModalities: ['AUDIO'] },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    };
    if (this.system) s.systemInstruction = { parts: [{ text: this.system }] };
    if (this.engine === 'live') {
      s.generationConfig.speechConfig = { voiceConfig: { prebuiltVoiceConfig: { voiceName: process.env.INTERP_VOICE || 'Sulafat' } }, languageCode: this.voiceCode };
      s.inputAudioTranscription.languageCodes = this.hearCodes;
      if (this.vocabulary?.length) s.inputAudioTranscription.customVocabulary = this.vocabulary;
      // A second thought must not cut off the translation of the first: no barge-in.
      s.realtimeInputConfig = { automaticActivityDetection: { silenceDurationMs: 600, prefixPaddingMs: 150 }, activityHandling: 'NO_INTERRUPTION' };
      s.contextWindowCompression = { triggerTokens: 16000, slidingWindow: { targetTokens: 6000 } };
      s.sessionResumption = this.handle ? { handle: this.handle } : {};
    } else {
      s.generationConfig.translationConfig = { targetLanguageCode: this.target, echoTargetLanguage: false };
    }
    return s;
  }

  async open() {
    const { url, model } = await this.url();
    const ws = new WebSocket(url, { headers: { Authorization: `Bearer ${await getToken()}` } });
    await new Promise((resolve, reject) => {
      let ready = false;
      const t = setTimeout(() => { if (!ready) { reject(new Error(`${this.name}: setup timed out`)); try { ws.close(); } catch {} } }, 20000);
      ws.on('open', () => ws.send(JSON.stringify({ setup: this.setup(model) })));
      ws.on('message', (b) => {
        let m; try { m = JSON.parse(b.toString()); } catch { return; }
        if (!ready && m.setupComplete) { ready = true; clearTimeout(t); resolve(); return; }
        if (ws === this.ws) this.onMessage(m);
      });
      ws.on('close', (code, reason) => {
        clearTimeout(t);
        if (!ready) return reject(new Error(`${this.name}: closed before setup (${code}) ${reason}`));
        if (ws === this.ws && !this.closing) this.reconnect(`closed ${code} ${reason}`);
      });
      ws.on('error', (e) => { if (!ready) { clearTimeout(t); reject(e); } });
    });
    const old = this.ws; this.ws = ws; if (old && old !== ws) try { old.close(); } catch {}
  }

  async reconnect(why) {
    if (this.closing || this.reconnecting) return;
    this.reconnecting = true;
    this.emit('log', { kind: 'reconnect', why });
    try { await this.open(); } catch (e) { this.emit('error', { message: `${this.name}: reconnect failed: ${e.message}` }); }
    finally { this.reconnecting = false; const h = this.held; this.held = []; for (const b of h) this.sendAudio(b); }
  }

  sendAudio(buf) {
    if (this.reconnecting) { this.held.push(buf); return; }
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ realtimeInput: { audio: { data: buf.toString('base64'), mimeType: 'audio/pcm;rate=16000' } } }));
  }

  onMessage(m) {
    if (m.sessionResumptionUpdate?.resumable && m.sessionResumptionUpdate.newHandle) this.handle = m.sessionResumptionUpdate.newHandle;
    if (m.goAway) this.reconnect('goAway');
    if (m.usageMetadata) this.usage.push(m.usageMetadata);
    const sc = m.serverContent; if (!sc) return;
    if (sc.inputTranscription?.text) this.emit('heard', sc.inputTranscription.text);
    for (const p of sc.modelTurn?.parts || []) if (p.inlineData?.data && (p.inlineData.mimeType || '').startsWith('audio')) this.emit('audio', Buffer.from(p.inlineData.data, 'base64'));
    if (sc.outputTranscription?.text) this.emit('said', sc.outputTranscription.text);
    if (sc.interrupted) this.emit('log', { kind: 'interrupted' });
    if (sc.turnComplete || sc.generationComplete) this.emit(sc.turnComplete ? 'turn_complete' : 'generation_complete');
  }

  cost() {
    const tok = { in: {}, out: {} };
    for (const u of this.usage) {
      for (const d of u.promptTokensDetails || []) tok.in[d.modality] = (tok.in[d.modality] || 0) + (d.tokenCount || 0);
      for (const d of u.candidatesTokensDetails || u.responseTokensDetails || []) tok.out[d.modality] = (tok.out[d.modality] || 0) + (d.tokenCount || 0);
      if (u.thoughtsTokenCount) tok.out.TEXT = (tok.out.TEXT || 0) + u.thoughtsTokenCount;
    }
    const P = PRICE[this.engine]; let usd = 0;
    for (const [k, n] of Object.entries(tok.in)) usd += n / 1e6 * (P.in[k] ?? P.in.AUDIO);
    for (const [k, n] of Object.entries(tok.out)) usd += n / 1e6 * (P.out[k] ?? P.out.AUDIO);
    return { tokens: tok, usd };
  }

  close() { this.closing = true; try { this.ws?.close(); } catch {} }
}

export class Interpreter extends EventEmitter {
  constructor({ setup = 'online', doctorLanguage = 'English', patientLanguage = 'Hindi', mode = 'translate', engine = 'live', vocabulary = [], halfDuplex = true, context = '' } = {}) {
    super();
    if (!['online', 'clinic'].includes(setup)) throw new Error('setup must be online or clinic');
    this.id = randomUUID();
    // context: what Aarogya already knows about this patient and this visit (plain text). The interpreter uses it to
    // understand what is said; its instructions forbid adding anything from it.
    this.cfg = { setup, doctorLanguage, patientLanguage, engine, vocabulary, halfDuplex, context: context || 'Nothing is known beforehand about this patient or this visit.' };
    this.codes = { doctor: languageCodeFor(doctorLanguage), patient: languageCodeFor(patientLanguage) };
    this.mode = mode;
    this.channels = [];
    this.lines = [];
    this.playingUntil = 0; // clinic, half-duplex: the room mic is muted until the phone has finished speaking
  }

  // What the channels are, for this set-up and engine.
  plan() {
    const { setup, doctorLanguage: D, patientLanguage: P, engine, vocabulary } = this.cfg, c = this.codes;
    const oneWay = readFileSync(`${PROMPTS}interpreter_one_way.md`, 'utf8').trim();
    const twoWay = readFileSync(`${PROMPTS}interpreter_two_way.md`, 'utf8').trim();
    const ch = (o) => ({ engine, vocabulary, ...o });
    if (setup === 'online') return [
      ch({ name: 'doctor', hears: 'doctor', speaksTo: 'patient', voiceCode: c.patient, hearCodes: [...new Set([c.doctor, 'en-IN'])], target: short(c.patient),
        system: fill(oneWay, { context: this.cfg.context, speaker: 'doctor', from_language: D, to_language: P, listener: 'patient' }) }),
      ch({ name: 'patient', hears: 'patient', speaksTo: 'doctor', voiceCode: c.doctor, hearCodes: [...new Set([c.patient, 'en-IN'])], target: short(c.doctor),
        system: fill(oneWay, { context: this.cfg.context, speaker: 'patient', from_language: P, to_language: D, listener: 'doctor' }) }),
    ];
    if (engine === 'live') return [
      // One voice language only: the patient's, so the patient hears their own language with the right accent.
      // en-IN is bundled with hi-IN; for other pairs the doctor hears English spoken with the patient-language accent.
      ch({ name: 'room', hears: 'room', speaksTo: 'room', voiceCode: c.patient === 'en-IN' ? c.doctor : c.patient, hearCodes: [...new Set([c.doctor, c.patient])],
        system: fill(twoWay, { context: this.cfg.context, doctor_language: D, patient_language: P }) }),
    ];
    // translate engine in clinic: two one-way listeners on the same room audio; each stays silent on its own target language.
    return [
      ch({ name: 'to_patient', hears: 'room', speaksTo: 'room', target: short(c.patient), system: null }),
      ch({ name: 'to_doctor', hears: 'room', speaksTo: 'room', target: short(c.doctor), system: null }),
    ];
  }

  async start() {
    this.startedAt = Date.now();
    if (this.mode === 'translate') await this.openChannels();
    this.emit('mode', { mode: this.mode });
    return this;
  }

  async openChannels() {
    const specs = this.plan();
    this.channels = specs.map((s) => this.wire(new Channel(s), s));
    await Promise.all(this.channels.map((c) => c.open()));
  }

  wire(ch, spec) {
    ch.spec = spec;
    ch.cur = null;
    const begin = () => { if (!ch.cur) ch.cur = { id: `L${this.lines.length + 1}_${ch.name}`, channel: ch.name, original: '', translation: '', at: Date.now(), audioMs: 0, firstAudioAt: null }; return ch.cur; };
    ch.on('heard', (t) => {
      // New speech after this channel has already finished speaking a translation starts a new line.
      if (ch.cur?.done) this.finish(ch);
      const l = begin(); l.original += t; l.heardAt = Date.now();
      this.emit('caption', { line_id: l.id, speaker: this.speakerOf(ch, l.original), kind: 'original', lang: scriptLanguage(l.original), text: l.original.trim(), final: false });
    });
    ch.on('audio', (pcm) => {
      const l = begin();
      if (!l.firstAudioAt) { l.firstAudioAt = Date.now(); this.emit('translating', { to: spec.speaksTo, line_id: l.id, channel: ch.name }); }
      l.audioMs += pcm.length / 48;
      // Half-duplex in the clinic: the room mic stays shut while the phone speaks, plus a 300 ms tail.
      const end = Math.max(Date.now(), this.playingUntil || 0) + pcm.length / 48;
      this.playingUntil = end; this.playTail = end + 300;
      if (l.cut) return;
      // If what was heard so far is only a greeting or an "okay", hold the translated audio back. The written version
      // of what was heard can lag behind or miss words (the model hears the sound itself), so the hold is released the
      // moment the translation runs longer than a one-word echo would: then it was a real sentence after all.
      if (!l.released && isSmallTalk(l.original) && l.audioMs <= SMALL_TALK_MAX_MS) { (l.held ||= []).push(pcm); return; }
      if (l.held) { for (const h of l.held) this.emit('audio', { to: spec.speaksTo, pcm: h, channel: ch.name, line_id: l.id }); l.held = null; }
      l.released = true;
      this.emit('audio', { to: spec.speaksTo, pcm, channel: ch.name, line_id: l.id });
    });
    ch.on('said', (t) => {
      const l = begin(); if (l.cut) return;
      l.translation += t;
      // The model sometimes tacks a caution of its own on to a translation ("this is not medical advice ..."), in
      // whatever language it is speaking. Nobody said it, so it is cut: from the caption, the record and the audio.
      // (If the person themselves said such words, they are translated like anything else.)
      const start = CAUTION.test(l.original) ? -1 : cautionStart(l.translation);
      if (start >= 0) {
        const keepMs = Math.max(0, Math.round(l.audioMs * (start / l.translation.length)) - 120);
        l.cut = true; l.cautionRemoved = l.translation.slice(start).trim(); l.translation = l.translation.slice(0, start);
        this.emit('cut', { to: spec.speaksTo, keep_ms: keepMs, line_id: l.id });
      }
      if (l.held) return; // held back and not spoken, so not shown either; it appears if the hold is released
      this.emit('caption', { line_id: l.id, speaker: 'aarogya', kind: 'translation', lang: scriptLanguage(l.translation), text: l.translation.trim(), final: false });
    });
    ch.on('turn_complete', () => { if (ch.cur) { ch.cur.done = true; this.finish(ch); } });
    ch.on('error', (e) => this.emit('error', { ...e, channel: ch.name }));
    ch.on('log', (e) => this.emit('log', { ...e, channel: ch.name }));
    return ch;
  }

  speakerOf(ch, text) {
    if (ch.spec.hears !== 'room') return ch.spec.hears;
    const lang = scriptLanguage(text);
    // In the room, the language says who spoke (the two-way prompt makes the same assumption).
    if (lang && lang === short(this.codes.patient)) return 'patient';
    if (lang && lang === short(this.codes.doctor)) return 'doctor';
    return 'unknown';
  }

  finish(ch) {
    const l = ch.cur; ch.cur = null;
    if (!l) return;
    // A "translation" with no letters in it (the model sometimes writes underscores or dashes for silence) is nothing.
    const original = l.original.replace(/\s+/g, ' ').trim(), said = l.held ? '' : l.translation.replace(/<[^>]*>|\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim(), translation = /[\p{L}\p{N}]/u.test(said) ? said : ''; // "<no speech>", "{pause}" and rows of dashes are the model's way of writing silence
    if (!original && !translation) return;
    const line = { id: l.id, channel: ch.name, speaker: this.speakerOf(ch, original), lang: scriptLanguage(original), text: original,
      translation, translated_to: translation ? scriptLanguage(translation) : null, at: new Date(l.at).toISOString(),
      first_audio_at: l.firstAudioAt ? new Date(l.firstAudioAt).toISOString() : null, audio_ms: Math.round(l.audioMs), ...(l.cautionRemoved ? { caution_removed: l.cautionRemoved } : {}) };
    this.lines.push(line);
    this.emit('caption', { line_id: line.id, speaker: line.speaker, kind: 'original', lang: line.lang, text: original, final: true });
    if (translation) this.emit('caption', { line_id: line.id, speaker: 'aarogya', kind: 'translation', lang: line.translated_to, text: translation, final: true });
    this.emit('line', line);
  }

  // pcm16 mono 16 kHz. from: 'doctor' | 'patient' (online) or 'room' (clinic).
  sendAudio(buf, from) {
    if (this.mode !== 'translate') return; // listening is the other capture's job
    if (this.cfg.setup === 'clinic' && this.cfg.halfDuplex && Date.now() < (this.playTail || 0)) buf = Buffer.alloc(buf.length);
    for (const c of this.channels) if (c.spec.hears === from || (from === 'room' && c.spec.hears === 'room')) c.sendAudio(buf);
  }

  // Mid-consultation switch. Listening closes the translating sessions (their usage is kept for the cost);
  // translating opens fresh ones: an interpreter needs no memory of what came before.
  async setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    if (mode === 'listen') { for (const c of this.channels) { this.finish(c); c.close(); } this.closed = [...(this.closed || []), ...this.channels]; this.channels = []; }
    else await this.openChannels();
    this.emit('mode', { mode });
  }

  cost() {
    let usd = 0; const by = {};
    for (const c of [...(this.closed || []), ...this.channels]) { const k = c.cost(); usd += k.usd; by[c.name] = (by[c.name] || 0) + k.usd; }
    return { usd: +usd.toFixed(4), inr: +(usd * USD_TO_INR).toFixed(2), by_channel: by };
  }

  // The transcript for the consultation record: the ORIGINAL words and who said them, then what Aarogya said.
  recordLines({ withTranslations = true } = {}) {
    const out = [];
    for (const l of this.lines) {
      if (l.text) out.push({ speaker: l.speaker === 'unknown' ? 'patient' : l.speaker, text: l.text });
      if (withTranslations && l.translation) out.push({ speaker: 'aarogya', text: l.translation });
    }
    return out;
  }

  async close(reason = 'closed') {
    for (const c of this.channels) this.finish(c);
    for (const c of this.channels) c.close();
    this.closed = [...(this.closed || []), ...this.channels]; this.channels = [];
    this.emit('ended', { reason });
    return { lines: this.lines, recordLines: this.recordLines(), cost: this.cost() };
  }
}

// In the clinic the language is the only live clue to who spoke, and it fails when the patient speaks English or
// the doctor speaks the patient's language. After the consultation, one Flash call reads the whole conversation and
// labels each line; the record uses these labels. Fixed instructions first, the transcript last.
const LABEL_SYSTEM = `You read the transcript of a consultation between a doctor and a patient in India, heard through one phone on the table. For each numbered line, say who most likely spoke it: "doctor" or "patient". Judge from what is said (who asks about symptoms, who prescribes, who answers), not only from the language. Answer for every line.`;
export async function labelSpeakers(lines, { doctorLanguage, patientLanguage }) {
  const numbered = lines.map((l, i) => `${i + 1}. [${l.lang || '?'}] ${l.text}`).join('\n');
  const r = await flash({ system: LABEL_SYSTEM, prompt: `The doctor speaks ${doctorLanguage}. The patient speaks ${patientLanguage}.\n\n${numbered}`, temperature: 0, noThinking: true,
    schema: { type: 'ARRAY', items: { type: 'OBJECT', properties: { n: { type: 'INTEGER' }, speaker: { type: 'STRING', enum: ['doctor', 'patient'] } }, required: ['n', 'speaker'] } } });
  const map = new Map((r.json || []).map((x) => [x.n, x.speaker]));
  return { labels: lines.map((l, i) => map.get(i + 1) || l.speaker), usage: r.usage };
}
