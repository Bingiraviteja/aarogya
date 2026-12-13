// Aarogya as a live interpreter in the doctor's consultation, when the doctor and the patient do not share a
// language. The app decides that (the screen offers it; nothing here guesses). Bridges browser sockets to one
// Interpreter from the voice backend.
//
//   WS /interpret?token=…&cid=<consult>[&dl=<doctor's language>]
//
// A hospital visit (one phone on the table hears both people): one socket, set-up 'clinic'.
// An online call: the doctor's phone and the patient's phone each open a socket for the same consult; each sends
//   its own microphone and hears the other person in its own language, set-up 'online'.
//
// Browser -> server: binary PCM16 16 kHz · {type:'end'} · {type:'mode', mode:'translate'|'listen'}
// Server -> browser: binary PCM16 24 kHz (the translation, for this listener) · ready {setup, doctorLanguage,
//   patientLanguage, knows_patient} · caption {line_id, speaker, kind, lang, text, final} · translating {line_id} ·
//   cut {keep_ms} · mode · error {message} · ended {lines, drafted}
//
// When it ends, each person's ORIGINAL words (never Aarogya's translation of them) become the consultation record
// and the prescription draft. The recording upload that follows the call then keeps this draft instead of
// listening to the recording a second time (interpretedDraft below).
import { WebSocketServer } from 'ws';
import { getConsult, getPatient, getDoctor, save, emitConsult } from './store.js';
import { voiceOn, mods, ensureVoiceUser, voiceUserId, languageName } from './voice.js';
import { draftFromLines } from './voice-clinic.js';

const rooms = new Map(); // consult id -> { it, socks: {doctor, patient, room}, cfg, done: Promise<draft|null>, finish }

/** The draft from a consultation that was interpreted live, if there was one (waits while it is being written). */
export async function interpretedDraft(consult, waitMs = 45000) {
  const room = rooms.get(consult.id);
  if (room) {
    room.finish('call_over');
    const d = await Promise.race([room.done, new Promise((r) => setTimeout(() => r(null), waitMs))]);
    if (d) return d;
  }
  const kept = consult.interpretDraft || null;
  if (kept) { delete consult.interpretDraft; save(); }
  return kept;
}

async function openRoom(c, dl, pl) {
  const patient = getPatient(c.patientId);
  const doctor = getDoctor(c.doctorId);
  const voice = await mods();
  await ensureVoiceUser(patient);
  const vid = voiceUserId(patient);
  const cfg = {
    setup: c.type === 'visit' ? 'clinic' : 'online',
    doctorLanguage: dl || doctor?.briefLanguage || 'English',
    patientLanguage: pl || languageName(patient.language),
    engine: 'live',
  };
  // What Aarogya already knows about this patient and this visit: it helps it understand, never to add anything.
  let context = '';
  let vocabulary = [];
  try {
    const known = voice.prompt.knownAbout(voice.users.loadUser(vid));
    const last = voice.records.listRecords(vid).filter((r) => r.kind === 'aarogya_consultation').sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    context = `${known.brief}${last ? `\n\nWhy they are here, from their last conversation with Aarogya: ${last.consultation.doctor_brief}` : ''}`;
    vocabulary = [...new Set(known.chart.all.filter((x) => x.kind.startsWith('medicine') || x.kind === 'care_team').map((x) => x.value?.name || x.text.split(',')[0]).filter(Boolean))].slice(0, 60);
  } catch (e) { console.error('[interpret] context:', e.message); }

  const it = new voice.interpreter.Interpreter({ ...cfg, context, vocabulary });
  const room = { it, cfg, socks: {}, knows: !!context, ended: false };
  const to = (who, fn) => { for (const k of who === 'all' ? Object.keys(room.socks) : [who]) { const s = room.socks[k]; if (s && s.readyState === 1) fn(s); } };
  const json = (who, o) => to(who, (s) => s.send(JSON.stringify(o)));
  it.on('audio', (a) => to(a.to, (s) => s.send(a.pcm, { binary: true })));
  it.on('translating', (d) => json(d.to, { type: 'translating', line_id: d.line_id }));
  it.on('cut', (d) => json(d.to, { type: 'cut', keep_ms: d.keep_ms }));
  for (const k of ['caption', 'mode', 'error']) it.on(k, (d) => json('all', { type: k, ...d }));

  let resolve;
  room.done = new Promise((r) => { resolve = r; });
  room.finish = async (why) => {
    if (room.ended) return;
    room.ended = true;
    const r = await it.close(why).catch(() => ({ lines: [] }));
    let labels = r.lines.map((l) => l.speaker);
    if (cfg.setup === 'clinic' && r.lines.length) try { labels = (await voice.interpreter.labelSpeakers(r.lines, cfg)).labels; } catch { /* keep the language-based guess */ }
    const lines = r.lines.map((l, i) => ({ speaker: labels[i] === 'doctor' ? 'doctor' : labels[i] === 'patient' ? 'patient' : 'unclear', text: l.text, translation: l.translation || '' })).filter((l) => l.text);
    const draft = await draftFromLines(c, lines.map(({ speaker, text }) => ({ speaker, text })));
    const cur = getConsult(c.id);
    if (cur) { cur.interpreting = false; save(); }
    if (draft && cur && !['drafting', 'sent', 'cancelled'].includes(cur.status)) { cur.interpretDraft = draft; save(); emitConsult(cur, 'consult.updated', { interpreted: true }); }
    json('all', { type: 'ended', lines, drafted: !!draft });
    setTimeout(() => to('all', (s) => s.close()), 300);
    rooms.delete(c.id);
    resolve(draft);
  };
  await it.start();
  // Tell both phones: on an online call the other person's phone joins by itself.
  c.interpreting = true;
  save();
  emitConsult(c, 'consult.updated', { interpreting: true });
  return room;
}

