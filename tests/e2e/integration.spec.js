// Integration: two (and three) phones against one real server. Patient phone + doctor phone (+ reception desk)
// are separate browser contexts; everything goes through the real API, websocket events and WebRTC signalling.
// Run: PORT=4300 npx playwright test tests/e2e/integration.spec.js
//
//   A. new patient → intake → callback → real doctor calls over WebRTC → prescription → medicines delivered
//   B. missed call + doctor suggests another time
//   C. auto-doctor (no doctor online)
//   D. hospital visit with the reception desk and Dr. Anitha's room
//   E. cancels and side paths (callback, visit, order, Kondapur store options, no medicines, report asked)
//   F. PWA (production build: manifest, service worker, offline shell, push key)
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { test, expect } from '@playwright/test';
import { API, apiCall, resetDemo, watchErrors } from './helpers.js';

const PORT = Number(process.env.PORT || 4100);
const WEB = `http://localhost:${PORT + 1000}`;
const INTAKE = { concern: 'Fever and cold', since: '2 days', fever: '101 °F, measured', also: 'Body pains, a little cough', bpSugar: 'None', language: 'te' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const PHONE = {
  baseURL: WEB,
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  timezoneId: 'Asia/Kolkata',
  geolocation: { latitude: 17.4483, longitude: 78.3915 },
  permissions: ['geolocation', 'microphone', 'camera', 'notifications'],
};

test.use({ timezoneId: 'Asia/Kolkata' });

// ---------------------------------------------------------------- helpers
const config = (request, data) => apiCall(request, 'POST', '/api/demo/config', { data });
const verify = async (request, role, phone) => (await apiCall(request, 'POST', '/api/auth/verify', { data: { phone, code: '123456', role } })).token;
const getC = (request, token, id) => apiCall(request, 'GET', `/api/consults/${id}`, { token });

/** Every page in the context records its RTCPeerConnections (window.__pcs) and what speechSynthesis says. */
async function instrument(ctx) {
  await ctx.addInitScript(() => {
    const Orig = window.RTCPeerConnection;
    window.__pcs = [];
    if (Orig) {
      const Wrapped = function RTCPeerConnection(...a) { const pc = new Orig(...a); window.__pcs.push(pc); return pc; };
      Wrapped.prototype = Orig.prototype;
      Object.setPrototypeOf(Wrapped, Orig);
      window.RTCPeerConnection = Wrapped;
    }
    window.__spoken = [];
    if (window.speechSynthesis) window.speechSynthesis.speak = (u) => { window.__spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 50); };
  });
}

async function phone(browser, { role, token, user } = {}) {
  const ctx = await browser.newContext(PHONE);
  await instrument(ctx);
  if (role && token) {
    await ctx.addInitScript(([r, t, u]) => {
      localStorage.setItem(`aarogya.token.${r}`, t);
      if (u) localStorage.setItem(`aarogya.user.${r}`, JSON.stringify(u));
    }, [role, token, user || null]);
  }
  const page = await ctx.newPage();
  return { ctx, page, w: watchErrors(page) };
}

/** Patient phone signed in as an existing patient (Ravi by default). */
async function patientPhone(browser, request, phoneNo = '9000000001') {
  const r = await apiCall(request, 'POST', '/api/auth/verify', { data: { phone: phoneNo, code: '123456', role: 'patient' } });
  const p = await phone(browser, { role: 'patient', token: r.token, user: r.user });
  return { ...p, token: r.token };
}

/** Doctor phone: signs in through DocLogin, optionally goes Online on DocHome. Returns the doctor's token. */
async function doctorPhone(browser, phoneNo, { online = true } = {}) {
  const p = await phone(browser);
  const { page } = p;
  await page.goto('/doctor');
  await expect(page).toHaveURL(/\/doctor\/login$/);
  await page.getByTestId('doclogin-phone').fill(phoneNo);
  await page.getByTestId('doclogin-send').click();
  await expect(page.getByTestId('doclogin-demo')).toContainText('123456');
  await page.getByTestId('doclogin-code').fill('123456');
  await page.getByTestId('doclogin-check').click();
  await expect(page).toHaveURL(/\/doctor$/);
  const token = await page.evaluate(() => localStorage.getItem('aarogya.token.doctor'));
  expect(token).toBeTruthy();
  if (online) {
    const toggle = page.getByTestId('dochome-online');
    await expect(toggle).toHaveText('Offline');
    await toggle.click();
    await expect(toggle).toHaveText('Online');
  }
  return { ...p, token };
}

async function rtcConnected(page) {
  return page.evaluate(() => (window.__pcs || []).some((pc) => pc.connectionState === 'connected'
    && pc.getReceivers().some((r) => r.track && r.track.kind === 'audio' && r.track.readyState === 'live')));
}

/** Ravi asks for a callback through the API (intake → consent). */
async function requestCallback(request, token, intake = INTAKE) {
  const c = await apiCall(request, 'POST', '/api/consults', { token, data: { type: 'call', intake } });
  return apiCall(request, 'POST', `/api/consults/${c.id}/consent`, { token, data: { record: true } });
}

