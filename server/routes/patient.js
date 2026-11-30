// The patient side ("My health", /me): phone + demo OTP sign-in, today's medicines, prescriptions,
// past visits, the next check-in, and the simulated incoming check-in call. Never returns the doctor brief.
import express from 'express';
import * as store from '../store.js';
import * as auth from '../auth.js';
import { departmentLocal } from '../prompts/departments.js';
import { publicDoctor } from './conversation.js';
import { reasonLine } from './doctor.js';
import { startCheckin } from './checkin.js';
import { wrap, requireKey } from './common.js';

const router = express.Router();
const HOUR = 3600000;
const DAY = 24 * HOUR;
const RING_MS = 10 * 60 * 1000;
const CHECKIN_EVERY_MS = 3 * DAY;
const SLOTS = ['morning', 'afternoon', 'night'];

// ---------- dose times from the doctor's dose text ----------
// "1-0-1" by position (morning-afternoon-night); "twice"/"2 times"/"BD" -> morning, night;
// "thrice"/"3 times"/"TDS" -> morning, afternoon, night; once (or no count) -> afternoon with lunch/afternoon,
// night with night/bedtime/dinner, otherwise morning.
export function doseTimes(dose) {
  const t = ` ${String(dose || '').toLowerCase()} `;
  const pattern = t.match(/(?:^|[^\d])([0-9½]+)\s*-\s*([0-9½]+)\s*-\s*([0-9½]+)(?:[^\d]|$)/);
  if (pattern) {
    const times = SLOTS.filter((_, i) => pattern[i + 1] !== '0');
    if (times.length) return times;
  }
  if (/\b(thrice|three times|3 times|3x|tds|tid|t\.d\.s|four times|4 times|qid)\b/.test(t)) return [...SLOTS];
  if (/\b(twice|two times|2 times|2x|bd|bid|b\.d)\b/.test(t)) return ['morning', 'night'];
  if (/\b(lunch|afternoon|noon|midday)\b/.test(t)) return ['afternoon'];
  if (/\b(night|bedtime|bed time|dinner|hs|sleep)\b/.test(t)) return ['night'];
  return ['morning'];
}

// Status of one slot today: taken/missed when the patient marked it; otherwise "due" from 1 h before the
// slot until 4 h after, "missed" after that, "upcoming" before.
function slotStatus(rxId, date, slot, now) {
  const marked = store.getDb().doses?.[rxId]?.[date]?.[slot];
  if (marked) return marked;
  const at = store.slotTime(date, slot);
  if (now < at - HOUR) return 'upcoming';
  if (now <= at + 4 * HOUR) return 'due';
  return 'missed';
}

// Day N of M in clinic-local dates (the start day is day 1). Active while N <= M.
function course(rx, now) {
  const start = store.clinicDate(Date.parse(rx.createdAt));
  const dayNumber = store.daysBetween(start, store.clinicDate(now)) + 1;
  return { start, dayNumber, active: dayNumber >= 1 && dayNumber <= rx.days };
}

function medicine(rx, now) {
  const { dayNumber } = course(rx, now);
  const today = store.clinicDate(now);
  const times = doseTimes(rx.dose);
  const started = Date.parse(rx.createdAt);
  // On the first day, slots that ended before the prescription was written are left out.
  const todaySlots = times.filter((slot) => dayNumber > 1 || store.slotTime(today, slot) + 4 * HOUR >= started);
  return {
    prescriptionId: rx.id,
    medicine: rx.medicine,
    dose: rx.dose,
    days: rx.days,
    dayNumber,
    times,
    today: todaySlots.map((slot) => ({ slot, status: slotStatus(rx.id, today, slot, now), at: new Date(store.slotTime(today, slot)).toISOString() })),
  };
}

const activePrescriptions = (patientId, now) => store.prescriptionsForPatient(patientId).filter((rx) => course(rx, now).active);

