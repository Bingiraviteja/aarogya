// Live voice on the Talk screen. Bridges one browser WebSocket (/voice?token=…) to one VoiceSession from the voice
// backend (voice-agent/, reached through server/voice.js).
//
// Browser -> server: binary PCM16 16 kHz mic audio (already cleaned on the phone by mic-cleaner.js);
//   JSON {type:'end'} to finish · {type:'text', text} · {type:'location', lat, lng} · {type:'client_report', report}
// Server -> browser: binary PCM16 24 kHz audio; JSON
//   status {text}            "Remembering your last conversation…" while the last call's record is being filed
//   ready {session_id, language_code, wants_location}
//   caption {role, text, final, line} · interrupted · turn_complete
//   cut {keep_ms}            stop this stretch of speech after keep_ms (the "not medical advice" tail is removed)
//   emergency · booking · report · cancelled · nearby · nearby_details
//   intake {intake, mode}    the card for the next screens, when the conversation is over
//   error {message}
//
// The voice agent's own slot and booking tools are stand-ins with invented doctors. Here find_slots and book_visit
// answer with this app's real options (an online doctor who calls back, or a hospital visit picked on the next
// screen), so what Aarogya says matches what the app shows next. A callback is written into the conversation's
// record as a booking, so memory knows a doctor's call is coming.
import { WebSocketServer } from 'ws';
import { config } from './config.js';
import { db, save, emit, emitConsult, getPatient } from './store.js';
import { prewarm } from './voice-clinic.js';
import { gemini } from './ai.js';
import { SAMPLE_INTAKE, briefFor } from '../web/src/voice/scripts.js';
import { voiceOn, mods, ensureVoiceUser, voiceUserId, waitForFiling, setFiling } from './voice.js';
import { doctorFor } from './doctors.js';
import { departmentById } from '../voice-agent/server/kb.js';

/**
 * The department Aarogya worked out: from its last consult card, else from the background reader's latest answer
 * (the reader runs after every line; the card only when the agent asks for it, and a slow first card comes back
 * without one).
 */
function departmentOf(s) {
  const fromCard = s.tools.state.department;
  if (fromCard?.name) return fromCard;
  const last = [...(s.tools.state.readerLog || [])].reverse().find((r) => r.department_id && departmentById[r.department_id]);
  if (!last) return null;
  const d = departmentById[last.department_id];
  return { id: d.id, name: d.name, reason: '', see_today: false };
}


// Output transcription sometimes carries markers like "<no speech>" or "{pause}"; they are not words.
export const clean = (t) => String(t || '').replace(/<[^>]{0,40}>|\{[^}]{0,40}\}/g, '').replace(/\s{2,}/g, ' ').trim();

export const voiceAvailable = voiceOn;

// The app's real next step. Aarogya names only the kind of doctor; it never names a doctor or a time (the ones the
// voice code's own tools offer are invented). When the person wants to see a doctor, find_slots (or book_visit)
// ends the talk and the app opens the next screen: the best rated doctor of that kind near them, where they choose
// a call back or a visit in person.
function appTools(session, state) {
  const original = session.tools.run.bind(session.tools);
  session.tools.run = (name, args = {}) => {
    if (name === 'find_slots' || name === 'book_visit') {
      // The department it names here, when neither its card nor the reader gave one ("neurologist" → Neurology).
      if (!departmentOf(session)) {
        const id = String(args.department_id || '').toLowerCase().replace(/[^a-z]/g, '');
        const d = Object.values(departmentById).find((x) => { const k = x.id.replace(/_/g, ''); return id && (k === id || id.startsWith(k.slice(0, 6)) || k.startsWith(id.slice(0, 6))); });
        if (d) session.tools.state.department = { id: d.id, name: d.name, reason: '', see_today: false };
      }
      const dep = departmentOf(session)?.name || 'General Medicine';
      state.mode = 'call'; // the next screen offers both
      state.reason = args.reason || state.reason;
      state.goNext = true;
      session.emit('booking', { mode: 'next', department: dep });
      return {
        status: 'ok',
        message: `In their language, the way you have been speaking, say one short warm sentence: you are opening the best ${dep} doctors near them now, and on the next screen they can choose a call or a visit in person. Nothing more, no goodbye, no other tool. The screen opens by itself as you finish.`,
      };
    }
    const out = original(name, args);
    // Its own card says there is enough to go to a doctor: wrap up now, not after more questions.
    if (name === 'consult_card') Promise.resolve(out).then((r) => { if (/There is enough\./.test(r?.card || '')) wrapUp(session, state, 'card says enough'); }).catch(() => {});
    return out;
  };
}

