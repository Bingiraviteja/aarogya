// Detect the language (and script) someone is using from a line they typed or said.
// Plain JS: imported by the web app and by the server (server/ai.js fallback).

export const LANGS = [
  { code: 'en', name: 'English', native: 'English', font: "'Poppins', 'Noto Sans', sans-serif" },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', font: "'Noto Sans Devanagari', sans-serif" },
  { code: 'te', name: 'Telugu', native: 'తెలుగు', font: "'Noto Sans Telugu', sans-serif" },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்', font: "'Noto Sans Tamil', sans-serif" },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', font: "'Noto Sans Kannada', sans-serif" },
  { code: 'bn', name: 'Bengali', native: 'বাংলা', font: "'Noto Sans Bengali', sans-serif" },
  { code: 'mr', name: 'Marathi', native: 'मराठी', font: "'Noto Sans Devanagari', sans-serif" },
];

export const LANG_CODES = LANGS.map((l) => l.code);

export function langName(code) {
  return (LANGS.find((l) => l.code === code) || LANGS[0]).name;
}

export function langInfo(code) {
  return LANGS.find((l) => l.code === code) || LANGS[0];
}

/** Map a spoken or typed language name ("Telugu", "తెలుగు", "hindi") to a code. */
export function codeFromName(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  for (const l of LANGS) {
    if (n === l.code || n.includes(l.name.toLowerCase()) || n.includes(l.native.toLowerCase())) return l.code;
  }
  if (/telug/.test(n)) return 'te';
  if (/hind/.test(n)) return 'hi';
  if (/tamil|thamizh/.test(n)) return 'ta';
  if (/kannad/.test(n)) return 'kn';
  if (/bengal|bangla/.test(n)) return 'bn';
  if (/marath/.test(n)) return 'mr';
  if (/eng/.test(n)) return 'en';
  return null;
}

const RANGES = [
  ['te', /[ఀ-౿]/g],
  ['kn', /[ಀ-೿]/g],
  ['ta', /[஀-௿]/g],
  ['bn', /[ঀ-৿]/g],
  ['hi', /[ऀ-ॿ]/g],
];

// Romanised words that give a language away in code-mixed typing ("Rendu rojula nunchi fever undi").
const WORDS = {
  te: ['undi', 'ledu', 'ledhu', 'ayyindi', 'cheppandi', 'garu', 'emi', 'emaina', 'unnayi', 'unnaya', 'rojula', 'rojulu', 'nunchi',
    'jalubu', 'konchem', 'kuda', 'chesthanu', 'kavali', 'nenu', 'meeku', 'avunu', 'sare', 'entha', 'daggu', 'naaku', 'naku',
    'vachindi', 'chala', 'baaga', 'ippudu', 'repu', 'cheyyi', 'cheyandi', 'levu', 'undhi', 'jwaram', 'noppi', 'tala', 'kadupu', 'haa'],
  hi: ['hai', 'hain', 'nahi', 'nahin', 'kya', 'mujhe', 'mera', 'meri', 'raha', 'rahi', 'aur', 'bhi', 'thoda', 'thodi', 'kuch',
    'dard', 'bukhar', 'haan', 'din', 'se', 'ho', 'gaya', 'gayi', 'khansi', 'sardi', 'sar', 'pet', 'kal', 'abhi', 'theek'],
  ta: ['irukku', 'illa', 'enna', 'aachu', 'naala', 'konjam', 'sollunga', 'aama', 'vendam', 'romba', 'irumal', 'enakku',
    'kaichal', 'vali', 'thalai', 'naal', 'paathingala', 'sari'],
  mr: ['aahe', 'ahe', 'nahi', 'mala', 'maza', 'majha', 'khup', 'divas', 'tap', 'dukhte'],
  en: ['the', 'and', 'is', 'have', 'has', 'i', 'my', 'for', 'days', 'day', 'since', 'with', 'no', 'yes', 'it', 'am', 'a', 'of',
    'little', 'cough', 'pain', 'fever', 'cold', 'headache', 'what', 'not', 'nothing', 'two', 'three', 'body'],
};

/**
 * detectLanguage("Rendu rojula nunchi fever undi") → { lang: 'te', script: 'latin' }
 * detectLanguage("రెండు రోజుల నుంచి") → { lang: 'te', script: 'native' }
 * Returns null when there is nothing to go on.
 */
export function detectLanguage(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  let best = null;
  let bestN = 0;
  for (const [code, re] of RANGES) {
    const n = (s.match(re) || []).length;
    if (n > bestN) { best = code; bestN = n; }
  }
  if (best && bestN >= 2) {
    if (best === 'hi' && /(आहे|नाही|माझ|मला|खूप)/.test(s)) best = 'mr';
    return { lang: best, script: 'native' };
  }
  const words = s.toLowerCase().replace(/[^a-z\s']/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const score = { te: 0, hi: 0, ta: 0, mr: 0, en: 0 };
  for (const w of words) {
    for (const code of Object.keys(WORDS)) if (WORDS[code].includes(w)) score[code] += code === 'en' ? 0.6 : 1;
  }
  const ranked = Object.entries(score).sort((a, b) => b[1] - a[1]);
  if (ranked[0][1] === 0) return { lang: 'en', script: 'latin' };
  const lang = ranked[0][0];
  return { lang, script: 'latin' };
}
