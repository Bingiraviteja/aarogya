// Gemini on Vertex AI (gemini-3.5-flash, asia-south1). One function per task.
// EVERY function has a deterministic fallback built from the wireframe sample content, used when AI=off,
// credentials are missing, or the call fails. Results carry source: 'ai' | 'fallback'.
//
// Prompt layout follows the caching rule: fixed instructions first (systemInstruction + fixed task text),
// per-request data (audio, history, intake) last.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from './config.js';
import { detectLanguage, codeFromName, langName } from '../web/src/i18n/detect.js';
import { nurseLine } from '../web/src/i18n/lines.js';
import {
  SAMPLE_INTAKE, SAMPLE_RX, SAMPLE_SUMMARY_DOCTOR, SAMPLE_SUMMARY_PATIENT, SAMPLE_CALL_TRANSCRIPT, SAMPLE_RX_SPOKEN,
  VOICE_SAMPLES, INTAKE_SCRIPTS, briefFor,
} from '../web/src/voice/scripts.js';
import { tomorrowAt, nextSlot, fromIst, istParts } from '../web/src/ui/format.js';

const run = promisify(execFile);
let tokenCache = { token: null, exp: 0 };
let projectCache = null;
let authClient = null;

async function accessToken() {
  if (tokenCache.token && Date.now() < tokenCache.exp) return tokenCache.token;
  let token = null;
  try {
    const { GoogleAuth } = await import('google-auth-library');
    authClient = authClient || new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
    const t = await authClient.getAccessToken();
    token = typeof t === 'string' ? t : t?.token;
  } catch { /* fall through to gcloud */ }
  if (!token) {
    const { stdout } = await run('gcloud', ['auth', 'print-access-token'], { timeout: 15000 });
    token = stdout.trim();
  }
  if (!token) throw new Error('no access token');
  tokenCache = { token, exp: Date.now() + 45 * 60000 };
  return token;
}

async function project() {
  if (config.gcpProject) return config.gcpProject;
  if (projectCache) return projectCache;
  const { stdout } = await run('gcloud', ['config', 'get-value', 'project'], { timeout: 15000 });
  projectCache = stdout.trim();
  if (!projectCache) throw new Error('no GCP project');
  return projectCache;
}

export function aiEnabled() {
  return config.ai;
}

/** Low-level call. parts: Gemini content parts. Returns parsed JSON. */
// thinkingLevel ('LOW', 'MINIMAL'): for jobs that must be quick, such as a visit's notes and prescription from its
// recording. Without it the model thinks at length first. (A no-thinking budget of 0 is rejected for audio.)
export async function gemini({ system, parts, temperature = 0.2, timeoutMs = 45000, thinkingLevel = null }) {
  if (!config.ai) throw new Error('AI is off');
  const [token, proj] = await Promise.all([accessToken(), project()]);
  const region = config.geminiRegion;
  const url = `https://${region}-aiplatform.googleapis.com/v1/projects/${proj}/locations/${region}/publishers/google/models/${config.geminiModel}:generateContent`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature, responseMimeType: 'application/json', ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}) },
      }),
    });
    if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const body = await res.json();
    const text = body?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    const usage = body?.usageMetadata;
    if (usage) console.log(`[ai] tokens in=${usage.promptTokenCount} cached=${usage.cachedContentTokenCount || 0} out=${usage.candidatesTokenCount}`);
    return JSON.parse(text.replace(/^```json\s*|\s*```$/g, ''));
  } finally {
    clearTimeout(timer);
  }
}

function audioPart(audio, mime) {
  if (!audio?.length) return null;
  return { inlineData: { mimeType: String(mime || 'audio/webm').split(';')[0], data: Buffer.from(audio).toString('base64') } };
}

async function withFallback(name, fn, fallback) {
  if (!config.ai) return { ...fallback(), source: 'fallback' };
  try {
    const out = await fn();
    if (!out) throw new Error('empty');
    return { ...out, source: 'ai' };
  } catch (e) {
    console.warn(`[ai] ${name} fell back: ${e.message}`);
    return { ...fallback(), source: 'fallback' };
  }
}

