# Aarogya v3 — one app, two sides (contract)

Adds to SPEC.md. Where they differ, this file wins. Everything must still start and show the main screen with no keys and no .env.

## Why
Feedback from testing v2.1: (1) the voice reply lags, (2) the start-screen words could be more intuitive, (3) a doctor should only see their own patients, (4) three separate pages (/, /doctor, /followup) feel like three apps — tie them into one with doctor sign-up and a patient side, (5) the patient side should be a full app: prescriptions, medicines, reminders, (6) follow-up should feel like a call coming to the patient.

## Shape
One app, one brand, two sides.

- `/` — Welcome. The big kolam "tap and talk" stays the main thing (a new patient can still just talk, no sign-in). Below/aside, two clear quiet doors: "My health" (patient side) and "I'm a doctor". Labels in the cycling greeting languages plus English, as today.
- `/me` — Patient side ("My health"). Sign in with phone number (10 digits, 6–9 start). Demo OTP: the server returns a code and the screen shows it ("Demo code: 4821") — say plainly that the real product sends an SMS. Phone can be typed or spoken.
  - Home: today's medicines (each dose: taken / not yet, big tap targets), next check-in, current visit pass (token, department, doctor) if a visit is open, prescriptions (medicine, dose, days, day N of M progress), past visits (date, department, doctor, one-line reason), "Talk to Aarogya" button → intake with the patient already known (skips name/phone questions).
  - Reminders: per prescription, dose times (morning/afternoon/night from the dose pattern). A due reminder shows as a card and, when the tab is open, as an **incoming-call screen** ("Aarogya is calling · medicine check-in", ring animation, Answer / Later). Answer → the existing voice check-in in the patient's language. This simulates the outbound call. Marking a dose taken by tap also works.
  - Demo control (inside the demo switcher only): "Ring a check-in now".
  - UI language of `/me` = the patient's last spoken language (labels fall back to English).
- `/doctor` — Doctor side. Sign in: pick yourself from the list or type name + 4-digit PIN. Sign up: name, department (fixed list), languages, PIN → creates the doctor, who is then routable for that department. Seeded doctors have PIN `1234`, shown as a demo hint on the sign-in screen.
  - A doctor sees **only visits routed to them**: queue, alerts, briefs, prescriptions. A patient's past visits with other doctors are visible only while that patient has a visit with this doctor (that is the "memory" promise) and are labelled with the other doctor's name.
  - Urgent visits: routed to the department's doctor as today; additionally every signed-in doctor sees a small "Urgent in clinic: N" count with token + department only (no clinical detail) so nobody misses an emergency.
  - Sign out. Kiosk/patient screens never expose doctor data.
- `/followup` — removed as a destination. Redirect to `/me`. The doctor's "Run check-in now" stays (it rings the patient's `/me` if open, and still lets the doctor run it on this device for the demo).
- Demo switcher: a small corner control to jump between "Patient kiosk / My health (as Sunita) / Doctor (as Dr Rao)" for the demo video. Not shown with `?kiosk=1`.

## API additions
All JSON. Tokens are random opaque strings kept in server memory + store; sent as `Authorization: Bearer <token>`.

