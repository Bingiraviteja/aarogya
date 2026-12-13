// Records: what is kept after every conversation. This is the raw history that memory is later built from.
//
// Three kinds, stored one file each under data/records/<user_id>/:
//   aarogya_consultation  Aarogya took a history: doctor brief, department, what was not covered.
//   doctor_consultation   the doctor's call that continues it: what the doctor said, prescription draft, tests, follow-up.
//   conversation          anything else (a report explained, a question, a booking): a summary only.
// A consultation's two halves share one consultation_id. Records are never edited after writing, except
// the prescription's status when the doctor signs.
//
// A model (Gemini Flash, JSON schema) reads the transcript and fills the fields; code checks every quote
// against the transcript and every department id against the list, and marks what fails.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { flash } from './flash.js';
import { SCRIBE_MODEL } from './gcp.js';
import { departments, departmentById } from './kb.js';
import { renderUserContext } from './users.js';
import { istDateKey } from './time.js';
import { medicineDoubt } from './medicines.js';
import { DATA } from './paths.js';

const DIR = `${DATA}records/`;
const PROMPTS = fileURLToPath(new URL('../prompt/', import.meta.url));
const DEPARTMENT_IDS = departments.map((d) => `- ${d.id}: ${d.name}`).join('\n');
// The department list is the same for everyone, so each prompt is one fixed block (system instruction);
// the person's context and the transcript go last, in the user message.
const systemFor = (file) => readFileSync(PROMPTS + file, 'utf8').replace('{{department_ids}}', DEPARTMENT_IDS);

const S = { type: 'STRING' }, B = { type: 'BOOLEAN' };
const arr = (items) => ({ type: 'ARRAY', items });
const obj = (properties, required = Object.keys(properties)) => ({ type: 'OBJECT', properties, required });
const FACTS = arr(obj({ fact: S, quote: S }));

const AAROGYA_SCHEMA = obj({
  conversation_kind: { type: 'STRING', enum: ['consultation', 'question', 'other'] },
  language: S, for_whom: S, summary: S, open_thread: S, stated_facts: FACTS,
  settled: arr(obj({ n: { type: 'INTEGER' }, how: S, quote: S })),
  no_longer: arr(obj({ what: S, quote: S })),
  nudge_feedback: arr(obj({ nudge: S, decision: { type: 'STRING', enum: ['stop', 'keep', 'change'] }, new_time: S, quote: S })),
  main_concern_in_their_words: S, main_concern_english: S,
  history_points: arr(S), already_tried: arr(S), their_worry: S, not_covered: arr(S),
  sensitive: B, urgency: { type: 'STRING', enum: ['emergency', 'today', 'soon', 'routine'] },
  department: obj({ id: S, reason: S, told_person: B }),
  doctor_brief: S,
});

const DOCTOR_SCHEMA = obj({
  language: S,
  what_doctor_said_it_is: obj({ text: S, quote: S }),
  what_was_discussed: arr(S),
  medicines: arr(obj({
    name: S, strength: S, how_much: S, when: S, for_how_long: S, what_it_is_for: S, special_instructions: S,
    change: { type: 'STRING', enum: ['new', 'continue', 'dose_changed', 'stopped'] }, quote: S, heard_clearly: B,
  })),
  tests_advised: arr(obj({ name: S, when: S, why: S, quote: S })),
  advice: arr(S),
  follow_up: obj({ when: S, with_whom: S, come_sooner_if: S }),
  referral: obj({ id: S, reason: S }),
  corrections: arr(obj({ what_was_known: S, what_doctor_said: S, right_fact: S, kind: { type: 'STRING', enum: ['not_true', 'changed'] }, quote: S })),
  needs_doctor_check: arr(S),
  patient_questions_unanswered: arr(S),
  summary_for_patient: S, summary_for_record: S, stated_facts: FACTS,
});

// ---- checks done by code ----

