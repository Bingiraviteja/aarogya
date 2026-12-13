// Every /api endpoint in docs/SPEC.md (plus a few read endpoints the screens need: hospitals, stores, doctors,
// geo, qr). Flow builders add routes in server/flows/<flow>.js; they get the same helpers through `ctx`.
import express from 'express';
import multer from 'multer';
import QRCode from 'qrcode';
import { config } from './config.js';
import * as store from './store.js';
import {
  db, save, find, insert, newId, nowIso, getConsult, getPatient, getDoctor, getHospital, getStore, getOrder,
  createSession, getSession, emit, emitConsult,
} from './store.js';
import * as domain from './domain.js';
import {
  HttpError, consultView, orderView, hospitalView, publicPatient, publicDoctor, ring, answer, decline, noAnswer, endCall,
  applyDraft, sendConsult, checkIn, orderItemsFromRx, setOrderStatus,
} from './domain.js';
import * as sim from './sim.js';
import * as ai from './ai.js';
import * as files from './files.js';
import * as push from './push.js';
import { ensureVapid, subscribe } from './push.js';
import { saveFile, readFile, canAccess, deleteFile, fileNameFromUrl } from './files.js';
import { briefFor } from '../web/src/voice/scripts.js';
import { LANG_CODES } from '../web/src/i18n/detect.js';
import { consultLink, orderLink, ACTIVE_CALL, ACTIVE_VISIT, ACTIVE_ORDER } from '../web/src/links.js';
import { isToday, slotLabel, formatTime, minutesSince, nextSlot, tomorrowAt, formatDate, medName, hhmmShort } from '../web/src/ui/format.js';
import { ONLINE_FEE, earliestSlot } from './seed.js';
import { ensureVoiceUser } from './voice.js';
import { doctorFor } from './doctors.js';
import * as findDoctors from './find-doctors.js';
import { draftFor, prewarm, closeVisit } from './voice-clinic.js';
import { interpretedDraft } from './voice-interpret.js';
import { readReport } from './flows/voice.js';

export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

// ---------------------------------------------------------------- helpers
export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function tokenFrom(req) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) return h.slice(7);
  return req.query.t || null;
}

/** auth() any signed-in user; auth('patient'); auth('doctor'); auth(['patient','doctor']). */
export function auth(roles) {
  const allowed = roles ? (Array.isArray(roles) ? roles : [roles]) : null;
  return (req, res, next) => {
    const session = getSession(tokenFrom(req));
    if (!session) return res.status(401).json({ error: 'sign in first' });
    if (allowed && !allowed.includes(session.role)) return res.status(403).json({ error: `only for ${allowed.join(' or ')}` });
    req.session = session;
    req.userId = session.userId;
    req.role = session.role;
    next();
  };
}

function optionalAuth(req, res, next) {
  const session = getSession(tokenFrom(req));
  if (session) {
    req.session = session;
    req.userId = session.userId;
    req.role = session.role;
  }
  next();
}

/** Load :id consult and check the caller is its patient or its doctor. */
function loadConsult(req, { roles } = {}) {
  const c = getConsult(req.params.id);
  if (!c) throw new HttpError(404, 'consultation not found');
  if (roles && !roles.includes(req.role)) throw new HttpError(403, 'not allowed');
  if (req.role === 'patient' && c.patientId !== req.userId) throw new HttpError(403, 'not your consultation');
  if (req.role === 'doctor' && c.doctorId !== req.userId) throw new HttpError(403, 'not your patient');
  if (req.role === 'desk') throw new HttpError(403, 'not allowed');
  return c;
}

function loadOrder(req) {
  const o = getOrder(req.params.id);
  if (!o) throw new HttpError(404, 'order not found');
  if (req.role !== 'patient' || o.patientId !== req.userId) throw new HttpError(403, 'not your order');
  return o;
}

const TIME_OF = { morning: '08:00', afternoon: '14:00', night: '21:00' };

function reminderDocFor(c) {
  const items = c.rx?.items || [];
  const slots = ['morning', 'afternoon', 'night']
    .map((t) => ({
      time: TIME_OF[t],
      items: items.filter((i) => (i.times || []).includes(t)).map(medName),
      food: items.filter((i) => (i.times || []).includes(t)).some((i) => i.food === 'after') ? 'After food'
        : items.filter((i) => (i.times || []).includes(t)).some((i) => i.food === 'before') ? 'Before food' : 'Any time',
    }))
    .filter((s) => s.items.length);
  const days = Math.max(1, ...items.map((i) => Number(i.days) || 1));
  const start = new Date(c.rx?.signedAt || c.sentAt || Date.now());
  const until = new Date(start.getTime() + days * 86400000);
  return { slots, days, until: until.toISOString() };
}

function patientSummaryLine(c) {
  return c.intake?.concern ? `${c.intake.concern.toLowerCase()}` : '';
}

function ongoingFor(patientId) {
  const out = [];
  for (const c of db.consults) {
    if (c.patientId !== patientId) continue;
    const active = c.type === 'visit' ? ACTIVE_VISIT : ACTIVE_CALL;
    if (!active.includes(c.status)) continue;
    const doctor = getDoctor(c.doctorId);
    const hospital = c.hospitalId ? getHospital(c.hospitalId) : null;
    let title;
    let sub;
    if (c.type === 'visit') {
      title = c.status === 'pending' ? 'Asking the hospital' : c.status === 'booked' ? `Visit booked · ${slotLabel(c.slot)}` : 'Hospital visit today';
      sub = `${hospital?.name || ''} · ${doctor?.name || ''}`;
    } else {
      title = { requested: 'Callback requested', suggested: 'Doctor asked for another time', ringing: 'Doctor is calling', missed: 'You missed the call',
        in_call: 'On the call', ended: 'Prescription being written', drafting: 'Prescription being written' }[c.status] || 'Consultation';
      sub = `${doctor?.name || ''} · ${patientSummaryLine(c)}`;
    }
    out.push({ kind: c.type === 'visit' ? 'visit' : 'call', id: c.id, status: c.status, title, sub, to: consultLink(c), at: c.slot || c.createdAt });
  }
  for (const o of db.orders) {
    if (o.patientId !== patientId || !ACTIVE_ORDER.includes(o.status)) continue;
    const s = getStore(o.storeId);
    out.push({
      kind: 'order', id: o.id, status: o.status,
      title: ['placed', 'checked', 'packed', 'on_way'].includes(o.status) ? 'Medicines on the way' : 'Finding your medicines',
      sub: `${s?.name || 'Medical store'}${o.arriveBy ? ` · arrives by ${formatTime(o.arriveBy)}` : ''}`,
      to: orderLink(o), at: o.createdAt, total: o.total,
    });
  }
  return out;
}

function nextMedicine(patientId, now = new Date()) {
  const r = db.reminders.filter((x) => x.patientId === patientId && x.on && new Date(x.until) > now).slice(-1)[0];
  if (!r) return null;
  const nowHm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  const slot = r.slots.find((s) => s.time > nowHm) || r.slots[0];
  return slot ? { reminderId: r.id, consultId: r.consultId, time: slot.time, label: hhmmShort(slot.time), items: slot.items } : null;
}

function requestRow(c, now = new Date()) {
  const p = getPatient(c.patientId);
  const waitedFrom = c.type === 'visit' ? c.checkedInAt || c.createdAt : c.requestedAt || c.createdAt;
  const wait = minutesSince(waitedFrom, now);
  let kind;
  const done = ['ended', 'drafting'].includes(c.status);
  if (done) kind = `${c.type === 'visit' ? 'Visit' : 'Call'} over · check and send the prescription`;
  else if (['pending', 'booked'].includes(c.status)) kind = `Hospital visit booked · ${slotLabel(c.slot)}`;
  else if (c.type === 'visit') kind = c.status === 'checked_in' ? `At the hospital · ${config.desk ? 'checked in' : 'reached'} ${wait < 2 ? 'just now' : `${wait} min ago`}` : 'At the hospital';
  else kind = c.status === 'suggested' ? `Callback · new time ${formatTime(c.suggestedTime)}` : c.status === 'missed' ? 'Callback · missed your call' : `Callback · waiting ${wait} min`;
  return {
    id: c.id, type: c.type, status: c.status, patient: publicPatient(p), name: p?.name, age: p?.age,
    concern: c.intake?.concern, since: c.intake?.since, line: `${c.intake?.concern || ''} for ${c.intake?.since || ''}`.trim(),
    waitMin: wait, kind, to: c.type === 'visit' ? `/doctor/room/${c.id}${c.status === 'ended' ? '/live' : c.status === 'drafting' ? '/pdf' : ''}` : done ? `/doctor/c/${c.id}/after` : `/doctor/c/${c.id}`,
  };
}

function doctorRequests(doctorId) {
  // Without the stand-in, a consultation that is over still needs its doctor: it stays in the list until sent.
  const statuses = ['requested', 'suggested', 'missed', 'ringing', 'checked_in', 'turn', 'in_room', ...(config.autoDoctor ? [] : ['ended', 'drafting']), ...(config.desk ? [] : ['pending', 'booked'])]; // no desk: a booked visit is the doctor's to see at once
  const now = new Date();
  return db.consults
    .filter((c) => c.doctorId === doctorId && statuses.includes(c.status))
    .map((c) => requestRow(c, now))
    .sort((a, b) => b.waitMin - a.waitMin);
}

function earningsFor(doctorId) {
  const e = db.earnings[doctorId] || { baseTotal: 0, baseCount: 0, payoutDay: 'Monday', latest: [] };
  const todays = e.latest.filter((x) => x.consultId && isToday(x.at));
  return {
    today: e.baseTotal + todays.reduce((s, x) => s + (x.fee || 0), 0),
    count: e.baseCount + todays.length,
    payoutDay: e.payoutDay,
    latest: e.latest.slice(0, 10).map((x) => ({ ...x, time: formatTime(x.at) })),
  };
}

