// The doctor's side of the voice backend, in the app's shapes. Everything here does nothing (returns null) when the
// voice backend is off or fails, so each caller keeps its old behaviour as the fallback.
//
//   caseFor(consult, doctor, lang)        what the doctor sees before the consultation: the brief (in their language),
//                                         what Aarogya did not cover, the patient's record from memory, what is open
//   briefAudioFor(consult, doctor, …)     the brief as a wav file to play
//   draftFor(consult, audio)              recording(s) → transcript with who spoke → record + prescription draft,
//                                         filed into the patient's memory; returned as the app's draft
//   afterSent(consult)                    the doctor sent the result: the prescription is signed in memory with the
//                                         doctor's edits (that is what starts medicine reminders). A result with no
//                                         voice draft behind it (typed, dictated, or the stand-in's) is filed first.
//   noteVisit(consult)                    a hospital visit was confirmed: memory gets the appointment
import { getPatient, getDoctor, getHospital, save } from './store.js';
import { voiceOn, mods, ensureVoiceUser, voiceUserId, languageName, touchBackup } from './voice.js';
import { medName } from '../web/src/ui/format.js';

const ok = () => voiceOn();

async function ready(consult) {
  const patient = getPatient(consult.patientId);
  if (!patient) throw new Error('no patient');
  await ensureVoiceUser(patient);
  return { patient, vid: voiceUserId(patient), voice: await mods() };
}

export const briefLanguage = (doctor, asked) => asked || doctor?.briefLanguage || 'English';

// ---------------------------------------------------------------- before the consultation
export async function caseFor(consult, doctor, lang) {
  if (!ok()) return null;
  try {
    const { vid, voice } = await ready(consult);
    const out = await voice.doctor.doctorCase(vid, { doctor: doctor?.name || '', language: briefLanguage(doctor, lang) });
    touchBackup();
    return out;
  } catch (e) {
    console.error('[voice] case:', e.message);
    return null;
  }
}

export async function briefAudioFor(consult, doctor, { lang, speed = 1 } = {}) {
  if (!ok()) return null;
  const { vid, voice } = await ready(consult);
  let recordId = consult.intake?.voiceRecordId;
  if (!recordId || consult.intake?.voiceKind !== 'aarogya_consultation') {
    const kase = await voice.doctor.doctorCase(vid, { doctor: doctor?.name || '', language: 'English' });
    recordId = kase.consultation?.record_id;
  }
  if (!recordId) return null;
  const out = await voice.doctor.briefAudio(vid, recordId, briefLanguage(doctor, lang), speed);
  touchBackup();
  return out; // { file, … }
}

// ---------------------------------------------------------------- the draft, in the app's shape
const TIME_WORDS = [
  [/morning|breakfast|\bam\b|subah|udayam/i, 'morning'],
  [/afternoon|lunch|noon|dopahar|madhyahnam/i, 'afternoon'],
  [/night|dinner|bed ?time|evening|before sleep|\bpm\b|raat|ratri/i, 'night'],
];

/** "morning and night after food" → { times: ['morning','night'], food: 'after' } */
export function whenToTimes(when = '', howMuch = '') {
  const w = `${when} ${howMuch}`.toLowerCase();
  let times = TIME_WORDS.filter(([re]) => re.test(w)).map(([, t]) => t);
  if (!times.length) {
    if (/thrice|three times|3 times|tds|tid|1-1-1/.test(w)) times = ['morning', 'afternoon', 'night'];
    else if (/twice|two times|2 times|\bbd\b|\bbid\b|1-0-1/.test(w)) times = ['morning', 'night'];
    else if (/once|one time|daily|\bod\b|1-0-0/.test(w)) times = ['morning'];
  }
  const food = /empty stomach|before (food|meal|breakfast|lunch|dinner|eating)/.test(w) ? 'before' : /after (food|meal|breakfast|lunch|dinner|eating)|with food/.test(w) ? 'after' : 'any';
  return { times, food };
}

/** "5 days" → 5, "1 week" → 7, "a month" → 30; nothing said → null */
export function daysFrom(text = '') {
  const t = String(text).toLowerCase();
  const n = (re) => { const m = re.exec(t); return m ? (m[1] ? Number(m[1]) : 1) : null; };
  const d = n(/(\d+)?\s*days?/); if (d && /day/.test(t)) return d;
  const w = n(/(\d+)?\s*(?:weeks?|wk)/); if (w && /week|wk/.test(t)) return w * 7;
  const mo = n(/(\d+)?\s*months?/); if (mo && /month/.test(t)) return mo * 30;
  return null;
}