const CLINIC_SYSTEM = `You are Aarogya, a careful medical scribe for Indian doctors. You write plain, short English a patient can read.
Never invent medicines, doses or findings that were not said. Return only JSON in the shape asked.`;

const RX_SHAPE = `items: [{name, strength, amount ("Half tablet"|"1 tablet"|"2 tablets"|...), times: subset of ["morning","afternoon","night"], food: "before"|"after"|"any", days: number}], advice: string`;

// ---------------------------------------------------------------------------------------------
// 1. Call / room recording → transcript + summary + prescription draft
export async function draftFromRecording({ audio, mime, consult, patient, heardNothing = false }) {
  if (heardNothing) return nothingHeard(consult);
  const fallback = () => ({
    transcript: SAMPLE_CALL_TRANSCRIPT.map((l) => ({ ...l, text: l.text.replace(/Ravi/g, patient?.name || 'Ravi') })),
    summary: SAMPLE_SUMMARY_DOCTOR,
    summaryPatient: SAMPLE_SUMMARY_PATIENT,
    rx: JSON.parse(JSON.stringify(SAMPLE_RX)),
  });
  if (!audio?.length) {
    // Stand-in doctor (nobody real on the call): write what a general physician would typically advise for what the
    // patient told the nurse, so the result matches their complaint. No transcript: nothing was said on the call.
    if (!config.ai) return { ...fallback(), transcript: consult?.standIn ? [] : fallback().transcript, source: 'fallback' };
    // With AI on (the real app) nothing is made up: no doctor spoke, so there is no advice and no prescription.
    // (INVENT_RX=1 brings back the old demo behaviour: a typical prescription written from the intake alone.)
    if (process.env.INVENT_RX !== '1' || !consult?.intake?.concern) return nothingHeard(consult);
    return withFallback('draftFromIntake', async () => {
      const i = consult.intake;
      const out = await gemini({
        system: `You write the consultation result for a DEMO health app. A stand-in general physician "saw" a patient based only on the intake below, taken by the Aarogya assistant.
Write what a careful Indian general physician would typically advise for this complaint: conservative, common over-the-counter medicines only
(for example paracetamol, cetirizine, ORS, antacids), no antibiotics, no steroids, nothing for children under 12 or pregnancy without saying to see a doctor.
If the complaint needs an exam or tests, say so in the advice and keep medicines minimal or none. Plain short English.
Return JSON {summary: for the doctor, 2-3 sentences, summaryPatient: for the patient, 2-3 simple sentences, rx: {${RX_SHAPE}}}.`,
        parts: [{ text: `Patient: ${patient?.name || 'patient'}${patient?.age ? `, ${patient.age}` : ''}${patient?.sex ? `, ${patient.sex}` : ''}
Intake: ${JSON.stringify({ concern: i.concern, since: i.since, fever: i.fever, also: i.also, bpSugar: i.bpSugar })}` }],
        temperature: 0.2,
        timeoutMs: 25000,
      });
      if (!out?.summary) throw new Error('no summary');
      return { transcript: [], summary: String(out.summary), summaryPatient: String(out.summaryPatient || out.summary), rx: normaliseRx(out.rx), source: 'standin' };
    }, () => ({ ...fallback(), transcript: consult?.standIn ? [] : fallback().transcript, source: 'fallback' }));
  }
  return withFallback('draftFromRecording', async () => {
    const out = await gemini({
      // Low thinking: about 4 s for a two-minute visit instead of 6-10 s (up to 45 s when several ran at once), and on
      // Harshitha's visit it kept what the doctor actually said where the default left it out.
      thinkingLevel: 'MINIMAL', // the least thinking: the prescription must come quickly
      system: CLINIC_SYSTEM,
      parts: [
        { text: `Task: this is a recording of a consultation between a doctor and a patient (who may speak Telugu, Hindi or another Indian language mixed with English).
Return JSON: {
 transcript: [{who: "doctor"|"patient", t: "m:ss", text: English, textLocal: the words as spoken, in Latin letters}],
 summary: for the doctor, 2-4 sentences: complaint, duration, findings, advice,
 summaryPatient: for the patient, 2-3 simple sentences,
 rx: {${RX_SHAPE}}
}
Patient intake taken by Aarogya (context): ${JSON.stringify(consult?.intake ? { concern: consult.intake.concern, since: consult.intake.since, fever: consult.intake.fever, also: consult.intake.also, bpSugar: consult.intake.bpSugar } : {})}` },
        audioPart(audio, mime),
      ],
    });
    if (!out?.summary) throw new Error('no summary');
    return {
      transcript: Array.isArray(out.transcript) ? out.transcript : [],
      summary: String(out.summary),
      summaryPatient: String(out.summaryPatient || out.summary),
      rx: normaliseRx(out.rx),
    };
  }, fallback);
}