// Keep the talk short, in code: the voice model often kept asking past the instructions. After MAX_QUESTIONS of
// Aarogya's questions (counted from the first one after the greeting), as soon as its card says there is enough, or
// as soon as the person asks for a doctor, a quiet note (never shown, never a turn of its own) tells it to wrap up
// on its next reply.
const MAX_QUESTIONS = Number(process.env.TALK_MAX_QUESTIONS || 3);
const WRAP_NOTE = '(A note from the app, not from the person. Do not read it out or mention it.) Stop asking questions now, apart from an urgent danger sign they have just raised. If you have not called consult_card in this conversation yet, call it once now for the kind of doctor; otherwise do not call it again. In your next reply: say back what you understood in two short sentences, tell them the kind of doctor and why in one line, and ask if they would like to see the best doctors for this. When they agree, call find_slots.';
function quietNote(s, text) {
  s.sendRaw({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: false } });
  s.log.events.push({ kind: 'app_note', at: new Date().toISOString(), text: text.slice(0, 120) });
}
function wrapUp(s, state, why) {
  if (state.wrapSent || state.goNext || s.closing) return;
  state.wrapSent = why;
  quietNote(s, WRAP_NOTE);
}

const INDIC = /[ऀ-෿]/;

/**
 * They spoke English (or Hindi) while Aarogya's voice is set to another language: switch the voice, at the end
 * of Aarogya's current turn, instead of waiting for the agent to decide (it often kept to the language it started
 * in, e.g. answering English in Telugu). A sentence in an Indian script is left to the agent; Latin text may be a
 * romanised Indian language, so a quick Flash check names it.
 */
async function followLanguage(s, text, state) {
  if (text.trim().split(/\s+/).length < 2) return;
  try {
    const out = await gemini({
      system: 'You read one thing a person said to a health assistant in India. Return JSON {language, wants_doctor}. language: the main language, one of English, Hindi, Other. Indian languages are often written in English letters ("naaku jwaram undi" is Telugu, "mujhe bukhar hai" is Hindi); English medical words inside an Indian-language sentence do not make it English. wants_doctor: true only if they ask to see, meet, be connected to or book a doctor, or say they are done answering and want the doctor now ("connect me to a doctor", "doctor ni chudali", "mujhe doctor se milna hai", "book it").',
      parts: [{ text }], temperature: 0, timeoutMs: 8000,
    });
    if (out?.wants_doctor === true && state) wrapUp(s, state, 'asked for a doctor');
    if (!s?.languageSwitch || ['en-IN', 'hi-IN'].includes(s.languageCode) || INDIC.test(text) || text.trim().split(/\s+/).length < 3) return;
    const code = out?.language === 'English' ? 'en-IN' : out?.language === 'Hindi' ? 'hi-IN' : null;
    if (!code || code === s.languageCode || s.closing) return;
    s.pendingLanguage = code;
    if (!s.reconnecting && s.lastTurnEndAt >= (s.lastUserLineAt || 0)) s.switchLanguage(); // Aarogya is not speaking now
  } catch { /* stay where we are */ }
}
/** The same words in English letters, the way people type Telugu or Hindi on WhatsApp. */
async function romanize(text) {
  try {
    const out = await gemini({
      system: 'Write the given Indian-language text in English letters (romanised), the way people type it on WhatsApp. Keep the same words and meaning; do not translate. English words stay as they are. Return JSON {text}.',
      parts: [{ text }],
      temperature: 0,
      timeoutMs: 8000,
    });
    return out?.text ? String(out.text) : null;
  } catch {
    return null;
  }
}

