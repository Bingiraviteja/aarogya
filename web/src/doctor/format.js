// Small formatting helpers for the doctor screen (English UI).
import { prefix } from '../lib/i18n.js';
import { splitSentences } from '../lib/useSpeaker.js';

export function ago(iso) {
  if (!iso) return '';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min`;
  if (min < 60 * 24) return `${Math.round(min / 60)} h`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export const agoLong = (iso) => {
  const a = ago(iso);
  return /(min|h)$/.test(a) ? `${a} ago` : a;
};

export const isToday = (iso) => Boolean(iso) && new Date(iso).toDateString() === new Date().toDateString();

export const dayMonth = (iso) => {
  const d = new Date(iso);
  return { day: d.getDate(), month: d.toLocaleDateString('en-IN', { month: 'short' }), year: d.getFullYear() };
};
export const timeOfDay = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export const todayLabel = () => new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

export const clock = (s) => {
  const total = Math.max(0, Math.round(s || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/** 9845012345 -> "98450 12345" (Indian mobile grouping); anything else unchanged. */
export const phoneLabel = (p) => {
  const d = String(p || '').replace(/\D/g, '');
  if (d.length === 10) return `${d.slice(0, 5)} ${d.slice(5)}`;
  if (d.length === 12 && d.startsWith('91')) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return p || '';
};

export const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

const LANG_EN = {
  hi: 'Hindi', kn: 'Kannada', ta: 'Tamil', te: 'Telugu', bn: 'Bengali', en: 'English', mr: 'Marathi', gu: 'Gujarati',
  ml: 'Malayalam', pa: 'Punjabi', od: 'Odia', or: 'Odia', ur: 'Urdu', as: 'Assamese',
};
export const languageEn = (language) => LANG_EN[prefix(language)] || language || '';

/** Fact cards: same-kind facts merged into one card, in a clinically sensible order; name/phone left out. */
export const FACT_ORDER = ['problem', 'where', 'since', 'severity', 'worse', 'better', 'other_symptoms', 'tried', 'history', 'allergy', 'reports', 'second_opinion'];
export function groupFacts(facts) {
  const by = new Map();
  for (const f of facts || []) {
    if (!f?.text || f.kind === 'name' || f.kind === 'phone') continue;
    const k = FACT_ORDER.includes(f.kind) ? f.kind : 'other_symptoms';
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(f.text.trim());
  }
  return FACT_ORDER.filter((k) => by.has(k)).map((k) => ({ kind: k, texts: by.get(k) }));
}

export const cap1 = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const lower1 = (s) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/**
 * One line saying why the patient came: the server's `reasonLine` when it sends one, otherwise built from the
 * English facts ("Right knee pain · two years").
 */
export function reasonLine(v) {
  if (v?.reasonLine) return v.reasonLine;
  const f = v?.factsEn || [];
  const problem = f.find((x) => x.kind === 'problem')?.text || v?.chiefComplaint || null;
  const since = f.find((x) => x.kind === 'since')?.text;
  if (problem) return since ? `${cap1(problem)} · ${lower1(since)}` : cap1(problem);
  if (v?.reasonEn) return v.reasonEn;
  return splitSentences(v?.brief)[1] || null;
}

/** Name to show: Latin name, or the server's "Walk-in patient (Hindi)" label. */
export const shownName = (p, language) => p?.name || p?.displayName || `Walk-in patient${language ? ` (${languageEn(language)})` : ''}`;