/** A finished call through the API: doctor rings, patient answers, doctor ends (draft), doctor sends. */
async function finishedCall(request, pt, dt, { send = true, rx } = {}) {
  const c = await requestCallback(request, pt);
  await apiCall(request, 'POST', `/api/doctor/consults/${c.id}/call`, { token: dt });
  await apiCall(request, 'POST', `/api/consults/${c.id}/answer`, { token: pt });
  await apiCall(request, 'POST', `/api/doctor/consults/${c.id}/recording`, { token: dt });
  if (rx) await apiCall(request, 'PUT', `/api/doctor/consults/${c.id}/rx`, { token: dt, data: rx });
  if (send) await apiCall(request, 'POST', `/api/doctor/consults/${c.id}/send`, { token: dt, data: {} });
  return getC(request, pt, c.id);
}

const cidOf = (page) => page.url().match(/\/(?:c|v)\/(c_[a-z0-9]+)/)[1];
const oidOf = (page) => page.url().match(/\/o\/(o_[a-z0-9]+)/)[1];

function noErrors(...ws) {
  const all = ws.flatMap((w) => w.errors);
  expect(all, all.join('\n')).toEqual([]);
}

test.beforeEach(async ({ request }) => {
  await resetDemo(request);
  await config(request, { autoDoctor: true, simSpeed: 50 });
});

