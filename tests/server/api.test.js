// Server API tests: node --test tests/server/
// Starts the real server in a child process (DATA_DIR=memory AI=off SIM_SPEED=50) on a free port.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let proc;
let base;
let port;
const sockets = [];

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, { timeout = 8000, every = 40, what = 'condition' } = {}) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (last) return last;
    await sleep(every);
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function call(method, url, { token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(base + url, { method, headers, body: payload });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : await res.arrayBuffer();
  return { status: res.status, data, type };
}

const get = (u, o) => call('GET', u, o);
const post = (u, o) => call('POST', u, o);
const put = (u, o) => call('PUT', u, o);

async function signIn(phone, role = 'patient') {
  const r = await post('/api/auth/verify', { body: { phone, code: '123456', role } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.token;
}

function live(token) {
  const ws = new WebSocket(`ws://localhost:${port}/ws?token=${token}`);
  sockets.push(ws);
  const events = [];
  ws.on('message', (m) => events.push(JSON.parse(String(m))));
  const ready = new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); });
  return { ws, events, ready, has: (type, id) => events.some((e) => e.type === type && (!id || e.consultId === id || e.orderId === id)) };
}

async function consult(id, token) {
  return (await get(`/api/consults/${id}`, { token })).data;
}

before(async () => {
  port = await freePort();
  base = `http://localhost:${port}`;
  proc = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), DATA_DIR: 'memory', AI: 'off', SIM_SPEED: '50', GEO: 'off' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  await waitFor(async () => {
    try { return (await fetch(`${base}/api/health`)).ok; } catch { return false; }
  }, { timeout: 15000, what: `server to start\n${log}` });
});

after(() => {
  for (const s of sockets) try { s.terminate(); } catch { /* ignore */ }
  proc?.kill('SIGTERM');
});

test('health and push key', async () => {
  const h = await get('/api/health');
  assert.equal(h.data.ok, true);
  assert.equal(h.data.ai, false);
  const k = await get('/api/push/key');
  assert.match(k.data.publicKey, /^[A-Za-z0-9_-]{40,}$/);
});

test('auth: otp, wrong code, sign in, me, new user', async () => {
  const otp = await post('/api/auth/otp', { body: { phone: '9000000001', role: 'patient' } });
  assert.deepEqual(otp.data, { sent: true, demoCode: '123456' });
  const bad = await post('/api/auth/verify', { body: { phone: '9000000001', code: '000000' } });
  assert.equal(bad.status, 400);
  const ok = await post('/api/auth/verify', { body: { phone: '9000000001', code: '123456' } });
  assert.equal(ok.data.user.name, 'Ravi');
  assert.equal(ok.data.isNew, false);
  const me = await get('/api/me', { token: ok.data.token });
  assert.equal(me.data.role, 'patient');
  assert.equal((await get('/api/me')).status, 401);

  const fresh = await post('/api/auth/verify', { body: { phone: '9876543210', code: '123456' } });
  assert.equal(fresh.data.isNew, true);
  const upd = await put('/api/me', { token: fresh.data.token, body: { name: 'Sita', age: 41, sex: 'Female', language: 'hi', script: 'native' } });
  assert.equal(upd.data.user.name, 'Sita');
  assert.equal(upd.data.user.language, 'hi');

  const doc = await post('/api/auth/verify', { body: { phone: '9000000100', code: '123456', role: 'doctor' } });
  assert.equal(doc.data.user.name, 'Dr. Suresh Rao');
  const docMe = await get('/api/me', { token: doc.data.token });
  assert.equal(docMe.data.role, 'doctor');
  // patient token cannot use doctor routes
  assert.equal((await get('/api/doctor/home', { token: ok.data.token })).status, 403);
});

test('patient home and history show the seeded past consultation', async () => {
  const t = await signIn('9000000001');
  const home = await get('/api/patient/home', { token: t });
  assert.equal(home.data.patient.name, 'Ravi');
  assert.equal(home.data.doctorsConsulted, 1);
  const hist = await get('/api/patient/history', { token: t });
  assert.equal(hist.data.doctors[0].doctor.name, 'Dr. Suresh Rao');
  assert.equal(hist.data.doctors[0].consults[0].date, '14 Sep 2026');
});

