import crypto from 'node:crypto';
import express from 'express';
import * as store from '../store.js';
import { languageName } from '../prompts/conversation.js';
import { publicDoctor } from './conversation.js';
import { departmentLocal, DEPARTMENT_NAMES } from '../prompts/departments.js';
import * as auth from '../auth.js';
import { isLangCode, wrap } from './common.js';

const router = express.Router();
const { requireDoctor } = auth;

// `name` is Latin script; `nameNative` is the name as said, when different. `displayName` is always
// set, so a patient who never gave a name (often an emergency) still has a readable queue label.
const patientSummary = (p, language) =>
  p
    ? {
        id: p.id,
        name: p.name ?? null,
        nameNative: p.nameNative ?? null,
        displayName: p.name || `Walk-in patient${language ? ` (${languageName(language)})` : ''}`,
        age: p.age ?? null,
        phone: p.phone ?? null,
      }
    : null;

const chiefComplaint = (v) => v.factsEn?.find((f) => f.kind === 'problem')?.text || v.record?.chief_complaint || null;

// One short English line for the doctor's list: "Burning upper stomach · 3 days" (problem · since, from
// factsEn), or just the problem when no duration was given. Null only if nothing is known.
const cap1 = (t) => (t && /^\p{Ll}/u.test(t) ? t[0].toUpperCase() + t.slice(1) : t);
const lower1 = (t) => (/^\p{Lu}\p{Ll}/u.test(t) ? t[0].toLowerCase() + t.slice(1) : t);
export function reasonLine(v) {
  const problem = chiefComplaint(v);
  if (!problem) return null;
  const since = v.factsEn?.find((f) => f.kind === 'since')?.text?.replace(/^(for|since)\s+(?=\S)/i, (m) => (/^since/i.test(m) ? m : ''));
  // "Itching for two weeks" already says how long: no "· past two weeks" after it.
  const words = (t) => String(t).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const filler = new Set(['since', 'for', 'past', 'last', 'the', 'about', 'around', 'ago', 'nearly', 'almost']);
  const sinceWords = since ? words(since).filter((w) => !filler.has(w)) : [];
  const inProblem = sinceWords.length && sinceWords.every((w) => words(problem).some((p) => p === w || p.startsWith(w) || w.startsWith(p)));
  return since && !inProblem ? `${cap1(problem)} · ${lower1(since)}` : cap1(problem);
}

const queueItem = (v) => ({
  visitId: v.id,
  token: v.token ?? null,
  patient: patientSummary(store.getPatient(v.patientId), v.language),
  department: v.department,
  departmentLocal: departmentLocal(v.department, v.language),
  language: v.language,
  mode: v.mode,
  secondOpinion: Boolean(v.secondOpinion),
  urgent: Boolean(v.urgent),
  urgentReason: v.urgentReason ?? null,
  chiefComplaint: chiefComplaint(v),
  reasonLine: reasonLine(v),
  createdAt: v.createdAt,
  briefPlayed: Boolean(v.briefPlayed),
  feedback: v.feedback ?? null,
});

const fullVisit = (v) => ({
  ...queueItem(v),
  id: v.id,
  doctor: publicDoctor(store.getDoctor(v.doctorId), v.language),
  reason: v.reason ?? null,
  reasonEn: v.reasonEn ?? null,
  facts: v.facts ?? [],
  factsEn: v.factsEn ?? [],
  quotes: v.quotes ?? [],
  brief: v.brief,
  briefLanguage: v.briefLanguage || 'en-IN',
  verification: v.verification ?? null,
  record: v.record ?? null,
  transcript: v.transcript ?? [],
  prescriptions: store.prescriptionsForVisit(v.id),
  checkins: store.checkinsForVisit(v.id),
});

// ---------- doctor accounts ----------

// The doctor as other people may see it: never the PIN hash.
export const doctorProfile = (d) =>
  d
    ? { id: d.id, name: d.name, nameLocal: d.nameLocal ?? {}, gender: d.gender ?? null, department: d.department, languages: d.languages ?? [], mode: d.mode, createdAt: d.createdAt ?? null }
    : null;

// GET /api/doctors (public): the sign-in list.
router.get('/doctors', (req, res) => {
  const list = [...store.doctors()].sort((a, b) => DEPARTMENT_NAMES.indexOf(a.department) - DEPARTMENT_NAMES.indexOf(b.department) || String(a.createdAt).localeCompare(String(b.createdAt)));
  res.json(list.map(doctorProfile));
});

