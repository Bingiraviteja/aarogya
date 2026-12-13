// Web server: serves web/ and bridges one browser WebSocket to one VoiceSession.
// Browser -> server: binary = PCM16 mono 16 kHz from the mic; JSON {type:"end"} to hang up.
// Server -> browser: binary = PCM16 mono 24 kHz to play; JSON events (ready, caption, interrupted,
// turn_complete, report, booking, emergency, ended, error).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { VoiceSession } from './session.js';
import { listUsers } from './users.js';
import { clinical } from './clinical.js';
import { pluginRoute, voiceEvents, voiceWantsLocation, plugins } from './plugins.js';
import { DATA } from './paths.js';

const PORT = Number(process.env.PORT || 8090);
const WEB = fileURLToPath(new URL('../web/', import.meta.url));
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  // Mic check diagnostics from a phone: one line per second, appended to data/miclog.jsonl (numbers only, no audio).
  if (url.pathname === '/api/miclog' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => { if (body.length < 4000) body += c; });
    req.on('end', async () => { try { const { appendFile } = await import('node:fs/promises'); await appendFile(`${DATA}miclog.jsonl`, JSON.stringify({ at: new Date().toISOString(), ...JSON.parse(body) }) + '\n'); } catch {} res.writeHead(204); res.end(); });
    return;
  }
  // A brand-new person with nothing saved: makes one and opens the talk page as them.
  if (url.pathname === '/new-person') {
    const { writeFile } = await import('node:fs/promises');
    const id = `guest_${Date.now().toString(36)}`;
    await writeFile(`${DATA}users/${id}.json`, JSON.stringify({ user_id: id, name: '', likes_to_be_called: '', age: null, sex: '', city: '', likes_to_speak: [], conditions: [], medicines: [], allergies: [], lifestyle: {}, cares_for: [], conversations: [], visits: [], reports: [], notes: [] }, null, 1));
    const keep = ['voice', 'as', 'clean'].filter((k) => url.searchParams.get(k)).map((k) => `&${k}=${encodeURIComponent(url.searchParams.get(k))}`).join('');
    res.writeHead(302, { location: `/?user=${id}${keep}` }); return res.end();
  }
  if (await pluginRoute(req, res, url)) return; // web addresses that belong to plugins (plugins/<name>/)
  // ---- the doctor's side (docs/DOCTOR_API.md) ----
  if (url.pathname.startsWith('/api/doctor/')) {
    const D = await import('./doctor.js'), q = url.searchParams, op = url.pathname.slice('/api/doctor/'.length);
    const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const body = () => new Promise((ok) => { const c = []; let n = 0; req.on('data', (x) => { n += x.length; if (n < 60e6) c.push(x); }); req.on('end', () => ok(Buffer.concat(c))); });
    const user = q.get('user') || '';
    try {
      if (!/^[a-z0-9_-]+$/i.test(user) && op !== 'language') return json(400, { error: 'user is required' });
      if (op === 'case') return json(200, await D.doctorCase(user, { doctor: q.get('doctor') || '', language: q.get('lang') || '' }));
      if (op === 'brief-audio') { const r = await D.briefAudio(user, q.get('record'), D.doctorLanguage(q.get('doctor') || '', q.get('lang') || ''), q.get('speed') || 1); res.writeHead(200, { 'content-type': 'audio/wav', 'cache-control': 'no-store' }); return res.end(await readFile(r.file)); }
      if (op === 'language' && req.method === 'POST') return json(200, D.setDoctorLanguage(q.get('doctor'), q.get('lang')));
      if (op === 'draft') return json(200, D.draft(user, q.get('record')));
      if (op === 'consultation' && req.method === 'POST') { const b = JSON.parse((await body()).toString() || '{}'); return json(200, await D.fromTranscript(user, { lines: b.lines || [], doctor: q.get('doctor') || b.doctor || '', callId: b.call_id || '' })); }
      if (op === 'consultation-audio' && req.method === 'POST') {
        const langs = (q.get('languages') || '').split(',').filter(Boolean), b = await body();
        if (q.get('setup') === 'online') { const j = JSON.parse(b.toString());
          return json(200, await D.fromAudio(user, { setup: 'online', languages: langs, doctor: q.get('doctor') || '', callId: j.call_id || '', doctorAudio: Buffer.from(j.doctor_audio_base64, 'base64'), patientAudio: Buffer.from(j.patient_audio_base64, 'base64') })); }
        return json(200, await D.fromAudio(user, { setup: 'clinic', room: b, languages: langs, doctor: q.get('doctor') || '' }));
      }
      if (op === 'sign' && req.method === 'POST') { const b = JSON.parse((await body()).toString() || '{}'); return json(200, await D.sign(user, q.get('record'), q.get('doctor') || b.doctor || 'Doctor', { edits: b.edits || [], added: b.added || [] })); }
      return json(404, { error: `no such doctor operation: ${op}` });
    } catch (e) { return json(500, { error: e.message }); }
  }

  // ---- dashboard ----
  if (url.pathname === '/api/dashboard') {
    try { const { dashboard } = await import('./dashboard.js'); res.writeHead(200, { 'content-type': 'application/json' }); const at = url.searchParams.get('at'); return res.end(JSON.stringify(dashboard(url.searchParams.get('user') || 'new_user', at && !isNaN(new Date(at)) ? new Date(at) : new Date()))); }
    catch (e) { res.writeHead(500, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: e.message })); }
  }
  if (url.pathname === '/api/nudge-wording') {
    const { nudgeWording } = await import('./dashboard.js'); res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(await nudgeWording(url.searchParams.get('user'), url.searchParams.get('plan')).catch((e) => ({ error: e.message }))));
  }
  if (url.pathname === '/api/file') { // a prescription photo kept with the person's records
    const u = url.searchParams.get('user') || '', p = url.searchParams.get('path') || '';
    if (!/^[a-z0-9_-]+$/i.test(u) || !/^files\/[a-z0-9_.-]+$/i.test(p)) { res.writeHead(400); return res.end('bad path'); }
    try { const body = await readFile(`${DATA}records/${u}/${p}`); res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'image/jpeg', 'cache-control': 'no-store' }); return res.end(body); }
    catch { res.writeHead(404); return res.end('not found'); }
  }
  if (url.pathname === '/api/prescription' && req.method === 'POST') { // a photo of a prescription: read it and file it
    const u = url.searchParams.get('user') || ''; const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size < 12e6) chunks.push(c); });
    req.on('end', async () => { try { if (!/^[a-z0-9_-]+$/i.test(u)) throw new Error('bad user');
        const { readPrescription } = await import('./memory/prescription.js');
        const r = await readPrescription(u, { buffer: Buffer.concat(chunks), mimeType: (req.headers['content-type'] || 'image/jpeg').split(';')[0] });
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(r.not_a_prescription ? { not_a_prescription: true, what: r.what } : { ok: true, record_id: r.record.record_id, medicines: r.record.prescription.medicines.length, remembered: r.filed.length }));
      } catch (e) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); } });
    return;
  }
  if (url.pathname === '/api/users') {
    res.writeHead(200, { 'content-type': 'application/json' });
    // Each person as memory knows them: the name from memory if the flat profile has none, and how much history there is.
    const { buildChart } = await import('./memory/memory.js');
    return res.end(JSON.stringify(listUsers().map((u) => { try { const c = buildChart(u.user_id); const n = c.timeline.length;
      return { ...u, name: `${c.identity.name?.text || (u.name.startsWith('New person') && n ? 'Someone who has spoken before' : u.name)}${n ? ` · ${n} earlier step${n > 1 ? 's' : ''} remembered` : ''}` }; } catch { return u; } })));
  }
  const path = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
  try {
    const body = await readFile(join(WEB, path));
    // The noise cleaner is 1.9 MB: let the phone keep it for ten minutes instead of downloading it on every call.
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': path.endsWith('mic-cleaner.js') ? 'public, max-age=600' : 'no-store' });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});

// The record of a call is written and filed into memory in the seconds after it ends. A new call by the same
// person waits for that (up to 30 s), otherwise it would start without knowing what was just said.
const filing = new Map();

// Two kinds of live connection share this server: /ws (talking to Aarogya) and /interpret (Aarogya interpreting
// between a doctor and a patient in one room). Each upgrade is routed by its path.
const wss = new WebSocketServer({ noServer: true });
const wssInterpret = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const path = new URL(req.url, 'http://x').pathname, target = path === '/ws' ? wss : path === '/interpret' ? wssInterpret : null;
  if (!target) return socket.destroy();
  target.handleUpgrade(req, socket, head, (ws) => target.emit('connection', ws, req));
});

