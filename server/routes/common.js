import { hasKey } from '../sarvam.js';
import { hasLLM } from '../providers/llm.js';

// SPEC: every key-dependent endpoint answers 503 {"error":"key_not_set"} when no key is configured.
// requireKey guards the routes that need the language model (any configured provider);
// requireSpeech guards speech-to-text and text-to-speech (Sarvam).
export function requireKey(req, res, next) {
  if (!hasLLM()) return res.status(503).json({ error: 'key_not_set' });
  next();
}
export function requireSpeech(req, res, next) {
  if (!hasKey()) return res.status(503).json({ error: 'key_not_set' });
  next();
}

// Wraps async handlers so thrown errors reach the Express error handler.
export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const isLangCode = (code) => typeof code === 'string' && /^[a-z]{2,3}-[A-Z]{2}$/.test(code);

// Used only when the model fails twice in a row: a short apology so the conversation can continue.
const APOLOGY = {
  'hi-IN': 'माफ़ कीजिए, मुझसे एक छोटी सी गड़बड़ हो गई। कृपया अपनी बात एक बार फिर से बताइए।',
  'kn-IN': 'ಕ್ಷಮಿಸಿ, ನನ್ನ ಕಡೆ ಸ್ವಲ್ಪ ತೊಂದರೆ ಆಯಿತು. ದಯವಿಟ್ಟು ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
  'ta-IN': 'மன்னிக்கவும், என் பக்கம் ஒரு சிறிய கோளாறு. தயவுசெய்து மீண்டும் ஒருமுறை சொல்ல முடியுமா?',
  'te-IN': 'క్షమించండి, నా వైపు చిన్న సమస్య వచ్చింది. దయచేసి మళ్ళీ ఒకసారి చెప్తారా?',
  'bn-IN': 'দুঃখিত, আমার দিকে একটু সমস্যা হয়েছে। আপনি কি আর একবার বলবেন?',
  'mr-IN': 'माफ करा, माझ्याकडून थोडी अडचण आली. कृपया पुन्हा एकदा सांगाल का?',
  'ml-IN': 'ക്ഷമിക്കണം, എന്റെ ഭാഗത്ത് ചെറിയൊരു പ്രശ്നം ഉണ്ടായി. ഒന്നുകൂടി പറയാമോ?',
  'gu-IN': 'માફ કરશો, મારી બાજુથી થોડી તકલીફ થઈ. કૃપા કરીને ફરી એક વાર કહેશો?',
  'en-IN': 'Sorry, something went wrong on my side. Could you please say that once more?',
};
export const apology = (lang) => APOLOGY[lang] || APOLOGY['en-IN'];

// Indian-script letters in a text, as a set of block names (Latin letters are always allowed,
// because code-mixed speech keeps English words in English).
// The danda (।, U+0964/5) is shared by Bengali, Odia, Punjabi and others, so it does not count as Devanagari.
const BLOCKS = [
  ['devanagari', /[\u0900-\u0963\u0966-\u097F]/], ['bengali', /[\u0980-\u09FF]/], ['gurmukhi', /[\u0A00-\u0A7F]/],
  ['gujarati', /[\u0A80-\u0AFF]/], ['odia', /[\u0B00-\u0B7F]/], ['tamil', /[\u0B80-\u0BFF]/],
  ['telugu', /[\u0C00-\u0C7F]/], ['kannada', /[\u0C80-\u0CFF]/], ['malayalam', /[\u0D00-\u0D7F]/], ['arabic', /[\u0600-\u06FF]/],
];
const BLOCK_FOR = {
  'hi-IN': 'devanagari', 'mr-IN': 'devanagari', 'ne-IN': 'devanagari', 'bn-IN': 'bengali', 'as-IN': 'bengali',
  'pa-IN': 'gurmukhi', 'gu-IN': 'gujarati', 'od-IN': 'odia', 'ta-IN': 'tamil', 'te-IN': 'telugu', 'kn-IN': 'kannada',
  'ml-IN': 'malayalam', 'ur-IN': 'arabic',
};
const blocksIn = (text) => BLOCKS.filter(([, re]) => re.test(text)).map(([name]) => name);

// Checks that patient-facing text is written in the script of its declared language:
// a Hindi reply must contain Devanagari, and no field may drift into another language's script.
export function scriptProblem(texts, language) {
  const want = BLOCK_FOR[language] || null; // null: a Latin-script language such as English or French
  for (const [field, text] of Object.entries(texts)) {
    if (!text) continue;
    const found = blocksIn(text);
    if (want && field === 'reply' && !found.includes(want)) return `"language" is ${language} but "reply" is not written in that language's own script; write it in ${language} in its native script`;
    const stray = found.filter((b) => b !== want);
    if (stray.length) return `"${field}" is written in ${stray.join('/')} script, which does not match the reply language ${language}; write every patient-facing field in the patient's language`;
  }
  return null;
}

