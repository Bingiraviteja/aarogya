# Aarogya — build spec (Round 2 prototype)

This file is the contract every pod builds against. If something here is wrong or impossible, say so in your report instead of silently changing it.

## 1. What we are building
Aarogya is a voice-first assistant for doctor visits. Patients just talk; doctors just listen.

1. The patient taps once and speaks in any language. Nobody picks a language. The app detects it from speech and replies in the same language, by voice.
2. The AI has a warm, patient conversation, like a good nurse, and asks medically relevant follow-up questions until it has what a doctor needs. There is no fixed number of questions.
3. It reads back what it understood. The patient confirms or corrects.
4. It tells the patient the right department, with one plain reason, and the matched doctor.
5. The doctor opens a queue, taps a patient, and HEARS a ~30-second brief. Nobody reads a report.
6. Each patient has a history that the AI and any doctor can use.
7. After the consult, a voice check-in asks about medicines. Missed doses or feeling worse raise an alert for the doctor.

Never: diagnose, name a disease as certain, suggest medicines, or continue questioning on a red flag.

## 2. Hackathon rules that constrain the build (hard requirements)
- `docker compose up` on a clean machine starts the app. Port 3000 shows OUR app.
- The app must start and show its main screen with NO `.env` and NO keys. Features that need a key show a friendly "key not set" state.
- `.env.example` lists every variable with placeholders. Never commit a real key. `.env` is gitignored.
- Voice-first: the main task is done by speaking.
- The repo will be public. Do not put any private notes, real patient data, or company names in it.

## 3. Shape
One container. Node 22, Express (ESM, plain JS). The server serves the built frontend and the API.

```
aarogya/
  docker-compose.yml      one service "app", ports "3000:3000", env_file optional (must not fail if .env is missing)
  Dockerfile              multi-stage: build web/ (npm ci && npm run build -> web/dist), then run server/
  .env.example
  README.md
  server/                 BACKEND POD owns this
    index.js  routes/  sarvam.js  llm.js  store.js  prompts/  seed/
  web/                    FRONTEND POD owns this (React + Vite, plain JSX, Tailwind)
  docs/                   SPEC.md, DESIGN.md, SARVAM_NOTES.md
```
Server serves `web/dist` as static files with SPA fallback. If `web/dist` is missing (during development), `/` returns a small placeholder page.

Env vars: `SARVAM_API_KEY` (optional), `PORT` (default 3000), `DOCTOR_LANGUAGE` (default `en-IN`).

## 4. Voice stack: Sarvam
- Speech to text: Sarvam, with language auto-detection. Returns text + language code.
- LLM: Sarvam chat model.
- Text to speech: Sarvam.
- The key stays on the server. The browser only talks to our `/api/*`.
- Exact models, request shapes, limits and measured latency go in `docs/SARVAM_NOTES.md`, taken from Sarvam's live docs and real test calls, never from memory.
- If Sarvam cannot speak or understand a language, fall back in this order: reply as large on-screen text; browser `speechSynthesis` if a voice exists.

## 5. API contract (JSON unless noted)
All key-dependent endpoints return `503 {"error":"key_not_set"}` when `SARVAM_API_KEY` is missing.

**Health**
- `GET /api/health` -> `{ ok: true, voiceAI: boolean }`

**Speech**
- `POST /api/stt` multipart field `audio` (webm/opus or wav, up to ~30 s) -> `{ text, language, confidence? }`. Empty or unintelligible audio -> `{ text: "", language: null }` (200, not an error).
- `POST /api/tts` `{ text, language }` -> `{ audio: <base64>, mime }`. If the language is not supported -> `422 {"error":"tts_unsupported"}`.

**Patient conversation**
- `POST /api/session` `{ kiosk?: boolean }` -> `{ sessionId }`
- `POST /api/turn` `{ sessionId, text, language }` ->
  ```
  { reply,                // what to say to the patient, in the patient's language
    language,             // language of reply (BCP-47 like "hi-IN")
    stage,                // "asking" | "confirming" | "done" | "urgent"
    department,           // from the fixed list, or null until known
    reason,               // one plain line in the patient's language, or null
    doctor,               // { id, name, department, mode: "online"|"in_clinic" } or null
    visitId,              // set once stage is "done" or "urgent"
    readback }            // optional string[]: the read-back as 3 to 6 short points in the patient's language, only when stage is "confirming"
  ```
  The server holds the conversation per session. The LLM also returns, for the server only: `patient {name, phone}`, `brief` (about 75 words, in the doctor's language), `record` (structured answers + key phrases in the patient's own words), `urgent_reason`.
  - When the LLM learns the phone number, the server looks up the patient and feeds past visits into later turns.
  - On "done": the server saves the visit (brief, record, department, doctor, language, transcript).
  - On "urgent": the server saves the visit flagged urgent, at the top of the queue.
  - Special input `text: ""` with `event: "silence"` or `event: "unclear"` lets the AI respond kindly to silence or unclear audio. The server counts consecutive failures and returns `fallback: true` after two, so the UI can offer typing.
