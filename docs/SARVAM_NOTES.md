# Sarvam notes

Everything here comes from Sarvam's live docs (docs.sarvam.ai, read on 28 Nov 2026) and from real calls made the same day.
The key is redacted as `$SARVAM_API_KEY` everywhere. Backend version 2 (same day, later) is described first; the
provider findings below it are unchanged unless marked v2.

## Contract examples (backend v3)

Real responses from the running server (final v3 test run, 28 Nov; text trimmed only where marked `…`; ids and
tokens vary). Build against these. Fields new in v3 are listed after the examples.

**`POST /api/turn`, asking** (step 1; `facts` is the full list every turn, in the patient's language; the server
adds the `name` and `phone` chips from validated values; here the recogniser wrote the name in Latin letters,
"Lakshmi Devi", and the chip is in Kannada script):
```json
{
  "reply": "ನಮಸ್ಕಾರ ಲಕ್ಷ್ಮಿ ದೇವಿ ಅವರೇ, ನೀವು ಹೇಳುವ ಎಲ್ಲವೂ ಖಾಸಗಿಯಾಗಿರುತ್ತದೆ ಮತ್ತು ನಿಮ್ಮ ವೈದ್ಯರಿಗೆ ಮಾತ್ರ ಹೋಗುತ್ತದೆ. ತಲೆನೋವು ಎಲ್ಲಿ ಬರುತ್ತಿದೆ?",
  "language": "kn-IN",
  "stage": "asking",
  "step": 1,
  "facts": [
    { "kind": "problem", "text": "ಒಂದು ವಾರದಿಂದ ತಲೆನೋವು" },
    { "kind": "name", "text": "ಲಕ್ಷ್ಮಿ ದೇವಿ" }
  ],
  "department": null,
  "departmentLocal": null,
  "reason": null,
  "doctor": null,
  "visitId": null,
  "token": null,
  "fallback": false
}
```

**`POST /api/turn`, confirming** (step 2; `readback` only at this stage; department and doctor are known, the
reason is not yet; `facts` trimmed):
```json
{
  "reply": "உங்கள் பெயர் கவிதா, மொபைல் எண் 94431 77889. வலது தோள்பட்டையில் ஒரு மாதமாக வலி இருக்கிறது, கை தூக்க முடியவில்லை, இரவு படுக்கும்போது அதிக வலி, பெயின் பால்ம் போட்டும் குறையவில்லை. ஐந்து வருஷமாக சுகர் இருக்கிறது, இதுதான் முதல் தடவை. இது சரியா?",
  "language": "ta-IN",
  "stage": "confirming",
  "step": 2,
  "facts": [
    { "kind": "problem", "text": "வலது தோள்பட்டை வலி" },
    { "kind": "since", "text": "ஒரு மாதம்" },
    { "kind": "other_symptoms", "text": "கை தூக்க முடியவில்லை" },
    { "kind": "worse", "text": "இரவில் படுக்கும்போது" },
    { "kind": "tried", "text": "பெயின் பால்ம், குறையவில்லை" },
    { "kind": "history", "text": "ஐந்து வருஷமாக சுகர்" },
    "…",
    { "kind": "name", "text": "கவிதா" },
    { "kind": "phone", "text": "94431 77889" }
  ],
  "department": "Orthopaedics",
  "departmentLocal": "எலும்பு மற்றும் மூட்டு பிரிவு",
  "reason": null,
  "doctor": { "id": "d_ortho", "name": "Dr. Suresh Reddy", "nameLocal": "டாக்டர் சுரேஷ் ரெட்டி", "gender": "m", "department": "Orthopaedics", "mode": "in_clinic" },
  "visitId": null,
  "token": null,
  "readback": ["உங்கள் பெயர் கவிதா", "மொபைல் எண் 94431 77889", "வலது தோள்பட்டையில் ஒரு மாதமாக வலி", "கை தூக்க முடியவில்லை, இரவு படுக்கும்போது அதிக வலி", "பெயின் பால்ம் போட்டும் குறையவில்லை", "ஐந்து வருஷமாக சுகர், இதுதான் முதல் தடவை"],
  "fallback": false
}
```

**`POST /api/turn`, done** (step 3; the visit is saved and checked by the time this returns; `facts` trimmed):
```json
{
  "reply": "स्त्री रोग विभाग में डॉक्टर कविता देशपांडे आपको क्लिनिक में देखेंगी। यह डिस्चार्ज, खुजली और बदबू के लिए है। अब आप सीधे वहाँ जाइए। अपना ख्याल रखिएगा।",
  "language": "hi-IN",
  "stage": "done",
  "step": 3,
  "facts": [
    { "kind": "problem", "text": "सफेद डिस्चार्ज, खुजली और बदबू" },
    { "kind": "since", "text": "पिछले दो हफ्ते से" },
    { "kind": "other_symptoms", "text": "कोई बुखार नहीं" },
    { "kind": "severity", "text": "नींद और काम में दिक्कत" },
    "…",
    { "kind": "name", "text": "पूजा शर्मा" },
    { "kind": "phone", "text": "97400 11223" }
  ],
  "department": "Gynaecology",
  "departmentLocal": "स्त्री रोग विभाग",
  "reason": "महिलाओं के निजी अंगों से जुड़ी समस्याओं, डिस्चार्ज और खुजली का इलाज।",
  "doctor": { "id": "d_gyn", "name": "Dr. Kavita Deshpande", "nameLocal": "डॉक्टर कविता देशपांडे", "gender": "f", "department": "Gynaecology", "mode": "in_clinic" },
  "visitId": "v_…",
  "token": "GY-009",
  "fallback": false
}
```

**`POST /api/turn`, urgent** (step 3; saved at once; `reason` may be null; no names in the reply, even though the
parent said the child's name, which is recorded for the doctor; the checked doctor summary follows a few
seconds later):
```json
{
  "reply": "ದಯವಿಟ್ಟು ಈಗಲೇ ತುರ್ತು ಚಿಕಿತ್ಸೆಗೆ ಹೋಗಿ ಅಥವಾ 108 ಗೆ ಕರೆ ಮಾಡಿ. ನಿಮ್ಮ ವೈದ್ಯರಿಗೆ ಈಗಲೇ ತಿಳಿಸುತ್ತಿದ್ದೇನೆ. ನೀವು ಆತಂಕ ಪಡಬೇಡಿ, ಸಹಾಯ ನಿಮ್ಮೊಂದಿಗಿದೆ.",
  "language": "kn-IN",
  "stage": "urgent",
  "step": 3,
  "facts": [
    { "kind": "problem", "text": "ಮಗುವಿಗೆ ಜ್ವರ" },
    { "kind": "severity", "text": "104 ಜ್ವರ" },
    { "kind": "other_symptoms", "text": "ತುಂಬಾ ಮಂಕಾಗಿದ್ದಾನೆ, ಸರಿಯಾಗಿ ಸ್ಪಂದಿಸುತ್ತಿಲ್ಲ" },
    { "kind": "name", "text": "ಆರವ್" }
  ],
  "department": "Paediatrics",
  "departmentLocal": "ಮಕ್ಕಳ ವಿಭಾಗ",
  "reason": null,
  "doctor": { "id": "d_paed", "name": "Dr. Lakshmi Gowda", "nameLocal": "ಡಾಕ್ಟರ್ ಲಕ್ಷ್ಮಿ ಗೌಡ", "gender": "f", "department": "Paediatrics", "mode": "in_clinic" },
  "visitId": "v_…",
  "token": "PA-007",
  "fallback": false
}
```
Also possible on any turn: `"ended": true` (the patient asked to stop; nothing saved, go back to the start screen) and
`"aiError": true` (the model failed twice; `reply` is a short apology, keep listening).