// ================================================================ A
test('A. new patient: sign up → intake → real doctor WebRTC call → prescription → medicines delivered → MainActive', async ({ browser, request }) => {
  test.setTimeout(180_000);
  await config(request, { simSpeed: 2 }); // real ring timeout 30 s: room to answer
  const doc = await doctorPhone(browser, '9000000100');
  const pat = await phone(browser);
  const p = pat.page;
  const d = doc.page;
  const newNo = `7${String(Date.now()).slice(-9)}`;

  // ---- Patient signs up: Language → Login (phone → code → about) → Main
  await p.goto('/');
  await expect(p).toHaveURL(/\/start$/);
  await p.getByTestId('language-en').click();
  await expect(p).toHaveURL(/\/login$/);
  await p.getByTestId('login-phone').fill(newNo);
  await p.getByTestId('login-send').click();
  await expect(p.getByTestId('login-demo-code')).toContainText('123456');
  await p.getByTestId('login-code').fill('123456');
  await p.getByTestId('login-check').click();
  await expect(p.getByRole('heading', { name: 'About you' })).toBeVisible();
  await p.getByTestId('login-name').fill('Meera Rao');
  await p.getByTestId('login-age').fill('29');
  await p.getByTestId('login-sex-female').click();
  await p.getByTestId('login-continue').click();
  await expect(p.getByTestId('home-main')).toBeVisible();
  await expect(p.getByTestId('home-greeting')).toHaveText('Namaste, Meera');
  const pt = await p.evaluate(() => localStorage.getItem('aarogya.token.patient'));

  // ---- Doctor waits on DocRequests (live)
  await d.getByTestId('dochome-start').click();
  await expect(d).toHaveURL(/\/doctor\/requests$/);
  await expect(d.getByTestId('docrequests-row-0')).toContainText('Lakshmi, 52');

  // ---- Talk (scripted) → Handoff → MySummary → Consent → Waiting
  await p.getByTestId('home-talk').click();
  await expect(p).toHaveURL(/\/talk$/);
  await p.goto('/talk?speed=10');
  await expect(p.getByText(/Meera/).first()).toBeVisible();
  await p.waitForURL(/\/c\/c_[a-z0-9]+\/doctor$/, { timeout: 40_000 });
  const cid = cidOf(p);
  await expect(p.getByTestId('handoff-doctor')).toHaveText('Dr. Suresh Rao');
  await p.getByTestId('handoff-summary').click();
  await expect(p).toHaveURL(new RegExp(`/c/${cid}/summary$`));
  await expect(p.getByText('Fever and cold').first()).toBeVisible();
  await p.getByTestId('summary-ok').click();
  await expect(p).toHaveURL(new RegExp(`/c/${cid}/doctor$`));
  await p.getByTestId('handoff-request').click();
  await expect(p).toHaveURL(new RegExp(`/c/${cid}/consent$`));
  await expect(p.getByTestId('consent-fee')).toContainText('₹300');
  await p.getByTestId('consent-agree').click();
  await expect(p).toHaveURL(new RegExp(`/c/${cid}/waiting$`));
  await expect(p.getByTestId('waiting-soon')).toBeVisible(); // a real doctor is online: no auto countdown

  // ---- Doctor sees the request live, opens it, plays the brief, calls
  const row = d.locator('[data-testid^="docrequests-row-"]', { hasText: 'Meera Rao, 29' });
  await expect(row).toBeVisible();
  await expect(row).toContainText('Fever and cold');
  await row.click();
  await expect(d).toHaveURL(new RegExp(`/doctor/c/${cid}$`));
  await expect(d.getByTestId('doctor-headline')).toHaveText('Doctor view · New callback request');
  await d.getByTestId('doctor-brief').click();
  await expect.poll(() => d.evaluate(() => window.__spoken.length)).toBeGreaterThan(0);
  expect(await d.evaluate(() => window.__spoken[0])).toContain('Fever and cold');
  await d.getByTestId('doctor-call').click();
  await expect(d).toHaveURL(new RegExp(`/doctor/c/${cid}/call$`));
  await expect(d.getByTestId('doccall-time')).toHaveText('Ringing…');

  // ---- Patient: Incoming overlay over Waiting → Answer → InCall; both on WebRTC
  const overlay = p.getByTestId('incoming-overlay');
  await expect(overlay).toBeVisible();
  await expect(overlay).toContainText('Dr. Suresh Rao');
  await overlay.getByTestId('incoming-answer').click();
  await expect(p).toHaveURL(new RegExp(`/c/${cid}/call$`));
  await expect(p.getByTestId('incall-screen')).toBeVisible();
  await expect(d.getByTestId('doccall-notes')).toContainText('Recording');
  await expect.poll(() => rtcConnected(p), { timeout: 20_000, message: 'patient WebRTC connected with remote audio' }).toBe(true);
  await expect.poll(() => rtcConnected(d), { timeout: 20_000, message: 'doctor WebRTC connected with remote audio' }).toBe(true);
  // Minimise → Home → back through Profile's ongoing card: the same audio connection carries on.
  expect(await p.evaluate(() => window.__pcs.length)).toBe(1);
  await p.getByTestId('incall-minimise').click();
  await expect(p.getByTestId('home-main')).toBeVisible();
  await p.waitForTimeout(500);
  expect(await rtcConnected(p)).toBe(true);
  await p.getByTestId('home-profile').click();
  await p.getByTestId('profile-ongoing-call').click();
  await expect(p).toHaveURL(new RegExp(`/c/${cid}/call$`));
  await expect(p.getByTestId('incall-screen')).toBeVisible();
  expect(await p.evaluate(() => window.__pcs.length)).toBe(1);
  expect(await rtcConnected(p)).toBe(true);
  await p.waitForTimeout(1000); // a little audio for the recording

  // ---- Doctor ends → DocAfter draft; patient → Preparing
  await d.getByTestId('doccall-end').click();
  await expect(d).toHaveURL(new RegExp(`/doctor/c/${cid}/after$`));
  await expect(d.getByTestId('docafter-summary')).toContainText('Fever and cold', { timeout: 20_000 });
  await expect(p).toHaveURL(new RegExp(`/c/${cid}/preparing$`));
  await expect(p.getByTestId('preparing-open')).toBeDisabled();
  const drafted = await getC(request, doc.token, cid);
  expect(drafted.status).toBe('drafting');
  expect(drafted.call.recordingUrl).toMatch(/^\/api\/files\//);
  expect(drafted.call.durationSec).toBeGreaterThanOrEqual(1);

  // ---- DocRx (spoken) → DocRxEdit tweak → DocPdf → follow-up → Send
  await d.getByTestId('docafter-speak').click();
  await expect(d).toHaveURL(new RegExp(`/doctor/c/${cid}/rx`));
  await d.waitForTimeout(600);
  await d.getByTestId('docrx-done').click();
  await expect(d.getByTestId('docrx-item-0')).toContainText('Paracetamol 650 mg');
  await d.getByTestId('docrx-item-0-edit').click();
  await expect(d).toHaveURL(new RegExp(`/doctor/c/${cid}/rx/0`));
  await d.getByTestId('docrxedit-days-2').click(); // 5 days
  await d.getByTestId('docrxedit-save').click();
  await expect(d).toHaveURL(new RegExp(`/doctor/c/${cid}/rx$`));
  await expect(d.getByTestId('docrx-item-0')).toContainText('5 days');
  await d.getByTestId('docrx-ok').click();
  await expect(d).toHaveURL(new RegExp(`/doctor/c/${cid}/pdf$`));
  await expect(d.getByTestId('prescription-doc')).toContainText('Meera Rao, 29 years');
  await expect(d.getByTestId('prescription-doc')).toContainText('1. Paracetamol 650 mg');
  await d.getByTestId('follow-toggle').click();
  await expect(d.getByTestId('follow-toggle')).toHaveText(/Reminder set: call Meera/);
  await d.getByTestId('pdf-send').click();
  await expect(d.getByTestId('sent-status')).toHaveText('Sent to Meera');

  // ---- Patient: Preparing turns ready → AfterCall
  await expect(p.getByTestId('preparing-open')).toBeEnabled({ timeout: 15_000 });
  await p.getByTestId('preparing-open').click();
  await expect(p).toHaveURL(new RegExp(`/c/${cid}$`));
  await expect(p.getByTestId('aftercall-screen')).toBeVisible();
  await expect(p.getByTestId('result-summary')).not.toHaveText('The doctor has not written a summary yet.');
  await expect(p.getByTestId('result-play')).toBeEnabled();
  await expect(p.getByTestId('result-rx')).toContainText('2 medicines · 5 days');
  await expect(p.getByText('Paracetamol 650 mg')).toBeVisible();

  // ---- Prescription PDF downloads (application/pdf)
  await p.getByTestId('result-rx').click();
  await expect(p).toHaveURL(new RegExp(`/c/${cid}/rx$`));
  await expect(p.getByTestId('prescription-doc')).toContainText('Meera Rao, 29 years');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByTestId('prescription-download').click()]);
  expect(dl.suggestedFilename()).toMatch(/\.pdf$/);
  expect(fs.readFileSync(await dl.path()).subarray(0, 5).toString()).toBe('%PDF-');
  const href = await p.getByTestId('prescription-download').getAttribute('href');
  const resp = await request.get(`${WEB}${href}`);
  expect(resp.ok()).toBeTruthy();
  expect(resp.headers()['content-type']).toContain('application/pdf');
  await p.getByRole('link', { name: 'Back' }).click();
  await expect(p).toHaveURL(new RegExp(`/c/${cid}$`));

  // ---- Set reminder → Buy medicines → Location allow → Finding → Pharmacy → Place → Placed → OrderTrack delivered
  await p.getByTestId('result-set-reminder').click();
  await expect(p.getByTestId('result-reminders')).toBeVisible();
  await p.getByTestId('result-buy').click();
  await expect(p).toHaveURL(new RegExp(`/buy/location\\?cid=${cid}$`));
  await p.getByTestId('location-allow').click();
  await expect(p).toHaveURL(/\/o\/o_[a-z0-9]+\/finding$/);
  const oid = oidOf(p);
  await expect(p.getByTestId('finding-items')).toContainText('Paracetamol 650 mg');
  await expect(p).toHaveURL(new RegExp(`/o/${oid}/confirm$`), { timeout: 15_000 });
  await expect(p.getByTestId('pharmacy-items')).toContainText('Paracetamol 650 mg');
  await config(request, { simSpeed: 200 }); // delivery in seconds
  await p.getByTestId('pharmacy-place').click();
  await expect(p).toHaveURL(new RegExp(`/o/${oid}/placed$`));
  await expect(p.getByTestId('placed-facts')).toContainText('Sri Sai Medicals');
  await p.getByTestId('placed-track').click();
  await expect(p).toHaveURL(new RegExp(`/o/${oid}$`));
  await expect(p.getByTestId('track-delivered')).toHaveAttribute('data-state', 'done', { timeout: 30_000 });
  await p.getByTestId('track-home').click();

  // ---- Home is MainActive with things to do
  await expect(p).toHaveURL(new RegExp(`${WEB}/$`));
  await expect(p.getByTestId('home-active')).toBeVisible();
  await expect(p.getByTestId('home-todo-medicine')).toBeVisible();
  await expect(p.getByTestId('home-todo-left')).toHaveText(/\d+ left/);

  // Doctor side: follow-up reminder exists, request no longer waiting
  const rems = await apiCall(request, 'GET', '/api/doctor/reminders', { token: doc.token });
  expect(rems.reminders.some((x) => x.consultId === cid)).toBe(true);
  const reqs = await apiCall(request, 'GET', '/api/doctor/requests', { token: doc.token });
  expect(reqs.requests.some((x) => x.id === cid)).toBe(false);
  const order = await apiCall(request, 'GET', `/api/orders/${oid}`, { token: pt });
  expect(order.status).toBe('delivered');
  noErrors(pat.w, doc.w);
  await pat.ctx.close();
  await doc.ctx.close();
});

