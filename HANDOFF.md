# Aarogya — handoff (12 Dec 2026)

A phone app (installable PWA) for getting care: talk to Aarogya (voice agent), get a callback from a doctor,
book a hospital visit, buy medicines. Patient, doctor and reception desk use the same app on different phones
and see each other live. Built 10–11 Dec 2026 from the "Aarogya Wireframes V2" canvas (67 screens).

Secrets and logins are in `CREDENTIALS.md` (keep that file private). Secrets and the names of the cloud resources
live only in `.env` (never committed; `.env.example` lists the names). Load them in a shell with `set -a; . ./.env; set +a`.

## 1. Hit the live app

**URL:** `$INFRA_APP_URL` (in `.env`; the Cloud Run service `aarogya` in asia-south1 also has a second `*.a.run.app` address)

Open it on a phone in Chrome (Android) or Safari (iOS) → Share/menu → "Add to Home Screen" to install it.

| Who | Open | Sign in |
|---|---|---|
| Patient | `/` | any 10-digit phone → code **123456** (shown on screen, no SMS). Demo patient Ravi = 9000000001 |
| Doctor (online consults) | `/doctor/login` | 9000000100 (Dr. Suresh Rao) → 123456, then toggle **Online** |
| Doctor (hospital room) | `/doctor/login` | 9000000101 (Dr. Anitha Reddy) → 123456 |
| Reception desk | `/desk` | no sign-in; scans the patient's check-in QR |

**Two-phone demo:** phone A signs in as a patient, phone B signs in as Dr. Suresh Rao and goes Online.
Patient: Talk → describe the problem → ask for a doctor → request callback. The doctor's phone gets the request
and calls; it's a real WebRTC audio call. After the call the doctor signs the prescription and the patient gets
the PDF. If no doctor is Online, a stand-in doctor plays the doctor's part, and the screen labels it a demo call.

**Checks from a terminal:**
```
curl $INFRA_APP_URL/api/health        # {"ok":true,"ai":true,...}
curl $INFRA_APP_URL/api/voice/status  # {"live":true} = Gemini Live voice on
curl -X POST $INFRA_APP_URL/api/demo/reset   # wipe demo data back to seed
```
All screens are listed in `web/src/routes.js`.

## 2. Run it on a laptop

Needs Node 20 or later. AI and voice also need `gcloud` signed in to an account that has access to the GCP
project (see CREDENTIALS.md).
```
npm install
npm run dev            # API on :8080 + web on http://localhost:5173
AI=off npm run dev     # no Google login needed; every AI step uses sample content
npm test               # server tests + Playwright tests (AI off)
```
Phone on the same Wi-Fi: open `http://<laptop-ip>:5173`. The mic, camera and push need HTTPS, so on a phone use
the live URL instead.

## 3. What's in the repo

| Path | What |
|---|---|
| `docs/SPEC.md` | the build contract: every screen → route → owner, what is real vs simulated. **Read first.** |
| `docs/WIREFRAME_MAP.md`, `wireframes/` | the 67 design screens |
| `server/` | Express + WebSocket server: store, live events, AI (`ai.js`), PDF, push, simulated partners (`sim.js`), voice bridge (`voice-live.js`), GCS backup (`backup.js`) |
| `web/src/screens/<flow>/` | one file per wireframe screen, 7 flows |
| `voice-agent/` | copy of `~/Projects/aarogya-voice` (Gemini Live agent + clinical knowledge base). Don't edit it. Refresh it with `scripts/sync-voice.sh` |
| `tests/` | `node --test` server tests + Playwright per flow + two-phone integration tests |
| `Dockerfile` | one container: builds the web app, serves it + the API on port 8080 |

**Real on a phone:** sign-in (demo code), camera and report upload, GPS, QR check-in and desk scanning,
WebRTC calls (STUN plus our own TURN relay), call recording, prescription PDF, Web Push, `tel:` links and Maps links,
live voice (Gemini Live `gemini-3.8-live`).
**AI:** `gemini-3.5-flash` on Vertex writes the transcript, summary and prescription draft and handles spoken inputs. Every AI
step falls back to sample content if it fails.
**Simulated:** hospital confirming a slot, pharmacy quotes and delivery, queue turn, stand-in doctor.

## 4. Hosting (Google Cloud, Vibha's personal project)