// ---------------------------------------------------------------- geo
const AREAS = [
  { area: 'Madhapur', label: 'Madhapur, Hyderabad', lat: 17.4483, lng: 78.3915, pincode: '500081' },
  { area: 'Kondapur', label: 'Kondapur, Hyderabad', lat: 17.4600, lng: 78.3570, pincode: '500084' },
  { area: 'Gachibowli', label: 'Gachibowli, Hyderabad', lat: 17.4401, lng: 78.3489, pincode: '500032' },
  { area: 'Hitech City', label: 'Hitech City, Hyderabad', lat: 17.4435, lng: 78.3772, pincode: '500081' },
  { area: 'Jubilee Hills', label: 'Jubilee Hills, Hyderabad', lat: 17.4326, lng: 78.4071, pincode: '500033' },
  { area: 'Kukatpally', label: 'Kukatpally, Hyderabad', lat: 17.4849, lng: 78.4138, pincode: '500072' },
  { area: 'Banjara Hills', label: 'Banjara Hills, Hyderabad', lat: 17.4156, lng: 78.4347, pincode: '500034' },
  { area: 'Ameerpet', label: 'Ameerpet, Hyderabad', lat: 17.4375, lng: 78.4482, pincode: '500016' },
];

function nearestArea(lat, lng) {
  let best = AREAS[0];
  let bd = Infinity;
  for (const a of AREAS) {
    const d = (a.lat - lat) ** 2 + (a.lng - lng) ** 2;
    if (d < bd) { bd = d; best = a; }
  }
  return best;
}

const geoOn = () => (process.env.GEO || 'on').toLowerCase() !== 'off';

