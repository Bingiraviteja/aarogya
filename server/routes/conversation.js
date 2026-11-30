import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chatJSON } from '../llm.js';
import { createSession, getSession } from '../sessions.js';
import * as store from '../store.js';
import {
  buildConversationSystem, TURN_SCHEMA, turnSchema, pastVisitsNote, patientMessage, screenNote, phoneNote, languageName,
  MODEL_FACT_KINDS, MULTI_TOPICS,
} from '../prompts/conversation.js';
import { DEPARTMENT_NAMES, departmentLocal, doctorNameLocal } from '../prompts/departments.js';
import { writeDraft, finaliseWriteup, checkChips } from '../writeup.js';
import { speakStream, canSpeak, warmTTS } from '../providers/tts.js';
import { warmLLM } from '../providers/llm.js';
export const warmProviders = () => {
  warmLLM();
  warmTTS();
};
import {
  wantsDebug, requireKey, wrap, isLangCode, apology, scriptProblem, languageProblem, correctLanguageLabel,
  phoneCheck, questionCount, guessProblem, asciiDigits,
} from './common.js';

const router = express.Router();
const here = path.dirname(fileURLToPath(import.meta.url));
const DOCTOR_LANGUAGE = () => process.env.DOCTOR_LANGUAGE || 'en-IN';

// Built once per process: identical bytes on every call, so the provider can cache the prefix.
let systemPrompt = null;
const getSystemPrompt = () => (systemPrompt ??= buildConversationSystem({ doctors: store.doctors() }));

// `nameLocal` is the doctor's name in the patient's script (fixed per language, from the doctor record).
export const publicDoctor = (d, language = null) =>
  d ? { id: d.id, name: d.name, nameLocal: language ? doctorNameLocal(d, language) : d.name, gender: d.gender || null, department: d.department, mode: d.mode } : null;
const STEP = { asking: 1, confirming: 2, done: 3, urgent: 3 };

// Patient sign-in (server/auth.js, built alongside); absent in older checkouts.
const auth = await import('../auth.js').catch(() => null);

// The doctor this visit goes to: chosen once per department (store.routeDoctor balances load and lets a newly
// signed-up doctor receive patients), so the name said at the end is the doctor the visit is saved for.
function sessionDoctor(s) {
  if (!s.department) return null;
  let d = s.doctorId ? store.getDoctor(s.doctorId) : null;
  if (!d || d.department !== s.department) {
    d = (store.routeDoctor ? store.routeDoctor(s.department, s.language) : null) || store.doctorForDepartment(s.department);
    s.doctorId = d?.id || null;
  }
  return d;
}

// A signed-in patient (Authorization: Bearer <patient token>) is already known: name and number are not asked,
// and earlier visits are in context from the first turn. Only before the conversation has started.
function attachPatient(s, req) {
  if (s.knownPatient || s.messages.length || !auth?.optionalPatient) return;
  const p = auth.optionalPatient(req);
  if (!p || !p.phone) return;
  s.knownPatient = p.id;
  s.patient = { name: p.nameNative || p.name || null, nameLatin: p.name || null, phone: p.phone };
  s.historyLoadedFor = p.phone;
  const past = store.visitsForPatient(p.id);
  s.messages.push({ role: 'system', content: `System note: this patient signed in on their own phone, so their name and mobile number are already known and verified${p.name ? ` (name: ${p.nameNative || p.name}${p.nameNative && p.name ? `, in Latin letters ${p.name}` : ''})` : ' (no name on record yet: ask for it once, as usual)'}; mobile ${store.formatPhone(p.phone)}. Do not ask for the number${p.name ? ' or the name' : ''}; still say both in the read-back.` });
  s.messages.push({ role: 'system', content: pastVisitsNote(p, past) });
  s.pastNote = past.length ? past.slice(0, 3).map((v) => `${v.createdAt.slice(0, 10)} ${v.department}: ${v.record?.chief_complaint || ''}`).join('; ') : null;
  console.log(`[turn] signed-in patient; ${past.length} past visit(s) in context`);
}

// The voice WebSocket cannot send headers, so its patient token comes as ?token=.
export function attachPatientFromToken(s, token) {
  if (token) attachPatient(s, { get: (h) => (/^authorization$/i.test(h) ? `Bearer ${token}` : undefined), headers: { authorization: `Bearer ${token}` }, query: {} });
}

// ---- reading the model's JSON while it streams ----
// The value of a top-level string field once it is complete, or null.
function partialField(text, key) {
  const m = text.match(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
  if (!m) return null;
  try {
    return JSON.parse(`"${m[1]}"`);
  } catch {
    return null;
  }
}
// The reply written so far (decoded), or null before it starts.
function partialString(text, key) {
  const m = text.match(new RegExp(`"${key}"\\s*:\\s*"`));
  if (!m) return null;
  let raw = text.slice(m.index + m[0].length);
  let end = -1;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '\\') i++;
    else if (raw[i] === '"') {
      end = i;
      break;
    }
  }
  if (end >= 0) raw = raw.slice(0, end);
  else raw = raw.replace(/\\(u[0-9a-fA-F]{0,3})?$/, ''); // an escape cut in half
  try {
    return { text: JSON.parse(`"${raw}"`), done: end >= 0 };
  } catch {
    return null;
  }
}
const partialStringDone = (text, key) => Boolean(partialString(text, key)?.done);

// The reply when some sentences were already spoken: those sentences stay, word for word. An asking turn adds
// its question if it was not spoken yet; other stages add the rest (a closing never ends on a question).
function finalAfterSpoken(out, speak, fix) {
  const rest = sentences(out.reply).slice(speak.rawCount).map(fix);
  let tail;
  if (speak.stage === 'asking') tail = speak.hadQuestion ? [] : rest.filter((x) => /[?？؟]/.test(x)).slice(0, 1);
  else if (speak.stage === 'done' || speak.stage === 'urgent') tail = rest.filter((x) => !/[?？؟]/.test(x));
  else tail = rest;
  return [...speak.sentences, ...tail].join(' ');
}

// Speech for streamed sentences: each sentence is synthesised as soon as it arrives (in parallel), and its
// audio is sent in sentence order. `send` receives {type:'sentence'} and {type:'audio'} messages.
export function speechQueue(send, { binary = null } = {}) {
  const items = [];
  let cur = 0;
  let firstAudioAt = null;
  const pump = () => {
    while (cur < items.length) {
      const it = items[cur];
      while (it.sent < it.chunks.length) {
        const c = it.chunks[it.sent++];
        if (firstAudioAt === null) firstAudioAt = Date.now();
        if (binary) binary(cur, c);
        else send({ type: 'audio', index: cur, audio: c.toString('base64'), mime: 'audio/mpeg' });
      }
      if (!it.done) return;
      send({ type: 'audio_end', index: cur });
      cur += 1;
    }
  };
  const say = (text, language) => {
    const index = items.length;
    const it = { chunks: [], sent: 0, done: false };
    items.push(it);
    send({ type: 'sentence', index, text, language });
    if (!canSpeak(language)) {
      it.done = true;
      pump();
      it.promise = Promise.resolve();
      return;
    }
    it.promise = speakStream(text, language, (c) => {
      it.chunks.push(c);
      pump();
    })
      .catch((err) => {
        console.warn(`[tts] sentence ${index} failed: ${err.status || ''} ${err.code || err.message}`);
        send({ type: 'audio_error', index });
      })
      .finally(() => {
        it.done = true;
        pump();
      });
  };
  // Speaks every sentence of the final reply after the first `already` ones.
  const sayRest = (reply, language, already) => {
    for (const x of sentences(reply).slice(already)) say(x, language);
  };
  return {
    say,
    sayRest,
    count: () => items.length,
    finished: () => Promise.all(items.map((i) => i.promise)),
    firstAudioMs: (start) => (firstAudioAt ? firstAudioAt - start : null),
  };
}

function logTimings(t, stage) {
  if (!t) return;
  const llm = (t.llm || []).map((a) => (a.aborted ? 'aborted' : `${a.ms}ms(ttft ${a.ttft},cached ${a.cached}/${a.prompt},${a.provider})`)).join(' + ');
  console.log(`[timing:turn] stage=${stage} settle=${t.settledMs ?? '-'} firstSentence=${t.firstSentenceMs ?? '-'} llmDone=${t.llmDoneMs ?? '-'} replyFinal=${t.replyFinalMs ?? '-'} firstAudio=${t.firstAudioMs ?? '-'} total=${t.totalMs ?? '-'} llm=[${llm}]`);
}

// POST /api/session { kiosk? } -> { sessionId }
// Needs no key: creating a session is free; the first /api/turn is what calls the model.
router.post('/session', (req, res) => {
  const s = createSession('intake', {
    kiosk: Boolean(req.body?.kiosk),
    stage: 'asking',
    language: null,
    patient: { name: null, nameLatin: null, phone: null },
    facts: [], // { kind, text, checked }: checked is false, 'pending', true or 'failed' (see checkChips)
    topicsAsked: {}, // how often each question topic was asked, for the repeat rule
    chipChecks: [], // background chip checks still running
    chipCorrections: [],
    historyLoadedFor: null,
    pastNote: null,
    failures: 0,
    department: null,
    reason: null,
    urgentReason: null,
    confirmedOnce: false,
    ended: false,
    visitId: null,
    token: null,
    draftPromise: null,
    transcript: [],
  });
  attachPatient(s, req);
  warmProviders(); // open connections now, while the patient starts speaking
  res.json({ sessionId: s.id, knownPatient: Boolean(s.knownPatient) });
});