- `GET  /api/doctors` → `[{id,name,nameLocal?,department,languages}]` (public, no PIN)
- `POST /api/doctor/signup` `{name, department, languages[], pin}` → `{token, doctor}`; 400 on bad department / PIN not 4 digits / empty name
- `POST /api/doctor/login` `{doctorId, pin}` → `{token, doctor}`; 401 on wrong PIN; 5 wrong tries → 429 for 1 min
- `POST /api/doctor/logout`
- Doctor-only (401 without token, 403/404 for another doctor's visit): `/api/queue`, `/api/visits/:id` (+played, feedback, prescriptions), `/api/patients/:id` (only if the patient has a visit with this doctor), `/api/alerts` (+resolve), `/api/checkin/start` when started by a doctor.
- `GET  /api/urgent-count` (doctor token) → `{count, items:[{token, department}]}`
- `POST /api/patient/otp` `{phone}` → `{demoCode}` (always works in the demo; unknown phone creates an empty patient)
- `POST /api/patient/login` `{phone, code}` → `{token, patient}`
- `GET  /api/me` (patient token) → `{patient:{name,nameNative,phone,language}, openVisit|null, medicines:[{prescriptionId, medicine, dose, days, dayNumber, times:["morning","night"], today:[{slot,status:"due|taken|missed|upcoming"}]}], prescriptions:[…], visits:[{visitId,date,department,departmentLocal,doctorName,reasonLine}], nextCheckin:{prescriptionId, dueAt}|null, ringing:{checkinId, prescriptionId}|null}`
- `POST /api/me/dose` `{prescriptionId, slot, status:"taken"|"missed"}`
- `POST /api/me/checkin/answer` `{prescriptionId}` → starts the existing check-in flow for this patient (same shape as `/api/checkin/start`); `/api/checkin/turn` accepts the patient token.
- `POST /api/demo/ring` `{phone}` → sets `ringing` for that patient (used by the demo control and by the doctor's "Run check-in now").
- `/api/session` + `/api/turn`: accept an optional patient token; when present the conversation already knows the patient (no name/phone questions, history loaded). Without it, behaviour is unchanged.
- A patient token can read only that patient's own data. `/api/me` never includes the doctor brief.
- `/api/demo/reset` stays public (kiosk demo) but also clears tokens.

Check-in status rule: if a check-in raises a side-effect or feeling-worse alert, the returned status is that (never "taken" alone).

## Latency (measure first, then fix)
Target: the first spoken word starts ≤ 2.5 s after the patient stops talking, median, with the key.
Levers, in order: shorter end-of-speech wait (adaptive: ~0.9 s after a clear sentence, longer for hesitant speech — must not cut people off); start TTS for the first sentence as soon as it exists (stream the chat reply or split early) and play while later sentences synthesize; show the reply text immediately; avoid the gender-wording retry by fixing the prompt and patching in code when possible; keep prompt prefix byte-identical so cached tokens hit; warm the connection on page load. Log per-stage timings (stt, llm, tts-first-audio) server-side and in a `?debug=1` overlay. Report before/after medians over ≥10 turns in two languages.

## Start-screen words
Rewrite for someone who has never used an app: one line of what to do ("Tap and tell me what's wrong"), one line of what happens ("I'll listen, then take you to the right doctor"), one line of privacy. Show an example a patient might say. No jargon, no "AI", no "intake". Same in all six label languages; list new strings for native review.

## Backend as built

### Accounts, scoping and the patient side

Tested by `node server/test/api.test.mjs` (143 checks; no keys, no dependencies; starts the server on port 3101 with a temporary `DATA_DIR` and every model/speech provider variable blank).

**Tokens.** `Authorization: Bearer <token>`; a token is 64 hex characters. Only its SHA-256 is kept (store `tokens` + an in-memory cache), so a restart keeps people signed in. Doctor PINs are hashed with scrypt and a random salt; seeded doctors' PIN is `1234`. Send the PIN as a 4-digit **string** (`"0123"`, not `123`). A doctor token and a patient token never open each other's routes (401).

**Common errors.** `401 {"error":"unauthorized"}` (no, invalid, logged-out or wrong-side token). Another doctor's visit, patient, alert or prescription answers **404** (as if it did not exist), never 403. Wrong PINs / OTP codes: 5 wrong tries within a minute per doctor (or phone) **and** per IP lock that key for 1 minute: `429 {"error":"too_many_attempts","retryAfter":60}` plus a `Retry-After` header; while locked, even the right PIN/code gets 429.

**Doctor accounts**
- `GET /api/doctors` (public) → `[{"id":"d_gm","name":"Dr. Meera Iyer","nameLocal":{"en":"Dr. Meera Iyer","hi":"डॉक्टर मीरा अय्यर",…},"gender":"f","department":"General Medicine","languages":["en-IN","hi-IN","kn-IN","ta-IN"],"mode":"in_clinic","createdAt":"…"}]`, in department-list order. `nameLocal` is the per-language map (`{}` for signed-up doctors).
- `POST /api/doctor/signup {"name":"Asha Kulkarni","department":"ENT","languages":["en-IN","kn-IN"],"pin":"4321"}` → 200 `{"token":"48d6…","doctor":{"id":"d_bd8958402c","name":"Dr. Asha Kulkarni","nameLocal":{},"gender":null,"department":"ENT","languages":["en-IN","kn-IN"],"mode":"in_clinic","createdAt":"…"}}`. "Dr. " is added when missing ("Dr Ravi" → "Dr. Ravi"). Unknown language codes are dropped; none left → `["en-IN"]`. 400 errors: `name_required`, `bad_department` (body also has `departments`, the fixed list), `pin_must_be_4_digits`.
- `POST /api/doctor/login {"doctorId":"d_gyn","pin":"1234"}` → `{token, doctor}` (same doctor shape). **Extra:** `{"name":"Kavita Deshpande","pin":"1234"}` also works (case-insensitive, with or without "Dr."), when exactly one doctor has that name. Wrong doctor or PIN → `401 {"error":"wrong_doctor_or_pin"}`.
- `POST /api/doctor/logout` → `{"ok":true}` (revokes the bearer token; always ok).
- **Extra:** `GET /api/doctor/me` → `{"doctor":{…}}`, to restore a doctor screen from a saved token.

**Routing.** A new visit goes to the department's doctor with the fewest visits created in the last 12 hours; ties go to the newest sign-up. So a doctor who has just signed up receives the department's next patient (`store.routeDoctor(department, language)`; `language` does not change the choice yet).

**Doctor-only routes (doctor token; 401 without)**
- `GET /api/queue` → only visits routed to this doctor (same item shape as before), urgent first, then newest.
- `GET /api/visits/:id`, `POST /api/visits/:id/played|feedback|prescriptions` → 404 `visit_not_found` for another doctor's visit.
- `GET /api/patients/:id` → 404 `patient_not_found` unless the patient has at least one visit with this doctor. When allowed, it lists **all** the patient's visits; each now also has `mine` (true for this doctor's) and `doctorId`, and `doctorName` labels the other doctor: `{"visitId":"v_seed_sunita_past","mine":false,"doctorId":"d_gm","doctorName":"Dr. Meera Iyer","department":"General Medicine","reasonLine":"Feeling very tired · 3 weeks",…}`.
- `GET /api/alerts`, `POST /api/alerts/:id/resolve` → only alerts on this doctor's visits (another's → 404).
- `GET /api/prescriptions` → **now doctor-only**, only prescriptions on this doctor's visits.
- `GET /api/urgent-count` → `{"count":2,"items":[{"token":"CA-002","department":"Cardiology"},{"token":"PA-006","department":"Paediatrics"}]}`: urgent visits created in the last 12 h, all doctors, newest first, no clinical detail.