// ================================================================ B
test('B. missed + suggest: patient declines → Missed; doctor DocNoAnswer → Suggest → patient NewTime → accepts', async ({ browser, request }) => {
  test.setTimeout(90_000);
  await config(request, { simSpeed: 2 });
  const doc = await doctorPhone(browser, '9000000100');
  const pat = await patientPhone(browser, request);
  const { page: p } = pat;
  const { page: d } = doc;
  const c = await requestCallback(request, pat.token);
  const cid = c.id;

  await p.goto(`/c/${cid}/waiting`);
  await expect(p.getByTestId('waiting-soon')).toBeVisible();
  await d.goto(`/doctor/c/${cid}`);
  await d.getByTestId('doctor-call').click();
  await expect(d.getByTestId('doccall-time')).toHaveText('Ringing…');

  const overlay = p.getByTestId('incoming-overlay');
  await expect(overlay).toBeVisible();
  await overlay.getByTestId('incoming-decline').click();
  await expect(p).toHaveURL(new RegExp(`/c/${cid}/missed$`));
  await expect(overlay).toHaveCount(0);

  await expect(d).toHaveURL(new RegExp(`/doctor/c/${cid}/no-answer$`));
  await expect(d.getByTestId('docnoanswer-line')).toContainText('Ravi could not take the call');
  expect((await getC(request, pat.token, cid)).status).toBe('missed');

  await d.getByTestId('docnoanswer-suggest').click();
  await expect(d).toHaveURL(new RegExp(`/doctor/c/${cid}/suggest$`));
  await d.getByTestId('docsuggest-slot-0').click();
  await d.getByTestId('docsuggest-send').click();
  await expect(d).toHaveURL(/\/doctor\/requests$/);
  const row = d.locator('[data-testid^="docrequests-row-"]', { hasText: 'Ravi, 34' });
  await expect(row).toContainText(/Callback · you suggested \d{1,2}:\d{2} [AP]M/);

  // Patient's Missed screen follows the consult to NewTime by itself.
  await expect(p).toHaveURL(new RegExp(`/c/${cid}/new-time$`), { timeout: 10_000 });
  await expect(p.getByTestId('newtime-time')).toHaveText(/^(Today|Tomorrow), \d{1,2}:\d{2} [AP]M$/);
  await p.getByTestId('newtime-ok').click();
  await expect(p).toHaveURL(new RegExp(`/c/${cid}/waiting$`));
  await expect(p.getByTestId('waiting-slot')).toBeVisible();
  const after = await getC(request, pat.token, cid);
  expect(after.status).toBe('requested');
  expect(after.slot).toBe(after.suggestedTime);
  await expect(row).not.toContainText('you suggested');
  await row.click();
  await expect(d.getByTestId('doctor-sub')).toContainText(/Said yes to \d{1,2}:\d{2} [AP]M/);
  noErrors(pat.w, doc.w);
  await pat.ctx.close();
  await doc.ctx.close();
});

