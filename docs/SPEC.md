# Aarogya app — build contract (v1, 10 Dec 2026)

This is the single source of truth for every agent building this repo. The wireframes in `wireframes/*.dc.html`
(67 screens, 390×844) are the design: copy, layout, colours, spacing and every control must match them.
`docs/WIREFRAME_MAP.md` is a compact text map of every screen (links `[→Screen: label]`, buttons, conditional
blocks, and the prototype's JS logic). Read the real `.dc.html` for exact styles.

## What we are building

A mobile PWA, installable on a phone, with three roles served from one app and one Node server:

| Role | Base path | Who |
|---|---|---|
| Patient | `/` | Ravi and anyone else who signs up |
| Doctor | `/doctor` | Dr. Suresh Rao (online consults) and Dr. Anitha Reddy (hospital room) |
| Reception desk | `/desk` | Yashoda Hospitals front desk |

Patient and doctor on **two different phones see each other live** (callback requests, calls, prescriptions,
check-ins). The data lives on the server; every client subscribes to live events.

**Out of scope here:** the live voice nurse (Gemini Live). Another repo (`~/Projects/aarogya-voice`, READ-ONLY for
us, never edit it) builds it. Our Talk screen has a seam (`web/src/voice/adapter.js`) where it will mount; until
then a scripted conversation plays (the wireframe's per-language scripts in `Talk.dc.html`).

**Live voice (11 Dec 2026):** wired in. `scripts/sync-voice.sh` copies the voice agent's `server/ prompt/ kb/` into
`voice-agent/` (never edit that copy; re-run the script when the voice repo changes). `server/voice-live.js` bridges
`/voice?token&lang&script` to its `VoiceSession`: the patient's profile and past consults go in as the agent's user
context; `find_slots`/`book_visit` answer with this app's options (online callback from Dr. Suresh Rao, or a hospital
visit picked on the next screen); captions are romanised when script=latin; on end, Flash turns the transcript into
the intake card. `web/src/voice/live.js` is the browser side. Falls back to the scripted conversation when AI is off,
`VOICE=off`, `?voice=scripted`, or the mic is blocked.

**Do not read or touch** `~/Projects/aarogya` or `~/Projects/aarogya-live` (old builds with a different UI).

## Real vs simulated

Real (works on a phone): sign-in flow (demo OTP shown on screen, no SMS), camera + file upload for reports,
GPS location (+ reverse geocode via OpenStreetMap Nominatim, server-proxied), QR code at check-in and QR scanning
at the reception desk (camera, `BarcodeDetector` with `jsqr` fallback), WebRTC audio call between patient and
doctor (server WebSocket signalling, Google STUN), call recording (doctor side, MediaRecorder of both streams,
uploaded), audio playback of recordings, real prescription PDF (server, `pdfkit`) with download + Web Share,
Web Push notifications (VAPID, `web-push`) for "doctor is calling", "prescription ready", medicine reminders and
appointment reminders, `tel:` links (108, store, front desk, family), Google Maps directions links, offline shell.

AI (Gemini on Vertex, `gemini-3.5-flash`, region `asia-south1`, project from `GCP_PROJECT` env or
`gcloud config get-value project`; token via google-auth-library ADC then `gcloud auth print-access-token`):
call transcript + summary + prescription draft from the recording; doctor's spoken prescription → structured
items; spoken summary edit; "say it" inputs (area, address, language name, AfterCall voice command); typed nurse
chat (TypeChat). **Every AI call has a deterministic fallback** (the wireframe's sample content) used when
credentials are missing, the call fails, or `AI=off`. The UI must never break without AI. Tests run with `AI=off`.

Simulated partners (server timers, all in `server/sim.js`, timings tunable via env `SIM_SPEED`, tests use fast):
hospital confirming a slot (~4 s), pharmacy search → quote (~3 s), missing-medicine case (Cetirizine missing
at Sri Sai when patient's pincode/area contains "Kondapur" — gives StoreOptions), order progress
placed → store checked → packed → on the way → delivered (minutes, compressed by `SIM_SPEED`), queue
"your turn" after check-in (~10 s), payouts. **Auto-doctor:** when no real doctor client for that doctor is
online (DocHome toggle Online + a live socket), the server plays the doctor: calls the patient 10 s after the
callback request, (no live audio — patient sees InCall with timer), when the patient ends the call it drafts the
summary + prescription from the sample and "signs" it after ~6 s (Preparing → AfterCall). With a real doctor
online, the real doctor drives every step.

## Stack and layout

- Node ≥20 (laptop has v25), ES modules. Server: `express`, `ws`, `pdfkit`, `web-push`, `multer`,
  `google-auth-library`, `qrcode`. Web: Vite + React 18 (JSX, no TypeScript), `react-router-dom` v6,
  `vite-plugin-pwa` (generateSW + `injectManifest` not needed; add push handler via `importScripts` of
  `web/public/push-sw.js`), `jsqr`. Tests: `@playwright/test` (chromium) + `node --test` for the server.
- One container serves `web/dist` + API on `PORT` (default 8080). `npm run dev` runs server (8080) + Vite (5173
  proxying `/api` and `/ws`).

```
server/
  index.js            express app, static web/dist, /api router, /ws websocket; loads server/flows/*.js
  store.js            JSON store (DATA_DIR/store-<PORT>.json, or DATA_DIR=memory), seed, reset, emit()
  seed.js             all seed data (below)
  events.js           websocket hub: per-user channels, emit(userIds, event)
  sim.js              simulated partners + auto-doctor
  ai.js               Gemini calls + fallbacks (one function per task)
  pdf.js              prescription PDF
  push.js             web push (VAPID keys generated on first start into the store)
  flows/<flow>.js     flow-specific extra routes (owned by that flow's builder; auto-loaded)
web/src/
  main.jsx, App.jsx   router (ALL routes below registered), auth guard, role switch
  api.js              fetch wrapper + useLive() hook (websocket events) + useResource()
  ui/                 shared components (below) — owned by Foundation
  i18n/               t(), nurse lines dictionary, language state — owned by Foundation
  voice/adapter.js    the Talk seam (scripted now)
  voice/useVoiceInput.js   record mic → POST /api/ai/voice {task} → result (fallback sample)
  call/rtc.js         WebRTC helper (patient + doctor)
  screens/<flow>/<Screen>.jsx   one file per wireframe screen, named exactly as the wireframe
tests/e2e/<flow>.spec.js        Playwright per flow; tests/e2e/integration.spec.js two-phone tests
tests/server/*.test.js
```

## Ownership (parallel builders must not edit each other's files)

| Owner | Files |
|---|---|
| Foundation | everything in `server/` except `server/flows/*`, `web/src/{main,App,api}.jsx/js`, `web/src/ui/**`, `web/src/i18n/**`, `web/src/voice/**`, `web/src/call/**`, configs, seed, PWA manifest/icons, `playwright.config.js` |
| Builder X | `web/src/screens/<X>/**`, `server/flows/<X>.js`, `tests/e2e/<X>.spec.js` |

If a builder needs a change in a Foundation file, it makes the smallest additive change (a new export, a new
seed field, a new store method) and lists it in its report under `shared_changes`. Never rewrite shared files.
Never reformat files you do not own.

Builders: `onboarding`, `consult-request`, `consult-call`, `hospital`, `pharmacy-desk`, `doctor-queue`, `doctor-rx`.

## Screens → routes → owner

Route params: `:cid` consult id, `:oid` order id. Patient routes require a signed-in patient (else → `/start`).
"Back" arrows go where the wireframe link goes, filling the same ids.

| Wireframe | Route | Owner |
|---|---|---|
| Language | `/start` | onboarding |
| Login | `/login` (steps phone → code → about) | onboarding |
| Main / MainActive | `/` (Main when the patient has no consultation with a result yet; MainActive otherwise; "Things to do today" from reminders + latest advice) | onboarding |
| Profile | `/profile` | onboarding |
| History | `/history` | onboarding |
| Talk | `/talk` | consult-request |
| TypeChat | `/type` | consult-request |
| AddReport | `/reports/add?cid=&back=` | consult-request |
| Emergency | `/emergency` | consult-request |
| Handoff | `/c/:cid/doctor` (doctor card after intake) | consult-request |
| MySummary | `/c/:cid/summary` | consult-request |
| Consent | `/c/:cid/consent` | consult-request |
| Waiting | `/c/:cid/waiting` | consult-request |
| CancelCallback | `/c/:cid/cancel` | consult-request |
| NewTime | `/c/:cid/new-time` | consult-request |
| Incoming | `/c/:cid/incoming` (also a full-screen overlay pushed from ANY patient screen when a `call.ringing` event arrives) | consult-call |
| Missed | `/c/:cid/missed` | consult-call |
| InCall | `/c/:cid/call` | consult-call |
| Preparing | `/c/:cid/preparing` | consult-call |
| AfterCall | `/c/:cid` (consult result, type call) | consult-call |
| VisitDone | `/c/:cid` (same route, type visit; same component family) | consult-call |
| Transcript | `/c/:cid/transcript` | consult-call |
| Prescription | `/c/:cid/rx` | consult-call |
| Reminders | `/reminders?cid=` | consult-call |
| Schedule | `/c/:cid/schedule` | consult-call |
| HLocation | `/visit/location?cid=` | hospital |
| Area | `/visit/area?cid=` | hospital |
| Hospital | `/visit/hospitals?cid=` | hospital |
| VisitPending | `/v/:cid/pending` | hospital |
| VisitBooked | `/v/:cid` | hospital |
| CancelVisit | `/v/:cid/cancel` | hospital |
| CheckIn | `/v/:cid/checkin` | hospital |
| CheckInHelp | `/v/:cid/checkin-help` | hospital |
| Queue | `/v/:cid/queue` | hospital |
| Turn | `/v/:cid/turn` | hospital |
| InVisit | `/v/:cid/room` | hospital |
| Location | `/buy/location?cid=` | pharmacy-desk |
| Address | `/buy/address?cid=&back=` | pharmacy-desk |
| Finding | `/o/:oid/finding` | pharmacy-desk |
| StoreOptions | `/o/:oid/stores` | pharmacy-desk |
| Pharmacy | `/o/:oid/confirm` | pharmacy-desk |
| Placed | `/o/:oid/placed` | pharmacy-desk |
| CancelOrder | `/o/:oid/cancel` | pharmacy-desk |
| OrderTrack | `/o/:oid` | pharmacy-desk |
| Reception | `/desk` (scan/type code → check-in; today's list) | pharmacy-desk |
| Room | `/doctor/room/:cid` (hospital patient waiting) | pharmacy-desk |
| RoomLive | `/doctor/room/:cid/live` (records the room via mic) | pharmacy-desk |
| DocLogin | `/doctor/login` | doctor-queue |
| DocHome | `/doctor` | doctor-queue |
| DocReminders | `/doctor/reminders` | doctor-queue |
| DocEarnings | `/doctor/earnings` | doctor-queue |
| DocRequests | `/doctor/requests` | doctor-queue |
| Doctor | `/doctor/c/:cid` (callback request detail) | doctor-queue |
| DocPast | `/doctor/c/:cid/past` | doctor-queue |
| DocReports | `/doctor/c/:cid/reports` | doctor-queue |
| DocSuggest | `/doctor/c/:cid/suggest` | doctor-queue |
| DocCall | `/doctor/c/:cid/call` | doctor-rx |
| DocNoAnswer | `/doctor/c/:cid/no-answer` | doctor-rx |
| DocAfter | `/doctor/c/:cid/after` | doctor-rx |
| DocSummaryEdit | `/doctor/c/:cid/summary` | doctor-rx |
| DocType | `/doctor/c/:cid/type` | doctor-rx |
| DocNoRx | `/doctor/c/:cid/no-rx` | doctor-rx |
| DocRx | `/doctor/c/:cid/rx` | doctor-rx |
| DocRxEdit | `/doctor/c/:cid/rx/:idx` (`new` to add) | doctor-rx |
| DocPdf | `/doctor/c/:cid/pdf` | doctor-rx |
| RoomPdf | `/doctor/room/:cid/pdf` (same component as DocPdf, visit wording) | doctor-rx |

A dev-only screen index at `/__screens` lists every route with a link (Foundation), used by reviewers.

## Data model (server store)

```js
patients[]   { id, phone, name, age, sex, language: 'te'|'hi'|'en'|'ta'|'kn'|'bn'|'mr', script: 'latin'|'native',
               address: {house, landmark, area}, location: {lat, lng, label}|null, createdAt }
doctors[]    { id, name, specialty, quals, regNo, council, rating, ratings, years, patientsSeen, callbackMins,
               languages:[], photo, mode: 'online'|'hospital', hospitalId|null, room|null, phone, online:false }
hospitals[]  { id, name, distanceKm, doctorId, rating, ratings, earliestSlot, fee, room, floor, lat, lng, frontDeskPhone }
stores[]     { id, name, distanceM, phone, stock: {medicineName: true|false} }
consults[]   { id, type: 'call'|'visit', patientId, doctorId, hospitalId|null, createdAt,
               intake: { concern, since, fever, also, bpSugar, language, transcript:[{who:'nurse'|'patient', text}],
                         briefText, briefAudioUrl|null },
               reports: [{id, name, kind:'photo'|'file', pages, url, addedAt}],
               consent: {record: true|false|null, at},
               status,            // call: intake → requested → (suggested) → ringing → missed|in_call → ended → drafting → sent | cancelled
                                  // visit: intake → pending → booked → checked_in → turn → in_room → ended → drafting → sent | cancelled
               suggestedTime, slot, checkinCode ('AR-2048' style), checkedInAt, room,
               call: {startedAt, endedAt, durationSec, recordingUrl, transcript:[{who:'doctor'|'patient', t:'0:04', text, textLocal}]},
               summary: {text, approved:false, editedAt},
               rx: {items:[{name, strength, amount, times:['morning'|'afternoon'|'night'], food:'before'|'after'|'any', days}],
                    advice, noMedicines:false, signedAt, pdfUrl},
               followUp: {doctorReminderAt}|null, rating|null, fee }
reminders[]  { id, patientId, consultId, times:['08:00','14:00','21:00'], items per time, until, on:true }
appointments[] { id, patientId, doctorId, consultId, at, kind:'call' }
doctorReminders[] { id, doctorId, consultId, at, text, sub }
orders[]     { id, patientId, consultId, storeId, items:[{name, qty, price}], delivery, total, payment:'cod',
               address, status: 'finding'|'options'|'quoted'|'placed'|'checked'|'packed'|'on_way'|'delivered'|'cancelled',
               timeline:{placed, checked, packed, on_way, delivered}, eta }
sessions{}   token → {role:'patient'|'doctor'|'desk', userId}
pushSubs[]   { userId, subscription }
```

**Seed** (all from the wireframes): patient Ravi (phone 9000000001, 34, Male, te, Madhapur), with one past
consultation (14 Sep 2026, Dr. Suresh Rao, stomach upset, no medicines, 6:02 recording) — used by DocPast and
History. Doctors: Dr. Suresh Rao (General Physician, MBBS, MD (General Medicine), 4.8, 1,240 ratings, 14 years,
3,200+, 15 min, Telugu/Hindi/English, photo `/assets/dr-suresh-rao.jpg`, online mode), Dr. Anitha Reddy (Yashoda,
Room 204, 2nd floor), Dr. Karthik Varma (Apollo), Dr. Meena Iyer (KIMS). Hospitals (Yashoda 1.2 km ₹500 today
6:30 PM; Apollo 2.5 km ₹700 7:15 PM; KIMS 3.8 km ₹450 tomorrow 9:00 AM). Stores: Sri Sai Medicals 600 m, Apollo
Pharmacy 1.4 km. Medicines: Paracetamol 650 mg ₹5/tablet, Cetirizine 10 mg ₹5.33/tablet (wireframe ₹45 / ₹16),
delivery ₹20. Other queue patients for the doctor app: Lakshmi, 52 (tired and weak for a week, callback),
Farah, 29 (headache and body ache, 3 days, at the hospital). Doctor earnings today ₹4,200 / 9 consultations.
Doctor sign-in demo: phone 9000000100 (Suresh) / 9000000101 (Anitha). Desk: `/desk` opens without sign-in in
demo (PIN 1234 optional). Demo OTP for everyone: the 6-digit code is shown on the code step ("Demo code: 123456").

Times: use the real clock. Wireframe times like "Today, 6:30 PM" become slots computed from now (rounded to the
next :00/:15/:30/:45 plus a sensible gap) — keep the same shape of wording.

## API (all JSON; `Authorization: Bearer <token>`)

```
POST /api/auth/otp {phone, role}                 → {sent:true, demoCode:'123456'}
POST /api/auth/verify {phone, code, role}        → {token, user, isNew}
PUT  /api/me {name, age, sex, language, script, address, location}
GET  /api/me                                     → {user, role}
GET  /api/patient/home                           → {patient, ongoing:[...], latestResult, todo:[...], doctorsConsulted}
GET  /api/patient/history
POST /api/consults {type, intake}                → consult (status intake)    // from Talk/TypeChat/voice adapter
GET  /api/consults/:id                           (patient or its doctor)
POST /api/consults/:id/consent {record}          → status requested (call)
POST /api/consults/:id/cancel
POST /api/consults/:id/reports  multipart file   ; DELETE /api/consults/:id/reports/:rid
POST /api/consults/:id/callnow                   (Missed → "Ask the doctor to call now")
POST /api/consults/:id/accept-time               (NewTime → okay)
POST /api/consults/:id/rate {stars}
POST /api/consults/:id/schedule {at}             → appointment
POST /api/consults/:id/reminders {on}            → reminders doc
GET  /api/reminders ; PUT /api/reminders/:id {times}
POST /api/visits {consultId, hospitalId}         → status pending (sim confirms)
POST /api/visits/:id/arrived ; POST /api/visits/:id/turn-consent {record}; POST /api/visits/:id/over
POST /api/desk/checkin {code}                    ; GET /api/desk/today
POST /api/orders {consultId, location|address}   → order status finding (sim)
POST /api/orders/:id/choose {storeId} ; POST /api/orders/:id/place ; POST /api/orders/:id/cancel ; GET /api/orders/:id
GET  /api/doctor/home ; PUT /api/doctor/online {online}
GET  /api/doctor/requests ; GET /api/doctor/reminders ; GET /api/doctor/earnings
POST /api/doctor/consults/:id/suggest {at} ; POST /api/doctor/consults/:id/ask-report
POST /api/doctor/consults/:id/call  → ringing ; /answer (patient) ; /decline (patient) ; /end ; /no-answer
POST /api/doctor/consults/:id/recording multipart audio → drafting → AI transcript+summary+rx draft
PUT  /api/doctor/consults/:id/summary {text}     ; POST /api/doctor/consults/:id/summary/voice multipart
PUT  /api/doctor/consults/:id/rx {items, advice, noMedicines}
POST /api/doctor/consults/:id/rx/voice multipart → items
POST /api/doctor/consults/:id/send {followUp}    → pdf generated, status sent, patient notified
GET  /api/files/:name                            (recordings, reports, pdfs; auth-checked)
POST /api/ai/voice multipart {task}              → task result (fallback sample)
POST /api/ai/nurse {consultId?, history, text, language} → {reply, done, intake?}
POST /api/push/subscribe ; GET /api/push/key
POST /api/demo/reset ; GET /api/health
WS   /ws?token=   server→client events: {type, consultId|orderId, data}; client→server: webrtc signalling
     {type:'rtc', consultId, to, payload}
```

Event types: `consult.updated`, `call.ringing`, `call.answered`, `call.declined`, `call.ended`, `call.missed`,
`rx.ready`, `report.added`, `report.asked`, `time.suggested`, `visit.confirmed`, `visit.checked_in`, `visit.turn`,
`order.updated`, `doctor.queue`. Every screen that shows live state re-fetches on the matching event.

## Shared UI (Foundation) — `web/src/ui`

Tokens (from the wireframes): green `#0B9E3A`, primary button `#0A8431`, link/dark green `#0B6B2B`
(hover `#084F20`), text `#12261A`, muted `#4B5F52`, border `#D5EBDC`, input border `#7FA98F`, tint `#F3FAF5`,
tint-2 `#E3F4E8`, danger `#D92D20`, star `#E8A317`. Fonts Poppins 400/600 + Noto Sans (Indic scripts).
Radii 12 (buttons/inputs), 14–16 (cards), 24 (round icon buttons 48 px). Page padding 24, gap 16.

Components: `Screen` (full-height phone column: max-width 480 px centered, `100dvh`, safe-area insets,
scrolls), `TopBar` (round back button + title), `NurseSays` (logo + left bubble; text from i18n nurse lines),
`PatientSays` (right bubble), `PrimaryButton` / `SecondaryButton` / `OutlineButton` (56/52 px), `Card`,
`FactsCard` (Concern / Since / Fever / Also / BP or sugar rows — Waiting, MySummary, Doctor, Room),
`DoctorRow` (photo + name + specialty), `ChoiceCards` (single-select list with green outline — Hospital,
Schedule, DocSuggest), `ConfirmSheet` (Cancel* screens), `PermissionPrompt` (location screens: real
`navigator.geolocation` request, wireframe buttons), `AudioPlayer` (play/pause, progress, mm:ss), `PrescriptionDoc`
(the PDF-looking document: Prescription, DocPdf, RoomPdf), `Toast`, `Stars`, `Icon` (inline stroke SVGs copied
from the wireframes by name: back, chevron, mic, phone, camera, image, file, close, check, clock, location,
hospital, cart, bell, play, pause, speaker, video, mute, end, star, home, rupee, user), `Logo` (nurse mark),
`ListeningBars` (animated bars, respects reduced motion), `CountdownRing`.

## Language (phase 2, but Foundation lays the seam now)

Requirement from Vibha: the first time someone talks/types to Aarogya, the app switches its own language to
that language; a setting chooses native script or transliterated (Latin) text. Foundation provides
`useLang()` → `{lang, script, setLang, setScript}` (persisted to `/api/me`), `nurse(key, vars)` returning the
nurse line in the current language + script, and `t(key)` for UI chrome (English strings now; table ready for
other languages). Every nurse bubble in every screen MUST go through `nurse()` with at least `te` (latin + native)
and `en` written; `hi` where the wireframe has it. UI chrome stays English in v1 via `t()`.

## Conventions

- Every interactive element: real `<button>`/`<a>`, ≥44 px, `aria-label` on icon-only buttons, `data-testid`
  on primary actions named `<screen>-<action>` (e.g. `consent-agree`).
- No emoji; icons are inline SVG.
- No placeholder text from the wireframe like `₹[FEE]` left raw: use seed values (consult fee ₹300 online).
- Every screen loads its data from the API (no hard-coded Ravi), handles loading and error states, and survives
  refresh (state is in the URL + server).
- Tests: `PORT=<yours> DATA_DIR=memory AI=off SIM_SPEED=50 node server/index.js` then Playwright with
  `BASE_URL`. Use the port assigned to you in your brief so parallel agents don't collide.