// ---------- facts (the chips on the patient screen) ----------
const cleanFact = (t) => {
  const x = String(t || '').replace(/\s+/g, ' ').trim().replace(/[,;.।]+$/, '');
  return x.length <= 48 ? x : `${x.slice(0, 48).replace(/\s+\S*$/, '')}…`; // a chip, not a sentence
};

// The model sends only what the latest message added or corrected. New chips are appended; a chip
// replaces an existing one only when the model names it in "replaces" (a correction) or when it is
// clearly the same fact reworded (same kind, mostly the same words). Re-sent chips are ignored, so
// the list only grows or corrects itself and one slip can never erase a different fact.
const chipWords = (t) => String(t || '').toLowerCase().split(/[\s,.;]+/).filter((w) => w.length >= 3);
const sameFact = (a, b) => {
  const x = chipWords(a);
  const y = chipWords(b);
  if (!x.length || !y.length) return false;
  const shared = x.filter((w) => y.some((v) => v === w || (w.length >= 4 && v.length >= 4 && [...w].slice(0, 4).join('') === [...v].slice(0, 4).join('')))).length;
  return shared / Math.min(x.length, y.length) >= 0.6;
};
// Names are shown from the validated name, never as a clinical chip (the model sometimes files a
// corrected name under "history"); chips containing a word of the name, or a phone number, are dropped.
const nameWords = (names) => names.filter(Boolean).flatMap((n) => n.split(/\s+/)).filter((w) => w.length > 1);

