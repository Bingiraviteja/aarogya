import express from 'express';
import { chatJSON } from '../llm.js';
import { createSession, getSession } from '../sessions.js';
import * as store from '../store.js';
import { CHECKIN_SYSTEM, CHECKIN_SCHEMA, checkinContext } from '../prompts/checkin.js';
import { patientMessage } from '../prompts/conversation.js';
import { requireKey, wrap, isLangCode, apology, scriptProblem, correctLanguageLabel } from './common.js';
import * as auth from '../auth.js';

const router = express.Router();

function isValid(o) {
  if (!o || typeof o.reply !== 'string' || !o.reply.trim()) return '"reply" was empty';
  if (typeof o.done !== 'boolean') return '"done" must be true or false';
  o.language = correctLanguageLabel(o.reply, o.language, null);
  return scriptProblem({ reply: o.reply }, o.language) || true;
}

async function ask(s, label) {
  const { data } = await chatJSON({
    messages: [{ role: 'system', content: CHECKIN_SYSTEM }, ...s.messages],
    schema: CHECKIN_SCHEMA,
    schemaName: 'checkin_turn',
    label,
    maxTokens: 600,
    temperature: 0.5,
    isValid,
  });
  s.language = isLangCode(data.language) ? data.language : s.language;
  s.messages.push({ role: 'assistant', content: JSON.stringify({ reply: data.reply, language: s.language }) });
  s.transcript.push({ role: 'assistant', text: data.reply, language: s.language, at: new Date().toISOString() });
  return data;
}

// Starts a voice check-in for a prescription: the AI opens the call in the patient's language.
// Resolves to { sessionId, reply, language } (plus aiError: true when the model failed and the reply is an
// apology). Needs the language model: callers run common.requireKey first (503 key_not_set).
export async function startCheckin(rx) {
  const visit = store.getVisit(rx.visitId);
  const patient = store.getPatient(rx.patientId);
  const previous = store.checkinsForPrescription(rx.id);

  const s = createSession('checkin', {
    prescriptionId: rx.id,
    visitId: rx.visitId,
    patientId: rx.patientId,
    language: visit?.language || 'en-IN',
    transcript: [],
    logId: null,
    alerted: new Set(),
    failures: 0,
  });
  s.messages.push({ role: 'system', content: checkinContext({ patient, visit: visit || { language: s.language, department: 'General Medicine' }, prescription: rx, previous }) });
  s.messages.push({ role: 'user', content: '(The call has just connected.)' });

  try {
    const out = await ask(s, 'checkin:start');
    return { sessionId: s.id, reply: out.reply, language: s.language };
  } catch {
    return { sessionId: s.id, reply: apology(s.language), language: s.language, aiError: true };
  }
}

// POST /api/checkin/start { prescriptionId } -> { sessionId, reply, language }
// Allowed for the doctor whose visit the prescription belongs to, or the patient it was prescribed to.
// 401 without either token; 404 for a prescription that is not theirs.
function ownPrescription(req, res, next) {
  const doctor = auth.optionalDoctor(req);
  const patient = doctor ? null : auth.optionalPatient(req);
  if (!doctor && !patient) return res.status(401).json({ error: 'unauthorized' });
  const rx = store.getPrescription(req.body?.prescriptionId);
  const owns = rx && (doctor ? store.getVisit(rx.visitId)?.doctorId === doctor.id : rx.patientId === patient.id);
  if (!owns) return res.status(404).json({ error: 'prescription_not_found' });
  req.prescription = rx;
  next();
}
router.post('/checkin/start', ownPrescription, requireKey, wrap(async (req, res) => {
  res.json(await startCheckin(req.prescription));
}));

function raiseAlert(s, type, detail) {
  if (s.alerted.has(type)) return null;
  s.alerted.add(type);
  const alert = store.insert('alerts', {
    id: store.newId('al'),
    visitId: s.visitId,
    patientId: s.patientId,
    prescriptionId: s.prescriptionId,
    type,
    detail,
    resolved: false,
    createdAt: new Date().toISOString(),
  });
  console.log(`[alert] ${type} raised for visit ${s.visitId}`);
  return alert;
}

const SEVERITY = { none: 0, taken: 1, missed: 2, side_effect: 3, worse: 4 };
const wasMissed = (c) => c && (c.missedDoses === true || c.status === 'missed');