const norm = (s) => (s || '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Is this quote really in the transcript, spoken by one of these speakers? Punctuation and case are ignored.
export function quoteFound(quote, lines, speakers) {
  const text = norm(lines.filter((l) => speakers.includes(l.speaker)).map((l) => l.text).join(' '));
  // A quote may join two things the speaker said with "..." (the other person spoke in between). Each piece must
  // be found; a quote with no real piece is not a quote.
  const pieces = (quote || '').split(/\.{3,}|…/).map(norm).filter((p) => p.length >= 3);
  return pieces.length > 0 && pieces.every((p) => text.includes(p));
}

function checkFacts(facts, lines, speakers) {
  return (facts || []).map((f) => ({ ...f, quote_found: quoteFound(f.quote, lines, speakers) }));
}

const transcriptText = (lines) => lines.map((l, i) => `${i + 1}. ${l.speaker}: ${l.text}`).join('\n');

// ---- store ----

function save(record) {
  const dir = `${DIR}${record.user_id}/`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}${record.record_id}.json`, JSON.stringify(record, null, 2));
  return record;
}

export function listRecords(userId) {
  const dir = `${DIR}${userId}/`;
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => JSON.parse(readFileSync(dir + f, 'utf8')));
}

export function loadRecord(userId, recordId) {
  return JSON.parse(readFileSync(`${DIR}${userId}/${recordId}.json`, 'utf8'));
}

function envelope(kind, user, now) {
  const id = `${istDateKey(now)}_${kind}_${randomUUID().slice(0, 8)}`;
  return { record_id: id, kind, user_id: user.user_id, created_at: now.toISOString(), date: istDateKey(now) };
}

const usageOf = (r) => ({ model: SCRIBE_MODEL, prompt_tokens: r.usage?.promptTokenCount || 0, cached_tokens: r.usage?.cachedContentTokenCount || 0,
  output_tokens: (r.usage?.candidatesTokenCount || 0) + (r.usage?.thoughtsTokenCount || 0) });

// ---- half A: the conversation with Aarogya ----

// sessionLog is what VoiceSession saves: transcript [{role: 'user'|'agent', text}], tools, booking, emergency.
// knownBefore: the notes Aarogya had before the conversation (the call pack). Falls back to the old flat profile.
// openBefore: the numbered list of what was open before this conversation (views.openList), so settled items can be matched.
// current: [{kind, key, text}] of the health problems and medicines in the notes, so "no longer" can be matched to an entry.
export async function writeAarogyaRecord(user, sessionLog, now = new Date(), knownBefore = null, openBefore = [], current = []) {
  const lines = sessionLog.transcript.map((l) => ({ speaker: l.role === 'agent' ? 'aarogya' : 'user', text: l.text }));
  if (!lines.some((l) => l.speaker === 'user')) return null; // the person never spoke: nothing to record
  const used = [];
  if (sessionLog.emergency) used.push(`Aarogya raised an emergency alert (${sessionLog.emergency.kind}): ${sessionLog.emergency.what_they_said}.`);
  for (const c of sessionLog.cancelled_visits || []) used.push(`Aarogya cancelled a booked visit in this conversation at their request: ${c.doctor}.`);
  if (sessionLog.booking) used.push(`Aarogya booked a visit in this conversation: ${sessionLog.booking.doctor}, ${sessionLog.booking.department}, ${sessionLog.booking.when}, ${sessionLog.booking.mode}, for ${sessionLog.booking.for_whom}.`);
  const prompt = `What Aarogya knew about the person before this conversation:\n${knownBefore || renderUserContext(user, now)}\n\nWhat Aarogya did with its tools:\n${used.join('\n') || 'No booking and no emergency alert.'}\n\nTranscript:\n${transcriptText(lines)}`;
  const t0 = Date.now();
  const r = await flash({ system: systemFor('record_aarogya.md'), prompt, schema: AAROGYA_SCHEMA, temperature: 0, noThinking: true });
  const tookMs = Date.now() - t0;
  const w = r.json;

  const isConsult = w.conversation_kind === 'consultation';
  const rec = envelope(isConsult ? 'aarogya_consultation' : 'conversation', user, now);
  if (isConsult) rec.consultation_id = rec.record_id;
  rec.session_id = sessionLog.session_id;
  rec.language = w.language; rec.for_whom = w.for_whom;
  rec.summary = w.summary; rec.open_thread = w.open_thread;
  rec.stated_facts = checkFacts(w.stated_facts, lines, ['user']);
  rec.settled = (w.settled || []).filter((x) => openBefore[x.n - 1]).map((x) => ({ ...openBefore[x.n - 1], how: x.how, quote: x.quote, quote_found: quoteFound(x.quote, lines, ['user']) }));
  const plain = (t) => (t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  rec.no_longer = (w.no_longer || []).map((x) => { const q = plain(x.what); const hit = current.find((c) => plain(c.text) === q) || current.find((c) => q && (plain(c.text).includes(q) || q.includes(plain(c.key)) || plain(c.key).split(' ').some((t) => t.length > 3 && q.includes(t))));
    return { what: x.what, quote: x.quote, quote_found: quoteFound(x.quote, lines, ['user']), ...(hit ? { kind: hit.kind, key: hit.key } : {}) }; });
  rec.cancelled_visits = sessionLog.cancelled_visits || [];
  rec.nudge_feedback = (w.nudge_feedback || []).map((n) => ({ ...n, quote_found: quoteFound(n.quote, lines, ['user']) }));
  if (isConsult) {
    // The department Aarogya actually named comes from the check it ran in the conversation, when there was one.
    const chosen = sessionLog.department;
    const dep = chosen ? { id: chosen.id, reason: chosen.reason, told_person: true } : departmentById[w.department?.id] ? w.department : { id: '', reason: '', told_person: false };
    rec.consultation = {
      main_concern_in_their_words: w.main_concern_in_their_words, main_concern_english: w.main_concern_english,
      history_points: w.history_points, already_tried: w.already_tried, their_worry: w.their_worry,
      not_covered: w.not_covered, sensitive: w.sensitive,
      urgency: sessionLog.emergency ? 'emergency' : w.urgency,
      department: { ...dep, name: departmentById[dep.id]?.name || '' },
      doctor_brief: w.doctor_brief,
    };
  } else rec.conversation_kind = w.conversation_kind;
  rec.booking = sessionLog.booking || null;
  rec.emergency = sessionLog.emergency || null;
  rec.transcript = lines;
  rec.written_by = { prompt: 'record_aarogya.md', ms: tookMs, ...usageOf(r) };
  return save(rec);
}

// ---- half B: the doctor's call ----

// lines: [{speaker: 'doctor'|'patient'|'aarogya', text}]. aarogyaRecord: the half-A record this call continues (may be null).
export async function writeDoctorRecord(user, { lines, aarogyaRecord = null, doctor = '', callId = '', knownBefore = null }, now = new Date()) {
  const before = aarogyaRecord?.consultation
    ? `Brief the doctor heard: ${aarogyaRecord.consultation.doctor_brief}\nHistory taken: ${aarogyaRecord.consultation.history_points.join('; ')}\nAlready tried: ${aarogyaRecord.consultation.already_tried.join('; ') || 'nothing mentioned'}\nNot covered by Aarogya: ${aarogyaRecord.consultation.not_covered.join('; ') || 'nothing'}`
    : 'There was no Aarogya conversation before this call.';
  const prompt = `Saved context about the patient:\n${knownBefore || renderUserContext(user, now)}\n\nThe Aarogya conversation before this call:\n${before}\n\nTranscript of the doctor's call:\n${transcriptText(lines)}`;
  const r = await flash({ system: systemFor('record_doctor.md'), prompt, schema: DOCTOR_SCHEMA, temperature: 0, noThinking: true });
  const w = r.json;

  // Every medicine and test must rest on words the doctor actually said. If the quote is not in the doctor's
  // lines, the item stays in the draft but is marked for the doctor to check.
  const check = [...(w.needs_doctor_check || [])];
  const medicines = (w.medicines || []).map((m) => {
    const found = quoteFound(m.quote, lines, ['doctor']);
    if (!found) check.push(`Medicine "${m.name}": the supporting words were not found in what the doctor said. Confirm the medicine and how to take it.`);
    else if (m.change !== 'stopped' && !m.how_much && !m.when) check.push(`Medicine "${m.name}": how much and when to take it was not heard. Confirm.`);
    // A name that is one or two letters from real medicine names was probably misheard. The quote check cannot
    // catch that (the quote is the same misheard word), so the name is checked against the medicine list. It is
    // never changed here: it goes to the doctor to confirm, and no reminder is set from it until then.
    const doubt = medicineDoubt(m.name);
    if (doubt) check.push(`Medicine ${doubt}`);
    return { ...m, quote_found: found, heard_clearly: m.heard_clearly && found && !doubt, ...(doubt ? { doubt } : {}) };
  });
  const tests = (w.tests_advised || []).map((t) => {
    const found = quoteFound(t.quote, lines, ['doctor']);
    if (!found) check.push(`Test "${t.name}": the supporting words were not found in what the doctor said. Confirm.`);
    return { ...t, quote_found: found };
  });
  const said = w.what_doctor_said_it_is || { text: '', quote: '' };
  if (said.text && !quoteFound(said.quote, lines, ['doctor'])) check.push(`Assessment "${said.text}": the supporting words were not found in what the doctor said. Confirm.`);

  const rec = envelope('doctor_consultation', user, now);
  rec.consultation_id = aarogyaRecord?.consultation_id || rec.record_id;
  rec.continues = aarogyaRecord?.record_id || null;
  rec.call_id = callId; rec.doctor = doctor;
  rec.department = aarogyaRecord?.consultation?.department || null;
  rec.language = w.language; rec.for_whom = aarogyaRecord?.for_whom || 'self';
  rec.summary = w.summary_for_record;
  rec.consultation = {
    what_doctor_said_it_is: said, what_was_discussed: w.what_was_discussed,
    advice: w.advice, follow_up: w.follow_up,
    referral: departmentById[w.referral?.id] ? { ...w.referral, name: departmentById[w.referral.id].name } : null,
    corrections: (w.corrections || []).map((c) => ({ ...c, quote_found: quoteFound(c.quote, lines, ['doctor']) })),
    patient_questions_unanswered: w.patient_questions_unanswered,
    summary_for_patient: w.summary_for_patient,
  };
  // A draft until the doctor signs. Nothing here is shown to the patient as a prescription before that.
  rec.prescription = { status: 'draft_unsigned', signed_by: null, signed_at: null, medicines, tests_advised: tests, needs_doctor_check: check };
  rec.stated_facts = checkFacts(w.stated_facts, lines, ['patient']);
  rec.transcript = lines;
  rec.written_by = { prompt: 'record_doctor.md', ...usageOf(r) };
  return save(rec);
}

// The doctor signs the draft, with any corrections applied to the medicines and tests first.
export function signPrescription(userId, recordId, doctor, now = new Date()) {
  const rec = loadRecord(userId, recordId);
  if (rec.kind !== 'doctor_consultation') throw new Error('not a doctor consultation record');
  rec.prescription.status = 'signed'; rec.prescription.signed_by = doctor; rec.prescription.signed_at = now.toISOString();
  return save(rec);
}
