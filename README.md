# Aarogya

Aarogya is a health companion you talk to on your phone, in your own language. You tell it what is wrong, it asks
a few short questions, sums up what you said, and tells you which kind of doctor to see. Then it shows you the best
rated doctors of that kind near you, and you choose a call back from a doctor or a visit in person. The doctor gets
your summary before the consultation, Aarogya writes the notes and the prescription during it, and you get the
prescription on your phone at the end. Aarogya also remembers you: your medicines, your doctors, what is still open,
and reminders you ask for.

Patient and doctor use the same app on two phones and see each other live.

**Try it:** https://aarogya-772065055264.asia-south1.run.app (open it on a phone; it needs the microphone)

---

## 1. Open the app on a phone

1. Open the link above in Chrome (Android) or Safari (iPhone).
2. Optional: install it. Chrome menu → **Add to Home screen** (Android), or Share → **Add to Home Screen** (iPhone).
3. Allow the **microphone** when asked. Allow **location** when asked; it is used to find doctors near you.

## 2. Sign in as a patient

1. Pick your language.
2. Enter any 10-digit phone number. No SMS is sent: the code is shown on the screen. It is always **123456**.
3. A new number asks your name, age and sex once. That is your account; sign in with the same number to come back.

## 3. Talk to Aarogya

On the home screen, tap **Talk to Aarogya** and speak.

- **Language.** Speak in English, Hindi, Telugu, Kannada, Tamil or another Indian language. Aarogya answers in the
  language you speak and switches when you switch.
- **A short talk.** Aarogya greets you in one line, then asks a few short questions, the safety questions first.
  After about three questions, or as soon as you say you want a doctor, it stops asking.
- **Summary and department.** It tells you back what it understood in two or three sentences and names the kind of
  doctor that fits (for example "a skin doctor, because they look after rashes like this"), and asks if you want to see
  the best ones near you.
- **The next screen opens by itself** when you say yes.
- **Emergencies.** If you describe a danger sign, Aarogya tells you to get help now and shows the 108/112 buttons. There
  is also a **This is an emergency** button on the Talk screen.
- **Ask anything about your health record.** "What medicine do I take today?" is answered from your prescriptions.
- **Reminders.** "Remind me at 10 pm to take my tablet" or "remind me to drink water at 11 every day": Aarogya saves it
  and confirms. It shows on **Today**.
- Aarogya never names an illness and never tells you to start, stop or change a medicine. That is the doctor's job.

Prefer typing? Tap **Type** on the Talk screen.

## 4. Choose your doctor: online or in person

After the talk you see **Your doctor**:

- **The best rated doctor near you** for the department Aarogya named, found on Google Maps, with their clinic, distance,
  rating and qualification.
- **The same doctor again.** If you saw a doctor before for this kind of problem, or you named them in the talk
  ("I want to see Dr. Shama again"), that doctor is shown first ("You have seen this doctor before").
- **Find another doctor** shows the next best one.
- **View** shows the summary the doctor will get.

Then pick one of two:

| Online | In person |
|---|---|
| Tap **Request a callback**, agree to the recording (or **Call me without recording**). You wait on a screen that says when the doctor calls. When the doctor calls, your phone rings in the app; answer it. It is a real voice call between the two phones. | Tap **Visit &lt;clinic&gt;**. The visit is booked with that doctor at their clinic, with a time slot and a check-in code. You get directions in Google Maps. When you reach, tap **I have reached the hospital**. |

## 5. During and after the consultation

- **Online call.** Aarogya listens and writes the notes. After the call you see "preparing your summary".
- **In person.** When the doctor taps **Start notes** on their phone, your phone moves into the visit by itself.
  Recording is off until you tap **Record the visit**. If you and the doctor do not share a language, Aarogya can
  interpret: each person speaks their own language and hears the other in theirs.
- **The result.** When the doctor sends it, you get the summary in simple words, the prescription as a PDF (download or
  share), and your medicine times. You can rate the consultation and book a follow-up.

## 6. More on the patient side

- **Today**: what to do today, from your prescriptions, your doctor's advice and the reminders you asked for. Answer each
  one with Done, Later or Not today.
- **My health record**: everything Aarogya knows about you (conditions, medicines, allergies, what is still open), and
  where each fact came from.
- **Your history**: your past consultations and doctors.
- **Buy medicines** from a prescription: Aarogya finds a pharmacy near you, shows the price, and tracks the delivery.
- **Profile**: your address, phone number, language, and the **Doctor app** link.

---

## 7. The doctor app

**How to get in:** on the patient's phone go to **Profile → Your details → Doctor app**, or open
`/doctor/login` on any phone (the same link plus `/doctor/login`).

