// JSON-file store. Created from server/seed on first start; works without a mounted volume
// (inside the container it simply lives in /app/data and resets when the container is recreated).
//
// Where it lives: DATA_DIR (default <repo>/data), in a file named after the port (store-3000.json),
// so several dev servers on different ports never share or overwrite one file. Tests can point
// DATA_DIR at a temporary folder. DATA_DIR=memory keeps everything in memory (nothing written).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SEED_DIR = path.join(here, 'seed');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(here, '..', 'data'));
const IN_MEMORY = (process.env.DATA_DIR || '').toLowerCase() === 'memory';
const DATA_FILE = path.join(DATA_DIR, `store-${Number(process.env.PORT) || 3000}.json`);
// Bump when the stored shape changes: an older file is replaced by fresh seed data on start.
const SCHEMA_VERSION = 4; // 4: doctor PINs, tokens, doses, ringing, Sunita's past visit (v3 accounts)

let db = null;

const readSeed = (name) => JSON.parse(fs.readFileSync(path.join(SEED_DIR, name), 'utf8'));

// Seed records carry `minutesAgo` instead of fixed dates so the demo queue always looks fresh.
function stamp(records) {
  const now = Date.now();
  return records.map(({ minutesAgo, ...r }) => ({ ...r, createdAt: new Date(now - (minutesAgo ?? 0) * 60000).toISOString() }));
}

// Doctor PINs: scrypt with a random 16-byte salt. Stored as { salt, hash } (hex).
export const SEED_PIN = '1234';
export function hashPinSync(pin) {
  const salt = crypto.randomBytes(16);
  return { salt: salt.toString('hex'), hash: crypto.scryptSync(String(pin), salt, 32).toString('hex') };
}

function buildFromSeed() {
  const now = Date.now();
  const built = {
    schemaVersion: SCHEMA_VERSION,
    // Seeded doctors "signed up" 30 days ago, so any doctor who signs up during the demo is newer.
    doctors: readSeed('doctors.json').map((d) => ({ createdAt: new Date(now - 30 * 86400000).toISOString(), ...d, pin: hashPinSync(SEED_PIN) })),
    patients: readSeed('patients.json'),
    visits: stamp(readSeed('visits.json')),
    prescriptions: stamp(readSeed('prescriptions.json')),
    checkins: stamp(readSeed('checkins.json')),
    alerts: stamp(readSeed('alerts.json')),
    tokens: [], // { hash: sha256(token) hex, kind: 'doctor'|'patient', subjectId, createdAt }
    doses: {}, // { [prescriptionId]: { [YYYY-MM-DD clinic date]: { morning|afternoon|night: 'taken'|'missed' } } }
    ringing: {}, // { [patientId]: { checkinId, prescriptionId, at } }
  };
  // Demo: Sunita's morning iron dose today is already taken, if the morning slot has started.
  const rx = built.prescriptions.find((p) => p.id === 'rx_seed_iron');
  if (rx) {
    const today = clinicDate(now);
    if (now >= slotTime(today, 'morning') - 3600000) built.doses[rx.id] = { [today]: { morning: 'taken' } };
  }
  return built;
}

// ---------- clinic-local time (CLINIC_TZ_OFFSET_MIN, default 330 = India), so a UTC container works ----------
export const tzOffsetMin = () => {
  const raw = process.env.CLINIC_TZ_OFFSET_MIN;
  return raw != null && raw.trim() !== '' && Number.isFinite(Number(raw)) ? Number(raw) : 330;
};
// "YYYY-MM-DD" of the clinic's local date at epoch ms `t`.
export const clinicDate = (t = Date.now()) => new Date(t + tzOffsetMin() * 60000).toISOString().slice(0, 10);
export const SLOT_HOURS = { morning: 8, afternoon: 14, night: 21 };
// Epoch ms of a dose slot on a clinic-local date.
export function slotTime(date, slot) {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d, SLOT_HOURS[slot]) - tzOffsetMin() * 60000;
}
// Whole clinic-local days from date a to date b (both "YYYY-MM-DD").
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

export function loadStore() {
  if (IN_MEMORY) {
    db = buildFromSeed();
    console.log('[store] DATA_DIR=memory: demo data kept in memory only');
    return db;
  }
  try {
    db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (db.schemaVersion !== SCHEMA_VERSION) throw new Error('old schema');
    db.tokens ??= [];
    db.doses ??= {};
    db.ringing ??= {};
    console.log(`[store] loaded ${DATA_FILE}`);
  } catch (err) {
    const old = err.message === 'old schema';
    db = buildFromSeed();
    save();
    console.log(`[store] ${old ? 'replaced an older-format' : 'created'} ${DATA_FILE} from seed`);
  }
  return db;
}