- `GET /api/sample-conversation` -> a seeded example conversation `{ language, turns: [{role, text}], result }` that the UI can replay when no key is set.

**Doctor**
- `GET /api/queue` -> `[{ visitId, patient {id,name,age?,phone}, department, language, mode, secondOpinion, urgent, createdAt, briefPlayed, feedback }]`, urgent first, then newest. (Plus the fields in section 10, including `reasonLine`.)
- `GET /api/visits/:id` -> full visit: `brief`, `record`, `transcript`, `prescriptions`, `checkins`.
- `GET /api/patients/:id` -> `{ patient, visits: [...] }` (history timeline).
- `POST /api/visits/:id/played` -> marks the brief as heard.
- `POST /api/visits/:id/feedback` `{ accurate: boolean, note? }`
- `POST /api/visits/:id/prescriptions` `{ medicine, dose, days }` -> prescription with `id`.
- `GET /api/alerts` -> `[{ id, visitId, patient, language, type: "missed_doses"|"feeling_worse"|"side_effect", detail, createdAt, resolved }]`
- `POST /api/alerts/:id/resolve`

**Follow-up check-in**
- `POST /api/checkin/start` `{ prescriptionId }` -> `{ sessionId, reply, language }` (the AI opens in the patient's language from the visit)
- `POST /api/checkin/turn` `{ sessionId, text, language }` -> `{ reply, language, status: "taken"|"missed"|"side_effect"|"worse"|null, done }`
  - The server logs each check-in. Two missed in a row, or any "worse", creates an alert.

**Departments (fixed list):** General Medicine, Gastroenterology, Dermatology, Gynaecology, Orthopaedics, Cardiology, ENT, Paediatrics, Psychiatry, Neurology, Pulmonology.

## 6. The conversation prompt (server/prompts)
Product rules. Follow all of them.
- Describe intent and tone. Do NOT script sentences for the AI to say.
- No cap on questions. Ask one at a time, the way a good clinician takes a history: onset, location, character, severity, what makes it better or worse, associated symptoms, relevant past illness, medicines already taken, allergies, reports, whether this is a second opinion. Never repeat a question already answered. Stop when a doctor would have enough.
- Warm, unhurried, kind. Acknowledge worry or pain before the next question. Simple everyday words.
- Early on, reassure the patient that what they share is private and goes only to their doctor. This matters for sensitive issues: the patient says it once, privately, so they need not repeat it face to face.
- Reply in the language the patient is speaking. Follow them if they switch. Mixed speech (Hindi + English, Tanglish, Kanglish) is normal; keep the everyday English words they use.
- Ask for name and phone number naturally in the conversation (the phone number is the patient ID).
- Before finishing, read back what you understood in simple words and ask if it is right. Save nothing as final until they confirm.
- Then tell them the department and why, in one plain line.
- Never diagnose. Never suggest medicines. The doctor decides.
- Red flags (chest pain, breathlessness, fainting, stroke signs, heavy bleeding, very high fever in a child, thoughts of self-harm, and anything a clinician would treat as an emergency): stop questions, set stage "urgent", tell them calmly to get help now.
- Output strict JSON only. The server parses defensively and retries once on bad JSON.
- Prompt layout for caching: all fixed rules, the department list and the output schema first; patient history and the conversation last. Log the provider's token usage (and cached tokens if reported) per call.

## 7. Seed data (server/seed)
- One doctor per department, with name, languages, and online or in clinic.
- Demo patients with past visits, in different languages: an elderly Kannada-speaking man with diabetes; a Hindi-speaking woman with a gynaecology concern; a Telugu speaker wanting a second opinion on a knee; an urgent chest-pain case; one English speaker. Each has a ready brief so the doctor screen works with no key.
- One prescription with check-in history that has already raised an alert.
- The store is a JSON file created from the seed at first start. It must work with no volume mounted.

## 8. Screens (frontend; visual design comes from docs/DESIGN.md)
- `/` Patient. It should feel like a conversation, not an app. One obvious way to start: the first tap opens the mic and the PATIENT speaks first (the app cannot greet by voice before it knows the language; the screen invites speech with greetings cycling through several scripts). From the first reply on it is hands-free: the app speaks, then listens by itself, and detects when the patient stops talking. Large on-screen text mirrors the voice. No forms, no menus, no language picker. `/?kiosk=1` resets for the next person after finishing.
- `/doctor` Queue, patient view with a big "Play brief", history, feedback (accurate / needs correction + note), add prescription, alerts.
- `/followup` Run a voice check-in for a prescription (demo button "Run check-in now").
- A small, unobtrusive way to move between the three for the demo.

**When things go wrong (frontend + server together)**
- Silence: the AI gently checks in and keeps listening. After two in a row, also offer typing or tap answers.
- Noise or unclear audio: ask kindly to repeat, never blame the patient. After two failures, offer typing.
- Misheard words: the read-back catches them.
- Red flag: full-screen emergency state with a call-108 button and "talk to a person" (which shows "Please show this screen to the front desk"; the urgent queue entry already alerts the doctor, so no extra endpoint).
- Audio: the browser records with MediaRecorder in whatever format it supports (webm/opus on Chrome and Android, mp4/aac on iOS Safari) and posts it as-is; the server accepts both and converts if Sarvam needs it.
- Static on-screen labels (a dozen short strings) live in a small frontend dictionary for en, hi, kn, ta, te, bn, falling back to English. Everything the AI says is generated.
- Mic blocked or unsupported: explain simply and switch to typing. Everything else still works.
- No voice for a language: large text instead.
- AI error or bad JSON: retry once, then apologise briefly and keep the conversation.
- No key: the app still loads. The patient screen shows a friendly "voice AI key not set" state with a replay of the sample conversation. The doctor screen works fully on seed data; "Play brief" uses the browser's speech synthesis.

## 9. Done means
1. Clean clone, no `.env`: `docker compose up` -> http://localhost:3000 shows the patient screen; the doctor screen plays a seeded brief.
2. With the key: a patient speaks Hindi (or Kannada, Tamil, Telugu, English) without choosing a language, has a natural back-and-forth, confirms the read-back, and is routed to a department.
3. The new visit appears in the doctor queue and the brief plays.
4. A check-in with a missed dose raises an alert.
5. A red-flag sentence triggers the emergency screen and an urgent queue entry.

## 10. Version 2 additions (28 Nov, after the first build)
The first UI was too plain. Version 2 makes the screen show what the assistant has understood, and gives the doctor a glanceable summary beside the spoken brief. These fields are added to the contract.

**`POST /api/turn` also returns**
- `facts`: the cumulative list of what has been understood so far, in the patient's language, each `{ kind, text }` with a very short `text` (2 to 5 words). `kind` is one of: `problem`, `where`, `since`, `severity`, `worse`, `better`, `other_symptoms`, `tried`, `history`, `allergy`, `reports`, `second_opinion`, `name`, `phone`. The list only grows or corrects itself; it is sent in full every turn. The UI shows these as chips so the patient can see they were heard.
- `step`: `1` while asking, `2` while confirming, `3` when done (for the journey strip).
- `departmentLocal`: the department name in the patient's language and script, sent whenever `department` is sent.
- `token`: a short queue token such as `G-014`, sent when stage is `done` or `urgent`.
- `doctor.gender`: `"f"` or `"m"`, so generated sentences agree grammatically.

**Visits (`/api/queue`, `/api/visits/:id`, `/api/patients/:id`)**
- `patient.name` is always in Latin script (transliterated) so any doctor can read it; `patient.nameNative` carries the name as the patient said it, when different.
- `reason` (patient-language) and `reasonEn` are saved on the visit.
- `facts` are saved on the visit, plus `factsEn`: the same list in English for the doctor.
- `quotes`: up to 3 of the patient's own key phrases, each `{ text, language, english }`.
- `urgentReason` describes what the patient reported (for example "chest pain with breathlessness for 30 minutes"), never a suspected diagnosis.
- `token` as above. `briefLanguage`, `doctor` as already implemented.

**Also part of the contract now (already built):** `GET /api/prescriptions`, `POST /api/demo/reset`, `fallback` and `alerts` on check-in turns, `aiError` on `/api/turn`.

**Conversation quality rules added**
- Spoken replies are short: one or two brief sentences and exactly one question. Do not repeat the patient's answer back to them; the chips on screen already show it was heard. The read-back happens once, at the confirming stage.
- Names and phone numbers are the things speech recognition most often gets wrong. When the name is first captured, say it back naturally and let the patient correct it; the read-back states the name and number clearly.
- The brief must contain only what the patient said. Negatives stay negative ("does not smoke"). Before a visit is saved, the brief is checked against the transcript and corrected.
- The sample conversation used with no key is short (about 8 turns) so the replay takes under a minute.

**As built (backend v2 and v3, 28 Nov): details the shapes above leave open.** Items marked (v3) came from the frontend pods' live runs. Exact JSON examples are at the top of `docs/SARVAM_NOTES.md`.
- `step` is `3` for `urgent` as well as `done` (the visit is handed to the doctor in both). Silence and unclear turns keep the current step.
- `facts` kinds `name` and `phone` are added by the server from validated values (the phone chip is the number in two groups, `98450 12345`); the model writes only the clinical kinds. Each kind can have several chips (for example two `other_symptoms`).
- (v3) The `name` chip is in the patient's script, transliterated when the recogniser wrote it in Latin letters (`ಲಕ್ಷ್ಮಿ ದೇವಿ` in a Kannada conversation); Latin only in English conversations. The Latin form is `patient.name` on visits, for the doctor.
- (v3) Each kind means what reads naturally after the doctor screen's label: `worse`/`better` only for what changes the main problem; any symptom the patient does not have ("no fever") is `other_symptoms`; "never had this before" is `history`; a medicine or remedy (and whether it helped) is `tried`; home readings are `reports`; `second_opinion` only when they want one (a first visit has no such chip).
- (v3) Chips are checked against what the patient said: after each asking turn in the background, and always before the read-back is returned and before a visit is saved. A chip the patient never said is removed (or corrected), and the check may re-file a chip under the right kind, so on a later turn a chip can disappear or change kind. Otherwise the list only grows or corrects itself.
- (v3) `departmentLocal` is never generated: it comes from a fixed, reviewed dictionary (one plain everyday name per department for hi, kn, ta, te, bn, mr, gu, ml, pa, od, en; for example `पेट रोग विभाग`, `ನರರೋಗ ವಿಭಾಗ`, `Stomach and digestion`), chosen by department and the conversation's language; any other language gets the plain English name. The same value is on turns, queue items, visits and patient history.
- `doctor` is `{ id, name, nameLocal, gender, department, mode }` everywhere it appears (turn, visit). (v3) `nameLocal` is the doctor's name in the patient's script, from a fixed list per language (`डॉक्टर अर्जुन राव`); the Latin `name` for English or an unlisted language.
- `POST /api/turn` may also return `ended: true` when the patient asked to stop; nothing is saved and the UI can return to the start screen.
- `token` is a two-letter department code and a running number: `GM` General Medicine, `GE` Gastroenterology, `DE` Dermatology, `GY` Gynaecology, `OR` Orthopaedics, `CA` Cardiology, `EN` ENT, `PA` Paediatrics, `PS` Psychiatry, `NE` Neurology, `PU` Pulmonology (for example `GE-016`).
- Every `patient` object (queue, visit, patient history, alerts, prescriptions) has `displayName`: the Latin-script name, or `"Walk-in patient (<language>)"` when no name was given (common for emergencies), so the queue never shows a blank name. `name` stays `null` in that case.
- Queue items also carry `token`, `departmentLocal`, `urgentReason` and `chiefComplaint` (English, from `factsEn`), so the queue can be rendered without opening each visit.
- (v3) Queue items, visits and patient-history visits carry `reasonLine`: one short English line, problem · since, from `factsEn` (`"Burning upper stomach · 3 days"`, `"Daughter has high fever · since last night"`); just the problem when no duration was given; `null` only when nothing is known.
- (v3) Alerts carry `language` (the visit's language).
- Visits carry `verification: { status, corrections }`: `checked` once the brief, `factsEn` and record were compared with the transcript (corrections lists what was changed), `pending` for a few seconds after an urgent visit is saved (the patient is never kept waiting; the checked summary replaces the first one), `unchecked` or `failed` if the AI was unavailable. A normal visit is checked before it is saved; if the patient's final "yes" added a fact, a fresh checked summary replaces it a couple of seconds later.
- The check covers the brief, `factsEn` and the key record fields, and (v3) the patient-language `facts` (see above); chip changes appear in `verification.corrections` marked "(patient chip)".
- (v3) The brief says the patient's name once, at the start, exactly as `patient.name` (the stored record's name for a returning patient); it does not assume the patient's gender. `factsEn`, quote translations, `reasonEn` and `urgentReason` start with a capital letter.
- (v3) Spoken replies never assume the patient's gender (phrasing that works for anyone); emergency replies contain no names; a closing reply has no question; an asking reply is at most one short sentence before its question (two on the first turn); nothing already known is asked again.
- (v3) `secondOpinion` on a visit comes from the checked record when the writer could tell (true or false), otherwise from a `second_opinion` chip.
- `reason` and `reasonEn` may be `null` on urgent visits (the emergency message comes first).
- The store location is set by `DATA_DIR` (default `data/`, `/app/data` in Docker), one file per port: `store-<PORT>.json`. (v3) Store schema version 3: an older store file is replaced from seed on start.
