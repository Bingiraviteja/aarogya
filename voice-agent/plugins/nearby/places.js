// Real places from Google Maps (Places API, Text Search). No model is involved.
//
// Signs in the same way as the rest of the server (the Google account's token), so there is no API key to keep.
// Every answer is saved under data/nearby/saved/. A saved answer for the same search from about the same spot is
// reused for a day, and if Google cannot be reached at all, the closest saved answer of any age is used instead,
// so a demo keeps working without a network. NEARBY_OFFLINE=1 never calls Google.
import { mkdirSync, readFileSync, writeFileSync, readdirSync, appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { getToken, getProject } from '../../server/gcp.js';
import { distanceKm } from './rank.js';
import { DATA } from '../../server/paths.js';

const DIR = `${DATA}nearby/`;
const SAVED = `${DIR}saved/`;
const FRESH_MS = 24 * 3600e3;
const FIELDS = ['id', 'displayName', 'shortFormattedAddress', 'formattedAddress', 'location', 'rating', 'userRatingCount', 'primaryTypeDisplayName',
  'googleMapsUri', 'nationalPhoneNumber', 'currentOpeningHours.openNow', 'businessStatus', 'websiteUri'].map((f) => `places.${f}`).join(',');

const keyOf = (query, where) => createHash('sha1').update(`${query}|${where.area || ''}|${where.lat != null ? `${where.lat.toFixed(3)},${where.lng.toFixed(3)}` : ''}`).digest('hex').slice(0, 16);

function savedAnswers() {
  try { return readdirSync(SAVED).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(SAVED + f, 'utf8'))); } catch { return []; }
}
// The saved answer for this search taken closest to this spot (within 10 km), or for the same named area.
function closestSaved(query, where) {
  const same = savedAnswers().filter((s) => s.query === query);
  if (where.lat == null) return same.find((s) => (s.where.area || '').toLowerCase() === (where.area || '').toLowerCase()) || null;
  return same.filter((s) => s.where.lat != null).map((s) => ({ s, km: distanceKm(where, s.where) })).filter((x) => x.km <= 10).sort((a, b) => a.km - b.km)[0]?.s || null;
}

// Many listings repeat the name in a second script ("Roots Pharma - ರೂಟ್ಸ್ ಫಾರ್ಮ"). The Latin half is kept, so the
// voice says the name once. A name written only in another script is left as it is.
// Listings also stuff the name with advertising ("X | Skin care | Laser", "Dr Y - Best Dermatologist in Z"): the
// name is cut at the first "|" and at a "- Best …" tail, so the agent never repeats a listing's own praise.
function oneName(full) {
  const name = full.split('|')[0].replace(/\s*[-–:,]\s*(the\s+)?(best|top|no\.?\s*1|leading|#1)\b.*$/i, '').trim() || full;
  const latin = name.replace(/[^\u0000-ɏ]+/g, ' ').replace(/\s*[-–|,(]\s*$/, '').replace(/\s+/g, ' ').replace(/\s*[-–|]\s*$/, '').trim();
  return /[a-z]{3}/i.test(latin) ? latin : name;
}

function tidy(p) {
  return {
    id: p.id, name: oneName(p.displayName?.text || ''), kind: p.primaryTypeDisplayName?.text || '',
    address: p.shortFormattedAddress || p.formattedAddress || '', lat: p.location?.latitude ?? null, lng: p.location?.longitude ?? null,
    rating: p.rating ?? null, ratings: p.userRatingCount ?? 0, open_now: p.currentOpeningHours?.openNow ?? null,
    phone: p.nationalPhoneNumber || '', map: p.googleMapsUri || '', website: p.websiteUri || '', status: p.businessStatus || '',
  };
}

// query: plain words, e.g. "pharmacy", "hospital", "cardiologist".
// where: { lat, lng } from the phone, and/or { area } as the person said it ("Indiranagar", "near Majestic").
// Returns { places, source: 'google' | 'saved' | 'saved (google could not be reached)', asked_at }.
export async function searchPlaces(query, where, { radiusM = 5000 } = {}) {
  const key = keyOf(query, where), file = `${SAVED}${key}.json`;
  let mine = null; try { mine = JSON.parse(readFileSync(file, 'utf8')); } catch {}
  if (mine && Date.now() - new Date(mine.asked_at).getTime() < FRESH_MS) return { ...mine, source: 'saved' };
  if (process.env.NEARBY_OFFLINE === '1') {
    const s = mine || closestSaved(query, where);
    if (!s) throw new Error('Nothing is saved for this search and NEARBY_OFFLINE=1 is set.');
    return { ...s, source: 'saved' };
  }
  try {
    const body = { textQuery: where.area ? `${query} near ${where.area}` : query, maxResultCount: 20, languageCode: 'en', regionCode: 'IN',
      ...(where.lat != null ? { locationBias: { circle: { center: { latitude: where.lat, longitude: where.lng }, radius: radiusM } } } : {}) };
    const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST', signal: AbortSignal.timeout(6000),
      headers: { Authorization: `Bearer ${await getToken()}`, 'X-Goog-User-Project': await getProject(), 'content-type': 'application/json', 'X-Goog-FieldMask': FIELDS },
      body: JSON.stringify(body),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(`Places ${r.status}: ${JSON.stringify(j).slice(0, 200)}`);
    const out = { query, where, asked_at: new Date().toISOString(), places: (j.places || []).map(tidy) };
    mkdirSync(SAVED, { recursive: true }); writeFileSync(file, JSON.stringify(out, null, 1));
    appendFileSync(`${DIR}usage.jsonl`, JSON.stringify({ at: out.asked_at, query, where, results: out.places.length }) + '\n'); // one line per paid search
    return { ...out, source: 'google' };
  } catch (e) {
    const s = mine || closestSaved(query, where);
    if (!s) throw e;
    return { ...s, source: 'saved (google could not be reached)' };
  }
}
