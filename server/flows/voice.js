// Routes that put the voice backend (voice-agent/, through server/voice.js) behind the app's own sign-in.
// Every one answers sensibly when the voice backend is off (AI=off, VOICE=off): `on: false`, or the old fallback.
//
//   GET  /api/features                          → { voice, nearby, voiceNearby }
//   POST /api/voice/intake {lines, language}    → { intake, mode }   the Talk screen's connection dropped: the card
//                                                 is made from what was said (and from the record, if it got written)
//   GET  /api/doctor/consults/:id/case[?lang=]  → { on, case }       the brief in the doctor's language, what Aarogya
//                                                 did not cover, the patient's record from memory, what is open
//   GET  /api/doctor/consults/:id/brief-audio[?speed=1.25&lang=&t=<token>] → audio/wav
//   PUT  /api/doctor/brief-language {language}  → { briefLanguage }
//   GET  /api/today                             → { on, items, history, day }   nudges worked out from memory
//   POST /api/nudges/:sentId/outcome {outcome}  → done | later | not_today, written back into memory
//   POST /api/nudges/:sentId/answer {key, outcome}  the same from a notification button (no sign-in; one-time key)
//   GET  /api/memory                            → { on, record, open, upcoming, counts }   "what Aarogya knows"
//   GET  /api/nearby?kind=…                     → the nearby plugin (only when NEARBY=on)
//
// Also here: the nudge ticker (once a minute, real clock), and reading a prescription photo when a report is added.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { voiceOn, mods, ensureVoiceUser, voiceUserId, patientIdOf, voiceHome, waitForFiling, touchBackup, oneAtATime, memoryReminders as medPlans } from '../voice.js';
import { caseFor, briefAudioFor, briefLanguage, sayFor, inLanguage, patientSummaryText, prewarm } from '../voice-clinic.js';
import { languageName } from '../voice.js';
import { intakeFrom, withRecord, noProblem } from '../voice-live.js';

const nearbyOn = () => (process.env.NEARBY || 'off').toLowerCase() === 'on';
const voiceNearbyOn = () => (process.env.VOICE_PLUGINS || '').split(',').map((s) => s.trim()).includes('nearby');

let ctxRef = null;

/**
 * A spoken brief or summary to a phone: with its length and byte ranges (206), as phone browsers ask for audio
 * in pieces. A plain stream with neither made Safari and Chrome on phones ask again and again and never play.
 */
function sendAudio(res, file) {
  res.sendFile(path.resolve(file), { headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'private, max-age=600' }, acceptRanges: true });
}

// ---------------------------------------------------------------- nudges
const nudgeMeta = (db) => { if (!db.nudges) db.nudges = {}; return db.nudges; };
const OUTCOMES = ['done', 'later', 'not_today'];
const LATER_MS = 45 * 60000;

async function tickPatient(vid, now) {
  const { store, push, emit } = ctxRef;
  const patientId = patientIdOf(vid);
  const patient = store.getPatient(patientId);
  if (!patient) return;
  const { memory, nudges } = await mods();
  nudges.sweepUnanswered(vid, now);
  const chart = memory.buildChart(vid, undefined, now);
  const plans = nudges.nudgePlans(chart, now);
  if (plans.some((p) => p.type === 'medicines')) medPlans.add(patientId); else medPlans.delete(patientId);
  const meta = nudgeMeta(store.db);
  const due = nudges.dueNudges(chart, nudges.readEvents(vid), now);
  for (const d of due.send) {
    const w = await nudges.writeNudge(chart, d, now); // one small model call; falls back to a plain line by itself
    const sent = nudges.markSent(vid, d, w, now);
    meta[sent.id] = { patientId, key: crypto.randomBytes(9).toString('base64url'), chips: w.chips, type: d.plan.type, at: sent.at };
    store.save();
    emit([patientId], { type: 'nudge.sent', data: { id: sent.id } });
    push.sendPush(patientId, {
      title: w.message, body: (w.lines || []).join('\n'), url: `/today?n=${sent.id}`, tag: `nudge-${sent.id}`, kind: 'nudge',
      nudge: { id: sent.id, key: meta[sent.id].key }, actions: w.chips.slice(0, 2).map((title, i) => ({ action: OUTCOMES[i], title })),
    });
  }
  // "Later": said once more, 45 minutes on. The engine itself records the answer but does not come back.
  for (const [id, m] of Object.entries(meta)) {
    if (m.patientId !== patientId || !m.laterAt || m.again || now - new Date(m.laterAt) < LATER_MS) continue;
    m.again = true;
    store.save();
    const ev = nudges.readEvents(vid).find((e) => e.id === id);
    if (ev) push.sendPush(patientId, { title: ev.message, body: (ev.lines || []).join('\n'), url: `/today?n=${id}`, tag: `nudge-${id}`, kind: 'nudge', nudge: { id, key: m.key }, actions: (m.chips || []).slice(0, 1).map((title) => ({ action: 'done', title })) });
  }
  if (due.send.length) touchBackup();
}

