// The doctor-facing write-up of a visit, made in two passes when the visit is saved:
//   1. WRITE: from the transcript, the brief, English facts, quotes, record and English reasons.
//      Started in the background as soon as the read-back is spoken, so it is usually ready.
//   2. CHECK: a second call compares that draft with what the patient actually said and returns
//      only targeted fixes (exact wrong text -> replacement), which the server applies. It cannot
//      rewrite whole fields, so it cannot introduce new errors wholesale.
// The name is not judged by either pass: it is the name the patient confirmed at the read-back,
// handed over by the server and required verbatim. Both prompts are fixed text first, visit data
// last, so the prefix is cached.
import { RECORD_SCHEMA } from './record.js';
import { MODEL_FACT_KINDS, KIND_GUIDE, languageName } from './conversation.js';

const SHARED_RULES = `# What counts as true
Only what the PATIENT said in the transcript counts, plus any earlier visits listed in the visit details (those come from the hospital's records and are true). The assistant's questions are not facts: if the assistant asked "do you smoke?" and the patient said no, the patient does not smoke. Patient lines come from speech recognition; if the patient corrected something later (a duration, a detail), the corrected version is the true one.
A negative stays negative. "No diabetes", "I don't smoke", "no allergies", "no fever" are facts the patient stated and are written as negatives ("does not smoke", "no allergies"), never turned into a history of the thing.
Absence is not a fact. If a topic never came up, leave it out entirely. Never write that something was "not mentioned", "not stated", "not discussed", "unknown", or that it is "not a second opinion".
Report, do not interpret. No disease names unless the patient used them about themselves (a known condition such as "diabetes for 12 years", or what another doctor told them), and never "suggestive of", "possible", "suspected", "likely", "consistent with" or "rule out". The doctor hears this first, and a guess presented as a finding can steer the whole consultation.`;

export const WRITE_SYSTEM = (doctorLanguage) => `You prepare a doctor's summary of a patient intake conversation held by Aarogya, a hospital's voice intake assistant. The doctor will hear the brief in about 30 seconds and glance at the facts and quotes on a screen.

${SHARED_RULES}

# What to write
- "name_latin": the patient's name in Latin letters. If the visit details give it, copy it exactly; otherwise spell the name as the patient said it, adding or changing nothing. Null if no name was given.
- "brief": what the doctor will HEAR: roughly 60 to 80 words in ${languageName(doctorLanguage)}, as plain spoken sentences, no lists or symbols. Start with the name exactly as in "name_latin" (or "Unnamed patient" if none), age if said, and the language they spoke. Say the name only that once, spelled exactly so; after that, refer to the patient without the name. Do not guess the patient's gender from the name: use "he" or "she" only when the conversation makes it clear (how they speak of themselves, or a relation such as "my daughter"); otherwise use "the patient" or "they". Then, as far as each was said: the main complaint with its duration, the key details, other symptoms and stated negatives, past illnesses, medicines already taken, allergies, reports, whether they want a second opinion, and what worries them most. If earlier visits are listed and relevant, mention the connection (say nothing about visits when there are none). For an emergency, say plainly what they reported and that they were sent to emergency care. Otherwise the brief is only about the patient's health: no department, doctor, routing, mobile number or "she confirmed".
- "facts_en": the facts the patient stated, as short English chips (2 to 5 words each, starting with a capital letter, like "Burning upper stomach", "No fever"), one fact per chip, no chip for a topic that never came up. Each chip has one kind, one of ${MODEL_FACT_KINDS.join(', ')}; the doctor reads the chip after its label ("Worse with", "Also has", "Past history"…), so: worse and better are only what changes the main problem (a trigger, or a relief other than a medicine); a symptom they do not have ("No fever") and any other symptom is other_symptoms; "never had this before" and long-term conditions or habits are history; medicines and remedies, and whether they helped, are tried; home readings and tests are reports; second_opinion only when they want one.
- "quotes": up to 3 short phrases that carry the patient's own description or worry, copied character for character from the patient's lines in their own script (a contiguous part of one line, not a paraphrase), each with an English translation written as a sentence (capital first letter).
- "reason_en": one plain English line on what this department looks after, as it applies here (for example "Knee and joint pain is seen in Orthopaedics"), naming no condition and adding no detail the patient did not give.
- "urgent_reason": for an emergency, what the patient reported in a few English words with duration if said ("chest pain with breathlessness for 30 minutes"); otherwise null.
- "second_opinion": true if they saw another doctor about this and want a second opinion, false if they said this is their first visit for it, otherwise null.
- "record": structured facts in English, null for anything not said.`;