1. **Join as a doctor.** You see every doctor with how many patients are waiting for each. Pick your language (the
   patient's brief is written and spoken to you in it), then pick a doctor. In this demo anyone can join as any doctor;
   the doctor a patient booked is in this list with that patient waiting.
2. **Home.** Patients waiting, **Start consultation**, call requests, reminders, earnings, and **Previous
   consultations**: your finished consultations with the patient, the problem and the medicines you gave. Tap one to see
   that patient's whole history: every consultation, the summary, the medicines and advice given, and the recording.
3. **Before you see the patient:** the brief from Aarogya (tap play to hear it in your language), the short facts, what
   Aarogya did not ask, the patient's record from Aarogya's memory, and their past consultations and reports.

**Online consultation**
1. Open the request and tap **Place a call now**. The patient's phone rings.
2. Talk. Aarogya takes notes; the interpreter is there if you need it.
3. End the call. The summary and prescription draft come from the call. Check them, edit anything (by typing or by
   speaking), add or remove medicines, then **Send**. The patient gets the prescription at once.

**In-person visit**
1. When the patient reaches, they show as waiting. Open them and tap **Start notes** (or **See patient without notes**).
   The patient's phone moves into the visit at the same moment.
2. Your phone records the room while you talk. Notes and a prescription draft appear every 30 seconds and update as
   you go. Use the interpreter when you and the patient do not share a language.
3. Tap **End visit, check the prescription**. You go to the prescription at once; the final version from the whole
   recording updates it a few seconds later. Check, edit, **Send**.

---

## 8. A two-phone demo, start to finish

| Step | Phone A (patient) | Phone B (doctor) |
|---|---|---|
| 1 | Sign in with any number, code 123456. Tap **Talk to Aarogya**: "I have a red rash on my hand for two days." Answer the few questions. Say yes when Aarogya offers the best doctors. | Open `/doctor/login`. |
| 2 | **Your doctor** shows the best rated skin doctor near you. Tap **Visit &lt;clinic&gt;** (in person) or **Request a callback** (online). | Join as the doctor phone A sees (the list shows the patient waiting). |
| 3 | In person: **I have reached the hospital**. Online: wait for the call. | In person: open the patient, **Start notes**. Online: **Place a call now**. |
| 4 | Talk to the doctor (tap **Record the visit** if you want it recorded). | Talk, then **End visit** (or end the call). Check the prescription, **Send**. |
| 5 | The summary and prescription arrive. Check **Today** for your medicine times. | The patient is in **Previous consultations** with what you gave. |

---

## 9. How it works

| Part | What it does |
|---|---|
| The app | An installable web app (React) for patient and doctor, served with its API by one Node server (Express + WebSocket). Both phones get live updates over the socket. |
| Aarogya's voice | Gemini Live on Google Cloud (Vertex AI, India region). Noise cleaning runs on the phone. A second, quick model reads along and tells Aarogya what still matters to ask, the safety checks for this problem, and the department. Code keeps the talk short: after three questions, or when the person asks for a doctor, it tells Aarogya to wrap up. |
| Clinical knowledge | A department routing guide (30 departments), 66 complaint guides, 19 test guides and an Indian medicine-name list (about 185,000 brands), in `voice-agent/kb/`. |
| Memory | Every talk and consultation is written up and filed as facts about the person (medicines, conditions, allergies, visits, what is open). The next talk, the doctor's brief, Today and the reminders are all worked out from those facts. A doctor's signed prescription overrides older facts. |
| Finding doctors | Google Maps (Places) finds clinics of that speciality near the person, ordered by rating in code; a web read names the doctors at the top clinics. |
| Notes and prescription | From the call or the room recording, written by Gemini Flash; on the doctor's screen to check before sending. Medicine names are checked against the medicine list. |
| Calls | Real WebRTC voice calls between the two phones, through our own relay (coturn). |
| Simulated | A clinic confirming a slot, the pharmacy's quote and delivery. The doctors are real listings, but nothing is booked with them for real. |

Aarogya's voice backend is developed in its own repo and copied into `voice-agent/` here by `scripts/sync-voice.sh`.
Do not edit `voice-agent/` directly.

## 10. Run it yourself

Needs Node 20 or later.

```
npm install
cp .env.example .env        # fill in what you have; see below
AI=off npm run dev          # no Google Cloud needed: every AI step uses sample content
npm run dev                 # with AI: needs gcloud signed in to a project with Vertex AI (see .env.example)
npm test                    # server tests + browser tests (AI off)
```

The web app runs on http://localhost:5173 and the API on :8080. A phone needs HTTPS for the microphone, so test on
phones with the hosted app (or a tunnel).

**Secrets.** Everything secret, and the names of the cloud resources, live only in `.env`, which is never committed.
`.env.example` lists the names:

| Name | What |
|---|---|
| `TURN_HOST`, `TURN_SECRET` | the call relay and its shared secret (short-lived call credentials are made from it) |
| `GCP_PROJECT` | optional: the Google Cloud project for Gemini (else taken from `gcloud config`) |
| `INFRA_APP_URL`, `INFRA_BUCKET`, `INFRA_TURN_VM` | names of the hosted service, data bucket and relay VM, for the commands in `HANDOFF.md` |

**Switches:** `AI=off` (sample content everywhere), `VOICE=off` (no live voice; the talk is scripted),
`FIND_DOCTORS=off` (the starting hospitals instead of a real search), `TALK_MAX_QUESTIONS` (default 3).

Hosting (Google Cloud Run), costs, redeploying and tearing down are in `HANDOFF.md`.

## 11. What is in the repo

| Path | What |
|---|---|
| `web/src/screens/` | one file per screen, by flow: onboarding, consult-request, consult-call, hospital, pharmacy-desk, doctor-queue, doctor-rx, care |
| `server/` | the API, live events, AI calls, prescription PDF, push, doctor search (`find-doctors.js`), the voice bridge (`voice-live.js`), the doctor's side of the voice backend (`voice-clinic.js`), interpreter (`voice-interpret.js`) |
| `voice-agent/` | Aarogya's voice backend: the live session, prompts, memory, nudges, clinical knowledge |
| `tests/` | server tests and browser tests per flow, plus two-phone tests |
| `docs/SPEC.md`, `wireframes/` | the screen-by-screen design the app was built from |
| `HANDOFF.md` | hosting, costs and the build notes for whoever works on it next |

## 12. Known limits

- Notifications (reminders, "doctor is calling") are built but do not yet reach a phone: no phone has signed up for push.
  Reminders show on **Today**.
- On some Android phones the volume buttons do not change Aarogya's voice while the microphone is open.
- The demo stores its data in one file (backed up to a cloud bucket). Fine for a demo, not for real patients.
- Bookings with clinics are simulated; doctor details come from public listings and the clinics' own pages.