// "Worse with" and "Better with" name something that changes the main problem, and "Problem" is what the
// patient has. A bare negative there
// ("उल्टी या बुखार नहीं है", no vomiting or fever) is another symptom the patient does not have, so it is
// re-filed under other_symptoms (or history, for "never had this before"). A chip that speaks of a change
// ("आराम नहीं मिला", no relief) stays where it is.
const NEGATION = /(नहीं|नही|ಇಲ್ಲ|ಿಲ್ಲ|இல்லை|வில்லை|లేదు|లేరు|ില്ല|నహీ|নেই|নাই|નથી|ਨਹੀਂ|ഇല്ല|ନାହିଁ|नाही|\bno\b|\bnot\b|\bnever\b|\bnone\b|\bnothing\b|\bwithout\b|n't\b|n’t\b)/i;
const CHANGE = /(आराम|बढ़|बढ|कम |कम$|ज़्यादा|ज्यादा|फ़र्क|फर्क|असर|ठीक|जास्त|ಕಡಿಮೆ|ಜಾಸ್ತಿ|ಹೆಚ್ಚ|ಆರಾಮ|ಪರಿಣಾಮ|ಉಪಶಮನ|குறை|அதிக|கூடு|சரியா|நிவாரண|తగ్గ|ఎక్కువ|పెరుగ|మెరుగ|ఉపశమన|কম|বাড়|আরাম|ઓછ|વધ|આરામ|ਘੱਟ|ਵੱਧ|ਆਰਾਮ|കുറ|കൂട|ആശ്വാസ|କମ|ବଢ଼|ଆରାମ|better|worse|relie|help|eas|chang|differen|affect)/i;
const BEFORE = /(पहले|ಮೊದಲು|ಹಿಂದೆ|முன்பு|முன்னாடி|ముందు|గతంలో|আগে|પહેલા|ਪਹਿਲਾਂ|മുമ്പ്|ପୂର୍ବରୁ|before|previous)/i;
export function fileKind(kind, text) {
  if ((kind === 'worse' || kind === 'better' || kind === 'problem') && NEGATION.test(text) && !CHANGE.test(text)) return BEFORE.test(text) ? 'history' : 'other_symptoms';
  return kind;
}

export function mergeFacts(current, update, names = [], language = null) {
  const facts = [...current];
  const avoid = nameWords(names);
  for (const f of update || []) {
    let text = cleanFact(f.text);
    if (/^en-/.test(language || '') && /^[a-z]/.test(text)) text = text[0].toUpperCase() + text.slice(1); // like the seed chips
    if (!text || f.kind === 'name' || f.kind === 'phone') continue;
    if (text.split(/\s+/).some((w) => avoid.includes(w)) || /\d{5}/.test(text.replace(/\s/g, ''))) continue;
    const kind = fileKind(f.kind, text);
    // "Never saw another doctor" or "first visit" is not a second opinion.
    if (kind === 'second_opinion' && (NEGATION.test(text) || /first (visit|time)|पहली बार|ಮೊದಲ ಬಾರಿ|ಮೊದಲ ಭೇಟಿ|முதல் முறை|మొదటిసారి|మొదటి సారి/i.test(text))) continue;
    if (facts.some((x) => x.text === text)) continue; // the same words already on screen, under any kind
    // A medicine that helped is "Already tried", never also "Better with": one fact, one chip.
    if (kind === 'better' && facts.some((x) => x.kind === 'tried' && sameFact(x.text, text))) continue;
    if (kind === 'tried') {
      const dup = facts.findIndex((x) => x.kind === 'better' && sameFact(x.text, text));
      if (dup >= 0) facts.splice(dup, 1);
    }
    let at = f.replaces ? facts.findIndex((x) => x.text === cleanFact(f.replaces)) : -1;
    if (at < 0) at = facts.findIndex((x) => x.kind === kind && sameFact(x.text, text));
    if (at >= 0) facts[at] = { kind, text, checked: false };
    else facts.push({ kind, text, checked: false });
  }
  return facts;
}
// What the doctor's summary is written from, besides the transcript: the chips, the name and the number.
// If the patient's last answer changed any of them, a summary prepared earlier is out of date.
const factsSig = (facts, patient = {}) => JSON.stringify([facts.map((f) => [f.kind, f.text]), patient.name || null, patient.nameLatin || null, patient.phone || null]);

// Name and phone chips come from validated session values, never straight from the model.
function withIdentity(facts, patient) {
  const out = facts.filter((f) => f.kind !== 'name' && f.kind !== 'phone').map(({ kind, text }) => ({ kind, text }));
  if (patient.name) out.push({ kind: 'name', text: patient.name });
  if (patient.phone) out.push({ kind: 'phone', text: store.formatPhone(patient.phone) });
  return out;
}

// ---------- saving ----------
// The doctor's Latin spelling starts each word with a capital ("Ramesh babu" -> "Ramesh Babu").
const titleCase = (n) => (n ? n.replace(/(^|[\s-])(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase()) : n);
const hasLatinOnly = (t) => Boolean(t) && !/[^\u0000-ɏ\s.'-]/.test(t);

function fallbackBrief(s) {
  const facts = s.facts.filter((f) => f.kind !== 'name' && f.kind !== 'phone');
  const name = s.patient.nameLatin || (hasLatinOnly(s.patient.name) ? s.patient.name : null);
  return [
    `${s.stage === 'urgent' ? 'Urgent. ' : ''}${name || 'Unnamed patient'}, spoke ${languageName(s.language || 'en-IN')}.`,
    s.urgentReason && `Reported: ${s.urgentReason}. Sent to emergency care.`,
    !s.urgentReason && facts.length && `Noted in the patient's words: ${facts.map((f) => f.text).join(', ')}.`,
    'A full summary could not be prepared; please see the transcript.',
  ]
    .filter(Boolean)
    .join(' ');
}

function saveVisit(s, w) {
  const phone = s.patient.phone;
  const nameLatin = [s.patient.nameLatin, w?.name_latin, s.patient.name].find(hasLatinOnly) || null;
  const patient = store.upsertPatient({ phone, name: nameLatin, nameNative: s.patient.name, language: s.language });
  if (w?.record?.age && !patient.age) patient.age = parseInt(w.record.age, 10) || null;
  const department = s.department || 'General Medicine';
  if (!s.department) s.department = department;
  const doctor = sessionDoctor(s);
  const visit = {
    id: store.newId('v'),
    token: s.token || store.nextToken(department),
    patientId: patient.id,
    department,
    departmentLocal: departmentLocal(department, s.language),
    doctorId: doctor?.id || null,
    doctorName: doctor?.name || null,
    mode: doctor?.mode || 'in_clinic',
    language: s.language || 'en-IN',
    urgent: s.stage === 'urgent',
    urgentReason: s.stage === 'urgent' ? w?.urgent_reason || s.urgentReason || null : null,
    secondOpinion: w ? w.record?.second_opinion === true : s.facts.some((f) => f.kind === 'second_opinion'),
    reason: s.reason,
    reasonEn: w?.reason_en || (s.stage === 'urgent' ? null : `${department} looks after this kind of problem.`),
    facts: withIdentity(w?.facts || s.facts, s.patient),
    factsEn: w?.facts_en || [],
    quotes: w?.quotes || [],
    brief: w?.brief || fallbackBrief(s),
    briefLanguage: DOCTOR_LANGUAGE(),
    record: w?.record || null,
    verification: withChipCorrections(w?.verification || { status: 'pending', corrections: [] }, s),
    transcript: s.transcript,
    kiosk: s.kiosk,
    briefPlayed: false,
    feedback: null,
    createdAt: new Date().toISOString(),
  };
  store.insert('visits', visit);
  console.log(`[visit] saved ${visit.id} ${visit.token} dept=${visit.department} urgent=${visit.urgent} check=${visit.verification.status}`);
  return visit;
}

// Chips removed or corrected by the chip check are listed with the summary's own corrections.
const withChipCorrections = (v, s) => ({ ...v, corrections: [...(v.corrections || []), ...s.chipCorrections] });

// The urgent path saves at once (the patient must not wait) and fills in the checked write-up when ready.
function applyWriteup(visit, s, w) {
  if (!w) {
    visit.verification = { status: 'failed', corrections: [] };
    store.save();
    return;
  }
  const nameLatin = [s.patient.nameLatin, w.name_latin].find(hasLatinOnly) || null;
  const patient = store.getPatient(visit.patientId);
  if (patient && nameLatin && !patient.name) {
    patient.name = nameLatin;
    patient.nameNative = s.patient.name && s.patient.name !== nameLatin ? s.patient.name : null;
  }
  Object.assign(visit, {
    brief: w.brief || visit.brief,
    urgentReason: visit.urgent ? w.urgent_reason || visit.urgentReason : null,
    reasonEn: w.reason_en || null,
    facts: withIdentity(w.facts || s.facts, s.patient),
    factsEn: w.facts_en || [],
    quotes: w.quotes || [],
    record: w.record || null,
    secondOpinion: w.record?.second_opinion === true,
    verification: withChipCorrections(w.verification, s),
  });
  store.save();
  console.log(`[visit] write-up ${w.verification.status} for ${visit.id}`);
}

// Later turns after "done" (for example a thank-you) keep the saved visit's transcript complete.
function updateVisit(s) {
  const v = store.getVisit(s.visitId);
  if (!v) return;
  if (s.stage === 'urgent') v.urgent = true;
  v.transcript = s.transcript;
  store.save();
}

// ---------- the model's turn ----------
const sentences = (t) => (String(t || '').match(/[^.!?।॥？؟]+(?:[.!?।॥？؟]+|$)/g) || []).map((x) => x.trim()).filter(Boolean);

const words = (t) => String(t || '').split(/\s+/).filter(Boolean);
// Very common words that say nothing about content, so sharing them is not repeating the patient.
const STOP = new Set(['hello', 'here', 'नमस्ते', 'नहीं', 'कोई', 'कुछ', 'बहुत', 'थोड़ा', 'अभी', 'आपको', 'मुझे', 'मेरा', 'मेरी', 'ठीक', 'बात', 'लिए', 'साथ', 'वाला', 'होता', 'रहा', 'रही',
  'the', 'and', 'not', 'you', 'your', 'have', 'has', 'that', 'this', 'with', 'for', 'but', 'are', 'was', 'any', 'just',
  'ಇಲ್ಲ', 'ಇದೆ', 'ಹೌದು', 'ಸರಿ', 'ಏನೂ', 'ಸ್ವಲ್ಪ', 'இல்லை', 'இருக்கு', 'சரி', 'கொஞ்சம்', 'లేదు', 'ఉంది', 'అవును']);
const tokens = (t) => words(String(t || '').toLowerCase().replace(/[.,!?।॥？؟"'()]/g, ' ')).filter((w) => w.length >= 3 && !STOP.has(w) && !/\d/.test(w));

// Two words match if they are equal or share their first four letters (so inflections such as
// थोड़ा / थोड़ी or tablet / tablets count as the same word).
const sameWord = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && [...a].slice(0, 4).join('') === [...b].slice(0, 4).join(''));

// Sentences before the question that repeat what the patient just said or what was just put on
// screen as chips. Saying back the name or number is intended, so those sentences never count.
// The model rarely fixes this when asked again, so the server simply drops these sentences.
function echoSentences(o, patientText, firstTurn = false) {
  if (o.stage !== 'asking' || firstTurn) return []; // the first turn's greeting and privacy line are never echoes
  const parts = sentences(o.reply);
  let qi = parts.findIndex((x) => /[?？؟]/.test(x));
  if (qi < 0) qi = parts.length - 1;
  const name = new Set(tokens(o.patient?.name).concat(tokens(o.patient?.name_latin)));
  const heardWords = [...tokens(patientText), ...(o.facts_update || []).flatMap((f) => tokens(f.text))].filter((w) => !name.has(w));
  if (!heardWords.length) return [];
  return parts.filter((x, i) => {
    if (i === qi || /\d{4}/.test(x) || [...name].some((w) => x.toLowerCase().includes(w))) return false;
    return tokens(x).filter((w) => !name.has(w) && heardWords.some((h) => sameWord(w, h))).length >= 2;
  });
}

// Spoken turns: one question about one thing, at most a few words before it (saying back a name or
// number, and the first turn's greeting and privacy line, may take a little more); a read-back that
// states the number and asks; a closing with no question.
function styleProblem(o, { firstTurn, firstConfirm, phone, wasConfirming }) {
  const long = (o.facts_update || []).find((f) => words(f.text).length > 6);
  const other = styleCore(o, { firstTurn, firstConfirm, phone, wasConfirming });
  if (other) return other;
  return long ? `the chip "${long.text}" is too long; chips are 2 to 5 word labels, one fact each` : null;
}
function styleCore(o, { firstTurn, firstConfirm, phone, wasConfirming }) {
  if (o.stage === 'urgent' && questionCount(o.reply)) return '"reply" asks a question, but in an emergency you ask nothing more: tell them to get help now, that their doctor is being told, and something calming';
  if (o.stage === 'done') {
    if (!o.reason) return '"reason" is missing; give one plain line about what this department looks after';
    if (questionCount(o.reply)) return '"reply" ends with a question, but the conversation is finished; tell them where to go and close warmly';
    if (sentences(o.reply).length > 4) return '"reply" is too long to listen to; finish in two or three short sentences';
    return null;
  }
  if (o.stage !== 'asking' && o.stage !== 'confirming') return null;
  const q = questionCount(o.reply);
  if (q > 1) return `"reply" asks ${q} questions; a spoken turn asks exactly one`;
  if (/\band\b|,/.test(o.question_about || '')) return `"question_about" is "${o.question_about}", which is more than one thing; ask about one of them now and the other later`;
  if (o.stage === 'confirming') {
    if (!q && !o.ended) return wasConfirming
      ? 'the read-back was already given; if the patient said it is right, set stage "done" and tell them where to go; only if they corrected something, read back that part and ask whether it is right'
      : 'the read-back must end by asking whether it is right';
    if (firstConfirm && phone && !asciiDigits(o.reply).replace(/\D/g, '').includes(phone)) return 'the read-back must say their mobile number (in two groups of five digits) so they can check it';
    // Many patients cannot read the list on the screen: the read-back has to be heard, not only shown.
    if (firstConfirm && words(o.reply).length < 14) return 'the read-back is too short: say aloud, in a few short sentences, their name, the main problem and the details that matter most to the doctor, then ask whether it is right';
    return null;
  }
  const parts = sentences(o.reply);
  let qi = parts.findIndex((x) => /[?？؟]/.test(x));
  if (qi < 0) qi = parts.length - 1;
  const n = words(parts.filter((_, i) => i !== qi).join(' ')).length;
  const name = o.patient?.name?.split(/\s+/)[0];
  const saysBack = /\d{5}/.test(o.reply) || (name && name.length > 1 && o.reply.includes(name));
  if (firstTurn && qi === 0 && !o.ended) return 'the first reply must also tell them, in one short sentence before the question, that what they share is private and goes only to their doctor';
  const cap = firstTurn ? 26 : saysBack ? 12 : 8;
  if (n > cap) return `"reply" says ${n} words before its question; keep it to a few words of acknowledgement for the person (or none) and do not restate what they said, because the screen already shows it`;
  return null;
}

// Patient-facing fields other than the reply. A wrong script in one of these is worth one retry; if
// the retry still has it, the field is dropped (sanitiseFields) rather than failing the whole turn.
const secondaryTexts = (o) => ({
  reason: o.reason,
  readback: (o.readback || []).join(' '),
  facts_update: (o.facts_update || []).map((f) => f.text).join(' '),
});

// The question being asked now, compared with every question already asked in this conversation.
const questionOf = (reply) => sentences(reply).find((x) => /[?？؟]/.test(x)) || null;
function repeatedQuestion(o, asked) {
  if (o.stage !== 'asking') return null;
  const q = tokens(questionOf(o.reply));
  if (q.length < 2) return null;
  const again = asked.find((prev) => {
    const p = tokens(prev);
    const shared = q.filter((w) => p.some((v) => sameWord(w, v))).length;
    return shared / Math.max(q.length, p.length) >= 0.7;
  });
  return again ? `you already asked this ("${again}"); look at what they answered and ask the next useful thing` : null;
}

// A whole sentence in English letters inside an Indian-language reply is a slip (code-mixed speech
// keeps single English words, never whole sentences), for example a stray note to itself.
function englishSentenceProblem(o) {
  if (!/^(hi|bn|kn|ml|mr|od|pa|ta|te|gu|as|ur|ne)-IN$/.test(o.language)) return null;
  const s = sentences(o.reply).find((x) => !/[^\u0000-\u024F]/.test(x) && words(x).length >= 3 && !/\d{5}/.test(x));
  return s ? `"reply" contains an English sentence ("${s}"); everything you say must be in the patient's language` : null;
}

const INDIC = /^(hi|bn|kn|ml|mr|od|pa|ta|te|gu|as|ur|ne)-IN$/;

// The name chip is patient-facing, so it is in the patient's script; the Latin form is for the doctor.
// (In an English conversation the server shows the Latin form itself, so that needs no retry.)
function nameScriptProblem(o, storedName) {
  const n = o.patient?.name?.trim();
  if (!n || n === storedName || !INDIC.test(o.language) || !hasLatinOnly(n)) return null;
  return `"patient.name" is "${n}" in Latin letters, but the patient sees it on screen in ${languageName(o.language)}: write the same name, sound for sound, in ${languageName(o.language)} script (keep the Latin spelling in "name_latin")`;
}

// Hindi verbs whose subject is "आप" mark the patient as a man or a woman ("आप बता रही हैं", "आप मिलेंगे").
// The assistant does not know the patient's gender, so such a form is worth one retry. Forms built on
// "आपको / आपका / आपने" do not depend on it and are not matched.
const HI_GENDERED = /(^|[\s,।])आप(?![कसनेक])(?!\s+(?:को|का|की|के|से|ने|सब)(?=[\s,।?]|$))\s+(?:[^\s?।,]+\s+){0,12}?[^\s?।,]*(ेंगी|ेंगे|एंगी|एंगे|एँगी|एँगे|ती हैं|ते हैं|ती हो|ते हो|रही हैं|रहे हैं|ी थीं|े थे|ई थीं|ए थे|गई हैं|गए हैं|चुकी|चुके|सकती|सकते|अकेली|अकेला)(?=[\s?।,]|$)/;
// The most common slip is a future verb in a "whatever you tell me" clause ("आप जो भी बताएँगी वह निजी है",
// seen on a first Hindi turn). The subjunctive ("आप जो भी बताएँ") means the same and has no gender, so code
// rewrites it instead of spending a retry round trip on it. Other gendered forms still get the retry.
export function neutraliseHindi(text) {
  return String(text || '')
    .replace(/(जो\s+(?:भी\s+|कुछ\s+(?:भी\s+)?)?)(\S+?)(एँगी|एँगे|एंगी|एंगे)(?=[\s,।?]|$)/g, '$1$2एँ')
    .replace(/(जो\s+(?:भी\s+|कुछ\s+(?:भी\s+)?)?)(\S+?)(ेंगी|ेंगे)(?=[\s,।?]|$)/g, '$1$2ें');
}
function genderProblem(o) {
  if (o.language !== 'hi-IN') return null;
  o.reply = neutraliseHindi(o.reply);
  const m = String(o.reply).match(HI_GENDERED);
  return m ? `"reply" says "${m[0].trim()}", a verb form that assumes the patient is a man or a woman; you do not know their gender, so rephrase it without that (a polite request such as "बताइए", or a sentence built around "आपको" or the problem itself)` : null;
}

// Name-like words in a text: a word of the name, or a near-spelling of it (an emergency reply once
// garbled "ಆರವ್" into "ಅವವ್").
function lev(a, b) {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}
const nameIn = (text, names) => {
  const ws = nameWords(names).filter((n) => [...n].length >= 3);
  if (!ws.length) return null;
  return String(text || '').split(/[\s,.!?।॥"'()]+/).find((w) => ws.some((n) => w === n || w.startsWith(n) || ([...n].length >= 4 && lev(w, n) <= 2))) || null;
};

// Topics are never asked again once answered: single-answer topics with a chip (or a saved name or
// number), and any single-answer topic already asked once (an unclear answer may be asked again as
// "clarify", at most twice per visit; the name twice and the number three times, since a patient may not
// answer the first time and the number is checked in code).
// "Open" topics are what the patient still has not told; the note lists them every turn, and a retry
// after a repeated question may only choose among them (the schema enforces it).
export function topicState(s) {
  const have = new Set(s.facts.map((f) => f.kind));
  const blocked = new Set();
  const open = [];
  for (const k of [...MODEL_FACT_KINDS, 'name', 'phone', 'age', 'clarify']) {
    const asked = s.topicsAsked[k] || 0;
    const limit = k === 'phone' ? 3 : k === 'name' || k === 'clarify' ? 2 : 1;
    if (MULTI_TOPICS.includes(k) && k !== 'clarify') {
      if (k === 'problem' && !have.has('problem')) open.push(k);
      continue;
    }
    const known = k === 'name' ? Boolean(s.patient.name) : k === 'phone' ? Boolean(s.patient.phone) : have.has(k);
    if (known || asked >= limit) blocked.add(k);
    else if (k !== 'age' && k !== 'clarify') open.push(k);
  }
  return { blocked, open };
}
// The topic a question really asks about. The model sometimes labels a "where exactly?" question as
// "problem" or "clarify"; its English question_about still says "where", so the repeat rules see it.
const TOPIC_WORDS_EN = [
  ['phone', /\b(phone|mobile|contact number)\b/i], ['name', /\bname\b/i], ['age', /\b(age|how old)\b/i],
  ['allergy', /allerg/i], ['second_opinion', /second opinion|other doctor|another doctor/i],
  ['reports', /\b(report|test|scan|x-?ray|reading)s?\b/i], ['tried', /\b(medicine|medication|tablet|remed|treatment|tried|taken|took)/i],
  ['since', /\b(when|how long|since|start|began|duration|onset)\b/i], ['where', /\b(where|location|which (part|side)|side|spread|radiat)/i],
  ['severity', /\b(how bad|severe|severity|scale|intensity|how strong|how much pain)\b/i],
  ['worse', /\b(worse|aggravat|trigger)/i], ['better', /\b(better|relie|eas(e|es|ing))\b/i],
];
export function effectiveTopic(topic, about) {
  if (topic && !MULTI_TOPICS.includes(topic)) return topic;
  const hit = TOPIC_WORDS_EN.find(([, re]) => re.test(about || ''));
  return hit ? hit[0] : topic;
}
// A single-answer topic asked on the previous turn and answered is never asked again on the next one, even
// as "clarify" (a run once asked "where" two turns running).
function askedLastTurn(s, topic) {
  return Boolean(topic) && !MULTI_TOPICS.includes(topic) && s.lastTopic === topic && s.lastAnswered;
}

const retryTopics = (open) => [...new Set([...open, 'problem', 'other_symptoms', 'history', 'safety', 'readback', 'none'])];

// True when Gynaecology was chosen for a complaint (stated in English in department_why) that is not a
// women's health concern: a man with lower abdominal pain was sent there in testing, even after a retry.
const gynaecologyWithoutCause = (o) =>
  o.department === 'Gynaecology' && o.stage !== 'asking' && hasLatinOnly(o.department_why || 'x') &&
  !/period|menstru|pregnan|discharge|vagin|breast|fertil|menopaus|uter|ovar|pelvi|women|gyn/i.test(o.department_why || '');

const turnValidator = ({ sess, heard, confidence, said, sessionLanguage, firstTurn, firstConfirm, phone, department, asked = [], topics, event, names, seenNames = [] }) => (o) => {
  if (o?.patient?.name) seenNames.push(o.patient.name, o.patient.name_latin); // remembered across the retry
  if (!o || typeof o.reply !== 'string' || !o.reply.trim()) return '"reply" was empty';
  o.language = correctLanguageLabel(o.reply, o.language, sessionLanguage, heard);
  if (!['asking', 'confirming', 'done', 'urgent'].includes(o.stage)) return '"stage" was not one of the allowed values';
  // The voice can only read the reply in its own script: that one is a hard requirement.
  const replyScript = scriptProblem({ reply: o.reply }, o.language);
  if (replyScript) return replyScript;
  if (o.stage === 'urgent') {
    const g = guessProblem({ urgent_reason: o.urgent_reason });
    if (g) return g;
  }
  // Everything else is soft: one retry that is told every problem at once, then accepted (and tidied in code).
  const soft = [];
  let schema = null;
  const add = (x) => x && soft.push(x);
  add(englishSentenceProblem(o));
  add(scriptProblem(secondaryTexts(o), o.language));
  add(languageProblem(o.language, heard, confidence, said));
  // Gynaecology is for a woman's own health concern. The reason is in English, so this works in any language.
  if (gynaecologyWithoutCause(o)) {
    add(`Gynaecology is only for a woman's own health concern (periods, pregnancy, discharge and the like), and "${o.department_why || 'the complaint'}" is not one; choose the department for this complaint (for abdominal pain, Gastroenterology or General Medicine)`);
  }
  if (o.stage === 'done' && department && o.department && o.department !== department) {
    add(`you chose ${department} at the read-back and the patient confirmed it; keep "department" as ${department}`);
  }
  add(latinChipProblem(o));
  add(nameScriptProblem(o, names[0]));
  const style = styleProblem(o, { firstTurn, firstConfirm, phone, wasConfirming: !firstConfirm });
  // Problems code fixes by itself (tidyReply) are mentioned only when a retry happens anyway.
  const minor = style && (/^the chip/.test(style) || /questions; a spoken turn asks exactly one/.test(style) || /conversation is finished/.test(style) || (/words before its question/.test(style) && Number(style.match(/says (\d+) words/)?.[1]) <= 24));
  if (!minor) add(style);
  add(genderProblem(o));
  if (o.stage === 'urgent') {
    const n = nameIn(o.reply, [o.patient?.name, o.patient?.name_latin, ...names]);
    if (n) add(`the emergency reply uses the name "${n}"; leave every name out of an emergency reply ("your child", "you")`);
  }
  if (o.stage === 'asking' && !event) {
    const eff = effectiveTopic(o.topic, o.question_about);
    const known = topics.blocked.has(o.topic) || (eff !== o.topic && topics.blocked.has(eff) && o.topic !== 'clarify') || askedLastTurn(sess, eff);
    // The same wording again is a repeat unless its topic is still unanswered (asking again for a number
    // that never came is fine).
    const again = said && !topics.open.includes(o.topic) ? repeatedQuestion(o, asked) : null;
    if (known || again) {
      const open = topics.open.length ? `still open: ${topics.open.join(', ')}` : 'nothing important is still open, so read back if you have the name and number';
      add(`${known ? `"${eff}" is already known (see the system note) or was already asked` : again}; the patient must not be asked again. Choose the next question from what is ${open}`);
      schema = turnSchema(retryTopics(topics.open));
    }
  }
  if (soft.length && minor) soft.push(style); // fix it too while retrying anyway
  return soft.length ? { soft: soft.join('; also, '), schema } : true;
};

// In an Indian-language conversation a chip may keep English words ("BP tablet"), but a whole English
// phrase means the model slipped out of the patient's language.
function latinChipProblem(o) {
  if (o.language === 'en-IN' || !/^(hi|bn|kn|ml|mr|od|pa|ta|te|gu|as|ur|ne)-IN$/.test(o.language)) return null;
  const chip = (o.facts_update || []).find((f) => !/[^\u0000-\u024F]/.test(f.text) && words(f.text).length >= 3);
  return chip ? `the chip "${chip.text}" is in English; write chips in the patient's language` : null;
}

// After an accepted retry: drop any secondary field still in the wrong script.
function sanitiseFields(o) {
  for (const [field, text] of Object.entries(secondaryTexts(o))) {
    if (!text || !scriptProblem({ [field]: text }, o.language)) continue;
    console.warn(`[turn] dropped "${field}" written in the wrong script`);
    if (field === 'facts_update') o.facts_update = o.facts_update.filter((f) => !scriptProblem({ x: f.text }, o.language));
    else o[field] = null;
  }
}

// The validated number is the only one the assistant may say, and always in the same 5 + 5 grouping:
// a different number in the reply or read-back (a misremembered digit) or the right digits grouped
// oddly ("9740 011223", which looks wrong on screen) are replaced by the saved number.
function repairPhone(text, phone) {
  if (!text || !phone) return text;
  const right = store.formatPhone(phone);
  return text.replace(/\d[\d -]{8,}\d/g, (m) => {
    const d = m.replace(/\D/g, '');
    if (d.length < 8 || d.length > 12 || m.trim() === right) return m; // 8-12 digits: a copy of the number, never a date or reading
    if (d !== phone) console.warn('[turn] reply had a different mobile number than the validated one; corrected');
    return right;
  });
}

// Digits the patient actually said, so a phone number the model reports can be checked against them.
const saidDigits = (s) => s.transcript.filter((t) => t.role === 'patient').map((t) => asciiDigits(t.text).replace(/\D/g, ''));

// ---------- tidying an accepted reply (code, no extra model call) ----------
// An asking turn is at most one short sentence before its question (two on the first turn: the greeting
// and the privacy line). Sentences that say back a name or number heard on an EARLIER turn are dropped
// (they were said back already: "I have noted your number" two turns running); if there are still too
// many, the one that says back a name or number heard on this turn is kept, otherwise the one nearest
// the question.
const phoneDigitsIn = (x) => asciiDigits(x).replace(/\D/g, '');
export function tidyReply(out, { firstTurn, oldName, newName, oldPhone, newPhone }) {
  if (out.stage === 'done' && questionCount(out.reply)) {
    const kept = sentences(out.reply).filter((x) => !/[?？؟]/.test(x));
    if (kept.length) out.reply = kept.join(' ');
    return;
  }
  // A read-back ends with one question, whether it is right; an extra question before it goes.
  if (out.stage === 'confirming' && questionCount(out.reply) > 1) {
    const ps = sentences(out.reply);
    const last = ps.map((x) => /[?？؟]/.test(x)).lastIndexOf(true);
    out.reply = ps.filter((x, i) => i === last || !/[?？؟]/.test(x)).join(' ');
    console.log('[turn] read-back kept only its closing question');
    return;
  }
  if (out.stage !== 'asking') return;
  let parts = sentences(out.reply);
  const qi = parts.findIndex((x) => /[?？؟]/.test(x));
  // One question per turn: if the retry still asked two, the first is the one its topic names.
  if (qi >= 0 && questionCount(out.reply) > 1) {
    parts = parts.filter((x, i) => i <= qi || !/[?？؟]/.test(x));
    console.log('[turn] kept only the first question');
    out.reply = parts.join(' ');
  }
  if (qi < 1) return;
  const has = (x, name, phone) => (phone && phoneDigitsIn(x).includes(phone)) || Boolean(name && nameIn(x, [name]));
  let before = parts.slice(0, qi).filter((x) => !has(x, oldName, oldPhone) || has(x, newName, newPhone));
  const allowed = firstTurn ? 2 : 1;
  if (before.length > allowed) {
    const sayBack = before.find((x) => has(x, newName, newPhone));
    before = firstTurn ? [before[0], before.at(-1)] : [sayBack || before.at(-1)];
  }
  const tidy = [...before, ...parts.slice(qi)].join(' ');
  if (tidy !== parts.join(' ')) {
    console.log(`[turn] trimmed the reply to ${before.length} sentence(s) before the question`);
    out.reply = tidy;
  }
}

// An emergency reply never uses a name (a garbled name once replaced a child's name). If the retry
// still had one, the sentence with it is dropped, as long as something remains.
function dropNames(out, names) {
  if (out.stage !== 'urgent' || !nameIn(out.reply, names)) return;
  const kept = sentences(out.reply).filter((x) => !nameIn(x, names));
  if (kept.length) {
    console.warn('[turn] removed a name from the emergency reply');
    out.reply = kept.join(' ');
  }
}

// ---------- checking the patient-language chips ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const writeupCtx = (s) => ({ departmentName: s.department, pastNote: s.pastNote, briefName: briefName(s) });

// The name the doctor sees in the queue: the stored record's name for a returning patient, otherwise the
// Latin form of the name given now. The brief uses exactly this.
function briefName(s) {
  const existing = s.patient.phone ? store.findPatientByPhone(s.patient.phone) : null;
  return existing?.name || s.patient.nameLatin || (hasLatinOnly(s.patient.name) ? s.patient.name : null);
}

// How much of a chip the patient's own words support (0 to 1): the share of its content words found in
// a clause the patient said, where a negative chip ("no fever") needs a negative clause and a positive chip
// a positive one. An unsaid "took no medicine" scores low; a reworded true chip scores high.
const CLAUSES = /[,.;!?।॥]|\s(?:और|लेकिन|पर|मगर|ಆದರೆ|ಮತ್ತು|ஆனா|ஆனால்|மற்றும்|కానీ|మరియు|and|but)\s/;
export function chipSupport(chipText, transcript) {
  const toks = tokens(chipText);
  if (!toks.length) return 0;
  const neg = NEGATION.test(chipText);
  const clauses = transcript.filter((t) => t.role === 'patient').flatMap((t) => t.text.split(CLAUSES)).map((c) => ({ toks: tokens(c), neg: NEGATION.test(c) }));
  const ok = toks.filter((w) => clauses.some((c) => c.neg === neg && c.toks.some((v) => sameWord(w, v)))).length;
  return ok / toks.length;
}

// Starts a check of every chip not yet checked (non-blocking). Chips the checker finds unsupported are
// dropped, or corrected when it gives a fix in the patient's script; a chip replaced meanwhile is left alone.
function startChipCheck(s, { lookForMissing = false } = {}) {
  const chips = s.facts.filter((f) => !f.checked);
  if (!chips.length && !lookForMissing) return;
  for (const c of chips) c.checked = 'pending';
  const shown = s.facts.filter((f) => f.checked === true || f.checked === 'failed');
  const p = checkChips(s, writeupCtx(s), chips, shown)
    .then(({ results, missing }) => {
      // A single-answer topic the patient already answered but that has no chip looks unanswered and gets
      // asked again ("since when?" after "for five days"). The check names such facts; one chip per missing
      // kind is added, only when the patient's own words support it (more detail on a topic that already has
      // a chip is not added: it only duplicated chips in testing).
      if (!s.visitId) {
        const seen = new Set();
        const add = (missing || []).filter((m) => {
          if (!m.text || MULTI_TOPICS.includes(m.kind) || seen.has(m.kind) || s.facts.some((f) => f.kind === m.kind)) return false;
          if (chipSupport(m.text, s.transcript) < 0.5 || scriptProblem({ x: m.text }, s.language)) return false;
          seen.add(m.kind);
          return true;
        });
        if (add.length) {
          const names = [s.patient.name, s.patient.nameLatin];
          s.facts = mergeFacts(s.facts, add.map((m) => ({ ...m, replaces: null })), names, s.language).map((f) => (f.checked === false && add.some((m) => cleanFact(m.text) === f.text) ? { ...f, checked: true } : f));
          console.log(`[chips] added missing: ${add.map((m) => `${m.kind}=${m.text}`).join(' | ')}`);
        }
      }
      for (const { chip, verdict, kind, fix } of results) {
        chip.checked = true;
        const at = s.facts.indexOf(chip);
        if (at < 0) continue;
        if (kind !== chip.kind && MODEL_FACT_KINDS.includes(kind)) {
          console.log(`[chips] re-filed "${chip.text}": ${chip.kind} -> ${kind}`);
          chip.kind = kind;
          // Re-filed onto a chip that is already there: keep one.
          if (s.facts.some((f) => f !== chip && f.kind === kind && f.text === chip.text)) {
            s.facts.splice(s.facts.indexOf(chip), 1);
            continue;
          }
        }
        if (verdict !== 'not_said' && verdict !== 'contradicts') continue;
        // Deleting a true chip is the costlier mistake (the patient sees their words vanish), so a removal
        // needs a second signal: the chip's words must also be missing from what the patient said.
        // In an emergency nothing is removed: the patient was told to get help, and a wrongly removed chip
        // about the emergency itself (a self-harm disclosure once) would hide it from the doctor.
        if (s.stage === 'urgent') {
          console.log(`[chips] kept "${chip.text}" on an urgent visit (checker said ${verdict})`);
          continue;
        }
        const text = verdict === 'contradicts' && words(fix).length <= 6 ? cleanFact(fix) : '';
        const support = chipSupport(chip.text, s.transcript);
        if (!(text && text !== chip.text) && support >= 0.5) {
          console.log(`[chips] kept "${chip.text}": checker said ${verdict}, but the patient's own words support it (${support.toFixed(2)})`);
          continue;
        }
        if (text && text !== chip.text && !scriptProblem({ reply: text }, s.language)) {
          s.facts[at] = { kind: chip.kind, text, checked: true };
          s.chipCorrections.push(`${verdict} (patient chip): "${chip.text}" -> "${text}"`);
        } else {
          s.facts.splice(at, 1);
          (s.droppedChips ||= []).push(chip.text);
          s.chipCorrections.push(`${verdict} (patient chip): "${chip.text}" -> (removed)`);
        }
        console.log(`[chips] ${verdict}: "${chip.text}" ${text && text !== chip.text ? `-> "${text}"` : 'removed'}`);
      }
    })
    .catch((err) => {
      for (const c of chips) if (c.checked === 'pending') c.checked = 'failed';
      console.warn('[chips] check failed; chips kept as shown:', err.message);
    })
    .finally(() => {
      s.chipChecks = s.chipChecks.filter((x) => x !== p);
    });
  s.chipChecks.push(p);
}

// Checks any unchecked chips and waits for every running check (at most `maxWait` ms, if given).
async function settleChips(s, maxWait = 0) {
  startChipCheck(s);
  const all = Promise.all(s.chipChecks);
  await (maxWait ? Promise.race([all, sleep(maxWait)]) : all);
}

// One intake turn. Used by POST /api/turn (JSON), POST /api/turn/stream (reply audio streamed) and the
// voice WebSocket. `hooks.onSentence(text, language)` is called for each sentence of the reply that is final
// and safe to speak, as soon as the model has written it (before the rest of its output); `timings` collects
// per-stage milliseconds.
export async function runTurn(s, body, hooks = {}) {
  const { text = '', confidence = null } = body || {};
  let { event = null } = body || {};
  // A language the patient picked on screen wins over what the recogniser heard; null means "auto".
  if (body && 'preferredLanguage' in body) s.preferredLanguage = isLangCode(body.preferredLanguage) ? body.preferredLanguage : null;
  const chosen = s.preferredLanguage || null;
  if (chosen) s.language = chosen;
  const language = chosen || body?.language || null;
  const timings = (hooks.timings ||= { start: Date.now() });
  const mark = (k) => (timings[k] = Date.now() - timings.start);
  const said = typeof text === 'string' ? text.trim() : '';
  if (!said) event = event === 'unclear' ? 'unclear' : 'silence';
  else event = null;
  s.failures = event ? s.failures + 1 : 0;
  s.lastAnswered = Boolean(said); // the patient answered the previous question (used by the repeat rule)

  // The previous turn's chip check normally finished while the patient was listening and answering;
  // never hold this turn up for long if it has not.
  if (s.chipChecks.length) await settleChips(s, 1500);
  mark('settledMs');

  const heard = isLangCode(language) ? language : null;
  const firstTurn = !s.messages.some((m) => m.role === 'assistant');
  console.log(`[turn:heard] recogniser=${body?.language || '-'} confidence=${typeof confidence === 'number' ? confidence.toFixed(2) : '-'} words=${said ? said.split(/\s+/).length : 0} chosen=${chosen || 'auto'} session=${s.language || '-'} first=${firstTurn}`);
  const factsAtStart = factsSig(s.facts, s.patient);
  const phone = said ? phoneCheck(said, store.normalisePhone, store.formatPhone) : null;
  const userMsg = [patientMessage({ text: said, language: heard, confidence, event }), phoneNote(phone)].filter(Boolean).join('\n');
  s.messages.push({ role: 'user', content: userMsg });
  if (said) s.transcript.push({ role: 'patient', text: said, language: heard, at: new Date().toISOString() });

  // The patient is answering the read-back: most answers are "yes", so the doctor's summary (the draft
  // written during the read-back, checked against the transcript) is finished in parallel with this turn's
  // reply instead of after it. If the answer turns out to be a correction or adds a fact, it is discarded.
  const early = s.stage === 'confirming' && said && !s.visitId && s.draftPromise ? finaliseWriteup(s, writeupCtx(s), { early: true }).catch(() => null) : null;

  const base = () => {
    const lang = s.language || heard || 'en-IN';
    const doctor = s.department ? sessionDoctor(s) : null;
    return {
      language: lang,
      stage: s.stage,
      step: STEP[s.stage],
      department: s.department,
      departmentLocal: s.department ? departmentLocal(s.department, lang) : null,
      reason: s.reason,
      doctor: publicDoctor(doctor, lang),
      visitId: s.visitId,
      token: s.token,
      facts: withIdentity(s.facts, s.patient),
      fallback: s.failures >= 2,
    };
  };

  // The newest message carries a note of what is known and still open (and the phone check). It is not
  // kept in the history, so earlier turns stay byte-identical for the provider's prompt cache.
  // A confidently recognised full sentence tells us the language to answer in (one-word answers are
  // often mis-detected, so they never switch the language).
  const sure = Boolean(chosen) || (heard && (typeof confidence === 'number' ? confidence : 0.9) >= 0.8 && words(said).length >= 3);
  const topics = topicState(s);
  const closingLang = (sure ? heard : null) || s.language || heard || 'en-IN';
  const closing = s.stage === 'confirming' && s.department
    ? { department: s.department, departmentLocal: departmentLocal(s.department, closingLang), doctorLocal: doctorNameLocal(sessionDoctor(s), closingLang), mode: sessionDoctor(s)?.mode, gender: sessionDoctor(s)?.gender }
    : null;
  const askedCount = Object.entries(s.topicsAsked).filter(([k]) => k !== 'name' && k !== 'phone').reduce((n, [, v]) => n + v, 0);
  const askedTopics = Object.keys(s.topicsAsked).filter((k) => !MULTI_TOPICS.includes(k) && topics.blocked.has(k) && !s.facts.some((f) => f.kind === k) && !(k === 'name' && s.patient.name) && !(k === 'phone' && s.patient.phone));
  const note = screenNote({ facts: s.facts, stage: s.stage, patient: s.patient, closing, spokeIn: sure ? heard : null, open: topics.open, asked: askedCount, askedTopics });
  const chosenNote = chosen ? `\nThe patient has chosen ${languageName(chosen)} on the screen. Say everything in ${languageName(chosen)} (reply, chips, read-back), even if their own words are in another language, and set "language" to ${chosen}.` : '';
  const messages = [{ role: 'system', content: getSystemPrompt() }, ...s.messages.slice(0, -1), { role: 'user', content: `${userMsg}\n${note}${chosenNote}` }];
  const knownNames = [s.patient.name, s.patient.nameLatin];
  const seenNames = []; // names the model reported on either attempt, for the no-names-in-emergencies rule

  // ---- speaking early: sentences of the reply go to speech while the model is still writing ----
  // A sentence is spoken early only if it passes every check that can be made on it alone (script and
  // language, Hindi gender forms after the code fix, no name in an emergency, not a repeated question, not an
  // echo of the patient, at most the allowed acknowledgement before the question). Once anything has been
  // spoken, the turn is never retried: remaining style problems are fixed in code instead.
  const expectLang = (sure ? heard : null) || s.language || heard || 'en-IN';
  const sayPhone = s.patient.phone || (phone?.valid ? phone.digits : null);
  const fixSentence = (x) => repairPhone(neutraliseHindi(x), sayPhone);
  const speak = { sentences: [], rawCount: 0, blocked: false, stage: null, hadQuestion: false, acks: 0, attempt: 0 };
  const canSpeakEarly = Boolean(hooks.onSentence) && !event;
  const speakable = (x, stage) => {
    const lang = correctLanguageLabel(x, expectLang, s.language, heard);
    if (scriptProblem({ reply: x }, lang) || englishSentenceProblem({ reply: x, language: lang })) return null;
    if (sure && languageProblem(lang, heard, confidence, said)) return null;
    if (lang === 'hi-IN' && HI_GENDERED.test(x)) return null;
    const q = /[?？؟]/.test(x);
    if (stage === 'urgent' && (q || nameIn(x, [...knownNames, ...seenNames]))) return null;
    if (stage === 'done' && q) return null;
    if (stage === 'asking') {
      if (speak.hadQuestion) return null;
      if (q && repeatedQuestion({ stage, reply: x }, s.asked || [])) return null;
      if (!q) {
        if (speak.acks >= (firstTurn ? 2 : 1)) return null;
        if (!firstTurn && echoSentences({ stage, reply: `${x} ?`, patient: {} }, said, false).length) return null;
      }
    }
    return lang;
  };
  const onText = (textSoFar, attempt) => {
    if (!canSpeakEarly || speak.blocked) return;
    if (speak.sentences.length && attempt !== speak.attempt) return; // never mix two attempts
    const stage = partialField(textSoFar, 'stage');
    if (!stage) return;
    const reply = partialString(textSoFar, 'reply');
    if (reply === null) return;
    const done = partialStringDone(textSoFar, 'reply');
    const parts = sentences(reply.text);
    const complete = done ? parts : parts.slice(0, -1); // the last piece may still be growing
    while (speak.rawCount < complete.length && !speak.blocked) {
      const raw = complete[speak.rawCount];
      const x = fixSentence(raw);
      const lang = speakable(x, stage);
      if (!lang) {
        speak.blocked = true;
        break;
      }
      speak.rawCount += 1;
      speak.attempt = attempt;
      speak.stage = stage;
      if (/[?？؟]/.test(x)) speak.hadQuestion = true;
      else speak.acks += 1;
      speak.sentences.push(x);
      if (speak.sentences.length === 1) mark('firstSentenceMs');
      hooks.onSentence(x, lang);
    }
  };
  // Decisions written before the reply can be checked before a word of it exists: a topic already known or
  // just asked stops the attempt at once (no wasted reply, no retry after a full output).
  const earlyCheck = (textSoFar) => {
    if (event || partialField(textSoFar, 'stage') !== 'asking') return null;
    const topic = partialField(textSoFar, 'topic');
    const about = partialField(textSoFar, 'question_about');
    if (!topic || about === null) return null;
    const eff = effectiveTopic(topic, about);
    // Kinds noted from this very message (facts_update is complete once "topic" is written).
    const before = textSoFar.slice(0, textSoFar.search(/"topic"\s*:/));
    const justSaid = [...before.matchAll(/"kind"\s*:\s*"(\w+)"/g)].map((m) => m[1]);
    const answeredNow = !MULTI_TOPICS.includes(eff) && justSaid.includes(eff);
    const known = topics.blocked.has(topic) || (eff !== topic && topics.blocked.has(eff) && topic !== 'clarify') || askedLastTurn(s, eff) || answeredNow;
    if (!known) return null;
    const open = topics.open.length ? `still open: ${topics.open.join(', ')}` : 'nothing important is still open, so read back if you have the name and number';
    return { soft: `"${eff}" is already known (see the system note) or was just asked; the patient must not be asked again. Choose the next question from what is ${open}`, schema: turnSchema(retryTopics(topics.open)) };
  };
  const validate = turnValidator({
    sess: s, heard, confidence, said, sessionLanguage: s.language, firstTurn, firstConfirm: s.stage === 'asking',
    phone: s.patient.phone || (phone?.valid ? phone.digits : null), department: s.stage === 'confirming' ? s.department : null,
    asked: s.asked || [], topics, event, names: knownNames, seenNames,
  });
  const stats = { attempts: [] };
  timings.llm = stats.attempts;

  let out;
  try {
    ({ data: out } = await chatJSON({
      messages,
      schema: TURN_SCHEMA,
      schemaName: 'intake_turn',
      label: 'turn',
      maxTokens: 700, // normal turns use 100-300; a runaway output fails fast and is retried
      temperature: 0.5,
      timeoutMs: 15000,
      onText,
      earlyCheck,
      stats,
      // Once a sentence has been spoken a retry would contradict it, so every problem is then accepted and fixed in code.
      isValid: (o) => {
        const v = validate(o);
        if (v !== true && speak.sentences.length && !(typeof v === 'string' && v.startsWith('"reply" was empty'))) {
          if (typeof v === 'object') console.warn(`[turn] spoken already; not retrying for: ${v.soft}`);
          return typeof v === 'object' ? true : v;
        }
        return v;
      },
    }));
    mark('llmDoneMs');
    sanitiseFields(out);
    if (speak.sentences.length) {
      out.reply = finalAfterSpoken(out, speak, fixSentence);
    } else {
      const echo = echoSentences(out, said, firstTurn);
      if (echo.length) {
        const kept = sentences(out.reply).filter((x) => !echo.includes(x)).join(' ');
        if (kept.trim()) {
          console.log(`[turn] dropped ${echo.length} sentence(s) repeating the patient: ${echo.join(' / ')}`);
          out.reply = kept;
        }
      }
      out.reply = fixSentence(out.reply);
    }
  } catch (err) {
    mark('llmDoneMs');
    if (speak.sentences.length) {
      // The model failed after part of the reply was spoken: keep what was said.
      out = null;
      const b = base();
      return { ...b, reply: speak.sentences.join(' '), aiError: true, timings };
    }
    const b = base();
    return { ...b, reply: apology(b.language), aiError: true, timings };
  }
  // ---- merge the model's view into session state ----
  s.language = chosen || (isLangCode(out.language) ? out.language : s.language || heard || 'en-IN');
  let stage = out.stage;
  // Nothing is final until the patient has heard a read-back and confirmed it.
  if (stage === 'done' && !s.confirmedOnce && s.stage !== 'confirming') {
    console.warn('[turn] model jumped to done without a read-back; holding at confirming');
    stage = 'confirming';
  }
  if (s.stage === 'urgent') stage = 'urgent'; // an urgent case stays urgent
  if (s.stage === 'done' && stage !== 'urgent') stage = 'done'; // and a finished one stays finished
  if (out.ended && (stage === 'asking' || stage === 'confirming')) stage = s.stage; // stopping is not progress
  if (stage === 'confirming') s.confirmedOnce = true;
  s.stage = stage;

  const oldName = s.patient.name;
  const oldPhone = s.patient.phone;
  let name = out.patient?.name?.trim();
  const latin = out.patient?.name_latin?.trim();
  const factsBefore = factsSig(s.facts, s.patient);
  if (!s.visitId && !event) s.facts = mergeFacts(s.facts, out.facts_update, [name, s.patient.name, latin], s.language); // silence is not a fact
  // The Latin spelling is fixed when the name is first heard or corrected, so it cannot drift from turn
  // to turn (Puja / Pooja), and it must really be in Latin letters. Writing a Latin-heard name in the
  // patient's script is not a new name: the Latin spelling stays.
  if (name && /^en-/.test(s.language) && !hasLatinOnly(name) && hasLatinOnly(latin)) name = latin; // English screen: Latin name
  if (name && name !== s.patient.name) {
    const scriptOnly = hasLatinOnly(s.patient.name) && !hasLatinOnly(name) && s.patient.nameLatin && hasLatinOnly(latin) && lev(latin.toLowerCase(), s.patient.nameLatin.toLowerCase()) <= 2;
    s.patient.name = name;
    if (!scriptOnly) s.patient.nameLatin = titleCase(hasLatinOnly(name) ? name : hasLatinOnly(latin) ? latin : null);
  } else if (name && !s.patient.nameLatin && hasLatinOnly(latin)) {
    s.patient.nameLatin = titleCase(latin);
  }
  // A phone number is accepted only if it is a valid 10-digit mobile AND the patient actually said those digits.
  const reported = store.normalisePhone(out.patient?.phone);
  const newPhone = phone?.valid ? phone.digits : reported && saidDigits(s).some((d) => d.includes(reported)) ? reported : null;
  if (newPhone && !(phone && !phone.valid)) s.patient.phone = newPhone;
  if (!speak.sentences.length) tidyReply(out, {
    firstTurn,
    oldName: oldName && oldName === s.patient.name ? oldName : null,
    newName: s.patient.name !== oldName ? s.patient.name : null,
    oldPhone: oldPhone && oldPhone === s.patient.phone ? oldPhone : null,
    newPhone: s.patient.phone !== oldPhone ? s.patient.phone : null,
  });
  if (!speak.sentences.length) dropNames(out, [name, latin, ...knownNames, ...seenNames]);
  out.reply = repairPhone(out.reply, s.patient.phone);
  if (Array.isArray(out.readback)) out.readback = out.readback.map((x) => repairPhone(String(x), s.patient.phone));
  mark('replyFinalMs');
  // The rest of the reply can be spoken now, before the read-back draft or the visit is saved.
  hooks.onReply?.(out.reply, isLangCode(out.language) ? out.language : s.language, speak.sentences.length);

  // The UI shows department/reason as soon as they are set, so only accept them once the history is complete.
  // The department's patient-facing name is fixed per language (prompts/departments.js), never generated.
  // Still Gynaecology without a women's health concern after the retry: fall back to General Medicine, the
  // department for anything that does not clearly fit (this happens at the read-back, before it is spoken).
  if (gynaecologyWithoutCause(out) && s.department !== 'Gynaecology') {
    console.warn(`[turn] Gynaecology chosen for "${out.department_why}"; using General Medicine`);
    out.department = 'General Medicine';
  }
  if (stage !== 'asking' && DEPARTMENT_NAMES.includes(out.department)) s.department = out.department;
  if ((stage === 'done' || stage === 'urgent') && out.reason) s.reason = out.reason.trim();
  if (stage === 'urgent' && out.urgent_reason) s.urgentReason = out.urgent_reason.trim();
  if (stage === 'urgent' && !s.department) s.department = 'General Medicine';
  if (out.ended && (stage === 'asking' || stage === 'confirming')) s.ended = true;

  const asked = questionOf(out.reply);
  if (asked && stage === 'asking') (s.asked ||= []).push(asked);
  const eff = effectiveTopic(out.topic, out.question_about);
  if (stage === 'asking' && !event && out.topic) {
    s.topicsAsked[out.topic] = (s.topicsAsked[out.topic] || 0) + 1;
    if (eff && eff !== out.topic) s.topicsAsked[eff] = (s.topicsAsked[eff] || 0) + 1;
  }
  if (!event) s.lastTopic = stage === 'asking' ? eff : null;

  // Keep earlier assistant turns short in context: what was noted, what was said, and the stage.
  s.messages.push({ role: 'assistant', content: JSON.stringify({ facts_update: out.facts_update, reply: out.reply, language: s.language, stage }) });
  s.transcript.push({ role: 'assistant', text: out.reply, language: s.language, at: new Date().toISOString() });

  // Phone number just learned: look up the patient and feed their past visits into later turns.
  if (s.patient.phone && s.historyLoadedFor !== s.patient.phone) {
    s.historyLoadedFor = s.patient.phone;
    const existing = store.findPatientByPhone(s.patient.phone);
    const past = existing ? store.visitsForPatient(existing.id) : [];
    s.messages.push({ role: 'system', content: pastVisitsNote(existing || {}, past) });
    s.pastNote = past.length ? past.slice(0, 3).map((v) => `${v.createdAt.slice(0, 10)} ${v.department}: ${v.record?.chief_complaint || ''}`).join('; ') : null;
    if (existing) console.log(`[turn] returning patient found; ${past.length} past visit(s) added to context`);
  }

  // The read-back has been spoken: start the doctor's write-up now, while the patient listens and answers.
  // The chips are settled first, so the read-back checklist never shows one the patient did not say.
  if (stage === 'confirming') {
    s.draftTurns = s.transcript.length;
    s.draftPromise = writeDraft(s, writeupCtx(s));
    const droppedBefore = (s.droppedChips || []).length;
    await settleChips(s, 4000);
    const dropped = (s.droppedChips || []).slice(droppedBefore);
    if (dropped.length && Array.isArray(out.readback)) out.readback = out.readback.filter((x) => !dropped.some((d) => sameFact(x, d)));
  }

  if (stage === 'done' && !s.visitId) {
    s.token = store.nextToken(s.department || 'General Medicine');
    // The read-back draft, checked against the transcript (~0.6 s), alongside the check of any chip the
    // final answer added: both finish before the visit is saved.
    const reuse = early && factsSig(s.facts, s.patient) === factsAtStart;
    const [w] = await Promise.all([reuse ? early.then((x) => x || finaliseWriteup(s, writeupCtx(s))) : finaliseWriteup(s, writeupCtx(s)), settleChips(s, 4000)]);
    const visit = saveVisit(s, w);
    s.visitId = visit.id;
    // "Yes, and I also have BP": the final answer added a fact the draft could not contain. Rewrite and
    // re-check in the background; the visit is updated a couple of seconds later.
    if (factsSig(s.facts, s.patient) !== factsBefore) {
      s.draftPromise = null;
      finaliseWriteup(s, writeupCtx(s))
        .then((w2) => w2 && applyWriteup(visit, s, w2))
        .catch((err) => console.warn('[writeup] refresh failed:', err.message));
    }
  } else if (stage === 'urgent' && !s.visitId) {
    s.token = store.nextToken(s.department);
    const visit = saveVisit(s, null);
    s.visitId = visit.id;
    Promise.all([finaliseWriteup(s, writeupCtx(s)), settleChips(s)])
      .then(([w]) => applyWriteup(visit, s, w))
      .catch((err) => console.warn('[writeup] urgent write-up failed:', err.message));
  } else if (s.visitId) updateVisit(s);
  else if (stage === 'asking') startChipCheck(s, { lookForMissing: Boolean(said) }); // in the background, while the reply is spoken

  const response = { ...base(), reply: out.reply, stage };
  if (stage === 'confirming' && Array.isArray(out.readback) && out.readback.length) {
    response.readback = out.readback.map((x) => String(x).trim().replace(/[,;.।]+$/, '')).filter(Boolean).slice(0, 6);
  }
  if (s.ended) response.ended = true;
  mark('totalMs');
  response.timings = timings;
  return response;
}

// POST /api/turn { sessionId, text, language, event?, confidence? }
router.post('/turn', requireKey, wrap(async (req, res) => {
  const s = getSession(req.body?.sessionId, 'intake');
  if (!s) return res.status(404).json({ error: 'session_not_found' });
  attachPatient(s, req);
  const out = await runTurn(s, req.body);
  logTimings(out.timings, out.stage);
  if (!wantsDebug(req)) delete out.timings;
  res.json(out);
}));

// POST /api/turn/stream { same body as /api/turn } -> application/x-ndjson, one JSON object per line:
//   {"type":"sentence","index":0,"text":"...","language":"hi-IN"}   a reply sentence, final, as soon as the model wrote it
//   {"type":"audio","index":0,"audio":"<base64 mp3>","mime":"audio/mpeg"}   that sentence's speech (may come in several pieces, in order)
//   {"type":"turn", ...the /api/turn response...}                     the full turn once state is saved
//   {"type":"end","timings":{...}}                                       always last
// Audio pieces for sentence N are sent only after all of sentence N-1's, so the client can queue and play them in order.
router.post('/turn/stream', requireKey, wrap(async (req, res) => {
  const s = getSession(req.body?.sessionId, 'intake');
  if (!s) return res.status(404).json({ error: 'session_not_found' });
  attachPatient(s, req);
  res.set({ 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  res.flushHeaders();
  const send = (o) => !res.writableEnded && res.write(`${JSON.stringify(o)}\n`);
  const voice = speechQueue(send, { debug: true });
  const hooks = { onSentence: voice.say, onReply: voice.sayRest };
  const out = await runTurn(s, req.body, hooks);
  if (!voice.count()) voice.sayRest(out.reply, out.language, 0); // apology or nothing spoken yet
  const timings = out.timings;
  delete out.timings;
  send({ type: 'turn', ...out });
  await voice.finished();
  timings.firstAudioMs = voice.firstAudioMs(timings.start);
  logTimings(timings, out.stage);
  send({ type: 'end', timings: wantsDebug(req) ? timings : undefined });
  res.end();
}));

// GET /api/sample-conversation -> seeded example for the no-key replay
const sample = JSON.parse(fs.readFileSync(path.join(here, '..', 'seed', 'sample-conversation.json'), 'utf8'));
router.get('/sample-conversation', (req, res) => res.json(sample));

export default router;