test('consult lifecycle with a real doctor: intake → requested → ringing → in_call → ended → drafting → sent', async () => {
  const pt = await signIn('9000000001');
  const dt = await signIn('9000000100', 'doctor');
  const doctorLive = live(dt);
  const patientLive = live(pt);
  await Promise.all([doctorLive.ready, patientLive.ready]);
  assert.equal((await put('/api/doctor/online', { token: dt, body: { online: true } })).data.live, true);

  const created = await post('/api/consults', { token: pt, body: { type: 'call', intake: { concern: 'Fever and cold', since: '2 days', fever: '101 °F, measured', also: 'Body pains, a little cough', bpSugar: 'None' } } });
  assert.equal(created.status, 201);
  const id = created.data.id;
  assert.equal(created.data.status, 'intake');
  assert.equal(created.data.doctor.name, 'Dr. Suresh Rao');

  const req = await post(`/api/consults/${id}/consent`, { token: pt, body: { record: true } });
  assert.equal(req.data.status, 'requested');
  await waitFor(() => doctorLive.has('doctor.queue', id), { what: 'doctor.queue' });
  const queue = await get('/api/doctor/requests', { token: dt });
  assert.ok(queue.data.requests.some((r) => r.id === id));

  // Real doctor online: the auto-doctor must not ring on its own.
  await sleep(400);
  assert.equal((await consult(id, pt)).status, 'requested');

  // report upload is seen by the doctor
  const fd = new FormData();
  fd.append('file', new Blob([Buffer.from('fake-jpeg')], { type: 'image/jpeg' }), 'report.jpg');
  fd.append('name', 'Blood test report');
  const rep = await post(`/api/consults/${id}/reports`, { token: pt, form: fd });
  assert.equal(rep.status, 201);
  await waitFor(() => doctorLive.has('report.added', id), { what: 'report.added' });
  const file = await get(`${rep.data.report.url}`, { token: dt });
  assert.equal(file.status, 200);

  const ringing = await post(`/api/doctor/consults/${id}/call`, { token: dt });
  assert.equal(ringing.data.status, 'ringing');
  await waitFor(() => patientLive.has('call.ringing', id), { what: 'call.ringing' });

  // signalling relay: doctor → patient
  doctorLive.ws.send(JSON.stringify({ type: 'rtc', consultId: id, to: 'p_ravi', payload: { kind: 'offer', sdp: 'x' } }));
  await waitFor(() => patientLive.events.some((e) => e.type === 'rtc' && e.from === 'd_suresh' && e.payload.kind === 'offer'), { what: 'rtc relay' });

  const answered = await post(`/api/consults/${id}/answer`, { token: pt });
  assert.equal(answered.data.status, 'in_call');
  await waitFor(() => doctorLive.has('call.answered', id), { what: 'call.answered' });

  const ended = await post(`/api/consults/${id}/end`, { token: dt });
  assert.equal(ended.data.status, 'ended');
  await waitFor(() => patientLive.has('call.ended', id), { what: 'call.ended' });

  const audio = new FormData();
  audio.append('audio', new Blob([Buffer.alloc(2048, 1)], { type: 'audio/webm' }), 'call.webm');
  audio.append('durationSec', '492');
  const drafted = await post(`/api/doctor/consults/${id}/recording`, { token: dt, form: audio });
  assert.equal(drafted.data.status, 'drafting');
  assert.equal(drafted.data.rx.items.length, 2);
  assert.match(drafted.data.summary.text, /Fever and cold/);
  assert.ok(drafted.data.call.recordingUrl);
  assert.equal(drafted.data.call.durationSec, 492);

  const sum = await put(`/api/doctor/consults/${id}/summary`, { token: dt, body: { text: 'Fever and cold for 2 days. No allergies.' } });
  assert.equal(sum.data.summary.text, 'Fever and cold for 2 days. No allergies.');
  const rxv = await post(`/api/doctor/consults/${id}/rx/voice`, { token: dt, form: new FormData() });
  assert.equal(rxv.data.items[0].name, 'Paracetamol');

  const sent = await post(`/api/doctor/consults/${id}/send`, { token: dt, body: { followUp: { days: 3 } } });
  assert.equal(sent.data.status, 'sent');
  assert.ok(sent.data.rx.signedAt);
  await waitFor(() => patientLive.has('rx.ready', id), { what: 'rx.ready' });
  const pdf = await get(sent.data.rx.pdfUrl, { token: pt });
  assert.equal(pdf.status, 200);
  assert.match(pdf.type, /pdf/);
  assert.equal(Buffer.from(pdf.data).subarray(0, 4).toString(), '%PDF');
  // another patient cannot open it
  const other = await signIn('9876500000');
  assert.equal((await get(sent.data.rx.pdfUrl, { token: other })).status, 403);

  const rem = await post(`/api/consults/${id}/reminders`, { token: pt, body: { on: true } });
  assert.deepEqual(rem.data.times, ['08:00', '14:00', '21:00']);
  const appt = await post(`/api/consults/${id}/schedule`, { token: pt, body: {} });
  assert.equal(appt.status, 201);
  const drem = await get('/api/doctor/reminders', { token: dt });
  assert.ok(drem.data.reminders.length >= 1);

  await put('/api/doctor/online', { token: dt, body: { online: false } });
  doctorLive.ws.close();
});

