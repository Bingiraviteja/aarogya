# Aarogya — project guide for an AI coding assistant

Read this first. It is the up-to-date picture of the project (as of 29 Nov 2026): what it is, how to run it on a new machine, how it is built, what works, what is unfinished, and the rules to keep.

## 1. What it is
Aarogya is a voice-first assistant for doctor visits, built for India's languages. It is a hackathon entry ("One idea. A voice-first India.", Round 2: a working build, a 3-minute demo video and a pitch deck).

**The problem.** Every doctor visit starts from zero: "Where does it hurt? Since when? What have you taken?" Typed intake forms get abandoned, and doctors do not read the reports they produce, so the questions start again. Most patients also do not know which department to see, and many hold back on sensitive problems face to face.

**The product.**
- **Patient:** taps once and talks, in any language. Aarogya asks medically relevant follow-up questions one at a time, like a good nurse, reads back what it understood, routes the patient to the right department with a plain reason, and gives a visit pass with a token.
- **Doctor:** signs in, sees only their own patients, and *hears* a 30-second spoken brief instead of reading a form. Facts, the patient's own words, history, prescriptions and alerts are on one screen.
- **Follow-up:** the patient side ("My health") shows medicines, doses and reminders. A check-in arrives as an incoming-call screen; the patient answers by voice. Missed doses, side effects or feeling worse raise an alert for the doctor.
- **Safety:** it never diagnoses and never suggests medicines. Red-flag symptoms (chest pain with breathlessness, stroke signs, a child's fit, self-harm, heavy bleeding) stop the questions and show an emergency screen with a 108 call button.

## 2. Set it up (do these in order)
1. **Check tools.** `docker --version` and `docker compose version` (Compose 2.24+). If Docker is missing, ask the user before installing (Docker Desktop, or on macOS `brew install colima docker docker-compose && colima start`).
2. **Keys (optional).** `cp .env.example .env`. Ask the user to put their own keys in `.env` themselves rather than pasting them in chat. Never print, log or commit `.env`. With no keys the app still starts and shows a sample conversation and demo data. For real voice you need at least `SARVAM_API_KEY` (speech in, speech out, and a fallback conversation model). A stronger conversation model is optional through `LLM_PROVIDER` (see section 5).
3. **Start.** `docker compose up -d --build` from this folder. The first build takes a few minutes.
4. **Verify.** `curl -s localhost:3000/api/health` returns `{"ok":true,"voiceAI":...,"providers":{...}}`. `voiceAI` is `true` only when keys are set; `providers` shows which service does each stage.
5. **Tell the user** to open http://localhost:3000 and how to sign in (section 3). The microphone only works on `localhost` or HTTPS; a phone on the same Wi-Fi needs an HTTPS tunnel.

Without Docker (Node 22): `npm --prefix web ci && npm --prefix web run build && npm --prefix server ci && node server/index.js`.

Tests: `node server/test/api.test.mjs` (no keys needed, 143 checks) and `node server/test/smoke-key.mjs` (real calls using `.env`).

## 3. Using it
| URL | What |
|---|---|
| `/` | Welcome. Tap the green microphone ("Talk to Nurse"), allow the microphone, talk. Hands-free after that. When the conversation ends the doctor card opens. Below the microphone: "Your history" and "I'm a doctor" (the new journey screens). |
| `/me` | Patient side, "My health": today's medicines (tap when taken), next check-in call, visit pass, prescriptions, past visits, "Talk to Aarogya". Sign in with a phone number, then the 4-digit **demo code shown on screen** (a real product would send an SMS). |
| `/doctor` | Doctor side. Pick a doctor and enter PIN **1234** (all seeded doctors), or sign up as a new doctor (name, department, languages, PIN). Queue, spoken brief, facts, patient's own words, history, prescriptions, alerts, "Run check-in now". |
| `/design` | Design-system gallery (not linked from the app). |

- **Demo patients:** `9000000102` Sunita Verma (medicines due today), `9000000101` Basavaraj Patil, `9000000103` Venkatesh Naidu, `9000000104` Murugan Selvam. A patient created by talking on `/` signs in with the number they gave.
- **Language:** detected from speech; nobody has to choose. The chip at the top right opens a list to override it (11 languages, or "Auto"). Screens start in the device language when labels exist for it, else English.
- **Demo control:** the three-dot tab on the right edge jumps between sides and can "ring a check-in now".
- **Switches:** `?kiosk=1` (clinic tablet: resets after each patient, hides the sign-in doors), `?debug=1` (per-stage timings), `?rest=1` (force the non-streaming voice path). `POST /api/demo/reset` restores demo data. Data also resets whenever the container is recreated.

## 4. How it is built
One Docker image: Node 22 + Express (ES modules) serves the API and the built React app on port 3000. Data is a JSON file created from `server/seed/` (no database).

- `server/index.js` entry · `routes/conversation.js` intake turns (the core logic and checks) · `routes/voice.js` streaming voice WebSocket `/api/voice` · `routes/doctor.js`, `routes/checkin.js`, `routes/speech.js` · `auth.js` doctor PIN and patient code sign-in, bearer tokens · `providers/` model, speech and HTTP helpers · `prompts/` the model instructions · `store.js` · `seed/` invented demo data · `test/`.
- `web/src/screens/` pages (`Patient`, `MyHealth`, `Doctor`) · `patient/`, `me/`, `doctor/` parts · `ui/` design system and hand-drawn SVG pictures · `lib/useVoiceLoop.js` listen → think → speak loop · `lib/voiceStream.js` streaming client · `lib/i18n.js` labels in six languages · `lib/langChoice.js` the language override · `api/` HTTP, auth, mock.
- Internal design notes and older screenshots are kept outside this repository.

**Voice pipeline (per turn).** The browser streams microphone audio (16 kHz PCM) over a WebSocket → streaming speech-to-text with automatic language detection → the conversation model streams its reply, and the first sentence is sent to text-to-speech while the rest is still being written → audio chunks play as they arrive. If streaming is unavailable it falls back to plain REST calls (`/api/stt`, `/api/turn`, `/api/tts`). Measured: first audio about 1.0–2.0 s after the patient stops (about 0.7 s of that is waiting for silence).

**Conversation model.** One call per patient turn returns strict JSON: the spoken reply, stage (asking / confirming / done / urgent), language, new facts, department and reason. Code then checks it: script and language, no repeated question, phone number format, department from a fixed list, red-flag handling, no diagnosis. The doctor's brief is drafted in the background and checked against the transcript before saving.

## 5. Settings (`.env`, all optional; `.env.example` is the source of truth)
| Variable | Purpose |
|---|---|
| `SARVAM_API_KEY` | Speech-to-text, text-to-speech, and the fallback conversation model |
| `LLM_PROVIDER` | Conversation model: `sarvam`, `bedrock` or `openai` (unset: first one with keys). If it fails a call, Sarvam is used. |
| `LLM_REASONING_EFFORT` | `none` (default, fastest), `minimal`, `low` |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`, `BEDROCK_REGION`, `BEDROCK_MODEL` | `bedrock` provider (an OpenAI-compatible model on AWS Bedrock) |
| `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL` | `openai` provider (any OpenAI-compatible endpoint) |
| `TTS_PROVIDER` | `sarvam` (default) or `elevenlabs` (adapter written but never tested live) |
| `STT_SILENCE_MS` | Pause that ends the patient's turn, default 700 |
| `STT_SHORT_HOLD_MS` | Extra wait after a one- or two-word utterance, default 600 |
| `CLINIC_TZ_OFFSET_MIN` | Clinic time zone for medicine reminders, default 330 (India) |
| `PORT`, `DOCTOR_LANGUAGE`, `DATA_DIR` | Server port (container is always 3000), brief language (default `en-IN`), data folder (`memory` writes nothing) |

The author's own test setup used Sarvam for speech and a stronger hosted model for the conversation. Those keys are **not** in this copy; with only a Sarvam key everything works on Sarvam's chat model.

## 6. State of the work
**Working and tested:** intake in Hindi, Kannada and English end to end; emergency path; read-back and correction; department routing; visit pass; doctor sign-in, sign-up and per-doctor access; spoken brief; prescriptions; patient sign-in, medicines, doses, reminders; incoming-call check-in and alerts; streaming voice; language override; no-key mode.

**Known gaps (good next tasks):**
- First reply sometimes comes in English when the recogniser tags a short or mixed first utterance as English. A `[turn:heard]` log line now records the recogniser's language, confidence and word count per turn to diagnose it.
- First reply occasionally skips the one-line privacy assurance; the model sometimes tries to finish without the read-back (code holds it at the read-back).
- Changing language mid-conversation applies from the next reply (it does not re-ask the current question); the choice is stored on the device only, not on the patient record; kiosk mode does not reset it between patients.
- Latency target is about 1 s to first word; currently 1.0–2.0 s.
- Not tested: real phones, iOS Safari, tablet layouts of the newest screens, Tamil / Telugu / Bengali conversations on the current model, ElevenLabs voice.
- Translated labels (Kannada, Tamil, Telugu, Bengali, Hindi) need a native-speaker check; about half of the "My health" labels exist only in Hindi, Kannada and English.
- The check-in greeting uses a gendered Hindi verb for one seeded patient.
- Real outbound phone calls and SMS codes are simulated on screen; no telephony is wired.
- No clinician has reviewed the question logic.

**Still to produce for the hackathon:** a public GitHub repo of this code, a demo video of at most 3 minutes, and a text-first pitch deck (problem and solution; who it is for and how many; dependencies and cost risks; launch plan).

## 6a. Look and feel (changed 30 Nov 2026)
The patient and doctor screens were reskinned to a green-and-white design with Poppins for Latin text; no behaviour changed and the 143 API checks still pass.
- Tokens: `web/tailwind.config.js` (the `teal`, `coral`, `sky` and `plum` names now hold greens; `cream`, `paper` are white). Global styles: `web/src/index.css`.
- `web/src/ui/Kolam.jsx` keeps its name and props but now draws a green microphone with waves instead of the kolam.
- Start screen: greeting, one shining line that cycles through the languages, the microphone, "Talk to Nurse" (`StartView` in `web/src/patient/views.jsx`).
- Conversation: chat bubbles with the Aarogya mark on the assistant's side and a person mark on the patient's side (`web/src/patient/talk.jsx`).
- Start screen with no key: the same screen; the microphone plays the sample conversation.
- Conversation: the whole chat scrolls (history keeps 30 lines); "Type instead" is always offered and an emergency button dials 108. The read-back is spoken in the chat with "Yes" and "Change" buttons; there is no separate read-back or visit-pass screen (those remain only in `?kiosk=1`).
- When the conversation is done the app opens the doctor card (`/flow/Handoff`) with the routed doctor, department and the facts the patient gave.
- Journey screens (`web/src/flow/`, routes `/flow/<Screen>`), all on invented data and never calling the server (no call is placed, nothing is booked or ordered):
  - Callback: `Handoff` (doctor card) → `Waiting` (10-second countdown) → `Incoming` → `InCall` (5 seconds) → `AfterCall` (summary, recording, prescription, "Set reminders", "Buy medicines").
  - Hospital visit: `HLocation` → `Hospital` → `VisitBooked` → `CheckIn` → `Queue` → `AfterCall`.
  - Medicines: `Location` → `Pharmacy` → `Placed`.
  - Doctor's app: `DocHome` → `DocRequests` → `Doctor` → `DocCall` → `DocAfter` → `DocRx` → `DocPdf`; in the room: `Room` → `RoomLive`.
- The start screen links to this journey ("Your history" → `AfterCall`, "I'm a doctor" → `DocHome`). The earlier sign-in sides still work at `/me` and `/doctor` but are no longer linked from the start screen.

## 7. Rules to keep
- The app must start and show the main screen with **no keys and no `.env`**.
- Keys stay in `.env` only. Nothing secret in code, logs, the image or git.
- Never diagnose, never suggest medicines; keep the emergency path.
- Language is detected from speech; the chooser is only an override. Never force a language screen.
- Patient screens must work for someone who has never used an app: big targets, pictures, plain words, no vendor names, no jargon.
- A doctor sees only their own patients; a patient sees only their own data.
- Demo data is invented. Do not add real patient data or real company names.
- Commit or push only when the user asks.

## 8. If something fails
- **Port 3000 busy:** change the left side of `ports` in `docker-compose.yml` (e.g. `"3001:3000"`).
- **`voiceAI:false` with a key set:** the container did not get `.env`; check it is in this folder, then `docker compose up -d --force-recreate`.
- **Mic does nothing:** the page must be `localhost` or HTTPS, with microphone permission allowed.
- **Old screen after an update:** hard refresh (Cmd/Ctrl+Shift+R).
- **A language shows text but no voice:** the provider has no voice for it; the app shows large text or uses the browser's voice.
- **Logs:** `docker compose logs -f app`.
