// The demo patient: Meera, 52, living with type 2 diabetes and high blood pressure. Sign in with phone 9000000009
// and the demo code. She is made once, when missing, on both sides:
//   the app      her profile, and one finished consultation with a signed prescription (history, PDF, medicines)
//   memory       the same story as Aarogya's memory would hold it after a talk and a doctor's consultation four
//                days ago: who she is, her conditions, an allergy, three medicines signed by the doctor, a test
//                and a follow-up that are due, and the doctor's advice. So the record the doctor sees, the Today
//                reminders and what Aarogya knows at the start of a call are all real readings of memory.
// Nothing here calls a model. Statements and records are written in the voice backend's own shapes (the ones its
// record writer and filer produce); everything read from them afterwards is the backend's normal code.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, insert, getPatient, getConsult, save } from './store.js';
import { sendConsult } from './domain.js';
import { voiceOn, ensureVoiceHome, ensureVoiceUser, voiceUserId } from './voice.js';
import { ONLINE_FEE } from './seed.js';

export const DEMO = { id: 'p_vibha', phone: '9000000009', name: 'Meera' };
const DOCTOR = 'd_suresh';
const day = (d) => d.toISOString().slice(0, 10);
const rid = () => crypto.randomBytes(4).toString('hex');
const keyOf = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const MEDS = [
  { name: 'Metformin', strength: '500 mg', how_much: '1 tablet', when: 'morning and night, after food', times: ['morning', 'night'], food: 'after_food', appFood: 'after', what: 'diabetes', change: 'continue' },
  { name: 'Glimepiride', strength: '1 mg', how_much: '1 tablet', when: 'morning, before breakfast', times: ['morning'], food: 'before_food', appFood: 'before', what: 'diabetes', change: 'new' },
  { name: 'Telmisartan', strength: '40 mg', how_much: '1 tablet', when: 'morning, after food', times: ['morning'], food: 'after_food', appFood: 'after', what: 'blood pressure', change: 'continue' },
];
const ADVICE = [
  { text: 'Walk for 30 minutes after dinner every day', activity: 'A 30 minute walk after dinner', anchor: 'after dinner', remind: true },
  { text: 'Check both feet every night for cuts or sores', activity: 'Check your feet', anchor: 'night', remind: false },
  { text: 'No sugar in tea; avoid sweets and sweet drinks', activity: '', anchor: '', remind: false },
];
const BRIEF = 'Meera is a 52 year old woman with type 2 diabetes for about five years and high blood pressure, on Metformin 500 twice a day and Telmisartan 40. For two weeks she has felt "tired all the time" and is passing urine more often, including twice at night. Her home sugar reading this week was 212 fasting. She has not missed tablets but takes tea with sugar twice a day. No fever, no burning while passing urine, no weight loss. She is worried her sugar is going out of control. Her eyes and feet were not asked about.';
const DOCTOR_SUMMARY = 'Type 2 diabetes with sugar running high: fasting 212 at home, tired and passing urine often for two weeks. BP 138/86. Added Glimepiride 1 mg before breakfast; Metformin and Telmisartan continue. HbA1c and kidney function tests in 10 days. Walk 30 minutes after dinner, no sugar in tea, check feet every night. Review in two weeks with the reports.';
const PATIENT_SUMMARY = 'Your sugar is running high, which is why you feel tired and pass urine often. The doctor added one new tablet, Glimepiride, before breakfast. Keep taking Metformin and Telmisartan as before. Get the HbA1c and kidney tests done in 10 days, walk for 30 minutes after dinner, and stop sugar in your tea. See the doctor again in two weeks with the reports.';

function seedApp() {
  if (getPatient(DEMO.id)) return false;
  const clash = db.patients.find((p) => p.phone === DEMO.phone);
  if (clash) clash.phone = `8${clash.phone.slice(1)}`; // someone tried this number as a new patient: the demo patient keeps it
  insert('patients', {
    id: DEMO.id, phone: DEMO.phone, name: DEMO.name, age: 52, sex: 'Female', language: 'en', script: 'latin', langLearned: true,
    address: { house: 'Flat 302, Lake View Residency', landmark: 'Near Durgam Cheruvu', area: 'Madhapur' }, location: { lat: 17.4483, lng: 78.3915, label: 'Madhapur, Hyderabad' },
    createdAt: new Date(Date.now() - 30 * 864e5).toISOString(), demo: true,
  });
  return true;
}

