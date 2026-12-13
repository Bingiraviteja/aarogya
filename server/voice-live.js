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
import { db } from './store.js';
import { gemini } from './ai.js';
import { SAMPLE_INTAKE, briefFor } from '../web/src/voice/scripts.js';
import { voiceOn, mods, ensureVoiceUser, voiceUserId, waitForFiling, setFiling } from './voice.js';
import { doctorFor } from './doctors.js';

// Output transcription sometimes carries markers like "<no speech>" or "{pause}"; they are not words.
export const clean = (t) => String(t || '').replace(/<[^>]{0,40}>|\{[^}]{0,40}\}/g, '').replace(/\s{2,}/g, ' ').trim();

export const voiceAvailable = voiceOn;

// The app's real next steps, said in a way the agent can offer.
function appTools(session, state) {
  const original = session.tools.run.bind(session.tools);
  // The doctor follows the department Aarogya worked out in this conversation (known by the time it looks for a time).
  let doc = { name: 'the doctor', specialty: 'General Medicine', languages: ['English'], callbackMins: 15 };
  let mins = 15;
  const pickDoctor = () => {
    const id = doctorFor(session.tools.state.department?.name);
    doc = db.doctors.find((d) => d.id === id) || doc;
    mins = doc.callbackMins || 15;
  };
  session.tools.run = (name, args = {}) => {
    if (name === 'find_slots') {
      pickDoctor();
      const slots = [];
      if (args.mode !== 'in_clinic') slots.push({ slot_id: 'online_now', doctor: `${doc.name}, ${doc.specialty}`, doctor_speaks: (doc.languages || []).join(', '), when: `today, a call back in about ${mins} minutes`, mode: 'online consult on the phone' });
      if (args.mode !== 'online') slots.push({ slot_id: 'hospital_visit', doctor: 'a doctor at a hospital near them', doctor_speaks: 'Telugu, Hindi, English', when: 'they pick the hospital and time on the next screen', mode: 'in person at a hospital' });
      for (const s of slots) state.offered.set(s.slot_id, s);
      return { status: 'ok', message: 'Offer these in speech. The online doctor is the quickest.', slots };
    }
    if (name === 'book_visit') {
      const s = state.offered.get(args.slot_id);
      if (!s) return { status: 'error', retryable: false, message: 'Call find_slots first and book only a slot it returned.' };
      state.mode = args.slot_id === 'hospital_visit' ? 'visit' : 'call';
      state.reason = args.reason;
      if (state.mode === 'call') {
        // The same shape the voice code's own book_visit keeps: it goes into the record and from there into memory.
        const dep = session.tools.state.department;
        session.tools.state.booking = {
          booking_id: `B${Date.now().toString().slice(-6)}`, doctor: doc.name, when: s.when, at: new Date(Date.now() + mins * 60000).toISOString(),
          mode: 'online', department: dep?.name || doc.specialty, department_id: dep?.id || '', for_whom: args.for_whom || 'self', reason: args.reason || '',
        };
      }
      session.emit('booking', { mode: state.mode, doctor: s.doctor, when: s.when });
      return {
        status: 'ok',
        message: state.mode === 'call'
          ? `Requested. Tell them ${doc.name} will call them back in about ${mins} minutes and the next screen shows the doctor. Then say a short goodbye and call end_conversation.`
          : 'Noted. Tell them the next screen lets them pick a hospital near them and a time. Then say a short goodbye and call end_conversation.',
      };
    }
    return original(name, args);
  };
}

const INDIC = /[ऀ-෿]/;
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

/** The five lines of the patient's card (MySummary, the doctor's queue), from what was said. */
export async function intakeFrom(transcript, reason, language, name) {
  const lines = (transcript || []).filter((t) => t.text?.trim());
  const text = lines.map((t) => `${t.who === 'patient' ? 'patient' : 'Aarogya'}: ${t.text}`).join('\n');
  const base = { concern: reason || 'Not said', since: 'Not said', fever: 'Not said', also: 'Nothing else', bpSugar: 'None' };
  let fields = base;
  if (config.ai && lines.some((l) => l.who === 'patient')) {
    try {
      const out = await gemini({
        system: `You read a conversation between Aarogya (a health app's assistant) and a patient, and fill a short card for the doctor in plain English.
Fields: concern (the main problem, a few words), since (how long), fever (temperature if said, else "No fever" or "Not measured"),
also (other symptoms in a few words, or "Nothing else"), bpSugar (BP, sugar or regular medicines, or "None").
Use only what the patient said. Return JSON {concern, since, fever, also, bpSugar}.`,
        parts: [{ text }],
        temperature: 0,
        timeoutMs: 20000,
      });
      if (out?.concern) fields = { ...base, ...out };
    } catch (e) {
      console.error('[voice] intake card failed:', e.message);
    }
  }
  return { ...fields, language, transcript: lines, briefText: briefFor(fields, { name }), briefAudioUrl: null, source: 'voice' };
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
    department: c.department?.name || '', urgency: c.urgency || '', sensitive: !!c.sensitive,
  };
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
    const waiting = waitForFiling(vid);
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
      // The card's five lines and the backend's own record are written side by side; the record's brief wins.
      const [card, rec] = await Promise.all([
        intakeFrom(transcript, state.reason, language, patient.name),
        Promise.race([s.record.catch(() => null), new Promise((r) => setTimeout(() => r(null), 25000))]),
      ]);
      const intake = withRecord(card, rec);
      if (state.mode) intake.noDoctor = false; // they asked for a doctor or a visit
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
    });
    for (const k of ['emergency', 'booking', 'report', 'cancelled', ...voice.plugins.voiceEvents]) s.on(k, (d) => send({ type: k, ...d }));
    s.on('error', (d) => send({ type: 'error', ...d }));
    s.on('interrupted', () => send({ type: 'interrupted' }));
    s.on('cut', (d) => send({ type: 'cut', ...d }));
    s.on('turn_complete', () => send({ type: 'turn_complete' }));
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