// The recogniser is reliable on full sentences (it is only shaky on one-word answers). If the patient
// clearly spoke an Indian language or English and the model answered in a different Indian language,
// that is a slip worth one retry. Replies in a non-Indian language (fr-FR etc.) are allowed, because
// the recogniser labels most foreign speech as en-IN.
export function languageProblem(replyLang, heard, confidence, said) {
  // The frontend may not forward the confidence; a tagged full sentence is then trusted.
  const c = typeof confidence === 'number' ? confidence : 0.9;
  if (!heard || !replyLang || c < 0.8) return null;
  if (said.split(/\s+/).filter(Boolean).length < 3) return null;
  if (!replyLang.endsWith('-IN') || replyLang === heard) return null;
  return `the patient's last message was clearly in ${heard}, but "language" is ${replyLang}; reply in the patient's language`;
}

// Most Indian scripts belong to one language, so if the model wrote Kannada but labelled it gu-IN
// (it sometimes copies a mis-detected hint), fix the label rather than ask for a Gujarati reply.
const LANG_FOR_BLOCK = { bengali: 'bn-IN', gurmukhi: 'pa-IN', gujarati: 'gu-IN', odia: 'od-IN', tamil: 'ta-IN', telugu: 'te-IN', kannada: 'kn-IN', malayalam: 'ml-IN', arabic: 'ur-IN' };
// Likewise an all-Latin reply to a patient heard speaking English is English, whatever the label says.
export function correctLanguageLabel(reply, language, sessionLanguage, heard = null) {
  const found = blocksIn(reply || '');
  if (!found.length && BLOCK_FOR[language] && heard && !BLOCK_FOR[heard]) return heard;
  if (found.length !== 1 || BLOCK_FOR[language] === found[0]) return language;
  if (found[0] === 'devanagari') return BLOCK_FOR[sessionLanguage] === 'devanagari' ? sessionLanguage : 'hi-IN';
  return LANG_FOR_BLOCK[found[0]] || language;
}

// ---------- checks added in version 2 ----------

// Speech recognition may write digits in an Indian script (९८४५...). Convert them to ASCII digits.
const DIGIT_ZEROS = [0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66, 0x0660, 0x06f0];
export function asciiDigits(text) {
  return String(text || '').replace(/[٠-٩۰-۹०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯]/g, (ch) => {
    const cp = ch.codePointAt(0);
    const zero = DIGIT_ZEROS.find((z) => cp >= z && cp <= z + 9);
    return String(cp - zero);
  });
}

// Finds a phone-like number in what the patient just said (a run of 6+ digits, allowing spaces or
// hyphens between groups) and says whether it is a valid Indian mobile number. Null if there is none.
export function phoneCheck(text, normalisePhone, formatPhone) {
  const runs = (asciiDigits(text).match(/\+?\d[\d\s-]*\d/g) || []).map((r) => r.replace(/\D/g, '')).filter((d) => d.length >= 6);
  if (!runs.length) return null;
  const digits = runs.sort((a, b) => b.length - a.length)[0];
  const valid = normalisePhone(digits);
  return valid ? { valid: true, digits: valid, formatted: formatPhone(valid) } : { valid: false, digits };
}

// Spoken replies ask exactly one thing. Counts question marks in any script.
export const questionCount = (text) => (String(text || '').match(/[?？؟]/g) || []).length;

// Hedged diagnostic wording that must never reach the doctor as if it were a finding.
const GUESS_WORDS = /\b(suggestive|suggests|suspected|suspect|suspicious|possible|possibly|probable|probably|likely|consistent with|indicative|indicates|rule out|r\/o|query|differential|assess for|evaluate for|evaluation for)\b/i;
export function guessProblem(fields) {
  for (const [field, text] of Object.entries(fields)) {
    const m = text && String(text).match(GUESS_WORDS);
    if (m) return `"${field}" contains "${m[0]}", which reads as a guess at a diagnosis; describe only what the patient reported`;
  }
  return null;
}

// Per-stage timings go into a response only when asked: `?debug=1` or the header `x-debug: 1`.
export const wantsDebug = (req) => req.query?.debug === '1' || req.get?.('x-debug') === '1';