async function seedConsult(when, recordId) {
  if (getConsult('c_vibha_dm')) return;
  const iso = when.toISOString();
  const c = insert('consults', {
    id: 'c_vibha_dm', type: 'call', patientId: DEMO.id, doctorId: DOCTOR, hospitalId: null, createdAt: iso, requestedAt: iso,
    intake: { concern: 'Tired all the time, passing urine often', since: '2 weeks', fever: 'No fever', also: 'Home sugar 212 fasting', bpSugar: 'Diabetes 5 years, BP; Metformin, Telmisartan',
      language: 'en', transcript: [], briefAudioUrl: null, briefText: BRIEF, forPatient: 'You told me you have been tired all the time for two weeks and are passing urine more often, even at night, and that your sugar was 212 this week.',
      source: 'voice', department: 'Diabetes Consultation', voiceKind: 'aarogya_consultation' },
    reports: [], consent: { record: true, at: iso }, status: 'drafting', suggestedTime: null, slot: null, checkinCode: null, checkedInAt: null, room: null,
    call: { startedAt: iso, endedAt: new Date(when.getTime() + 9 * 60000).toISOString(), durationSec: 540, transcript: [], recordingUrl: null },
    summary: { text: DOCTOR_SUMMARY, patientText: PATIENT_SUMMARY, approved: false, editedAt: null, source: 'voice' },
    rx: { items: MEDS.map((m, i) => ({ name: m.name, strength: m.strength, amount: m.how_much, times: m.times, food: m.appFood, days: 30, voiceIndex: i })),
      advice: `${ADVICE.map((a) => a.text).join('. ')}. HbA1c and kidney function tests in 10 days. Come back in two weeks with the reports.`, noMedicines: false, signedAt: null, pdfUrl: null, source: 'voice' },
    followUp: null, rating: 5, fee: ONLINE_FEE, byDoctor: true,
    voice: { record_id: recordId, signedAt: iso, items: [] }, // already in memory (below): sending must not file it again
  });
  await sendConsult(c);
  c.sentAt = new Date(when.getTime() + 20 * 60000).toISOString();
  c.rx.signedAt = c.sentAt;
  // It happened four days ago: it must not count in the doctor's earnings for today.
  for (const e of db.earnings[DOCTOR]?.latest || []) if (e.consultId === c.id) e.at = c.sentAt;
  save();
}