/**
 * From what was said: the paragraph brief the doctor hears (the same specification as the voice backend's own
 * record, prompt/record_aarogya.md "doctor_brief"), what Aarogya tells the patient it understood, and the short
 * facts. The backend's record, when it is a consultation, replaces the brief with its own (withRecord below);
 * this one makes sure a doctor never hears a row of form fields when that record is missing or was filed as
 * a plain conversation.
 * patient: { name, age, sex }. known: Aarogya's notes about them before this conversation (may be empty).
 */
export async function intakeFrom(transcript, reason, language, patient = {}, known = '') {
  const who = typeof patient === 'string' ? { name: patient } : patient || {};
  const lines = (transcript || []).filter((t) => t.text?.trim());
  const text = lines.map((t) => `${t.who === 'patient' ? 'patient' : 'Aarogya'}: ${t.text}`).join('\n');
  const base = { concern: reason || 'Not said', since: 'Not said', fever: 'Not said', also: 'Nothing else', bpSugar: 'None' };
  let fields = base;
  let brief = '';
  let forPatient = '';
  if (config.ai && lines.some((l) => l.who === 'patient')) {
    try {
      const out = await gemini({
        system: `You read a conversation between Aarogya (a health app's assistant) and a patient in India, and write three things in plain English. Use only what was said and the saved context given; never add or guess.

brief: what the doctor will hear before the consultation. Plain spoken English, at most 90 words, one paragraph, no headings or lists, written to be listened to. Order: who the patient is (age, sex, and the long-term conditions and regular medicines from the saved context that matter here), the problem in a line with the person's key phrase quoted, since when, what stands out from the history, what they have tried, what worries them. Facts only. If something important was not asked, say it was not covered. If they described no health problem at all, say that in one sentence.

forPatient: what Aarogya says back to the patient to check it understood, two or three short warm sentences that start with "You told me". No advice, no diagnosis.

Short facts: concern (the main problem, a few words), since (how long), fever (temperature if said, else "No fever" or "Not measured"), also (other symptoms in a few words, or "Nothing else"), bpSugar (BP, sugar or regular medicines, or "None").

healthProblem: true if they described a health problem, symptom or worry that a doctor should look at. False if they only asked something (a reminder, which medicine to take, a report), set a reminder, chatted, or said nothing about their health.

Return JSON {brief, forPatient, concern, since, fever, also, bpSugar, healthProblem}.`,
        parts: [{ text: `Patient: ${[who.name, who.age && `${who.age} years`, who.sex].filter(Boolean).join(', ') || 'name not known'}\n\nSaved context:\n${known || 'Nothing saved yet.'}\n\nConversation:\n${text}` }],
        temperature: 0,
        timeoutMs: 20000,
        thinkingLevel: 'LOW', // with the default long thinking this card took 6-20 s and sometimes timed out
      });
      if (out?.concern) fields = { ...base, concern: out.concern, since: out.since || base.since, fever: out.fever || base.fever, also: out.also || base.also, bpSugar: out.bpSugar || base.bpSugar };
      brief = String(out?.brief || '').trim();
      if (typeof out?.healthProblem === 'boolean') fields = { ...fields, healthProblem: out.healthProblem };
      forPatient = String(out?.forPatient || '').trim();
    } catch (e) {
      console.error('[voice] intake card failed:', e.message);
    }
  }
  return { ...fields, language, transcript: lines, briefText: brief || briefFor(fields, { name: who.name }), forPatient, briefAudioUrl: null, source: 'voice' };
}