export function attachInterpreter(server, { resolveToken }) {
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/interpret') return;
    wss.handleUpgrade(req, socket, head, (ws) => connect(ws, url.searchParams).catch((e) => {
      console.error('[interpret]', e.message);
      try { ws.send(JSON.stringify({ type: 'error', message: 'The interpreter could not start.' })); ws.close(); } catch { /* gone */ }
    }));
  });

  const starting = new Map(); // consult id -> promise of the room, so two phones joining together share one

  async function connect(sock, q) {
    const fail = (message) => { try { sock.send(JSON.stringify({ type: 'error', message })); } catch { /* gone */ } sock.close(); };
    const sess = resolveToken(q.get('token'));
    if (!sess || !['patient', 'doctor'].includes(sess.role)) return fail('Sign in again.');
    if (!voiceOn()) return fail('The interpreter is off on this server.');
    const c = getConsult(q.get('cid'));
    if (!c || (sess.role === 'patient' ? c.patientId : c.doctorId) !== sess.userId) return fail('Not your consultation.');

    let room = rooms.get(c.id);
    if (!room) {
      if (!starting.has(c.id)) {
        const p = openRoom(c, (q.get('dl') || '').replace(/[^A-Za-z ]/g, '').slice(0, 30), (q.get('pl') || '').replace(/[^A-Za-z ]/g, '').slice(0, 30)).then((r) => { rooms.set(c.id, r); return r; }).finally(() => starting.delete(c.id));
        starting.set(c.id, p);
      }
      room = await starting.get(c.id);
    }
    // Which stream this socket is: in a clinic the one phone on the table; online, each person's own phone.
    const side = room.cfg.setup === 'clinic' ? 'room' : sess.role;
    if (room.socks[side] && room.socks[side] !== sock) { try { room.socks[side].close(); } catch { /* ignore */ } }
    room.socks[side] = sock;
    sock.send(JSON.stringify({ type: 'ready', ...room.cfg, side, knows_patient: room.knows }));

    sock.on('message', (data, isBinary) => {
      if (isBinary) { room.it.sendAudio(Buffer.from(data), side); return; }
      let m; try { m = JSON.parse(data.toString()); } catch { return; }
      if (m.type === 'end') room.finish('ended');
      if (m.type === 'mode' && ['translate', 'listen'].includes(m.mode)) room.it.setMode(m.mode).catch((e) => sock.send(JSON.stringify({ type: 'error', message: e.message })));
    });
    sock.on('close', () => {
      if (room.socks[side] === sock) delete room.socks[side];
      // The last phone has gone: the consultation is over as far as interpreting goes.
      if (!Object.keys(room.socks).length) setTimeout(() => { if (!Object.keys(room.socks).length) room.finish('everyone_left'); }, 4000);
    });
  }
}
