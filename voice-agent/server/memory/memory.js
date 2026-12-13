// The patient's memory. One patient per account: the person who talks to Aarogya is the patient.
//
//   Layer 1  evidence     the records in data/records/<patient>/ (server/records.js). Never edited.
//   Layer 2  statements   data/memory/<patient>/statements.jsonl. One fact per line: what kind of fact, the thing it
//                         is about (key), who said it, their words, how far to trust it. Only ever appended.
//   Layer 3  chart        rebuilt from the statements by code every time it is needed (buildChart). Nothing is
//                         stored in the chart that is not in a statement, so it can always be rebuilt and explained.
//
// A model (prompt/memory_filer.md) decides only where each item belongs and reads out its structure (kind, key,
// timing). The facts themselves (names, strengths, quotes) are copied by code from the record.
//
// Trust, highest first. A statement replaces what is there only if its trust is at least as high:
//   our doctor, signed (5) > our doctor, said on the call (4.5) > a prescription from outside (4)
//   > the patient correcting something (3) > the patient saying something (2) > Aarogya's own reading (1)
import { readFileSync, appendFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { flash } from '../flash.js';
import { SCRIBE_MODEL } from '../gcp.js';
import { listRecords } from '../records.js';
import { medicineDoubt } from '../medicines.js';
import { DATA } from '../paths.js';

const DIR = `${DATA}memory/`;
const FILER = readFileSync(fileURLToPath(new URL('../../prompt/memory_filer.md', import.meta.url)), 'utf8');
// booked: something Aarogya itself did (a fact, not an opinion). settled: an open item the person has closed.
export const TRUST = { doctor_signed: 5, booked: 5, settled: 5, doctor: 4.5, outside_doctor: 4, patient_correction: 3, patient: 2, aarogya: 1 };
const RECORDS = `${DATA}records/`;
const KINDS = ['identity', 'condition', 'medicine_order', 'medicine_use', 'allergy', 'test_advised', 'advice', 'follow_up', 'care_team', 'preference', 'routine', 'habit', 'goal', 'note'];

// ---- layer 2: the statement log ----

const fileFor = (id) => `${DIR}${id}/statements.jsonl`;
export function readStatements(patientId) {
  if (!existsSync(fileFor(patientId))) return [];
  return readFileSync(fileFor(patientId), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
function append(patientId, statements) {
  mkdirSync(`${DIR}${patientId}/`, { recursive: true });
  for (const s of statements) appendFileSync(fileFor(patientId), JSON.stringify(s) + '\n');
}
const keyOf = (s) => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// ---- one thing, one name ----
// Whether "sugar" and "diabetes", or "thyroid issue" and "thyroid problem", or "Dolo" and "Dolo 650" are the same
// entry must not depend on a model choosing the same words twice. Code reduces every name to a plain core
// (everyday words mapped to one name, filler words and strengths dropped) and reuses the existing entry's key when
// the cores match. Opposites are kept apart on purpose (high BP and low BP; hypo- and hyperthyroid).
const FILLER = new Set(['problem', 'problems', 'issue', 'issues', 'condition', 'disease', 'disorder', 'trouble', 'complaint', 'chronic', 'type', 'ii', 'mellitus', 'the', 'of', 'a', 'an', 'my', 'has', 'have', 'with',
  'tablet', 'tablets', 'tab', 'cap', 'capsule', 'capsules', 'syrup', 'syp', 'medicine', 'medication', 'mg', 'mcg', 'ml', 'gm', 'iu']);
const SAME = [
  ['diabetes', 'sugar', 'diabetic', 'diabetes sugar', 'sugar diabetes', 'madhumeh', 'madhumeha', 'sakkare kayile', 'sakkarai', 'blood sugar'],
  ['high bp', 'bp', 'high blood pressure', 'blood pressure', 'hypertension', 'pressure'],
  ['thyroid', 'thyroid gland'],
  ['high cholesterol', 'cholesterol', 'lipids', 'high lipids'],
  ['asthma', 'wheezing'],
  ['acidity', 'gas', 'gastric', 'acid reflux', 'gastritis'],
  ['pcos', 'pcod', 'polycystic ovaries'],
];
export function coreName(kind, key) {
  const words = keyOf(key).split(' ').filter((w) => w && !FILLER.has(w));
  if (kind.startsWith('medicine')) return words.filter((w) => !/^\d+([.,]\d+)?k?$/.test(w)).join(' ') || keyOf(key);
  const phrase = words.filter((w) => !/^\d+$/.test(w)).join(' ');
  for (const g of SAME) if (g.includes(phrase)) return g[0];
  return phrase || keyOf(key);
}
const family = (kind) => (kind.startsWith('medicine') ? 'medicine' : kind);
// The key to file under: an existing entry's key if it is the same thing, otherwise the given key.
function sameThingKey(kind, key, items) {
  if (!['condition', 'medicine_order', 'medicine_use', 'allergy'].includes(kind)) return key;
  const core = coreName(kind, key);
  const hit = items.find((x) => family(x.kind) === family(kind) && x.key === key) || items.find((x) => family(x.kind) === family(kind) && coreName(x.kind, x.key) === core);
  return hit && hit.kind === kind ? hit.key : hit ? hit.key : key;
}

// ---- from a record to items (code): what could be worth remembering, in the record's own words ----

function itemsFrom(record) {
  const items = [], add = (o) => items.push({ quote: '', hint: '', ...o });
  const facts = (who) => { for (const f of record.stated_facts || []) if (f.quote_found) add({ text: f.fact, quote: f.quote, said_by: who, trust: 'patient' }); };

  if (record.kind === 'aarogya_consultation' || record.kind === 'conversation') {
    // Patient only: a conversation about someone else is kept as a record but teaches nothing about the patient.
    if (record.for_whom && record.for_whom.toLowerCase() !== 'self') return [];
    facts('patient');
    // What they said about a nudge (keep it, stop it, another time) is filed as it is, by code.
    for (const n of record.nudge_feedback || []) if (n.quote_found) add({ text: `${n.nudge}: ${n.decision}${n.new_time ? ` at ${n.new_time}` : ''}`, quote: n.quote, said_by: 'patient', trust: 'patient_correction',
      force: { kind: 'nudge_setting', action: 'assert', key: n.nudge }, value: { decision: n.decision, new_time: n.new_time || '' } });
    for (const t of record.consultation?.already_tried || []) add({ text: `For "${record.consultation.main_concern_english}", has tried: ${t}`, said_by: 'patient', trust: 'patient', hint: 'medicine_use' });
  }
  if (record.kind === 'doctor_consultation' || record.kind === 'outside_prescription' || record.kind === 'doctor_amendment') {
    const outside = record.kind === 'outside_prescription';
    const who = outside ? 'outside_doctor' : 'doctor';
    const c = record.consultation || {}, rx = record.prescription || {};
    const signed = !outside && rx.status === 'signed';
    if (c.what_doctor_said_it_is?.text) add({ text: c.what_doctor_said_it_is.text, quote: c.what_doctor_said_it_is.quote, said_by: who, trust: who, hint: 'condition' });
    for (const m of rx.medicines || []) add({
      text: [m.name, m.strength].filter(Boolean).join(' ') + `: ${[m.how_much, m.when, m.for_how_long && `for ${m.for_how_long}`].filter(Boolean).join(', ') || 'how to take it was not said'}` + (m.special_instructions ? `. ${m.special_instructions}` : '') + ` (${m.change})`,
      quote: m.quote, said_by: who, trust: signed ? 'doctor_signed' : who, hint: `medicine_order, action ${m.change === 'stopped' ? 'stop' : 'assert'}`,
      value: { name: m.name, strength: m.strength, how_much: m.how_much, when_text: m.when, for_how_long_text: m.for_how_long, what_for: m.what_it_is_for, special: m.special_instructions, change: m.change, heard_clearly: m.heard_clearly !== false, doubt: m.doubt || '', as_written: outside ? m.quote : '' },
      force: { kind: 'medicine_order', action: m.change === 'stopped' ? 'stop' : 'assert' }, replaces: m.replaces_name ? [m.replaces_name] : [],
    });
    for (const t of rx.tests_advised || []) add({ text: `${t.name}${t.when ? `, ${t.when}` : ''}${t.why ? ` (${t.why})` : ''}`, quote: t.quote, said_by: who, trust: who, force: { kind: 'test_advised', action: 'assert' } });
    for (const a of c.advice || []) add({ text: a, said_by: who, trust: who, force: { kind: 'advice', action: 'assert' } });
    const f = c.follow_up || {};
    if (f.when) add({ text: `Come back ${f.when}${f.with_whom ? `, ${f.with_whom}` : ''}${f.come_sooner_if ? `. Sooner if: ${f.come_sooner_if}` : ''}`, said_by: who, trust: who, force: { kind: 'follow_up', action: 'assert' } });
    if (c.referral) add({ text: `Referred to ${c.referral.name}: ${c.referral.reason}`, said_by: who, trust: who, force: { kind: 'follow_up', action: 'assert' } });
    // A correction: the earlier entry is closed (refuted or replaced) and, if the doctor gave one, the right fact is recorded.
    for (const x of c.corrections || []) if (x.quote_found) {
      const wrong = `this corrects an earlier belief: "${x.what_was_known}" (${x.what_doctor_said}).`;
      if (x.right_fact) add({ text: x.right_fact, quote: x.quote, said_by: who, trust: who, correction: x.what_doctor_said,
        hint: `${wrong} File the right fact under its own key and put the key of every entry this makes wrong in replaces_keys${x.kind === 'changed' ? ' (if it is the same thing changed, reuse its key and leave replaces_keys empty)' : ''}.` });
      else add({ text: x.what_was_known, quote: x.quote, said_by: who, trust: who, correction: x.what_doctor_said,
        hint: `${wrong} Nothing replaces it: reuse the wrong entry's kind and key, with action ${x.kind === 'not_true' ? 'refute' : 'stop'}.` });
    }
    if (record.doctor && record.doctor !== 'Doctor') add({ text: `${record.doctor}${record.department?.name ? `, ${record.department.name}` : ''}${outside ? ' (outside doctor)' : ''}`, said_by: 'aarogya', trust: 'doctor', force: { kind: 'care_team', action: 'assert' } });
    if (!outside) facts('patient');
  }
  return items;
}

// ---- statements written by code alone (nothing for a model to decide) ----
//   appointment  a visit Aarogya booked: who, when (the real time), how
//   open_item    what a conversation left unfinished
//   and the closing of any open thing (an open item, a test, a follow-up) that a later conversation settled
function codeStatements(record) {
  if (record.for_whom && record.for_whom.toLowerCase() !== 'self') return [];
  const out = [], base = { at: record.created_at, date: record.effective_date || record.date, record_id: record.record_id, source: record.kind, label: '', quote: '', replaces_keys: [], missing: '', unsure: '' };
  const b = record.booking;
  if (b?.at) out.push({ ...base, id: randomUUID().slice(0, 8), kind: 'appointment', key: keyOf(`${b.doctor} ${b.at}`), action: 'assert', said_by: 'aarogya', trust_label: 'booked', trust: TRUST.booked,
    text: `${b.doctor}, ${b.department || ''}, ${b.mode}`, value: { at: b.at, doctor: b.doctor, mode: b.mode, department: b.department || '', department_id: b.department_id || '', reason: b.reason || '', booking_id: b.booking_id } });
  for (const x of record.settled || []) if (x.quote_found && x.kind && x.key != null) out.push({ ...base, id: randomUUID().slice(0, 8), kind: x.kind, key: x.key, action: 'stop', said_by: 'patient', trust_label: 'settled', trust: TRUST.settled,
    text: x.text, quote: x.quote, value: { settled_how: x.how } });
  // "The fever went in three days", "I stopped that vitamin": the entry is closed with their words. A health problem
  // closes outright; a medicine they were taking on their own stops; a medicine a doctor ordered is NOT closed by the
  // patient's word (it is kept beside the order for the doctor and for Aarogya to raise).
  for (const x of record.no_longer || []) if (x.quote_found && x.kind && x.key) {
    const settle = x.kind === 'condition';
    out.push({ ...base, id: randomUUID().slice(0, 8), kind: x.kind, key: x.key, action: 'stop', said_by: 'patient', trust_label: settle ? 'settled' : 'patient_correction', trust: settle ? TRUST.settled : TRUST.patient_correction,
      text: x.what, quote: x.quote, value: { settled_how: 'they said it is over' } });
  }
  for (const c of record.cancelled_visits || []) out.push({ ...base, id: randomUUID().slice(0, 8), kind: 'appointment', key: keyOf(`${c.doctor} ${c.at}`), action: 'stop', said_by: 'aarogya', trust_label: 'booked', trust: TRUST.booked,
    text: `${c.doctor}, ${c.mode || ''}`, value: { settled_how: 'cancelled at their request' } });
  if (record.open_thread && (record.kind === 'aarogya_consultation' || record.kind === 'conversation')) out.push({ ...base, id: randomUUID().slice(0, 8), kind: 'open_item', key: keyOf(record.open_thread).slice(0, 60), action: 'assert', said_by: 'aarogya', trust_label: 'aarogya', trust: TRUST.aarogya, text: record.open_thread, value: {} });
  return out;
}

// ---- filing: one model call per record ----

const S = { type: 'STRING' };
const FILE_SCHEMA = { type: 'OBJECT', required: ['items'], properties: { items: { type: 'ARRAY', items: { type: 'OBJECT',
  required: ['i', 'label', 'kind', 'key', 'action', 'replaces_keys', 'missing', 'unsure', 'times', 'food', 'duration_days', 'as_needed', 'as_needed_when', 'activity', 'can_remind', 'how_often', 'anchor', 'due_in_days', 'moment', 'clock', 'lasting'],
  properties: {
    i: { type: 'INTEGER' }, kind: { type: 'STRING', enum: KINDS }, key: S, action: { type: 'STRING', enum: ['assert', 'stop', 'refute'] },
    label: S, replaces_keys: { type: 'ARRAY', items: S }, missing: S, unsure: S,
    times: { type: 'ARRAY', items: { type: 'STRING', enum: ['morning', 'afternoon', 'evening', 'night', 'bedtime'] } },
    food: { type: 'STRING', enum: ['before_food', 'after_food', 'with_food', 'empty_stomach', 'not_said'] },
    duration_days: { type: 'INTEGER' }, as_needed: { type: 'BOOLEAN' }, as_needed_when: S,
    activity: S, can_remind: { type: 'BOOLEAN' }, how_often: { type: 'STRING', enum: ['daily', 'few_times_a_week', 'weekly', 'once', 'not_said'] }, anchor: S,
    due_in_days: { type: 'INTEGER' },
    lasting: { type: 'STRING', enum: ['long_term', 'short_term', 'not_said'] },
    moment: { type: 'STRING', enum: ['wake', 'breakfast', 'lunch', 'dinner', 'sleep', 'walk', 'work_start', 'work_end', 'other'] }, clock: S,
  } } } } };

function memoryIndex(chart) {
  const rows = [];
  for (const it of chart.all) if (it.kind !== 'note') rows.push(`- ${it.kind} · key "${it.key}" · ${it.status}: ${it.text}`);
  return rows.join('\n') || 'Nothing is in the memory yet.';
}

// Files one record into the patient's memory. Returns the statements written (empty if already filed or nothing to file).
export async function fileRecord(patientId, record) {
  const existing = readStatements(patientId);
  if (existing.some((s) => s.record_id === record.record_id && s.kind !== 'signature')) return { statements: [], skipped: 'already filed' };
  const items = itemsFrom(record), byCode = codeStatements(record);
  if (!items.length) { append(patientId, byCode); return { statements: byCode, ...(byCode.length ? {} : { skipped: 'nothing about the patient to file' }) }; }
  const chart = buildChart(patientId, existing, new Date(record.created_at));
  // Fixed instructions first (system), then this patient's memory and this record's items.
  const prompt = `Conversation date: ${record.date}\n\nThe patient's memory as it stands:\n${memoryIndex(chart)}\n\nItems to file:\n${items.map((it, i) => `${i + 1}. [said by ${it.said_by}] ${it.text}${it.quote ? `\n   their words: "${it.quote}"` : ''}${it.hint ? `\n   note: ${it.hint}` : ''}`).join('\n')}`;
  const r = await flash({ system: FILER, prompt, schema: FILE_SCHEMA, temperature: 0, noThinking: true });
  const filed = new Map();
  for (const x of r.json.items || []) filed.set(x.i, [...(filed.get(x.i) || []), x]);
  const out = [];
  items.forEach((it, idx) => {
    const entries = filed.get(idx + 1) || [{ kind: 'note', key: '', action: 'assert', replaces_keys: [], missing: '', unsure: 'the filer returned nothing for this item' }];
    // An item the code already placed (a prescribed medicine, a test, advice) is one entry, whatever the model returned.
    for (const m of it.force ? entries.slice(0, 1) : entries) {
      const kind = it.force?.kind || m.kind, action = it.force?.action || m.action;
      const value = { ...(it.value || {}) };
      if (kind.startsWith('medicine')) Object.assign(value, { times: m.times || [], food: m.food && m.food !== 'not_said' ? m.food : '', duration_days: m.duration_days || 0, as_needed: !!m.as_needed, as_needed_when: m.as_needed_when || '' });
      if (kind === 'advice' || kind === 'goal') Object.assign(value, { activity: m.activity || '', can_remind: !!m.can_remind, how_often: m.how_often && m.how_often !== 'not_said' ? m.how_often : '', anchor: m.anchor || '' });
      if (kind === 'follow_up' || kind === 'test_advised') value.due_in_days = m.due_in_days ?? -1;
      if (kind === 'condition') value.lasting = m.lasting === 'short_term' ? 'short_term' : m.lasting === 'long_term' ? 'long_term' : '';
      if (kind === 'routine') Object.assign(value, { moment: m.moment || 'other', clock: /^\d{1,2}:\d{2}$/.test(m.clock || '') ? m.clock.padStart(5, '0') : '' });
      const named = kind === 'note' ? '' : keyOf(it.force?.key) || keyOf(m.key) || keyOf(it.value?.name) || keyOf(it.text).slice(0, 40);
      const key = kind === 'note' ? '' : sameThingKey(kind, named, [...chart.all, ...out]);
      out.push({
        id: randomUUID().slice(0, 8), at: record.created_at, date: record.effective_date || record.date, record_id: record.record_id, source: record.kind,
        kind, key, action, label: it.force ? '' : (m.label || '').trim(),
        text: it.text, quote: it.quote, said_by: it.said_by, trust_label: it.trust, trust: TRUST[it.trust],
        // A correction names the entries it closes; each name is matched to the real entry the same way.
        replaces_keys: [...(m.replaces_keys || []), ...(it.replaces || [])].map(keyOf).filter(Boolean).map((k) => (chart.all.find((x) => x.key === k) || chart.all.find((x) => ['condition', 'medicine_use', 'medicine_order', 'allergy'].includes(x.kind) && coreName(x.kind, x.key) === coreName(x.kind, k)))?.key || k).filter((k) => k !== key), missing: m.missing || '', unsure: [m.unsure, it.value?.doubt && `not clear: ${it.value.doubt}`,
          // A medicine the person named themselves: if the name looks misheard, Aarogya should ask them to read it off the strip.
          kind === 'medicine_use' && !it.value?.doubt && medicineDoubt(m.label || it.value?.name || '')].filter(Boolean).join('; '), value, ...(it.correction ? { correction: it.correction } : {}),
      });
    }
  });
  out.push(...byCode);
  append(patientId, out);
  return { statements: out, usage: { model: SCRIBE_MODEL, prompt_tokens: r.usage?.promptTokenCount || 0, cached_tokens: r.usage?.cachedContentTokenCount || 0 } };
}

// A person who already had a saved profile (name, conditions, medicines, past conversations) from before this memory
// existed: bring it in once, by code. The profile itself is kept as the evidence record every statement points to.
export function importProfile(user) {
  const id = user.user_id;
  if (readStatements(id).length || !(user.name || user.conditions?.length || user.medicines?.length || user.conversations?.length)) return 0;
  const earliest = [...(user.conversations || []), ...(user.visits || [])].map((x) => x.date).sort()[0] || new Date().toISOString().slice(0, 10);
  const at = `${earliest}T00:00:00.000Z`, rid = `${earliest}_profile_import`;
  mkdirSync(`${RECORDS}${id}/`, { recursive: true });
  const saveRec = (r) => writeFileSync(`${RECORDS}${id}/${r.record_id}.json`, JSON.stringify(r, null, 2));
  saveRec({ record_id: rid, kind: 'profile_import', user_id: id, created_at: at, date: earliest, profile: user });
  const out = [], st = (kind, key, text, extra = {}) => out.push({ id: randomUUID().slice(0, 8), at, date: earliest, record_id: rid, source: 'profile_import', kind, key: keyOf(key), action: 'assert', label: '', text, quote: '',
    said_by: 'patient', trust_label: 'patient', trust: TRUST.patient, replaces_keys: [], missing: '', unsure: '', value: {}, ...extra });
  if (user.name) st('identity', 'name', user.name);
  if (user.likes_to_be_called) st('identity', 'called', user.likes_to_be_called);
  if (user.age) st('identity', 'age', String(user.age));
  if (user.sex) st('identity', 'sex', user.sex);
  if (user.city) st('identity', 'city', user.city);
  if (user.likes_to_speak?.length) st('identity', 'language', user.likes_to_speak.join(', '));
  for (const c of user.conditions || []) st('condition', c.name.replace(/\(.*?\)/g, ''), `${c.name}${c.since ? `, since ${c.since}` : ''}${c.note ? ` (${c.note})` : ''}`);
  for (const m of user.medicines || []) {
    const d = (m.dose || '').toLowerCase(), times = [];
    if (/morning|breakfast/.test(d)) times.push('morning'); if (/afternoon|lunch/.test(d)) times.push('afternoon'); if (/evening/.test(d)) times.push('evening'); if (/night|dinner/.test(d)) times.push('night'); if (/bedtime|before sleep/.test(d)) times.push('bedtime');
    const food = /empty stomach/.test(d) ? 'empty_stomach' : /after (breakfast|lunch|dinner|food|meal)/.test(d) ? 'after_food' : /before (breakfast|lunch|dinner|food|meal)/.test(d) ? 'before_food' : '';
    const [name, ...rest] = m.name.split(' ');
    st('medicine_use', name, `${m.name}: ${m.dose}${m.for ? `, for ${m.for}` : ''}${m.since ? `, since ${m.since}` : ''}`, { value: { name, strength: rest.join(' '), when_text: m.dose, what_for: m.for || '', times, food, duration_days: 0, as_needed: false } });
  }
  for (const a of user.allergies || []) st('allergy', a.replace(/\(.*?\)/g, ''), a);
  for (const [k, v] of Object.entries(user.lifestyle || {})) if (v) st('habit', k, k === 'other' ? v : `${k}: ${v}`);
  for (const c of user.cares_for || []) out.push({ ...out[0], id: randomUUID().slice(0, 8), kind: 'note', key: '', text: `Looks after their ${c.relation}, ${c.name}${c.age ? `, ${c.age}` : ''}${c.note ? ` (${c.note})` : ''}`, value: {} });
  for (const v of user.visits || []) { saveRec({ record_id: `${v.date}_past_visit_${keyOf(v.doctor || 'doctor').replace(/ /g, '')}`, kind: 'past_visit', user_id: id, created_at: `${v.date}T06:00:00.000Z`, date: v.date, doctor: v.doctor || '', department: { name: v.department }, summary: v.summary });
    if (v.doctor) st('care_team', v.doctor, `${v.doctor}, ${v.department.replace(/_/g, ' ')}`); }
  for (const c of user.conversations || []) saveRec({ record_id: `${c.date}_conversation_import`, kind: 'conversation', user_id: id, created_at: `${c.date}T05:00:00.000Z`, date: c.date, for_whom: 'self', conversation_kind: 'question', summary: c.summary, open_thread: c.open_thread || '', stated_facts: [], imported: true });
  append(id, out.filter((x) => x.kind === 'note' || x.key));
  return out.length;
}

// The app's own profile screen changed who the person is (name, called, age, sex, city, language): they stated it
// there, so it is filed by code as their statement. Only what differs from memory is written. A person with no
// memory yet is left to importProfile, which brings the whole profile in on their first conversation.
export function noteIdentity(patientId, fields, now = new Date()) {
  const all = readStatements(patientId);
  if (!all.length) return 0;
  const known = buildChart(patientId, all, now).identity, at = now.toISOString(), out = [];
  for (const key of ['name', 'called', 'age', 'sex', 'city', 'language']) {
    const text = fields[key] == null ? '' : String(fields[key]).trim();
    if (!text || (known[key]?.text || '').trim().toLowerCase() === text.toLowerCase()) continue;
    out.push({ id: randomUUID().slice(0, 8), at, date: at.slice(0, 10), record_id: `${at.slice(0, 10)}_app_profile`, source: 'app_profile', kind: 'identity', key, action: 'assert', label: '', text, quote: '',
      said_by: 'patient', trust_label: 'patient_correction', trust: TRUST.patient_correction, replaces_keys: [], missing: '', unsure: '', value: {} });
  }
  if (out.length) append(patientId, out);
  return out.length;
}

// A visit the app booked on its own screens (a hospital slot the person picked, not one Aarogya booked while
// talking): filed by code, the same statement a booking inside a conversation makes.
export function noteAppointment(patientId, b, now = new Date()) {
  if (!b?.at || !b.doctor) return 0;
  const key = keyOf(`${b.doctor} ${b.at}`);
  // Already held and still open: nothing to add. Closed before (done, cancelled): this is a new booking.
  const same = readStatements(patientId).filter((s) => s.kind === 'appointment' && s.key === key);
  if (same.length && same.at(-1).action !== 'stop') return 0;
  const at = now.toISOString();
  append(patientId, [{ id: randomUUID().slice(0, 8), at, date: at.slice(0, 10), record_id: `${at.slice(0, 10)}_app_booking`, source: 'app_booking', kind: 'appointment', key, action: 'assert', label: '', quote: '',
    said_by: 'aarogya', trust_label: 'booked', trust: TRUST.booked, replaces_keys: [], missing: '', unsure: '',
    text: `${b.doctor}, ${b.department || ''}, ${b.mode}`, value: { at: b.at, doctor: b.doctor, mode: b.mode, department: b.department || '', department_id: b.department_id || '', reason: b.reason || '', booking_id: b.booking_id || '' } }]);
  return 1;
}

// A visit the app booked is over (the doctor signed) or was cancelled on the app's screens: it is no longer coming,
// whatever its booked time says. Found by its booking id, so a doctor's name filled in later does not matter.
export function closeAppointment(patientId, bookingId, how = 'the visit happened', now = new Date()) {
  if (!bookingId) return 0;
  const open = readStatements(patientId).filter((s) => s.kind === 'appointment' && s.value?.booking_id === bookingId);
  if (!open.length || open.some((s) => s.action === 'stop')) return 0;
  const at = now.toISOString(), first = open[0];
  append(patientId, [{ id: randomUUID().slice(0, 8), at, date: at.slice(0, 10), record_id: `${at.slice(0, 10)}_app_booking`, source: 'app_booking', kind: 'appointment', key: first.key, action: 'stop', label: '', quote: '',
    said_by: 'aarogya', trust_label: 'booked', trust: TRUST.booked, replaces_keys: [], missing: '', unsure: '', text: first.text, value: { settled_how: how } }]);
  return 1;
}

// A reminder the person asked Aarogya for in a conversation ("remind me at 10 pm to take my tablet"): what, the
// time (HH:MM, India time), daily or once (with the date). Filed by code at once, so Aarogya can confirm it.
export function noteReminder(patientId, r, now = new Date()) {
  const what = String(r?.what || '').trim(), time = String(r?.time || '').trim();
  if (!what || !/^\d{2}:\d{2}$/.test(time)) return null;
  const repeat = r.repeat === 'once' ? 'once' : 'daily';
  const on = repeat === 'once' && /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') ? r.date : '';
  const key = keyOf(`reminder ${what}`).slice(0, 60);
  const at = now.toISOString();
  const s = { id: randomUUID().slice(0, 8), at, date: at.slice(0, 10), record_id: `${at.slice(0, 10)}_reminder`, source: 'conversation_tool', kind: 'reminder', key, action: 'assert', label: '', quote: r.quote || '',
    said_by: 'patient', trust_label: 'patient', trust: TRUST.patient, replaces_keys: [], missing: '', unsure: '',
    text: `${what}, at ${time}${repeat === 'once' ? (on ? ` on ${on}` : ' once') : ' every day'}`, value: { activity: what, clock: time, repeat, on } };
  append(patientId, [s]);
  return s;
}

// The doctor has signed a prescription: its medicines become active orders.
export function recordSignature(patientId, recordId, doctor, now = new Date()) {
  append(patientId, [{ id: randomUUID().slice(0, 8), at: now.toISOString(), date: now.toISOString().slice(0, 10), record_id: recordId, kind: 'signature', signed_by: doctor }]);
}

// ---- layer 3: the chart, rebuilt from statements ----

const MED = new Set(['medicine_order', 'medicine_use']);

export function buildChart(patientId, statements = readStatements(patientId), now = new Date()) {
  const items = new Map(); // "kind:key" -> item
  const signed = new Set(statements.filter((s) => s.kind === 'signature' && s.at <= now.toISOString()).map((s) => s.record_id));
  // Memory as of `now`: nothing dated later is counted (this is what lets the dashboard look at any past day).
  const nowIso = now.toISOString();
  const sorted = statements.filter((s) => s.kind !== 'signature' && s.at <= nowIso).sort((a, b) => a.at.localeCompare(b.at));
  const snap = (it) => ({ date: it.updated, text: it.text, status: it.status, said_by: it.said_by, trust_label: it.trust_label, record_id: it.record_id, quote: it.quote });
  const find = (kind, key) => items.get(`${kind}:${key}`) || (MED.has(kind) ? items.get(`${kind === 'medicine_order' ? 'medicine_use' : 'medicine_order'}:${key}`) : null);

  for (const s0 of sorted) {
    const s = { ...s0 };
    // A signature confirms what is on the prescription, including a name that had been flagged as possibly misheard.
    if (s.kind === 'medicine_order' && s.trust_label === 'doctor' && signed.has(s.record_id)) { s.trust_label = 'doctor_signed'; s.trust = TRUST.doctor_signed; s.value = { ...s.value, heard_clearly: true }; s.unsure = ''; }
    const statusFor = () => (s.action === 'refute' ? 'refuted' : s.action === 'stop' ? 'stopped'
      : s.kind === 'medicine_order' && s.trust_label === 'doctor' ? 'draft' : 'active');

    // A correction closes every entry it names. Each stays in the chart as "corrected", with who corrected it, and
    // now carries that authority, so a lower-trust repeat ("I have sugar") cannot reopen it.
    for (const rk of s.replaces_keys || []) {
      for (const old of [...items.values()].filter((x) => x.key === rk && ['active', 'draft'].includes(x.status) && s.trust >= x.trust)) {
        old.history.push(snap(old)); old.status = 'refuted'; old.ended = s.date; old.trust = s.trust;
        old.ended_by = { record_id: s.record_id, said_by: s.said_by, text: s.correction || s.text, quote: s.quote };
      }
    }

    const k = s.kind === 'note' ? `note:${s.id}` : `${s.kind}:${s.key}`;
    const cur = items.get(k);
    const fresh = () => ({ kind: s.kind, key: s.key, text: s.label || s.text, said: s.text, status: statusFor(), said_by: s.said_by, trust: s.trust, trust_label: s.trust_label,
      since: cur?.since || s.date, updated: s.date, record_id: s.record_id, quote: s.quote, value: s.value || {}, missing: s.missing, unsure: s.unsure,
      outside: s.said_by === 'outside_doctor', history: cur ? [...cur.history, snap(cur)] : [], also_said: cur?.also_said || [], reviewed_by_doctor: cur?.reviewed_by_doctor });
    if (!cur) items.set(k, fresh());
    else if (s.trust >= cur.trust) {
      const next = fresh();
      if (next.status !== 'active' && next.status !== 'draft') { next.ended = s.date; next.ended_by = { record_id: s.record_id, said_by: s.said_by, text: s.text, quote: s.quote }; if (s.action !== 'assert') { next.text = cur.text; next.value = { ...cur.value, ...(s.value?.settled_how ? { settled_how: s.value.settled_how } : {}) }; next.kept_trust = cur.trust_label; } if (s.trust_label === 'settled') next.status = 'settled'; }
      items.set(k, next);
    } else {
      // Lower trust than what is there: it does not change the entry, but it is kept beside it so it can be raised.
      cur.also_said.push({ date: s.date, said_by: s.said_by, text: s.text, quote: s.quote, record_id: s.record_id });
    }
  }

  const all = [...items.values()];
  const today = now.toISOString().slice(0, 10);
  const addDays = (d, n) => new Date(new Date(d).getTime() + n * 864e5).toISOString().slice(0, 10);
  for (const it of all) {
    if (it.kind === 'medicine_order' && ['active', 'draft'].includes(it.status) && it.value.duration_days > 0) {
      it.value.until = addDays(it.since, it.value.duration_days - 1); // the last day it is taken: 3 days from the 12th ends on the 14th
      if (it.value.until < today && it.status === 'active') it.status = 'completed';
    }
    // A short illness (a viral fever, a cold, a sprain) is not a health problem for ever: two weeks after it was last
    // mentioned it moves to "recent illnesses", unless a doctor or the person brings it up again.
    if (it.kind === 'condition' && it.status === 'active' && it.value.lasting === 'short_term' && addDays(it.updated, 14) < today) { it.status = 'past'; it.ended = addDays(it.updated, 14); }
    if ((it.kind === 'follow_up' || it.kind === 'test_advised') && it.value.due_in_days >= 0) it.value.due = addDays(it.updated, it.value.due_in_days);
  }
  // Reconcile what the patient says they take with what doctors ordered (same medicine = same first word of the key).
  // Ordered and current: the order is the entry to show. Stopped by a doctor: the patient's entry is stopped too.
  // Neither: it stays on the list, marked as not reviewed by any doctor here, to raise at the next consultation.
  const first = (k) => k.split(' ')[0];
  for (const use of all.filter((x) => x.kind === 'medicine_use' && x.status === 'active')) {
    const orders = all.filter((x) => x.kind === 'medicine_order' && first(x.key) === first(use.key)).sort((a, b) => b.updated.localeCompare(a.updated));
    const o = orders[0];
    if (!o) { use.not_reviewed_by_doctor = true; continue; }
    if (['active', 'draft'].includes(o.status)) {
      use.status = 'covered_by_order';
      // "Continue as before": the doctor gave no timing, so the order keeps the timing the patient described.
      if (!(o.value.times || []).length && (use.value.times || []).length) { o.value.times = use.value.times; o.value.food = o.value.food || use.value.food; o.value.timing_from_patient = true; }
    }
    else if (o.status === 'stopped' && o.updated >= use.updated) { use.status = 'stopped'; use.ended = o.ended || o.updated; use.ended_by = o.ended_by || { record_id: o.record_id, said_by: o.said_by, text: o.text, quote: o.quote }; }
    else use.not_reviewed_by_doctor = true;
  }
  const of = (kind, ...st) => all.filter((x) => x.kind === kind && (st.length ? st.includes(x.status) : true));
  const none = all.find((x) => x.kind === 'allergy' && x.key === 'none' && x.status === 'active');
  const allergyItems = of('allergy', 'active').filter((x) => x.key !== 'none');

  // Consultations come straight from the evidence: one thread per consultation, Aarogya's half and the doctor's half.
  const threads = new Map(), conversations = [];
  let lastTalk = null, lastDoctor = null; // the most recent conversation with Aarogya, and with a doctor, with their exact time
  const timeline = [];                    // everything that has happened, in order, one short line each
  const firstSentence = (t) => (t || '').split(/(?<=[.!?])\s/)[0];
  for (const r of listRecords(patientId).filter((x) => x.created_at <= now.toISOString())) {
    if (r.created_at <= now.toISOString()) {
      const names = (r.prescription?.medicines || []).filter((m) => m.change !== 'stopped').map((m) => m.name).join(', ');
      const what = r.kind === 'aarogya_consultation' ? `talked to Aarogya about ${r.for_whom && r.for_whom.toLowerCase() !== 'self' ? `their ${r.for_whom}: ` : ''}${(r.consultation.main_concern_english || '').replace(/\.$/, '').toLowerCase()}${r.emergency ? '; emergency help was raised' : r.booking ? `; booked ${r.booking.doctor}, ${r.booking.when}` : r.consultation.department?.told_person ? `; told to see ${r.consultation.department.name}, did not book` : ''}`
        : r.kind === 'conversation' ? `talked to Aarogya: ${firstSentence(r.summary)}`
        : r.kind === 'doctor_consultation' ? `doctor's consultation${r.doctor ? ` with ${r.doctor}` : ''}${r.consultation.what_doctor_said_it_is?.text ? `: ${r.consultation.what_doctor_said_it_is.text}` : ''}${names ? `; medicines: ${names}` : ''}${r.consultation.follow_up?.when ? `; to come back ${r.consultation.follow_up.when}` : ''}${r.prescription.status === 'signed' ? '' : ' (prescription not signed yet)'}`
        : r.kind === 'outside_prescription' ? `added a prescription from ${r.doctor || 'an outside doctor'}${names ? `: ${names}` : ''}`
        : r.kind === 'past_visit' ? `saw ${r.doctor || 'a doctor'}: ${firstSentence(r.summary)}` : null;
      if (what) timeline.push({ at: r.created_at, time_known: !r.imported && r.kind !== 'past_visit', what });
      if ((r.kind === 'aarogya_consultation' || r.kind === 'conversation') && (!lastTalk || r.created_at > lastTalk.at))
        lastTalk = { at: r.created_at, time_known: !r.imported, about: r.consultation?.main_concern_english || '', summary: r.summary, open_thread: r.open_thread || '', for_whom: r.for_whom || 'self',
          ended_with: r.emergency ? 'an emergency alert' : r.booking ? `a visit booked with ${r.booking.doctor}, ${r.booking.when}` : r.consultation?.department?.told_person ? `being told to see ${r.consultation.department.name}, no booking made` : '' };
      if (r.kind === 'doctor_consultation' && (!lastDoctor || r.created_at > lastDoctor.at)) lastDoctor = { at: r.created_at, time_known: true, doctor: r.doctor, summary: r.summary };
    }
    if (r.kind === 'conversation' && (!r.for_whom || r.for_whom.toLowerCase() === 'self')) conversations.push({ date: r.date, summary: r.summary, open_thread: r.open_thread || '' });
    if (r.kind === 'past_visit') threads.set(r.record_id, { consultation_id: r.record_id, date: r.date, concern: `Visit to ${r.doctor || 'a doctor'}`, department: (r.department?.name || '').replace(/_/g, ' '), doctor: r.doctor, doctor_summary: r.summary });
    if (!r.consultation_id) continue;
    const t = threads.get(r.consultation_id) || { consultation_id: r.consultation_id, date: r.date };
    if (r.kind === 'aarogya_consultation') Object.assign(t, { for_whom: r.for_whom, concern: r.consultation.main_concern_english, department: r.consultation.department?.name, urgency: r.consultation.urgency, aarogya_summary: r.summary, not_covered: r.consultation.not_covered, open_thread: r.open_thread, booking: r.booking });
    if (r.kind === 'doctor_consultation') Object.assign(t, { doctor: r.doctor, doctor_summary: r.summary, doctor_said: r.consultation.what_doctor_said_it_is?.text, prescription_status: r.prescription.status, doctor_date: r.date });
    threads.set(r.consultation_id, t);
  }
  conversations.sort((a, b) => b.date.localeCompare(a.date));
  for (const x of all) if (x.kind === 'appointment' && x.status === 'stopped') x.status = 'cancelled';

  return {
    patient_id: patientId, as_of: now.toISOString(), all,
    identity: Object.fromEntries(of('identity', 'active').map((x) => [x.key, x])),
    conditions: of('condition', 'active'), past_illnesses: all.filter((x) => x.kind === 'condition' && ['past', 'settled'].includes(x.status)),
    medicines: { prescribed: of('medicine_order', 'active', 'draft'), says_takes: of('medicine_use', 'active'), past: all.filter((x) => MED.has(x.kind) && ['stopped', 'completed', 'refuted'].includes(x.status)) },
    allergies: { state: allergyItems.length ? 'listed' : none ? 'none_known' : 'not_asked', items: allergyItems },
    tests_advised: of('test_advised', 'active'), advice: of('advice', 'active'), follow_ups: of('follow_up', 'active'), goals: of('goal', 'active'),
    care_team: of('care_team', 'active'), preferences: of('preference', 'active'), routine: of('routine', 'active'), habits: of('habit', 'active'), notes: of('note', 'active'),
    corrected: all.filter((x) => ['refuted'].includes(x.status)),
    // Visits Aarogya booked. One that has passed stays "to ask about" until a doctor's consultation follows it.
    appointments: of('appointment', 'active').map((x) => ({ ...x, when: x.value.at,
      state: x.value.at > now.toISOString() ? 'upcoming' : lastDoctor && lastDoctor.at >= x.value.at ? 'happened' : 'past' })).sort((a, b) => a.when.localeCompare(b.when)),
    open_items: of('open_item', 'active'), settled: all.filter((x) => x.status === 'settled'),
    nudge_settings: of('nudge_setting', 'active'), reminders: of('reminder', 'active'), conversations, last_talk: lastTalk, last_doctor: lastDoctor, timeline: timeline.sort((a, b) => a.at.localeCompare(b.at)),
    consultations: [...threads.values()].filter((t) => !t.for_whom || t.for_whom.toLowerCase() === 'self').sort((a, b) => b.date.localeCompare(a.date)),
  };
}
