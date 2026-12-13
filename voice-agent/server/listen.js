// "Aarogya listens": the doctor's consultation (half B) as a transcript that says who spoke, ready for writeDoctorRecord.
//
// Two set-ups (docs/LISTENING.md):
//   listenTwoStreams  online call. Each phone's microphone is its own stream, so the speaker is known from the stream.
//                     Code finds the stretches of speech on each stream, orders them by time, and one Flash call
//                     writes the words of each stretch. Speaker confidence is 1.
//   listenOnePhone    in the clinic. One phone hears both. One Flash call writes the words AND says who spoke,
//                     helped by optional voice samples (the doctor says one line at the start; the patient's voice
//                     comes from their half-A talk with Aarogya). A line is credited to a person only when the model
//                     is sure; otherwise it is marked 'unclear', so it can never support a prescription item.
// Both work on the whole recording when the consultation ends (not streaming). Audio in: 16 kHz mono 16-bit PCM.
// Returns { lines: [{speaker, text, confidence}], raw, usage, ms, usd }. `lines` goes straight to writeDoctorRecord.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { flash } from './flash.js';
// No noThinking here: Vertex rejected thinkingBudget 0 on an audio request (400 "Thinking budget is not supported
// for this model", gemini-3.5-flash, 12 Dec 2026), as it did on an image. Thinking tokens are billed as output.

const SYSTEM = readFileSync(fileURLToPath(new URL('../prompt/listen_transcribe.md', import.meta.url)), 'utf8');
const SR = 16000;

// Vertex, asia-south1 (non-global), Gemini 3.5 Flash, per 1M tokens, read from cloud.google.com/vertex-ai/generative-ai/pricing
// on 12 Dec 2026: input (text and audio alike) $1.65, cached input $0.165, output (incl. reasoning) $9.90.
const PRICE = { in: 1.65, cached: 0.165, out: 9.9 };
export function costOf(u = {}) {
  const prompt = u.promptTokenCount || 0, cached = u.cachedContentTokenCount || 0, out = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0);
  const usd = ((prompt - cached) * PRICE.in + cached * PRICE.cached + out * PRICE.out) / 1e6;
  const usdNoCache = (prompt * PRICE.in + out * PRICE.out) / 1e6;
  return { prompt, cached, out, usd, usdNoCache };
}

export function wav(pcm, sr = SR) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
const audioPart = (pcm) => ({ inlineData: { mimeType: 'audio/wav', data: wav(pcm).toString('base64') } });
const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`;

// Stretches of speech on one phone's stream, by loudness in 20 ms frames. On a real phone the noise gate
// (noise/cleaner.js) already sends silence between speech, so this only has to find where the sound is.
export function speechSegments(pcm, { thresholdDb = -42, hangMs = 500, minMs = 250, padMs = 150 } = {}) {
  const F = SR / 50, n = Math.floor(pcm.length / 2 / F), segs = [];
  let start = -1, last = -1;
  for (let f = 0; f < n; f++) {
    let e = 0; for (let i = 0; i < F; i++) { const v = pcm.readInt16LE((f * F + i) * 2) / 32768; e += v * v; }
    const loud = 10 * Math.log10(e / F + 1e-12) > thresholdDb;
    if (loud) { if (start < 0) start = f; last = f; }
    else if (start >= 0 && (f - last) * 20 > hangMs) { if ((last - start + 1) * 20 >= minMs) segs.push([start, last]); start = -1; }
  }
  if (start >= 0 && (last - start + 1) * 20 >= minMs) segs.push([start, last]);
  const pad = padMs / 20;
  return segs.map(([a, b]) => ({ start: Math.max(0, a - pad) * 0.02, end: Math.min(n, b + 1 + pad) * 0.02 }));
}
const slice = (pcm, s) => pcm.subarray(Math.round(s.start * SR) * 2, Math.round(s.end * SR) * 2);

const languageHint = (languages) => (languages?.length ? `Languages expected: ${languages.join(', ')}. Others may come up.` : 'Languages: not known in advance.');

// ---- online call: two phones, two streams ----
export async function listenTwoStreams({ doctor, patient, languages = [] }) {
  const segs = [
    ...speechSegments(doctor).map((s) => ({ ...s, speaker: 'doctor', pcm: slice(doctor, s) })),
    ...speechSegments(patient).map((s) => ({ ...s, speaker: 'patient', pcm: slice(patient, s) })),
  ].sort((a, b) => a.start - b.start);
  const parts = [];
  segs.forEach((s, i) => { parts.push({ text: `Piece ${i + 1}, from the ${s.speaker}'s phone, at ${mmss(s.start)}:` }); parts.push(audioPart(s.pcm)); });
  const prompt = `Recording kind: separate phones. There are ${segs.length} pieces above, in the order they were spoken. ${languageHint(languages)}
Write the words of every piece. Return {"pieces":[{"piece": number, "text": "..."}]} with one entry per piece, in order.`;
  const schema = { type: 'OBJECT', required: ['pieces'], properties: { pieces: { type: 'ARRAY', items: { type: 'OBJECT', required: ['piece', 'text'], properties: { piece: { type: 'INTEGER' }, text: { type: 'STRING' } } } } } };
  const t0 = Date.now();
  const r = await flash({ system: SYSTEM, parts, prompt, schema, temperature: 0, thinkingLevel: process.env.LISTEN_THINKING || 'MINIMAL' });
  const ms = Date.now() - t0;
  const byPiece = new Map((r.json.pieces || []).map((p) => [p.piece, p.text]));
  const lines = [];
  segs.forEach((s, i) => {
    const text = (byPiece.get(i + 1) || '').trim();
    if (!text) return;
    // Stretches of the same person with no one in between are one line.
    const prev = lines[lines.length - 1];
    if (prev && prev.speaker === s.speaker && s.start - prev.end < 1.5) { prev.text += ' ' + text; prev.end = s.end; }
    else lines.push({ speaker: s.speaker, text, confidence: 1, start: s.start, end: s.end });
  });
  return { lines: lines.map(({ speaker, text, confidence }) => ({ speaker, text, confidence })), segments: segs.length, raw: r.json, usage: r.usage, ms, ...costOf(r.usage) };
}