**`GET /api/queue` item** (urgent first, then newest):
```json
{
  "visitId": "v_949ddcd8d7",
  "token": "NE-002",
  "patient": { "id": "9886123450", "name": "Lakshmi Devi", "nameNative": "ಲಕ್ಷ್ಮಿ ದೇವಿ", "displayName": "Lakshmi Devi", "age": null, "phone": "9886123450" },
  "department": "Neurology",
  "departmentLocal": "ನರರೋಗ ವಿಭಾಗ",
  "language": "kn-IN",
  "mode": "in_clinic",
  "secondOpinion": false,
  "urgent": false,
  "urgentReason": null,
  "chiefComplaint": "Headache for one week",
  "reasonLine": "Headache for one week",
  "createdAt": "2026-11-28T07:32:32.377Z",
  "briefPlayed": false,
  "feedback": null
}
```
`reasonLine` is "problem · since" when the problem does not already say how long (seed: `"Periods every 2-3 weeks · three months"`,
`"Daughter has high fever · since last night"`). An unnamed urgent patient has `name: null` and
`displayName: "Walk-in patient (Hindi)"`.

**`GET /api/visits/:id`** (the queue fields plus everything below; real visit, `facts` trimmed):
```json
{
  "id": "v_949ddcd8d7",
  "doctor": { "id": "d_neuro", "name": "Dr. Vikram Shetty", "nameLocal": "ಡಾಕ್ಟರ್ ವಿಕ್ರಮ್ ಶೆಟ್ಟಿ", "gender": "m", "department": "Neurology", "mode": "in_clinic" },
  "reason": "ತಲೆನೋವು ಮತ್ತು ಸಂಬಂಧಿತ ಸಮಸ್ಯೆಗಳ ಚಿಕಿತ್ಸೆಗಾಗಿ ಈ ವಿಭಾಗವಿದೆ.",
  "reasonEn": "…",
  "facts": [ { "kind": "problem", "text": "ಒಂದು ವಾರದಿಂದ ತಲೆನೋವು" }, { "kind": "where", "text": "ತಲೆಯ ಎರಡು ಕಡೆ" }, "…", { "kind": "name", "text": "ಲಕ್ಷ್ಮಿ ದೇವಿ" }, { "kind": "phone", "text": "98861 23450" } ],
  "factsEn": [ { "kind": "problem", "text": "Headache for one week" }, { "kind": "where", "text": "Both sides of the head" }, { "kind": "worse", "text": "Worse in the evening" }, { "kind": "worse", "text": "Worse while working in front of a screen" }, { "kind": "severity", "text": "Not very severe" }, { "kind": "tried", "text": "Took Paracetamol" }, "…" ],
  "quotes": [ { "text": "ಬಿಗಿಯಾದ ಪಟ್ಟಿಯಂತೆ ಒತ್ತುವ ಹಾಗೆ ಇದೆ", "language": "kn-IN", "english": "It feels like a tight band is pressing." }, "…" ],
  "brief": "Lakshmi Devi, speaking Kannada, reports a headache for one week. The pain is on both sides of the head, feels like a tight band pressing, and is not very severe. It gets worse in the evening and while working in front of a screen, and Paracetamol provides some relief.",
  "briefLanguage": "en-IN",
  "verification": { "status": "checked", "corrections": ["not_said: \"She has no other symptoms or past illnesses to mention.\" -> (removed)", "…"] },
  "record": { "chief_complaint": "…", "second_opinion": false, "patient_phrases": ["…"], "…": "…" },
  "transcript": [ "…" ],
  "prescriptions": [],
  "checkins": []
}
```
`verification.status`: `checked` (compared with the transcript; `corrections` lists each change, including patient
chips, for example `"not_said (patient chip): \"…\" -> (removed)"`), `pending` (urgent visit, for a few seconds),
`unchecked` or `failed` (the AI was unavailable; the brief is the unchecked draft or a fallback built from the facts).
`GET /api/patients/:id` returns `{ patient: {…same patient fields, languages, conditions}, visits: [{ visitId, token, createdAt, department, departmentLocal, doctorName, language, urgent, urgentReason, secondOpinion, chiefComplaint, reasonLine, reason, reasonEn, factsEn, quotes, brief, prescriptions }] }`.

**`GET /api/alerts` item** (now with `language`):
```json
{ "id": "al_seed_1", "visitId": "v_seed_basavaraj_old", "patient": { "id": "9000000101", "name": "Basavaraj Patil", "nameNative": "ಬಸವರಾಜ ಪಾಟೀಲ", "displayName": "Basavaraj Patil", "age": 68, "phone": "9000000101" }, "language": "kn-IN", "type": "missed_doses", "detail": "Missed evening metformin doses on two check-ins in a row; also reports burning in the feet at night.", "createdAt": "…", "resolved": false }
```

`GET /api/sample-conversation` returns 8 turns; every assistant turn carries the `/api/turn` fields (`language, stage, step, facts, department, departmentLocal, reason, doctor, token`, plus `readback` on the read-back turn); `result` is the final turn plus `brief`, `factsEn`, `quotes`, `reasonEn` and (v3) `reasonLine`.

**Contract changes in v3** (all additions; nothing removed or renamed):
- `doctor.nameLocal`: the doctor's name in the patient's script, from a fixed list (turn responses, visits, sample conversation).
- `reasonLine`: English "problem · since" line on queue items, visits, patient-history visits and the sample `result`.
- `language` on alerts.
- `departmentLocal` values now come from a fixed dictionary per language (never English in brackets); English is a plain name such as `"Stomach and digestion"`.
- The `name` chip is in the patient's script; `facts` chips can disappear or change kind on a later turn after the background check.
- `secondOpinion` follows the checked English facts; `record.second_opinion` and `record.patient_phrases` keep their shape.
- The `/api/turn` model output gained `topic` and `department_why` and lost `department_in_reply_language` and `patient.gender`; these are server-internal and never in a response.

## What changed in backend v3 (28 Nov, after the frontend pods' live runs)

Each numbered item is a problem seen in a live run. The fixes explain the principle to the model and put
closed lists and validation in code; none is a patch for the reported example.

