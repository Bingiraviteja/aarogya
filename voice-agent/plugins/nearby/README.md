# Nearby: real doctors, hospitals, pharmacies and labs around the person

Built 12 Dec 2026 as a plugin: everything is in this folder, and the rest of the server reaches it only through
`server/plugins.js`. Delete the folder (or set `PLUGINS=`) and nothing else changes.

## What it does

1. **Finds real places** from Google Maps (Places API, Text Search) around the phone's location, or around an area
   the person names. No model is involved. (`places.js`)
2. **Orders them by rating, in code.** A place's rating is pulled toward the list's average until it has enough
   ratings, so 5.0 from 3 people does not beat 4.6 from 4,000. Places closed for good are dropped; places outside
   5 km are dropped when the location is known. In an emergency the order is nearest first. (`rank.js`)
3. **Reads the web**, in the background: Gemini Flash with Google Search. For doctors it names who practises at
   each of the top five clinics (qualification, experience, fee where a page states them); for the rest it brings
   back timings, home delivery and how to book for the top three. It lists the pages it read and never changes
   the order. (`browse.js`)

## Use it

| How | What |
|---|---|
| Page | `http://localhost:8090/nearby.html` |
| Web address (for the app) | `GET /api/nearby?kind=pharmacy&lat=12.97&lng=77.59` · `kind` is `doctor`, `hospital`, `pharmacy` or `lab` · optional `speciality=skin`, `area=Indiranagar`, `city=Bengaluru`, `open_now=1`, `by=distance`, `details=1` (also read the web) |
| Voice agent | start the server with `VOICE_PLUGINS=nearby npm start`. The agent then has `find_nearby` and `nearby_details`, and the talk page asks the phone for its location. **Off by default.** |
| From code | `import { findNearby } from './plugins/nearby/index.js'` |

Tests: `node plugins/nearby/test.mjs` (free, 12 checks) · `node plugins/nearby/test.mjs live [lat lng]` (one real
search and one web read, 16 checks).

## Without a network (a demo)

Every answer from Google is saved in `data/nearby/saved/` (not in git). If Google cannot be reached, the closest
saved answer for the same search within 10 km is used. `NEARBY_OFFLINE=1` never calls Google at all. To prepare a
venue: open `/nearby.html` there once (or pass its coordinates to the web address) for each kind you will show.

## Cost

- One Places search per new question and spot: about ₹3 by the price list found on 12 Dec 2026 ($35 per 1,000,
  with a free monthly allowance). Not confirmed against a bill. A repeat within a day costs nothing. Each paid
  search is one line in `data/nearby/usage.jsonl`.
- One web read: about 700 tokens of Gemini Flash plus Google Search's own charge (not priced here). `NEARBY_BROWSE=0`
  turns it off for the voice agent.
- The Places API was switched on in the personal Google Cloud project on 12 Dec 2026. It signs in with the same
  Google account as everything else; there is no API key.

## What is checked and what is not

- Checked on real data (central Bengaluru; Indiranagar skin doctors): the search, the order, the web reader, the
  web address, the page being served.
- **Not checked: the voice agent using it on a call.** The tools are declared and their code runs, but no
  conversation has been held with them, and the location prompt on a phone during a call is untested (the
  microphone prompt once put the audio to sleep; the page wakes the audio again after the location prompt).
- The web reader's facts are what pages say and they vary: two runs gave different closing times for the same shop.
  The agent is told to say them as "their page says".
- Ratings are from Google Maps users. They say how well liked a place is, not how good its medicine is. The agent
  is told never to call a place or a doctor "the best"; listing names are cut where they praise themselves.
- Places found here cannot be booked. Booking (`find_slots`, `book_visit`) is still the stand-in with invented doctors.
- Google's terms limit how long Places answers may be kept; the saved answers are for demos, not a database.