function nextCheckin(active) {
  let best = null;
  for (const rx of active) {
    const last = store.checkinsForPrescription(rx.id).at(-1)?.createdAt || rx.createdAt;
    const dueAt = Date.parse(last) + CHECKIN_EVERY_MS;
    if (!best || dueAt < best.dueAt) best = { prescriptionId: rx.id, dueAt };
  }
  return best && { prescriptionId: best.prescriptionId, dueAt: new Date(best.dueAt).toISOString() };
}

function currentRing(patientId) {
  const r = store.getDb().ringing?.[patientId];
  if (!r) return null;
  if (Date.now() - Date.parse(r.at) > RING_MS || !store.getPrescription(r.prescriptionId)) {
    delete store.getDb().ringing[patientId];
    store.save();
    return null;
  }
  return { checkinId: r.checkinId, prescriptionId: r.prescriptionId };
}

const patientLanguage = (p, visits) => visits[0]?.language || p.languages?.at(-1) || null;

function mePayload(p) {
  const now = Date.now();
  const visits = store.visitsForPatient(p.id); // newest first
  const language = patientLanguage(p, visits);
  const open = visits.find((v) => store.isRecent(v.createdAt));
  const active = activePrescriptions(p.id, now);
  return {
    patient: { id: p.id, name: p.name ?? null, nameNative: p.nameNative ?? null, phone: p.phone ?? null, language },
    openVisit: open
      ? {
          visitId: open.id,
          token: open.token ?? null,
          department: open.department,
          departmentLocal: departmentLocal(open.department, open.language),
          doctor: publicDoctor(store.getDoctor(open.doctorId), open.language),
          mode: open.mode ?? null,
          urgent: Boolean(open.urgent),
          createdAt: open.createdAt,
        }
      : null,
    medicines: active.map((rx) => medicine(rx, now)),
    prescriptions: store.prescriptionsForPatient(p.id).map((rx) => {
      const v = store.getVisit(rx.visitId);
      const c = course(rx, now);
      return {
        prescriptionId: rx.id,
        visitId: rx.visitId,
        medicine: rx.medicine,
        dose: rx.dose,
        days: rx.days,
        dayNumber: Math.min(Math.max(c.dayNumber, 1), rx.days),
        active: c.active,
        times: doseTimes(rx.dose),
        startedAt: rx.createdAt,
        doctorName: v?.doctorName ?? store.getDoctor(v?.doctorId)?.name ?? null,
        department: v?.department ?? null,
      };
    }),
    visits: visits.map((v) => ({
      visitId: v.id,
      date: v.createdAt,
      token: v.token ?? null,
      department: v.department,
      departmentLocal: departmentLocal(v.department, v.language),
      doctorName: v.doctorName ?? store.getDoctor(v.doctorId)?.name ?? null,
      reasonLine: reasonLine(v),
    })),
    nextCheckin: nextCheckin(active),
    ringing: currentRing(p.id),
  };
}

// ---------- sign-in ----------

// POST /api/patient/otp { phone } -> { demoCode }. The real product would send the code by SMS.
router.post('/patient/otp', (req, res) => {
  const phone = store.normalisePhone(req.body?.phone);
  if (!phone) return res.status(400).json({ error: 'bad_phone' });
  if (!store.findPatientByPhone(phone)) {
    store.upsertPatient({ phone });
    store.save();
  }
  res.json({ demoCode: auth.issueOtp(phone), expiresInSeconds: 300 });
});

// POST /api/patient/login { phone, code } -> { token, patient }
router.post('/patient/login', (req, res) => {
  const phone = store.normalisePhone(req.body?.phone);
  if (!phone) return res.status(400).json({ error: 'bad_phone' });
  const keys = [`ip:otp:${req.ip}`, `phone:${phone}`];
  const wait = auth.lockedFor(keys);
  if (wait) return auth.tooMany(res, wait);
  const patient = store.findPatientByPhone(phone);
  if (!patient || !auth.checkOtp(phone, req.body?.code)) {
    auth.recordFailure(keys);
    return res.status(401).json({ error: 'wrong_code' });
  }
  auth.clearFailures([keys[1]]);
  const visits = store.visitsForPatient(patient.id);
  res.json({
    token: auth.issueToken('patient', patient.id),
    patient: { id: patient.id, name: patient.name ?? null, nameNative: patient.nameNative ?? null, phone: patient.phone, language: patientLanguage(patient, visits) },
  });
});