test('doctor suggests another time; patient accepts; missed call; call now', async () => {
  const pt = await signIn('9000000001');
  const dt = await signIn('9000000100', 'doctor');
  const d = live(dt);
  await d.ready;
  await put('/api/doctor/online', { token: dt, body: { online: true } });
  const { data: c } = await post('/api/consults', { token: pt, body: { type: 'call', intake: { concern: 'Headache', since: '1 day' } } });
  await post(`/api/consults/${c.id}/consent`, { token: pt, body: { record: false } });
  const s = await post(`/api/doctor/consults/${c.id}/suggest`, { token: dt, body: { at: new Date(Date.now() + 3600e3).toISOString() } });
  assert.equal(s.data.status, 'suggested');
  const a = await post(`/api/consults/${c.id}/accept-time`, { token: pt });
  assert.equal(a.data.status, 'requested');
  await post(`/api/doctor/consults/${c.id}/call`, { token: dt });
  const miss = await post(`/api/doctor/consults/${c.id}/no-answer`, { token: dt });
  assert.equal(miss.data.status, 'missed');
  // Missed → "I am busy, call me later": the doctor's next slot becomes a suggested time the patient can accept.
  await post(`/api/doctor/consults/${c.id}/call`, { token: dt });
  await post(`/api/doctor/consults/${c.id}/no-answer`, { token: dt });
  const later = await post(`/api/consults/${c.id}/later`, { token: pt });
  assert.equal(later.data.status, 'suggested');
  assert.equal(later.data.suggestedBy, 'patient');
  assert.ok(new Date(later.data.suggestedTime) - Date.now() >= 29 * 60000);
  const ok = await post(`/api/consults/${c.id}/accept-time`, { token: pt });
  assert.equal(ok.data.status, 'requested');
  assert.equal(ok.data.slot, later.data.suggestedTime);
  const again = await post(`/api/consults/${c.id}/callnow`, { token: pt });
  assert.equal(again.data.status, 'requested');
  const cancelled = await post(`/api/consults/${c.id}/cancel`, { token: pt });
  assert.equal(cancelled.data.status, 'cancelled');
  await put('/api/doctor/online', { token: dt, body: { online: false } });
  d.ws.close();
});