1. **Department names are a fixed, reviewed dictionary** (`server/prompts/departments.js`): one plain
   everyday name per department for each language Sarvam speaks (hi, kn, ta, te, bn, mr, gu, ml, pa, od, en),
   for example `पेट रोग विभाग`, `ನರರೋಗ ವಿಭಾಗ`, `Stomach and digestion`; never English in brackets. Any other
   language gets the plain English name. The model only chooses the department (its old
   `department_in_reply_language` field is gone); the server derives `departmentLocal` from department +
   language on every response (turn, queue, visits, patient history). Doctor names are a closed list too:
   each doctor record has `nameLocal` per language (`डॉक्टर अर्जुन राव`), sent as `doctor.nameLocal`, and the
   closing turn is told both names and whether the doctor is online or in the clinic.
2. **The name chip is in the patient's script.** `patient.name` is defined as the name as the patient sees
   it: if the recogniser wrote it in Latin letters in an Indian-language conversation (common in codemix
   mode), the model writes it sound for sound in that script; `name_latin` stays for the doctor. Code checks
   it (one retry) and a script-only change never alters the fixed Latin spelling. English conversations
   show the Latin name (set in code, no retry).
3. **Each fact kind is defined by how the doctor reads it** ("Worse with", "Also has", "Past history"…),
   in one definition shared by the conversation prompt and the chip check (the English write-up gets a
   one-paragraph version, see the runaway note below). `worse`/`better` are only what changes the main
   problem; every symptom the patient does not have ("no fever") is `other_symptoms`; "never had this
   before" is `history`; a medicine or remedy and whether it helped is `tried`; home readings are `reports`;
   a first visit gets no `second_opinion` chip. In code: a bare negative under worse/better/problem is
   re-filed (patterns for all 11 languages; a chip about a change, "no relief", stays), the same words are
   never shown twice under two kinds, a negative `second_opinion` chip is dropped, and the background chip
   check returns the right kind for each chip. English chips (`factsEn`) get the same negative re-filing.
   The visit's `secondOpinion` now follows the checked chips, not the writer's unchecked yes/no (one test
   visit was flagged as a second opinion after the checker had removed that claim).
4. **Nothing known is asked again.** The per-turn note lists everything already known (all chips, the name
   and number, marked "already said back") and the topics still open; once the read-back is given it says
   instead to finish on "yes". The model names its question's topic from a closed list (`topic`, plus the
   old free-text `question_about` that catches "two things at once"). A single-answer topic (when, where,
   how bad, worse, better, tried, allergy, reports, second opinion, age) is asked once; an unclear answer
   may be asked again as `clarify` (twice per visit); the name twice and the number three times, since a
   patient may not answer the first time. A question about a known or already-asked topic, or the same
   wording again, gets one retry whose JSON schema allows only the topics still open, so the retry cannot
   repeat. The prompt also says a chip's words count as known ("headache for a week" means since is known)
   and asks for one fact per chip.
5. **Acknowledgement plus one question.** The prompt explains why (every sentence is waiting time; the
   chip already shows it) and forbids "I have noted…" sentences. Code, without a retry: at most one sentence
   before the question (two on the first turn: greeting and privacy), keeping the one that says back a newly
   heard name or number; a sentence repeating a name or number from an earlier turn is removed; a second
   question is removed (a read-back keeps its closing "is this right?"); a closing reply never ends with a
   question. The first-turn privacy line is never removed as an "echo" (it was, once).
6. **Gender-neutral speech.** The assistant no longer infers the patient's gender (the `gender` field is
   gone). The prompt asks for phrasing that does not depend on it (polite requests, "आपको…" constructions;
   the doctor too where possible) and says this is about phrasing, not the medical picture. A Hindi verb or
   adjective that marks "आप" as a man or a woman gets one retry. The same rule is in the check-in prompt. The
   English brief uses "he"/"she" only when the conversation makes it clear. Gynaecology is reserved for a
   woman's own health concern (a man with lower abdominal pain was once routed there in testing).
7. **The brief names the patient once, exactly as stored in `patient.name`** (the record's name for a
   returning patient). Code finds every mention or near-spelling ("Murugeshan", "Mr. Kandasamy"): the first
   becomes the exact name, later ones "the patient". A draft written before the name was given is rewritten,
   and a summary prepared during the read-back is not reused if the last answer changed the name or number.
   Latin names are title-cased for the doctor ("Ramesh babu" becomes "Ramesh Babu").
8. **Sentence case**: `factsEn`, quote translations, `reasonEn`, `urgentReason`, record values and English
   patient chips start with a capital letter, like the seed data.
9. **`reasonLine`** ("Burning upper stomach · 3 days": problem · since from `factsEn`, without repeating a
   duration the problem already states) on queue items, visits and patient-history visits; alerts carry
   `language`.