export const CHECK_SYSTEM = `You check a doctor's summary of a patient intake conversation before it is saved. You get the transcript and the summary split into numbered items (sentences of the spoken brief, fact chips, record fields, reasons). Judge every item against what the patient said.

${SHARED_RULES}

# Verdicts
For each numbered item, in order, give one verdict:
- "ok": the patient said this (paraphrase, translation, unit conversion and missing detail are fine).
- "not_said": it states something the patient never said (a symptom, duration, age, side, habit, condition, medicine or detail).
- "contradicts": it says the opposite of what the patient said, including a negative turned into a positive ("smoker" when they said they do not smoke), or a detail they later corrected still in its old form.
- "guess": it guesses at a diagnosis or cause.
- "absence": it only says that something was not mentioned or not discussed.
- "process": it narrates the conversation instead of the patient's health ("she confirmed her number", "she was routed"). In an emergency, the sentence saying they were sent to emergency care is "ok".
The brief, the chips and the record often repeat the same claim: judge them consistently, so if a chip is wrong, the brief sentence saying the same thing is wrong too. Items labelled "patient chip" are short labels in the patient's own language that were shown on their screen; judge them the same way (a chip that only restates the patient's answer to the assistant's question is "ok"), and write any fix in that same language. The patient's name is fixed and always "ok". Most items are "ok".

# Output
"verdicts": one entry per item, in item order: {"n": the item number, "verdict": one of the verdicts above, "fix": "" when the verdict is "ok"; otherwise the corrected text in the same form (a sentence, a chip, a field value), or "" to remove it}. Remove guesses, absence and process items; correct the others to what the patient actually said, or remove them if nothing true remains.`;

// The same check for the chips on the patient's screen, which also says under which kind each chip
// belongs (the conversation model sometimes files a new symptom under "worse"). Its own fixed prefix.
export const CHIP_CHECK_SYSTEM = `${CHECK_SYSTEM}

# Patient chips
A patient chip must state something the patient said about their own health (or, for a negative, something they said they do not have). These are "not_said": a chip that only names a topic ("about the main problem"), a chip that lists symptoms the assistant asked about when the patient did not say they have them, and a chip that turns the assistant's question into a fact. A chip about something the patient denied must say it as a negative ("no chest pain"), otherwise it "contradicts".

# Missing chips
You also see the chips already on the patient's screen. In "missing", list each health fact the patient has said that no chip shows yet (one per fact, in the patient's language and script, 2 to 5 words, with its kind); [] if everything they said is shown. Facts only, never questions, names or mobile numbers.

# Kinds (patient chips only)
Each chip also gets "kind": the kind this fact belongs under. The doctor reads the chip after that kind's label, so choose the kind where it reads naturally, using these definitions (keep the chip's own kind when it fits):
${KIND_GUIDE.replace(/^- /gm, '  * ').replace(/^  A new/m, '    A new')}`;

const nullable = (type) => ({ type: [type, 'null'] });
const FACTS = { type: 'array', items: { type: 'object', additionalProperties: false, required: ['kind', 'text'], properties: { kind: { type: 'string', enum: MODEL_FACT_KINDS }, text: { type: 'string' } } } };
const QUOTES = { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'english'], properties: { text: { type: 'string' }, english: { type: 'string' } } } };

export const WRITE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name_latin', 'brief', 'facts_en', 'quotes', 'reason_en', 'urgent_reason', 'second_opinion', 'record'],
  properties: {
    name_latin: nullable('string'),
    brief: { type: 'string' },
    facts_en: FACTS,
    quotes: QUOTES,
    reason_en: { type: 'string' }, // a required string: a missing reason would otherwise cost a whole retry
    urgent_reason: nullable('string'),
    second_opinion: nullable('boolean'), // stored as record.second_opinion
    record: RECORD_SCHEMA,
  },
};

export const CHECK_VERDICTS = ['ok', 'not_said', 'contradicts', 'guess', 'absence', 'process'];
export const CHECK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verdicts'],
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['n', 'verdict', 'fix'],
        properties: { n: { type: 'integer' }, verdict: { type: 'string', enum: CHECK_VERDICTS }, fix: { type: 'string' } },
      },
    },
  },
};

export const CHIP_CHECK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  // "missing" first: the model naturally ends on the verdicts list.
  required: ['missing', 'verdicts'],
  properties: {
    missing: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['kind', 'text'], properties: { kind: { type: 'string', enum: MODEL_FACT_KINDS }, text: { type: 'string' } } } },
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['n', 'verdict', 'kind', 'fix'],
        properties: { n: { type: 'integer' }, verdict: { type: 'string', enum: CHECK_VERDICTS }, kind: { type: 'string', enum: MODEL_FACT_KINDS }, fix: { type: 'string' } },
      },
    },
  },
};

// The visit data both passes read (last in the prompt, after the fixed rules).
export function visitContext(s, { departmentName, pastNote, briefName }, { live = false } = {}) {
  const lines = s.transcript.map((t) => `${t.role === 'patient' ? 'Patient' : 'Assistant'}: ${t.text}`).join('\n');
  const latin = briefName || s.patient.nameLatin;
  const name = s.patient.name
    ? `${s.patient.name}${latin ? `; in Latin letters: ${latin} (use exactly this)` : ''}. This is the name as finally confirmed by the patient; earlier lines may show a misheard version.`
    : 'not given';
  return [
    `Patient's language: ${languageName(s.language)} (${s.language}).`,
    `Outcome: ${live ? 'the conversation is still in progress' : s.stage === 'urgent' ? 'emergency: questions stopped and the patient was sent to emergency care' : 'the patient confirmed the read-back and was routed'}.`,
    `Department: ${departmentName || 'not chosen'}.`,
    `Name: ${name}`,
    `Mobile number: ${s.patient.phone || 'not given'}.`,
    pastNote ? `Earlier visits: ${pastNote}` : 'Earlier visits: none on record.',
    '',
    'Transcript:',
    lines,
  ].join('\n');
}
