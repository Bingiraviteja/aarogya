# Aarogya

A voice-first assistant for doctor visits. The patient taps "Talk to Nurse" and talks in their own language; Aarogya
asks short follow-up questions like a good nurse, reads back what it understood, and chooses the right department and
doctor. The journey then continues on demo screens: request a callback, take the doctor's call, get a summary and
prescription, set reminders, order medicines, or book a hospital visit. A doctor's app shows the other side.

**What is real and what is demo.** The voice conversation, the follow-up questions, the read-back and the department
routing are real and run on the server. The screens after the doctor card and the doctor's app (`/flow/...`) use
invented data and never call the server: no call is placed and nothing is booked or ordered. It never diagnoses and
never suggests medicines; danger signs open an emergency screen with a 108 call button.

Speech recognition, conversation and speech synthesis run on [Sarvam AI](https://docs.sarvam.ai).

## Run it

**With Docker (recommended):**
```
cp .env.example .env      # optional: add your Sarvam key
docker compose up --build
```
Open http://localhost:3000. Tap the green microphone and talk. When the conversation ends the doctor card opens;
"I'm a doctor" on the home screen opens the doctor's app. An earlier patient side (`/me`, phone 9000000102 and the
demo code shown) and doctor desk (`/doctor`, PIN 1234) are still in the code.
Without a `.env` file the app still starts: the home screen says the voice key is not set, and the microphone plays
a sample conversation that leads into the same journey.

**With Node 22 directly:**
```
npm --prefix web ci && npm --prefix web run build     # builds web/dist (skip to run the API only)
npm --prefix server ci
node server/index.js                                   # reads .env from the repo root if present
```
`PORT=3001 node server/index.js` to use another port.

**Where the demo data lives.** The store is a JSON file created from `server/seed/` on first start, at
`$DATA_DIR/store-<PORT>.json` (default `data/store-3000.json` in the repo, `/app/data/store-3000.json` in Docker).
Each port gets its own file, so several dev servers can run side by side without sharing data. For tests, point
`DATA_DIR` at a temporary folder (`DATA_DIR=$(mktemp -d) PORT=3100 node server/index.js`), or use `DATA_DIR=memory`
to keep everything in memory. Delete the file (or `POST /api/demo/reset`) to start fresh; a file from an older
version of the app is replaced automatically. Docker needs no volume (the data resets when the container is
recreated); mount one on `/app/data` to keep it.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `SARVAM_API_KEY` | (none) | Sarvam key for speech-to-text, chat and text-to-speech. Optional. |
| `PORT` | `3000` | Port for `node server/index.js` (the container always listens on 3000). |
| `DOCTOR_LANGUAGE` | `en-IN` | Language of the doctor's spoken brief. |
| `DATA_DIR` | `data/` (`/app/data` in Docker) | Folder for the demo data file `store-<PORT>.json`; `memory` writes nothing. |

## API in brief

All JSON. Endpoints marked * need the key and return `503 {"error":"key_not_set"}` without it.

| Endpoint | What it does |
|---|---|
| `GET /api/health` | `{ ok, voiceAI }` |
| `POST /api/stt`* | multipart `audio` (webm/opus, mp4/aac, wav; up to 30 s) → `{ text, language, confidence }` |
| `POST /api/tts`* | `{ text, language }` → `{ audio (base64 MP3), mime }`; `422` if the language has no voice |
| `POST /api/session` | `{ kiosk? }` → `{ sessionId }` |
| `POST /api/turn`* | `{ sessionId, text, language, confidence?, event? }` → `{ reply, language, stage, step, facts, department, departmentLocal, reason, doctor, visitId, token, readback?, fallback, ended?, aiError? }` |
| `GET /api/sample-conversation` | a seeded example conversation for the no-key replay |
| `GET /api/queue` | doctor queue, urgent first, then newest (token, patient with `displayName`, complaint, urgent reason) |
| `GET /api/visits/:id` | full visit: brief, English facts, patient quotes, reasons, record, transcript, prescriptions, check-ins |
| `GET /api/patients/:id` | patient and visit history (the patient ID is the phone number) |
| `POST /api/visits/:id/played` · `/feedback` · `/prescriptions` | mark brief heard; `{accurate, note?}`; `{medicine, dose, days}` |
| `GET /api/prescriptions` | all prescriptions (for the follow-up screen) |
| `GET /api/alerts` · `POST /api/alerts/:id/resolve` | missed doses, feeling worse, side effects |
| `POST /api/checkin/start`* · `POST /api/checkin/turn`* | voice medicine check-in for a prescription |
| `POST /api/demo/reset` | restore the demo data |

## What works without a key

The whole doctor side (queue, playing a seeded brief through the browser's voice, history, feedback, prescriptions,
alerts), the sample conversation replay, and every screen. Speech, the live conversation and check-ins need the key.

## How the conversation works

`server/prompts/conversation.js` describes the intake nurse's intent rather than scripting sentences: take a history one
question at a time, never repeat a question, reassure about privacy, ask for name and phone, read back and confirm, then
route to one of 11 departments with a plain reason. Red flags (chest pain, breathlessness, stroke signs, heavy bleeding,
self-harm and similar) stop the questions immediately and mark the visit urgent. The model never diagnoses or suggests
medicines.

- **Short spoken turns.** Each reply is a few words at most and exactly one question. What the patient said appears on
  screen as short chips (`facts`), so the reply never repeats it back. The server checks every reply (question count,
  length before the question, repeating the patient's words) and asks the model once more if a reply breaks the rules.
- **Names and numbers.** The name is said back so the patient can correct it, and the corrected name is the one saved.
  Mobile numbers are checked in code (10 digits, starting 6-9); a wrong-length number is never saved and the patient is
  gently asked again; the assistant can only ever say back the validated number.
- **A checked summary for the doctor.** When the read-back is spoken, a second call starts writing the doctor's brief,
  English facts and the patient's own key phrases from the transcript. When the patient confirms, a checking call
  goes through that draft item by item against what the patient actually said (a denied habit written as present, a
  detail never said, a guessed diagnosis) and the server applies its fixes. Quotes must appear word for word in the
  transcript. Urgent visits are saved at once and the checked summary follows a few seconds later.
- **Safe output.** Output is strict JSON; the server checks it (including that every patient-facing field is in the
  patient's script) and retries once. Fixed instructions come first so the provider can cache them; every call logs
  its token usage and cached tokens.

## Limits (honest)

- This is a hackathon prototype, not a medical device. It does not diagnose and must not be used for real triage.
- Full voice (listen, talk, speak) works in 11 languages: Hindi, English, Bengali, Gujarati, Kannada, Malayalam, Marathi,
  Odia, Punjabi, Tamil, Telugu. Twelve more Indian languages are understood but answered as on-screen text (or the
  browser's voice if the device has one). Outside India, major European languages are understood roughly; others are not.
- A spoken turn takes about 2-3.5 seconds, most of it speech synthesis; the final turn adds about a second for the
  summary check.
- Sarvam's pay-as-you-go plan allows 60 requests per minute per API, shared by everyone using the key.
- Very short answers ("haan", "ok") can be mis-detected as another language; the assistant keeps the conversation's
  language, and the read-back catches misheard words.
- Data is a JSON file with no authentication and no encryption. It resets when the container is recreated.
  All bundled patients, doctors and phone numbers are fictional.