// ---- in the clinic: one phone hears both ----
const SURE = { sure: 0.9, probably: 0.6, unsure: 0.3 };
// enrol: { doctor?: pcm, patient?: pcm } voice samples. minDoctor: the confidence a line needs to be credited to the doctor.
export async function listenOnePhone({ audio, enrol = {}, languages = [], minConfidence = 0.9 }) {
  const parts = [];
  if (enrol.doctor) parts.push({ text: 'Voice sample: the DOCTOR (said at the start of the consultation).' }, audioPart(enrol.doctor));
  if (enrol.patient) parts.push({ text: 'Voice sample: the PATIENT (from their earlier talk with Aarogya).' }, audioPart(enrol.patient));
  parts.push({ text: 'The consultation, recorded on one phone in the room:' }, audioPart(audio));
  const prompt = `Recording kind: one phone in the room. ${enrol.doctor || enrol.patient ? 'Voice samples are given above.' : 'No voice samples.'} ${languageHint(languages)}
Return {"lines":[{"speaker":"doctor"|"patient"|"unclear","speaker_sure":"sure"|"probably"|"unsure","text":"..."}]} with every line, in order.`;
  const schema = { type: 'OBJECT', required: ['lines'], properties: { lines: { type: 'ARRAY', items: { type: 'OBJECT', required: ['speaker', 'speaker_sure', 'text'], properties: {
    speaker: { type: 'STRING', enum: ['doctor', 'patient', 'unclear'] }, speaker_sure: { type: 'STRING', enum: ['sure', 'probably', 'unsure'] }, text: { type: 'STRING' } } } } } };
  const t0 = Date.now();
  const r = await flash({ system: SYSTEM, parts, prompt, schema, temperature: 0, thinkingLevel: process.env.LISTEN_THINKING || 'MINIMAL' });
  const ms = Date.now() - t0;
  const rawLines = (r.json.lines || []).filter((l) => l.text?.trim());
  // The safety rule lives in code: a line keeps its speaker only when the model was sure; otherwise it is 'unclear'.
  const lines = rawLines.map((l) => {
    const confidence = l.speaker === 'unclear' ? 0 : SURE[l.speaker_sure] ?? 0.3;
    return { speaker: confidence >= minConfidence ? l.speaker : 'unclear', text: l.text.trim(), confidence, model_speaker: l.speaker };
  });
  return { lines, raw: r.json, usage: r.usage, ms, ...costOf(r.usage) };
}

// writeDoctorRecord takes [{speaker, text}]. 'unclear' lines are passed through as they are: the record writer
// sees them, but its quote check accepts only 'doctor' lines, so nothing on an unclear line can enter the
// prescription without the doctor confirming it.
export const toRecordLines = (lines) => lines.map(({ speaker, text }) => ({ speaker, text }));