function seedMemory(home, vid, when) {
  const mem = path.join(home, 'memory', vid);
  const rec = path.join(home, 'records', vid);
  if (fs.existsSync(path.join(mem, 'statements.jsonl')) && fs.readFileSync(path.join(mem, 'statements.jsonl'), 'utf8').includes('"doctor_consultation"')) return null;
  fs.mkdirSync(mem, { recursive: true });
  fs.mkdirSync(rec, { recursive: true });
  const talkAt = new Date(when.getTime() - 50 * 60000);
  const A = `${day(talkAt)}_aarogya_consultation_demo${rid()}`;
  const B = `${day(when)}_doctor_consultation_demo${rid()}`;
  const dept = { id: 'diabetes_consultation', name: 'Diabetes Consultation', reason: 'sugar readings are high and she is on diabetes medicines', told_person: true };
  const write = (r) => fs.writeFileSync(path.join(rec, `${r.record_id}.json`), JSON.stringify(r, null, 2));
  write({
    record_id: A, kind: 'aarogya_consultation', user_id: vid, created_at: talkAt.toISOString(), date: day(talkAt), consultation_id: A, language: 'English', for_whom: 'self',
    summary: 'Meera said she has been tired all the time for two weeks and is passing urine more often, twice at night. Her fasting sugar at home was 212. Aarogya suggested a diabetes doctor and she asked for a call back.',
    open_thread: '', stated_facts: [], settled: [], no_longer: [], cancelled_visits: [], nudge_feedback: [],
    consultation: { main_concern_in_their_words: 'I feel tired all the time and I keep going to the bathroom', main_concern_english: 'Tired all the time and passing urine often for two weeks',
      history_points: ['Tired for two weeks', 'Passing urine more often, twice at night', 'Fasting sugar at home 212 this week', 'No fever, no burning while passing urine', 'Takes her tablets every day', 'Tea with sugar twice a day'],
      already_tried: ['Cut down rice at night'], their_worry: 'That her sugar is going out of control', not_covered: ['Eyes and feet'], sensitive: false, urgency: 'soon', department: dept, doctor_brief: BRIEF },
    booking: null, emergency: null, transcript: [], demo: true,
  });
  write({
    record_id: B, kind: 'doctor_consultation', user_id: vid, created_at: when.toISOString(), date: day(when), consultation_id: A, continues: A, call_id: 'c_vibha_dm', doctor: 'Dr. Suresh Rao',
    department: dept, language: 'English', for_whom: 'self', summary: DOCTOR_SUMMARY,
    consultation: { what_doctor_said_it_is: { text: 'Type 2 diabetes, sugar not well controlled', quote: '' }, what_was_discussed: ['High sugar readings', 'Diet', 'Tests'], advice: ADVICE.map((a) => a.text),
      follow_up: { when: 'in two weeks, with the reports', with_whom: 'Dr. Suresh Rao', come_sooner_if: 'sugar goes above 300, or she feels very thirsty, drowsy or sick' }, referral: null, corrections: [],
      patient_questions_unanswered: [], summary_for_patient: PATIENT_SUMMARY },
    prescription: { status: 'signed', signed_by: 'Dr. Suresh Rao', signed_at: new Date(when.getTime() + 20 * 60000).toISOString(),
      medicines: MEDS.map((m) => ({ name: m.name, strength: m.strength, how_much: m.how_much, when: m.when, for_how_long: 'ongoing', what_it_is_for: m.what, special_instructions: '', change: m.change, quote: '', heard_clearly: true, quote_found: true })),
      tests_advised: [{ name: 'HbA1c', when: 'in 10 days', why: 'three-month sugar average', quote: '', quote_found: true }, { name: 'Kidney function test (creatinine)', when: 'in 10 days', why: '', quote: '', quote_found: true }],
      needs_doctor_check: [] },
    stated_facts: [], transcript: [], demo: true,
  });

  const out = [];
  const st = (at, record_id, source, kind, key, text, who, extra = {}) => out.push({
    id: rid(), at: at.toISOString(), date: day(at), record_id, source, kind, key: kind === 'note' ? '' : keyOf(key), action: 'assert', label: '', text, quote: '',
    said_by: who === 'patient' ? 'patient' : who === 'aarogya' ? 'aarogya' : 'doctor', trust_label: who === 'patient' ? 'patient' : who === 'aarogya' ? 'booked' : 'doctor', trust: who === 'patient' ? 2 : who === 'aarogya' ? 5 : 4.5,
    replaces_keys: [], missing: '', unsure: '', value: {}, ...extra,
  });
  const p = (...a) => st(talkAt, A, 'aarogya_consultation', ...a);
  const d = (...a) => st(when, B, 'doctor_consultation', ...a);
  p('identity', 'name', 'Meera', 'patient'); p('identity', 'called', 'Meera', 'patient'); p('identity', 'age', '52', 'patient'); p('identity', 'sex', 'Female', 'patient');
  p('identity', 'city', 'Hyderabad', 'patient'); p('identity', 'language', 'English, Hindi', 'patient');
  p('allergy', 'sulfa drugs', 'Sulfa drugs: got a rash years ago', 'patient', { quote: 'I got a rash with a sulfa tablet long back' });
  p('habit', 'tea with sugar', 'Tea with sugar twice a day', 'patient');
  p('routine', 'dinner', 'Has dinner around 8:30 at night', 'patient', { value: { moment: 'dinner', clock: '20:30' } });
  p('routine', 'breakfast', 'Has breakfast around 8:30 in the morning', 'patient', { value: { moment: 'breakfast', clock: '08:30' } });
  p('note', '', 'Lives with her husband; works as a school teacher', 'patient');
  d('condition', 'type 2 diabetes', 'Type 2 diabetes, about five years; sugar not well controlled now', 'doctor', { value: { lasting: 'long_term' } });
  d('condition', 'high blood pressure', 'High blood pressure, on treatment', 'doctor', { value: { lasting: 'long_term' } });
  for (const m of MEDS) d('medicine_order', m.name, `${m.name} ${m.strength}, ${m.how_much}, ${m.when}`, 'doctor', { value: { name: m.name, strength: m.strength, how_much: m.how_much, when_text: m.when, what_for: m.what,
    times: m.times, food: m.food, duration_days: 0, as_needed: false, heard_clearly: true, change: m.change, for_how_long_text: 'ongoing' } });
  d('test_advised', 'hba1c', 'HbA1c, in 10 days (three-month sugar average)', 'doctor', { value: { due_in_days: 10 } });
  d('test_advised', 'kidney function test', 'Kidney function test (creatinine), in 10 days', 'doctor', { value: { due_in_days: 10 } });
  d('follow_up', 'review with reports', 'Come back in two weeks, with the reports, Dr. Suresh Rao. Sooner if: sugar goes above 300, or she feels very thirsty, drowsy or sick', 'doctor', { value: { due_in_days: 14 } });
  for (const a of ADVICE) d('advice', a.activity || a.text, a.text, 'doctor', { value: { activity: a.activity, can_remind: a.remind, how_often: a.remind ? 'daily' : '', anchor: a.anchor } });
  d('care_team', 'dr suresh rao', 'Dr. Suresh Rao, Diabetes Consultation', 'doctor');
  out.push({ id: rid(), at: new Date(when.getTime() + 20 * 60000).toISOString(), date: day(when), record_id: B, kind: 'signature', signed_by: 'Dr. Suresh Rao' });
  fs.appendFileSync(path.join(mem, 'statements.jsonl'), out.map((x) => JSON.stringify(x)).join('\n') + '\n');
  return { A, B };
}

/** Make the demo patient if she is not there. Safe to call at every start. */
export async function ensureDemoPatient() {
  const when = new Date(Date.now() - 4 * 864e5); // the consultation was four days ago
  when.setUTCHours(5, 30, 0, 0); // 11:00 in India
  seedApp();
  let ids = null;
  if (voiceOn()) {
    const home = ensureVoiceHome();
    await ensureVoiceUser(getPatient(DEMO.id));
    ids = seedMemory(home, voiceUserId(DEMO.id), when);
  }
  if (!getConsult('c_vibha_dm')) await seedConsult(when, ids?.B || getConsult('c_vibha_dm')?.voice?.record_id || 'demo');
  save();
}