| Resource | Details | Approx. cost |
|---|---|---|
| Cloud Run service `aarogya` | asia-south1, 1 instance always on (min=max=1, CPU always allocated), 1 CPU / 1 GiB, default compute service account | ~$40–45 / month |
| VM `$INFRA_TURN_VM` | e2-micro running coturn (call relay), static IP `$TURN_HOST`, firewall rule `$INFRA_TURN_VM` | ~$7 / month |
| Bucket `gs://$INFRA_BUCKET` | demo data backup, so redeploys keep sign-ins | ~$0 |

Total is about **$50/month**, around ₹4,200–4,800 depending on the exchange rate.

**Redeploy after a change:**
```
scripts/sync-voice.sh        # only if aarogya-voice changed
gcloud run deploy aarogya --source . --region asia-south1 \
  --min-instances 1 --max-instances 1 --no-cpu-throttling --memory 1Gi \
  --allow-unauthenticated
```
Environment variables already set on the service are kept: GCP_PROJECT, AI=on, TURN_HOST, TURN_SECRET and DATA_BUCKET.

**Cut cost without deleting:** `gcloud run services update aarogya --region asia-south1 --min-instances 0 --cpu-throttling`
makes the service cost almost nothing when idle. The first open then takes a few seconds, and live calls only
work while both phones keep it awake. `gcloud compute instances stop $INFRA_TURN_VM --zone asia-south1-a` stops the VM,
but its static IP still costs a little.

**Delete everything after the demo:**
```
gcloud run services delete aarogya --region asia-south1
gcloud compute instances delete $INFRA_TURN_VM --zone asia-south1-a
gcloud compute addresses delete $INFRA_TURN_VM --region asia-south1
gcloud compute firewall-rules delete $INFRA_TURN_VM
gcloud storage rm -r gs://$INFRA_BUCKET
```
(The other Cloud Run service, `aarogya-live`, is the old build. It isn't part of this app.)

## 5. The voice backend inside the app (wired 13 Dec 2026)

Everything built in `~/Projects/aarogya-voice` on 12 Dec now runs inside this app's server, behind its sign-in.
`scripts/sync-voice.sh` copies that repo into `voice-agent/` (never edit the copy) and the two browser audio files
into `web/public/`. People's memory and records live in `$DATA_DIR/voice` and go to the bucket with the store.

| What | Server | Screens |
|---|---|---|
| Talk: noise cleaning on the phone, one 48 kHz audio path, sound check, hold to talk, the "not medical advice" cut, starts from memory | `server/voice-live.js` | `web/src/voice/live.js`, Talk |
| Doctor's brief in the doctor's language, spoken; what Aarogya did not ask; the patient's record | `server/flows/voice.js` (`/doctor/consults/:id/case`, `brief-audio`) | Doctor |
| Summary + prescription draft from the call (doctor and patient recorded separately) or from the room recording (one phone) | `server/voice-clinic.js` `draftFor` | DocAfter, DocRx (red "Please check" lines), RoomLive |
| Signing: the sent prescription, with the doctor's edits, goes into memory | `voice-clinic.js` `afterSent` | (on Send) |
| Nudges: worked out from memory each minute, pushed, answered Done / Later / Not today, written back | `server/flows/voice.js` | `/today`, Home card |
| A prescription photo is read into memory | `flows/voice.js` `readReport` | Add report |
| What Aarogya knows about me | `/api/memory` | `/memory` |
| Interpreter. In clinic: one phone on the table. Online: each phone its own side | `server/voice-interpret.js` | InVisit; InCall + DocCall (`web/src/voice/InterpretBar.jsx`) |
| Nearby places (a choice: off unless `NEARBY=on`; in the voice agent only with `VOICE_PLUGINS=nearby`) | `/api/nearby` | `/nearby`, Home link |

Switches (environment): `VOICE=off` no voice backend · `NEARBY=on` the Find nearby screen · `VOICE_PLUGINS=nearby`
the voice agent may look places up on a call (never tried on a call) · `ALLOW_DEMO_RESET=1` lets `/api/demo/reset`
work on the hosted app (it now keeps everyone who signed up).

Not proven yet, say so before showing: the interpreter on an online call (two phones, never tried together with a
call); the interpreter and listening on real voices in a loud room; prescription photos in real handwriting;
nudge pushes on a real phone; iPhone Safari with the noise cleaner.

## 6. Open work
1. Phase 2: switch the whole app to the user's language on first interaction, with a native-script vs romanised toggle
   (hook: `web/src/i18n`).
2. Voice: the Talk screen runs the agent copied into `voice-agent/` (refresh with `scripts/sync-voice.sh`). Its own open issues live in the voice repo.
3. Data is a JSON file per instance, backed up to GCS. That's fine for a demo but not for real users.
