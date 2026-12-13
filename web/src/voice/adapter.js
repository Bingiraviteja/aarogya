// The Talk seam. The live voice nurse (Gemini Live, built in ~/Projects/aarogya-voice by another session) mounts
// here later. Until then a scripted conversation plays: the wireframe's lines for the chosen language.
//
//   const session = startIntake({
//     language: 'te', script: 'latin', name: 'Ravi',
//     onLine: ({ who, text }) => ...,          // each line as it is "spoken" ('nurse' | 'patient')
//     onListening: (bool) => ...,             // true while the patient is "speaking"
//     onDone: (intake) => ...,                // {concern, since, fever, also, bpSugar, language, transcript}
//     onEmergency: () => ...,                 // the live agent calls this on red flags (scripted: never)
//   });
//   session.stop();
//
// Contract for the live client that replaces this: same options, same callbacks, same intake shape. Set
// window.AAROGYA_VOICE = { startIntake } (or replace this module's export) and the Talk screen uses it.
import { intakeScript, sampleIntake } from './scripts.js';
import { startLiveIntake } from './live.js';

// Live = the Gemini Live nurse from ~/Projects/aarogya-voice (copied into voice-agent/, bridged by
// server/voice-live.js). Used when the server says voice is on; ?voice=scripted forces the scripted one.
let liveStatus = null;
export function voiceLive() {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (new URLSearchParams(location.search).get('voice') === 'scripted') return Promise.resolve(false);
  if (!liveStatus) liveStatus = fetch('/api/voice/status').then((r) => r.json()).then((j) => !!j.live).catch(() => false);
  return liveStatus;
}

export function startIntake(opts) {
  if (typeof window !== 'undefined' && window.AAROGYA_VOICE && typeof window.AAROGYA_VOICE.startIntake === 'function') {
    return window.AAROGYA_VOICE.startIntake(opts);
  }
  if (!opts.live) return scriptedIntake(opts);
  // Live, falling back to the scripted conversation if the mic is blocked or the server cannot start voice.
  let current = null;
  current = startLiveIntake({
    ...opts,
    onFail: (reason) => {
      opts.onFallback && opts.onFallback(reason);
      current = scriptedIntake(opts);
    },
  });
  return {
    get mode() { return current.mode; },
    stop: () => current.stop(),
    finish: () => current.finish(),
    // Live only (no-ops in the scripted conversation): hold to talk, the "turn on sound" button, wake on a tap.
    hold: (down) => current.hold && current.hold(down),
    soundOn: () => current.soundOn && current.soundOn(),
    wake: () => current.wake && current.wake(),
  };
}

function scriptedIntake({ language = 'te', script = 'latin', name = 'Ravi', onLine, onListening, onDone, speed = 1 }) {
  const lines = intakeScript(language, script, name);
  const timers = [];
  let stopped = false;
  let t = 400 / speed;
  lines.forEach((line, i) => {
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
  });
  timers.push(setTimeout(() => {
    if (stopped) return;
    const intake = sampleIntake(language, script, name);
    onDone && onDone(intake);
  }, t + 600 / speed));
  return {
    mode: 'scripted',
    stop() {
      stopped = true;
      timers.forEach(clearTimeout);
      onListening && onListening(false);
    },
    /** Skip to the end (used by "Type" fallbacks and tests). */
    finish() {
      if (stopped) return;
      stopped = true;
      timers.forEach(clearTimeout);
      lines.forEach((l, i) => onLine && onLine({ ...l, index: i, instant: true }));
      onDone && onDone(sampleIntake(language, script, name));
    },
  };
}