**Check-in**
- `POST /api/checkin/start {prescriptionId}`: needs a doctor token whose visit the prescription is on, **or** the patient token it was prescribed to; 401 without either, 404 `prescription_not_found` otherwise, then 503 `key_not_set` when no language model is configured (the same check as the other model routes). Response unchanged.
- `POST /api/checkin/turn`: with a patient token, a session belonging to another patient → 404 `session_not_found`. Without a token it works as before (the session id is the secret).
- Status rule (fixed): the returned `status` is the most serious finding of the call, `worse` > `side_effect` > `missed` > `taken`. A recorded side effect makes it at least `side_effect`, feeling worse makes it `worse`, a missed dose at least `missed`.

**Patient side**
- `POST /api/patient/otp {"phone":"+91 90000 00102"}` → `{"demoCode":"4821","expiresInSeconds":300}`. The phone may have spaces, `+91`, `91` or `0` in front; 400 `bad_phone` otherwise. An unknown phone creates an empty patient (id = phone). The code lives 5 minutes in memory and works once.
- `POST /api/patient/login {"phone":"9000000102","code":"4821"}` → `{"token":"60d7…","patient":{"id":"9000000102","name":"Sunita Verma","nameNative":"सुनीता वर्मा","phone":"9000000102","language":"hi-IN"}}`; wrong/used/expired code → `401 {"error":"wrong_code"}`.
- **Extra:** `POST /api/patient/logout` → `{"ok":true}`.
- `GET /api/me` (patient token), example for the seeded Sunita at 23:57 clinic time:
  ```json
  {
    "patient": {"id":"9000000102","name":"Sunita Verma","nameNative":"सुनीता वर्मा","phone":"9000000102","language":"hi-IN"},
    "openVisit": {"visitId":"v_seed_sunita","token":"GY-008","department":"Gynaecology","departmentLocal":"स्त्री रोग विभाग",
                  "doctor":{"id":"d_gyn","name":"Dr. Kavita Deshpande","nameLocal":"डॉक्टर कविता देशपांडे","gender":"f","department":"Gynaecology","mode":"in_clinic"},
                  "mode":"in_clinic","urgent":false,"createdAt":"…"},
    "medicines": [{"prescriptionId":"rx_seed_iron","medicine":"Iron tablet","dose":"1 tablet twice a day after food","days":10,"dayNumber":6,
                   "times":["morning","night"],
                   "today":[{"slot":"morning","status":"taken","at":"2026-11-28T02:30:00.000Z"},{"slot":"night","status":"due","at":"2026-11-28T15:30:00.000Z"}]}],
    "prescriptions": [{"prescriptionId":"rx_seed_iron","visitId":"v_seed_sunita_past","medicine":"Iron tablet","dose":"1 tablet twice a day after food","days":10,
                       "dayNumber":6,"active":true,"times":["morning","night"],"startedAt":"…","doctorName":"Dr. Meera Iyer","department":"General Medicine"}],
    "visits": [{"visitId":"v_seed_sunita","date":"…","token":"GY-008","department":"Gynaecology","departmentLocal":"स्त्री रोग विभाग","doctorName":"Dr. Kavita Deshpande","reasonLine":"Periods every 2-3 weeks · three months"},
               {"visitId":"v_seed_sunita_past","date":"…","token":"GM-009","department":"General Medicine","departmentLocal":"सामान्य रोग विभाग","doctorName":"Dr. Meera Iyer","reasonLine":"Feeling very tired · 3 weeks"}],
    "nextCheckin": {"prescriptionId":"rx_seed_iron","dueAt":"…"},
    "ringing": null
  }
  ```
  - `patient.language`: the language of the latest visit, else the last of the patient's languages, else null. `id` is extra.
  - `openVisit`: the latest visit created in the last 12 hours, or null.
  - `medicines`: active prescriptions only (day N of M in clinic-local dates, start day = day 1). `times` come from the dose text: `1-0-1` patterns by position; twice / 2 times / BD → morning, night; thrice / 3 times / TDS → morning, afternoon, night; otherwise once: lunch/afternoon → afternoon, night/bedtime/dinner → night, else morning. Slots are 08:00, 14:00, 21:00 clinic time (`CLINIC_TZ_OFFSET_MIN`, default 330). `today[].status`: what the patient marked, else `due` from 1 h before the slot until 4 h after, `missed` after that, `upcoming` before. Extra: `today[].at` (the slot time, ISO). On a prescription's first day, slots that had already ended when it was written are left out.
  - `prescriptions`: all of the patient's prescriptions, newest first (`active` false once finished; `dayNumber` capped to 1..days).
  - `visits`: newest first; `token` is extra. Never the brief, facts or transcript.
  - `nextCheckin`: over active prescriptions, the earliest of (last check-in, or the prescription start) + 3 days; may be in the past (overdue). Null with no active prescription.
  - `ringing`: `{checkinId, prescriptionId}` while a ring is less than 10 minutes old, else null. `checkinId` is an id for the ring (`ring_…`), not a stored check-in.