// POST /api/patient/logout (extra)
router.post('/patient/logout', (req, res) => {
  auth.revokeToken(auth.bearer(req));
  res.json({ ok: true });
});

// ---------- the patient's own data ----------

router.get('/me', auth.requirePatient, (req, res) => res.json(mePayload(req.patient)));

// POST /api/me/dose { prescriptionId, slot, status } -> { ok, prescriptionId, date, slot, status, medicine }
router.post('/me/dose', auth.requirePatient, (req, res) => {
  const { prescriptionId, slot, status } = req.body || {};
  const rx = store.getPrescription(prescriptionId);
  if (!rx || rx.patientId !== req.patient.id) return res.status(404).json({ error: 'prescription_not_found' });
  if (!['taken', 'missed'].includes(status)) return res.status(400).json({ error: 'bad_status' });
  if (!doseTimes(rx.dose).includes(slot)) return res.status(400).json({ error: 'bad_slot', slots: doseTimes(rx.dose) });
  const now = Date.now();
  if (!course(rx, now).active) return res.status(400).json({ error: 'prescription_not_active' });
  const date = store.clinicDate(now);
  const db = store.getDb();
  db.doses ??= {};
  db.doses[rx.id] ??= {};
  db.doses[rx.id][date] ??= {};
  db.doses[rx.id][date][slot] = status;
  store.save();
  res.json({ ok: true, prescriptionId: rx.id, date, slot, status, medicine: medicine(rx, now) });
});

// POST /api/demo/ring { phone, prescriptionId? } (public demo control; also the doctor's "Run check-in now"):
// the patient's /me shows an incoming check-in call for 10 minutes. Without prescriptionId, the newest
// active prescription is used.
router.post('/demo/ring', (req, res) => {
  const phone = store.normalisePhone(req.body?.phone);
  if (!phone) return res.status(400).json({ error: 'bad_phone' });
  const patient = store.findPatientByPhone(phone);
  if (!patient) return res.status(404).json({ error: 'patient_not_found' });
  const wanted = req.body?.prescriptionId;
  const rx = wanted ? store.getPrescription(wanted) : activePrescriptions(patient.id, Date.now())[0];
  if (!rx || rx.patientId !== patient.id) return res.status(404).json({ error: 'prescription_not_found' });
  const db = store.getDb();
  db.ringing ??= {};
  db.ringing[patient.id] = { checkinId: store.newId('ring'), prescriptionId: rx.id, at: new Date().toISOString() };
  store.save();
  res.json({ ok: true, ringing: currentRing(patient.id) });
});

// POST /api/me/ring/later (extra): the patient tapped "Later"; the incoming call goes away.
router.post('/me/ring/later', auth.requirePatient, (req, res) => {
  if (store.getDb().ringing?.[req.patient.id]) {
    delete store.getDb().ringing[req.patient.id];
    store.save();
  }
  res.json({ ok: true, ringing: null });
});

// POST /api/me/checkin/answer { prescriptionId } -> same as /api/checkin/start; clears the ringing call.
// 503 key_not_set without the key (the ring stays until it expires or "Later").
function ownRingPrescription(req, res, next) {
  const rx = store.getPrescription(req.body?.prescriptionId || currentRing(req.patient.id)?.prescriptionId);
  if (!rx || rx.patientId !== req.patient.id) return res.status(404).json({ error: 'prescription_not_found' });
  req.prescription = rx;
  next();
}
router.post('/me/checkin/answer', auth.requirePatient, ownRingPrescription, requireKey, wrap(async (req, res) => {
  const rx = req.prescription;
  if (store.getDb().ringing?.[req.patient.id]) {
    delete store.getDb().ringing[req.patient.id];
    store.save();
  }
  res.json(await startCheckin(rx));
}));

export default router;