function toAppItem(m) {
  const { times, food } = whenToTimes(m.when, m.how_much);
  const days = daysFrom(m.for_how_long);
  return {
    name: String(m.name || '').trim(), strength: String(m.strength || '').trim(), amount: m.how_much || '1 tablet',
    times, food, days: days || 3,
    voiceIndex: m.index, note: m.special_instructions || '', whatFor: m.what_it_is_for || '',
    // The doctor must look at these before sending: a name that may be misheard, or timing that was not said.
    unclear: m.heard_clearly === false || !!m.doubt || !times.length || !days,
    doubt: m.doubt || (!times.length ? 'When to take it was not heard.' : !days ? 'For how many days was not heard.' : ''),
    said: m.the_doctors_words || '',
  };
}

const whenText = (it) => [(it.times || []).join(', '), it.food === 'after' ? 'after food' : it.food === 'before' ? 'before food' : ''].filter(Boolean).join(' ');
const sameItem = (a, b) => a && b && a.name === b.name && a.strength === b.strength && a.amount === b.amount
  && (a.times || []).join() === (b.times || []).join() && a.food === b.food && Number(a.days) === Number(b.days);

function fromVoiceDraft(d) {
  const items = (d.medicines || []).filter((m) => m.change !== 'stopped').map(toAppItem).filter((i) => i.name);
  const advice = [
    ...(d.advice || []),
    ...(d.tests_advised || []).map((t) => `Test: ${t.name}${t.when ? `, ${t.when}` : ''}`),
    d.follow_up?.when ? `Come back ${d.follow_up.when}${d.follow_up.come_sooner_if ? `. Sooner if: ${d.follow_up.come_sooner_if}` : ''}` : '',
  ].filter(Boolean).join('. ').replace(/\.\./g, '.');
  return {
    transcript: (d.transcript || []).filter((l) => l.text).map((l) => ({ who: l.speaker === 'doctor' ? 'doctor' : l.speaker === 'patient' ? 'patient' : 'unclear', text: l.text })),
    summary: d.summary_for_record || '',
    summaryPatient: d.summary_for_patient || d.summary_for_record || '',
    rx: { items, advice },
    source: 'voice',
    voice: {
      record_id: d.record_id, items: items.map((i) => ({ ...i })), // as drafted: compared with what the doctor sends
      toConfirm: d.to_confirm_before_signing || [], corrections: (d.corrections || []).filter((x) => x.quote_found !== false),
      unanswered: d.questions_left_unanswered || [], saidItIs: d.what_the_doctor_said_it_is || '',
      stopped: (d.medicines || []).filter((m) => m.change === 'stopped').map((m) => m.name),
      remembered: d.remembered || 0,
    },
  };
}

/**
 * audio: { doctor, patient } (an online call, one recording per side) or { room } (one recording of both people).
 * Returns the app's draft { transcript, summary, summaryPatient, rx, source:'voice', voice } or null.
 */
export async function draftFor(consult, audio = {}) {
  if (!ok()) return null;
  const hasTwo = audio.doctor?.length > 2000 && audio.patient?.length > 2000;
  const room = audio.room?.length > 2000 ? audio.room : null;
  if (!hasTwo && !room) return null;
  try {
    const { patient, vid, voice } = await ready(consult);
    const doctor = getDoctor(consult.doctorId);
    const languages = [...new Set([languageName(patient.language), ...(doctor?.languages || []), 'English'])];
    const d = await voice.doctor.fromAudio(vid, hasTwo
      ? { setup: 'online', doctorAudio: audio.doctor, patientAudio: audio.patient, languages, doctor: doctor?.name || '', callId: consult.id }
      : { setup: 'clinic', room, languages, doctor: doctor?.name || '', callId: consult.id });
    touchBackup();
    if (!d.summary_for_record && !(d.medicines || []).length) return null; // nothing was heard: let the caller fall back
    return fromVoiceDraft(d);
  } catch (e) {
    console.error('[voice] draft from recording:', e.message);
    return null;
  }
}

/** A consultation Aarogya interpreted live: the lines (each person's ORIGINAL words) become the record and draft. */
export async function draftFromLines(consult, lines) {
  if (!ok() || (lines || []).filter((l) => l.text).length < 4) return null;
  try {
    const { vid, voice } = await ready(consult);
    const doctor = getDoctor(consult.doctorId);
    const d = await voice.doctor.fromTranscript(vid, { lines, doctor: doctor?.name || '', callId: `interpret_${consult.id}` });
    touchBackup();
    return fromVoiceDraft({ ...d, transcript: lines });
  } catch (e) {
    console.error('[voice] draft from the interpreted consultation:', e.message);
    return null;
  }
}

/** Keep what the voice draft knows on the consult, beside the app's own summary and prescription. */
export function keepVoice(consult, draft) {
  if (draft?.voice) consult.voice = draft.voice;
}