/** No doctor's words to write from: say so plainly, with no medicines. */
export function nothingHeard(consult) {
  const visit = consult?.type === 'visit';
  const told = consult?.intake?.concern && !/not said/i.test(consult.intake.concern) ? ` You told Aarogya: ${String(consult.intake.concern).toLowerCase()}.` : '';
  const why = visit ? 'Nothing the doctor said was captured in this visit' : 'No doctor was on this call';
  return {
    transcript: [],
    summary: `${why}, so there is no doctor's advice and no prescription.${told}`,
    summaryPatient: `${why}, so there is no advice or prescription from a doctor yet.${told} Ask for a callback or visit a hospital to see a doctor.`,
    rx: { items: [], advice: '' },
    source: 'nothing',
  };
}

function normaliseRx(rx) {
  const items = Array.isArray(rx?.items) ? rx.items : [];
  return {
    items: items.map((i) => ({
      name: String(i.name || '').trim(),
      strength: String(i.strength || '').trim(),
      amount: i.amount || '1 tablet',
      times: (Array.isArray(i.times) ? i.times : ['morning']).filter((t) => ['morning', 'afternoon', 'night'].includes(t)),
      food: ['before', 'after', 'any'].includes(i.food) ? i.food : 'any',
      days: Number(i.days) || 3,
    })).filter((i) => i.name),
    advice: String(rx?.advice || ''),
  };
}

// 2. Doctor speaks the prescription → items
export async function rxFromVoice({ audio, mime }) {
  const fallback = () => ({ text: SAMPLE_RX_SPOKEN, ...JSON.parse(JSON.stringify(SAMPLE_RX)), advice: 'Rest and plenty of fluids' });
  if (!audio?.length) return { ...fallback(), source: 'fallback' };
  return withFallback('rxFromVoice', async () => {
    const out = await gemini({
      system: CLINIC_SYSTEM,
      parts: [{ text: `Task: the doctor is dictating a prescription. Return JSON {text: what was said, ${RX_SHAPE}}.` }, audioPart(audio, mime)],
    });
    return { text: String(out.text || ''), ...normaliseRx(out) };
  }, fallback);
}

// 3. Doctor speaks a change to the summary
export async function summaryFromVoice({ audio, mime, text }) {
  const fallback = () => ({ text: `${text || SAMPLE_SUMMARY_DOCTOR} No known allergies.`.replace(/\s+/g, ' ').trim(), heard: 'Add that he has no allergies.' });
  if (!audio?.length) return { ...fallback(), source: 'fallback' };
  return withFallback('summaryFromVoice', async () => {
    const out = await gemini({
      system: CLINIC_SYSTEM,
      parts: [
        { text: 'Task: the doctor says a change to the written call summary. Apply it. Return JSON {heard: what the doctor said, text: the full new summary}.' },
        { text: `Current summary: ${text || ''}` },
        audioPart(audio, mime),
      ],
    });
    if (!out?.text) throw new Error('no text');
    return { text: String(out.text), heard: String(out.heard || '') };
  }, fallback);
}

// 4. "Say it" inputs: area, address, language, aftercall, schedule, report, concern, rx, summary
function resolveWhen(when, now = new Date()) {
  const w = String(when || '').toLowerCase();
  const hm = /(\d{1,2})(?::(\d{2}))?/.exec(w);
  let hh = hm ? Number(hm[1]) : /evening/.test(w) ? 18 : /afternoon/.test(w) ? 14 : /night/.test(w) ? 20 : 9;
  const mm = hm && hm[2] ? Number(hm[2]) : 0;
  if (/pm/.test(w) && hh < 12) hh += 12;
  if (/day after tomorrow/.test(w)) {
    const p = istParts(new Date(now.getTime() + 2 * 86400000));
    return fromIst(p.y, p.m, p.d, hh, mm);
  }
  if (/tomorrow|repu|kal/.test(w)) return tomorrowAt(hh, mm, now);
  if (/today|now/.test(w)) return nextSlot(30, now);
  return tomorrowAt(hh, mm, now);
}

