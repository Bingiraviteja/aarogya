// consult-call flow: extra routes for Incoming / InCall / AfterCall / Schedule.
//
//   GET  /api/consults/:id/live        → { doctorLive }  (InCall: open real WebRTC audio only when a real doctor is there)
//   POST /api/consults/:id/follow-up   {type:'call'}  → new consult (status intake) for the same doctor, same intake
//                                      (AfterCall "Call me back" → Consent of the new consult)
//   GET  /api/consults/:id/slots       → { slots:[{id, at, title, sub}] } computed from the real clock (Schedule)
//   POST /api/consults/:id/later       Missed → "I am busy, call me later": the doctor's next free slot becomes a
//                                      suggested time (status suggested) that NewTime shows and accept-time accepts
import { ONLINE_FEE } from '../seed.js';
import { nextSlot, slotLabel } from '../../web/src/ui/format.js';

export default function consultCallFlow(r, ctx) {
  const { auth, HttpError, consultView, store, sim } = ctx;

  function load(req) {
    const c = store.getConsult(req.params.id);
    if (!c) throw new HttpError(404, 'consultation not found');
    if (req.role === 'patient' && c.patientId !== req.userId) throw new HttpError(403, 'not your consultation');
    if (req.role === 'doctor' && c.doctorId !== req.userId) throw new HttpError(403, 'not your patient');
    return c;
  }

  const safe = (fn) => (req, res, next) => {
    try { fn(req, res, next); } catch (e) { next(e); }
  };

  r.get('/consults/:id/live', auth(['patient', 'doctor']), safe((req, res) => {
    const c = load(req);
    res.json({ doctorLive: sim.isDoctorLive(c.doctorId), status: c.status });
  }));

  r.post('/consults/:id/follow-up', auth('patient'), safe((req, res) => {
    const prev = load(req);
    const type = req.body?.type === 'visit' ? 'visit' : 'call';
    // Reuse an untouched follow-up made a moment ago (double taps, back and forth).
    const existing = store.db.consults.find((x) => x.followUpOf === prev.id && x.type === type && x.status === 'intake');
    if (existing) return res.json(consultView(existing));
    const c = store.insert('consults', {
      id: store.newId('c'), type, patientId: prev.patientId, doctorId: type === 'call' ? prev.doctorId : null, hospitalId: null,
      createdAt: store.nowIso(), intake: { ...prev.intake }, reports: [], consent: { record: null, at: null }, status: 'intake',
      suggestedTime: null, slot: null, checkinCode: null, checkedInAt: null, room: null, call: null, summary: null, rx: null,
      followUp: null, rating: null, fee: type === 'call' ? ONLINE_FEE : null, followUpOf: prev.id,
    });
    res.status(201).json(consultView(c));
  }));

  r.post('/consults/:id/later', auth('patient'), safe((req, res) => {
    const c = load(req);
    if (c.status === 'suggested') return res.json(consultView(c));
    if (!['missed', 'requested'].includes(c.status)) throw new HttpError(409, `cannot move the call in status ${c.status}`);
    const doctor = store.getDoctor(c.doctorId);
    const atTime = nextSlot(Math.max(30, Number(doctor?.callbackMins) || 15));
    c.status = 'suggested';
    c.suggestedTime = atTime.toISOString();
    c.suggestedBy = 'patient';
    store.save();
    sim.callSettled(c);
    ctx.emitConsult(c, 'time.suggested', { at: c.suggestedTime, label: slotLabel(atTime), by: 'patient' });
    ctx.emit([c.doctorId], { type: 'doctor.queue', consultId: c.id, data: { status: c.status } });
    res.json(consultView(c));
  }));

  r.get('/consults/:id/slots', auth('patient'), safe((req, res) => {
    load(req);
    res.json({ slots: scheduleSlots(new Date()) });
  }));
}

// ---- slot maths (India time) ----
const TZ_OFFSET = 330 * 60000;
function ist(d) {
  const x = new Date(d.getTime() + TZ_OFFSET);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth(), d: x.getUTCDate(), hh: x.getUTCHours(), mm: x.getUTCMinutes() };
}
function at(y, m, d, hh, mm = 0) {
  return new Date(Date.UTC(y, m, d, hh, mm) - TZ_OFFSET);
}

/** Today in about an hour (if before 9:30 PM), tomorrow 9 AM, tomorrow 6 PM. */
export function scheduleSlots(now = new Date()) {
  const out = [];
  const q = 30 * 60000;
  const soon = new Date(Math.ceil((now.getTime() + 60 * 60000) / q) * q);
  const p = ist(now);
  const s = ist(soon);
  if (s.d === p.d && s.hh >= 8 && (s.hh < 21 || (s.hh === 21 && s.mm <= 30))) out.push({ id: 'today', at: soon.toISOString(), sub: 'In about an hour' });
  const t = ist(new Date(now.getTime() + 86400000));
  out.push({ id: 'tmr-am', at: at(t.y, t.m, t.d, 9).toISOString(), sub: 'First call of the day' });
  out.push({ id: 'tmr-pm', at: at(t.y, t.m, t.d, 18).toISOString(), sub: 'Evening' });
  return out;
}
