// Live voice nurse on the Talk screen. Bridges one browser WebSocket (/voice?token=…) to one VoiceSession from
// voice-agent/ (a copy of ~/Projects/aarogya-voice, refreshed by scripts/sync-voice.sh; never edit that copy).
//
// Browser -> server: binary PCM16 16 kHz mic audio; JSON {type:'end'} to finish.
// Server -> browser: binary PCM16 24 kHz audio; JSON ready · caption · interrupted · turn_complete · emergency ·
//   booking · intake {intake, mode} · ended · error.
//
// The voice agent's own slot and booking tools are stand-ins with invented doctors. Here find_slots and book_visit
// answer with this app's real options (an online doctor who calls back, or a hospital visit picked on the next
// screen), so what the nurse says matches what the app shows next.
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { config, ROOT } from './config.js';
import { gemini } from './ai.js';
import { SAMPLE_INTAKE, briefFor } from '../web/src/voice/scripts.js';

const AGENT_DIR = path.join(ROOT, 'voice-agent');
const USERS_DIR = path.join(AGENT_DIR, 'data', 'users');
const LANG_NAMES = { en: 'English', hi: 'Hindi', te: 'Telugu', ta: 'Tamil', kn: 'Kannada', ml: 'Malayalam', mr: 'Marathi', bn: 'Bengali', gu: 'Gujarati', pa: 'Punjabi', or: 'Odia', ur: 'Urdu' };

// Output transcription sometimes carries markers like "<no speech>" or "{pause}"; they are not words.
export const clean = (t) => String(t || '').replace(/<[^>]{0,40}>|\{[^}]{0,40}\}/g, '').replace(/\s{2,}/g, ' ').trim();

let VoiceSession = null;
let loadError = null;

export function voiceAvailable() {
  return config.ai && process.env.VOICE !== 'off' && fs.existsSync(path.join(AGENT_DIR, 'server', 'session.js'));
}

async function loadAgent() {
  if (VoiceSession || loadError) return VoiceSession;
  try {
    ({ VoiceSession } = await import('../voice-agent/server/session.js'));
  } catch (e) {
    loadError = e;
    console.error('[voice] could not load voice-agent:', e.message);
  }
  return VoiceSession;
}

/** What the voice agent should know about this patient, in its own user shape. */
function agentUser(patient, consults) {
  const past = consults
    .filter((c) => c.intake?.concern && !['intake', 'cancelled'].includes(c.status))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, 5);
  const day = (iso) => String(iso || new Date().toISOString()).slice(0, 10);
  const lang = LANG_NAMES[patient.language];
  return {
    user_id: `app_${patient.id}`,
    name: patient.name || undefined,
    likes_to_be_called: patient.name ? patient.name.split(' ')[0] : undefined,
    age: patient.age || undefined,
    sex: patient.sex || undefined,
    city: patient.city || undefined,
    likes_to_speak: lang ? (lang === 'English' ? ['English'] : [lang, 'English']) : [],
    conditions: [], medicines: [], allergies: [], cares_for: [], reports: [], notes: [],
    conversations: past.map((c) => ({
      date: day(c.createdAt),
      summary: `${c.intake.concern}${c.intake.since ? `, ${c.intake.since}` : ''}. ${c.summaryPatient || ''}`.trim(),
      department: 'general_medicine',
    })),
  };
}

// The app's real next steps, said in a way the agent can offer.
function appTools(session, state) {
  const original = session.tools.run.bind(session.tools);
  session.tools.run = (name, args = {}) => {
    if (name === 'find_slots') {
      const slots = [];
      if (args.mode !== 'in_clinic') slots.push({ slot_id: 'online_now', doctor: 'Dr. Suresh Rao, General Medicine', doctor_speaks: 'Telugu, Hindi, English', when: 'today, a call back in about 15 minutes', mode: 'online consult on the phone' });
      if (args.mode !== 'online') slots.push({ slot_id: 'hospital_visit', doctor: 'a doctor at a hospital near them', doctor_speaks: 'Telugu, Hindi, English', when: 'they pick the hospital and time on the next screen', mode: 'in person at a hospital' });
      for (const s of slots) state.offered.set(s.slot_id, s);
      return { status: 'ok', message: 'Offer these in speech. The online doctor is the quickest.', slots };
    }
    if (name === 'book_visit') {
      const s = state.offered.get(args.slot_id);
      if (!s) return { status: 'error', retryable: false, message: 'Call find_slots first and book only a slot it returned.' };
      state.mode = args.slot_id === 'hospital_visit' ? 'visit' : 'call';
      state.reason = args.reason;
      session.emit('booking', { mode: state.mode, doctor: s.doctor, when: s.when });
      return {
        status: 'ok',
        message: state.mode === 'call'
          ? 'Requested. Tell them Dr. Suresh Rao will call them back in about 15 minutes and the next screen shows the doctor. Then say a short goodbye and call end_conversation.'
          : 'Noted. Tell them the next screen lets them pick a hospital near them and a time. Then say a short goodbye and call end_conversation.',
      };
    }
    return original(name, args);
  };
}

