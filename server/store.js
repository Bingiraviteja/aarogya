// JSON store: one file per port (DATA_DIR/store-<PORT>.json), or in memory when DATA_DIR=memory.
// Flows use the small helpers below (find/insert/patch) and call emit() from events.js for live updates.
import { scheduleBackup } from './backup.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, inMemory } from './config.js';
import { seedData } from './seed.js';
import { emit } from './events.js';

export let db = null;
let saveTimer = null;
const resetHooks = new Set();

function storeFile() {
  return path.join(config.dataDir, `store-${config.port}.json`);
}

export function filesDir() {
  return path.join(config.dataDir, 'files');
}

export function load() {
  if (!inMemory()) {
    fs.mkdirSync(filesDir(), { recursive: true });
    const f = storeFile();
    if (fs.existsSync(f)) {
      try {
        db = JSON.parse(fs.readFileSync(f, 'utf8'));
        migrate();
        return db;
      } catch (e) {
        console.error('[store] could not read store, reseeding', e.message);
      }
    }
  }
  db = seedData();
  saveNow();
  return db;
}

function migrate() {
  const fresh = seedData();
  for (const k of Object.keys(fresh)) if (db[k] === undefined) db[k] = fresh[k];
}

export function save() {
  if (inMemory()) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 150);
}

export function saveNow() {
  if (inMemory() || !db) return;
  clearTimeout(saveTimer);
  const f = storeFile();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + '.tmp', JSON.stringify(db, null, 1));
  fs.renameSync(f + '.tmp', f);
  scheduleBackup(config.dataDir);
}

/** Register a callback run on /api/demo/reset (sim timers use it to cancel). */
export function onReset(fn) {
  resetHooks.add(fn);
}

export function reset() {
  const keep = { vapid: db?.vapid, pushSubs: db?.pushSubs || [], sessions: db?.sessions || {}, patients: db?.patients || [], doctors: db?.doctors || [] };
  for (const fn of resetHooks) try { fn(); } catch (e) { console.error(e); }
  db = seedData();
  // People who signed up stay (their sign-ins would otherwise point at nobody and throw them back to the start).
  for (const p of keep.patients) if (!db.patients.some((x) => x.id === p.id)) db.patients.push(p);
  for (const d of keep.doctors) {
    const seeded = db.doctors.find((x) => x.id === d.id);
    if (!db.doctors.some((x) => x.id === d.id)) db.doctors.push(d);
  }
  // Keep push keys, subscriptions and sign-ins so phones stay connected through a demo reset.
  db.vapid = keep.vapid;
  db.pushSubs = keep.pushSubs;
  db.sessions = keep.sessions;
  saveNow();
  return db;
}

export function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

export function nowIso() {
  return new Date().toISOString();
}

// ---- generic helpers ----
export function list(name) {
  return db[name];
}
export function find(name, id) {
  return db[name].find((x) => x.id === id) || null;
}
export function insert(name, doc) {
  db[name].push(doc);
  save();
  return doc;
}
export function patch(name, id, changes) {
  const doc = find(name, id);
  if (!doc) return null;
  Object.assign(doc, changes);
  save();
  return doc;
}
export function remove(name, id) {
  const i = db[name].findIndex((x) => x.id === id);
  if (i >= 0) db[name].splice(i, 1);
  save();
}

// ---- typed getters ----
export const getPatient = (id) => find('patients', id);
export const getDoctor = (id) => find('doctors', id);
export const getHospital = (id) => find('hospitals', id);
export const getStore = (id) => find('stores', id);
export const getConsult = (id) => find('consults', id);
export const getOrder = (id) => find('orders', id);

export function getSession(token) {
  return (token && db.sessions[token]) || null;
}

export function createSession(role, userId) {
  const token = crypto.randomBytes(18).toString('base64url');
  db.sessions[token] = { role, userId, createdAt: nowIso() };
  saveNow(); // a sign-in must survive a crash or restart in the next instant
  return token;
}

/** Who should hear about a consult: its patient and its doctor. */
export function consultAudience(c) {
  return [c.patientId, c.doctorId];
}

/** Emit a consult event to its patient + doctor (+ desk for visits). */
export function emitConsult(c, type, data = {}, extra = []) {
  const to = [...consultAudience(c), ...extra];
  if (c.type === 'visit') to.push('desk');
  emit(to, { type, consultId: c.id, data: { status: c.status, ...data } });
}

export { emit };