test('auto-doctor: no real doctor online → calls, then drafts and signs after the patient ends', async () => {
  const pt = await signIn('9000000001');
  const p = live(pt);
  await p.ready;
  const { data: c } = await post('/api/consults', { token: pt, body: { type: 'call', intake: { concern: 'Fever and cold', since: '2 days' } } });
  await post(`/api/consults/${c.id}/consent`, { token: pt, body: { record: true } });
  await waitFor(async () => (await consult(c.id, pt)).status === 'ringing', { what: 'auto ring' });
  assert.ok(p.has('call.ringing', c.id));
  await post(`/api/consults/${c.id}/answer`, { token: pt });
  await sleep(100);
  const ended = await post(`/api/consults/${c.id}/end`, { token: pt });
  assert.ok(['ended', 'drafting'].includes(ended.data.status));
  const done = await waitFor(async () => { const x = await consult(c.id, pt); return x.status === 'sent' && x; }, { what: 'auto sign' });
  assert.equal(done.rx.items.length, 2);
  assert.ok(done.rx.pdfUrl);
  assert.ok(p.has('rx.ready', c.id));
});

test('auto-doctor: unanswered call becomes missed', async () => {
  const pt = await signIn('9000000001');
  await post('/api/demo/config', { body: { simSpeed: 500 } });
  try {
    const { data: c } = await post('/api/consults', { token: pt, body: { type: 'call', intake: { concern: 'Cough', since: '3 days' } } });
    await post(`/api/consults/${c.id}/consent`, { token: pt, body: { record: true } });
    await waitFor(async () => (await consult(c.id, pt)).status === 'missed', { what: 'missed' });
    await post(`/api/consults/${c.id}/cancel`, { token: pt });
  } finally {
    await post('/api/demo/config', { body: { simSpeed: 50 } });
  }
});

test('visit lifecycle: pending → booked → checked_in → turn → in_room → ended → sent', async () => {
  const pt = await signIn('9000000001');
  const p = live(pt);
  const desk = new WebSocket(`ws://localhost:${port}/ws?desk=1`);
  sockets.push(desk);
  const deskEvents = [];
  desk.on('message', (m) => deskEvents.push(JSON.parse(String(m))));
  await p.ready;
  const hs = await get('/api/hospitals');
  assert.deepEqual(hs.data.hospitals.map((h) => h.name), ['Yashoda Hospitals', 'Apollo Hospitals', 'KIMS Hospitals']);
  assert.match(hs.data.hospitals[2].earliestLabel, /^Tomorrow, 9:00 AM$/);

  const { data: c0 } = await post('/api/consults', { token: pt, body: { type: 'call', intake: { concern: 'Fever and cold', since: '2 days' } } });
  const v = await post('/api/visits', { token: pt, body: { consultId: c0.id, hospitalId: 'h_yashoda' } });
  assert.equal(v.status, 201);
  assert.equal(v.data.type, 'visit');
  assert.equal(v.data.status, 'pending');
  assert.equal(v.data.doctor.name, 'Dr. Anitha Reddy');
  const booked = await waitFor(async () => { const x = await consult(c0.id, pt); return x.status === 'booked' && x; }, { what: 'booked' });
  assert.match(booked.checkinCode, /^AR-\d{4}$/);
  assert.ok(p.has('visit.confirmed', c0.id));

  await post(`/api/visits/${c0.id}/arrived`, { token: pt });
  const today = await get('/api/desk/today');
  assert.ok(today.data.visits.some((x) => x.id === c0.id));
  const lookup = await get(`/api/desk/lookup?code=${booked.checkinCode.slice(3)}`);
  assert.equal(lookup.data.patient.name, 'Ravi');
  const ci = await post('/api/desk/checkin', { body: { code: booked.checkinCode } });
  assert.equal(ci.data.status, 'checked_in');
  await waitFor(() => p.has('visit.checked_in', c0.id), { what: 'visit.checked_in' });
  await waitFor(() => deskEvents.some((e) => e.type === 'visit.checked_in'), { what: 'desk event' });
  await waitFor(async () => (await consult(c0.id, pt)).status === 'turn', { what: 'turn' });
  assert.ok(p.has('visit.turn', c0.id));
  const room = await post(`/api/visits/${c0.id}/turn-consent`, { token: pt, body: { record: true } });
  assert.equal(room.data.status, 'in_room');
  const over = await post(`/api/visits/${c0.id}/over`, { token: pt });
  assert.ok(['ended', 'drafting'].includes(over.data.status));
  const sent = await waitFor(async () => { const x = await consult(c0.id, pt); return x.status === 'sent' && x; }, { what: 'visit sent' });
  assert.ok(sent.rx.pdfUrl);

  // cancel a booked visit
  const { data: v2 } = await post('/api/visits', { token: pt, body: { hospitalId: 'h_kims' } });
  const cv = await post(`/api/consults/${v2.id}/cancel`, { token: pt });
  assert.equal(cv.data.status, 'cancelled');
});