// ---------------------------------------------------------------- signing
function editsFor(consult) {
  const drafted = consult.voice?.items || [];
  const sent = consult.rx?.noMedicines ? [] : consult.rx?.items || [];
  const edits = [];
  const added = [];
  const asVoice = (it) => ({ name: it.name, strength: it.strength || '', how_much: it.amount || '', when: whenText(it), for_how_long: it.days ? `${it.days} days` : '', special_instructions: it.note || '' });
  for (const d of drafted) {
    const now = sent.find((s) => s.voiceIndex === d.voiceIndex);
    if (!now) edits.push({ index: d.voiceIndex, remove: true });
    else if (!sameItem(now, d)) edits.push({ index: d.voiceIndex, ...asVoice(now) });
    else if (d.unclear) edits.push({ index: d.voiceIndex, ...asVoice(now) }); // the doctor looked and kept it: confirmed as written
  }
  for (const s of sent) if (s.voiceIndex == null || !drafted.some((d) => d.voiceIndex === s.voiceIndex)) added.push(asVoice(s));
  return { edits, added };
}

/** What the doctor decided, as the doctor's own words, for a result that had no recording behind it. */
function linesFromResult(consult) {
  const lines = [];
  if (consult.summary?.text) lines.push({ speaker: 'doctor', text: consult.summary.text });
  for (const it of consult.rx?.noMedicines ? [] : consult.rx?.items || []) {
    lines.push({ speaker: 'doctor', text: `Take ${medName(it)}, ${it.amount || '1 tablet'}, ${whenText(it) || 'as told'}, for ${it.days || 3} days.` });
  }
  if (consult.rx?.advice) lines.push({ speaker: 'doctor', text: consult.rx.advice });
  if (consult.rx?.noMedicines) lines.push({ speaker: 'doctor', text: 'No medicines are needed.' });
  return lines;
}

const inFlight = new Set();
export async function afterSent(consult) {
  if (!ok() || consult.fixture || inFlight.has(consult.id) || consult.voice?.signedAt) return null;
  inFlight.add(consult.id);
  try {
    const { vid, voice } = await ready(consult);
    const doctor = getDoctor(consult.doctorId);
    const name = doctor?.name || 'Doctor';
    let out;
    if (consult.voice?.record_id) {
      out = await voice.doctor.sign(vid, consult.voice.record_id, name, editsFor(consult));
    } else {
      const lines = linesFromResult(consult);
      if (!lines.length) return null;
      const d = await voice.doctor.fromTranscript(vid, { lines, doctor: name, callId: consult.id });
      // Signed exactly as the doctor sent it: the app's items replace whatever the writer made of the sentences.
      const sent = consult.rx?.noMedicines ? [] : consult.rx?.items || [];
      const asVoice = (it) => ({ name: it.name, strength: it.strength || '', how_much: it.amount || '', when: whenText(it), for_how_long: it.days ? `${it.days} days` : '' });
      const edits = (d.medicines || []).map((m) => {
        const mine = sent.find((s) => s.name.toLowerCase() === String(m.name).toLowerCase());
        return mine ? { index: m.index, ...asVoice(mine) } : { index: m.index, remove: true };
      });
      const added = sent.filter((s) => !(d.medicines || []).some((m) => String(m.name).toLowerCase() === s.name.toLowerCase())).map(asVoice);
      out = await voice.doctor.sign(vid, d.record_id, name, { edits, added });
      consult.voice = { ...(consult.voice || {}), record_id: d.record_id, fromResult: true };
    }
    consult.voice = { ...(consult.voice || {}), signedAt: new Date().toISOString(), inMemory: out.medicines_now_in_memory || [] };
    save();
    touchBackup();
    return out;
  } catch (e) {
    console.error('[voice] signing in memory failed:', e.message);
    return null;
  } finally {
    inFlight.delete(consult.id);
  }
}

// ---------------------------------------------------------------- appointments the app books itself
export async function noteVisit(consult) {
  if (!ok() || consult.fixture || !consult.slot) return;
  try {
    const { vid, voice } = await ready(consult);
    if (!voice.memory.noteAppointment) return;
    const doctor = getDoctor(consult.doctorId);
    const h = consult.hospitalId ? getHospital(consult.hospitalId) : null;
    voice.memory.noteAppointment(vid, {
      booking_id: consult.checkinCode || consult.id, doctor: doctor?.name || 'the doctor', at: consult.slot,
      mode: h ? `in person at ${h.name}` : 'online', department: doctor?.specialty || '', reason: consult.intake?.concern || '',
    });
    touchBackup();
  } catch (e) {
    console.error('[voice] appointment not filed:', e.message);
  }
}
