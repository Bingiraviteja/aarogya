// Plugin: real doctors, hospitals, pharmacies and labs near the person, best rated first.
//
// Three parts, each usable alone:
//   places.js  real places from Google Maps (no model)
//   rank.js    the order, worked out by code
//   browse.js  a background web reader that adds facts about the top three (who practises there, timings, fees)
//
// How it plugs in (see server/plugins.js): `route` answers GET /api/nearby for the app; `declarations` and
// `handlers` give the voice agent two tools when VOICE_PLUGINS includes "nearby"; `events` are sent to the screen.
import { searchPlaces } from './places.js';
import { rank } from './rank.js';
import { browsePlaces } from './browse.js';

const KINDS = ['doctor', 'hospital', 'pharmacy', 'lab'];
const BROWSE = process.env.NEARBY_BROWSE !== '0';

function queryFor(kind, speciality, emergency) {
  if (kind === 'pharmacy') return 'pharmacy';
  if (kind === 'lab') return 'diagnostic lab';
  if (kind === 'hospital') return emergency ? 'hospital with emergency' : speciality ? `${speciality} hospital` : 'hospital';
  return speciality ? `${speciality} doctor` : 'general physician clinic';
}

const spokenDistance = (km) => (km == null ? null : km < 1 ? `about ${Math.max(100, Math.round(km * 10) * 100)} metres` : `about ${km.toFixed(1)} km`);
const roughly = (n) => (n < 20 ? String(n) : String(Number(n.toPrecision(n < 100 ? 1 : 2))));

// The one function everything else calls.
// ask:   { kind, speciality?, area?, open_now?, by? ('rating' | 'distance') }
// about: { location?: { lat, lng }, city?: string, emergency?: boolean }
// An area the person names wins over the phone's location (they may be asking for somewhere else); then distances
// are not known. With neither a location, an area nor a city, there is nothing to search from.
export async function findNearby(ask, about = {}) {
  const kind = KINDS.includes(ask.kind) ? ask.kind : 'doctor';
  const area = (ask.area || '').trim(), here = !area && about.location?.lat != null ? about.location : null;
  const where = area ? { area: about.city && !area.toLowerCase().includes(about.city.toLowerCase()) ? `${area}, ${about.city}` : area }
    : here ? { lat: here.lat, lng: here.lng } : about.city ? { area: about.city } : null;
  if (!where) return { status: 'need_area' };
  const by = about.emergency || ask.by === 'distance' ? 'distance' : 'rating';
  const query = queryFor(kind, (ask.speciality || '').trim(), about.emergency);
  const found = await searchPlaces(query, where);
  const places = rank(found.places, { by, from: here, openNow: !!ask.open_now }).slice(0, 8)
    .map((p) => ({ ...p, km: p.km == null ? null : +p.km.toFixed(2), distance: spokenDistance(p.km) }));
  return { status: 'ok', kind, looked_for: query, where, ranked_by: by, source: found.source, asked_at: found.asked_at, places };
}

const declarations = [
  {
    name: 'find_nearby',
    description: 'Real doctors, clinics, hospitals, pharmacies or labs near the person, from Google Maps, best rated first. Call when they ask where to go nearby, for a medical store, a hospital or a lab close to them, or for a doctor near them. Say one or two of the results (name, how far, rating); the whole list is on their screen. These places cannot be booked by you.',
    behavior: 'BLOCKING',
    parameters: { type: 'object', properties: {
      kind: { type: 'string', enum: KINDS },
      speciality: { type: 'string', description: 'For a doctor or hospital: the kind of doctor in plain English, e.g. "skin", "heart", "child". Leave empty to use the kind of doctor the consult card gave.' },
      area: { type: 'string', description: 'Only if the person named a place to search around, e.g. "Indiranagar". Leave empty to use where their phone is.' },
      open_now: { type: 'boolean', description: 'True if they need it right now.' },
    }, required: ['kind'] },
  },
  {
    name: 'nearby_details',
    description: 'More about one place that find_nearby returned in this conversation, read from the web: who practises there, timings, fees, how to book. Call when the person asks more about one of those places.',
    behavior: 'BLOCKING',
    parameters: { type: 'object', properties: { place: { type: 'string', description: 'The place\'s name as find_nearby returned it.' } }, required: ['place'] },
  },
];