test('order lifecycle: finding → quoted → placed → … → delivered; Kondapur gives store options; cancel', async () => {
  const pt = await signIn('9000000001');
  const p = live(pt);
  await p.ready;
  const fx = await post('/api/demo/fixtures', { body: {} });
  const cid = fx.data.consults.call.sent;

  const o = await post('/api/orders', { token: pt, body: { consultId: cid, location: { lat: 17.4483, lng: 78.3915, label: 'Madhapur, Hyderabad' } } });
  assert.equal(o.status, 201);
  assert.equal(o.data.status, 'finding');
  const q = await waitFor(async () => { const x = (await get(`/api/orders/${o.data.id}`, { token: pt })).data; return x.status === 'quoted' && x; }, { what: 'quoted' });
  assert.equal(q.store.name, 'Sri Sai Medicals');
  assert.deepEqual(q.items.map((i) => [i.name, i.qty, i.price]), [['Paracetamol 650 mg', 9, 45], ['Cetirizine 10 mg', 3, 16]]);
  assert.equal(q.total, 81);

  await post('/api/demo/config', { body: { simSpeed: 2000 } });
  try {
    const placed = await post(`/api/orders/${o.data.id}/place`, { token: pt });
    assert.equal(placed.data.status, 'placed');
    const done = await waitFor(async () => { const x = (await get(`/api/orders/${o.data.id}`, { token: pt })).data; return x.status === 'delivered' && x; }, { what: 'delivered', timeout: 10000 });
    assert.ok(done.timeline.on_way && done.timeline.packed && done.timeline.checked);
  } finally {
    await post('/api/demo/config', { body: { simSpeed: 50 } });
  }

  const k = await post('/api/orders', { token: pt, body: { consultId: cid, address: { house: '12', landmark: 'Near temple', area: 'Kondapur' } } });
  const opts = await waitFor(async () => { const x = (await get(`/api/orders/${k.data.id}`, { token: pt })).data; return x.status === 'options' && x; }, { what: 'options' });
  assert.deepEqual(opts.options.map((x) => [x.store.name, x.total]), [['Apollo Pharmacy', 81], ['Sri Sai Medicals', 65]]);
  const chosen = await post(`/api/orders/${k.data.id}/choose`, { token: pt, body: { storeId: 's_apollo' } });
  assert.equal(chosen.data.status, 'quoted');
  const cancelled = await post(`/api/orders/${k.data.id}/cancel`, { token: pt });
  assert.equal(cancelled.data.status, 'cancelled');
  assert.ok(p.has('order.updated', k.data.id));
});

test('AI fallbacks: voice tasks and typed nurse chat (with language detection)', async () => {
  const pt = await signIn('9000000001');
  const fd = new FormData();
  fd.append('task', 'area');
  const area = await post('/api/ai/voice', { form: fd });
  assert.equal(area.data.text, 'Madhapur, Hyderabad');
  assert.equal(area.data.source, 'fallback');

  const r1 = await post('/api/ai/nurse', { token: pt, body: { history: [{ who: 'nurse', text: 'Cheppandi Ravi garu, em ayyindi?' }], text: 'Rendu rojula nunchi fever, jalubu undi.' } });
  assert.equal(r1.data.reply, 'Ayyo. Fever entha undi, chusara?');
  assert.deepEqual(r1.data.language, { lang: 'te', script: 'latin' });
  const hi = await post('/api/ai/nurse', { token: pt, body: { history: [], text: 'मुझे दो दिन से बुखार है' } });
  assert.deepEqual(hi.data.language, { lang: 'hi', script: 'native' });
  const history = [
    { who: 'nurse', text: 'Cheppandi Ravi garu, em ayyindi?' }, { who: 'patient', text: 'Rendu rojula nunchi fever, jalubu undi.' },
    { who: 'nurse', text: 'Ayyo. Fever entha undi, chusara?' }, { who: 'patient', text: 'Haa, 101 undi.' },
    { who: 'nurse', text: 'Inka emaina unda? Daggu, body pains?' }, { who: 'patient', text: 'Body pains unnayi, konchem daggu kuda.' },
    { who: 'nurse', text: 'BP, sugar lantivi emaina unnaya?' },
  ];
  const done = await post('/api/ai/nurse', { token: pt, body: { history, text: 'Ledu, emi levu.' } });
  assert.equal(done.data.done, true);
  assert.equal(done.data.intake.concern, 'Fever and cold');
  assert.equal(done.data.intake.fever, '101 °F, measured');
  assert.equal(done.data.intake.bpSugar, 'None');
});

