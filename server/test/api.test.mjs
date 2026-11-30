// API test for accounts, per-doctor scoping and the patient side. Needs no key and no dependencies.
// Starts `node server/index.js` on port 3101 with a fresh temporary DATA_DIR and no SARVAM_API_KEY.
//   node server/test/api.test.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.join(here, '..');
const PORT = 3101;
const BASE = `http://127.0.0.1:${PORT}/api`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aarogya-test-'));

let pass = 0;
let fail = 0;
function check(name, ok, info) {
  if (ok) pass += 1;
  else {
    fail += 1;
    console.log(`FAIL ${name}${info !== undefined ? ` -> ${typeof info === 'string' ? info : JSON.stringify(info).slice(0, 300)}` : ''}`);
  }
}

async function call(method, url, { token, body, headers = {} } = {}) {
  const res = await fetch(BASE + url, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* empty body */
  }
  return { status: res.status, body: json, headers: res.headers };
}
const get = (url, opts) => call('GET', url, opts);
const post = (url, body, opts = {}) => call('POST', url, { ...opts, body: body ?? {} });

// ---------- unit checks (in this process) ----------
async function unitChecks() {
  process.env.DATA_DIR = 'memory';
  const { mergeCheckinFindings } = await import('../routes/checkin.js');
  const st = (outs) => outs.reduce((log, out) => mergeCheckinFindings(log, out), { status: null, missedDoses: null, feeling: null, sideEffect: null, detail: null }).status;
  check('unit: side effect beats taken', st([{ status: 'taken', side_effect: 'nausea after the tablet' }]) === 'side_effect');
  check('unit: feeling worse beats taken', st([{ status: 'taken', feeling: 'worse' }]) === 'worse');
  check('unit: missed doses beat taken', st([{ status: 'taken', missed_doses: true }]) === 'missed');
  check('unit: side effect beats missed', st([{ status: 'missed', missed_doses: true }, { status: 'taken', side_effect: 'rash' }]) === 'side_effect');
  check('unit: worse is never lowered', st([{ status: 'worse' }, { status: 'taken', feeling: 'same' }]) === 'worse');
  check('unit: plain taken stays taken', st([{ status: 'taken', missed_doses: false, feeling: 'better' }]) === 'taken');

  const { doseTimes } = await import('../routes/patient.js');
  const dt = (t) => doseTimes(t).join(',');
  check('unit: twice', dt('1 tablet twice a day after food') === 'morning,night');
  check('unit: BD', dt('500 mg BD') === 'morning,night');
  check('unit: 2 times', dt('2 times a day') === 'morning,night');
  check('unit: thrice', dt('1 tablet thrice daily') === 'morning,afternoon,night');
  check('unit: TDS', dt('10 ml TDS') === 'morning,afternoon,night');
  check('unit: once after lunch', dt('1 tablet once a day after lunch') === 'afternoon');
  check('unit: once at bedtime', dt('once at bedtime') === 'night');
  check('unit: once after dinner', dt('1 tablet once daily after dinner') === 'night');
  check('unit: once', dt('1 tablet once a day') === 'morning');
  check('unit: 1-0-1', dt('1-0-1 after food') === 'morning,night');
  check('unit: 0-1-0', dt('0-1-0') === 'afternoon');
  check('unit: 1-1-1', dt('1-1-1') === 'morning,afternoon,night');

  const store = await import('../store.js');
  store.loadStore();
  const db = store.getDb();
  check('unit: seeded doctors have hashed PINs', db.doctors.every((d) => d.pin?.salt && d.pin?.hash && !JSON.stringify(d).includes('"1234"')));
  check('unit: routeDoctor picks the less busy GM doctor (seed)', store.routeDoctor('General Medicine', 'hi-IN')?.id === 'd_gm');
  const fresh = { id: 'd_unit_new', name: 'Dr. Test New', department: 'General Medicine', languages: ['en-IN'], mode: 'in_clinic', nameLocal: {}, createdAt: new Date().toISOString() };
  db.doctors.push(fresh);
  check('unit: routeDoctor sends the next GM patient to a new doctor', store.routeDoctor('General Medicine', 'hi-IN')?.id === 'd_unit_new');
  check('unit: doctorForDepartment uses routing', store.doctorForDepartment('General Medicine')?.id === 'd_unit_new');
  const now = new Date().toISOString();
  db.visits.push({ id: 'v_u1', doctorId: 'd_unit_new', createdAt: now }, { id: 'v_u2', doctorId: 'd_unit_new', createdAt: now });
  check('unit: routeDoctor balances by visits in 12 h', store.routeDoctor('General Medicine')?.id === 'd_gm');
  const enA = { id: 'd_ent_a', name: 'Dr. A', department: 'ENT', createdAt: new Date(Date.now() - 1000).toISOString() };
  db.doctors.push(enA);
  check('unit: ties go to the newest sign-up', store.routeDoctor('ENT')?.id === 'd_ent_a');
  check('unit: unknown department -> null', store.routeDoctor('Astrology') === null);
}