async function tick() {
  if (!voiceOn()) return;
  const dir = path.join(voiceHome(), 'memory');
  if (!fs.existsSync(dir)) return;
  const now = new Date();
  for (const vid of fs.readdirSync(dir).filter((d) => d.startsWith('app_'))) {
    await oneAtATime(`nudge:${vid}`, () => tickPatient(vid, now)).catch((e) => console.error('[nudges]', vid, e.message));
  }
}

let ticker = null;
function startNudges() {
  if (ticker) return;
  ticker = setInterval(() => { tick().catch((e) => console.error('[nudges]', e.message)); }, 60000);
  ticker.unref?.();
  setTimeout(() => { tick().catch(() => {}); }, 5000).unref?.();
}

async function todayFor(patient) {
  const { store } = ctxRef;
  const vid = voiceUserId(patient);
  await ensureVoiceUser(patient);
  const { memory, nudges, time } = await mods();
  const now = new Date();
  const chart = memory.buildChart(vid, undefined, now);
  const events = nudges.readEvents(vid);
  const today = time.istDateKey(now);
  const p = time.istParts(now);
  const nowMin = p.hour * 60 + p.minute;
  const outcome = new Map(events.filter((e) => e.kind === 'nudge_outcome').map((e) => [e.sent_id, e.outcome]));
  const meta = nudgeMeta(store.db);
  const label = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  const items = nudges.nudgePlans(chart, now)
    .filter((pl) => pl.type !== 'one_off' || pl.on === today)
    .filter((pl) => !(pl.setting?.decision === 'stop' && pl.type !== 'medicines'))
    .sort((a, b) => a.clock.localeCompare(b.clock))
    .map((pl) => {
      const sent = events.filter((e) => e.kind === 'nudge_sent' && e.plan_id === pl.id && e.slot_date === today).slice(-1)[0] || null;
      const [h, m] = pl.clock.split(':').map(Number);
      const ans = sent ? outcome.get(sent.id) || 'waiting' : null;
      const fallback = pl.type === 'habit' ? ['Done', 'Later', 'Not today'] : ['Done', 'Later'];
      return {
        planId: pl.id, type: pl.type, title: pl.title, clock: pl.clock, time: label(pl.clock), source: pl.source,
        lines: (pl.items || []).map((i) => `${i.line}${i.day ? ` · ${i.day}` : ''}`),
        sentId: sent?.id || null, message: sent?.message || '', chips: sent ? meta[sent.id]?.chips || fallback : [],
        state: !sent ? (h * 60 + m > nowMin ? 'coming' : 'not_sent') : ans === 'ignored' ? 'waiting' : ans, // done | later | not_today | waiting | coming | not_sent
      };
    });
  const history = events.filter((e) => e.kind === 'nudge_sent' && e.slot_date !== today).slice(-12).reverse()
    .map((e) => ({ at: e.at, title: e.title, message: e.message, outcome: outcome.get(e.id) || 'waiting' }));
  return { on: true, items, history, doses: events.filter((e) => e.kind === 'dose' && e.date === today).length };
}

async function answer(vid, sentId, outcome) {
  const { store, emit } = ctxRef;
  if (!OUTCOMES.includes(outcome)) throw new ctxRef.HttpError(400, 'outcome is done, later or not_today');
  const { nudges } = await mods();
  const sent = nudges.readEvents(vid).find((e) => e.kind === 'nudge_sent' && e.id === sentId);
  if (!sent) throw new ctxRef.HttpError(404, 'no such nudge');
  nudges.recordOutcome(vid, sent, outcome);
  const m = nudgeMeta(store.db)[sentId];
  if (m) { m.laterAt = outcome === 'later' ? new Date().toISOString() : null; if (outcome !== 'later') m.again = true; store.save(); }
  emit([patientIdOf(vid)], { type: 'nudge.sent', data: { id: sentId, outcome } });
  touchBackup();
}