const VOICE_TASKS = {
  area: 'The person says their area or pincode in Hyderabad or elsewhere in India. Return {text, area: "Area, City"}.',
  address: 'The person says a delivery address. Return {text, house, landmark, area}.',
  language: 'The person says the name of the language they want (in any language). Return {text, language: one of en|hi|te|ta|kn|bn|mr}.',
  aftercall: 'The patient asks the app for something after a doctor consultation (book an appointment, ask about medicines, ask for a callback). Return {text: what was said in Latin letters, intent: "book"|"callback"|"medicines"|"other", when: e.g. "tomorrow 9:00" if a time was said, answer: one short helpful sentence in the same language}.',
  schedule: 'The person says when they want a doctor call. Return {text, when: e.g. "day after tomorrow 18:00"}.',
  report: 'The person describes a medical report they are adding. Return {text: a short title like "Blood test report"}.',
  concern: 'The person describes their health problem. Return {text: what was said, in Latin letters, language: en|hi|te|ta|kn|bn|mr}.',
  rx: `The doctor dictates a prescription. Return {text, ${RX_SHAPE}}.`,
  summary: 'The doctor dictates a summary change. Return {text}.',
};

export async function voiceTask({ task, audio, mime, language }) {
  const key = VOICE_TASKS[task] ? task : 'concern';
  const fallback = () => {
    const base = JSON.parse(JSON.stringify(VOICE_SAMPLES[key] || VOICE_SAMPLES.concern));
    if (base.when) base.at = resolveWhen(base.when).toISOString();
    return { task: key, ...base };
  };
  if (!audio?.length) return { ...fallback(), source: 'fallback' };
  return withFallback(`voice:${key}`, async () => {
    const out = await gemini({
      system: 'You turn short voice notes from an Indian health app into structured JSON. Return only JSON.',
      parts: [{ text: `Task: ${VOICE_TASKS[key]}\nThe app language is ${langName(language || 'en')}.` }, audioPart(audio, mime)],
    });
    if (!out || typeof out !== 'object') throw new Error('bad json');
    const res = { task: key, ...out };
    if (key === 'language') res.language = codeFromName(out.language) || codeFromName(out.text) || 'en';
    if (key === 'rx') Object.assign(res, normaliseRx(out));
    if (out.when) res.at = resolveWhen(out.when).toISOString();
    return res;
  }, fallback);
}

// 5. Typed nurse chat (TypeChat) → next nurse line; when done, the intake.
const NEGATIVE = /\b(no|none|nothing|nope|ledu|levu|ledhu|emi levu|nahi|nahin|kuch nahi|illa|edhuvum illa)\b/i;
const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, okati: 1, rendu: 2, moodu: 3, naalugu: 4, do: 2, teen: 3, char: 4, ek: 1, onnu: 1, moonu: 3 };