const INDIC = /[\u0900-\u0DFF]/;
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

/** Intake card fields from the spoken conversation (Flash; falls back to the plain transcript). */
async function intakeFrom(transcript, reason, language, name) {
  const lines = transcript.filter((t) => t.text?.trim());
  const text = lines.map((t) => `${t.who}: ${t.text}`).join('\n');
  const base = { concern: reason || SAMPLE_INTAKE.concern, since: 'Not said', fever: 'Not said', also: 'Nothing else', bpSugar: 'None' };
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
      console.error('[voice] intake extraction failed:', e.message);
    }
  }
  return { ...fields, language, transcript: lines, briefText: briefFor(fields, { name }), briefAudioUrl: null, source: 'voice' };
}

export function attachVoice(server, { resolveToken, store }) { // store: { getPatient, list }
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/voice') return;
    wss.handleUpgrade(req, socket, head, (ws) => connect(ws, url.searchParams));
  });

  async function connect(sock, q) {
    const send = (o) => { if (sock.readyState === 1) sock.send(JSON.stringify(o)); };
    const fail = (message) => { send({ type: 'error', message }); sock.close(); };
    const sess = resolveToken(q.get('token'));
    if (!sess || sess.role !== 'patient') return fail('Sign in again.');
    if (!voiceAvailable()) return fail('Voice is off on this server.');
    const Session = await loadAgent();
    if (!Session) return fail('Voice is not available right now.');

    const patient = store.getPatient(sess.userId);
    if (!patient) return fail('Sign in again.');
    const consults = Object.values(store.list('consults') || {}).filter((c) => c.patientId === patient.id);
    const user = agentUser({ ...patient, language: q.get('lang') || patient.language }, consults);
    fs.mkdirSync(USERS_DIR, { recursive: true });
    fs.writeFileSync(path.join(USERS_DIR, `${user.user_id}.json`), JSON.stringify(user, null, 2));

    let s;
    try { s = new Session(user.user_id, { source: 'browser' }); }
    catch (e) { return fail(`Voice could not start: ${e.message}`); }
    const state = { offered: new Map(), mode: null, reason: null };
    appTools(s, state);

    let finished = false;
    const finish = async () => {
      if (finished) return;
      finished = true;
      const transcript = s.log.transcript.map((t) => ({ who: t.role === 'user' ? 'patient' : 'nurse', text: clean(t.text) }));
      const intake = await intakeFrom(transcript, state.reason, q.get('lang') || patient.language, patient.name);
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
    for (const k of ['emergency', 'booking']) s.on(k, (d) => send({ type: k, ...d }));
    s.on('error', (d) => send({ type: 'error', ...d }));
    s.on('interrupted', () => send({ type: 'interrupted' }));
    s.on('turn_complete', () => send({ type: 'turn_complete' }));
    s.on('ended', () => finish());

    sock.on('message', (data, isBinary) => {
      if (isBinary) { if (s.ws) s.sendAudio(Buffer.from(data)); return; }
      let m; try { m = JSON.parse(data.toString()); } catch { return; }
      if (m.type === 'end') s.close('user_ended');
      if (m.type === 'text' && m.text) s.sendText(m.text);
    });
    sock.on('close', () => { finished = true; s.close('browser_closed'); });

    try {
      await s.start();
      send({ type: 'ready', session_id: s.id, language_code: s.log.language_code });
    } catch (e) {
      fail(`Voice could not start: ${e.message}`);
    }
  }
}
