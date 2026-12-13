// The doctor's side, as a backend the app can call. Nothing here is a screen.
//
//   Before the consultation   doctorCase     the brief (in English and in the doctor's language), what was not covered,
//                                            the patient's record, what is open
//                             briefAudio     the brief spoken aloud, as a wav the doctor can play
//   After the consultation    fromTranscript a speaker-labelled transcript (from listening or from the interpreter)
//                                            → the consultation record and prescription draft, filed into memory
//                             fromAudio      a recording → transcript with who spoke → the same
//   Signing                   sign           the doctor's edits are applied, the prescription is signed, memory is
//                                            told; reminders can start from that moment
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { flash } from './flash.js';
import { listRecords, loadRecord, writeDoctorRecord } from './records.js';
import { fileRecord, recordSignature, buildChart } from './memory/memory.js';
import { travellingRecord, openList, upcomingLine } from './memory/views.js';
import { knownAbout } from './prompt.js';
import { loadUser } from './users.js';
import { speak, wav24 } from './speak.js';
import { listenOnePhone, listenTwoStreams, toRecordLines } from './listen.js';
import { medicineDoubt } from './medicines.js';
import { DATA } from './paths.js';

const RECORDS = `${DATA}records/`;
// Each doctor's preferred language for hearing and reading a brief. The app sets it once (or passes a language with
// each request, which wins). Until a doctor has chosen, briefs are in English.
const DOCTORS = `${DATA}doctors.json`;
const doctors = () => { try { return JSON.parse(readFileSync(DOCTORS, 'utf8')); } catch { return {}; } };
const docKey = (name) => (name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function setDoctorLanguage(doctor, language) { const d = doctors(); d[docKey(doctor)] = { name: doctor, language }; writeFileSync(DOCTORS, JSON.stringify(d, null, 1)); return d[docKey(doctor)]; }
export const doctorLanguage = (doctor, asked) => asked || doctors()[docKey(doctor)]?.language || 'English';
const safe = (s) => /^[a-z0-9_.-]+$/i.test(s || '');
const lastTalk = (userId) => listRecords(userId).filter((r) => r.kind === 'aarogya_consultation' && (!r.for_whom || r.for_whom.toLowerCase() === 'self')).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] || null;

// The brief in the doctor's language. Written once per record and language, then kept beside the record.
async function briefIn(userId, rec, language) {
  const text = rec.consultation.doctor_brief;
  if (!language || /^english$/i.test(language)) return text;
  const dir = `${RECORDS}${userId}/briefs/`, file = `${dir}${rec.record_id}_${language.toLowerCase()}.txt`;
  if (existsSync(file)) return readFileSync(file, 'utf8');
  // Fixed instructions first; the brief last.
  const r = await flash({ temperature: 0, noThinking: true,
    system: `You translate a short note for a doctor in India into ${language}, to be read aloud to them. Keep every fact. Use the spoken ${language} a doctor would use with a colleague, keeping the English medical words doctors really use. Medicine names, numbers and the patient's quoted words stay exactly as they are. Return only the translation.`,
    prompt: text });
  mkdirSync(dir, { recursive: true }); writeFileSync(file, r.text.trim());
  return r.text.trim();
}

export async function doctorCase(userId, { doctor = '', language: asked = '', now = new Date() } = {}) {
  const language = doctorLanguage(doctor, asked);
  const user = loadUser(userId), known = knownAbout(user, now), chart = known.chart, rec = lastTalk(userId);
  return {
    patient: [chart.identity.name?.text || 'Name not recorded', chart.identity.age?.text, chart.identity.sex?.text].filter(Boolean).join(', '),
    consultation: rec ? {
      record_id: rec.record_id, spoke_to_aarogya_at: rec.created_at, language_they_spoke: rec.language, concern: rec.consultation.main_concern_english, in_their_words: rec.consultation.main_concern_in_their_words,
      urgency: rec.consultation.urgency, department: rec.consultation.department?.name || '', sensitive: !!rec.consultation.sensitive,
      brief: rec.consultation.doctor_brief, brief_language: language, brief_in_language: await briefIn(userId, rec, language),
      // add &speed=1.25 (0.75 to 2) for a faster or slower reading
      brief_audio: `/api/doctor/brief-audio?user=${userId}&record=${rec.record_id}&lang=${encodeURIComponent(language)}`,
      history: rec.consultation.history_points, already_tried: rec.consultation.already_tried, their_worry: rec.consultation.their_worry, not_covered: rec.consultation.not_covered,
    } : null,
    record: travellingRecord(chart), upcoming: upcomingLine(chart, now), open: openList(chart, now).map((o) => o.text),
  };
}