/** The card says there is nothing for a doctor: they only asked something, set a reminder or chatted. */
// Only a clear "no" counts: if the card could not be written, the doctor page is shown as before.
export function noProblem(intake) {
  return intake?.healthProblem === false;
}

/** Put what the voice backend's own record says on top of the card: its brief is the one the doctor hears. */
export function withRecord(intake, rec) {
  if (!rec) return intake;
  // kind 'conversation': they asked something or just talked; there is nothing to take to a doctor.
  const out = { ...intake, voiceRecordId: rec.record_id, voiceKind: rec.kind, noDoctor: rec.kind !== 'aarogya_consultation' && !rec.booking, said: rec.summary || '' };
  const c = rec.consultation;
  if (rec.kind !== 'aarogya_consultation' || !c) return out;
  return {
    ...out,
    concern: c.main_concern_english || intake.concern,
    inTheirWords: c.main_concern_in_their_words || '',
    briefText: c.doctor_brief || intake.briefText,
    points: c.history_points || [], tried: c.already_tried || [], worry: c.their_worry || '', notCovered: c.not_covered || [],
    department: c.department?.name || '', departmentId: c.department?.id || '', departmentReason: c.department?.reason || '', urgency: c.urgency || '', sensitive: !!c.sensitive,
  };
}

/**
 * The consultation made from a quick intake (the screen moved on before the card was written): put the written card
 * on it once both exist. The consult is found by the talk's session id (it is made by the phone a moment after the
 * talk ends). Fields the patient or the app changed since (the doctor picked, a report) are left alone.
 */
async function fillLater(sessionId, full) {
  let c = null;
  for (let i = 0; i < 30 && !c; i++) {
    c = db.consults.find((x) => x.intake?.voiceSessionId === sessionId) || null;
    if (!c) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!c) return;
  const keep = { department: c.intake.department, departmentId: c.intake.departmentId, departmentReason: c.intake.departmentReason };
  c.intake = { ...c.intake, ...full, ...Object.fromEntries(Object.entries(keep).filter(([, v]) => v)), voiceSessionId: sessionId, writing: false };
  if (!c.intake.briefText) c.intake.briefText = briefFor(c.intake, { name: getPatient(c.patientId)?.name });
  save();
  emitConsult(c, 'consult.updated');
  emit([c.doctorId], { type: 'doctor.queue', consultId: c.id, data: { intake: true } });
  try { prewarm(c); } catch { /* the brief is made on first play instead */ }
}

