// Real doctors near the patient for the department Aarogya suggested (the in-person path).
//
// 1. search(): Google Maps (the voice agent's nearby plugin, voice-agent/plugins/nearby) finds clinics and hospitals
//    for that kind of doctor around the patient, ordered by rating in code. Answers in about 2 s.
// 2. details(): in the background, the plugin's web reader names the doctors who practise at the top clinics
//    (qualification, experience, fee where a page states them). Takes about 6 s; the screen fills them in.
// 3. book(): the clinic and doctor the patient picked become a hospital and a doctor in the store, so the visit,
//    the clinic's confirmation (simulated: a real clinic cannot be booked from here) and the doctor app's
//    "join as" list all work with the real names.
//
// Off (returns { available: false }) when AI is off, VOICE=off or FIND_DOCTORS=off; the screen then shows the
// starting hospitals instead. Costs: one Places search (about ₹3, reused for a day for the same spot) and one
// Flash + Google Search read per new search.
import { randomUUID } from 'node:crypto';
import { config } from './config.js';
import { db, insert, save, getHospital, emitConsult } from './store.js';
import { voiceOn, ensureVoiceHome } from './voice.js';
import { nextSlot, slotLabel } from '../web/src/ui/format.js';

const SPECIALITY = {
  general_medicine: 'general physician', dermatology: 'dermatologist', pediatrics: 'pediatrician', gastroenterology: 'gastroenterologist',
  ent: 'ENT specialist', gynecology: 'gynecologist', hair_and_scalp_care: 'trichologist', lactation_consultation: 'lactation consultant',
  pregnancy_issues: 'obstetrician', infertility: 'fertility specialist', lab_report_analysis: 'general physician', nephrology: 'nephrologist',
  dentistry: 'dentist', endocrinology: 'endocrinologist', neurology: 'neurologist', sexology: 'sexologist', psychiatry: 'psychiatrist',
  psychology: 'psychologist', orthopedics: 'orthopedic doctor', pulmonology: 'pulmonologist', urology: 'urologist', general_surgery: 'general surgeon',
  coronavirus_care: 'general physician', cardiology: 'cardiologist', diabetes_consultation: 'diabetologist', oncology: 'oncologist',
  physiotherapy: 'physiotherapist', weight_management: 'weight loss clinic', ophthalmology: 'eye doctor', diagnostic_consultation: 'general physician',
};
const byName = (name) => Object.entries(SPECIALITY).find(([id]) => id.replace(/_/g, ' ') === String(name || '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim())?.[1];
const GENERAL = /^(general (medicine|physician)|family medicine)?$/i;

/** "Dermatology" → "dermatologist" (what to look for on the map). */
export function specialityFor(department, departmentId) {
  if (departmentId && SPECIALITY[departmentId]) return SPECIALITY[departmentId];
  if (GENERAL.test(String(department || '').trim())) return SPECIALITY.general_medicine;
  return byName(department) || (/^ear, nose/i.test(department) ? SPECIALITY.ent : /^cardio/i.test(department) ? SPECIALITY.cardiology : `${department} doctor`);
}

export const findDoctorsOn = () => config.ai && voiceOn() && (process.env.FIND_DOCTORS || 'on').toLowerCase() !== 'off';

let plugin = null;
function nearby() {
  if (!plugin) {
    ensureVoiceHome(); // the plugin keeps its saved answers under the voice data folder
    plugin = Promise.all([import('../voice-agent/plugins/nearby/index.js'), import('../voice-agent/plugins/nearby/browse.js')])
      .then(([idx, browse]) => ({ findNearby: idx.findNearby, browsePlaces: browse.browsePlaces }))
      .catch((e) => { plugin = null; throw e; });
  }
  return plugin;
}

// Listings carry the area and the speciality in the name ("Dr. Shama Reddy Madhapur - Dermatologist in Hyderabad").
// The clinic's own name is kept; the tail is advertising.
export function clinicName(full) {
  return String(full || '').replace(/\s*[-–|:]\s*[^-–|:]*\bin\s+[A-Z][\w ]*$/u, '').replace(/\s+/g, ' ').trim() || String(full || '');
}
// "Dr. Shama Reddy Madhapur" → "Dr. Shama Reddy" when the listing is the doctor's own; null for a clinic.
function doctorFromListing(name, area) {
  const m = /^(Dr\.?\s+[A-Z][\w.]*(?:\s+[A-Z][\w.]*){0,2})/.exec(name);
  if (!m) return null;
  const words = m[1].split(/\s+/);
  // A trailing word that is a place in the clinic's address ("Madhapur") is the area, not the doctor's name.
  const places = new Set(String(area || '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3));
  if (words.length > 2 && places.has(words.at(-1).toLowerCase())) words.pop();
  return words.join(' ').replace(/^Dr\.?\s+/, 'Dr. ');
}
const drName = (n) => (/^dr\.?\s/i.test(n) ? n.replace(/^dr\.?\s+/i, 'Dr. ') : `Dr. ${n}`);

const readCache = new Map(); // `${speciality}|${placeId}` → { at, place } from the web read
const DAY_MS = 24 * 3600e3;
const searches = new Map(); // searchId → { at, department, speciality, clinics, details: Promise }
const KEEP_MS = 3 * 3600e3;
function sweep() { for (const [k, v] of searches) if (Date.now() - v.at > KEEP_MS) searches.delete(k); }

/**
 * where: { lat, lng } or { area }. Returns { available, searchId, speciality, source, clinics:[…] }.
 * Each clinic: { placeId, name, address, lat, lng, km, rating, ratings, openNow, phone, map, doctors:[{name, qualification, experience, fee}] }.
 */
export async function search({ department, departmentId, lat, lng, area }) {
  if (!findDoctorsOn()) return { available: false };
  const { findNearby, browsePlaces } = await nearby();
  const speciality = specialityFor(department, departmentId);
  const location = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  const r = await findNearby({ kind: 'doctor', speciality, area: location ? '' : area || '' }, { location, city: location ? '' : 'Hyderabad' });
  if (r.status !== 'ok') return { available: true, searchId: null, speciality, clinics: [], status: r.status };
  const clinics = r.places.map((p) => {
    const name = clinicName(p.name);
    const own = doctorFromListing(name, p.address);
    return {
      placeId: p.id, name, address: p.address, lat: p.lat, lng: p.lng, km: p.km, rating: p.rating, ratings: p.ratings, openNow: p.open_now,
      phone: p.phone, map: p.map, website: p.website, earliestLabel: slotLabel(nextSlot(60)), doctors: own ? [{ name: own, qualification: '', experience: '', fee: '' }] : [],
    };
  });
  sweep();
  const searchId = randomUUID();
  const entry = { at: Date.now(), department, speciality, clinics, details: null };
  // Who practises at the top five, read from the web in the background (kept a day per clinic, so a repeat is
  // instant). Never changes the order.
  const top = r.places.slice(0, 5);
  const fresh = (p) => { const k = readCache.get(`${speciality}|${p.id}`); return k && Date.now() - k.at < DAY_MS ? k : null; };
  const cached = top.every(fresh);
  entry.details = (cached ? Promise.resolve({ places: top.map((p) => fresh(p).place), sources: [] }) : browsePlaces(r.places, { lookingFor: r.looked_for, top: 5 })
    .then((d) => { for (const x of d.places || []) readCache.set(`${speciality}|${x.id}`, { at: Date.now(), place: x }); return d; }))
    .then((d) => {
      for (const x of d.places || []) {
        const c = clinics.find((k) => k.placeId === x.id);
        if (!c) continue;
        const found = (x.doctors || []).filter((doc) => doc.name).map((doc) => ({ ...doc, name: drName(doc.name) }));
        // The listing's own doctor stays first; the web adds the rest (and fills in the listing doctor's details).
        const merged = [...c.doctors];
        for (const f of found) {
          const at = merged.findIndex((m) => m.name.toLowerCase().replace(/[^a-z]/g, '') === f.name.toLowerCase().replace(/[^a-z]/g, ''));
          if (at >= 0) merged[at] = { ...merged[at], ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) };
          else merged.push(f);
        }
        c.doctors = merged.slice(0, 3);
        c.facts = (x.facts || []).slice(0, 3);
        c.book = x.book || '';
      }
      return { clinics, sources: (d.sources || []).slice(0, 6) };
    })
    .catch((e) => { console.error('[find-doctors] web read failed:', e.message); return { clinics, sources: [], error: true }; });
  searches.set(searchId, entry);
  return { available: true, searchId, speciality, source: r.source, clinics };
}

/** The same clinics with the doctors the web read found (waits for it, up to 25 s). */
export async function details(searchId) {
  const s = searches.get(String(searchId || ''));
  if (!s) return null;
  const out = await Promise.race([s.details, new Promise((r) => setTimeout(() => r(null), 25000))]);
  return out || { clinics: s.clinics, pending: true };
}

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 28);

/**
 * The patient picked a clinic (and a doctor there). Returns { hospitalId, doctorId }, both in the store.
 * pick: { searchId, placeId, doctorName }. The clinic comes from our own search, never from the request body.
 */
export function book({ searchId, placeId, doctorName }, { department, mode = 'hospital' }) {
  const s = searches.get(String(searchId || ''));
  const c = s?.clinics.find((k) => k.placeId === placeId);
  if (!c) return null;
  const hid = `h_g_${slug(placeId)}`;
  let h = getHospital(hid);
  if (!h) {
    h = insert('hospitals', {
      id: hid, name: c.name, distanceKm: c.km ?? null, doctorId: null, rating: c.rating, ratings: c.ratings, earliest: { gapMin: 60 }, fee: null,
      room: null, floor: null, lat: c.lat, lng: c.lng, frontDeskPhone: c.phone || '', area: c.address, address: c.address, map: c.map, source: 'google', placeId,
    });
  } else Object.assign(h, { distanceKm: c.km ?? h.distanceKm, rating: c.rating, ratings: c.ratings });
  const doc = c.doctors.find((d) => d.name === doctorName) || c.doctors[0] || null;
  const dname = doc?.name || `${s.department || 'General Medicine'} doctor at ${c.name}`;
  const did = `d_g_${slug(dname)}_${slug(placeId).slice(-6)}`;
  const years = Number(/(\d+)/.exec(doc?.experience || '')?.[1]) || null;
  const existing = db.doctors.find((d) => d.id === did);
  if (!existing) {
    insert('doctors', {
      id: did, name: dname, specialty: department || 'General Medicine', quals: doc?.qualification || '', regNo: '', council: '',
      rating: c.rating, ratings: c.ratings, years, patientsSeen: '', callbackMins: 15, languages: [], photo: null, clinic: c.name, distanceKm: c.km ?? null,
      mode, hospitalId: hid, room: null, phone: '', online: false, verified: false, source: 'google', experience: doc?.experience || '', fee: doc?.fee || '',
    });
  }
  if (!h.doctorId) h.doctorId = did;
  save();
  // Picked before the clinics' pages were read: the booking goes ahead, and the doctor gets their real name
  // (and qualification) as soon as the read finds who practises there.
  // Named from the map listing only: the qualification and experience come with the read too.
  if (!doc || !doc.qualification) {
    s.details.then(() => {
      const d = db.doctors.find((x) => x.id === did);
      if (!d) return;
      const real = doc ? c.doctors.find((x) => x.name === d.name) : d.name === dname ? c.doctors[0] : null;
      if (!real) return;
      const years = Number(/(\d+)/.exec(real.experience || '')?.[1]) || null;
      Object.assign(d, { name: real.name, quals: d.quals || real.qualification || '', experience: d.experience || real.experience || '', fee: d.fee || real.fee || '', years: d.years || years });
      save();
      for (const k of db.consults.filter((x) => x.doctorId === did)) emitConsult(k, 'consult.updated');
    }).catch(() => {});
  }
  return { hospitalId: hid, doctorId: did };
}

/**
 * The best doctor of the department near the patient, for the screen right after the talk (Handoff): the top
 * clinic whose doctor is named (waits up to 10 s for the clinics' pages when none is named yet). The patient then
 * chooses a call back from this doctor or a visit in person. Returns { doctorId } or null when the search is off.
 */
export async function suggest({ department, departmentId, lat, lng, area, not = [] }) {
  const found = await search({ department, departmentId, lat, lng, area });
  if (!found.available || !found.clinics?.length) return null;
  // "Find another doctor": skip the clinic of the doctor they were shown.
  const skip = new Set(not.map((id) => db.doctors.find((d) => d.id === id)?.hospitalId).filter(Boolean));
  found.clinics = found.clinics.filter((k) => !skip.has(`h_g_${slug(k.placeId)}`));
  if (!found.clinics.length) return null;
  const named = () => found.clinics.find((k) => k.doctors?.length);
  if (!named()) await Promise.race([searches.get(found.searchId)?.details, new Promise((r) => setTimeout(r, 10000))]);
  const c = named() || found.clinics[0];
  const out = book({ searchId: found.searchId, placeId: c.placeId, doctorName: c.doctors?.[0]?.name || null }, { department, mode: 'online' });
  return out ? { ...out, searchId: found.searchId } : null;
}
