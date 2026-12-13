// The door between the app and the voice backend in voice-agent/ (a copy of ~/Projects/aarogya-voice, refreshed
// by scripts/sync-voice.sh; never edit the copy). Everything the app uses from it comes through here:
//
//   voiceOn()                    is the voice backend usable on this server (AI on, VOICE not off, copy present)
//   voiceUserId(patient)         the person's id in voice memory ('app_' + the app's patient id)
//   ensureVoiceUser(patient)     writes the small profile file the voice code reads, and tells memory about any
//                                change to name, age, sex, city or language made in the app
//   mods()                       the voice modules, loaded once (session, doctor's side, memory, nudges, …)
//   waitForFiling / setFiling    a new conversation waits for the last one's record to be filed (up to 30 s)
//   touchBackup()                ask for the voice data to be copied to the bucket soon
//
// Where the data lives: $DATA_DIR/voice (the voice code is told through AAROGYA_VOICE_DATA), so people's memory and
// records sit with the rest of the app's data, are copied to the bucket with it, and never end up inside the image.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config, ROOT, inMemory } from './config.js';
import { db } from './store.js';
import { scheduleBackup } from './backup.js';

const AGENT_DIR = path.join(ROOT, 'voice-agent');
const OLD = path.join(AGENT_DIR, 'data'); // where an older build kept voice data
const SUBDIRS = ['users', 'memory', 'records', 'sessions', 'nearby'];
const LANG_NAMES = { en: 'English', hi: 'Hindi', te: 'Telugu', ta: 'Tamil', kn: 'Kannada', ml: 'Malayalam', mr: 'Marathi', bn: 'Bengali', gu: 'Gujarati', pa: 'Punjabi', or: 'Odia', ur: 'Urdu' };

export const languageName = (code) => LANG_NAMES[code] || 'English';

export function voiceHome() {
  return inMemory() ? path.join(os.tmpdir(), `aarogya-voice-${config.port}`) : path.join(config.dataDir, 'voice');
}

export function voiceOn() {
  return config.ai && process.env.VOICE !== 'off' && fs.existsSync(path.join(AGENT_DIR, 'server', 'session.js'));
}

let homeReady = false;
/**
 * The voice code keeps its data wherever AAROGYA_VOICE_DATA says. It must be set before any of that code is loaded
 * (each file works out its folders when first loaded). Anything an older build left in voice-agent/data is moved over.
 */
export function ensureVoiceHome() {
  if (homeReady) return voiceHome();
  const home = voiceHome();
  for (const d of SUBDIRS) fs.mkdirSync(path.join(home, d), { recursive: true });
  process.env.AAROGYA_VOICE_DATA = home;
  let st = null;
  try { st = fs.lstatSync(OLD); } catch { /* not there */ }
  if (st && st.isSymbolicLink()) fs.unlinkSync(OLD);
  else if (st && st.isDirectory() && !inMemory()) {
    const move = (from, to) => {
      for (const name of fs.readdirSync(from)) {
        const a = path.join(from, name), b = path.join(to, name);
        if (fs.statSync(a).isDirectory()) { fs.mkdirSync(b, { recursive: true }); move(a, b); }
        else if (!fs.existsSync(b)) fs.copyFileSync(a, b);
      }
    };
    move(OLD, home);
    fs.rmSync(OLD, { recursive: true, force: true });
  }
  homeReady = true;
  return home;
}

let loaded = null;
/** The voice modules. Loaded after the data link exists, because each works out its folders when first loaded. */
export function mods() {
  if (!loaded) {
    ensureVoiceHome();
    const at = (f) => import(`../voice-agent/server/${f}`);
    loaded = Promise.all([at('session.js'), at('doctor.js'), at('memory/memory.js'), at('memory/nudges.js'), at('memory/prescription.js'),
      at('plugins.js'), at('records.js'), at('memory/views.js'), at('interpreter.js'), at('gcp.js'), at('time.js'), at('prompt.js'), at('users.js'), at('speak.js'), at('flash.js')])
      .then(([session, doctor, memory, nudges, prescription, plugins, records, views, interpreter, gcp, time, prompt, users, speak, flash]) =>
        ({ session, doctor, memory, nudges, prescription, plugins, records, views, interpreter, gcp, time, prompt, users, speak, flash }))
      .catch((e) => { loaded = null; console.error('[voice] could not load voice-agent:', e.message); throw e; });
  }
  return loaded;
}