// ================================================================ C
test('C. auto-doctor: nobody online → callback rings by itself → answer → end → Preparing → AfterCall', async ({ browser, request }) => {
  test.setTimeout(90_000);
  await config(request, { simSpeed: 5, autoDoctor: true }); // rings ~2 s after the request, 6 s to answer
  const pat = await patientPhone(browser, request);
  const { page: p } = pat;
  const c = await apiCall(request, 'POST', '/api/consults', { token: pat.token, data: { type: 'call', intake: INTAKE } });
  await p.goto(`/c/${c.id}/consent`);
  await p.getByTestId('consent-agree').click();
  await expect(p).toHaveURL(new RegExp(`/c/${c.id}/waiting$`));
  await expect(p.getByTestId('waiting-countdown')).toBeVisible();
  const overlay = p.getByTestId('incoming-overlay');
  await expect(overlay).toBeVisible({ timeout: 10_000 });
  await expect(overlay).toContainText('Dr. Suresh Rao');
  await overlay.getByTestId('incoming-answer').click();
  await expect(p.getByTestId('incall-screen')).toBeVisible();
  await expect(p.getByTestId('incall-timer')).toHaveText(/^00:0\d$/);
  await expect(p.getByTestId('incall-standin')).toContainText('no doctor is online');
  // No real doctor: no WebRTC connection is attempted.
  await p.waitForTimeout(1200);
  expect(await p.evaluate(() => window.__pcs.length)).toBe(0);
  await p.getByTestId('incall-end').click();
  await expect(p).toHaveURL(new RegExp(`/c/${c.id}/preparing$`));
  await expect(p.getByTestId('preparing-step-recorded')).toContainText('Demo call');
  await expect(p.getByTestId('preparing-step-summary')).toHaveAttribute('data-done', 'true', { timeout: 10_000 });
  await expect(p.getByTestId('preparing-open')).toBeEnabled({ timeout: 15_000 });
  await p.getByTestId('preparing-rate-5').click();
  await expect(p.getByTestId('preparing-rated')).toBeVisible();
  await p.getByTestId('preparing-open').click();
  await expect(p.getByTestId('aftercall-screen')).toBeVisible();
  await expect(p.getByTestId('result-summary')).toContainText('Rest and drink plenty of fluids');
  await expect(p.getByTestId('result-rx')).toContainText('2 medicines');
  const done = await getC(request, pat.token, c.id);
  expect(done.status).toBe('sent');
  expect(done.rating).toBe(5);
  expect(done.rx.pdfUrl).toMatch(/^\/api\/files\//);
  noErrors(pat.w);
  await pat.ctx.close();
});

// ================================================================ D
test('D. hospital: AfterCall → Yashoda → booked → reached → desk checks in → Queue → Turn → InVisit → Anitha Room → RoomPdf → VisitDone', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const suresh = await verify(request, 'doctor', '9000000100');
  const pat = await patientPhone(browser, request);
  const prev = await finishedCall(request, pat.token, suresh);
  expect(prev.status).toBe('sent');
  const anitha = await doctorPhone(browser, '9000000101');
  await anitha.ctx.addInitScript(() => { window.__AAROGYA_ROOM_NOTES_MS = 1500; }); // notes every 1.5 s, not 30 s
  const desk = await phone(browser);
  const { page: p } = pat;
  const { page: d } = anitha;
  const k = desk.page;

  await k.goto('/desk');
  await expect(k.getByTestId('reception-today')).toBeVisible();

  // ---- Patient books the visit from AfterCall
  await p.goto(`/c/${prev.id}`);
  await expect(p.getByTestId('aftercall-screen')).toBeVisible();
  await p.getByTestId('result-hospital').click();
  await expect(p).toHaveURL(new RegExp(`/visit/hospitals\\?cid=${prev.id}`));
  const yashoda = p.getByTestId('hospital-pick-0');
  await expect(yashoda).toContainText('Yashoda Hospitals');
  await expect(yashoda).toContainText('Dr. Anitha Reddy');
  await p.getByTestId('hospital-pick-1').click();
  await yashoda.click();
  await expect(yashoda).toHaveAttribute('aria-pressed', 'true');
  await config(request, { simSpeed: 2 }); // hospital confirms in ~2 s: see the pending screen
  await p.getByTestId('hospital-request').click();
  await expect(p).toHaveURL(/\/v\/c_[a-z0-9]+\/pending$/);
  const vid = cidOf(p);
  expect(vid).not.toBe(prev.id); // a new visit consult follows the finished call
  await expect(p).toHaveURL(new RegExp(`/v/${vid}$`), { timeout: 15_000 });
  await expect(p.getByRole('heading', { name: 'Your visit is booked' })).toBeVisible();
  const booked = await getC(request, pat.token, vid);
  expect(booked.status).toBe('booked');
  expect(booked.doctorId).toBe('d_anitha');
  const code = booked.checkinCode;

  // Desk list shows the booking live.
  await expect(k.getByTestId(`reception-row-${code}`)).toContainText('Not arrived');

  // ---- I have reached → CheckIn QR
  await p.getByTestId('visit-booked-reached').click();
  await expect(p).toHaveURL(new RegExp(`/v/${vid}/checkin$`));
  await expect(p.getByTestId('checkin-code')).toHaveText(code);
  await expect(p.getByTestId('checkin-qr')).toBeVisible();
  await expect(k.getByTestId(`reception-row-${code}`)).toContainText('At the desk');

  // ---- Desk types the code → checks in → patient Queue live → Turn
  await config(request, { simSpeed: 1.5 }); // turn ~7 s after check-in
  await k.getByTestId('reception-code').fill(code);
  await k.getByTestId('reception-find').click();
  await expect(k.getByTestId('reception-card')).toContainText('Ravi, 34');
  await k.getByTestId('reception-checkin').click();
  await expect(k.getByTestId('reception-checked')).toHaveText('Checked in · send to Room 204');
  await expect(k.getByTestId(`reception-row-${code}`)).toContainText('Checked in · next');
  await expect(p).toHaveURL(new RegExp(`/v/${vid}/queue$`), { timeout: 10_000 });
  await expect(p.getByRole('heading', { name: 'You are checked in' })).toBeVisible();
  // Dr. Anitha's queue shows the patient at the hospital.
  await d.goto('/doctor/requests');
  const arow = d.locator('[data-testid^="docrequests-row-"]', { hasText: 'Ravi, 34' });
  await expect(arow).toContainText('At the hospital');
  await expect(p).toHaveURL(new RegExp(`/v/${vid}/turn$`), { timeout: 20_000 });
  await expect(p.getByText('It is your turn')).toBeVisible();

  // ---- Turn: consent → InVisit
  await p.getByTestId('turn-record').click();
  await expect(p).toHaveURL(new RegExp(`/v/${vid}/room$`));
  await expect(p.getByTestId('invisit-status')).toContainText('Aarogya is taking notes');

  // ---- Doctor: Room → Start notes → RoomLive → End → RoomPdf → Send
  await arow.click();
  await expect(d).toHaveURL(new RegExp(`/doctor/room/${vid}`));
  await d.goto(`/doctor/room/${vid}`);
  await expect(d.getByTestId('room-header')).toContainText("Doctor's app");
  await d.getByTestId('room-start-notes').click();
  await expect(d).toHaveURL(new RegExp(`/doctor/room/${vid}/live$`));
  await expect(d.getByTestId('roomlive-notes')).toContainText('Fever and cold', { timeout: 20_000 });
  await expect(d.getByTestId('roomlive-rx')).toContainText('Paracetamol 650 mg');
  await d.getByTestId('roomlive-end').click();
  await expect(d).toHaveURL(new RegExp(`/doctor/room/${vid}/pdf$`));
  await expect(d.getByTestId('prescription-doc')).toContainText('Ravi, 34 years');
  // Patient phone leaves the room screen when the doctor ends.
  await expect(p).toHaveURL(new RegExp(`/c/${vid}/preparing$`), { timeout: 10_000 });
  await d.getByTestId('pdf-send').click();
  await expect(d.getByTestId('sent-status')).toHaveText('Sent to Ravi');

  // ---- Patient: VisitDone
  await expect(p.getByTestId('preparing-open')).toBeEnabled({ timeout: 15_000 });
  await p.getByTestId('preparing-open').click();
  await expect(p.getByTestId('visitdone-screen')).toBeVisible();
  await expect(p.getByTestId('result-when')).toContainText('Hospital visit');
  await expect(p.getByTestId('result-when')).toContainText('Room 204');
  await expect(p.getByTestId('result-rx')).toContainText('2 medicines');
  await expect(k.getByTestId(`reception-row-${code}`)).toContainText('Done');
  const v = await getC(request, pat.token, vid);
  expect(v.status).toBe('sent');
  expect(v.call.recordingUrl).toMatch(/^\/api\/files\//);
  noErrors(pat.w, anitha.w, desk.w);
  for (const x of [pat, anitha, desk]) await x.ctx.close();
});

// ================================================================ E
test.describe('E. cancels and side paths', () => {
  test('cancel a callback: doctor queue drops it live', async ({ browser, request }) => {
    const doc = await doctorPhone(browser, '9000000100');
    const pat = await patientPhone(browser, request);
    const c = await requestCallback(request, pat.token);
    await doc.page.goto('/doctor/requests');
    const row = doc.page.locator('[data-testid^="docrequests-row-"]', { hasText: 'Ravi, 34' });
    await expect(row).toBeVisible();
    await pat.page.goto(`/c/${c.id}/waiting`);
    await pat.page.getByTestId('waiting-cancel').click();
    await expect(pat.page).toHaveURL(new RegExp(`/c/${c.id}/cancel$`));
    await pat.page.getByTestId('cancel-callback-confirm').click();
    await expect(pat.page).toHaveURL(new RegExp(`${WEB}/$`));
    await expect(row).toHaveCount(0);
    expect((await getC(request, pat.token, c.id)).status).toBe('cancelled');
    // The doctor's detail page shows the cancel.
    await doc.page.goto(`/doctor/c/${c.id}`);
    await expect(doc.page.getByTestId('doctor-call')).toHaveText('The patient cancelled');
    noErrors(pat.w, doc.w);
    await pat.ctx.close();
    await doc.ctx.close();
  });

  test('cancel a hospital visit: desk list drops it live', async ({ browser, request }) => {
    const pat = await patientPhone(browser, request);
    const desk = await phone(browser);
    const c = await apiCall(request, 'POST', '/api/consults', { token: pat.token, data: { type: 'call', intake: INTAKE } });
    const v = await apiCall(request, 'POST', '/api/visits', { token: pat.token, data: { consultId: c.id, hospitalId: 'h_yashoda' } });
    await expect.poll(async () => (await getC(request, pat.token, v.id)).status).toBe('booked');
    const { checkinCode: code } = await getC(request, pat.token, v.id);
    await desk.page.goto('/desk');
    await expect(desk.page.getByTestId(`reception-row-${code}`)).toBeVisible();
    await pat.page.goto(`/v/${v.id}`);
    await pat.page.getByTestId('visit-booked-cancel').click();
    await expect(pat.page).toHaveURL(new RegExp(`/v/${v.id}/cancel$`));
    await pat.page.getByTestId('cancel-visit-confirm').click();
    await expect.poll(async () => (await getC(request, pat.token, v.id)).status).toBe('cancelled');
    await expect(desk.page.getByTestId(`reception-row-${code}`)).toHaveCount(0);
    await desk.page.getByTestId('reception-code').fill(code);
    await desk.page.getByTestId('reception-find').click();
    await expect(desk.page.getByTestId('reception-other')).toHaveText('This booking was cancelled');
    noErrors(pat.w, desk.w);
    await pat.ctx.close();
    await desk.ctx.close();
  });

  test('cancel an order before it is packed; Kondapur address gives StoreOptions', async ({ browser, request }) => {
    test.setTimeout(90_000);
    const suresh = await verify(request, 'doctor', '9000000100');
    const pat = await patientPhone(browser, request);
    const { page: p } = pat;
    const c = await finishedCall(request, pat.token, suresh);
    await config(request, { simSpeed: 5 }); // store checked after 12 s, packed after 60 s

    // Order 1: allow location → placed → cancel
    await p.goto(`/c/${c.id}`);
    await p.getByTestId('result-buy').click();
    await p.getByTestId('location-allow').click();
    await expect(p).toHaveURL(/\/o\/o_[a-z0-9]+\/confirm$/, { timeout: 15_000 });
    const oid = oidOf(p);
    await p.getByTestId('pharmacy-place').click();
    await expect(p).toHaveURL(new RegExp(`/o/${oid}/placed$`));
    await p.getByTestId('placed-cancel').click();
    await p.getByTestId('cancel-order-confirm').click();
    await expect.poll(async () => (await apiCall(request, 'GET', `/api/orders/${oid}`, { token: pat.token })).status).toBe('cancelled');
    await p.goto(`/o/${oid}`);
    await expect(p.getByTestId('track-cancelled')).toBeVisible();

    // Order 2: deny → Address in Kondapur → StoreOptions → the store with both
    await p.goto(`/buy/location?cid=${c.id}`);
    await p.getByTestId('location-deny').click();
    await expect(p).toHaveURL(/\/buy\/address/);
    await p.getByTestId('address-house').fill('2-48, 1st floor');
    await p.getByTestId('address-landmark').fill('Near the water tank');
    await p.getByTestId('address-area').fill('Kondapur, Hyderabad');
    await p.getByTestId('address-submit').click();
    await expect(p).toHaveURL(/\/o\/o_[a-z0-9]+\/stores$/, { timeout: 15_000 });
    await expect(p.getByTestId('stores-pick-s_srisai')).toContainText('no Cetirizine today');
    await p.getByTestId('stores-pick-s_apollo').click();
    await expect(p).toHaveURL(/\/o\/o_[a-z0-9]+\/confirm$/);
    await expect(p.getByTestId('pharmacy-total')).toHaveText('₹81');
    await p.getByTestId('pharmacy-place').click();
    await expect(p).toHaveURL(/\/o\/o_[a-z0-9]+\/placed$/);
    await expect(p.getByTestId('placed-facts')).toContainText('Apollo Pharmacy');
    noErrors(pat.w);
    await pat.ctx.close();
  });

  test('no medicines: DocNoRx → Send → patient AfterCall shows no prescription', async ({ browser, request }) => {
    const doc = await doctorPhone(browser, '9000000100');
    const pat = await patientPhone(browser, request);
    const c = await finishedCall(request, pat.token, doc.token, { send: false });
    expect(c.status).toBe('drafting');
    await pat.page.goto(`/c/${c.id}/preparing`);
    await expect(pat.page.getByTestId('preparing-open')).toBeDisabled();
    const d = doc.page;
    await d.goto(`/doctor/c/${c.id}/after`);
    await d.getByTestId('docafter-norx').click();
    await expect(d).toHaveURL(new RegExp(`/doctor/c/${c.id}/no-rx$`));
    await d.getByTestId('docnorx-send').click();
    await expect(d.getByTestId('sent-status')).toHaveText('Sent to Ravi');
    const p = pat.page;
    await expect(p.getByTestId('preparing-open')).toBeEnabled({ timeout: 10_000 });
    await p.getByTestId('preparing-open').click();
    await expect(p.getByTestId('aftercall-screen')).toBeVisible();
    await expect(p.getByTestId('result-rx')).toContainText('No medicines');
    await expect(p.getByTestId('result-buy')).toHaveCount(0);
    await expect(p.getByTestId('result-set-reminder')).toHaveCount(0);
    await p.getByTestId('result-rx').click();
    await expect(p.getByTestId('prescription-doc')).toBeVisible();
    await expect(p.getByTestId('prescription-doc')).not.toContainText('Paracetamol');
    await expect(p.getByTestId('prescription-buy')).toHaveCount(0);
    const done = await getC(request, pat.token, c.id);
    expect(done.rx.noMedicines).toBe(true);
    expect(done.rx.items).toEqual([]);
    noErrors(pat.w, doc.w);
    await pat.ctx.close();
    await doc.ctx.close();
  });

  test('doctor asks for a report → patient adds one → doctor sees it live', async ({ browser, request }) => {
    const doc = await doctorPhone(browser, '9000000100');
    const pat = await patientPhone(browser, request);
    const c = await requestCallback(request, pat.token);
    const p = pat.page;
    const d = doc.page;
    await p.goto(`/c/${c.id}/waiting`);
    await expect(p.getByTestId('waiting-report-asked')).toHaveCount(0);
    await d.goto(`/doctor/c/${c.id}`);
    await expect(d.getByTestId('doctor-reports')).toHaveText('Reports from the patient (0)');
    await d.getByTestId('doctor-reports').click();
    await d.getByTestId('docreports-ask').click();
    await expect(d.getByTestId('docreports-asked')).toBeVisible();
    await expect(p.getByTestId('waiting-report-asked')).toHaveText('Dr. Suresh Rao asked for a report.');
    await p.getByTestId('waiting-add-report').click();
    await expect(p).toHaveURL(new RegExp(`/reports/add\\?cid=${c.id}`));
    await p.getByTestId('addreport-file-input').setInputFiles({ name: 'blood-test.png', mimeType: 'image/png', buffer: PNG });
    await expect(p.getByTestId('addreport-count')).toHaveText('Added (1)');
    await expect(d.getByTestId('docreports-item-0')).toBeVisible();
    await d.getByRole('link', { name: 'Back' }).click();
    await expect(d.getByTestId('doctor-reports')).toHaveText('Reports from the patient (1)');
    await p.getByTestId('addreport-done').click();
    await expect(p).toHaveURL(new RegExp(`/c/${c.id}/waiting$`));
    noErrors(pat.w, doc.w);
    await pat.ctx.close();
    await doc.ctx.close();
  });
});

// ================================================================ F
test.describe('F. PWA (production build)', () => {
  const PROD_PORT = PORT + 2000;
  const PROD = `http://localhost:${PROD_PORT}`;
  let server;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    const root = path.resolve('.');
    execSync('npx vite build', { cwd: root, stdio: 'pipe' }); // ~2 s; never test a stale web/dist
    server = spawn(process.execPath, ['server/index.js'], {
      cwd: root, env: { ...process.env, PORT: String(PROD_PORT), NODE_ENV: 'production', DATA_DIR: 'memory', AI: 'off', GEO: 'off' }, stdio: 'ignore',
    });
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(`${PROD}/api/health`)).ok) return; } catch { /* starting */ }
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error('production server did not start');
  });

  test.afterAll(() => { if (server) server.kill('SIGTERM'); });

  test('manifest, service worker, offline shell, push key', async ({ browser, request }) => {
    const res = await request.get(`${PROD}/manifest.webmanifest`);
    expect(res.ok()).toBeTruthy();
    const m = await res.json();
    expect(m).toMatchObject({ name: 'Aarogya', short_name: 'Aarogya', start_url: '/', display: 'standalone', theme_color: '#0B9E3A' });
    for (const icon of m.icons) {
      const r = await request.get(`${PROD}${icon.src}`);
      expect(r.ok(), icon.src).toBeTruthy();
      expect(r.headers()['content-type']).toContain('image/png');
    }
    expect(m.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);
    const html = await (await request.get(`${PROD}/`)).text();
    expect(html).toContain('manifest.webmanifest');

    const key = await (await request.get(`${PROD}/api/push/key`)).json();
    expect(key.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    const key2 = await (await request.get(`${PROD}/api/push/key`)).json();
    expect(key2.publicKey).toBe(key.publicKey);

    const ctx = await browser.newContext({ ...PHONE, baseURL: PROD });
    const page = await ctx.newPage();
    const w = watchErrors(page);
    await page.goto('/start');
    await expect(page.getByRole('heading', { name: 'Choose your language' })).toBeVisible();
    const sw = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      return { scope: reg.scope, script: reg.active && reg.active.scriptURL };
    });
    expect(sw.scope).toBe(`${PROD}/`);
    expect(sw.script).toBe(`${PROD}/sw.js`);
    // The SW takes control (clientsClaim) — then the shell works with the network off.
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    // Server gone (phone offline): the service worker serves the app shell from its precache.
    server.kill('SIGTERM');
    await new Promise((r) => server.once('exit', r));
    server = null;
    await expect.poll(async () => { try { await fetch(`${PROD}/api/health`); return 'up'; } catch { return 'down'; } }).toBe('down');
    await page.goto('/start');
    await expect(page.getByRole('heading', { name: 'Choose your language' })).toBeVisible();
    await page.goto('/doctor/login');
    await expect(page.getByText('Aarogya for doctors')).toBeVisible();
    const errs = w.errors.filter((e) => !/Failed to fetch|NetworkError|ERR_CONNECTION_REFUSED|ERR_INTERNET_DISCONNECTED/.test(e));
    expect(errs, errs.join('\n')).toEqual([]);
    await ctx.close();
  });
});