// POST /api/doctor/signup { name, department, languages[], pin } -> { token, doctor }
router.post('/doctor/signup', wrap(async (req, res) => {
  const { name, department, languages, pin } = req.body || {};
  let clean = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  if (!clean || !/\p{L}/u.test(clean)) return res.status(400).json({ error: 'name_required' });
  if (!DEPARTMENT_NAMES.includes(department)) return res.status(400).json({ error: 'bad_department', departments: DEPARTMENT_NAMES });
  if (!auth.isPin(pin)) return res.status(400).json({ error: 'pin_must_be_4_digits' });
  if (!/^dr\.?\s/i.test(clean)) clean = `Dr. ${clean}`;
  else clean = clean.replace(/^dr\.?\s+/i, 'Dr. ');
  const langs = [...new Set((Array.isArray(languages) ? languages : []).filter(isLangCode))];
  const doctor = {
    id: `d_${crypto.randomBytes(5).toString('hex')}`,
    name: clean,
    gender: null,
    department,
    languages: langs.length ? langs : ['en-IN'],
    mode: 'in_clinic',
    nameLocal: {},
    createdAt: new Date().toISOString(),
    pin: await auth.hashPin(pin),
  };
  store.insert('doctors', doctor);
  console.log(`[auth] doctor signed up for ${department}`);
  res.json({ token: auth.issueToken('doctor', doctor.id), doctor: doctorProfile(doctor) });
}));

// POST /api/doctor/login { doctorId, pin } -> { token, doctor }. Also accepts { name, pin } (the typed name,
// with or without "Dr.") when it matches exactly one doctor.
const plainName = (n) => String(n || '').toLowerCase().replace(/^dr\.?\s+/, '').replace(/\s+/g, ' ').trim();
router.post('/doctor/login', wrap(async (req, res) => {
  const { doctorId, name, pin } = req.body || {};
  let doctor = typeof doctorId === 'string' ? store.getDoctor(doctorId) : null;
  if (!doctor && !doctorId && typeof name === 'string' && plainName(name)) {
    const matches = store.doctors().filter((d) => plainName(d.name) === plainName(name));
    if (matches.length === 1) doctor = matches[0];
  }
  const keys = [`ip:doctor:${req.ip}`, `doctor:${doctor?.id || doctorId || plainName(name)}`];
  const wait = auth.lockedFor(keys);
  if (wait) return auth.tooMany(res, wait);
  if (!doctor || !auth.isPin(pin) || !(await auth.verifyPin(pin, doctor.pin))) {
    auth.recordFailure(keys);
    return res.status(401).json({ error: 'wrong_doctor_or_pin' });
  }
  auth.clearFailures([keys[1]]);
  res.json({ token: auth.issueToken('doctor', doctor.id), doctor: doctorProfile(doctor) });
}));

// POST /api/doctor/logout: ends this token (also accepts a patient token; always ok).
router.post('/doctor/logout', (req, res) => {
  auth.revokeToken(auth.bearer(req));
  res.json({ ok: true });
});

// GET /api/doctor/me (extra): who am I, for a doctor screen reloaded with a saved token.
router.get('/doctor/me', requireDoctor, (req, res) => res.json({ doctor: doctorProfile(req.doctor) }));

// ---------- per-doctor scoping ----------
// A visit is this doctor's when it was routed to them. Anything else answers 404, as if it did not exist.
function myVisit(req, res) {
  const v = store.getVisit(req.params.id);
  if (!v || v.doctorId !== req.doctor.id) {
    res.status(404).json({ error: 'visit_not_found' });
    return null;
  }
  return v;
}

// GET /api/queue: this doctor's visits, urgent first, then newest
router.get('/queue', requireDoctor, (req, res) => {
  const visits = store.getDb().visits
    .filter((v) => v.doctorId === req.doctor.id)
    .sort((a, b) => Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)) || b.createdAt.localeCompare(a.createdAt));
  res.json(visits.map(queueItem));
});

// GET /api/urgent-count: urgent visits in the last 12 hours across the clinic, token + department only.
router.get('/urgent-count', requireDoctor, (req, res) => {
  const items = store.getDb().visits
    .filter((v) => v.urgent && store.isRecent(v.createdAt))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((v) => ({ token: v.token ?? null, department: v.department }));
  res.json({ count: items.length, items });
});

router.get('/visits/:id', requireDoctor, (req, res) => {
  const v = myVisit(req, res);
  if (v) res.json(fullVisit(v));
});

