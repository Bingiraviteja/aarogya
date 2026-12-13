// Reading a prescription the person photographs or uploads (one that did not come from our own doctor's call).
// The image is kept as evidence. What is read from it becomes an "outside_prescription" record, which memory treats
// as trusted (the person sent it) but marks as coming from outside, so our doctor can question it later.
// Entries that could not be read clearly are kept, flagged, and never turned into a reminder until confirmed.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { flash } from '../flash.js';
import { SCRIBE_MODEL } from '../gcp.js';
import { fileRecord } from './memory.js';
import { istDateKey } from '../time.js';
import { medicineDoubt } from '../medicines.js';
import { DATA } from '../paths.js';

const RECORDS = `${DATA}records/`;
const READER = readFileSync(fileURLToPath(new URL('../../prompt/prescription_reader.md', import.meta.url)), 'utf8');
const S = { type: 'STRING' }, B = { type: 'BOOLEAN' }, A = (items) => ({ type: 'ARRAY', items });
const SCHEMA = { type: 'OBJECT', required: ['is_prescription', 'doctor', 'doctor_details', 'clinic', 'date_on_it', 'patient_name_on_it', 'diagnosis_written', 'medicines', 'tests_advised', 'advice', 'follow_up', 'could_not_read'],
  properties: { is_prescription: B, doctor: S, doctor_details: S, clinic: S, date_on_it: S, patient_name_on_it: S, diagnosis_written: S,
    medicines: A({ type: 'OBJECT', required: ['name', 'strength', 'form', 'how_much', 'when', 'as_written', 'food', 'for_how_long', 'special', 'read_clearly', 'doubt'],
      properties: { name: S, strength: S, form: S, how_much: S, when: S, as_written: S, food: S, for_how_long: S, special: S, read_clearly: B, doubt: S } }),
    tests_advised: A(S), advice: A(S), follow_up: S, could_not_read: A(S) } };
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf' };

// image: a file path, or { buffer, mimeType }. Returns { record, filed } or { not_a_prescription }.
export async function readPrescription(patientId, image, now = new Date()) {
  const buffer = image.buffer || readFileSync(image), mimeType = image.mimeType || MIME[extname(image).toLowerCase()] || 'image/jpeg';
  const started = Date.now();
  // Fixed instructions first (system); the photo and a one-line ask last.
  const r = await flash({ system: READER, prompt: 'Read this prescription.', image: { mimeType, data: buffer.toString('base64') }, schema: SCHEMA, temperature: 0 }); // reading a photo does not accept the thinking-off setting on this model
  const w = r.json;
  const id = `${istDateKey(now)}_outside_prescription_${randomUUID().slice(0, 8)}`;
  const dir = `${RECORDS}${patientId}/`; mkdirSync(`${dir}files/`, { recursive: true });
  const file = `files/${id}${Object.keys(MIME).find((k) => MIME[k] === mimeType) || '.jpg'}`;
  writeFileSync(dir + file, buffer);
  const read = { ms: Date.now() - started, model: SCRIBE_MODEL, prompt_tokens: r.usage?.promptTokenCount || 0, cached_tokens: r.usage?.cachedContentTokenCount || 0 };
  if (!w.is_prescription) return { not_a_prescription: true, what: w.could_not_read, file, read };
  const record = {
    record_id: id, kind: 'outside_prescription', user_id: patientId, created_at: now.toISOString(), date: istDateKey(now), for_whom: 'self',
    // Medicines run from the date written on the prescription, not from the day the photo was added.
    ...(/^\d{4}-\d{2}-\d{2}$/.test(w.date_on_it) && w.date_on_it <= istDateKey(now) ? { effective_date: w.date_on_it } : {}),
    doctor: w.doctor, doctor_details: w.doctor_details, department: w.clinic ? { name: w.clinic } : null, date_on_it: w.date_on_it, patient_name_on_it: w.patient_name_on_it, image: file,
    summary: `Prescription from ${w.doctor || 'an outside doctor'}${w.clinic ? `, ${w.clinic}` : ''}${w.date_on_it ? `, dated ${w.date_on_it}` : ''}: ${w.medicines.map((m) => m.name).join(', ') || 'no medicines read'}.`,
    consultation: { what_doctor_said_it_is: w.diagnosis_written ? { text: w.diagnosis_written, quote: '' } : null, advice: w.advice, follow_up: w.follow_up ? { when: w.follow_up } : {}, corrections: [] },
    prescription: { status: 'outside', could_not_read: w.could_not_read,
      medicines: w.medicines.map((m) => ({ name: m.name, strength: m.strength, how_much: m.how_much, when: [m.when, m.food].filter(Boolean).join(', '), for_how_long: m.for_how_long, what_it_is_for: '',
        special_instructions: m.special, change: 'new', quote: m.as_written, heard_clearly: m.read_clearly,
        // The reader's own doubt decides whether a reminder is held back. The medicine list only adds a note, because the
        // list is incomplete (common supplements are missing) and a printed or clearly written name is usually right.
        doubt: [m.doubt, medicineDoubt(m.name)].filter(Boolean).join(' '), form: m.form })),
      tests_advised: w.tests_advised.map((t) => ({ name: t, when: '', why: '', quote: '' })) },
    stated_facts: [], written_by: { prompt: 'prescription_reader.md', ...read },
  };
  writeFileSync(`${dir}${id}.json`, JSON.stringify(record, null, 2));
  const filed = await fileRecord(patientId, record);
  return { record, filed: filed.statements };
}