// ctx: { user, events, context(), state } from the voice agent's tool runner.
function handlers({ user, events, context, state }) {
  const mine = (state.nearby = { places: [], details: null });
  return {
    async find_nearby(args) {
      const speciality = args.speciality || (args.kind === 'doctor' ? state.department?.name : '') || '';
      const r = await findNearby({ ...args, speciality }, { location: context().location, city: user.city, emergency: !!state.emergency });
      if (r.status === 'need_area') return { status: 'error', retryable: true, message: 'Their location is not known. Ask which area they are in, then call again with area.' };
      if (!r.places.length) return { status: 'ok', places: [], message: `Nothing was found for ${r.looked_for} there. Say so plainly and ask if another area would help.` };
      mine.places = r.places;
      events.emit('nearby', { kind: r.kind, looked_for: r.looked_for, ranked_by: r.ranked_by, source: r.source, places: r.places });
      if (BROWSE && !state.emergency) {
        mine.details = browsePlaces(r.places, { lookingFor: r.looked_for, top: r.kind === 'doctor' ? 5 : 3 }).catch((e) => ({ places: [], sources: [], error: e.message }));
        mine.details.then((d) => { if (d.places.length) events.emit('nearby_details', { places: d.places, sources: d.sources.slice(0, 6) }); });
      }
      return {
        status: 'ok',
        message: `Real places from Google Maps, ${r.ranked_by === 'distance' ? 'nearest first' : 'best rated first'}. Say one or two: the name, how far, and the rating in words. The full list with phone numbers and directions is on their screen. The ratings are from Google Maps users: never call a place or a doctor the best and never vouch for one. You cannot book these.`,
        places: r.places.slice(0, 3).map((p) => ({ name: p.name, where: p.address, ...(p.distance ? { distance: p.distance } : {}),
          rating: p.rating ? `${p.rating} out of 5, from about ${roughly(p.ratings)} ratings` : 'not rated yet',
          ...(p.open_now == null ? {} : { right_now: p.open_now ? 'open' : 'closed' }) })),
      };
    },
    async nearby_details({ place }) {
      if (!mine.places.length) return { status: 'error', retryable: false, message: 'No places have been found in this conversation yet. Call find_nearby first.' };
      const want = (place || '').toLowerCase(), p = mine.places.find((x) => x.name.toLowerCase() === want) || mine.places.find((x) => x.name.toLowerCase().includes(want) || want.includes(x.name.toLowerCase()));
      if (!p) return { status: 'error', retryable: false, message: `That place was not in the results. The results were: ${mine.places.slice(0, 3).map((x) => x.name).join('; ')}.` };
      const d = mine.details ? await Promise.race([mine.details, new Promise((res) => setTimeout(() => res(null), 4000))]) : null;
      const facts = d?.places.find((x) => x.id === p.id);
      const base = { name: p.name, address: p.address, ...(p.phone ? { phone: p.phone } : {}), ...(p.open_now == null ? {} : { right_now: p.open_now ? 'open' : 'closed' }) };
      if (!facts?.facts.length && !facts?.doctors.length) return { status: 'ok', ...base, message: 'Nothing more was found on the web about this place. Say only what is here; their phone number is on the screen.' };
      return { status: 'ok', ...base, ...(facts.doctors.length ? { doctors_there: facts.doctors.map((d) => [d.name, d.qualification, d.experience, d.fee && `fee ${d.fee}`].filter(Boolean).join(', ')) } : {}), from_the_web: facts.facts, ...(facts.book ? { how_to_book: facts.book } : {}), message: 'Say only these facts, as what their page says, in one or two sentences. If asked for the phone number, say it one digit at a time.' };
    },
  };
}

// GET /api/nearby?kind=pharmacy&lat=..&lng=..            (or &area=Indiranagar, or &city=Bengaluru)
//                 &speciality=skin &open_now=1 &by=distance &details=1 (also read the web for the top three)
async function route(req, res, url) {
  if (url.pathname !== '/api/nearby') return false;
  const q = url.searchParams, json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  try {
    const lat = parseFloat(q.get('lat')), lng = parseFloat(q.get('lng'));
    const r = await findNearby({ kind: q.get('kind') || 'doctor', speciality: q.get('speciality') || '', area: q.get('area') || '', open_now: q.get('open_now') === '1', by: q.get('by') || 'rating' },
      { location: Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null, city: q.get('city') || '', emergency: q.get('emergency') === '1' });
    if (r.status === 'need_area') return json(400, { error: 'Send lat and lng, or area, or city.' }), true;
    if (q.get('details') === '1' && r.places.length) r.details = await browsePlaces(r.places, { lookingFor: r.looked_for, top: r.kind === 'doctor' ? 5 : 3 }).catch((e) => ({ error: e.message }));
    json(200, r);
  } catch (e) { json(500, { error: e.message }); }
  return true;
}

export default { name: 'nearby', declarations, handlers, route, events: ['nearby', 'nearby_details'], wantsLocation: true };
