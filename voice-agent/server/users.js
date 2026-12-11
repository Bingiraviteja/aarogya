// Read-only user store for now: data/users/<id>.json.
// renderUserContext turns a saved user into the plain-text block the voice agent sees.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spokenPastDay } from './time.js';

const DIR = fileURLToPath(new URL('../data/users/', import.meta.url));

export function listUsers() {
  return readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => {
    const u = JSON.parse(readFileSync(DIR + f, 'utf8'));
    return { user_id: u.user_id, name: u.name || 'New person, nothing saved', language: u.likes_to_speak?.[0] || 'any language' };
  });
}

export function loadUser(id) {
  if (!/^[a-z0-9_-]+$/i.test(id || '')) throw new Error('bad user id');
  return JSON.parse(readFileSync(`${DIR}${id}.json`, 'utf8'));
}

// Live API speechConfig.languageCode: sets voice language AND accent. Without it the voice is en-US.
const LANG_CODES = {
  hindi: 'hi-IN', english: 'en-IN', hinglish: 'en-IN', tamil: 'ta-IN', telugu: 'te-IN', kannada: 'kn-IN',
  marathi: 'mr-IN', gujarati: 'gu-IN', malayalam: 'ml-IN', punjabi: 'pa-IN', odia: 'or-IN', oriya: 'or-IN',
  urdu: 'ur-IN', bengali: 'bn-BD', bangla: 'bn-BD',
};
export function languageCodeFor(lang) { return LANG_CODES[(lang || '').toLowerCase()] || 'en-IN'; }

export function voiceLanguageCode(user) { return languageCodeFor(user.likes_to_speak?.[0]); }

// Hints for input transcription: every language they speak, plus Indian English.
export const INDIAN_CODES = ['en-IN', 'hi-IN', 'kn-IN', 'ta-IN', 'te-IN', 'ml-IN', 'mr-IN', 'bn-BD', 'gu-IN', 'pa-IN', 'or-IN', 'ur-IN'];
export function transcriptionLanguageCodes(user) {
  // Always listen for every major Indian language, whatever is saved, so the person can switch to any of them.
  // Their saved languages go first.
  return [...new Set([...(user.likes_to_speak || []).map(languageCodeFor), ...INDIAN_CODES])];
}

// Words speech recognition should expect from this person: their medicines, reports and tests.
export function vocabularyFor(user) {
  const words = new Set();
  for (const m of user.medicines || []) words.add(m.name);
  for (const r of user.reports || []) { words.add(r.name); for (const v of r.values || []) words.add(v.test); }
  for (const c of user.cares_for || []) if (c.note) for (const w of c.note.match(/\b[A-Z][a-z]+(?: \d+)?\b/g) || []) words.add(w);
  return [...words].filter(Boolean).slice(0, 200);
}

export function outOfRange(v) {
  if (typeof v.value !== 'number') return null;
  if (v.ref_low != null && v.value < v.ref_low) return 'below';
  if (v.ref_high != null && v.value > v.ref_high) return 'above';
  return null;
}

const line = (s) => (s ? s.trim() : '');

export function renderUserContext(user, now = new Date()) {
  const out = [];
  const basics = [
    user.name ? `Name: ${user.name}` : '',
    user.likes_to_be_called ? `Likes to be called: ${user.likes_to_be_called}` : '',
    user.age ? `Age: ${user.age}` : '',
    user.sex ? `Sex: ${user.sex}` : '',
    user.city ? `City: ${user.city}` : '',
    user.likes_to_speak?.length ? `Likes to speak: ${user.likes_to_speak.join(', ')} (most preferred first)` : '',
  ].filter(Boolean);
  out.push(...basics);

  const sections = [];
  if (user.conditions?.length) sections.push(['Long-term conditions', user.conditions.map((c) =>
    `${c.name}${c.since ? `, since ${c.since}` : ''}${c.note ? ` (${c.note})` : ''}`)]);
  if (user.medicines?.length) sections.push(['Regular medicines', user.medicines.map((m) =>
    `${m.name}: ${m.dose}${m.for ? `, for ${m.for}` : ''}${m.since ? `, since ${m.since}` : ''}`)]);
  if (user.allergies?.length) sections.push(['Allergies', user.allergies]);
  const ls = user.lifestyle || {};
  const lsl = ['diet', 'tobacco', 'alcohol', 'other'].filter((k) => ls[k]).map((k) => `${k === 'other' ? 'Other' : k[0].toUpperCase() + k.slice(1)}: ${ls[k]}`);
  if (lsl.length) sections.push(['Lifestyle', lsl]);
  if (user.cares_for?.length) sections.push(['People they look after', user.cares_for.map((c) =>
    `${c.relation}, ${c.name}${c.age ? `, ${c.age}` : ''}${c.note ? `: ${c.note}` : ''}`)]);
  if (user.conversations?.length) sections.push(['Past conversations with Aarogya, newest first',
    [...user.conversations].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5).map((c) =>
      `${spokenPastDay(c.date, now)}: ${line(c.summary)}${c.open_thread ? ` Left open: ${line(c.open_thread)}` : ''}`)]);
  if (user.visits?.length) sections.push(['Past doctor visits, newest first',
    [...user.visits].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5).map((v) =>
      `${spokenPastDay(v.date, now)}, ${v.doctor || 'doctor'} (${v.department}): ${line(v.summary)}`)]);
  if (user.reports?.length) sections.push(['Saved reports, newest first (full values through get_report)',
    [...user.reports].sort((a, b) => b.date.localeCompare(a.date)).map((r) => {
      const flagged = (r.values || []).filter(outOfRange).map((v) => `${v.test} ${outOfRange(v)} range`);
      return `${r.name}, ${spokenPastDay(r.date, now)}, report id ${r.id}. ${flagged.length ? `Outside range: ${flagged.join(', ')}.` : 'All values inside range.'}`;
    })]);
  if (user.notes?.length) sections.push(['Other notes', user.notes.map((n) => `${n.date ? `${spokenPastDay(n.date, now)}: ` : ''}${n.text || n}`)]);

  if (!basics.length && !sections.length) {
    out.push('Nothing is saved about this person, not even their name, age or language. Everything you learn comes from this conversation. Ask their name naturally early on so you can address them; ask their age, long-term conditions, regular medicines and allergies only when each becomes relevant, never as a form. Follow whatever language they speak from their first words.');
  } else if (!sections.length) {
    out.push('', 'Nothing else is saved yet. This is a new person: no conditions, medicines, allergies, reports or past conversations are known.');
  } else {
    for (const [title, items] of sections) { out.push('', `${title}:`); for (const i of items) out.push(`- ${i}`); }
  }
  return out.join('\n');
}