// ---------------------------------------------------------------- a report that is a prescription
/** After a report photo is saved: read it as a prescription in the background and say what was found on the report. */
export function readReport({ patient, report, buffer, mime, consult }) {
  if (!voiceOn() || !buffer?.length || !/^image\/|pdf$/.test(mime || '')) return;
  const { store, emit, emitConsult } = ctxRef;
  const tell = () => { store.save(); if (consult) emitConsult(consult, 'report.added', { reportId: report.id, read: true }); else emit([patient.id], { type: 'report.added', data: { reportId: report.id, read: true } }); };
  report.read = { state: 'reading' };
  (async () => {
    try {
      await ensureVoiceUser(patient);
      const { prescription } = await mods();
      const r = await prescription.readPrescription(voiceUserId(patient), { buffer, mimeType: mime });
      if (r.not_a_prescription) report.read = { state: 'not_prescription' };
      else {
        const meds = r.record.prescription.medicines;
        report.read = {
          state: 'prescription', recordId: r.record.record_id, doctor: r.record.doctor || '', dated: r.record.date_on_it || '',
          medicines: meds.map((m) => ({ name: [m.name, m.strength].filter(Boolean).join(' '), when: m.when || '', days: m.for_how_long || '', clear: m.heard_clearly !== false && !m.doubt })),
          couldNotRead: r.record.prescription.could_not_read || [], remembered: r.filed.length,
        };
        if (!report.named) report.name = `Prescription${r.record.doctor ? ` · ${r.record.doctor}` : ''}`;
      }
      touchBackup();
    } catch (e) {
      console.error('[voice] report reading failed:', e.message);
      report.read = { state: 'failed' };
    }
    tell();
  })();
}