// In-clinic interpreting: one device on the table hears both people. Browser → server: PCM16 mono 16 kHz, JSON
// {type:'end'} or {type:'mode', mode}. Server → browser: PCM16 24 kHz to play, JSON captions and the final transcript.
wssInterpret.on('connection', async (sock, req) => {
  const q = new URL(req.url, 'http://x').searchParams, send = (o) => { if (sock.readyState === 1) sock.send(JSON.stringify(o)); };
  const { Interpreter, labelSpeakers } = await import('./interpreter.js');
  const cfg = { setup: 'clinic', doctorLanguage: q.get('doctor') || 'English', patientLanguage: q.get('patient') || 'Hindi', engine: q.get('engine') === 'translate' ? 'translate' : 'live' };
  // If the app says who the patient is, the interpreter starts with what Aarogya knows about them: their notes, the
  // brief from the conversation that led to this visit, and their medicines' names for the microphone to expect.
  let context = '', vocabulary = [];
  const who = q.get('user');
  if (who && /^[a-z0-9_-]+$/i.test(who)) try {
    const { knownAbout } = await import('./prompt.js'); const { loadUser } = await import('./users.js'); const { listRecords } = await import('./records.js');
    const known = knownAbout(loadUser(who));
    const last = listRecords(who).filter((r) => r.kind === 'aarogya_consultation').sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    context = `${known.brief}${last ? `\n\nWhy they are here, from their last conversation with Aarogya: ${last.consultation.doctor_brief}` : ''}`;
    vocabulary = [...new Set(known.chart.all.filter((x) => x.kind.startsWith('medicine') || x.kind === 'care_team').map((x) => x.value?.name || x.text.split(',')[0]).filter(Boolean))].slice(0, 60);
  } catch (e) { send({ type: 'error', message: `Could not load what is known about ${who}: ${e.message}` }); }
  const it = new Interpreter({ ...cfg, context, vocabulary }); let done = false;
  it.on('audio', (a) => { if (sock.readyState === 1) sock.send(a.pcm, { binary: true }); });
  for (const k of ['caption', 'translating', 'line', 'mode', 'error', 'cut']) it.on(k, (d) => send({ type: k, ...d }));
  const finish = async (why) => {
    if (done) return; done = true;
    const r = await it.close(why).catch((e) => ({ lines: [], cost: {}, error: e.message }));
    // After the consultation, one reading of the whole conversation says who spoke each line (the language alone is not enough).
    let labels = r.lines.map((l) => l.speaker);
    if (r.lines.length) try { labels = (await labelSpeakers(r.lines, cfg)).labels; } catch {}
    const lines = r.lines.map((l, i) => ({ speaker: labels[i], said: l.text, lang: l.lang, translation: l.translation, to: l.translated_to, ...(l.caution_removed ? { caution_removed: l.caution_removed } : {}), wait_ms: l.first_audio_at ? new Date(l.first_audio_at) - new Date(l.at) : null }));
    try { const { appendFile } = await import('node:fs/promises'); await appendFile(`${DATA}interpret_log.jsonl`, JSON.stringify({ at: new Date().toISOString(), ...cfg, cost: r.cost, lines }) + '\n'); } catch {}
    // When the app has said who the patient is, the interpreted consultation becomes the consultation record and
    // prescription draft at once, from each person's ORIGINAL words (never from Aarogya's translation of them).
    let record = null;
    if (who && lines.filter((l) => l.said).length >= 4) try {
      const D = await import('./doctor.js');
      const d = await D.fromTranscript(who, { lines: lines.filter((l) => l.said).map((l) => ({ speaker: l.speaker === 'doctor' ? 'doctor' : l.speaker === 'patient' ? 'patient' : 'unclear', text: l.said })), doctor: q.get('doctor_name') || '', callId: `interpret_${it.id}` });
      record = { record_id: d.record_id, medicines: d.medicines.map((m) => m.name), to_confirm: d.to_confirm_before_signing.length };
    } catch (e) { send({ type: 'error', message: `The consultation record could not be written: ${e.message}` }); }
    send({ type: 'ended', lines, cost: r.cost, record }); setTimeout(() => sock.close(), 300);
  };
  sock.on('message', (data, isBinary) => {
    if (isBinary) return it.sendAudio(Buffer.from(data), 'room');
    let m; try { m = JSON.parse(data.toString()); } catch { return; }
    if (m.type === 'end') finish('ended'); if (m.type === 'mode') it.setMode(m.mode).catch((e) => send({ type: 'error', message: e.message }));
  });
  sock.on('close', () => finish('browser_closed'));
  try { await it.start(); send({ type: 'ready', ...cfg, knows_patient: !!context }); } catch (e) { send({ type: 'error', message: e.message }); sock.close(); }
});

