// Language state + nurse lines + UI chrome strings.
//
//   const { lang, script, setLang, setScript } = useLang();
//   nurse('Consent.record')                  → line in the current language + script
//   nurse('Turn.go', { name: 'Ravi', room: '204' })
//   t('Request a callback')                  → UI chrome (English in v1; table ready for more)
//   learnLanguage(text)                      → the first time a patient talks/types to Aarogya, switch the app to
//                                              the language they used (Vibha's requirement). Returns the result.
//
// State lives in a tiny module store (persisted to localStorage, and to /api/me for a signed-in patient), so any
// component calling useLang() re-renders when the language changes.
import { useSyncExternalStore, useCallback } from 'react';
import { nurseLine, NURSE_LINES } from './lines.js';
import { detectLanguage, LANGS, LANG_CODES, langName, langInfo, codeFromName } from './detect.js';
import { api, auth } from '../api.js';

const LS = 'aarogya.lang';

function readInitial() {
  try {
    const v = JSON.parse(localStorage.getItem(LS) || 'null');
    if (v && LANG_CODES.includes(v.lang)) return { lang: v.lang, script: v.script === 'native' ? 'native' : 'latin', learned: !!v.learned };
  } catch { /* ignore */ }
  return { lang: 'te', script: 'latin', learned: false };
}

let state = readInitial();
const subs = new Set();

function setState(patch, { persist = true } = {}) {
  const next = { ...state, ...patch };
  if (next.lang === state.lang && next.script === state.script && next.learned === state.learned) return;
  state = next;
  try { localStorage.setItem(LS, JSON.stringify(state)); } catch { /* ignore */ }
  if (typeof document !== 'undefined') document.documentElement.lang = state.lang;
  subs.forEach((fn) => fn());
  if (persist && auth.signedIn('patient')) {
    api.put('/api/me', { language: state.lang, script: state.script, langLearned: state.learned }, { role: 'patient' }).catch(() => {});
  }
}

export function getLang() {
  return state;
}

/** Called after sign-in / GET /api/me so the app follows the patient's saved language. */
export function syncLangFromUser(user) {
  if (!user || !LANG_CODES.includes(user.language)) return;
  setState({ lang: user.language, script: user.script === 'native' ? 'native' : 'latin', learned: !!user.langLearned }, { persist: false });
}

export function useLang() {
  const snap = useSyncExternalStore((fn) => { subs.add(fn); return () => subs.delete(fn); }, () => state, () => state);
  const setLang = useCallback((lang) => LANG_CODES.includes(lang) && setState({ lang, learned: true }), []);
  const setScript = useCallback((script) => setState({ script: script === 'native' ? 'native' : 'latin' }), []);
  return { lang: snap.lang, script: snap.script, learned: snap.learned, setLang, setScript, info: langInfo(snap.lang), name: langName(snap.lang) };
}

/** The nurse's line for `key` in the current language and script. */
export function nurse(key, vars = {}) {
  return nurseLine(key, { lang: state.lang, script: state.script, vars });
}

/** Hook form that re-renders on language change: const n = useNurse(); n('Consent.record'). */
export function useNurse() {
  const { lang, script } = useLang();
  return useCallback((key, vars = {}) => nurseLine(key, { lang, script, vars }), [lang, script]);
}

/**
 * The first time someone talks or types to Aarogya, switch the app to that language (and script).
 * Later lines never switch it again (the person can still change it on the Language screen).
 * Returns {lang, script, switched}.
 */
export function learnLanguage(text, { force = false } = {}) {
  const d = detectLanguage(text);
  if (!d) return { ...state, switched: false };
  if (state.learned && !force) return { ...state, switched: false };
  const switched = d.lang !== state.lang || d.script !== state.script;
  setState({ lang: d.lang, script: d.script, learned: true });
  return { ...d, switched };
}

// ---- UI chrome. English in v1; key = the English text, so t('Request a callback') just works.
const CHROME = { en: {} };

export function t(key, vars = {}) {
  const table = CHROME[state.lang] || CHROME.en;
  const s = table[key] ?? CHROME.en[key] ?? key;
  return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
}

/** Font stack for the current (or given) language, for text written in its native script. */
export function fontFor(lang = state.lang, script = state.script) {
  if (script !== 'native' || lang === 'en') return undefined;
  return `${langInfo(lang).font}, 'Poppins', 'Noto Sans', system-ui, sans-serif`;
}

export { LANGS, LANG_CODES, langName, langInfo, codeFromName, detectLanguage, NURSE_LINES };