// ---------------------------------------------------------------- routes
export default function voiceRoutes(r, ctx) {
  const { auth, wrap, HttpError, store } = ctx;
  ctxRef = ctx;
  startNudges();

  r.get('/features', (req, res) => res.json({ voice: voiceOn(), nearby: nearbyOn(), voiceNearby: voiceOn() && voiceNearbyOn(), doctorPick: !!ctx.config.openDoctors, desk: !!ctx.config.desk, standIn: !!ctx.config.autoDoctor }));

  r.post('/voice/intake', auth('patient'), wrap(async (req, res) => {
    const p = store.getPatient(req.userId);
    const lines = (Array.isArray(req.body.lines) ? req.body.lines : []).slice(0, 400)
      .map((l) => ({ who: l.who === 'patient' ? 'patient' : 'nurse', text: String(l.text || '').slice(0, 2000) })).filter((l) => l.text);
    // Nothing said by the person: there is nothing for a doctor. Back to Home, no consultation.
    if (!lines.some((l) => l.who === 'patient')) return res.json({ intake: { noDoctor: true, said: '' }, mode: 'call' });
    const card = await intakeFrom(lines, null, req.body.language || p.language, p);
    let rec = null;
    const sessionId = String(req.body.sessionId || '');
    // Only this talk's own write-up (by its session id). Never one from an earlier talk: a talk that never reached
    // the server has no write-up.
    if (voiceOn() && sessionId) {
      // The dropped conversation still ended on the server and its record is being written: use it if it arrives.
      try {
        const vid = voiceUserId(p);
        await waitForFiling(vid, 20000);
        const { records } = await mods();
        rec = records.listRecords(vid).find((x) => ['aarogya_consultation', 'conversation'].includes(x.kind) && x.session_id === sessionId) || null;
      } catch { /* the card alone */ }
    }
    const intake = withRecord(card, rec);
    // No write-up to say whether a doctor is needed: the card decides. No health problem described → Home.
    if (!rec && noProblem(intake)) intake.noDoctor = true;
    res.json({ intake, mode: 'call' });
  }));

  // ---- the doctor, before the consultation
  const consultOf = (req) => {
    const c = store.getConsult(req.params.id);
    if (!c) throw new HttpError(404, 'consultation not found');
    if (c.doctorId !== req.userId) throw new HttpError(403, 'not your patient');
    return c;
  };

  r.get('/doctor/consults/:id/case', auth('doctor'), wrap(async (req, res) => {
    const c = consultOf(req);
    const d = store.getDoctor(req.userId);
    const lang = briefLanguage(d, req.query.lang ? String(req.query.lang) : '');
    const kase = c.fixture ? null : await caseFor(c, d, lang);
    // The brief the doctor reads and hears: the paragraph from the patient's talk, in the doctor's language. Always.
    const english = kase?.consultation?.brief || c.intake?.briefText || '';
    let shown = kase?.consultation?.brief_in_language || english;
    if (voiceOn() && !c.fixture && !kase?.consultation && english) { try { shown = await inLanguage(c, english, lang, 'a doctor'); } catch { /* English */ } }
    res.json({ on: !!kase, language: lang, case: kase, brief: english ? { english, text: shown } : null });
  }));

  r.get('/doctor/consults/:id/brief-audio', auth('doctor'), wrap(async (req, res) => {
    const c = consultOf(req);
    const d = store.getDoctor(req.userId);
    let out = null;
    try { out = c.fixture ? null : await briefAudioFor(c, d, { lang: req.query.lang ? String(req.query.lang) : '', speed: Number(req.query.speed) || 1 }); }
    catch (e) { console.error('[voice] brief audio:', e.message); }
    if (!out?.file || !fs.existsSync(out.file)) throw new HttpError(404, 'no spoken brief for this patient yet');
    sendAudio(res, out.file);
  }));

  // What the PATIENT hears: their own summary ("this is what I will tell the doctor"), or the doctor's result,
  // in Aarogya's voice and in the patient's language.
  r.get('/consults/:id/summary-audio', auth('patient'), wrap(async (req, res) => {
    const c = store.getConsult(req.params.id);
    if (!c || c.patientId !== req.userId) throw new HttpError(404, 'consultation not found');
    const p = store.getPatient(req.userId);
    const text = patientSummaryText(c, req.query.what === 'result' ? 'result' : 'summary');
    let out = null;
    try { out = c.fixture ? null : await sayFor(c, { text, language: languageName(req.query.lang || p.language), listener: 'a patient' }); }
    catch (e) { console.error('[voice] summary audio:', e.message); }
    if (!out?.file || !fs.existsSync(out.file)) throw new HttpError(404, 'nothing to play yet');
    sendAudio(res, out.file);
  }));

  r.put('/doctor/brief-language', auth('doctor'), (req, res) => {
    const d = store.getDoctor(req.userId);
    const language = String(req.body.language || 'English').replace(/[^A-Za-z ]/g, '').slice(0, 30) || 'English';
    d.briefLanguage = language;
    store.save();
    // Their waiting patients' briefs are made ready in the new language straight away.
    for (const c of store.db.consults) if (c.doctorId === d.id && ['requested', 'suggested', 'missed', 'pending', 'booked', 'checked_in', 'turn'].includes(c.status)) prewarm(c);
    res.json({ briefLanguage: language });
  });

  // ---- the patient: today, and what Aarogya knows
  r.get('/today', auth('patient'), wrap(async (req, res) => {
    if (!voiceOn()) return res.json({ on: false, items: [], history: [] });
    try { res.json(await todayFor(store.getPatient(req.userId))); }
    catch (e) { console.error('[nudges] today:', e.message); res.json({ on: false, items: [], history: [] }); }
  }));

  r.post('/nudges/:sentId/outcome', auth('patient'), wrap(async (req, res) => {
    if (!voiceOn()) throw new HttpError(409, 'reminders from memory are off');
    await answer(voiceUserId(req.userId), req.params.sentId, String(req.body.outcome || ''));
    res.json(await todayFor(store.getPatient(req.userId)));
  }));

  // From a notification's buttons: the service worker has no sign-in, so the push carried a one-time key.
  r.post('/nudges/:sentId/answer', wrap(async (req, res) => {
    const m = nudgeMeta(store.db)[req.params.sentId];
    if (!voiceOn() || !m || !req.body.key || req.body.key !== m.key) throw new HttpError(404, 'not found');
    await answer(voiceUserId(m.patientId), req.params.sentId, String(req.body.outcome || ''));
    res.json({ ok: true });
  }));

  r.get('/memory', auth('patient'), wrap(async (req, res) => {
    if (!voiceOn()) return res.json({ on: false });
    try {
      const p = store.getPatient(req.userId);
      const vid = voiceUserId(p);
      await ensureVoiceUser(p);
      const { memory, views } = await mods();
      const all = memory.readStatements(vid);
      if (!all.length) memory.importProfile(JSON.parse(fs.readFileSync(path.join(voiceHome(), 'users', `${vid}.json`), 'utf8')));
      const chart = memory.buildChart(vid);
      res.json({
        on: true, record: views.travellingRecord(chart), open: views.openList(chart).map((o) => o.text), upcoming: views.upcomingLine(chart),
        counts: { facts: memory.readStatements(vid).filter((s) => s.kind !== 'signature').length, corrected: chart.corrected.length },
      });
    } catch (e) { console.error('[voice] memory view:', e.message); res.json({ on: false }); }
  }));

  // ---- nearby places (a plugin; off unless NEARBY=on)
  const asked = new Map(); // patient id -> times of recent searches
  r.get('/nearby', auth('patient'), wrap(async (req, res) => {
    if (!nearbyOn() || !ctx.config.ai) throw new HttpError(404, 'nearby places are switched off');
    const mine = (asked.get(req.userId) || []).filter((t) => Date.now() - t < 3600e3);
    if (mine.length >= 30) throw new HttpError(429, 'Too many searches. Try again in a while.');
    asked.set(req.userId, [...mine, Date.now()]);
    const { plugins } = await mods();
    const handled = await plugins.pluginRoute(req, res, new URL(req.originalUrl, 'http://x'));
    if (!handled) throw new HttpError(404, 'nearby places are not available on this server');
    touchBackup();
  }));
}