// Folds one turn's findings into the call's log entry and returns it. The status is always the most
// serious finding heard so far (worse > side_effect > missed > taken): a recorded side effect makes it at
// least "side_effect", feeling worse makes it "worse", a missed dose at least "missed". So a call that
// raises a side-effect or feeling-worse alert never reports "taken".
export function mergeCheckinFindings(log, out) {
  const raise = (status) => {
    if (SEVERITY[status] > SEVERITY[log.status ?? 'none']) log.status = status;
  };
  // Findings only escalate within one call: the model sometimes "forgets" an earlier missed dose
  // when it moves on to the next question, so keep the most serious status heard so far.
  if (out.status in SEVERITY && out.status !== 'none') raise(out.status);
  if (out.missed_doses === true || (out.missed_doses === false && log.missedDoses == null)) log.missedDoses = out.missed_doses;
  if (out.feeling) log.feeling = log.feeling === 'worse' ? 'worse' : out.feeling;
  if (out.side_effect) log.sideEffect = out.side_effect;
  if (out.detail) log.detail = out.detail;
  if (log.missedDoses === true) raise('missed');
  if (log.sideEffect) raise('side_effect');
  if (log.feeling === 'worse') raise('worse');
  return log;
}

// One log entry per check-in call, updated as the call learns more; alerts follow SPEC rules:
// two missed check-ins in a row, or any "worse". Side effects also raise an alert (type exists in SPEC).
function logAndAlert(s, out) {
  if (!out.status && out.missed_doses == null && !out.feeling && !out.side_effect) return [];
  let log = s.logId && store.getDb().checkins.find((c) => c.id === s.logId);
  if (!log) {
    log = store.insert('checkins', {
      id: store.newId('ci'),
      prescriptionId: s.prescriptionId,
      visitId: s.visitId,
      patientId: s.patientId,
      status: null,
      missedDoses: null,
      feeling: null,
      sideEffect: null,
      detail: null,
      transcript: [],
      createdAt: new Date().toISOString(),
    });
    s.logId = log.id;
  }
  mergeCheckinFindings(log, out);
  log.transcript = s.transcript;
  store.save();

  const raised = [];
  const detail = log.detail || '';
  if (log.status === 'worse' || log.feeling === 'worse') raised.push(raiseAlert(s, 'feeling_worse', detail || 'Patient reports feeling worse.'));
  if (log.status === 'side_effect' || log.sideEffect) raised.push(raiseAlert(s, 'side_effect', detail || `Possible side effect: ${log.sideEffect}`));
  if (wasMissed(log)) {
    const history = store.checkinsForPrescription(s.prescriptionId).filter((c) => c.id !== log.id);
    if (wasMissed(history[history.length - 1])) raised.push(raiseAlert(s, 'missed_doses', detail || 'Missed doses on two check-ins in a row.'));
  }
  return raised.filter(Boolean);
}

// POST /api/checkin/turn { sessionId, text, language, event? } -> { reply, language, status, done }
router.post('/checkin/turn', requireKey, wrap(async (req, res) => {
  const { sessionId, text = '', language = null, confidence = null } = req.body || {};
  let { event = null } = req.body || {};
  const s = getSession(sessionId, 'checkin');
  if (!s) return res.status(404).json({ error: 'session_not_found' });
  // With a patient token, only that patient's own check-in calls.
  const patient = auth.optionalPatient(req);
  if (patient && s.patientId !== patient.id) return res.status(404).json({ error: 'session_not_found' });

  const said = typeof text === 'string' ? text.trim() : '';
  if (!said) event = event === 'unclear' ? 'unclear' : 'silence';
  else event = null;
  s.failures = event ? s.failures + 1 : 0;
  const heard = isLangCode(language) ? language : null;
  s.messages.push({ role: 'user', content: patientMessage({ text: said, language: heard, confidence, event }) });
  if (said) s.transcript.push({ role: 'patient', text: said, language: heard, at: new Date().toISOString() });

  let out;
  try {
    out = await ask(s, 'checkin:turn');
  } catch {
    return res.json({ reply: apology(s.language), language: s.language, status: null, done: false, fallback: s.failures >= 2, aiError: true });
  }
  const alerts = logAndAlert(s, out);
  const log = s.logId && store.getDb().checkins.find((c) => c.id === s.logId);
  res.json({
    reply: out.reply,
    language: s.language,
    status: log?.status ?? out.status ?? null,
    done: Boolean(out.done),
    fallback: s.failures >= 2,
    alerts: alerts.map((a) => ({ id: a.id, type: a.type })),
  });
}));

export default router;
