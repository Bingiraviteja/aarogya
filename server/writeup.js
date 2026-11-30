// Doctor-facing write-up of a visit: draft, then check against the transcript (see prompts/writeup.js).
import { chatJSON } from './llm.js';
import { WRITE_SYSTEM, CHECK_SYSTEM, WRITE_SCHEMA, CHECK_SCHEMA, CHIP_CHECK_SYSTEM, CHIP_CHECK_SCHEMA, visitContext } from './prompts/writeup.js';
import { languageName } from './prompts/conversation.js';
import { guessProblem, isLangCode } from './routes/common.js';

const DOCTOR_LANGUAGE = () => process.env.DOCTOR_LANGUAGE || 'en-IN';

// Whole-word name match: "Selvini" must not pass for "Selvi".
const hasName = (text, name) => new RegExp(`(^|[^\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(text || '');

const noGuesses = (o) =>
  guessProblem({ brief: o.brief, urgent_reason: o.urgent_reason, reason_en: o.reason_en, facts_en: (o.facts_en || []).map((f) => f.text).join('; ') });

// Pass 1. Returns the draft object, or null if the model failed twice.
export async function writeDraft(s, ctx) {
  const content = visitContext(s, ctx); // a snapshot: later turns do not change this draft's input
  const nameLatin = ctx.briefName || s.patient.nameLatin;
  try {
    const { data } = await chatJSON({
      messages: [{ role: 'system', content: WRITE_SYSTEM(DOCTOR_LANGUAGE()) }, { role: 'user', content }],
      schema: WRITE_SCHEMA,
      schemaName: 'visit_writeup',
      label: 'writeup:draft',
      maxTokens: 1500,
      temperature: 0.2,
      isValid: (o) => {
        if (typeof o.brief !== 'string' || !o.brief.trim()) return '"brief" was empty';
        if (nameLatin && !hasName(o.brief, nameLatin)) return `the brief must name the patient exactly as "${nameLatin}", spelled exactly so`;
        return noGuesses(o) || true;
      },
    });
    if (nameLatin) data.name_latin = nameLatin;
    if (data.record) data.record = { ...data.record, second_opinion: typeof data.second_opinion === 'boolean' ? data.second_opinion : null };
    return data;
  } catch {
    return null;
  }
}

// The draft as numbered items for the checker: each brief sentence, each English chip, each record
// field and the reasons. The checker gives a verdict per item and the server replaces or removes
// exactly the flagged items, so a check can never rewrite or drop anything it was not asked about.
// Sentence split that does not break after "Dr." and similar abbreviations.
const splitSentences = (t) =>
  String(t || '')
    .replace(/\b(Dr|Mr|Mrs|Ms|St)\./g, '$1\u0000')
    .match(/[^.!?]+(?:[.!?]+|$)/g)
    ?.map((x) => x.replace(/\u0000/g, '.').trim())
    .filter(Boolean) || [];
export function toItems(draft) {
  // Chips first: once the checker has judged a chip, it judges the brief sentence saying the same thing alike.
  const items = [];
  (draft.facts_en || []).forEach((c, i) => items.push({ where: 'facts_en', i, text: c.text, label: `fact chip (${c.kind})` }));
  splitSentences(draft.brief).forEach((text, i) => items.push({ where: 'brief', i, text, label: 'brief sentence' }));
  // Record fields that would mislead most if wrong (the rest repeat the chips and the brief).
  for (const k of ['age', 'past_history', 'medicines_taken', 'allergies']) {
    const v = draft.record?.[k];
    if (typeof v === 'string' && v.trim()) items.push({ where: 'record', key: k, text: v, label: `record ${k}` });
  }
  if (draft.urgent_reason) items.push({ where: 'urgent_reason', text: draft.urgent_reason, label: 'urgent reason' });
  return items;
}

export function applyVerdicts(draft, items, verdicts, { urgent = false } = {}) {
  const byN = new Map((verdicts || []).map((x) => [x.n, x]));
  const out = structuredClone(draft);
  const brief = splitSentences(draft.brief);
  const applied = [];
  items.forEach((it, idx) => {
    const x = byN.get(idx + 1);
    const v = x?.verdict || 'ok';
    if (v === 'ok' || (urgent && v === 'process')) return; // an emergency brief says they were sent to emergency care
    // An empty fix removes the item; a "contradicts" with no fix is left alone rather than guessed at.
    // Deleting real content is the costliest mistake a checker can make (it once removed a brief's main
    // complaint as a "guess"), so a bare "guess" deletion needs hedged wording the code can see, and the
    // opening sentence with the name is only ever rewritten.
    const fix = String(x.fix ?? '').trim();
    if ((v === 'contradicts' && !fix) || fix === it.text) return;
    if (v === 'guess' && !fix && !guessProblem({ x: it.text })) return;
    if (it.where === 'brief' && it.i === 0 && !fix) return;
    if (it.where === 'record' && v !== 'contradicts' && v !== 'not_said') return; // record fields: factual errors only
    if (it.where === 'urgent_reason' && !fix) return; // an emergency always keeps a reason
    applied.push(`${v}: "${it.text}" -> ${fix ? `"${fix}"` : '(removed)'}`);
    if (it.where === 'brief') brief[it.i] = fix;
    else if (it.where === 'facts_en') out.facts_en[it.i] = { ...out.facts_en[it.i], text: fix };
    else if (it.where === 'record') out.record[it.key] = fix || null;
    else out[it.where] = fix || null;
  });
  out.brief = brief.filter(Boolean).join(' ') || draft.brief;
  out.facts_en = (out.facts_en || []).filter((c) => c.text);
  return { result: out, applied };
}

// "Absence is not a fact": chips, record values and brief sentences that only say something was not
// mentioned are removed in code as well, since they are easy to recognise and the writer keeps adding them.
const ABSENCE = /\b(not|never|no|none|nothing)\b[^.]*\b(mentioned|discussed|specified|provided|raised)\b|\bnot (been )?stated\b|\bnot a second opinion\b|\b(not|never|doesn't|didn't)\s+(ask|asked|want|wanted|request|requested|seek|seeking|looking)\b[^.]{0,20}\bsecond opinion\b|\bunknown\b/i;
// Likewise sentences that narrate the intake itself rather than the patient's health.
const PROCESS = /\b(read-?back|was routed|routed to|agreed to be|confirmed (her|his|their) (mobile|number|details)|no (earlier|previous|prior) (visits|records)|mobile number|phone number)\b/i;
export function dropAbsence(w) {
  const out = { ...w };
  out.facts_en = (w.facts_en || []).filter((c) => !ABSENCE.test(c.text) && !PROCESS.test(c.text) && !/\d{5}/.test(c.text.replace(/\s/g, '')));
  if (w.record) {
    out.record = { ...w.record };
    for (const [k, v] of Object.entries(out.record)) if (typeof v === 'string' && ABSENCE.test(v)) out.record[k] = null;
  }
  if (typeof w.brief === 'string') {
    const parts = w.brief.match(/[^.!?]+[.!?]*/g) || [w.brief];
    // The opening sentence carries the name: trim an "age unknown"-style fragment from it, never drop it.
    parts[0] = parts[0].replace(/,?\s*(age (is )?(unknown|not (stated|given|mentioned))|of unknown age)/i, '');
    out.brief = parts.filter((x, i) => i === 0 || (!ABSENCE.test(x) && !PROCESS.test(x))).join('').replace(/\s{2,}/g, ' ').trim() || w.brief;
  }
  return out;
}

// Last line of defence: hedged diagnostic wording never reaches the doctor. A hedged clause is cut
// from the opening sentence (which carries the name); any other hedged sentence is dropped.
export function stripGuesses(w) {
  if (!w.brief || !guessProblem({ x: w.brief })) return w;
  const parts = splitSentences(w.brief);
  const kept = parts
    .map((x, i) => {
      if (!guessProblem({ x })) return x;
      if (i > 0) return '';
      const cut = x.slice(0, x.search(/,[^,]*\b(suggestive|suggests|suspected|suspect|suspicious|possible|possibly|probable|probably|likely|consistent with|indicative|indicates|rule out)\b/i));
      return cut && cut.length > 3 ? `${cut}.` : x;
    })
    .filter(Boolean);
  console.warn('[writeup] removed hedged diagnostic wording from the brief');
  return { ...w, brief: kept.join(' ') };
}

// The brief names the patient once, at the start, exactly as stored in `patient.name`: the doctor hears
// one name and sees the same spelling in the queue. A live Tamil brief once said the name twice, spelled
// two ways. Any mention that is the name or a near-spelling of it ("Murugeshan" for "Murugesan",
// "Mr. Kandasamy") is found in code: the first becomes the exact name, later ones become "the patient".
function lev(a, b) {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}
const nameLike = (w, parts) =>
  parts.some((n) => {
    const a = w.toLowerCase();
    const b = n.toLowerCase();
    return a === b || (b.length >= 4 && a.length >= 3 && lev(a, b) <= Math.max(1, Math.floor(b.length / 4)));
  });
export function oneName(brief, name) {
  const parts = name.split(/\s+/).filter(Boolean);
  // The exact name (any case) is marked first, so a name with a lowercase word ("Ramesh babu") is one
  // mention, not "Ramesh" plus a leftover "babu".
  const MARK = '\u0001';
  const marked = brief.replace(new RegExp(`(?:\\b(?:Mr|Mrs|Ms|Shri|Smt|Sri)\\.?\\s+)?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'giu'), MARK);
  // Then runs of capitalised words (with an optional title before them and a possessive after).
  const re = /\u0001|(?:\b(?:Mr|Mrs|Ms|Shri|Smt|Sri)\.?\s+)?\p{Lu}[\p{L}]*(?:\s+\p{Lu}[\p{L}]*)*(?:['’]s)?/gu;
  let seen = 0;
  return marked.replace(re, (m, offset) => {
    if (m === MARK) {
      seen += 1;
      if (seen === 1) return name;
      const atStart = offset === 0 || /[.!?]\s*$/.test(marked.slice(0, offset));
      return `${atStart ? 'The' : 'the'} patient`;
    }
    const possessive = /['’]s$/.test(m) ? "'s" : '';
    const core = m.replace(/['’]s$/, '');
    const words = core.split(/\s+/);
    const title = /^(Mr|Mrs|Ms|Shri|Smt|Sri)\.?$/.test(words[0]) ? 1 : 0;
    const rest = words.slice(title);
    if (!rest.length || !rest.every((w) => nameLike(w, parts))) return m;
    seen += 1;
    if (seen === 1) return name + possessive;
    const atStart = offset === 0 || /[.!?]\s*$/.test(marked.slice(0, offset));
    return `${atStart ? 'The' : 'the'} patient${possessive}`;
  });
}

export function ensureName(w, nameLatin, languageLabel, urgent = false) {
  if (!w.brief) return w;
  let brief = w.brief;
  if (nameLatin) {
    brief = oneName(brief, nameLatin);
    if (!hasName(brief, nameLatin)) {
      // A respelled name at the start ("Selvini" for "Selvi") is replaced; otherwise the name is prepended.
      const n = nameLatin.split(/\s+/);
      const opening = brief.split(/\s+/);
      if (opening[0].toLowerCase().startsWith(n[0].toLowerCase())) {
        const tail = opening[n.length - 1]?.match(/[,.]$/)?.[0] || '';
        brief = [nameLatin + tail, ...opening.slice(n.length)].join(' ');
      } else brief = `${nameLatin}, ${languageLabel} speaker. ${brief}`;
    }
  } else if (!/unnamed|walk-in/i.test(brief)) brief = `Unnamed patient, ${languageLabel} speaker. ${brief}`;
  if (urgent && !/emergenc/i.test(brief)) brief = `${brief} They were sent to emergency care.`;
  return { ...w, brief };
}

// Live write-ups start in the same sentence case as the seed data ("Burning upper stomach", not
// "burning upper stomach"). Also: a negative under "worse"/"better" ("No vomiting") is not something
// that changes the main problem, so it is re-filed (a past episode under history, anything else under
// other_symptoms); "Not better with rest" stays, because it is about the change.
const cap1 = (t) => (typeof t === 'string' && /^\p{Ll}/u.test(t) ? t[0].toUpperCase() + t.slice(1) : t);
export function tidyEnglish(w) {
  const out = { ...w };
  out.facts_en = (w.facts_en || []).filter((f) => !(f.kind === 'second_opinion' && /\b(no|not|never|first (visit|time))\b/i.test(f.text))).map((f) => {
    let kind = f.kind;
    if ((kind === 'worse' || kind === 'better') && /^(no|not|never|denies|without)\b/i.test(f.text) && !/\b(better|worse|reliev|relief|help|eas|change|differen|affect)/i.test(f.text)) {
      kind = /\b(before|previous|prior|past|first time|history)\b/i.test(f.text) ? 'history' : 'other_symptoms';
    }
    return { kind, text: cap1(String(f.text).trim()) };
  });
  // One fact, one chip: a medicine or remedy that helped is "Already tried", never also "Better with".
  const MED = /\b(tablet|medicine|medication|syrup|cream|ointment|drops|gel|balm|antacid|paracetamol|ibuprofen|painkiller|remedy|gargle|mg)\b/i;
  const content = (t) => String(t).toLowerCase().match(/[a-z]{4,}/g) || [];
  const overlaps = (a, b) => {
    const x = content(a);
    const y = content(b);
    const shared = x.filter((w) => y.some((v) => v.slice(0, 5) === w.slice(0, 5)));
    // the same medicine named in both, or mostly the same words
    return shared.some((w) => MED.test(w)) || (x.length > 0 && shared.length / Math.min(x.length, y.length || 1) >= 0.5);
  };
  const tried = out.facts_en.filter((f) => f.kind === 'tried');
  out.facts_en = out.facts_en
    .map((f) => (f.kind === 'better' && MED.test(f.text) && !tried.some((t) => overlaps(t.text, f.text)) ? { ...f, kind: 'tried' } : f))
    .filter((f) => !(f.kind === 'better' && tried.some((t) => overlaps(t.text, f.text))));
  out.quotes = (w.quotes || []).map((q) => ({ ...q, english: cap1(String(q.english || '').trim()) }));
  out.reason_en = cap1(w.reason_en);
  out.urgent_reason = cap1(w.urgent_reason);
  out.brief = cap1(w.brief);
  if (w.record) {
    out.record = { ...w.record };
    for (const [k, v] of Object.entries(out.record)) if (k !== 'patient_phrases' && typeof v === 'string') out.record[k] = cap1(v);
  }
  return out;
}

// Patient-language chips, checked against what the patient said with the same checker and rules as the
// doctor's summary. Runs in the background after an asking turn (so it never slows one), and is awaited
// before the read-back is shown and before a visit is saved. It also lists facts the patient said that no chip
// shows yet. Returns { results: [{ chip, verdict, kind, fix }], missing: [{ kind, text }] }; throws if the
// model failed twice (the caller keeps the chips).
export async function checkChips(s, ctx, chips, shown = []) {
  const label = `patient chip (%s), in ${languageName(s.language || 'en-IN')}`;
  const list = chips.map((c, i) => `${i + 1}. [${label.replace('%s', c.kind)}] ${c.text}`).join('\n');
  const onScreen = shown.length ? shown.map((c) => `- ${c.kind}: ${c.text}`).join('\n') : '(none)';
  const content = `${visitContext(s, ctx, { live: true })}\n\nChips already on the screen (already checked; use them only to see what is missing):\n${onScreen}\n\nSummary items to check (${chips.length}):\n${list || '(none)'}`;
  const { data } = await chatJSON({
    messages: [{ role: 'system', content: CHIP_CHECK_SYSTEM }, { role: 'user', content }],
    schema: CHIP_CHECK_SCHEMA,
    schemaName: 'chip_check',
    label: 'chips:check',
    maxTokens: 1000, // ~25 tokens per chip; usually only one turn's few new chips
    temperature: 0,
    timeoutMs: 8000,
    isValid: (o) => (Array.isArray(o.verdicts) && Array.isArray(o.missing)) || '"verdicts" and "missing" must be lists',
  });
  const byN = new Map(data.verdicts.map((x) => [x.n, x]));
  const results = chips.map((chip, i) => {
    const x = byN.get(i + 1);
    return { chip, verdict: x?.verdict || 'ok', kind: x?.kind || chip.kind, fix: String(x?.fix || '').trim() };
  });
  return { results, missing: data.missing };
}

// Pass 2. Returns the final write-up with `verification: { status, corrections }`.
export async function checkDraft(s, ctx, draft) {
  const items = toItems(draft);
  const list = items.map((it, i) => `${i + 1}. [${it.label}] ${it.text}`).join('\n');
  const content = `${visitContext(s, ctx)}\n\nSummary items to check (${items.length}):\n${list}`;
  let fixed = null;
  try {
    await chatJSON({
      messages: [{ role: 'system', content: CHECK_SYSTEM }, { role: 'user', content }],
      schema: CHECK_SCHEMA,
      schemaName: 'visit_check',
      label: 'writeup:check',
      maxTokens: 1500,
      temperature: 0,
      isValid: (o) => {
        if (!Array.isArray(o.verdicts)) return '"verdicts" must be a list';
        fixed = applyVerdicts(draft, items, o.verdicts, { urgent: s.stage === 'urgent' });
        const g = noGuesses(fixed.result);
        return g ? { soft: `${g}; mark that item "guess"` } : true;
      },
    });
  } catch {
    // The draft itself passed the no-guess check; keep it, marked unchecked.
    return { ...draft, verification: { status: 'unchecked', corrections: [] } };
  }
  if (fixed.applied.length) console.log(`[writeup] check changed ${fixed.applied.length} item(s): ${fixed.applied.join(' | ')}`);
  return { ...fixed.result, verification: { status: 'checked', corrections: fixed.applied } };
}

// Draft (reusing one started earlier at the read-back, if any) and check. Null if nothing could be written.
export async function finaliseWriteup(s, ctx, { early = false } = {}) {
  let draft = s.draftPromise ? await s.draftPromise : null;
  // A draft made before a later correction is stale: write a fresh one. (A detail added in the final
  // "yes" is handled by the caller with a background refresh, so the patient does not wait for it.)
  // `early`: called as soon as the patient answers the read-back, before the assistant's reply exists.
  const turnsAfterDraft = early ? 1 : 2;
  if (draft && s.draftTurns !== s.transcript.length - turnsAfterDraft) draft = null;
  // A name given only in the last answer: the draft was written without it.
  if (draft && ctx.briefName && draft.name_latin !== ctx.briefName) draft = null;
  if (early && !draft) return null;
  if (!draft) draft = await writeDraft(s, ctx);
  if (!draft) return null;
  const final = await checkDraft(s, ctx, draft);
  final.quotes = realQuotes(final.quotes, s.transcript, s.language);
  if (final.record) final.record = { ...final.record, patient_phrases: final.quotes.map((q) => q.text) };
  const latin = [ctx.briefName, s.patient.nameLatin, final.name_latin].find((n) => n && !/[^\u0000-\u024F\s.'-]/.test(n)) || null;
  const out = tidyEnglish(ensureName(stripGuesses(dropAbsence(final)), latin, languageName(s.language), s.stage === 'urgent'));
  // The second-opinion flag follows the checked, tidied chips, not the writer's unchecked yes/no.
  if (out.record) {
    // English chips only: negatives there are reliably recognised ("No second opinion" is removed above).
    const said = (out.facts_en || []).some((f) => f.kind === 'second_opinion');
    out.record = { ...out.record, second_opinion: said ? true : out.record.second_opinion === false ? false : null };
  }
  return out;
}

// Quotes must be the patient's exact words: keep only those found in a patient line (ignoring
// punctuation and spacing), and label each with that line's language.
const norm = (t) => String(t || '').toLowerCase().replace(/[\s.,!?।॥"'“”‘’()…-]+/g, ' ').trim();
export function realQuotes(quotes, transcript, fallbackLanguage) {
  const lines = transcript.filter((t) => t.role === 'patient');
  const out = [];
  for (const q of quotes || []) {
    const n = norm(q.text);
    const line = n && lines.find((l) => norm(l.text).includes(n));
    if (!line) {
      if (n) console.warn(`[writeup] dropped a quote not found in the transcript: ${q.text}`);
      continue;
    }
    out.push({ text: q.text.trim(), language: isLangCode(line.language) ? line.language : fallbackLanguage, english: String(q.english || '').trim() });
  }
  return out.slice(0, 3);
}