- `POST /api/me/dose {"prescriptionId":"rx_seed_iron","slot":"night","status":"taken"}` → `{"ok":true,"prescriptionId":"rx_seed_iron","date":"2026-11-28","slot":"night","status":"taken","medicine":{…the updated medicines[] item…}}`. Marks today (clinic date) only; marking again overwrites. 404 `prescription_not_found` (not yours), 400 `bad_status`, `bad_slot` (body has `slots`), `prescription_not_active`.
- `POST /api/demo/ring {"phone":"9000000102","prescriptionId"?}` (public demo control; also for the doctor's "Run check-in now") → `{"ok":true,"ringing":{"checkinId":"ring_0ec2cab6e9","prescriptionId":"rx_seed_iron"}}`. Without `prescriptionId` it uses the patient's newest active prescription. 400 `bad_phone`, 404 `patient_not_found` / `prescription_not_found`.
- **Extra:** `POST /api/me/ring/later` (patient token) → `{"ok":true,"ringing":null}`: the patient tapped "Later".
- `POST /api/me/checkin/answer {"prescriptionId"}` (patient token; `prescriptionId` may be omitted while ringing) → same response as `/api/checkin/start` and clears the ring. Without a configured language model → 503 `key_not_set` and the ring stays (until "Later" or 10 minutes).
- `POST /api/demo/reset` (public) also signs everyone out, drops pending OTP codes and removes signed-up doctors (it restores the seed). It does not clear the wrong-PIN/OTP lockouts.

**Seed (store schema 4).** Sunita Verma (`9000000102`) now has a past General Medicine visit with Dr. Meera Iyer 6 days ago (`v_seed_sunita_past`, GM-009, tiredness) besides today's Gynaecology visit. `rx_seed_iron` moved to that past visit: "Iron tablet", "1 tablet twice a day after food", 10 days, with one check-in 2 days ago (taken, feeling better), so the next check-in is due tomorrow. When the store is built, today's morning iron dose is marked taken if the morning slot has started, so `/me` shows one taken and one due or upcoming. Sunita's Gynaecology visit has no prescription yet. Seeded doctors have `createdAt` 30 days before the store was built.

### Voice: streaming path and providers (backend)

**Providers (env, swappable).** `/api/health` → `{ ok, voiceAI, providers: { stt, llm, tts } }` (each a provider id or `null`; operator info, never shown to patients). `voiceAI` is true when a model and speech are both configured. Model: `LLM_PROVIDER` = `bedrock` | `openai` | `sarvam` (unset: first one with credentials); if it fails a call, Sarvam chat is the fallback. Speech: Sarvam for STT; `TTS_PROVIDER` = `sarvam` (default) | `elevenlabs` (adapter written, untested live, falls back to Sarvam for any language it is not listed for). `requireKey` routes (turn, check-in) need a model; `/api/stt`, `/api/tts*` need the Sarvam key; both answer `503 {"error":"key_not_set"}` otherwise.

**`POST /api/warm`** → `{ok:true}`. Opens connections to the model and speech services. Call on page load and when the mic opens. `POST /api/session` also warms. `/api/session` now returns `{ sessionId, knownPatient }`; with a patient bearer token the conversation knows the patient (no name/number questions, past visits in context).

**Debug timings.** `?debug=1` or header `x-debug: 1` on `/api/turn`, `/api/turn/stream`, `/api/stt`, `/api/tts` adds `timings` (ms): `settledMs`, `llm: [{attempt, ms, ttft, provider, cached, prompt, completion} | {attempt, aborted:true, problem}]`, `firstSentenceMs`, `llmDoneMs`, `replyFinalMs`, `totalMs`, and on streams `firstAudioMs`. Server logs every turn as `[timing:turn] …` / `[timing:voice] …`.

**A. `POST /api/turn/stream`** (same body and auth as `/api/turn`) → `application/x-ndjson`, one JSON object per line:
```
{"type":"sentence","index":0,"text":"नमस्ते, यहाँ की हर बात निजी है और सिर्फ़ आपके डॉक्टर तक जाएगी।","language":"hi-IN"}
{"type":"audio","index":0,"audio":"<base64 mp3 piece>","mime":"audio/mpeg"}      (several per sentence)
{"type":"audio_end","index":0}
{"type":"sentence","index":1,"text":"दर्द पेट में कहाँ है?","language":"hi-IN"}
{"type":"turn", ...exactly the /api/turn response...}
{"type":"audio","index":1,...} … {"type":"audio_end","index":1}
{"type":"end","timings":{...}}                                                 (timings only with debug)
```
Rules: sentences arrive as soon as the model has written them and are final (the joined `sentence` texts equal `turn.reply`). Audio pieces arrive strictly in sentence order; each piece is a valid continuation of the MP3 stream for that sentence, so append pieces to a MediaSource buffer (or collect per sentence and play when `audio_end` comes). `audio_error` `{index}` means that sentence has no audio (show text / browser voice). A language Sarvam cannot speak gets `sentence` messages but no audio. `turn` may come before the last audio. On a model failure `turn.aiError` is true and the reply is a short apology (also spoken).

**B. `GET /api/voice?sessionId=<id>[&token=<patient token>]`** WebSocket (lowest latency: the mic streams while the patient talks; the server's speech-to-text decides when they stopped).
Client → server:
- binary frames: raw PCM, 16-bit little-endian, mono, **16 kHz**, ~100 ms per frame (3,200 bytes). Keep sending frames (silence is fine) for the whole conversation, including while the reply plays; the recogniser closes after 60 s without audio.
- `{"type":"text","text":"...","language":"hi-IN"}` typed answer (same as speaking it). `{"type":"silence"}` / `{"type":"unclear"}` as in `/api/turn`. `{"type":"ping"}` → `{"type":"pong"}`.
Server → client:
- `{"type":"ready","sessionId","knownPatient"}` on connect.
- `{"type":"speech_start"}` the patient started talking (stop playing the reply: they are interrupting). `{"type":"partial","text"}` live words. `{"type":"speech_end"}`.
- `{"type":"transcript","text","language","confidence","sttMs"}` final words of the utterance (`text:""` = noise; nothing else follows).
- then exactly the A messages for that turn: `sentence`, `audio`, `audio_end`, `turn`, `end` (`end.timings` always present here, measured from the recogniser's end-of-speech mark, plus `sttMs`).
- `{"type":"error","error":"key_not_set"|"session_not_found"|"stt_failed"|"turn_failed","fatal"?}`; `{"type":"stt_closed","code"}` (the server reopens it on the next audio).
Utterances that finish while a turn is still running are answered together in the next turn. Echo: play the reply with the mic's `echoCancellation: true`; if the speaker is loud, send silence frames while the reply plays. End-of-turn silence is 700 ms (`STT_SILENCE_MS`).

**Measured (29 Nov, Luna on Bedrock us-west-2, Sarvam STT/TTS, home connection, 10 turns hi+en via `/api/voice`)**, medians from the end of the patient's audio: transcript 0.82 s, first reply sentence 1.54 s, first audio byte 1.92 s. From the recogniser's end-of-speech mark: transcript 0.08 s, first sentence 0.81 s, first audio 1.19 s. Before (REST: `/api/stt` + `/api/turn` + `/api/tts`, Sarvam chat, not counting the browser's own silence wait): first audio 2.19 s (hi), 2.98 s (en).

**Contract changes.** The model's JSON key order changed (reply before most fields); internal only. `/api/queue` etc. now need a doctor token (see above). The placeholder page link to `/api/queue` now answers 401 without a token.