// The brief as speech. Made once per record and language, then served from disk.
// speed: 1 is as spoken; 1.25 is a quarter faster, with the voice's pitch kept. The live voice cannot be told to
// speak faster reliably, so the recording is sped up instead (needs ffmpeg; without it the normal one is served).
export async function briefAudio(userId, recordId, language = 'English', speed = 1) {
  if (!safe(userId) || !safe(recordId)) throw new Error('bad id');
  const dir = `${RECORDS}${userId}/files/`, file = `${dir}brief_${recordId}_${language.toLowerCase()}.wav`;
  speed = Math.min(2, Math.max(0.75, Number(speed) || 1));
  if (speed !== 1) {
    const base = await briefAudio(userId, recordId, language, 1), fast = file.replace(/\.wav$/, `_x${speed.toFixed(2)}.wav`);
    if (existsSync(fast)) return { file: fast, made: false, speed };
    try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', base.file, '-filter:a', `atempo=${speed}`, fast]); return { file: fast, made: true, speed }; }
    catch { return { ...base, speed: 1, note: 'could not change the speed on this server; serving the normal one' }; }
  }
  if (existsSync(file)) return { file, made: false };
  const rec = loadRecord(userId, recordId);
  const text = await briefIn(userId, rec, language);
  const s = await speak(text, language);
  if (!s.pcm.length) throw new Error('no audio came back for the brief');
  mkdirSync(dir, { recursive: true }); writeFileSync(file, wav24(s.pcm));
  return { file, made: true, seconds: s.seconds, usd: s.usd, caution_cut: s.caution_cut };
}

const draftOf = (rec) => ({
  record_id: rec.record_id, consultation_id: rec.consultation_id, doctor: rec.doctor, status: rec.prescription.status, signed_by: rec.prescription.signed_by,
  what_the_doctor_said_it_is: rec.consultation.what_doctor_said_it_is?.text || '', summary_for_patient: rec.consultation.summary_for_patient, summary_for_record: rec.summary,
  medicines: rec.prescription.medicines.map((m, i) => ({ index: i, name: m.name, strength: m.strength, how_much: m.how_much, when: m.when, for_how_long: m.for_how_long, what_it_is_for: m.what_it_is_for, special_instructions: m.special_instructions,
    change: m.change, the_doctors_words: m.quote, heard_clearly: m.heard_clearly !== false, doubt: m.doubt || '' })),
  tests_advised: rec.prescription.tests_advised.map((t) => ({ name: t.name, when: t.when })), advice: rec.consultation.advice, follow_up: rec.consultation.follow_up, referral: rec.consultation.referral,
  corrections: rec.consultation.corrections || [], to_confirm_before_signing: rec.prescription.needs_doctor_check, questions_left_unanswered: rec.consultation.patient_questions_unanswered,
});
export const draft = (userId, recordId) => draftOf(loadRecord(userId, recordId));

// lines: [{speaker: 'doctor'|'patient'|'aarogya'|'unclear', text}] in the order spoken, the ORIGINAL words.
export async function fromTranscript(userId, { lines, doctor = '', callId = '', now = new Date() }) {
  const user = loadUser(userId), known = knownAbout(user, now);
  const rec = await writeDoctorRecord(user, { lines, aarogyaRecord: lastTalk(userId), doctor, callId, knownBefore: known.text }, now);
  const filed = await fileRecord(userId, rec);
  return { ...draftOf(rec), remembered: filed.statements.length, write_ms: rec.written_by?.ms };
}