// A patient's history is open to a doctor only while the patient has a visit with that doctor; it then
// includes the patient's visits with other doctors, each labelled with that doctor's name (`mine` false).
router.get('/patients/:id', requireDoctor, (req, res) => {
  const p = store.getPatient(req.params.id);
  const all = p ? store.visitsForPatient(p.id) : [];
  if (!p || !all.some((v) => v.doctorId === req.doctor.id)) return res.status(404).json({ error: 'patient_not_found' });
  const visits = all.map((v) => ({
    visitId: v.id,
    mine: v.doctorId === req.doctor.id,
    doctorId: v.doctorId ?? null,
    token: v.token ?? null,
    createdAt: v.createdAt,
    department: v.department,
    departmentLocal: departmentLocal(v.department, v.language),
    doctorName: v.doctorName ?? store.getDoctor(v.doctorId)?.name ?? null,
    language: v.language,
    urgent: Boolean(v.urgent),
    urgentReason: v.urgentReason ?? null,
    secondOpinion: Boolean(v.secondOpinion),
    chiefComplaint: chiefComplaint(v),
    reasonLine: reasonLine(v),
    reason: v.reason ?? null,
    reasonEn: v.reasonEn ?? null,
    factsEn: v.factsEn ?? [],
    quotes: v.quotes ?? [],
    brief: v.brief,
    prescriptions: store.prescriptionsForVisit(v.id),
  }));
  res.json({ patient: { ...p, ...patientSummary(p, all[0]?.language) }, visits });
});

router.post('/visits/:id/played', requireDoctor, (req, res) => {
  const v = myVisit(req, res);
  if (!v) return;
  v.briefPlayed = true;
  store.save();
  res.json({ ok: true, visitId: v.id, briefPlayed: true });
});

router.post('/visits/:id/feedback', requireDoctor, (req, res) => {
  const v = myVisit(req, res);
  if (!v) return;
  const { accurate, note } = req.body || {};
  if (typeof accurate !== 'boolean') return res.status(400).json({ error: 'accurate_must_be_boolean' });
  v.feedback = { accurate, note: typeof note === 'string' && note.trim() ? note.trim().slice(0, 1000) : null, at: new Date().toISOString() };
  store.save();
  res.json({ ok: true, visitId: v.id, feedback: v.feedback });
});

router.post('/visits/:id/prescriptions', requireDoctor, (req, res) => {
  const v = myVisit(req, res);
  if (!v) return;
  const { medicine, dose, days } = req.body || {};
  const nDays = Number(days);
  if (!medicine || typeof medicine !== 'string' || !dose || typeof dose !== 'string' || !Number.isFinite(nDays) || nDays <= 0) {
    return res.status(400).json({ error: 'medicine_dose_days_required' });
  }
  const rx = store.insert('prescriptions', {
    id: store.newId('rx'),
    visitId: v.id,
    patientId: v.patientId,
    medicine: medicine.trim(),
    dose: dose.trim(),
    days: Math.round(nDays),
    createdAt: new Date().toISOString(),
  });
  res.json(rx);
});

// Not in SPEC: lets the doctor screen list prescriptions without walking every visit. Doctor-only (v3):
// only prescriptions on this doctor's visits.
router.get('/prescriptions', requireDoctor, (req, res) => {
  const list = store.getDb().prescriptions
    .filter((rx) => store.getVisit(rx.visitId)?.doctorId === req.doctor.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((rx) => {
      const v = store.getVisit(rx.visitId);
      return { ...rx, patient: patientSummary(store.getPatient(rx.patientId), v?.language), language: v?.language ?? null, department: v?.department ?? null };
    });
  res.json(list);
});

const myAlert = (req, a) => store.getVisit(a.visitId)?.doctorId === req.doctor.id;

router.get('/alerts', requireDoctor, (req, res) => {
  const list = store.getDb().alerts
    .filter((a) => myAlert(req, a))
    .sort((a, b) => Number(a.resolved) - Number(b.resolved) || b.createdAt.localeCompare(a.createdAt))
    .map((a) => {
      const language = store.getVisit(a.visitId)?.language ?? null;
      return { id: a.id, visitId: a.visitId, patient: patientSummary(store.getPatient(a.patientId), language), language, type: a.type, detail: a.detail, createdAt: a.createdAt, resolved: Boolean(a.resolved) };
    });
  res.json(list);
});

router.post('/alerts/:id/resolve', requireDoctor, (req, res) => {
  const a = store.getDb().alerts.find((x) => x.id === req.params.id);
  if (!a || !myAlert(req, a)) return res.status(404).json({ error: 'alert_not_found' });
  a.resolved = true;
  a.resolvedAt = new Date().toISOString();
  store.save();
  res.json({ ok: true, id: a.id, resolved: true });
});

// Not in SPEC: restores the seed data between demo runs. Public (kiosk demo); also signs everyone out
// and drops pending OTP codes.
router.post('/demo/reset', (req, res) => {
  store.resetStore();
  auth.clearAuth();
  res.json({ ok: true });
});

export default router;