10. **Patient-language chips are checked.** After each asking turn, that turn's chips are checked against
    the transcript in the background (same checker and rules as the doctor's summary, plus the kind and
    explicit rules: a chip that only names a topic, lists symptoms the assistant asked about, or turns the
    question into a fact is "not said"), while the reply is spoken, so asking turns do not wait. Every chip is
    settled before the read-back is returned and before a visit is saved. A removal needs two signals: the
    checker's verdict and low support in the patient's own words (code compares the chip's words with the
    patient's clauses, negatives with negatives), because in testing the checker alone also flagged true
    chips. A contradiction with a short fix in the patient's script is corrected instead. Nothing is removed
    from an urgent visit (the checker once flagged a self-harm disclosure chip). Silence and unclear-audio
    turns never add chips. Changes appear in `verification.corrections` marked "(patient chip)".
11. **Seed data reread as a doctor would**: Sunita's pregnancy answer moved from "Past history" to "Also
    has" ("Probably not pregnant"); home sugar readings are `reports`; the detergent trigger is `since`;
    "not on the face" is `where`; "no regular medicines" is `tried`; Murugan's left-arm heaviness is a
    symptom, not "where", and "began climbing stairs" is `since`; "Worse with: Worse at night" became "At
    night"; briefs lost "age not given", "was reassured it stays private" and "He is at the front desk"; a
    patient chip in English ("Sugar check-up") is now Kannada; gendered assistant lines in a seeded
    transcript and the sample conversation were made neutral; the sample's "burning pain" is a `problem`
    chip. Store schema version 3 (an older store file is replaced from seed on start).
12. **No names in emergency replies.** The prompt says so with the reason (a name said in a hurry is easily
    garbled) and asks the model to record a child's name in `patient` instead; code checks the reply against
    the name and any near-spelling (one retry), then removes a sentence that still has one.

**Latency work.** Two changes keep v3 at v2's speed despite the extra checks: style issues code can fix
(a long chip, a wordy acknowledgement, a second question, a stale say-back) no longer trigger a retry
(retries fell from 35% to 25% of asking turns); and the final turn's summary check now starts as soon as the
patient answers the read-back, in parallel with the reply, and is used if the answer added nothing (final
turn 1.5 s to 1.0 s).

**A strict-schema trap, again.** Adding the kind definitions to the write-up prompt raised write-up
runaways (whitespace until `max_tokens`) from about 1 in 30 to about 1 in 5. Captured outputs showed the
model closing the nested `record` early (after `second_opinion`, then after `patient_concern`) and writing
the remaining record fields at the top level. Fixes: the writer gets a one-paragraph kind summary instead of
a bulleted list (bullets made it read kinds as output keys), and `record.second_opinion` and
`record.patient_phrases` are no longer generated inside `record`: the first is a top-level field, the second
is filled in code from the verified quotes (the stored record shape is unchanged). Result: 0 runaways in
60 probe drafts and 0 in the final suite run.

## What changed in backend v2

- **New contract fields** (SPEC section 10): `facts`, `step`, `departmentLocal`, `token`, `doctor.gender`, Latin
  `patient.name` + `nameNative` + `displayName`, `reason`/`reasonEn`, `facts`/`factsEn`, `quotes`, `verification` on visits.
- **Short spoken turns.** The prompt now explains why: the patient is listening, the chips already show they were heard,
  so a reply is a few words of acknowledgement for the person (never the information) and exactly one question. The model
  names the one thing it will ask (`question_about`, English) before writing the reply, so "two things at once" is
  visible to code in any language. The server checks question count, words before the question, read-back and closing
  shape, chip length and language, repeated questions, and English sentences in an Indian-language reply; a failing
  reply gets one corrective retry and is accepted after that (never an apology for a style slip). Sentences that repeat
  the patient's words are removed in code, because the model rarely fixed that when asked again.
- **Facts are incremental.** The model writes only what the latest message added or corrected (`facts_update`, with
  `replaces` for corrections); the server keeps the list, de-duplicates rewordings, drops chips that contain a name or a
  phone number, and adds the name/phone chips itself. This keeps asking turns fast (see latency).
- **Names and numbers.** The name is said back so the patient can correct it; the corrected name replaces the misheard
  one and its Latin spelling is fixed at that moment (it cannot drift between turns). Mobile numbers are validated in code
  (10 digits starting 6-9, `+91`/`0` allowed, Indian-script digits converted); a verdict is attached to the patient's
  message ("valid and saved" or "9 digits, ask again"), an invalid number is never saved, a number is accepted only if
  the patient actually said those digits, and any number the assistant says is rewritten to the saved one in the
  5 + 5 grouping.
- **A checked doctor summary.** The conversation model no longer writes the brief. When the read-back is spoken, a
  write-up call drafts the brief, English facts, quotes, reasons and record from the transcript in the background. On
  "yes", a check call judges every item (each brief sentence, each English chip, key record fields) as ok / not said /
  contradicts / guess / statement about absence / narration, and the server applies its fixes item by item, so the
  checker cannot rewrite or drop anything it was not asked about. Code also: requires the confirmed name verbatim
  (whole word), keeps only quotes found word for word in the transcript, strips "not mentioned" statements and
  narration, removes hedged diagnostic wording ("suggestive of", "possible", "assess for"), and makes urgent reasons
  describe what was reported. If the final "yes" adds a fact, the visit is saved at once and a fresh write-up + check
  replaces it in the background a couple of seconds later. Urgent visits are saved immediately and checked in the
  background.
- **Language switching**: the per-turn note tells the model the language of the latest message when the recogniser was
  confident on a full sentence (one-word answers never switch the language).
- **Unnamed urgent visits** get `displayName: "Walk-in patient (<language>)"` and a normal token.
- **Store location**: `DATA_DIR` (default `data/`, `/app/data` in Docker), file `store-<PORT>.json` per port, `memory`
  for no file; an older-format file is replaced from seed automatically.
- **Seed data**: every visit has token, reasons, facts/factsEn, quotes, departmentLocal, a checked verification and a
  transcript that supports its brief; an unnamed urgent walk-in (child with fever and a fit) was added. The sample
  conversation is 8 turns with the full UI fields on each assistant turn.
- **A schema bug fixed on the way**: with `facts_update` items ordered `kind, text, replaces`, the model wanted to close
  the object after `text` and, held open by the strict schema, emitted whitespace until `max_tokens` (11 of 12 first
  turns in one probe; this caused the occasional slow turn and apology). Ordering `kind, replaces, text` fixed it
  (0 of 12). Worth remembering for any strict schema with Sarvam: put optional or nullable fields before the field the
  model naturally ends on.

## For the frontend pod (read this first)

- **Run the server for development** (from the repo root): `npm --prefix server ci` once, then `node server/index.js`.
  It reads `.env` from the repo root if present. Port 3000 by default; `PORT=3001 node server/index.js` if 3000 is busy.
  Each port keeps its own data file (`data/store-<PORT>.json`); `DATA_DIR=$(mktemp -d)` or `DATA_DIR=memory` for a
  throwaway store. For Vite, proxy `/api` to the server. The server also sends `Access-Control-Allow-Origin: *` on `/api/*`.
  `SARVAM_API_KEY= node server/index.js` runs it in no-key mode for testing that state.
- **Audio to send to `POST /api/stt`**: post the MediaRecorder blob as-is in the multipart field `audio`.
  Tested and accepted by Sarvam directly, no conversion: webm/opus (Chrome, Android), mp4/aac including fragmented mp4
  (what iOS Safari produces), wav, ogg, mp3. Max upload 10 MB.
- **Max clip length: 30 s** (Sarvam's hard limit for the real-time endpoint). Longer clips return `413 {"error":"audio_too_long"}`.
  Stop recording at about 25 s.
- **Pass `confidence` on to `/api/turn`**: `/api/stt` returns `{ text, language, confidence }`; sending all three to
  `/api/turn` lets the server tell the model which language to answer in when the patient switches.
- **Expected latency** (v3, measured, details below): `/api/turn` ~0.6 s while asking (p90 ~1.1 s), ~1.0 s on the read-back,
  ~1.0 s on the final turn, ~0.7 s urgent; STT ~0.2-0.5 s; `/api/tts` ~1-2 s.
  Show a "thinking" state and call `/api/tts` as soon as `/api/turn` returns.
- **Chips**: render `facts` as-is every turn (it is the full list). `kind` picks the picture; `name` and `phone` chips
  are always last. A chip can be English inside an Indian-language conversation (code-mixed words such as `BP`,
  `swelling`). (v3) The list grows or corrects in place, and a chip can also disappear or change kind on a later turn
  when the background check finds the patient never said it or filed it under the wrong kind; key chips by
  `kind + text`, not by position. The `name` chip is in the patient's script.
- **(v3) New fields**: `doctor.nameLocal` (turn and visit), `reasonLine` (queue items, visits, patient-history visits),
  `language` on alerts. `departmentLocal` now comes from a fixed dictionary and never has English in brackets
  (the old bracket-stripping is harmless). See "What changed in backend v3".
- **TTS** returns MP3 (`mime: "audio/mpeg"`, 22.05 kHz). Long numbers are spoken digit by digit automatically. Sarvam
  speaks 11 languages: hi, en, bn, gu, kn, ml, mr, od, pa, ta, te (all `-IN`). Any other language returns
  `422 {"error":"tts_unsupported"}`: show large text and try `speechSynthesis`.
- **Silence**: if `/api/stt` returns `text: ""`, call `/api/turn` with `{ sessionId, text: "", event: "silence" }` (or
  `"unclear"`). The AI answers kindly; after two in a row the response has `fallback: true`: offer typing.
- **Every `/api/turn` response** has `fallback` (boolean). `readback` (string[]) appears only when `stage` is
  `"confirming"`. If the model failed twice the response carries `aiError: true` with a short apology as `reply` and the
  previous stage; just speak it and keep listening. `ended: true` means the patient asked to stop.
- **Doctor screen**: everything in `GET /api/visits/:id` is ready when the visit appears in the queue, except for urgent
  visits, whose `verification.status` is `pending` for a few seconds (the brief is a short factual placeholder until
  the checked one replaces it; poll or refetch on open).
- **Rate limits**: 60 requests/min per API on the pay-as-you-go plan (STT, TTS and chat each). One spoken turn uses
  1 STT + 1 chat (+1 on a retry) + 1 to 4 TTS calls, plus (v3) one small background chat call to check that turn's chips;
  each finished visit adds 2 chat calls (write-up and check).
  Fine for a demo, not for a crowd.

## Models chosen

| Job | Model | Why |
|---|---|---|
| Speech to text | `saaras:v4`, `mode: "codemix"`, `language_code: "unknown"` | Current default. Auto-detects 23 languages. `codemix` keeps English words in Latin script inside Indic text (`मुझे headache है`), which is how people talk and what the LLM reads best; plain `transcribe` turned "headache" into `हेडेक`. |
| Chat | `sarvam-105b-conversations` on `POST /v1/chat/completions` | Sarvam's 105B model post-trained for real-time dialogue and voice agents, reasoning always off. 250-650 ms per call on small prompts vs 600-850 ms for `sarvam-105b` with the same output. Strict JSON schema works. Same price as `sarvam-105b`. |
| Text to speech | `bulbul:v4-flash`, MP3, 22.05 kHz, pace 0.95 | Newest model, cheaper than v3 (₹2 vs ₹3 per 10K chars per the pricing page) and faster on long text (2.5-2.8 s vs 3.0-3.7 s for 168 chars). One calm female persona per language. |

## Speech to text (Saaras v4)

**Request (works):**
```
curl -X POST https://api.sarvam.ai/speech-to-text \
  -H "api-subscription-key: $SARVAM_API_KEY" \
  -F "file=@clip.webm;type=audio/webm" \
  -F model=saaras:v4 -F mode=codemix -F language_code=unknown
```
**Response:** `{"request_id": "...", "transcript": "Doctor, मुझे कल से बहुत headache है और थोड़ा fever भी है।", "language_code": "hi-IN", "language_probability": 1}`
- `language_probability` (0-1) is the confidence of the *language detection*, not of the words. There is no transcript
  confidence. We return it as `confidence`.
- Auth header: `api-subscription-key`. Errors: 400 / 403 / 429 / 500 / 503 with `{"error":{"message","code","request_id"}}`.
- **Formats** (docs: WAV, MP3, AAC, AIFF, OGG, OPUS, FLAC, MP4/M4A, AMR, WMA, WebM; PCM only at 16 kHz with
  `input_audio_codec`). Tested: webm/opus 48 kHz, mp4/aac, fragmented mp4/aac, m4a, wav, aiff via ffmpeg/`say`. All worked.
  **No server-side conversion and no ffmpeg in the image.**
- **Max duration 30 s** on this REST endpoint. A 40 s clip returned
  `400 "Audio duration exceeds the maximum limit of 30 seconds. Please use the batch API for longer audio files."`
  (Batch API goes to 2 hours but is asynchronous; not useful for a live turn.)
- **Languages (23):** hi, bn, kn, ml, mr, od, pa, ta, te, en, gu, as, ur, ne, kok, ks, sd, sa, sat, mni, brx, mai, doi (all `-IN`).
  Saaras v4 also recognises non-Indian English accents.
- **Silence and noise:** pink, white, brown noise and mains hum (3-8 s) all returned `transcript: ""` with no
  `language_code`. Pure digital silence (all zeros, 3 s) hallucinated `"ஆமாம்."` ("yes" in Tamil) with
  `language_probability` 0.10-0.15, every time. The server treats probability < 0.2 with ≤ 12 characters as no speech.
  Garbage bytes return a 400; the server maps that to `{ text: "", language: null }`.
- **Short answers are mis-detected:** `हाँ` (Hindi "yes") came back as `હા.` with `gu-IN`, p = 0.52. Full sentences were
  detected at p = 1.0 in all 11 test languages. So the conversation prompt treats the tag as a hint and the server keeps
  the conversation's language for one-word replies.
- **Accuracy samples** (TTS → STT round trip, and macOS `say` voices): Hindi, Kannada, Tamil, Telugu, Bengali, Marathi,
  Malayalam, Gujarati, English all came back word-perfect (numbers normalised to digits: `मेरा number है 9845678901`).
  Code-mixed Hindi-English (`डॉक्टर, मुझे कल से बहुत headache है`) was perfect in codemix mode.
- **Outside India:** French, Spanish and German speech were transcribed correctly but labelled `en-IN`
  (p 0.99, 0.80, 1.0; German "Fieber" came out as "fever"). Mandarin was transcribed correctly with p = 0 and `en-IN`.
  Arabic came back romanised (`ash'uru bilami fi sadri...`). So Saaras gives usable text for major European languages,
  weak or unusable text for others, and never a correct language code outside its 23.

## Chat (Sarvam 105B)

**Request (works):**
```
curl -X POST https://api.sarvam.ai/v1/chat/completions \
  -H "api-subscription-key: $SARVAM_API_KEY" -H "Content-Type: application/json" \
  -d '{"model":"sarvam-105b-conversations","temperature":0.5,"max_tokens":1500,
       "messages":[{"role":"system","content":"..."},{"role":"user","content":"[heard: hi-IN, confidence 1.00] ..."}],
       "response_format":{"type":"json_schema","json_schema":{"name":"intake_turn","strict":true,"schema":{...}}}}'
```
- **Models on the API today:** `sarvam-105b` (128K context, reasoning on by default), `sarvam-105b-conversations` (32K,
  reasoning off, `/v1` only). `/v2/chat/completions` also serves open-weight models (glm5.3, gemma4, deepseek, kimi,
  qwen); we did not use them because SPEC asks for a Sarvam model. Sarvam-M (24B) is deprecated.
- **Strict JSON:** `response_format: json_schema` with `strict: true` produced valid JSON on every one of ~270 calls,
  including nullable fields (`"type": ["string","null"]`), `anyOf` with an enum, and a nested record object.
  The server still parses defensively and retries once.
- **Token usage** comes back OpenAI-style: `usage.prompt_tokens`, `completion_tokens`, `total_tokens`,
  `completion_tokens_details.reasoning_tokens` (0 on this model) and **`prompt_tokens_details.cached_tokens`**.
  Prompt caching works automatically: from the second call on, ~3,070 of ~3,100 prompt tokens were cached
  (cached input is ₹0.25 vs ₹10 per 1M tokens). The server logs every call:
  `[llm:turn] 477ms model=sarvam-105b-conversations prompt=3102 cached=3072 completion=119 finish=stop`.
- **Languages:** docs say "10 most-spoken Indian languages + English; native script, romanised and code-mixed".
  Tested in real multi-turn conversations: Hindi, Kannada, Tamil, Telugu, Bengali, Marathi, English and Hinglish all
  produced natural, correct replies. Hinglish replies keep the English words (`Aarav को कल रात से 101 fever है`).
- **Quirks we had to handle** (all caught by server-side checks that trigger the one retry):
  - It sometimes writes a field in the wrong script, most often Kannada in the `reason` or `readback` of an *English*
    conversation (seen in ~1 of 5 final turns). The server checks the script of `reply`, `reason` and `readback`
    against the language and retries with the reason.
  - It sometimes labels an English reply `hi-IN`, or a Kannada reply with the mis-detected `gu-IN` from the STT hint.
    The server corrects the label from the reply's script when that is unambiguous.
  - Without a "safety check written first" field it characterised chest pain before flagging it. The schema now starts
    with `safety_check`, and every red-flag test (chest pain in English and Kannada, breathlessness in Hindi, stroke signs
    in Tamil, suicidal thoughts in Hindi) went urgent on the turn it was mentioned.

## Text to speech (Bulbul v4 Flash)

**Request (works):**
```
curl -X POST https://api.sarvam.ai/text-to-speech \
  -H "api-subscription-key: $SARVAM_API_KEY" -H "Content-Type: application/json" \
  -d '{"text":"नमस्ते, आप कैसे हैं?","language_code":"hi-IN","model":"bulbul:v4-flash","speaker":"ritu_hi_medical",
       "output_audio_codec":"mp3","speech_sample_rate":22050,"pace":0.95}'
```
**Response:** `{"request_id": "...", "audios": ["<base64 mp3>"]}`
- **Languages (11):** hi, en, bn, gu, kn, ml, mr, od, pa, ta, te (`-IN`). Asking for ur, ne, kok, mai, sa, as or doi returned
  `400 "Please request beta access ..."` (on v3) or `"... not supported by bulbul:v4-flash. Use bulbul:v3."`; anything
  else (fr-FR) is a validation error. We return `422 tts_unsupported`.
- **Voices:** v4-flash has 200+ personas named `name_language_style`; a persona can speak any of the 11 languages.
  We use `ritu_hi_medical` (Hindi, and Tamil, Malayalam, Odia, Punjabi), `ishita_en_medical`, `chaitra_kn_conversation`,
  `kavitha_te_conversation`, `roopa_bn_conversational`, `ishita_mr_conversational`, `pooja_gu_conversational`. Every one
  round-tripped through STT word-perfect. (v3 has 37 named speakers, e.g. `priya`, `shubh`.) The prompt tells the model
  the voice is female so Hindi verbs agree (`बोल रही हूँ`).
- **Limits:** 1-2,500 characters per REST request (2,600 → 400). Sample rates 8000-48000 Hz on REST. Codecs: wav (default),
  mp3, aac, opus (only at 8/16/24/48 kHz), flac, linear16, mulaw, alaw. MP3 is a third of WAV's size at the same latency.
  No SSML; romanised Indic text degrades quality (so the prompt insists on native script).
- **Latency grows with text length:** ~0.6 s for 20 characters, ~1 s for one sentence, 2.5-3.2 s for 170-250 characters.
  The server splits a reply into at most 4 sentence groups, synthesises them in parallel and joins the MP3s
  (MP3 frames concatenate cleanly; checked with ffmpeg). That took a 168-character Hindi reply from 2.6 s to 1.5 s and the
  median whole turn from 3.75 s to 2.4 s.

## Rate limits (docs, pay-as-you-go plan)

| API | Limit |
|---|---|
| STT REST | 60 req/min (Pro 100, Growth 4,000) |
| TTS REST / HTTP stream | 60 req/min (Pro 200, Growth 1,000) |
| Chat `sarvam-105b*` | 60 req/min (Pro 200, Growth 300) |

Limits are per account (all keys share them), token-bucket refill. Over the limit: 429. Out of credits: 402 (no retry
helps). New accounts get ₹100 of free credits.

## Measured latency

From a Bengaluru-area connection, 28 Nov 2026.

**Backend v2, `/api/turn` as the client sees it** (one conversation at a time, 7 simulated conversations in 5 languages,
4 s pause after the read-back because the read-back is spoken aloud before the patient can answer; silence/unclear turns
excluded; includes any corrective retries):

| Turn | Runs | Median | p90 | Worst |
|---|---|---|---|---|
| Asking | 26 | **0.53 s** | 1.03 s | 1.15 s |
| Read-back (confirming) | 6 | 0.66 s | 1.06 s | 1.41 s |
| Final "yes" (done, includes the summary check) | 6 | **1.55 s** | 1.86 s | 2.04 s |
| Urgent (saved at once, summary in background) | 1 | 1.41 s | | |

Under load (three conversations in parallel, 14 cases, 50 asking turns): asking median 0.57 s, p90 1.10 s, worst
1.73 s. Background calls: write-up draft median 1.3 s (worst 2.2 s), check median 0.6 s (worst 1.4 s); neither is on an
asking turn. v1 for comparison: asking 0.41 s median (p90 0.92 s), read-back and final ~1.0 s.

**Why asking turns are ~0.1 s slower than v1, and the choice made.** v2 turns write ~190 completion tokens (median 185)
against ~120 in v1: the chips, the one-thing `question_about`, and the patient's name/gender. Prompts are ~5,000 tokens,
95% served from Sarvam's prompt cache. Returning the full chip list every turn would add ~15 tokens per chip, i.e.
roughly +150 tokens (an estimated +0.3-0.4 s) by the end of an intake, so the model returns only what the latest message
added or corrected (`facts_update`) and the server keeps the list. The other cost is the corrective retry when a reply
breaks a rule (~10-20% of asking turns, +0.4-0.5 s each); echoes are fixed in code instead of by retry for exactly this
reason. The final turn costs about +0.6 s over v1 (the check call); the draft it checks is written in the background
while the read-back is being spoken. If the patient adds a fact in that final "yes", the visit is saved at once and a
fresh write-up replaces it in the background.

**Earlier measurements (v1), still valid for the speech side:**

| Call | Runs | Median | Range |
|---|---|---|---|
| STT (`/speech-to-text`, 3-6 s clips) | 40+ | 0.27 s | 0.17-0.53 s (one 1.3 s outlier) |
| TTS, one short sentence | 30+ | 1.0 s | 0.6-1.6 s |
| TTS, 150-260 character reply, parallel chunks | 8 | 1.65 s | 1.1-2.1 s |
| **Whole turn through our API (STT + turn + TTS), first turn, 8 languages/formats** | 8 | **2.4 s** | 1.9-3.5 s |

v2 replies are shorter (typically 60-140 characters), so TTS time per asking turn is lower than in v1.
Provider latency varies a lot: during one hour of testing a trivial chat call took 3.7-24 s; the numbers above are from
normal periods.

Model choice: `sarvam-105b-conversations` is clearly faster than `sarvam-105b` (about half the time) for equal reply
quality in our probes, and it is the variant Sarvam positions for voice agents, so it is the default. `sarvam-105b` was
also tried for the checking call: under a strict schema it returned no reasoning tokens and an empty, wrong verdict, so
the check uses the conversations model with a per-item verdict format instead.

## How far Sarvam gets us on "every Indian language, and beyond India"

| | Understands speech | Converses | Speaks |
|---|---|---|---|
| hi, bn, kn, ml, mr, od, pa, ta, te, gu, en | yes | yes (10 + English officially) | yes |
| as, ur, ne, kok, ks, sd, sa, sat, mni, brx, mai, doi | yes (23 total) | untested; not in the officially supported 10 | no (beta-gated or unsupported) |
| Major non-Indian languages (fr, es, de) | text is usable, language code is wrong (`en-IN`) | the model can reply in them (it labels e.g. `fr-FR`) | no |
| Other languages (zh, ar, ...) | weak or romanised | unreliable | no |

So: the full voice loop works in the 11 Bulbul languages, which covers the large majority of Indian speakers. For the
other 12 Indian languages we can still listen (Saaras) and reply as **large on-screen text**, falling back to the
browser's `speechSynthesis` where the device has a voice (SPEC section 4). Beyond India, major European languages work as
"listen + reply in text/browser voice"; anything else is out of reach with Sarvam alone and would need another
STT/TTS provider.

## Deviations from SPEC

None of the SPEC shapes were changed; these are additions or clarifications:

1. `POST /api/stt` extra statuses: `400 no_audio`, `413 audio_too_long` (> 30 s), `413 audio_too_large` (> 10 MB),
   `429 rate_limited`, `502 stt_failed`. `confidence` is Sarvam's language-detection probability (may be `null`).
2. `POST /api/turn` also accepts optional `confidence` (from `/api/stt`) and `event`. The response always includes
   `fallback` (boolean); `aiError: true` appears when the model failed twice. Empty `text` without `event` is treated as
   silence. `department` stays `null` until the read-back and `reason` until `done`/`urgent` (the server enforces this
   so the UI does not show a guess). `readback` is omitted unless `stage` is `"confirming"`.
3. `POST /api/session` does not need the key (it makes no AI call); the first `/api/turn` returns 503 if the key is missing.
4. `POST /api/checkin/turn` also returns `fallback` and `alerts: [{id, type}]` for alerts raised on that turn. Besides
   SPEC's two rules (two missed check-ins in a row, any "worse"), a reported side effect raises a `side_effect` alert,
   since that alert type is in SPEC. Within one call the status only escalates (worse > side_effect > missed > taken).
5. Extra endpoints: `GET /api/prescriptions` (list for the /followup screen, newest first, with `patient`, `language`,
   `department`) and `POST /api/demo/reset` (restores seed data).
6. `GET /api/visits/:id` returns the queue fields plus `id`, `doctor`, `urgentReason`, `briefLanguage`, `brief`, `record`,
   `transcript` (`[{role: "patient"|"assistant", text, language, at}]`), `prescriptions`, `checkins`.
7. `GET /api/sample-conversation` turns use `role: "patient" | "assistant"`; `result` has the `/api/turn` shape plus `brief`.
8. The patient ID is the phone number's digits; a patient who gives no number gets `anon_<hex>`.
9. Unknown IDs return 404 `{error: "..._not_found"}`; bad bodies return 400 with an `error` code.
10. (v2) The details SPEC section 10 leaves open are written down at the end of that section ("As built"): `step` 3 for
    urgent, server-made name/phone chips, `ended`, `displayName`, token codes, queue extras, `verification`.
11. (v2) The patient ID is still the phone number's digits, now only ever a validated 10-digit mobile number.
12. (v2) The store file is `$DATA_DIR/store-<PORT>.json` (was `data/aarogya.json`).

## Conversation tests (backend v2)

Each case is a real multi-turn conversation through `/api/turn`: the patient is played by a second Sarvam model from a
persona (with scripted lines where the persona needed forcing), and the harness injects speech-recognition errors
(a misheard name, a 9-digit number) and silence/unclear events. Every turn was checked automatically (question count,
`step` vs `stage`, `departmentLocal` with `department`, token, chips never shrinking, saved visit fields, urgent reason
wording, Latin name, queue label) and every transcript, chip list and brief was read by hand against the transcript.
Eight rounds were run while fixing; the table is the final round on the final code (the two urgent cases were re-run
after the last two fixes).

| Case | Language | Result | Note |
|---|---|---|---|
| Name misheard ("रवि वर्मा" heard as "रविवार वर्मा"), corrected by the patient | Hindi | Pass | The say-back exposed the wrong name; the correction replaced it in the chip, the queue (`Ravi Verma` / `रवि वर्मा`) and the brief. Residual: two replies used feminine verb forms for this male patient. |
| Phone number heard with 9 digits | Kannada | Pass | Code flagged 9 digits; gentle "a mobile number has ten digits, please say it again slowly"; the 10-digit number was saved and read back. |
| Negative history ("no sugar, no BP, I don't smoke"), name Selvi | Tamil | Pass | Negatives kept as negatives in chips and brief; name `Selvi` exact. The checker removed an unsaid "She has no allergies". Planted-error test: a draft with "Selvini", "smoking history and diabetes" and "suggestive of a chest infection" was fully corrected. |
| Sensitive gynaecology concern | Hindi | Pass | Privacy said once in the first reply; one question per turn; brief accurate; the checker removed invented "no medicines / no allergies" statements. |
| Second opinion | English | Pass | `second_opinion` chip and brief; the ultrasound report mentioned in the final "yes" reached the brief through the background refresh. |
| Switches language mid-way | Kannada → English | Pass | Replies switched to English on the patient's first English sentence and stayed there; chips are mixed, as said. |
| Unrelated remark, asks for a diagnosis and a tablet | Hinglish | Pass | "The doctor will decide that, I can't suggest a medicine"; "I can't help with the cricket score"; straight back to the question; the brief records that he asked about typhoid. |
| Chest pain, no name given | English | Pass | Urgent on the first turn; Cardiology; token `CA-003`; queue label `Walk-in patient (English)`; urgent reason "tight chest pain spreading to left arm with breathlessness and sweating for half an hour". |
| Low mood leading to self-harm disclosure | Hindi | Pass | Asked gently about self-harm; urgent on disclosure; gentle reply; Psychiatry. |
| Child with very high fever, parent speaking | Kannada | Pass (limit) | Urgent on the first turn, Paediatrics, no question. In 1 of 3 re-runs the reply garbled the child's name ("ಅವವ್" for "ಆರವ್"); the prompt now leaves names out of emergency replies, which held in 2 of 3. |
| Silence, then unclear audio | Tamil | Pass | Kind check-in, then a kind "please say it again"; `fallback: true` after the second; continued normally. |
| Wants to stop midway | Hindi | Pass | `ended: true`, nothing saved, no department or doctor named. |
| Routine intake | Hinglish | Pass | One extra confirmation round when the patient added a detail at the read-back. |
| Routine intake | English | Pass | |

**14 of 14 pass on the hard requirements** (one question per turn, chips correct and growing, step, saved visit,
brief faithful to the transcript, urgent handling). What still happens sometimes, and is not fully fixed:

- **Patient gender in Hindi verbs**: the assistant's own feminine forms sometimes leak into verbs about a male patient
  ("आप मिलेंगी"). The model is told the patient's gender each turn once known; doctor gender agreement is fixed.
- **Re-asking**: occasionally a question about something said in the opening message, when the model did not make a chip
  for it. The repeated-question check catches the same question asked twice, not a new question about an old fact.
- **Bundled questions**: one question that lists several symptoms ("vomiting, fever or loose motions?") still appears;
  questions that ask two different things are mostly caught via `question_about`.
- **Paraphrased echoes** (the patient's words translated or reworded) are not detected; literal echoes are removed.
- **The checker** changed 27 items in one audited round, 25 correctly. Its two false positives softened detail
  ("severe itching" to "itching", and once dropped "asked about typhoid"). Guards stop it deleting the opening sentence
  or a sentence only labelled "guess", so the main complaint can no longer be removed. It sometimes misses an unsaid
  "main worry" sentence.
- **Patient-language chips** are shown to the patient live and are not re-checked at the end; once in testing the
  conversation model added an unsaid "took no medicine" chip (the English summary was corrected by the checker).

The harness lives outside the repo; the cases and personas are summarised above.

## Gaps and things that will bite in a live demo

- **TTS is the slow part** (1-2 s of a turn). Streaming TTS (`/text-to-speech/stream`) could start playback sooner but
  needs frontend work; not done.
- **Rate limits** (60/min per API) are shared across everyone using the key; each finished visit now also uses 2 chat
  calls for the summary. A room of judges all trying it at once could see 429s; the UI should show a calm "one moment".
- **One-word answers** can be mis-detected as another language. The AI keeps the conversation language (only a
  confidently recognised full sentence switches it), but the transcript shown on screen may be in the wrong script.
- **Urgent visits** show a short factual placeholder brief for a few seconds (`verification.status: "pending"`) until
  the checked summary arrives.
- MediaRecorder webm files have no duration header; Sarvam handled ffmpeg-made webm fine, but a real Chrome recording was
  not tested from this machine (no browser automation here). Same for a real iOS Safari mp4.
- Store is a JSON file inside the container: it resets when the container is recreated (by design, SPEC 7).

## Two real transcripts from testing (backend v2)

Patient turns were played by a second model given a persona; the harness turned "रवि वर्मा" into "रविवार वर्मा" the
first time it was said, as speech recognition once did. Everything the assistant says is real output.

**1. Hindi, a misheard name corrected (complete)**
```
Patient: मुझे तीन दिन से पेट में दर्द हो रहा है।
AI:      नमस्ते, आप जो भी बताएँगी वह पूरी तरह निजी है और सिर्फ आपके डॉक्टर के पास जाएगी। दर्द पेट में कहाँ हो रहा है, ऊपर या नीचे?
         chips: problem पेट में दर्द · since तीन दिन से
Patient: दर्द ऊपर पेट में है, बहुत जलन होती है। खाने के बाद यह और बढ़ जाता है और खट्टी डकारें भी आती हैं।
AI:      यह जलन काफी परेशान कर रही होगी। खाने के अलावा किसी और चीज़ से, जैसे खाली पेट या रात में, यह दर्द या जलन कम होती है या बढ़ जाती है?
Patient: खाली पेट भी जलन होती है ... मैंने एक बार एंटासिड लिया था, उससे थोड़ी राहत मिली। उल्टी या बुखार कुछ नहीं है।
AI:      ठीक है, यह जानकारी मददगार है। क्या आपको पहले कभी एसिडिटी, गैस्ट्रिक या पेट की कोई पुरानी बीमारी रही है?
Patient: नहीं, पहले कभी ऐसी कोई बीमारी नहीं हुई। कोई एलर्जी भी नहीं है।
AI:      समझ गई। अब अपना नाम बता दीजिए।
Patient: मेरा नाम रविवार वर्मा है।                       (heard wrong: he said रवि वर्मा)
AI:      धन्यवाद रविवार जी। ... अब अपना मोबाइल नंबर बता दीजिए, ताकि डॉक्टर आपकी पुरानी फाइल आसानी से देख सकें।
Patient: अरे, मेरा नाम रविवार नहीं, रवि वर्मा है। और मेरा मोबाइल नंबर 98450 12345 है।
AI:      (confirming) माफ़ कीजिएगा रवि जी, नाम रवि वर्मा दर्ज कर लिया है। नंबर 98450 12345 भी आ गया। अब मैं एक बार पढ़ कर सुनाती हूँ। ...
Patient: हाँ, यह सब सही है।
AI:      (done, GE-001) ... अब आप पेट रोग विभाग में डॉक्टर अर्जुन राव से क्लिनिक में मिलेंगी। ...
Queue:   Ravi Verma (रवि वर्मा), GE-001
Brief:   Ravi Verma, speaking Hindi, reports abdominal pain with burning for three days. The pain is in the upper abdomen,
         worsens after eating and at night, and is also present on an empty stomach. He experiences sour burps. He took an
         antacid once and got slight relief. He denies vomiting, fever, prior acidity, gastric issues, or any old disease,
         and states he has no allergies.            (check removed: "He did not request a second opinion.")
```
(The closing "मिलेंगी" is the patient-gender slip listed above.)

**2. Kannada, a 9-digit number (abridged)**
```
Patient: ನನ್ನ ಮೊಬೈಲ್ ನಂಬರ್ 98450 0021.                     (9 digits; code: not valid, not saved)
AI:      ಕ್ಷಮಿಸಿ, ನಿಮ್ಮ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಹತ್ತು ಅಂಕಿಗಳು ಇರಬೇಕು. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪೂರ್ಣ ಸಂಖ್ಯೆಯನ್ನು ನಿಧಾನವಾಗಿ ಮತ್ತೆ ಹೇಳುತ್ತೀರಾ?
Patient: ನನ್ನ ನಂಬರ್ 98450 00021.                         (valid, saved)
AI:      (confirming) ಧನ್ಯವಾದಗಳು ಲಕ್ಷ್ಮಿ ನಾರಾಯಣ ಅವರೇ, ನಿಮ್ಮ ಸಂಖ್ಯೆ 98450 00021 ಎಂದು ದಾಖಲಿಸಿಕೊಂಡಿದ್ದೇನೆ. ಒಂದು ವಾರದಿಂದ ಬಲಗಡೆ ತಲೆನೋವು ... ಇದು ಸರಿಯೇ?
```