// Any audio file → 16 kHz mono 16-bit PCM (needs ffmpeg on the server).
function toPcm16k(buffer) {
  return execFileSync('ffmpeg', ['-loglevel', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'], { input: buffer, maxBuffer: 1 << 28 });
}
// setup 'clinic': { room: audio file bytes }. setup 'online': { doctorAudio, patientAudio }, one recording per phone.
export async function fromAudio(userId, { setup = 'clinic', room, doctorAudio, patientAudio, languages = [], doctor = '', callId = '' }) {
  const heard = setup === 'online'
    ? await listenTwoStreams({ doctor: toPcm16k(doctorAudio), patient: toPcm16k(patientAudio), languages })
    : await listenOnePhone({ audio: toPcm16k(room), languages });
  const out = await fromTranscript(userId, { lines: toRecordLines(heard.lines), doctor, callId });
  return { ...out, transcript: heard.lines, transcribe_ms: heard.ms, transcribe_usd: +heard.usd.toFixed(4) };
}

// The doctor signs. edits: [{ index, remove?, name?, strength?, how_much?, when?, for_how_long?, special_instructions? }]
// against the draft's medicines, plus added: [{ name, strength, how_much, when, for_how_long }].
// What the doctor changed is kept beside what was drafted, and memory is corrected through the same path as any
// other correction: a wrong name is closed, the right one recorded.
export async function sign(userId, recordId, doctor, { edits = [], added = [] } = {}, now = new Date()) {
  const rec = loadRecord(userId, recordId);
  if (rec.kind !== 'doctor_consultation') throw new Error('not a consultation record');
  if (rec.prescription.status === 'signed') return { ...draftOf(rec), already_signed: true };
  const before = rec.prescription.medicines.map((m) => ({ ...m })), amend = [];
  for (const e of edits) {
    const m = rec.prescription.medicines[e.index]; if (!m) continue;
    if (e.remove) { amend.push({ ...before[e.index], change: 'stopped', quote: '', heard_clearly: true, removed_by_doctor: true }); m.removed_by_doctor = true; continue; }
    const fields = ['name', 'strength', 'how_much', 'when', 'for_how_long', 'special_instructions'].filter((k) => e[k] != null && e[k] !== m[k]);
    if (!fields.length) continue;
    const renamed = fields.includes('name');
    for (const k of fields) m[k] = e[k];
    m.heard_clearly = true; m.doubt = ''; m.edited_by_doctor = fields;
    amend.push({ ...m, change: 'new', quote: '', replaces_name: renamed ? before[e.index].name : '' });
  }
  for (const a of added) { const m = { name: a.name, strength: a.strength || '', how_much: a.how_much || '', when: a.when || '', for_how_long: a.for_how_long || '', what_it_is_for: '', special_instructions: a.special_instructions || '', change: 'new', quote: '', heard_clearly: true, quote_found: true, added_by_doctor: true };
    rec.prescription.medicines.push(m); amend.push({ ...m }); }
  rec.prescription.as_drafted = before;
  rec.prescription.medicines = rec.prescription.medicines.filter((m) => !m.removed_by_doctor);
  rec.prescription.needs_doctor_check = []; // signing is the confirmation
  rec.prescription.status = 'signed'; rec.prescription.signed_by = doctor; rec.prescription.signed_at = now.toISOString();
  writeFileSync(`${RECORDS}${userId}/${rec.record_id}.json`, JSON.stringify(rec, null, 2));
  recordSignature(userId, recordId, doctor, now);
  let amended = 0;
  if (amend.length) {
    const a = { record_id: `${recordId}_signed`, kind: 'doctor_amendment', user_id: userId, created_at: new Date(now.getTime() + 1000).toISOString(), date: rec.date, amends: recordId, doctor, department: rec.department, for_whom: rec.for_whom,
      summary: `Dr. changes at signing: ${amend.map((m) => `${m.name}${m.removed_by_doctor ? ' removed' : ''}`).join(', ')}`, consultation: { advice: [], corrections: [] }, prescription: { status: 'signed', medicines: amend, tests_advised: [] }, stated_facts: [] };
    writeFileSync(`${RECORDS}${userId}/${a.record_id}.json`, JSON.stringify(a, null, 2));
    amended = (await fileRecord(userId, a)).statements.length;
  }
  const chart = buildChart(userId, undefined, new Date(now.getTime() + 2000));
  return { ...draftOf(rec), amended_in_memory: amended, medicines_now_in_memory: chart.medicines.prescribed.map((m) => ({ name: [m.value.name, m.value.strength].filter(Boolean).join(' '), status: m.status })), name_notes: rec.prescription.medicines.map((m) => medicineDoubt(m.name)).filter(Boolean) };
}