test('fixtures give one of every status and demo reset restores the seed', async () => {
  const fx = await post('/api/demo/fixtures', { body: {} });
  assert.equal(Object.keys(fx.data.consults.call).length, 10);
  assert.equal(Object.keys(fx.data.consults.visit).length, 10);
  assert.equal(Object.keys(fx.data.orders).length, 9);
  const c = await get(`/api/consults/${fx.data.consults.visit.checked_in}`, { token: fx.data.tokens.anitha });
  assert.equal(c.data.status, 'checked_in');
  const again = await post('/api/demo/fixtures', { body: {} });
  assert.equal(again.data.consults.call.sent, fx.data.consults.call.sent);
  // drafted/sent fixtures carry a playable recording
  const sent = await get(`/api/consults/${fx.data.consults.call.sent}`, { token: fx.data.tokens.patient });
  assert.match(sent.data.call.recordingUrl, /^\/api\/files\/recording-/);
  // fresh fixtures stay bounded: only the newest two sets are kept
  const pt0 = fx.data.tokens.patient;
  const count = async () => (await get('/api/consults', { token: pt0 })).data.consults.length;
  await post('/api/demo/fixtures', { body: { fresh: true } });
  const two = await count();
  await post('/api/demo/fixtures', { body: { fresh: true } });
  await post('/api/demo/fixtures', { body: { fresh: true } });
  assert.equal(await count(), two);
  // signing out of a shared fixture session does not end it for other reviewers
  await post('/api/auth/signout', { token: pt0 });
  assert.equal((await get('/api/me', { token: pt0 })).status, 200);
  const r = await post('/api/demo/reset');
  assert.equal(r.data.ok, true);
  const pt = await signIn('9000000001');
  assert.equal((await get('/api/consults', { token: pt })).data.consults.length, 1);
});

test('slots stay inside opening hours (9:00 AM to 9:30 PM India time)', async () => {
  const { nextSlot, istParts, fromIst } = await import('../../web/src/ui/format.js');
  const at = (hh, mm) => fromIst(2026, 12, 11, hh, mm);
  const p = (d) => istParts(d);
  assert.deepEqual(p(nextSlot(30, at(18, 5))), { y: 2026, m: 12, d: 11, hh: 18, mm: 45 });
  assert.deepEqual(p(nextSlot(30, at(1, 20))), { y: 2026, m: 12, d: 11, hh: 9, mm: 0 });
  assert.deepEqual(p(nextSlot(30, at(21, 40))), { y: 2026, m: 12, d: 12, hh: 9, mm: 0 });
  assert.deepEqual(p(nextSlot(30, at(21, 0))), { y: 2026, m: 12, d: 11, hh: 21, mm: 30 });
  assert.deepEqual(p(nextSlot(30, at(23, 50), { anyTime: true })), { y: 2026, m: 12, d: 12, hh: 0, mm: 30 });
});

test('voice: markers are stripped from captions; voice is off when AI is off', async () => {
  const { clean, voiceAvailable } = await import('../../server/voice-live.js');
  assert.equal(clean('Khansi unda?<no speech>{pause} ok'), 'Khansi unda? ok');
  if (process.env.AI === 'off') assert.equal(voiceAvailable(), false);
});