async function nominatim(pathAndQuery) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/${pathAndQuery}`, {
      signal: ctrl.signal, headers: { 'User-Agent': 'Aarogya-demo/0.1 (health app prototype)', 'Accept-Language': 'en' },
    });
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

// ---------------------------------------------------------------- router
export function buildApi() {
  const r = express.Router();
  r.use(express.json({ limit: '2mb' }));

  // ---- health, demo
  r.get('/health', (req, res) => res.json({ ok: true, ai: config.ai, simSpeed: config.simSpeed, autoDoctor: config.autoDoctor, dataDir: config.dataDir }));

  // Demo switches are open on a laptop. On the hosted app they need ALLOW_DEMO_RESET=1, and a reset keeps every
  // person who signed up (only consults, orders and reminders go back to the starting data).
  const demoOpen = () => !config.production || process.env.ALLOW_DEMO_RESET === '1';

  r.post('/demo/reset', (req, res) => {
    if (!demoOpen()) throw new HttpError(404, 'not found');
    console.log(`[demo] reset asked from ${req.ip} (${req.headers['user-agent'] || 'no agent'})`);
    store.reset();
    ensureVapid();
    emit(['p_ravi', 'p_lakshmi', 'p_farah', 'd_suresh', 'd_anitha', 'desk'], { type: 'consult.updated', data: { reset: true } });
    res.json({ ok: true });
  });

  r.post('/demo/config', (req, res) => {
    if (!demoOpen()) throw new HttpError(404, 'not found');
    if (req.body.simSpeed !== undefined) config.simSpeed = Math.max(0.01, Number(req.body.simSpeed) || 1);
    if (req.body.autoDoctor !== undefined) config.autoDoctor = !!req.body.autoDoctor;
    res.json({ simSpeed: config.simSpeed, autoDoctor: config.autoDoctor });
  });

  r.post('/demo/fixtures', wrap(async (req, res) => {
    if (config.production && process.env.ALLOW_FIXTURES !== '1') throw new HttpError(404, 'not found');
    res.json(await makeFixtures(!!req.body?.fresh, { anyTime: !!req.body?.anyTime }));
  }));

  // ---- auth
  r.post('/auth/otp', (req, res) => {
    const phone = String(req.body.phone || '').replace(/\D/g, '').slice(-10);
    if (phone.length !== 10) throw new HttpError(400, 'Enter a 10-digit mobile number');
    res.json({ sent: true, demoCode: config.demoCode });
  });

  r.post('/auth/verify', (req, res) => {
    const phone = String(req.body.phone || '').replace(/\D/g, '').slice(-10);
    const role = req.body.role || 'patient';
    if (String(req.body.code || '').trim() !== config.demoCode) throw new HttpError(400, 'That code is not right. Try 123456.');
    if (role === 'desk') {
      const token = createSession('desk', 'desk');
      return res.json({ token, user: { id: 'desk', name: 'Reception desk', hospitalId: 'h_yashoda' }, isNew: false });
    }
    if (phone.length !== 10) throw new HttpError(400, 'Enter a 10-digit mobile number');
    let isNew = false;
    let user;
    if (role === 'doctor') {
      user = db.doctors.find((d) => d.phone === phone);
      if (!user) {
        isNew = true;
        user = insert('doctors', {
          id: newId('d'), name: '', specialty: 'General Physician', quals: '', regNo: '', council: '', rating: null, ratings: 0, years: 0,
          patientsSeen: '0', callbackMins: 15, languages: ['English'], photo: null, mode: 'online', hospitalId: null, room: null,
          phone, online: false, verified: false,
        });
      }
    } else {
      user = db.patients.find((p) => p.phone === phone);
      if (!user) {
        isNew = true;
        user = insert('patients', {
          id: newId('p'), phone, name: '', age: null, sex: null, language: req.body.language || 'en', script: req.body.script || 'latin',
          langLearned: false, address: { house: '', landmark: '', area: '' }, location: null, createdAt: nowIso(),
        });
      }
      if (!user.name) isNew = true;
    }
    const token = createSession(role, user.id);
    res.json({ token, user: role === 'doctor' ? publicDoctor(user) : publicPatient(user), isNew, role });
  });

  // The doctor app's first screen in the demo: every doctor, with how many patients are waiting for each.
  const WAITING = ['requested', 'suggested', 'missed', 'ringing', 'pending', 'booked', 'checked_in', 'turn', 'in_room', 'ended', 'drafting'];
  r.get('/doctors', (req, res) => {
    if (!config.openDoctors) throw new HttpError(404, 'not found');
    res.json({ doctors: db.doctors.filter((d) => d.name).map((d) => {
      const mine = db.consults.filter((c) => c.doctorId === d.id && !c.fixture && WAITING.includes(c.status));
      const h = d.hospitalId ? getHospital(d.hospitalId) : null;
      return { id: d.id, name: d.name, briefLanguage: d.briefLanguage || '', specialty: d.specialty, mode: d.mode, hospital: h?.name || null, room: d.room || h?.room || null, languages: d.languages || [],
        waiting: mine.length, patients: mine.slice(0, 3).map((c) => getPatient(c.patientId)?.name || 'Patient') };
    }) });
  });

  r.post('/auth/doctor-join', (req, res) => {
    if (!config.openDoctors) throw new HttpError(404, 'not found');
    const d = getDoctor(String(req.body.doctorId || ''));
    if (!d) throw new HttpError(400, 'pick a doctor');
    d.online = true; // joined = there
    // The language this doctor picked on the join screen: their briefs (read and heard) and their side of the interpreter.
    const lang = String(req.body.language || '').replace(/[^A-Za-z ]/g, '').slice(0, 30);
    if (lang) d.briefLanguage = lang;
    save();
    for (const c of db.consults) if (c.doctorId === d.id && ['requested', 'suggested', 'missed', 'pending', 'booked', 'checked_in', 'turn'].includes(c.status)) prewarm(c);
    const token = createSession('doctor', d.id);
    emit([d.id], { type: 'doctor.queue', data: { online: true } });
    res.json({ token, user: publicDoctor(d), role: 'doctor' });
  });

  r.post('/auth/signout', (req, res) => {
    const t = tokenFrom(req);
    // Dev fixture sessions (/__screens) are shared by every reviewer: one Sign out must not end the others'.
    if (t && db.sessions[t] && !db.sessions[t].fixture) { delete db.sessions[t]; save(); }
    res.json({ ok: true });
  });

  // ---- me
  r.get('/me', auth(), (req, res) => {
    if (req.role === 'desk') return res.json({ role: 'desk', user: { id: 'desk', name: 'Reception desk', hospitalId: 'h_yashoda' } });
    const user = req.role === 'doctor' ? publicDoctor(getDoctor(req.userId)) : publicPatient(getPatient(req.userId));
    if (!user) throw new HttpError(401, 'sign in again');
    res.json({ role: req.role, user });
  });

  r.put('/me', auth(['patient', 'doctor']), (req, res) => {
    const b = req.body || {};
    if (req.role === 'doctor') {
      const d = getDoctor(req.userId);
      for (const k of ['name', 'regNo', 'council', 'specialty', 'quals', 'languages']) if (b[k] !== undefined) d[k] = b[k];
      if (b.name && !/^dr\.?\s/i.test(b.name)) d.name = `Dr. ${b.name.trim()}`;
      save();
      return res.json({ role: 'doctor', user: publicDoctor(d) });
    }
    const p = getPatient(req.userId);
    if (b.name !== undefined) p.name = String(b.name).trim();
    if (b.age !== undefined) p.age = b.age === null || b.age === '' ? null : Number(b.age);
    if (b.sex !== undefined) p.sex = b.sex;
    if (b.language !== undefined && LANG_CODES.includes(b.language)) p.language = b.language;
    if (b.script !== undefined && ['latin', 'native'].includes(b.script)) p.script = b.script;
    if (b.langLearned !== undefined) p.langLearned = !!b.langLearned;
    if (b.address !== undefined) p.address = { ...p.address, ...b.address };
    if (b.location !== undefined) p.location = b.location;
    save();
    if (p.name) ensureVoiceUser(p).catch(() => {}); // Aarogya's memory hears about a changed name, age or language
    res.json({ role: 'patient', user: publicPatient(p) });
  });

  // ---- reference data
  r.get('/hospitals', optionalAuth, (req, res) => {
    const now = new Date();
    res.json({ hospitals: db.hospitals.map((h) => hospitalView(h, now)).sort((a, b) => a.distanceKm - b.distanceKm) });
  });
  r.get('/hospitals/:id', (req, res) => {
    const h = getHospital(req.params.id);
    if (!h) throw new HttpError(404, 'hospital not found');
    res.json(hospitalView(h));
  });
  r.get('/doctors/:id', (req, res) => {
    const d = getDoctor(req.params.id);
    if (!d) throw new HttpError(404, 'doctor not found');
    res.json(publicDoctor(d));
  });
  r.get('/stores', (req, res) => res.json({ stores: db.stores }));

  r.get('/geo/reverse', wrap(async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new HttpError(400, 'lat and lng needed');
    const near = nearestArea(lat, lng);
    if (geoOn()) {
      try {
        const j = await nominatim(`reverse?format=jsonv2&zoom=16&lat=${lat}&lon=${lng}`);
        const a = j.address || {};
        const area = a.suburb || a.neighbourhood || a.city_district || a.village || a.town || near.area;
        const city = a.city || a.town || a.state_district || 'Hyderabad';
        return res.json({ label: `${area}, ${city}`, area, city, pincode: a.postcode || '', lat, lng, source: 'osm' });
      } catch { /* fall back */ }
    }
    res.json({ label: near.label, area: near.area, city: 'Hyderabad', pincode: near.pincode, lat, lng, source: 'fallback' });
  }));

  r.get('/geo/search', wrap(async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const local = AREAS.filter((a) => !q || a.label.toLowerCase().includes(q) || a.pincode.startsWith(q));
    if (q.length >= 3 && geoOn() && local.length === 0) {
      try {
        const j = await nominatim(`search?format=jsonv2&countrycodes=in&limit=5&q=${encodeURIComponent(q)}`);
        return res.json({ results: j.map((x) => ({ label: x.display_name.split(',').slice(0, 2).join(',').trim(), area: x.name, lat: Number(x.lat), lng: Number(x.lon) })) });
      } catch { /* fall back */ }
    }
    res.json({ results: (local.length ? local : AREAS.slice(0, 3)).slice(0, 5) });
  }));

  r.get('/qr', wrap(async (req, res) => {
    const text = String(req.query.text || '').slice(0, 200);
    const svg = await QRCode.toString(text || 'AARHOGYA', { type: 'svg', margin: 0, color: { dark: '#12261A', light: '#FFFFFF' } });
    res.type('image/svg+xml').send(svg);
  }));

  // ---- patient home + history
  r.get('/patient/home', auth('patient'), (req, res) => {
    const p = getPatient(req.userId);
    const mine = db.consults.filter((c) => c.patientId === p.id);
    const results = mine.filter((c) => c.status === 'sent').sort((a, b) => new Date(b.sentAt || b.createdAt) - new Date(a.sentAt || a.createdAt));
    const latest = results[0] || null;
    const next = nextMedicine(p.id);
    const todo = [];
    if (latest && !latest.rx?.noMedicines) {
      const advice = String(latest.rx?.advice || '').toLowerCase();
      if (/walk|steps|exercise/.test(advice)) todo.push({ kind: 'steps', text: '100 more steps to go', to: `/c/${latest.id}` });
      if (/fluid|water/.test(advice)) todo.push({ kind: 'water', text: '2 more litres of water', to: `/c/${latest.id}` });
    }
    if (next) todo.push({ kind: 'medicine', text: `Take medicines · ${next.label}`, to: `/reminders?cid=${next.consultId}` });
    const lastDoctor = latest ? getDoctor(latest.doctorId) : null;
    res.json({
      patient: publicPatient(p),
      ongoing: ongoingFor(p.id),
      latestResult: latest ? consultView(latest) : null,
      lastVisit: latest ? { doctorName: lastDoctor?.name, specialty: lastDoctor?.specialty, date: formatDate(latest.sentAt || latest.createdAt), consultId: latest.id, type: latest.type } : null,
      todo,
      nextMedicine: next,
      doctorsConsulted: new Set(results.map((c) => c.doctorId)).size,
      reportsCount: mine.reduce((s, c) => s + (c.reports?.length || 0), 0),
    });
  });

  r.get('/patient/history', auth('patient'), (req, res) => {
    const mine = db.consults.filter((c) => c.patientId === req.userId && c.status === 'sent')
      .sort((a, b) => new Date(b.sentAt || b.createdAt) - new Date(a.sentAt || a.createdAt));
    const byDoctor = new Map();
    for (const c of mine) {
      if (!byDoctor.has(c.doctorId)) byDoctor.set(c.doctorId, { doctor: publicDoctor(getDoctor(c.doctorId)), consults: [] });
      byDoctor.get(c.doctorId).consults.push({
        id: c.id, type: c.type, date: formatDate(c.sentAt || c.createdAt), at: c.sentAt || c.createdAt, concern: c.intake?.concern,
        hospital: c.hospitalId ? getHospital(c.hospitalId)?.name : null, to: `/c/${c.id}`, hasRx: !c.rx?.noMedicines,
      });
    }
    res.json({ ongoing: ongoingFor(req.userId), doctors: [...byDoctor.values()] });
  });

  // ---- consults (patient side)
  r.get('/consults', auth('patient'), (req, res) => {
    res.json({ consults: db.consults.filter((c) => c.patientId === req.userId).map(consultView) });
  });

  r.post('/consults', auth('patient'), (req, res) => {
    const p = getPatient(req.userId);
    const type = req.body.type === 'visit' ? 'visit' : 'call';
    const intake = { concern: '', since: '', fever: '', also: '', bpSugar: '', language: p.language, transcript: [], briefAudioUrl: null, ...(req.body.intake || {}) };
    intake.briefText = intake.briefText || briefFor(intake, p);
    // The kind of doctor Aarogya told them to see is the doctor they are linked to (server/doctors.js).
    const doctorId = type === 'call' ? req.body.doctorId || doctorFor(intake.department) : null;
    // A new talk replaces what was left half-way: a talk never sent to a doctor, or a call that was missed.
    // Left open, their timers ring in the middle of the new one and reports attach to the wrong consult.
    for (const old of db.consults) {
      if (old.patientId !== p.id || old.fixture || old.type !== 'call' || !['intake', 'missed'].includes(old.status)) continue;
      sim.callSettled(old);
      const was = old.status;
      old.status = 'cancelled';
      old.cancelledAt = nowIso();
      old.supersededAt = old.cancelledAt;
      if (was === 'missed') {
        emitConsult(old, 'consult.updated', { cancelled: true });
        emit([old.doctorId], { type: 'doctor.queue', consultId: old.id, data: { status: old.status } });
      }
    }
    const c = insert('consults', {
      id: newId('c'), type, patientId: p.id, doctorId, hospitalId: null, createdAt: nowIso(), intake, reports: [],
      consent: { record: null, at: null }, status: 'intake', suggestedTime: null, slot: null, checkinCode: null, checkedInAt: null,
      room: null, call: null, summary: null, rx: null, followUp: null, rating: null, fee: type === 'call' ? ONLINE_FEE : null,
      followUpOf: req.body.followUpOf || null,
    });
    prewarm(c); // the brief and the patient's summary are spoken once now, so a tap on play is instant later
    res.status(201).json(consultView(c));
  });

  r.get('/consults/:id', auth(['patient', 'doctor']), (req, res) => res.json(consultView(loadConsult(req))));

  // Right after the talk, the doctor this consultation goes to (Handoff shows them; the patient picks a call back or a
  // visit). In order: a doctor they named in the talk whom they have seen before; else the doctor who last saw
  // them for this kind of problem; else the best rated doctor of that kind near them (server/find-doctors.js).
  // { another: true } (Handoff "Find another doctor") skips their past doctors and searches.
  const bare = (s) => String(s || '').toLowerCase().replace(/^dr\.?\s*/, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  function previousDoctorFor(c) {
    const past = db.consults.filter((x) => x.patientId === c.patientId && x.id !== c.id && x.status === 'sent' && x.doctorId && !x.fixture)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const seen = [...new Set(past.map((x) => x.doctorId))].map(getDoctor).filter(Boolean);
    const said = (c.intake?.transcript || []).filter((t) => t.who === 'patient').map((t) => ` ${bare(t.text)} `).join(' ');
    const named = seen.find((d) => bare(d.name).split(' ').filter((w) => w.length > 2).some((w) => said.includes(` ${w} `)));
    if (named) return { doctorId: named.id, why: 'named' };
    const dep = String(c.intake?.department || '').toLowerCase();
    const same = dep && past.find((x) => String(getDoctor(x.doctorId)?.specialty || x.intake?.department || '').toLowerCase() === dep);
    return same ? { doctorId: same.doctorId, why: 'seen before' } : null;
  }
  r.post('/consults/:id/suggest', auth('patient'), wrap(async (req, res) => {
    const c = loadConsult(req);
    const another = req.body?.another === true;
    if ((c.suggested && !another) || c.status !== 'intake') return res.json(consultView(c));
    const setDoctor = (doctorId, suggested) => {
      const prev = c.doctorId;
      c.doctorId = doctorId;
      c.suggested = { at: nowIso(), ...suggested };
      save();
      if (prev && prev !== c.doctorId) emit([prev], { type: 'doctor.queue', consultId: c.id, data: { status: 'moved' } });
      emitConsult(c, 'consult.updated');
    };
    const before = another ? null : previousDoctorFor(c);
    if (before) { setDoctor(before.doctorId, { previous: before.why }); return res.json(consultView(c)); }
    if (!findDoctors.findDoctorsOn()) { if (another) setDoctor(c.doctorId, { another: true }); return res.json(consultView(c)); }
    try {
      const out = await findDoctors.suggest({ department: c.intake?.department || 'General Medicine', departmentId: c.intake?.departmentId,
        lat: Number(req.body?.lat), lng: Number(req.body?.lng), area: String(req.body?.area || ''), not: another ? [c.doctorId] : [] });
      if (out) setDoctor(out.doctorId, { searchId: out.searchId });
    } catch (e) { console.error('[find-doctors] suggest failed:', e.message); }
    res.json(consultView(c));
  }));

  r.patch('/consults/:id/intake', auth('patient'), (req, res) => {
    const c = loadConsult(req);
    const sentBrief = req.body?.briefText;
    c.intake = { ...c.intake, ...(req.body || {}) };
    // A spoken talk carries its own paragraph brief; only a typed form gets the brief built from its fields.
    if (!(c.intake.source === 'voice' && (sentBrief || c.intake.briefText))) c.intake.briefText = briefFor(c.intake, getPatient(c.patientId));
    prewarm(c);
    save();
    emitConsult(c, 'consult.updated');
    res.json(consultView(c));
  });

  /** Copy a finished consult into a fresh one (AfterCall "Call me back" / "Hospital visit"). */
  function followUpConsult(prev, type) {
    // A callback goes to an online-consult doctor: the same one when they take calls, else the first online doctor
    // (a hospital doctor seen at a visit does not do phone callbacks).
    const prevDoc = getDoctor(prev.doctorId);
    const callDoctorId = prevDoc?.mode === 'online' ? prevDoc.id : doctorFor(prev.intake?.department) || prev.doctorId;
    return insert('consults', {
      id: newId('c'), type, patientId: prev.patientId, doctorId: type === 'call' ? callDoctorId : null, hospitalId: null,
      createdAt: nowIso(), intake: { ...prev.intake }, reports: [], consent: { record: null, at: null }, status: 'intake',
      suggestedTime: null, slot: null, checkinCode: null, checkedInAt: null, room: null, call: null, summary: null, rx: null,
      followUp: null, rating: null, fee: type === 'call' ? ONLINE_FEE : null, followUpOf: prev.id,
    });
  }

  r.post('/consults/:id/consent', auth('patient'), (req, res) => {
    let c = loadConsult(req);
    if (['sent', 'cancelled'].includes(c.status)) c = followUpConsult(c, 'call');
    if (c.type !== 'call') throw new HttpError(409, 'consent here is for calls; visits use /api/visits/:id/turn-consent');
    if (!['intake', 'requested', 'missed', 'suggested'].includes(c.status)) throw new HttpError(409, `cannot request a callback in status ${c.status}`);
    const again = c.status === 'requested';
    c.consent = { record: req.body.record !== false, at: nowIso() };
    c.status = 'requested';
    c.requestedAt = again ? c.requestedAt || nowIso() : nowIso();
    c.byDoctor = false;
    save();
    emitConsult(c, 'consult.updated');
    if (!again) sim.afterCallbackRequested(c); // asked twice (back button): the first countdown stands
    res.json(consultView(c));
  });

  r.post('/consults/:id/cancel', auth('patient'), (req, res) => {
    const c = loadConsult(req);
    if (['sent', 'cancelled'].includes(c.status)) return res.json(consultView(c));
    if (['in_call', 'in_room', 'ended', 'drafting'].includes(c.status)) throw new HttpError(409, 'this consultation has already happened');
    c.status = 'cancelled';
    c.cancelledAt = nowIso();
    save();
    closeVisit(c, 'cancelled at their request').catch(() => {});
    sim.callSettled(c);
    sim.cancel(`visit:${c.id}`);
    sim.cancel(`turn:${c.id}`);
    emitConsult(c, 'consult.updated', { cancelled: true });
    emit([c.doctorId], { type: 'doctor.queue', consultId: c.id, data: { status: c.status } });
    res.json(consultView(c));
  });

  r.post('/consults/:id/reports', auth('patient'), upload.single('file'), (req, res) => {
    const c = loadConsult(req);
    if (!req.file) throw new HttpError(400, 'attach a file');
    const f = saveFile({ buffer: req.file.buffer, mime: req.file.mimetype, consultId: c.id, kind: 'report', originalName: req.file.originalname });
    const kind = /^image\//.test(req.file.mimetype) ? 'photo' : 'file';
    const report = {
      id: newId('r'), name: req.body.name || (kind === 'photo' ? 'Report photo' : req.file.originalname || 'Report'), kind,
      pages: Number(req.body.pages) || 1, url: f.url, mime: req.file.mimetype, size: req.file.size, addedAt: nowIso(),
    };
    if (req.body.name) report.named = true;
    c.reports = [...(c.reports || []), report];
    save();
    emitConsult(c, 'report.added', { reportId: report.id });
    // If it is a prescription from another doctor, Aarogya reads it into the patient's memory (in the background).
    readReport({ patient: getPatient(c.patientId), report, buffer: req.file.buffer, mime: req.file.mimetype, consult: c });
    res.status(201).json({ report, consult: consultView(c) });
  });

  r.patch('/consults/:id/reports/:rid', auth('patient'), (req, res) => {
    const c = loadConsult(req);
    const rep = (c.reports || []).find((x) => x.id === req.params.rid);
    if (!rep) throw new HttpError(404, 'report not found');
    if (req.body.name) { rep.name = String(req.body.name); rep.named = true; }
    save();
    emitConsult(c, 'report.added', { reportId: rep.id });
    res.json({ report: rep });
  });

  r.delete('/consults/:id/reports/:rid', auth('patient'), (req, res) => {
    const c = loadConsult(req);
    const rep = (c.reports || []).find((x) => x.id === req.params.rid);
    if (rep) {
      const name = fileNameFromUrl(rep.url);
      if (name) deleteFile(name);
      c.reports = c.reports.filter((x) => x.id !== rep.id);
      save();
      emitConsult(c, 'report.added', { removed: rep.id });
    }
    res.json(consultView(c));
  });

  r.post('/consults/:id/callnow', auth('patient'), (req, res) => {
    const c = loadConsult(req);
    if (!['missed', 'suggested', 'requested'].includes(c.status)) throw new HttpError(409, `cannot ask for a call in status ${c.status}`);
    c.status = 'requested';
    c.requestedAt = c.requestedAt || nowIso();
    c.callNowAt = nowIso();
    c.byDoctor = false;
    save();
    emitConsult(c, 'consult.updated');
    sim.callSettled(c);
    sim.afterCallbackRequested(c);
    res.json(consultView(c));
  });

  r.post('/consults/:id/accept-time', auth('patient'), (req, res) => {
    const c = loadConsult(req);
    if (c.status !== 'suggested') throw new HttpError(409, 'no new time to accept');
    c.status = 'requested';
    c.slot = c.suggestedTime;
    c.acceptedTimeAt = nowIso();
    c.byDoctor = false;
    save();
    emitConsult(c, 'consult.updated', { acceptedTime: c.slot });
    // The stand-in keeps the agreed time too (real clock), not ten seconds from now.
    const wait = new Date(c.slot).getTime() - Date.now();
    if (wait > sim.DELAYS.autoCall) sim.afterCallbackRequested(c, wait, { real: true });
    else sim.afterCallbackRequested(c);
    res.json(consultView(c));
  });

  r.post('/consults/:id/rate', auth('patient'), (req, res) => {
    const c = loadConsult(req);
    const stars = Math.max(1, Math.min(5, Number(req.body.stars) || 0));
    c.rating = stars;
    save();
    res.json({ rating: stars });
  });

  r.post('/consults/:id/schedule', auth('patient'), (req, res) => {
    const c = loadConsult(req);
    const at = req.body.at ? new Date(req.body.at) : tomorrowAt(9, 0);
    if (Number.isNaN(at.getTime())) throw new HttpError(400, 'bad time');
    const a = insert('appointments', { id: newId('a'), patientId: c.patientId, doctorId: c.doctorId, consultId: c.id, at: at.toISOString(), kind: 'call', label: slotLabel(at) });
    insert('doctorReminders', {
      id: newId('dr'), doctorId: c.doctorId, consultId: c.id, at: a.at,
      text: `Call ${getPatient(c.patientId)?.name || 'patient'}${getPatient(c.patientId)?.age ? `, ${getPatient(c.patientId).age}` : ''}`,
      sub: `${c.intake?.concern || 'Follow-up'} · booked by the patient`,
    });
    emit([c.doctorId], { type: 'doctor.queue', consultId: c.id, data: { appointment: a.id } });
    res.status(201).json(a);
  });

  r.post('/consults/:id/reminders', auth('patient'), (req, res) => {
    const c = loadConsult(req);
    let doc = db.reminders.find((x) => x.consultId === c.id);
    const on = req.body.on !== false;
    if (!doc && on) {
      if (!c.rx?.items?.length) throw new HttpError(409, 'no medicines on this prescription');
      const plan = reminderDocFor(c);
      doc = insert('reminders', {
        id: newId('rem'), patientId: c.patientId, consultId: c.id, times: plan.slots.map((s) => s.time), slots: plan.slots,
        days: plan.days, until: plan.until, on: true, createdAt: nowIso(),
      });
    } else if (doc) {
      doc.on = on;
      save();
    }
    res.json(doc || { consultId: c.id, on: false });
  });

  r.get('/reminders', auth('patient'), (req, res) => {
    const list = db.reminders.filter((x) => x.patientId === req.userId).map((x) => {
      const c = getConsult(x.consultId);
      return { ...x, doctor: publicDoctor(getDoctor(c?.doctorId)), rxItems: c?.rx?.items || [] };
    });
    res.json({ reminders: list, next: nextMedicine(req.userId) });
  });

  r.put('/reminders/:id', auth('patient'), (req, res) => {
    const doc = find('reminders', req.params.id);
    if (!doc || doc.patientId !== req.userId) throw new HttpError(404, 'reminder not found');
    if (Array.isArray(req.body.slots)) doc.slots = req.body.slots;
    else if (Array.isArray(req.body.times)) doc.slots = doc.slots.map((s, i) => ({ ...s, time: req.body.times[i] || s.time }));
    if (req.body.on !== undefined) doc.on = !!req.body.on;
    doc.slots.sort((a, b) => a.time.localeCompare(b.time));
    doc.times = doc.slots.map((s) => s.time);
    save();
    res.json(doc);
  });

  // ---- calls: the patient's half (answer / decline / end) — also under /doctor/consults/:id/...
  const answerH = (req, res) => {
    const c = loadConsult(req);
    answer(c);
    sim.callSettled(c);
    res.json(consultView(c));
  };
  const declineH = (req, res) => {
    const c = loadConsult(req);
    decline(c);
    sim.callSettled(c);
    sim.afterMissed(c);
    res.json(consultView(c));
  };
  const endH = (req, res) => {
    const c = loadConsult(req);
    if (['ended', 'drafting', 'sent'].includes(c.status)) return res.json(consultView(c));
    endCall(c, req.role);
    if (c.status === 'ended') sim.afterConsultEnded(c);
    res.json(consultView(c));
  };
  r.post('/consults/:id/answer', auth('patient'), answerH);
  r.post('/consults/:id/decline', auth('patient'), declineH);
  r.post('/consults/:id/end', auth(['patient', 'doctor']), endH);
  r.post('/doctor/consults/:id/answer', auth('patient'), answerH);
  r.post('/doctor/consults/:id/decline', auth('patient'), declineH);
  r.post('/doctor/consults/:id/end', auth(['patient', 'doctor']), endH);

  // ---- visits
  // Real doctors near the patient for the department Aarogya suggested (server/find-doctors.js). The screen shows
  // the clinics at once and fills in who practises there from /details. { available:false } = use /api/hospitals.
  const searchedBy = new Map(); // patient id -> times of recent searches (each new one is a paid map search)
  r.get('/visits/doctors', auth('patient'), wrap(async (req, res) => {
    if (!findDoctors.findDoctorsOn()) return res.json({ available: false });
    const c = req.query.cid ? getConsult(String(req.query.cid)) : null;
    if (c && c.patientId !== req.userId) throw new HttpError(403, 'not your consultation');
    const mine = (searchedBy.get(req.userId) || []).filter((t) => Date.now() - t < 3600e3);
    if (mine.length >= 30) throw new HttpError(429, 'Too many searches. Try again in a while.');
    searchedBy.set(req.userId, [...mine, Date.now()]);
    const department = c?.intake?.department || 'General Medicine';
    try {
      const out = await findDoctors.search({ department, departmentId: c?.intake?.departmentId, lat: Number(req.query.lat), lng: Number(req.query.lng), area: String(req.query.area || '') });
      res.json({ ...out, department, departmentReason: c?.intake?.departmentReason || '' });
    } catch (e) {
      console.error('[find-doctors] search failed:', e.message);
      res.json({ available: false, error: 'search failed' });
    }
  }));
  r.get('/visits/doctors/:searchId', auth('patient'), wrap(async (req, res) => {
    const out = await findDoctors.details(req.params.searchId);
    if (!out) throw new HttpError(410, 'This search has expired. Search again.');
    res.json(out);
  }));

  r.post('/visits', auth('patient'), wrap(async (req, res) => {
    let c = req.body.consultId ? getConsult(req.body.consultId) : null;
    if (c && c.patientId !== req.userId) throw new HttpError(403, 'not your consultation');
    // A doctor picked from the real search: their clinic and they become a hospital and a doctor in the store.
    const picked = req.body.pick ? findDoctors.book(req.body.pick, { department: c?.intake?.department }) : null;
    if (req.body.pick && !picked) throw new HttpError(410, 'This search has expired. Search again.');
    const h = getHospital(picked ? picked.hospitalId : req.body.hospitalId);
    if (!h) throw new HttpError(400, 'pick a hospital');
    // An open visit request (back button, "pick another hospital") is re-pointed, never booked a second time.
    const openVisit = c && c.type === 'visit' && ['pending', 'booked'].includes(c.status);
    if (openVisit && c.hospitalId === h.id && (!picked || c.doctorId === picked.doctorId)) return res.status(200).json(consultView(c));
    if (openVisit) { closeVisit({ ...c }, 'moved to another doctor').catch(() => {}); sim.cancel(`visit:${c.id}`); c.checkinCode = null; c.bookedAt = null; c.arrivedAt = null; }
    const reusable = c && (openVisit || (['intake', 'requested', 'suggested', 'missed', 'cancelled'].includes(c.status) && !c.call?.startedAt));
    if (c && !reusable) c = followUpConsult(c, 'visit');
    if (!c) {
      const p = getPatient(req.userId);
      const intake = { concern: '', since: '', fever: '', also: '', bpSugar: '', language: p.language, transcript: [], briefAudioUrl: null };
      c = insert('consults', {
        id: newId('c'), type: 'visit', patientId: p.id, doctorId: null, hospitalId: null, createdAt: nowIso(), intake: { ...intake, briefText: briefFor(intake, p) },
        reports: [], consent: { record: null, at: null }, status: 'intake', suggestedTime: null, slot: null, checkinCode: null, checkedInAt: null,
        room: null, call: null, summary: null, rx: null, followUp: null, rating: null, fee: null,
      });
    }
    sim.callSettled(c);
    const prevDoctor = c.doctorId;
    c.type = 'visit';
    c.hospitalId = h.id;
    // The doctor the patient picked; else the kind of doctor Aarogya suggested, at this hospital.
    // The doctor the patient picked (a search, or the doctor shown on Handoff at their own clinic); else the kind of
    // doctor Aarogya suggested, at this hospital.
    const shown = req.body.doctorId ? getDoctor(String(req.body.doctorId)) : null;
    c.doctorId = picked ? picked.doctorId : shown && shown.hospitalId === h.id ? shown.id : doctorFor(c.intake?.department, { hospitalId: h.id }) || h.doctorId;
    c.room = h.room;
    c.fee = h.fee;
    c.slot = req.body.slot || earliestSlot(h).toISOString();
    c.consent = { record: null, at: null }; // recording in the room is asked afresh, whatever was agreed for a call
    c.status = 'pending';
    c.requestedAt = nowIso();
    save();
    if (prevDoctor && prevDoctor !== c.doctorId) emit([prevDoctor], { type: 'doctor.queue', consultId: c.id, data: { status: 'moved' } });
    prewarm(c); // the hospital doctor's brief, in that doctor's language
    emitConsult(c, 'consult.updated');
    sim.afterVisitRequested(c);
    res.status(201).json(consultView(c));
  }));

  r.post('/visits/:id/arrived', auth('patient'), (req, res) => {
    const c = loadConsult(req);
    c.arrivedAt = nowIso();
    save();
    // No reception desk: reaching the hospital is the check-in. The patient shows in the doctor's list as waiting,
    // and the doctor calls them in ("Start notes" on the doctor's room screen).
    if (!config.desk && c.status === 'booked') checkIn(c);
    emitConsult(c, 'consult.updated', { arrived: true });
    res.json(consultView(c));
  });

  r.post('/visits/:id/turn-consent', auth('patient'), (req, res) => {
    const c = loadConsult(req);
    if (!['turn', 'checked_in', 'in_room'].includes(c.status)) throw new HttpError(409, `not your turn yet (status ${c.status})`);
    c.consent = { record: req.body.record !== false, at: nowIso() };
    c.status = 'in_room';
    c.inRoomAt = c.inRoomAt || nowIso();
    save();
    emitConsult(c, 'consult.updated');
    res.json(consultView(c));
  });

  r.post('/visits/:id/recording', auth('patient'), (req, res) => {
    const c = loadConsult(req);
    c.consent = { ...(c.consent || {}), record: req.body.record !== false, at: nowIso() };
    save();
    emitConsult(c, 'consult.updated');
    res.json(consultView(c));
  });

  r.post('/visits/:id/over', auth(['patient', 'doctor']), (req, res) => {
    const c = loadConsult(req);
    if (['ended', 'drafting', 'sent'].includes(c.status)) return res.json(consultView(c));
    if (!['in_room', 'turn', 'checked_in'].includes(c.status)) throw new HttpError(409, `visit is not in the room (status ${c.status})`);
    const end = new Date();
    c.status = 'ended';
    c.call = { ...(c.call || {}), startedAt: c.inRoomAt || c.checkedInAt, endedAt: end.toISOString(),
      durationSec: Math.round((end - new Date(c.inRoomAt || c.checkedInAt || end)) / 1000) };
    save();
    emitConsult(c, 'consult.updated', { over: true });
    sim.afterConsultEnded(c);
    res.json(consultView(c));
  });

  // ---- reception desk (open in the demo; PIN optional)
  r.get('/desk/today', optionalAuth, (req, res) => {
    const hospitalId = req.query.hospitalId || 'h_yashoda';
    const h = getHospital(hospitalId);
    const now = new Date();
    const visits = db.consults
      .filter((c) => c.type === 'visit' && c.hospitalId === hospitalId && c.slot && (isToday(c.slot, now) || ['pending', 'booked', 'checked_in', 'turn', 'in_room'].includes(c.status))
        && !['cancelled', 'intake'].includes(c.status))
      .sort((a, b) => new Date(a.slot) - new Date(b.slot))
      .map((c) => {
        const p = getPatient(c.patientId);
        const label = { pending: 'Not confirmed', booked: c.arrivedAt ? 'At the desk' : 'Not arrived', checked_in: 'Checked in · next', turn: 'Going to the room',
          in_room: 'With the doctor', ended: 'Done', drafting: 'Done', sent: 'Done' }[c.status] || c.status;
        return { id: c.id, time: formatTime(c.slot), slot: c.slot, name: p?.name, age: p?.age, status: c.status, statusLabel: label, code: c.checkinCode };
      });
    res.json({ hospital: h, doctor: publicDoctor(getDoctor(h?.doctorId)), visits });
  });

  function findByCode(code) {
    let k = String(code || '').toUpperCase().replace(/\s+/g, '');
    if (/^\d{4}$/.test(k)) k = `AR-${k}`;
    if (/^AR\d{4}$/.test(k)) k = `AR-${k.slice(2)}`;
    return db.consults.find((c) => c.checkinCode === k && c.type === 'visit') || null;
  }

  function deskView(c) {
    const v = consultView(c);
    return { ...v, slotLabel: slotLabel(c.slot), feeLabel: `₹${c.fee || 0}, collect at the desk` };
  }

  r.get('/desk/lookup', optionalAuth, (req, res) => {
    const c = findByCode(req.query.code);
    if (!c) throw new HttpError(404, 'No booking with that code');
    res.json(deskView(c));
  });

  r.post('/desk/checkin', optionalAuth, (req, res) => {
    const c = findByCode(req.body.code);
    if (!c) throw new HttpError(404, 'No booking with that code');
    if (!['checked_in', 'turn', 'in_room'].includes(c.status)) {
      checkIn(c);
      sim.afterCheckIn(c);
    }
    res.json(deskView(c));
  });

  // ---- orders
  r.get('/orders', auth('patient'), (req, res) => {
    res.json({ orders: db.orders.filter((o) => o.patientId === req.userId).map(orderView) });
  });

  r.post('/orders', auth('patient'), (req, res) => {
    const c = req.body.consultId ? getConsult(req.body.consultId) : null;
    if (!c || c.patientId !== req.userId) throw new HttpError(400, 'which prescription?');
    if (!c.rx?.items?.length) throw new HttpError(409, 'this prescription has no medicines');
    const p = getPatient(req.userId);
    const loc = req.body.location || null;
    const addr = req.body.address || null;
    const address = {
      label: addr?.label || loc?.label || [addr?.area].filter(Boolean).join(', ') || p.location?.label || p.address?.area || '',
      house: addr?.house || p.address?.house || '', landmark: addr?.landmark || p.address?.landmark || '',
      area: addr?.area || loc?.area || (loc?.label || '').split(',')[0] || p.address?.area || '',
      pincode: addr?.pincode || loc?.pincode || '', lat: loc?.lat ?? null, lng: loc?.lng ?? null,
      fromLocation: !!loc && !addr,
    };
    if (addr) { p.address = { ...p.address, house: address.house, landmark: address.landmark, area: address.area }; }
    if (loc) p.location = { lat: loc.lat, lng: loc.lng, label: address.label };
    // Going back to the address step must not make a second order: the one still being arranged gets the new address.
    const open = db.orders.find((x) => x.consultId === c.id && x.patientId === p.id && !x.fixture && ['finding', 'options', 'quoted'].includes(x.status));
    if (open) {
      open.address = address;
      save();
      emit([p.id], { type: 'order.updated', orderId: open.id, data: { status: open.status } });
      return res.status(200).json(orderView(open));
    }
    const o = insert('orders', {
      id: newId('o'), patientId: p.id, consultId: c.id, storeId: null, allItems: orderItemsFromRx(c.rx), items: [], delivery: 0, total: 0,
      payment: 'cod', address, status: 'finding', options: [], timeline: {}, eta: null, arriveBy: null, createdAt: nowIso(),
    });
    emit([p.id], { type: 'order.updated', orderId: o.id, data: { status: o.status } });
    sim.afterOrderCreated(o);
    res.status(201).json(orderView(o));
  });

  r.get('/orders/:id', auth('patient'), (req, res) => res.json(orderView(loadOrder(req))));

  r.put('/orders/:id/address', auth('patient'), (req, res) => {
    const o = loadOrder(req);
    o.address = { ...o.address, ...(req.body || {}) };
    save();
    emit([o.patientId], { type: 'order.updated', orderId: o.id, data: { status: o.status } });
    res.json(orderView(o));
  });

  r.post('/orders/:id/choose', auth('patient'), (req, res) => {
    const o = loadOrder(req);
    const opt = (o.options || []).find((x) => x.storeId === req.body.storeId);
    if (!opt) throw new HttpError(400, 'pick one of the stores offered');
    Object.assign(o, { storeId: opt.storeId, items: opt.items, missing: opt.missing, delivery: opt.delivery, total: opt.total, eta: opt.eta });
    setOrderStatus(o, 'quoted');
    res.json(orderView(o));
  });

  r.post('/orders/:id/place', auth('patient'), (req, res) => {
    const o = loadOrder(req);
    if (o.status !== 'quoted') throw new HttpError(409, `cannot place an order in status ${o.status}`);
    const s = getStore(o.storeId);
    o.arriveBy = new Date(Date.now() + (s?.etaMin || 40) * 60000).toISOString();
    setOrderStatus(o, 'placed');
    sim.afterOrderPlaced(o);
    res.json(orderView(o));
  });

  r.post('/orders/:id/cancel', auth('patient'), (req, res) => {
    const o = loadOrder(req);
    if (o.status === 'cancelled') return res.json(orderView(o));
    if (['on_way', 'delivered'].includes(o.status)) throw new HttpError(409, 'The order has left the store');
    sim.cancelOrderTimers(o);
    setOrderStatus(o, 'cancelled');
    res.json(orderView(o));
  });

  // ---- doctor
  r.get('/doctor/home', auth('doctor'), (req, res) => {
    const d = getDoctor(req.userId);
    const reqs = doctorRequests(d.id);
    const now = new Date();
    const reminders = db.doctorReminders.filter((x) => x.doctorId === d.id && isToday(x.at, now) && new Date(x.at) > new Date(now - 30 * 60000))
      .sort((a, b) => new Date(a.at) - new Date(b.at));
    res.json({
      doctor: publicDoctor(d),
      live: sim.isDoctorLive(d.id),
      waiting: reqs.length,
      longestWaitMin: reqs.length ? Math.max(...reqs.map((x) => x.waitMin)) : 0,
      callbacks: reqs.filter((x) => x.type === 'call').length,
      atHospital: reqs.filter((x) => x.type === 'visit').length,
      reminders: reminders.map((x) => ({ ...x, time: formatTime(x.at) })),
      earnings: earningsFor(d.id),
    });
  });

  r.put('/doctor/online', auth('doctor'), (req, res) => {
    const d = getDoctor(req.userId);
    d.online = !!req.body.online;
    save();
    emit([d.id], { type: 'doctor.queue', data: { online: d.online } });
    res.json({ online: d.online, live: sim.isDoctorLive(d.id) });
  });

  r.get('/doctor/requests', auth('doctor'), (req, res) => res.json({ requests: doctorRequests(req.userId) }));

  r.get('/doctor/reminders', auth('doctor'), (req, res) => {
    const now = new Date();
    const list = db.doctorReminders.filter((x) => x.doctorId === req.userId && new Date(x.at) > new Date(now - 30 * 60000))
      .sort((a, b) => new Date(a.at) - new Date(b.at))
      .map((x) => ({ ...x, time: formatTime(x.at), label: slotLabel(x.at), today: isToday(x.at, now) }));
    res.json({ reminders: list, todayCount: list.filter((x) => x.today).length });
  });

  r.get('/doctor/earnings', auth('doctor'), (req, res) => res.json(earningsFor(req.userId)));

  // The doctor's own finished consultations, newest first (DocHome "Previous consultations").
  r.get('/doctor/past', auth('doctor'), (req, res) => {
    const mine = db.consults.filter((x) => x.doctorId === req.userId && x.status === 'sent' && !x.fixture)
      .sort((a, b) => new Date(b.sentAt || b.createdAt) - new Date(a.sentAt || a.createdAt));
    res.json({ total: mine.length, past: mine.slice(0, Number(req.query.limit) || 5).map((x) => {
      const p = getPatient(x.patientId);
      return { id: x.id, type: x.type, date: formatDate(x.sentAt || x.createdAt), name: p?.name || 'Patient', age: p?.age || null,
        concern: x.intake?.concern || '', medicines: (x.rx?.items || []).map((m) => [m.name, m.strength].filter(Boolean).join(' ')), noMedicines: !!x.rx?.noMedicines };
    }) });
  });

  // A patient's history: every finished consultation, with any doctor. ?all=1 includes this one (opened from the
  // doctor's previous consultations); without it, the earlier ones only (opened for a patient waiting now).
  r.get('/doctor/consults/:id/past', auth('doctor'), (req, res) => {
    const c = loadConsult(req);
    const all = req.query.all === '1';
    const past = db.consults.filter((x) => x.patientId === c.patientId && (all || x.id !== c.id) && x.status === 'sent')
      .sort((a, b) => new Date(b.sentAt || b.createdAt) - new Date(a.sentAt || a.createdAt))
      .map((x) => ({ ...consultView(x), date: formatDate(x.sentAt || x.createdAt) }));
    res.json({ patient: publicPatient(getPatient(c.patientId)), past });
  });

  r.post('/doctor/consults/:id/suggest', auth('doctor'), (req, res) => {
    const c = loadConsult(req);
    const at = req.body.at ? new Date(req.body.at) : nextSlot(30);
    if (Number.isNaN(at.getTime())) throw new HttpError(400, 'bad time');
    c.status = 'suggested';
    c.suggestedTime = at.toISOString();
    save();
    sim.callSettled(c);
    emitConsult(c, 'time.suggested', { at: c.suggestedTime, label: slotLabel(at) });
    push.sendPush(c.patientId, { title: 'Doctor asked for another time', body: `${getDoctor(c.doctorId)?.name} can call at ${formatTime(at)}. Is that okay?`, url: `/c/${c.id}/new-time`, tag: `time-${c.id}`, kind: 'time' });
    res.json(consultView(c));
  });

  r.post('/doctor/consults/:id/ask-report', auth('doctor'), (req, res) => {
    const c = loadConsult(req);
    c.reportAskedAt = nowIso();
    save();
    emitConsult(c, 'report.asked');
    push.sendPush(c.patientId, { title: 'The doctor asked for a report', body: 'Add a photo or file of your report.', url: `/reports/add?cid=${c.id}`, tag: `report-${c.id}`, kind: 'report' });
    res.json(consultView(c));
  });

  r.post('/doctor/consults/:id/call', auth('doctor'), (req, res) => {
    const c = loadConsult(req);
    if (c.type !== 'call') throw new HttpError(409, 'this is a hospital visit');
    if (!['requested', 'suggested', 'missed', 'ringing', 'intake'].includes(c.status)) throw new HttpError(409, `cannot call in status ${c.status}`);
    sim.callSettled(c);
    c.byDoctor = true; // a real doctor has this one: the stand-in never rings, retries or signs it
    c.standIn = false;
    const d = getDoctor(req.userId);
    if (d && !d.online) { d.online = true; emit([d.id], { type: 'doctor.queue', data: { online: true } }); }
    ring(c);
    sim.afterRing(c);
    res.json(consultView(c));
  });

  r.post('/doctor/consults/:id/no-answer', auth('doctor'), (req, res) => {
    const c = loadConsult(req);
    noAnswer(c);
    sim.callSettled(c);
    res.json(consultView(c));
  });

  r.post('/doctor/consults/:id/room-start', auth('doctor'), (req, res) => {
    const c = loadConsult(req);
    const callIn = !config.desk && ['booked', 'pending'].includes(c.status); // no desk: the doctor starting the visit is the check-in
    if (!callIn && !['checked_in', 'turn', 'in_room'].includes(c.status)) throw new HttpError(409, `patient is not here (status ${c.status})`);
    if (callIn) { sim.cancel(`visit:${c.id}`); c.checkinCode = c.checkinCode || domain.checkinCode(); c.checkedInAt = c.checkedInAt || nowIso(); c.arrivedAt = c.arrivedAt || nowIso(); }
    c.status = 'in_room';
    c.inRoomAt = c.inRoomAt || nowIso();
    c.notesOn = req.body.notes !== false;
    save();
    emitConsult(c, 'consult.updated');
    res.json(consultView(c));
  });

  // audio = both sides mixed (kept for the patient to play back). audio_doctor + audio_patient = one recording per
  // side, which is what lets Aarogya tell who said what when it writes the summary and the prescription draft.
  const callAudio = upload.fields([{ name: 'audio', maxCount: 1 }, { name: 'audio_doctor', maxCount: 1 }, { name: 'audio_patient', maxCount: 1 }]);
  r.post('/doctor/consults/:id/recording', auth('doctor'), callAudio, wrap(async (req, res) => {
    const c = loadConsult(req);
    const part = (k) => req.files?.[k]?.[0] || null;
    req.file = part('audio') || part('audio_doctor');
    let url = null;
    if (req.file) {
      const f = saveFile({ buffer: req.file.buffer, mime: req.file.mimetype, consultId: c.id, kind: 'recording' });
      url = f.url;
    }
    if (['drafting', 'sent'].includes(c.status)) {
      // Already written (or already sent): keep the recording, never draft over it.
      if (url) { c.call = { ...(c.call || {}), recordingUrl: url }; save(); emitConsult(c, 'consult.updated'); }
      return res.json(consultView(c));
    }
    if (['in_call', 'ringing'].includes(c.status)) endCall(c, 'doctor');
    if (c.status === 'in_room' || c.status === 'turn' || c.status === 'checked_in') {
      const end = new Date();
      c.status = 'ended';
      c.call = { ...(c.call || {}), startedAt: c.inRoomAt || c.checkedInAt, endedAt: end.toISOString() };
    }
    sim.callSettled(c);
    sim.cancel(`sign:${c.id}`);
    c.call = { ...(c.call || {}), recordingUrl: url || c.call?.recordingUrl || null };
    if (req.body.durationSec) c.call.durationSec = Number(req.body.durationSec);
    save();
    // The voice backend listens first (who spoke, medicine names checked, filed into memory). If it is off, heard
    // nothing or fails, the app's own writer drafts as before.
    // A consultation Aarogya interpreted live already has its draft, from each person's own words.
    const heard = await interpretedDraft(c)
      || await draftFor(c, { doctor: part('audio_doctor')?.buffer, patient: part('audio_patient')?.buffer, room: part('audio')?.buffer });
    const draft = heard && !heard.nothing ? heard
      : await ai.draftFromRecording({ audio: req.file?.buffer, mime: req.file?.mimetype, consult: c, patient: getPatient(c.patientId), heardNothing: !!heard?.nothing });
    const cur = getConsult(c.id);
    if (!cur || ['sent', 'cancelled'].includes(cur.status)) return res.json(consultView(cur || c));
    applyDraft(cur, draft);
    res.json(consultView(cur));
  }));

  r.put('/doctor/consults/:id/summary', auth('doctor'), (req, res) => {
    const c = loadConsult(req);
    if (c.status === 'sent') throw new HttpError(409, 'This was already sent to the patient');
    const text = String(req.body.text || '').trim();
    if (!text) throw new HttpError(400, 'summary is empty');
    c.summary = { ...(c.summary || {}), text, patientText: req.body.patientText || text, editedAt: nowIso(), approved: false };
    if (c.status === 'ended') c.status = 'drafting';
    save();
    emitConsult(c, 'consult.updated');
    res.json(consultView(c));
  });

  r.post('/doctor/consults/:id/summary/voice', auth('doctor'), upload.single('audio'), wrap(async (req, res) => {
    const c = loadConsult(req);
    const out = await ai.summaryFromVoice({ audio: req.file?.buffer, mime: req.file?.mimetype, text: c.summary?.text || '' });
    res.json(out);
  }));

  r.put('/doctor/consults/:id/rx', auth('doctor'), (req, res) => {
    const c = loadConsult(req);
    if (c.status === 'sent') throw new HttpError(409, 'This prescription was already sent to the patient');
    const b = req.body || {};
    c.rx = {
      ...(c.rx || {}),
      items: Array.isArray(b.items) ? b.items : c.rx?.items || [],
      advice: b.advice !== undefined ? String(b.advice) : c.rx?.advice || '',
      noMedicines: b.noMedicines !== undefined ? !!b.noMedicines : !!c.rx?.noMedicines,
      signedAt: null, pdfUrl: null,
    };
    if (c.rx.noMedicines) c.rx.items = [];
    // A visit still in the room stays in the room: the doctor may write the prescription while the patient is there.
    if (c.status === 'ended') c.status = 'drafting';
    save();
    emitConsult(c, 'consult.updated');
    res.json(consultView(c));
  });

  r.post('/doctor/consults/:id/rx/voice', auth('doctor'), upload.single('audio'), wrap(async (req, res) => {
    const c = loadConsult(req);
    if (c.status === 'sent') throw new HttpError(409, 'This prescription was already sent to the patient');
    const out = await ai.rxFromVoice({ audio: req.file?.buffer, mime: req.file?.mimetype });
    c.rx = { ...(c.rx || {}), items: out.items, advice: out.advice || c.rx?.advice || '', noMedicines: false, signedAt: null, pdfUrl: null };
    // A visit still in the room stays in the room: the doctor may write the prescription while the patient is there.
    if (c.status === 'ended') c.status = 'drafting';
    save();
    emitConsult(c, 'consult.updated');
    res.json({ ...out, consult: consultView(c) });
  }));

  r.post('/doctor/consults/:id/send', auth('doctor'), wrap(async (req, res) => {
    const c = loadConsult(req);
    sim.cancel(`sign:${c.id}`);
    await sendConsult(c, { followUp: req.body.followUp || null });
    res.json(consultView(c));
  }));

  // ---- files
  r.get('/files/:name', auth(), (req, res) => {
    const name = req.params.name;
    if (!canAccess(req.session, name)) throw new HttpError(403, 'not allowed');
    const f = readFile(name);
    if (!f) throw new HttpError(404, 'file not found');
    const total = f.buffer.length;
    res.setHeader('Content-Type', f.meta.mime);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    if (req.query.download) res.setHeader('Content-Disposition', `attachment; filename="${req.query.download.replace(/[^\w.-]/g, '') || name}"`);
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
      res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      return res.end(f.buffer.subarray(start, end + 1));
    }
    res.setHeader('Content-Length', total);
    res.end(f.buffer);
  });

  // ---- AI
  r.post('/ai/voice', optionalAuth, upload.single('audio'), wrap(async (req, res) => {
    const out = await ai.voiceTask({ task: req.body.task, audio: req.file?.buffer, mime: req.file?.mimetype, language: req.body.language });
    res.json(out);
  }));

  r.post('/ai/nurse', auth('patient'), wrap(async (req, res) => {
    const p = getPatient(req.userId);
    const out = await ai.nurseReply({
      history: Array.isArray(req.body.history) ? req.body.history : [], text: String(req.body.text || ''),
      language: req.body.language || p.language, script: req.body.script || p.script, name: p.name,
    });
    if (out.done && out.intake && req.body.consultId) {
      const c = getConsult(req.body.consultId);
      if (c && c.patientId === p.id) {
        c.intake = { ...c.intake, ...out.intake };
        save();
      }
    }
    res.json(out);
  }));

  // ---- push
  r.get('/push/key', (req, res) => res.json({ publicKey: ensureVapid() }));
  r.post('/push/subscribe', auth(), (req, res) => {
    const ok = subscribe(req.session.role === 'desk' ? 'desk' : req.userId, req.body.subscription || req.body);
    res.json({ ok });
  });

  return r;
}

// ---------------------------------------------------------------- dev fixtures: one of everything for Ravi
// anyTime: slots straight from the clock, ignoring opening hours (tests that need a slot within the hour).
async function makeFixtures(fresh, { anyTime = false } = {}) {
  if (!fresh && !anyTime && db.fixtures && db.fixtures.consults && Object.values(db.fixtures.consults.call).every((id) => getConsult(id))) {
    return { ...db.fixtures, tokens: fixtureTokens() };
  }
  const now = Date.now();
  const gen = `g${now.toString(36)}`;
  dropOldFixtures(db.fixtures?.gen);
  const iso = (minAgo) => new Date(now - minAgo * 60000).toISOString();
  const ravi = getPatient('p_ravi');
  const { sampleIntake, SAMPLE_RX, SAMPLE_SUMMARY_DOCTOR, SAMPLE_SUMMARY_PATIENT, SAMPLE_CALL_TRANSCRIPT } = await import('../web/src/voice/scripts.js');
  const intake = () => ({ ...sampleIntake('te', 'latin', ravi.name), briefText: briefFor(sampleIntake('te', 'latin', ravi.name), ravi) });
  const base = (type, status, extra = {}) => ({
    id: newId('c'), type, patientId: ravi.id, doctorId: type === 'call' ? 'd_suresh' : 'd_anitha', hospitalId: type === 'visit' ? 'h_yashoda' : null,
    createdAt: iso(30), requestedAt: iso(4), intake: intake(), reports: [], consent: { record: status === 'intake' ? null : true, at: iso(4) },
    status, suggestedTime: null, slot: type === 'visit' ? nextSlot(45, new Date(), { anyTime }).toISOString() : null, checkinCode: null, checkedInAt: null,
    room: type === 'visit' ? '204' : null, call: null, summary: null, rx: null, followUp: null, rating: null,
    fee: type === 'call' ? ONLINE_FEE : 500, fixture: true, fixtureGen: gen, ...extra,
  });
  const drafted = () => ({
    call: { startedAt: iso(12), endedAt: iso(4), durationSec: 492, recordingUrl: null, transcript: SAMPLE_CALL_TRANSCRIPT },
    summary: { text: SAMPLE_SUMMARY_DOCTOR, patientText: SAMPLE_SUMMARY_PATIENT, approved: false, editedAt: null },
    rx: { ...JSON.parse(JSON.stringify(SAMPLE_RX)), noMedicines: false, signedAt: null, pdfUrl: null },
  });
  const consults = { call: {}, visit: {} };
  const callStatuses = ['intake', 'requested', 'suggested', 'ringing', 'missed', 'in_call', 'ended', 'drafting', 'sent', 'cancelled'];
  for (const s of callStatuses) {
    const extra = {};
    if (s === 'suggested') extra.suggestedTime = nextSlot(30, new Date(), { anyTime }).toISOString();
    if (s === 'ringing') extra.call = { ringAt: iso(0) };
    if (s === 'missed') extra.call = { ringAt: iso(1), missedAt: iso(0.5) };
    if (s === 'in_call') extra.call = { ringAt: iso(2), startedAt: iso(1.5) };
    if (s === 'ended') extra.call = { startedAt: iso(10), endedAt: iso(1), durationSec: 492 };
    if (s === 'drafting' || s === 'sent') Object.assign(extra, drafted());
    const c = insert('consults', base('call', s, extra));
    consults.call[s] = c.id;
  }
  const visitStatuses = ['intake', 'pending', 'booked', 'checked_in', 'turn', 'in_room', 'ended', 'drafting', 'sent', 'cancelled'];
  for (const s of visitStatuses) {
    const extra = {};
    if (s !== 'intake' && s !== 'pending') extra.checkinCode = domain.checkinCode();
    if (['checked_in', 'turn', 'in_room', 'ended', 'drafting', 'sent'].includes(s)) extra.checkedInAt = iso(6);
    if (['in_room', 'ended', 'drafting', 'sent'].includes(s)) extra.inRoomAt = iso(5);
    if (s === 'ended') extra.call = { startedAt: iso(25), endedAt: iso(1), durationSec: 1264 };
    if (s === 'drafting' || s === 'sent') Object.assign(extra, drafted(), { call: { ...drafted().call, durationSec: 1264 } });
    const c = insert('consults', base('visit', s, extra));
    consults.visit[s] = c.id;
  }
  // Drafted and signed results carry a playable sample recording, like the real flow's upload.
  const wav = sampleRecordingWav();
  for (const id of [consults.call.drafting, consults.call.sent, consults.visit.drafting, consults.visit.sent]) {
    const c = getConsult(id);
    const f = saveFile({ buffer: wav, mime: 'audio/wav', consultId: c.id, kind: 'recording' });
    c.call = { ...(c.call || {}), recordingUrl: f.url };
  }
  // Signed results get a real PDF, like the real flow.
  for (const id of [consults.call.sent, consults.visit.sent]) {
    const c = getConsult(id);
    c.status = 'drafting';
    await sendConsult(c);
  }
  const sentCall = getConsult(consults.call.sent);
  const orders = {};
  const orderStatuses = ['finding', 'options', 'quoted', 'placed', 'checked', 'packed', 'on_way', 'delivered', 'cancelled'];
  for (const s of orderStatuses) {
    const o = {
      id: newId('o'), patientId: ravi.id, consultId: sentCall.id, storeId: null, allItems: orderItemsFromRx(sentCall.rx), items: [], delivery: 0, total: 0,
      payment: 'cod', address: { label: 'Madhapur, Hyderabad', house: '', landmark: '', area: s === 'options' ? 'Kondapur' : 'Madhapur', lat: 17.4483, lng: 78.3915, fromLocation: true },
      status: s, options: [], timeline: {}, eta: null, arriveBy: null, createdAt: iso(20), fixture: true, fixtureGen: gen,
    };
    if (s === 'options') o.options = [domain.quoteFor(o, 's_apollo'), domain.quoteFor(o, 's_srisai', ['Cetirizine'])];
    if (s !== 'finding' && s !== 'options') Object.assign(o, domain.quoteFor(o, 's_srisai'));
    const steps = ['placed', 'checked', 'packed', 'on_way', 'delivered'];
    const upto = steps.indexOf(s);
    steps.forEach((st, i) => { if (i <= upto) o.timeline[st] = iso(14 - i * 3); });
    if (upto >= 0 || s === 'cancelled') o.arriveBy = new Date(now + 28 * 60000).toISOString();
    if (s === 'cancelled') o.timeline = { placed: iso(10), cancelled: iso(8) };
    insert('orders', o);
    orders[s] = o.id;
  }
  const remind = insert('reminders', {
    id: newId('rem'), patientId: ravi.id, consultId: sentCall.id, ...(() => { const plan = reminderDocFor(sentCall); return { times: plan.slots.map((x) => x.time), slots: plan.slots, days: plan.days, until: plan.until }; })(),
    on: true, createdAt: nowIso(), fixture: true, fixtureGen: gen,
  });
  db.fixtures = { gen, consults, orders, reminderId: remind.id, createdAt: nowIso() };
  save();
  return { ...db.fixtures, tokens: fixtureTokens() };
}

/**
 * Keep fixtures bounded: each fresh call removes every fixture set except the previous one (which a
 * reviewer or test may still have open), together with what hangs off those consults.
 */
function dropOldFixtures(keepGen) {
  const old = (x) => x.fixture && x.fixtureGen !== keepGen;
  const gone = new Set(db.consults.filter(old).map((c) => c.id));
  if (!gone.size && !db.orders.some(old) && !db.reminders.some(old)) return;
  db.consults = db.consults.filter((c) => !gone.has(c.id));
  db.orders = db.orders.filter((o) => !old(o) && !gone.has(o.consultId));
  db.reminders = db.reminders.filter((r) => !old(r) && !gone.has(r.consultId));
  for (const k of ['appointments', 'doctorReminders']) {
    if (Array.isArray(db[k])) db[k] = db[k].filter((x) => !gone.has(x.consultId));
  }
  for (const [name, meta] of Object.entries(db.files || {})) if (meta.consultId && gone.has(meta.consultId)) deleteFile(name);
}

/** A 6-second mono WAV (soft, speech-like tone bursts) used as the fixtures' call recording. */
function sampleRecordingWav() {
  const rate = 8000;
  const n = rate * 6;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const env = Math.max(0, Math.sin(Math.PI * ((t * 1.6) % 1))) * (Math.floor(t * 1.6) % 3 === 2 ? 0.2 : 1);
    const v = env * 0.18 * (Math.sin(2 * Math.PI * 180 * t) + 0.5 * Math.sin(2 * Math.PI * 360 * t));
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2);
  }
  return b;
}

function fixtureTokens() {
  const reuse = (role, userId) => Object.entries(db.sessions).find(([, s]) => s.role === role && s.userId === userId && s.fixture)?.[0];
  const make = (role, userId) => {
    const existing = reuse(role, userId);
    if (existing) return existing;
    const t = createSession(role, userId);
    db.sessions[t].fixture = true;
    return t;
  };
  return {
    patient: make('patient', 'p_ravi'),
    suresh: make('doctor', 'd_suresh'),
    anitha: make('doctor', 'd_anitha'),
    desk: make('desk', 'desk'),
  };
}

// Context handed to server/flows/*.js
export const ctx = {
  config, store, db: () => store.db, domain, sim, ai, files, push, auth, optionalAuth, upload, wrap, HttpError, emit, emitConsult,
  consultView, orderView, hospitalView,
};