export const voiceUserId = (patientOrId) => `app_${typeof patientOrId === 'string' ? patientOrId : patientOrId.id}`;
export const patientIdOf = (voiceId) => String(voiceId).replace(/^app_/, '');

/** The profile file the voice code reads for this person. Their health history is not here: that is in memory. */
function profileFor(patient) {
  const lang = LANG_NAMES[patient.language];
  const consults = db.consults.filter((c) => c.patientId === patient.id && !c.fixture);
  const day = (iso) => String(iso || new Date().toISOString()).slice(0, 10);
  const past = consults
    .filter((c) => c.intake?.concern && c.status === 'sent' && !c.voice)
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, 5);
  return {
    user_id: voiceUserId(patient),
    name: patient.name || '',
    likes_to_be_called: patient.name ? patient.name.split(' ')[0] : '',
    age: patient.age || null,
    sex: patient.sex || '',
    city: patient.address?.area || (patient.location?.label || '').split(',')[0] || '',
    likes_to_speak: lang ? (lang === 'English' ? ['English'] : [lang, 'English']) : [],
    conditions: [], medicines: [], allergies: [], lifestyle: {}, cares_for: [], visits: [], reports: [], notes: [],
    // Consults from before voice memory existed, brought in once by the voice code's own import.
    // Earlier app consults are NOT brought into memory: before 13 Dec their results were written by the stand-in
    // doctor from sample text, and Aarogya then asked people about illnesses they never had.
    conversations: [],
  };
}

/**
 * Make sure voice memory can load this person, and keep who they are in step with the app's profile.
 * language: an override for this conversation (the Talk screen's language chip).
 */
export async function ensureVoiceUser(patient, { language } = {}) {
  if (!voiceOn()) return null; // AI off (tests, a laptop without Google sign-in): nothing is written anywhere
  const home = ensureVoiceHome();
  // The language picked for one conversation shapes that conversation only (the file the voice code reads). What
  // memory is told is always the app's own profile, so a language chip is never filed as a change to the person.
  const saved = profileFor(patient);
  const user = language ? profileFor({ ...patient, language }) : saved;
  const file = path.join(home, 'users', `${user.user_id}.json`);
  const next = JSON.stringify(user, null, 1);
  let prev = null;
  try { prev = fs.readFileSync(file, 'utf8'); } catch { /* new */ }
  if (prev !== next) fs.writeFileSync(file, next);
  if (prev && prev !== next && voiceOn()) {
    try {
      const { memory } = await mods();
      memory.noteIdentity(saved.user_id, { name: saved.name, called: saved.likes_to_be_called, age: saved.age, sex: saved.sex, city: saved.city, language: saved.likes_to_speak.join(', ') });
    } catch (e) { console.error('[voice] profile change not filed:', e.message); }
  }
  return user;
}

/** Patients whose medicine reminders now come from memory (the nudges); the app's older reminder push skips them. */
export const memoryReminders = new Set();

const filing = new Map(); // voice id -> promise of the last conversation's record being written and filed
export function setFiling(vid, promise) {
  filing.set(vid, promise);
  promise.finally(() => { if (filing.get(vid) === promise) filing.delete(vid); touchBackup(); });
}
export function waitForFiling(vid, ms = 30000) {
  const p = filing.get(vid);
  return p ? Promise.race([p.catch(() => null), new Promise((r) => setTimeout(r, ms))]) : null;
}

export function touchBackup() {
  if (!inMemory()) scheduleBackup(config.dataDir, 5000);
}

/** Run fn for one person at a time (nudges: two ticks must not both send the same one). */
const busy = new Set();
export async function oneAtATime(key, fn) {
  if (busy.has(key)) return null;
  busy.add(key);
  try { return await fn(); } finally { busy.delete(key); }
}