wss.on('connection', async (sock, req) => {
  const q = new URL(req.url, 'http://x').searchParams;
  const userId = q.get('user') || 'ramesh';
  const send = (o) => { if (sock.readyState === 1) sock.send(JSON.stringify(o)); };
  const waitFor = filing.get(userId);
  if (waitFor) { send({ type: 'status', text: 'Remembering your last conversation…' }); await Promise.race([waitFor, new Promise((r) => setTimeout(r, 30000))]); }
  let s;
  // ?voice=<a Gemini voice name>&as=man|woman picks another voice for this call; the defaults come from LIVE_VOICE and LIVE_VOICE_IS.
  try { s = new VoiceSession(userId, { source: 'browser', languageSwitch: q.get('switch') !== '0', ...(q.get('voice') ? { voice: q.get('voice') } : {}), ...(q.get('as') ? { speaksAs: q.get('as') } : {}) }); }
  catch (e) { send({ type: 'error', message: `Unknown user ${userId}` }); return sock.close(); }

  s.on('audio', (b) => { if (sock.readyState === 1) sock.send(b, { binary: true }); });
  for (const k of ['caption', 'report', 'booking', 'emergency', 'error', ...voiceEvents])
    s.on(k, (d) => send({ type: k, ...d }));
  s.on('interrupted', () => send({ type: 'interrupted' }));
  s.on('cut', (d) => send({ type: 'cut', ...d }));
  s.on('turn_complete', () => send({ type: 'turn_complete' }));
  s.on('ended', (d) => {
    const p = s.record; filing.set(userId, p); p.finally(() => { if (filing.get(userId) === p) filing.delete(userId); });
    send({ type: 'ended', ...d, latency: s.log.latency, cost: s.log.cost }); setTimeout(() => sock.close(), 200); });

  const pending = [];
  sock.on('message', (data, isBinary) => {
    if (isBinary) { if (s.ws) s.sendAudio(Buffer.from(data)); else pending.push(Buffer.from(data)); return; }
    let m; try { m = JSON.parse(data.toString()); } catch { return; }
    if (m.type === 'end') s.close('user_ended');
    if (m.type === 'text' && m.text) s.sendText(m.text);
    if (m.type === 'location' && Number.isFinite(m.lat) && Number.isFinite(m.lng)) s.location = { lat: m.lat, lng: m.lng }; // where the phone is, if the person allowed it
    if (m.type === 'client_report' && s) s.log.events.push({ kind: 'client_report', at: new Date().toISOString(), ...m.report }); // what the phone says about its own sound
  });
  sock.on('close', () => s.close('browser_closed'));

  try {
    await s.start();
    send({ type: 'ready', session_id: s.id, user: s.user.name, language_code: s.log.language_code, wants_location: voiceWantsLocation });
    pending.length = 0; // audio captured before the agent spoke is dropped; the agent greets first
  } catch (e) {
    send({ type: 'error', message: e.message });
    sock.close();
  }
});

server.listen(PORT, () => {
  // Sign in to Google now, not on the first caller's time (the first call after a restart took 4.7 s to connect; a warm one 1.5 s).
  import('./gcp.js').then(({ getToken }) => getToken()).catch((e) => console.error('Google sign-in failed:', e.message));
  console.log(`Aarogya voice agent on http://localhost:${PORT}`);
  console.log(`Plugins: ${plugins.map((p) => p.name).join(', ') || 'none'}; in the voice agent: ${process.env.VOICE_PLUGINS || 'none'}`);
  console.log(`Clinical KB: ${Object.keys(clinical.complaints).length} complaint guides, ${Object.keys(clinical.tests).length} test guides, glossary ${clinical.glossary ? 'yes' : 'no'}`);
  if (clinical.problems.length) console.log('KB problems:\n ' + clinical.problems.join('\n '));
});