// ---------- HTTP checks ----------
async function httpChecks() {
  // health + CORS
  let r = await get('/health');
  check('health', r.status === 200 && r.body.ok === true && r.body.voiceAI === false, r.body);
  r = await call('OPTIONS', '/queue');
  check('CORS allows Authorization', r.status === 204 && /authorization/i.test(r.headers.get('access-control-allow-headers') || ''));

  // public doctor list
  r = await get('/doctors');
  check('GET /doctors lists 11 seeded doctors', r.status === 200 && r.body.length === 11, r.body?.length);
  check('GET /doctors has no PIN fields', !JSON.stringify(r.body).match(/pin|salt|hash/i));
  check('GET /doctors shape', r.body.every((d) => d.id && d.name && d.department && Array.isArray(d.languages)));

  // 401 without a token
  for (const [m, u] of [
    ['GET', '/queue'], ['GET', '/visits/v_seed_sunita'], ['POST', '/visits/v_seed_sunita/played'], ['POST', '/visits/v_seed_sunita/feedback'],
    ['POST', '/visits/v_seed_sunita/prescriptions'], ['GET', '/patients/9000000102'], ['GET', '/alerts'], ['POST', '/alerts/al_seed_1/resolve'],
    ['GET', '/prescriptions'], ['GET', '/urgent-count'], ['GET', '/me'], ['POST', '/me/dose'], ['POST', '/me/checkin/answer'], ['POST', '/me/ring/later'],
    ['POST', '/checkin/start'], ['GET', '/doctor/me'],
  ]) {
    r = await call(m, u, m === 'POST' ? { body: {} } : {});
    check(`401 without token: ${m} ${u}`, r.status === 401, r.status);
  }
  r = await get('/queue', { token: 'f'.repeat(64) });
  check('401 with an unknown token', r.status === 401);
  r = await get('/queue', { token: 'not-a-token' });
  check('401 with a malformed token', r.status === 401);

  // doctor login
  r = await post('/doctor/login', { doctorId: 'd_gm', pin: '0000' });
  check('login wrong PIN -> 401', r.status === 401, r);
  r = await post('/doctor/login', { doctorId: 'd_gm', pin: '1234' });
  check('login d_gm', r.status === 200 && /^[0-9a-f]{64}$/.test(r.body.token) && r.body.doctor.id === 'd_gm' && !('pin' in r.body.doctor), r.body);
  const gm = r.body.token;
  r = await post('/doctor/login', { name: 'kavita deshpande', pin: '1234' });
  check('login by typed name', r.status === 200 && r.body.doctor.id === 'd_gyn', r.body);
  const gyn = r.body.token;
  r = await post('/doctor/login', { doctorId: 'd_cardio', pin: '1234' });
  const cardio = r.body.token;
  r = await get('/doctor/me', { token: gm });
  check('GET /doctor/me', r.status === 200 && r.body.doctor.id === 'd_gm');

  // queue scoping + order
  const ids = async (tok) => (await get('/queue', { token: tok })).body;
  const qGm = await ids(gm);
  const qGyn = await ids(gyn);
  const qCardio = await ids(cardio);
  check('queue: d_gm sees only d_gm visits', qGm.length === 3 && qGm.every((v) => ['v_seed_basavaraj_today', 'v_seed_basavaraj_old', 'v_seed_sunita_past'].includes(v.visitId)), qGm.map((v) => v.visitId));
  check('queue: d_gyn sees only Sunita today', qGyn.length === 1 && qGyn[0].visitId === 'v_seed_sunita', qGyn.map((v) => v.visitId));
  check('queue: two doctors never share a visit', !qGm.some((a) => qGyn.some((b) => b.visitId === a.visitId)));
  const sorted = (q) => q.every((v, i) => i === 0 || Number(q[i - 1].urgent) > Number(v.urgent) || (q[i - 1].urgent === v.urgent && q[i - 1].createdAt >= v.createdAt));
  check('queue sorted (urgent first, then newest)', sorted(qGm) && sorted(qCardio) && qCardio[0]?.urgent === true);

  // visits scoping
  r = await get('/visits/v_seed_sunita', { token: gyn });
  check('own visit -> 200 with brief', r.status === 200 && typeof r.body.brief === 'string' && r.body.doctor?.id === 'd_gyn', r.status);
  r = await get('/visits/v_seed_sunita', { token: gm });
  check("another doctor's visit -> 404", r.status === 404);
  r = await post('/visits/v_seed_basavaraj_today/played', {}, { token: gyn });
  check("played on another doctor's visit -> 404", r.status === 404);
  r = await post('/visits/v_seed_basavaraj_today/feedback', { accurate: true }, { token: gyn });
  check("feedback on another doctor's visit -> 404", r.status === 404);
  r = await post('/visits/v_seed_basavaraj_today/prescriptions', { medicine: 'X', dose: 'once', days: 3 }, { token: gyn });
  check("prescribe on another doctor's visit -> 404", r.status === 404);
  r = await post('/visits/v_seed_basavaraj_today/played', {}, { token: gm });
  check('played on own visit', r.status === 200 && r.body.briefPlayed === true);
  r = await post('/visits/v_seed_basavaraj_today/feedback', { accurate: false, note: 'age is 69' }, { token: gm });
  check('feedback on own visit', r.status === 200 && r.body.feedback.accurate === false);

  // patient history: only while the patient has a visit with this doctor; other doctors' visits labelled
  r = await get('/patients/9000000102', { token: gyn });
  const past = r.body?.visits?.find((v) => v.visitId === 'v_seed_sunita_past');
  check('patient history for own patient', r.status === 200 && r.body.visits.length === 2, r.status);
  check("history labels another doctor's visit", past?.doctorName === 'Dr. Meera Iyer' && past?.mine === false);
  r = await get('/patients/9000000101', { token: gyn });
  check("patient without a visit with me -> 404", r.status === 404);
  r = await get('/patients/9000000102', { token: cardio });
  check('cardio cannot open Sunita', r.status === 404);

  // alerts
  r = await get('/alerts', { token: gm });
  check('alerts: d_gm sees the seeded alert', r.status === 200 && r.body.some((a) => a.id === 'al_seed_1'));
  r = await get('/alerts', { token: gyn });
  check('alerts: d_gyn sees none', r.status === 200 && r.body.length === 0, r.body);
  r = await post('/alerts/al_seed_1/resolve', {}, { token: gyn });
  check("resolve another doctor's alert -> 404", r.status === 404);
  r = await post('/alerts/al_seed_1/resolve', {}, { token: gm });
  check('resolve own alert', r.status === 200 && r.body.resolved === true);

  // prescriptions (doctor-only, scoped)
  r = await get('/prescriptions', { token: gm });
  check('prescriptions scoped to d_gm', r.status === 200 && r.body.map((x) => x.id).sort().join() === 'rx_seed_iron,rx_seed_metformin', r.body?.map?.((x) => x.id));
  r = await get('/prescriptions', { token: gyn });
  check('prescriptions: d_gyn has none', r.status === 200 && r.body.length === 0);
  r = await post('/visits/v_seed_sunita/prescriptions', { medicine: 'Test tablet', dose: '1-0-1', days: 5 }, { token: gyn });
  check('prescribe on own visit', r.status === 200 && r.body.id && r.body.patientId === '9000000102');
  const gynRx = r.body.id;
  r = await get('/prescriptions', { token: gyn });
  check('new prescription listed for d_gyn only', r.body.length === 1 && r.body[0].id === gynRx);

  // urgent count
  r = await get('/urgent-count', { token: gyn });
  check('urgent-count', r.status === 200 && r.body.count === 2 && r.body.items.length === 2, r.body);
  check('urgent-count has token + department only', r.body.items.every((i) => Object.keys(i).sort().join() === 'department,token' && i.token && i.department));

  // doctor sign-up
  r = await post('/doctor/signup', { name: 'Asha Kulkarni', department: 'Astrology', languages: ['en-IN'], pin: '4321' });
  check('signup bad department -> 400', r.status === 400);
  r = await post('/doctor/signup', { name: 'Asha Kulkarni', department: 'ENT', languages: ['en-IN'], pin: '43210' });
  check('signup 5-digit PIN -> 400', r.status === 400);
  r = await post('/doctor/signup', { name: 'Asha Kulkarni', department: 'ENT', languages: ['en-IN'], pin: '43a1' });
  check('signup non-digit PIN -> 400', r.status === 400);
  r = await post('/doctor/signup', { name: '   ', department: 'ENT', languages: ['en-IN'], pin: '4321' });
  check('signup empty name -> 400', r.status === 400);
  r = await post('/doctor/signup', { name: 'Asha Kulkarni', department: 'ENT', languages: ['en-IN', 'kn-IN', 'bogus'], pin: '4321' });
  const asha = r.body?.doctor;
  check('signup ok', r.status === 200 && /^[0-9a-f]{64}$/.test(r.body.token) && /^d_[0-9a-f]+$/.test(asha?.id), r.body);
  check('signup adds "Dr." and keeps valid languages', asha?.name === 'Dr. Asha Kulkarni' && asha.languages.join() === 'en-IN,kn-IN' && asha.mode === 'in_clinic' && asha.gender === null, asha);
  const ashaTok = r.body.token;
  r = await get('/queue', { token: ashaTok });
  check('new doctor starts with an empty queue', r.status === 200 && r.body.length === 0);
  r = await get('/doctors');
  check('new doctor is listed', r.body.some((d) => d.id === asha.id));
  r = await post('/doctor/login', { doctorId: asha.id, pin: '4321' });
  check('new doctor can log in', r.status === 200);
  r = await post('/doctor/signup', { name: 'Dr Ravi Joshi', department: 'Neurology', languages: [], pin: '1111' });
  check('signup "Dr X" normalised', r.body?.doctor?.name === 'Dr. Ravi Joshi' && r.body.doctor.languages.join() === 'en-IN', r.body?.doctor);

  // patient OTP + login
  r = await post('/patient/otp', { phone: '12345' });
  check('otp bad phone -> 400', r.status === 400 && r.body.error === 'bad_phone');
  r = await post('/patient/otp', { phone: '+91 90000 00102' });
  check('otp returns a 4-digit demo code', r.status === 200 && /^\d{4}$/.test(r.body.demoCode), r.body);
  const code = r.body.demoCode;
  r = await post('/patient/login', { phone: '9000000102', code: code === '0000' ? '0001' : '0000' });
  check('login wrong code -> 401', r.status === 401);
  r = await post('/patient/login', { phone: '9000000102', code });
  check('patient login', r.status === 200 && /^[0-9a-f]{64}$/.test(r.body.token) && r.body.patient.name === 'Sunita Verma', r.body);
  const sunita = r.body.token;
  r = await post('/patient/login', { phone: '9000000102', code });
  check('a code works once', r.status === 401);

  // /me
  r = await get('/me', { token: sunita });
  const me = r.body;
  check('/me 200', r.status === 200);
  check('/me never includes the brief', !JSON.stringify(me).includes('"brief"') && !JSON.stringify(me).includes('Hindi speaker'));
  check('/me patient', me.patient?.name === 'Sunita Verma' && me.patient.phone === '9000000102' && me.patient.language === 'hi-IN', me.patient);
  check('/me openVisit', me.openVisit?.visitId === 'v_seed_sunita' && me.openVisit.token === 'GY-008' && me.openVisit.doctor?.id === 'd_gyn' && me.openVisit.departmentLocal && 'mode' in me.openVisit && 'urgent' in me.openVisit, me.openVisit);
  const iron = me.medicines?.find((m) => m.prescriptionId === 'rx_seed_iron');
  check('/me iron medicine', iron && iron.times.join() === 'morning,night' && iron.days === 10 && iron.dayNumber >= 6 && iron.dayNumber <= 8, iron);
  check('/me today statuses valid', me.medicines.every((m) => m.today.every((t) => m.times.includes(t.slot) && ['due', 'taken', 'missed', 'upcoming'].includes(t.status))));
  check('/me prescriptions', me.prescriptions.some((p) => p.prescriptionId === 'rx_seed_iron' && p.active) && me.prescriptions.some((p) => p.prescriptionId === gynRx));
  check('/me visits', me.visits.length === 2 && me.visits.every((v) => v.visitId && v.date && v.department && v.departmentLocal && v.doctorName && v.reasonLine), me.visits);
  check('/me nextCheckin', me.nextCheckin && ['rx_seed_iron', gynRx].includes(me.nextCheckin.prescriptionId) && !Number.isNaN(Date.parse(me.nextCheckin.dueAt)), me.nextCheckin);
  check('/me ringing null', me.ringing === null);

  // doses
  r = await post('/me/dose', { prescriptionId: 'rx_seed_iron', slot: 'night', status: 'taken' }, { token: sunita });
  check('mark night dose taken', r.status === 200 && r.body.status === 'taken' && /^\d{4}-\d{2}-\d{2}$/.test(r.body.date), r.body);
  r = await get('/me', { token: sunita });
  const ironNight = r.body.medicines.find((m) => m.prescriptionId === 'rx_seed_iron').today.find((t) => t.slot === 'night');
  check('/me shows the marked dose', !ironNight || ironNight.status === 'taken', ironNight);
  r = await post('/me/dose', { prescriptionId: 'rx_seed_iron', slot: 'afternoon', status: 'taken' }, { token: sunita });
  check('dose for a slot the medicine does not have -> 400', r.status === 400);
  r = await post('/me/dose', { prescriptionId: 'rx_seed_iron', slot: 'night', status: 'maybe' }, { token: sunita });
  check('dose bad status -> 400', r.status === 400);
  r = await post('/me/dose', { prescriptionId: 'rx_seed_metformin', slot: 'night', status: 'taken' }, { token: sunita });
  check("dose on someone else's prescription -> 404", r.status === 404);

  // tokens do not cross sides
  r = await get('/queue', { token: sunita });
  check('patient token on doctor route -> 401', r.status === 401);
  r = await get('/me', { token: gm });
  check('doctor token on /me -> 401', r.status === 401);

  // unknown phone: empty patient
  r = await post('/patient/otp', { phone: '9876543210' });
  const code2 = r.body.demoCode;
  r = await post('/patient/login', { phone: '9876543210', code: code2 });
  const newbie = r.body?.token;
  check('unknown phone signs in', r.status === 200 && r.body.patient.name === null && r.body.patient.phone === '9876543210', r.body);
  r = await get('/me', { token: newbie });
  check('/me for an empty patient', r.status === 200 && r.body.openVisit === null && r.body.medicines.length === 0 && r.body.visits.length === 0 && r.body.nextCheckin === null && r.body.ringing === null, r.body);

  // check-in start auth (no key -> 503 once authorised)
  r = await post('/checkin/start', { prescriptionId: 'rx_seed_iron' }, { token: gyn });
  check("doctor check-in on another doctor's prescription -> 404", r.status === 404);
  r = await post('/checkin/start', { prescriptionId: 'rx_seed_iron' }, { token: gm });
  check('doctor check-in, no key -> 503', r.status === 503 && r.body.error === 'key_not_set', r);
  r = await post('/checkin/start', { prescriptionId: 'rx_seed_iron' }, { token: sunita });
  check('patient check-in, no key -> 503', r.status === 503);
  r = await post('/checkin/start', { prescriptionId: 'rx_seed_metformin' }, { token: sunita });
  check("patient check-in on someone else's prescription -> 404", r.status === 404);
  r = await post('/checkin/turn', { sessionId: 'x', text: 'hi' }, { token: sunita });
  check('check-in turn, no key -> 503', r.status === 503);

  // ringing
  r = await post('/demo/ring', { phone: '123' });
  check('ring bad phone -> 400', r.status === 400);
  r = await post('/demo/ring', { phone: '9123456780' });
  check('ring unknown patient -> 404', r.status === 404);
  r = await post('/demo/ring', { phone: '9000000102', prescriptionId: 'rx_seed_metformin' });
  check("ring with someone else's prescription -> 404", r.status === 404);
  r = await post('/demo/ring', { phone: '9000000102' });
  check('ring picks the newest active prescription', r.status === 200 && r.body.ringing?.prescriptionId === gynRx && r.body.ringing.checkinId, r.body);
  r = await post('/demo/ring', { phone: '9000000102', prescriptionId: 'rx_seed_iron' });
  check('ring a chosen prescription', r.status === 200 && r.body.ringing.prescriptionId === 'rx_seed_iron');
  r = await get('/me', { token: sunita });
  check('/me shows ringing', r.body.ringing?.prescriptionId === 'rx_seed_iron' && r.body.ringing.checkinId);
  r = await post('/me/checkin/answer', { prescriptionId: 'rx_seed_iron' }, { token: sunita });
  check('answer without key -> 503', r.status === 503 && r.body.error === 'key_not_set');
  r = await post('/me/checkin/answer', { prescriptionId: 'rx_seed_metformin' }, { token: sunita });
  check("answer someone else's prescription -> 404", r.status === 404);
  r = await get('/me', { token: sunita });
  check('ring stays after a 503 answer', r.body.ringing?.prescriptionId === 'rx_seed_iron');
  r = await post('/me/ring/later', {}, { token: sunita });
  check('ring later', r.status === 200 && r.body.ringing === null);
  r = await get('/me', { token: sunita });
  check('/me ringing cleared', r.body.ringing === null);

  // store keeps only hashes
  const file = fs.readFileSync(path.join(dataDir, `store-${PORT}.json`), 'utf8');
  check('store has no raw tokens', ![gm, gyn, sunita, ashaTok].some((t) => file.includes(t)));
  check('store has token hashes', JSON.parse(file).tokens.length >= 5);

  // logout
  r = await post('/doctor/logout', {}, { token: cardio });
  check('doctor logout', r.status === 200);
  r = await get('/queue', { token: cardio });
  check('logged-out token -> 401', r.status === 401);
  r = await post('/patient/logout', {}, { token: newbie });
  r = await get('/me', { token: newbie });
  check('patient logout', r.status === 401);

  // demo reset clears tokens and pending codes (and the signed-up doctor)
  r = await post('/patient/otp', { phone: '9000000102' });
  const pending = r.body.demoCode;
  r = await post('/demo/reset', {});
  check('demo reset', r.status === 200);
  r = await get('/queue', { token: gm });
  check('reset clears doctor tokens', r.status === 401);
  r = await get('/me', { token: sunita });
  check('reset clears patient tokens', r.status === 401);
  r = await post('/patient/login', { phone: '9000000102', code: pending });
  check('reset clears pending codes', r.status === 401);
  r = await get('/doctors');
  check('reset removes signed-up doctors', r.body.length === 11);
  r = await post('/doctor/login', { doctorId: 'd_gm', pin: '1234' });
  check('login works after reset', r.status === 200);

  // rate limits (last: they lock this IP for a minute)
  const statuses = [];
  for (let i = 0; i < 5; i += 1) statuses.push((await post('/doctor/login', { doctorId: 'd_neuro', pin: String(9000 + i) })).status);
  r = await post('/doctor/login', { doctorId: 'd_neuro', pin: '9999' });
  check('5 wrong PINs -> 429', statuses.slice(0, 4).every((s) => s === 401) && r.status === 429 && r.body.error === 'too_many_attempts' && r.headers.get('retry-after'), { statuses, last: r.status });
  r = await post('/doctor/login', { doctorId: 'd_neuro', pin: '1234' });
  check('locked doctor: right PIN also 429', r.status === 429);
  r = await post('/doctor/login', { doctorId: 'd_pulmo', pin: '0000' });
  check('locked IP: other doctor also 429', r.status === 429);

  r = await post('/patient/otp', { phone: '9000000103' });
  const code3 = r.body.demoCode;
  const otpStatuses = [];
  for (let i = 0; i < 6; i += 1) otpStatuses.push((await post('/patient/login', { phone: '9000000103', code: String((Number(code3) + 1 + i) % 10000).padStart(4, '0') })).status);
  check('wrong OTP codes -> 429', otpStatuses.includes(429) && otpStatuses.at(-1) === 429, otpStatuses);
  r = await post('/patient/login', { phone: '9000000103', code: code3 });
  check('locked phone: right code also 429', r.status === 429);
}

// ---------- run ----------
let server;
async function main() {
  await unitChecks();
  server = spawn(process.execPath, [path.join(serverDir, 'index.js')], {
    // No model or speech provider at all (empty values also stop server/index.js reading them from .env).
    env: {
      ...process.env, PORT: String(PORT), DATA_DIR: dataDir, CLINIC_TZ_OFFSET_MIN: '330',
      SARVAM_API_KEY: '', LLM_PROVIDER: '', OPENAI_API_KEY: '', OPENAI_MODEL: '', AWS_ACCESS_KEY_ID: '', AWS_SECRET_ACCESS_KEY: '', AWS_SESSION_TOKEN: '', TTS_PROVIDER: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  let up = false;
  for (let i = 0; i < 60 && !up; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    up = await fetch(`${BASE}/health`).then((r) => r.ok, () => false);
  }
  if (!up) {
    console.log('server did not start:\n' + log);
    fail += 1;
    return;
  }
  await httpChecks();
  if (/\[error\]/.test(log)) check('server logged no errors', false, log.split('\n').filter((l) => l.includes('[error]')).join('\n'));
}

main()
  .catch((err) => {
    fail += 1;
    console.log('FAIL (exception)', err?.stack || err);
  })
  .finally(() => {
    server?.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  });