function sinceFrom(text) {
  const t = String(text || '').toLowerCase();
  const m = /(\d+|one|two|three|four|five|six|seven|okati|rendu|moodu|naalugu|ek|do|teen|char|onnu|moonu)\s*(days?|rojul\w*|roju|din|naal\w*|weeks?|varam)/.exec(t);
  if (!m) {
    if (/week|varam|hafta/.test(t)) return 'a week';
    if (/yesterday|ninna|kal\b|nethu/.test(t)) return '1 day';
    if (/today|ivala|aaj|indru/.test(t)) return 'today';
    return null;
  }
  const n = Number(m[1]) || NUM_WORDS[m[1]] || 2;
  const unit = /week|varam/.test(m[2]) ? 'week' : 'day';
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

function matchesSample(text, idx) {
  // idx = which patient answer in the wireframe script (0 concern, 1 fever, 2 also, 3 bp/sugar)
  const t = String(text || '').trim().toLowerCase();
  for (const set of Object.values(INTAKE_SCRIPTS)) {
    for (const lines of Object.values(set)) if (lines[idx * 2 + 1]?.toLowerCase() === t) return true;
  }
  return false;
}

function cap(s) {
  const v = String(s || '').trim().replace(/[.!?]+$/, '');
  return v ? v[0].toUpperCase() + v.slice(1) : v;
}

export function intakeFromAnswers(answers) {
  const [a1, a2, a3, a4] = answers;
  const intake = {};
  intake.concern = matchesSample(a1, 0) ? SAMPLE_INTAKE.concern : cap(a1) || SAMPLE_INTAKE.concern;
  intake.since = (matchesSample(a1, 0) ? SAMPLE_INTAKE.since : sinceFrom(a1)) || 'Not said';
  if (matchesSample(a2, 1)) intake.fever = SAMPLE_INTAKE.fever;
  else {
    const f = /(9\d|10\d)(?:\.\d)?/.exec(String(a2 || ''));
    intake.fever = f ? `${f[0]} °F, measured` : NEGATIVE.test(a2 || '') ? 'No fever' : cap(a2) || 'Not measured';
  }
  intake.also = matchesSample(a3, 2) ? SAMPLE_INTAKE.also : NEGATIVE.test(a3 || '') ? 'Nothing else' : cap(a3) || 'Nothing else';
  intake.bpSugar = matchesSample(a4, 3) || NEGATIVE.test(a4 || '') ? 'None' : cap(a4) || 'None';
  return intake;
}

const NURSE_STEPS = ['Talk.feverHow', 'Talk.anythingElse', 'Talk.bpSugar', 'Talk.done'];

export async function nurseReply({ history = [], text = '', language, script, name = '' }) {
  const detected = detectLanguage(text) || { lang: language || 'en', script: script || 'latin' };
  const lang = detected.lang;
  const scr = detected.script;
  const answers = [...history.filter((h) => h.who === 'patient').map((h) => h.text), text].filter((x) => String(x || '').trim());
  const fallback = () => {
    const step = Math.min(answers.length, NURSE_STEPS.length) - 1;
    const key = NURSE_STEPS[Math.max(0, step)];
    const done = answers.length >= 4;
    const reply = nurseLine(done ? 'Talk.done' : key, { lang, script: scr, vars: { name } });
    const out = { reply, done, language: { lang, script: scr } };
    if (done) {
      const intake = intakeFromAnswers(answers);
      out.intake = { ...intake, language: lang, transcript: [...history, { who: 'patient', text }, { who: 'nurse', text: reply }] };
      out.intake.briefText = briefFor(intake, { name });
    }
    return out;
  };
  if (!config.ai) return { ...fallback(), source: 'fallback' };
  return withFallback('nurseReply', async () => {
    const out = await gemini({
      system: `You are Aarogya, the warm assistant in an Indian health app, chatting by text before a doctor callback. Never call yourself a nurse.
Reply in the SAME language and script the patient writes in (Telugu/Hindi/Tamil in Latin letters is common; keep it that way).
Ask one short question at a time, in this order, skipping what is already known: what happened and since when; fever and how high;
anything else (cough, body pain); BP, sugar or regular medicines. Never diagnose or prescribe. If it sounds like an emergency
(chest pain, trouble breathing, heavy bleeding, fainting) set emergency true and tell them to call 108.
When all four are known, say you are finding a General Medicine doctor and set done true.
Return JSON {reply, done, emergency, intake: {concern, since, fever, also, bpSugar} when done}.`,
      parts: [{ text: `Patient name: ${name || 'unknown'}\nConversation so far:\n${history.map((h) => `${h.who}: ${h.text}`).join('\n')}\npatient: ${text}` }],
      temperature: 0.4,
    });
    if (!out?.reply) throw new Error('no reply');
    const res = { reply: String(out.reply), done: !!out.done, emergency: !!out.emergency, language: { lang, script: scr } };
    if (res.done) {
      const intake = { ...intakeFromAnswers(answers), ...(out.intake || {}) };
      res.intake = { ...intake, language: lang, transcript: [...history, { who: 'patient', text }, { who: 'nurse', text: res.reply }] };
      res.intake.briefText = briefFor(intake, { name });
    }
    return res;
  }, fallback);
}

export { SAMPLE_INTAKE };