export function resetStore() {
  db = buildFromSeed();
  save();
  return db;
}

// Atomic write (temp file + rename). If the disk is read-only we keep working in memory.
export function save() {
  if (IN_MEMORY) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${DATA_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) {
    console.warn(`[store] could not write ${DATA_FILE} (${err.code || err.message}); continuing in memory`);
  }
}

export const newId = (prefix) => `${prefix}_${crypto.randomBytes(5).toString('hex')}`;

export const getDb = () => db;

// ---------- lookups ----------
export const doctors = () => db.doctors;
// Routing: among the department's doctors, the one with the fewest visits created in the last 12 hours;
// ties go to the newest sign-up, so a doctor who has just signed up receives the department's next patient.
// `language` is accepted for future use (preferring a doctor who speaks it) but does not change the choice yet.
const RECENT_MS = 12 * 60 * 60 * 1000;
export function routeDoctor(department, language = null) { // eslint-disable-line no-unused-vars
  const candidates = db.doctors.filter((d) => d.department === department);
  if (!candidates.length) return null;
  const since = new Date(Date.now() - RECENT_MS).toISOString();
  const load = new Map(candidates.map((d) => [d.id, 0]));
  for (const v of db.visits) if (load.has(v.doctorId) && v.createdAt >= since) load.set(v.doctorId, load.get(v.doctorId) + 1);
  return [...candidates].sort((a, b) => load.get(a.id) - load.get(b.id) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
}
export const doctorForDepartment = (dept, language = null) => routeDoctor(dept, language);
export const isRecent = (iso, ms = RECENT_MS) => Boolean(iso) && Date.now() - Date.parse(iso) <= ms;
export const getDoctor = (id) => db.doctors.find((d) => d.id === id) || null;
export const getPatient = (id) => db.patients.find((p) => p.id === id) || null;
export const getVisit = (id) => db.visits.find((v) => v.id === id) || null;
export const getPrescription = (id) => (id ? db.prescriptions.find((p) => p.id === id) || null : null);
export const prescriptionsForPatient = (patientId) =>
  db.prescriptions.filter((p) => p.patientId === patientId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
export const visitsForPatient = (patientId) =>
  db.visits.filter((v) => v.patientId === patientId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
export const prescriptionsForVisit = (visitId) => db.prescriptions.filter((p) => p.visitId === visitId);
export const checkinsForPrescription = (rxId) =>
  db.checkins.filter((c) => c.prescriptionId === rxId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
export const checkinsForVisit = (visitId) =>
  db.checkins.filter((c) => c.visitId === visitId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

// Indian mobile numbers: 10 digits starting with 6-9, optionally written with +91 / 91 / 0 in front.
// Returns the 10 digits, or null if it is not a valid mobile number.
export function normalisePhone(raw) {
  if (!raw) return null;
  let digits = String(raw).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

// "9845000022" -> "98450 00022", the way people say and read Indian mobile numbers.
export const formatPhone = (digits) => (digits && digits.length === 10 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits || null);

// The phone number is the patient ID.
export const findPatientByPhone = (phone) => db.patients.find((p) => p.phone === phone) || null;

// `name` is the Latin-script name; `nameNative` the name as the patient said it (only kept when different).
export function upsertPatient({ phone, name, nameNative, language }) {
  const id = phone || newId('anon');
  const native = nameNative && nameNative !== name ? nameNative : null;
  let p = getPatient(id);
  if (!p) {
    p = { id, name: name || null, nameNative: native, age: null, phone: phone || null, languages: language ? [language] : [], conditions: [] };
    db.patients.push(p);
  } else {
    if (name && !p.name) {
      p.name = name;
      p.nameNative = native;
    }
    if (language && !p.languages.includes(language)) p.languages.push(language);
  }
  return p;
}

// Queue tokens: a two-letter department code and a running number, e.g. GM-014.
export const DEPARTMENT_CODES = {
  'General Medicine': 'GM', Gastroenterology: 'GE', Dermatology: 'DE', Gynaecology: 'GY', Orthopaedics: 'OR', Cardiology: 'CA',
  ENT: 'EN', Paediatrics: 'PA', Psychiatry: 'PS', Neurology: 'NE', Pulmonology: 'PU',
};
export function nextToken(department) {
  const code = DEPARTMENT_CODES[department] || 'GM';
  const used = db.visits.map((v) => v.token).filter((t) => t && t.startsWith(`${code}-`)).map((t) => parseInt(t.slice(code.length + 1), 10) || 0);
  return `${code}-${String(Math.max(0, ...used) + 1).padStart(3, '0')}`;
}

export function insert(collection, record) {
  db[collection].push(record);
  save();
  return record;
}