export function attachVoice(server, { resolveToken, store }) {
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/voice') return;
    wss.handleUpgrade(req, socket, head, (ws) => connect(ws, url.searchParams).catch((e) => {
      console.error('[voice]', e);
      try { ws.send(JSON.stringify({ type: 'error', message: 'Voice is not available right now.' })); ws.close(); } catch { /* gone */ }
    }));
  });

  async function connect(sock, q) {
    const send = (o) => { if (sock.readyState === 1) sock.send(JSON.stringify(o)); };
    const fail = (message) => { send({ type: 'error', message }); sock.close(); };
    const sess = resolveToken(q.get('token'));
    if (!sess || sess.role !== 'patient') return fail('Sign in again.');
    if (!voiceOn()) return fail('Voice is off on this server.');
    const patient = store.getPatient(sess.userId);
    if (!patient) return fail('Sign in again.');
    const language = q.get('lang') || patient.language;

    // Messages can arrive while we are still getting ready; keep the ones that matter.
    let s = null;
    let gone = false;
    let location = null;
    sock.on('message', (data, isBinary) => {
      if (isBinary) { if (s?.ws) s.sendAudio(Buffer.from(data)); return; } // audio before Aarogya has greeted is dropped
      let m; try { m = JSON.parse(data.toString()); } catch { return; }
      if (m.type === 'end') { if (s) s.close('user_ended'); else gone = true; }
      if (m.type === 'text' && m.text && s) s.sendText(String(m.text).slice(0, 2000));
      if (m.type === 'location' && Number.isFinite(m.lat) && Number.isFinite(m.lng)) { location = { lat: m.lat, lng: m.lng }; if (s) s.location = location; }
      if (m.type === 'client_report' && s && m.report && typeof m.report === 'object') s.log.events.push({ kind: 'client_report', at: new Date().toISOString(), ...m.report });
    });
    sock.on('close', () => { gone = true; if (s) s.close('browser_closed'); });

    let voice;
    try { voice = await mods(); } catch { return fail('Voice is not available right now.'); }
    await ensureVoiceUser(patient, { language });
    const vid = voiceUserId(patient);

    // The last conversation's record is written and filed in the seconds after it ends. Start from it, not before it.
    // At most 3 s: the write-up of a talk can take minutes when the AI is slow, and the person is waiting to talk.
    const waiting = waitForFiling(vid, 3000);
    if (waiting) { send({ type: 'status', text: 'Remembering your last conversation…' }); await waiting; }
    if (gone) return;

    try { s = new voice.session.VoiceSession(vid, { source: 'browser' }); }
    catch (e) { return fail(`Voice could not start: ${e.message}`); }
    if (location) s.location = location;
    const state = { offered: new Map(), mode: null, reason: null };
    appTools(s, state);

    let finished = false;
    const finish = async () => {
      if (finished) return;
      finished = true;
      const transcript = s.log.transcript.map((t) => ({ who: t.role === 'user' ? 'patient' : 'nurse', text: clean(t.text) }));
      const live = departmentOf(s);
      const withLive = (intake) => {
        if (state.mode) intake.noDoctor = false; // they asked for a doctor or a visit
        // The department Aarogya worked out during the talk (its consult card), when the record is late or named none:
        // the next screens and the doctor search follow it, and it is the one Aarogya said out loud.
        if (live?.name && !intake.department) Object.assign(intake, { department: live.name, departmentId: live.id || '', departmentReason: live.reason || '' });
        if (live?.reason && !intake.departmentReason && live.name === intake.department) intake.departmentReason = live.reason;
        if (live?.see_today) intake.seeToday = true;
        return intake;
      };
      // The card's five lines and the backend's own record are written side by side; the record's brief wins.
      const writeCard = () => Promise.all([
        intakeFrom(transcript, state.reason, language, patient, s.known?.text || ''),
        Promise.race([s.record.catch(() => null), new Promise((r) => setTimeout(() => r(null), 8000))]), // the card has its own brief; do not keep the patient waiting for the record
      ]).then(([card, rec]) => withLive(withRecord(card, rec)));

      // Only when Aarogya handed off to the doctors. A talk the person ended themselves waits for the record, which
      // tells a question (back to Home) from a problem that needs a doctor.
      if (state.goNext) {
        // Aarogya said "opening the best doctors": the next screen opens now, with what is already known. The written
        // card (summary, short facts, the doctor's brief) lands on the consultation a few seconds later.
        const quick = withLive({ concern: state.reason || live?.name || 'Not said', since: 'Not said', fever: 'Not said', also: 'Nothing else', bpSugar: 'None',
          language, transcript: transcript.filter((t) => t.text), briefText: '', briefAudioUrl: null, source: 'voice', voiceSessionId: s.id, writing: true });
        send({ type: 'intake', intake: quick, mode: state.mode || 'call' });
        setTimeout(() => sock.close(), 300);
        writeCard().then((full) => fillLater(s.id, full)).catch((e) => console.error('[voice] card after the talk:', e.message));
        return;
      }
      // They ended it themselves. Nothing said by them: nothing for a doctor. Else wait for this talk's write-up
      // (it says whether it was a consultation or a question), and without it let the card decide.
      // Aarogya never looked up a health problem (no consult card) and did not hand off: a question, a reminder or a
      // chat. Home at once, without waiting for the write-up.
      if (!transcript.some((t) => t.who === 'patient' && t.text) || (!state.mode && !(s.tools.state.cardCalls > 0))) {
        send({ type: 'intake', intake: { noDoctor: true, said: '' }, mode: 'call' });
        setTimeout(() => sock.close(), 300);
        return;
      }
      const [card2, rec2] = await Promise.all([
        intakeFrom(transcript, state.reason, language, patient, s.known?.text || ''),
        Promise.race([s.record.catch(() => null), new Promise((r) => setTimeout(() => r(null), 20000))]),
      ]);
      const intake = withLive(withRecord(card2, rec2));
      if (!rec2 && !state.mode && noProblem(intake)) intake.noDoctor = true;
      send({ type: 'intake', intake, mode: state.mode || 'call' });
      setTimeout(() => sock.close(), 300);
    };

    s.on('audio', (b) => { if (sock.readyState === 1) sock.send(b, { binary: true }); });
    // Captions carry a line id so a line can be replaced later by its English-letters version, when the
    // patient chose "English letters" (script=latin) and the speech came back in an Indian script.
    const latin = q.get('script') === 'latin';
    let lineSeq = 0;
    const openLine = {};
    s.on('caption', (d) => {
      if (!openLine[d.role]) openLine[d.role] = ++lineSeq;
      const line = openLine[d.role];
      const text = clean(d.text);
      send({ type: 'caption', role: d.role, text, final: !!d.final, line });
      if (!d.final) return;
      openLine[d.role] = null;
      if (latin && INDIC.test(text)) romanize(text).then((r) => { if (r) send({ type: 'caption', role: d.role, text: r, final: true, line }); });
      if (d.role === 'user') followLanguage(s, text, state);
    });
    for (const k of ['emergency', 'booking', 'report', 'cancelled', ...voice.plugins.voiceEvents]) s.on(k, (d) => send({ type: k, ...d }));
    s.on('error', (d) => send({ type: 'error', ...d }));
    s.on('interrupted', () => send({ type: 'interrupted' }));
    s.on('cut', (d) => send({ type: 'cut', ...d }));
    s.on('turn_complete', () => {
      send({ type: 'turn_complete' });
      // It said the next screen is coming: open it, without waiting for a goodbye.
      if (state.goNext && !state.closingForNext) { state.closingForNext = true; setTimeout(() => s.close('next_screen'), 400); return; }
      // Count Aarogya's questions from the first one after the greeting; wrap up after MAX_QUESTIONS.
      const agentLines = s.log.transcript.filter((t) => t.role === 'agent');
      const last = agentLines.at(-1);
      const greeting = /I'?m Aarogya|good to hear from you|what'?s troubling you|what brings you/i.test(clean(last?.text || ''));
      if (agentLines.length > 1 && last && last !== state.lastCounted && !greeting && /\?\s*$/.test(clean(last.text))) {
        state.lastCounted = last;
        state.questions = (state.questions || 0) + 1;
        if (state.questions >= MAX_QUESTIONS) wrapUp(s, state, `${state.questions} questions`);
      }
    });
    // Fallback: it called find_slots but the turn never closed cleanly.
    s.on('booking', () => setTimeout(() => { if (!state.closingForNext && !s.closing) { state.closingForNext = true; s.close('next_screen'); } }, 7000));
    s.on('ended', () => {
      setFiling(vid, s.record); // the next conversation waits for this one to be remembered
      if (!gone) finish();
    });

    try {
      await s.start();
      send({ type: 'ready', session_id: s.id, language_code: s.log.language_code, wants_location: !!voice.plugins.voiceWantsLocation });
    } catch (e) {
      fail(`Voice could not start: ${e.message}`);
    }
  }
}
