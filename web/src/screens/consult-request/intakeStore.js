// The intake conversation (Talk / TypeChat) kept outside React, so leaving the screen for Add report, Emergency or
// the language chip, or a reload, does not start the talk again. Mirrors consult-call/patientCall.js: a module
// store, here also copied to sessionStorage so a reload keeps it.
//
//   loadIntake(screen, cid)        → { lines | history, at } or null    screen: 'talk' | 'type'; cid: the consult
//                                                                         being corrected ("Something is wrong"), or null
//   saveIntake(screen, cid, patch) → merges patch into that conversation
//   clearIntake(screen?, cid?)     → drop one conversation, or all of them (no arguments)
//   startFreshIntake()             → a new talk from Home / History: forget the old ones
//   resumeScripted({ from, ... })  → the scripted talk again from line `from` (same timing as voice/adapter.js)
import { intakeScript, sampleIntake } from '../../voice/scripts.js';

const KEY = 'aarogya.intake';
const MAX_AGE = 60 * 60 * 1000; // an hour-old half-talk is not resumed

let mem = null; // { [slot]: { ...state, at } }

function slot(screen, cid) { return cid ? `${screen}:${cid}` : screen; }

function all() {
  if (mem) return mem;
  try { mem = JSON.parse(sessionStorage.getItem(KEY) || 'null') || {}; } catch { mem = {}; }
  return mem;
}

function persist() {
  try {
    if (mem && Object.keys(mem).length) sessionStorage.setItem(KEY, JSON.stringify(mem));
    else sessionStorage.removeItem(KEY);
  } catch { /* private mode: the in-memory copy still covers leaving and coming back */ }
}

export function loadIntake(screen, cid = null) {
  const s = all()[slot(screen, cid)];
  if (!s) return null;
  if (Date.now() - (s.at || 0) > MAX_AGE) {
    clearIntake(screen, cid);
    return null;
  }
  return s;
}

export function saveIntake(screen, cid, patch) {
  const m = all();
  const k = slot(screen, cid);
  m[k] = { ...(m[k] || {}), ...patch, at: Date.now() };
  persist();
}

export function clearIntake(screen, cid = null) {
  const m = all();
  if (!screen) mem = {};
  else delete m[slot(screen, cid)];
  persist();
}

/** Home / History "Talk to Aarogya" / "Type instead": a new talk starts empty. */
export function startFreshIntake() {
  const m = all();
  for (const k of Object.keys(m)) if (!k.includes(':')) delete m[k];
  persist();
}

/**
 * The scripted conversation, picking up at line `from` (the lines before it are already on screen).
 * Same options, callbacks and timing as the scripted intake in voice/adapter.js.
 */
export function resumeScripted({ from = 0, language = 'te', script = 'latin', name = 'Ravi', onLine, onListening, onDone, speed = 1 }) {
  const lines = intakeScript(language, script, name);
  const timers = [];
  let stopped = false;
  let t = 400 / speed;
  for (let i = from; i < lines.length; i += 1) {
    const line = lines[i];
    const words = line.text.split(/\s+/).length;
    if (line.who === 'patient') {
      timers.push(setTimeout(() => !stopped && onListening && onListening(true), t));
      t += (700 + words * 260) / speed;
    }
    timers.push(setTimeout(() => {
      if (stopped) return;
      if (line.who === 'patient' && onListening) onListening(false);
      onLine && onLine({ ...line, index: i });
    }, t));
    t += (line.who === 'nurse' ? 900 + words * 180 : 500) / speed;
  }
  timers.push(setTimeout(() => {
    if (!stopped) onDone && onDone(sampleIntake(language, script, name));
  }, t + 600 / speed));
  return {
    mode: 'scripted',
    stop() {
      stopped = true;
      timers.forEach(clearTimeout);
      onListening && onListening(false);
    },
    finish() {
      if (stopped) return;
      stopped = true;
      timers.forEach(clearTimeout);
      for (let i = from; i < lines.length; i += 1) onLine && onLine({ ...lines[i], index: i, instant: true });
      onDone && onDone(sampleIntake(language, script, name));
    },
  };
}
