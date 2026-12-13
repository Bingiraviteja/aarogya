// doctor-queue flow: DocLogin, DocHome, DocRequests, Doctor, DocPast, DocReports, DocSuggest, DocReminders, DocEarnings.
// Run: PORT=4160 npx playwright test tests/e2e/doctor-queue.spec.js
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { API, apiCall, signIn, resetDemo, fixtures, watchErrors } from './helpers.js';
import { nextSlot } from '../../web/src/ui/format.js';

const INTAKE = { concern: 'Fever and cold', since: '2 days', fever: '101 °F, measured', also: 'Body pains, a little cough', bpSugar: 'None', language: 'te' };
// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function patientToken(request) {
  const r = await apiCall(request, 'POST', '/api/auth/verify', { data: { phone: '9000000001', code: '123456', role: 'patient' } });
  return r.token;
}
async function doctorToken(request, phone = '9000000100') {
  const r = await apiCall(request, 'POST', '/api/auth/verify', { data: { phone, code: '123456', role: 'doctor' } });
  return r.token;
}

/** Ravi asks for a callback (status requested). Auto-doctor is switched off so the request stays in the queue. */
async function raviRequests(request, { autoDoctor = false } = {}) {
  await apiCall(request, 'POST', '/api/demo/config', { data: { autoDoctor } });
  const pt = await patientToken(request);
  const c = await apiCall(request, 'POST', '/api/consults', { token: pt, data: { type: 'call', intake: INTAKE } });
  await apiCall(request, 'POST', `/api/consults/${c.id}/consent`, { token: pt, data: { record: true } });
  return { cid: c.id, pt };
}

async function uploadReport(request, cid, pt, name = 'Blood test report') {
  const res = await request.post(`${API}/api/consults/${cid}/reports`, {
    headers: { Authorization: `Bearer ${pt}` },
    multipart: { file: { name: 'report.png', mimeType: 'image/png', buffer: PNG }, name },
  });
  expect(res.ok()).toBeTruthy();
  return res.json();
}

test.beforeEach(async ({ request }) => {
  await resetDemo(request);
  await apiCall(request, 'POST', '/api/demo/config', { data: { autoDoctor: true } });
});

test.describe('DocLogin', () => {
  test('known doctor: phone → code (send again, change number, wrong code) → DocHome, no registration', async ({ page }) => {
    const w = watchErrors(page);
    await page.goto('/doctor');
    await expect(page).toHaveURL(/\/doctor\/login$/); // guard
    await expect(page.getByText('Aarogya for doctors')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your phone number' })).toBeVisible();
    await expect(page.getByText('Patients are called from the app, your number stays private.')).toBeVisible();

    await page.getByTestId('doclogin-send').click();
    await expect(page.getByRole('alert')).toContainText('10-digit');

    await page.getByTestId('doclogin-phone').fill('9000000100');
    await page.getByTestId('doclogin-send').click();
    await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
    await expect(page.getByTestId('doclogin-demo')).toContainText('123456');

    await page.getByTestId('doclogin-resend').click();
    await expect(page.getByTestId('doclogin-demo')).toContainText('Sent again');

    await page.getByTestId('doclogin-change').click();
    await expect(page.getByRole('heading', { name: 'Your phone number' })).toBeVisible();
    await expect(page.getByTestId('doclogin-phone')).toHaveValue('9000000100');
    await page.getByTestId('doclogin-send').click();

    await page.getByTestId('doclogin-code').fill('111111');
    await page.getByTestId('doclogin-check').click();
    await expect(page.getByRole('alert')).toContainText('not right');

    await page.getByTestId('doclogin-code').fill('123456');
    await page.getByTestId('doclogin-check').click();
    await expect(page).toHaveURL(/\/doctor$/);
    await expect(page.getByRole('heading', { name: 'Dr. Suresh Rao' })).toBeVisible();
    // the one 400 is the wrong code we typed on purpose
    expect(w.errors.filter((e) => !/status of 400/.test(e))).toEqual([]);
  });

  test('new doctor: registration → validation → submit (auto-verified) → DocHome', async ({ page, request }) => {
    const phone = `98${String(Date.now()).slice(-8)}`;
    await page.goto('/doctor/login');
    await page.getByTestId('doclogin-phone').fill(phone);
    await page.getByTestId('doclogin-send').click();
    await page.getByTestId('doclogin-code').fill('123456');
    await page.getByTestId('doclogin-check').click();
    await expect(page.getByRole('heading', { name: 'Your registration' })).toBeVisible();
    await expect(page.getByText('It is printed on every prescription you sign.')).toBeVisible();
    await expect(page.getByTestId('doclogin-spec')).toHaveValue('General Physician');

    await page.getByTestId('doclogin-name').fill('Priya Sharma');
    await page.getByTestId('doclogin-submit').click();
    await expect(page.getByRole('alert')).toContainText('registration number');

    await page.getByTestId('doclogin-reg').fill('TSMC/FMR/09999');
    await page.getByTestId('doclogin-council').fill('Telangana');
    await page.getByTestId('doclogin-submit').click();
    await expect(page).toHaveURL(/\/doctor$/);
    await expect(page.getByRole('heading', { name: 'Dr. Priya Sharma' })).toBeVisible();
    // empty queue for a new doctor
    await expect(page.getByTestId('dochome-waiting')).toHaveText('No patients waiting');

    const token = await doctorToken(request, phone);
    const me = await apiCall(request, 'GET', '/api/me', { token });
    expect(me.user).toMatchObject({ name: 'Dr. Priya Sharma', regNo: 'TSMC/FMR/09999', council: 'Telangana Medical Council', verified: true });

    // DocRequests empty state
    await page.getByTestId('dochome-start').click();
    await expect(page.getByTestId('docrequests-empty')).toBeVisible();
    await expect(page.getByText('No requests right now')).toBeVisible();
  });
});

test.describe('DocHome', () => {
  test('online toggle drives auto-doctor, live counts, rows and tabs', async ({ page, request }) => {
    const w = watchErrors(page);
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const dt = await doctorToken(request);
    await page.goto('/doctor');
    await expect(page.getByRole('heading', { name: 'Dr. Suresh Rao' })).toBeVisible();
    await expect(page.getByText(/^Good (morning|afternoon|evening)$/)).toBeVisible();
    // seed: Lakshmi waiting
    await expect(page.getByTestId('dochome-waiting')).toHaveText('1 patient waiting');
    await expect(page.getByTestId('dochome-longest')).toHaveText(/Longest wait is \d+ minutes?|under a minute/);
    await expect(page.getByTestId('dochome-requests')).toContainText('1 callback');
    await expect(page.getByTestId('dochome-reminders')).toContainText(/Follow-up call with Lakshmi at \d+:\d\d (AM|PM)/);
    await expect(page.getByTestId('dochome-reminders-count')).toHaveText('1');
    await expect(page.getByTestId('dochome-earnings')).toContainText('9 consultations today');
    await expect(page.getByTestId('dochome-earnings-total')).toHaveText('₹4,200');

    // Offline (seed) → Online
    const toggle = page.getByTestId('dochome-online');
    await expect(toggle).toHaveText('Offline');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveText('Online');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await apiCall(request, 'GET', '/api/doctor/home', { token: dt })).live).toBe(true);

    // With the real doctor live, auto-doctor stays away: Ravi's request waits in the queue, counts update live.
    const { cid } = await raviRequests(request, { autoDoctor: true });
    await expect(page.getByTestId('dochome-waiting')).toHaveText('2 patients waiting');
    await expect(page.getByTestId('dochome-requests-count')).toHaveText('2');
    await expect(page.getByTestId('dochome-requests')).toContainText('2 callbacks');
    await page.waitForTimeout(1500); // auto-call would fire after 0.2 s at SIM_SPEED=50
    const pt = await patientToken(request);
    expect((await apiCall(request, 'GET', `/api/consults/${cid}`, { token: pt })).status).toBe('requested');

    // Online → Offline: server knows; auto-doctor takes the next request.
    await toggle.click();
    await expect(toggle).toHaveText('Offline');
    await expect.poll(async () => (await apiCall(request, 'GET', '/api/doctor/home', { token: dt })).doctor.online).toBe(false);
    const second = await raviRequests(request, { autoDoctor: true });
    await expect.poll(async () => (await apiCall(request, 'GET', `/api/consults/${second.cid}`, { token: pt })).status, { timeout: 8000 }).not.toBe('requested');

    // Rows and tabs
    await page.getByTestId('dochome-requests').click();
    await expect(page).toHaveURL(/\/doctor\/requests$/);
    await page.goBack();
    await page.getByTestId('dochome-reminders').click();
    await expect(page).toHaveURL(/\/doctor\/reminders$/);
    await page.goBack();
    await page.getByTestId('dochome-earnings').click();
    await expect(page).toHaveURL(/\/doctor\/earnings$/);
    await page.goBack();
    await page.getByTestId('dochome-start').click();
    await expect(page).toHaveURL(/\/doctor\/requests$/);
    await page.goto('/doctor');
    for (const [tab, url] of [['requests', /\/doctor\/requests$/], ['reminders', /\/doctor\/reminders$/], ['earnings', /\/doctor\/earnings$/]]) {
      await page.getByTestId(`doctabs-${tab}`).click();
      await expect(page).toHaveURL(url);
      await page.goto('/doctor');
    }
    await page.getByTestId('doctabs-home').click();
    await expect(page).toHaveURL(/\/doctor$/);
    await expect(page.getByTestId('doctabs-home')).toHaveAttribute('aria-current', 'page');
    expect(w.errors).toEqual([]);
  });
});

test.describe('DocRequests', () => {
  test('live queue, longest wait first; call → Doctor; back → DocHome', async ({ page, request }) => {
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    await page.goto('/doctor/requests');
    await expect(page.getByRole('heading', { name: 'Patients waiting' })).toBeVisible();
    await expect(page.getByText('1 request · longest wait first')).toBeVisible();
    await expect(page.getByTestId('docrequests-row-0')).toContainText('Lakshmi, 52');
    await expect(page.getByTestId('docrequests-row-0')).toContainText('Next');
    await expect(page.getByTestId('docrequests-row-0')).toContainText('Tired and weak for a week');
    await expect(page.getByTestId('docrequests-kind-0')).toHaveText(/Callback · waiting \d+ min/);

    const { cid } = await raviRequests(request);
    await expect(page.getByText('2 requests · longest wait first')).toBeVisible();
    await expect(page.getByTestId('docrequests-row-1')).toContainText('Ravi, 34');
    await expect(page.getByTestId('docrequests-row-1')).toContainText('Fever and cold for 2 days');
    await expect(page.getByTestId('docrequests-kind-1')).toHaveText('Callback · waiting 0 min');
    await expect(page.getByTestId('docrequests-row-1')).not.toContainText('Next');
    await expect(page.getByText('Tap a patient to hear their concern before you call.')).toBeVisible();

    await page.getByTestId('docrequests-row-1').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}$`));
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(/\/doctor\/requests$/);
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(/\/doctor$/);
  });

  test('hospital patient → Room (Dr. Anitha)', async ({ page, request }) => {
    await signIn(page, request, { role: 'doctor', phone: '9000000101' });
    await page.goto('/doctor/requests');
    await expect(page.getByTestId('docrequests-row-0')).toContainText('Farah, 29');
    await expect(page.getByTestId('docrequests-row-0')).toContainText('Headache and body ache, 3 days');
    await expect(page.getByTestId('docrequests-kind-0')).toHaveText('At the hospital · checked in just now');
    await page.getByTestId('docrequests-row-0').click();
    await expect(page).toHaveURL(/\/doctor\/room\/c_farah$/);
  });
});

test.describe('Doctor', () => {
  test('facts, play the brief, past + reports counts (live), place a call → DocCall', async ({ page, request }) => {
    const w = watchErrors(page);
    await page.addInitScript(() => {
      window.__spoken = [];
      const orig = window.speechSynthesis;
      const fake = {
        speak(u) { window.__spoken.push({ text: u.text, lang: u.lang }); setTimeout(() => u.onend && u.onend(), 300); },
        cancel() {}, getVoices: () => (orig && orig.getVoices ? orig.getVoices() : []), pause() {}, resume() {},
      };
      Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
    });
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const { cid, pt } = await raviRequests(request);
    await page.goto(`/doctor/c/${cid}`);
    await expect(page.getByTestId('doctor-headline')).toHaveText('Doctor view · New callback request');
    await expect(page.getByRole('heading', { name: 'Ravi, 34' })).toBeVisible();
    await expect(page.getByTestId('doctor-sub')).toContainText('speaks Telugu');
    // A brief is always made now (96e0413): the paragraph shows, the short facts sit in a fold.
    await expect(page.getByRole('heading', { name: 'Brief from Aarogya' })).toBeVisible();
    await expect(page.getByTestId('doctor-brief-text')).toContainText('Fever and cold for 2 days');
    await page.getByText('Short facts', { exact: true }).click();
    for (const t of ['Fever and cold', '2 days', '101 °F, measured', 'Body pains, a little cough']) await expect(page.getByText(t, { exact: true })).toBeVisible();
    await expect(page.getByTestId('doctor-brief')).toContainText(/Spoken summary · \d+ seconds/);

    await page.getByTestId('doctor-brief').click();
    await expect(page.getByTestId('doctor-brief')).toHaveAttribute('aria-pressed', 'true');
    const spoken = await page.evaluate(() => window.__spoken);
    expect(spoken[0].text).toContain('Ravi, 34. Fever and cold for 2 days');
    expect(spoken[0].lang).toBe('en-IN');
    await expect(page.getByTestId('doctor-brief')).toHaveAttribute('aria-pressed', 'false');

    await expect(page.getByTestId('doctor-past')).toHaveText('Past consultations (1)');
    await expect(page.getByTestId('doctor-reports')).toHaveText('Reports from the patient (0)');
    await uploadReport(request, cid, pt);
    await expect(page.getByTestId('doctor-reports')).toHaveText('Reports from the patient (1)');

    await page.getByTestId('doctor-past').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/past$`));
    await page.goBack();
    await page.getByTestId('doctor-reports').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/reports$`));
    await page.goBack();
    await page.getByTestId('doctor-suggest').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/suggest$`));
    await page.goBack();

    await page.getByTestId('doctor-call').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/call$`));
    expect((await apiCall(request, 'GET', `/api/consults/${cid}`, { token: pt })).status).toBe('ringing');
    // coming back while it rings offers "Back to the call"
    await page.goto(`/doctor/c/${cid}`);
    await expect(page.getByTestId('doctor-call')).toHaveText('Back to the call');
    await expect(page.getByTestId('doctor-suggest')).toHaveCount(0);
    expect(w.errors.filter((e) => !/rtc|getUserMedia|NotAllowed|NotFound/i.test(e))).toEqual([]);
  });

  test('cancelled request disables the call; finished consult opens the result; visit redirects to Room', async ({ page, request }) => {
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const { cid, pt } = await raviRequests(request);
    await apiCall(request, 'POST', `/api/consults/${cid}/cancel`, { token: pt });
    await page.goto(`/doctor/c/${cid}`);
    await expect(page.getByTestId('doctor-call')).toHaveText('The patient cancelled');
    await expect(page.getByTestId('doctor-call')).toBeDisabled();

    const fx = await fixtures(request);
    await page.goto(`/doctor/c/${fx.consults.call.sent}`);
    await expect(page.getByTestId('doctor-open')).toHaveText('Open the consultation');
    await page.getByTestId('doctor-open').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${fx.consults.call.sent}/pdf$`));
  });
});

test.describe('DocPast', () => {
  test('earlier consultation with summary and recording; back → Doctor', async ({ page, request }) => {
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const { cid } = await raviRequests(request);
    await page.goto(`/doctor/c/${cid}/past`);
    await expect(page.getByRole('heading', { name: 'Past consultations' })).toBeVisible();
    await expect(page.getByText('Ravi, 34 · 1 earlier')).toBeVisible();
    const card = page.getByTestId('docpast-item-0');
    await expect(card).toContainText('14 Sep 2026 · call');
    await expect(card).toContainText('6 min');
    await expect(card).toContainText('Dr. Suresh Rao · General Physician');
    await expect(card).toContainText('Stomach upset for 1 day after eating outside. No fever. Advised ORS and light food. No medicines.');
    await expect(card).toContainText('Call recording');
    await expect(card).toContainText('6:02');
    await expect(page.getByText('No allergies or regular medicines on record.')).toBeVisible();
    await expect(page.getByText('You see past consultations only for patients waiting for you.')).toBeVisible();
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}$`));
  });

  test('first-time patient shows the empty card', async ({ page, request }) => {
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    await page.goto('/doctor/c/c_lakshmi/past');
    await expect(page.getByText('Lakshmi, 52 · none earlier')).toBeVisible();
    await expect(page.getByTestId('docpast-empty')).toBeVisible();
  });
});

test.describe('DocReports', () => {
  test('empty → ask for a report (patient told) → upload shows live → open full', async ({ page, request, context }) => {
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const { cid, pt } = await raviRequests(request);
    await page.goto(`/doctor/c/${cid}/reports`);
    await expect(page.getByRole('heading', { name: 'Reports from the patient' })).toBeVisible();
    await expect(page.getByTestId('docreports-empty')).toContainText('No reports yet');
    await expect(page.getByText('Ravi can add a photo or file before or during the call. It shows here at once.')).toBeVisible();

    await page.getByTestId('docreports-ask').click();
    await expect(page.getByTestId('docreports-asked')).toHaveText('Asked. Aarogya is telling Ravi to add his report.');
    await expect(page.getByTestId('docreports-ask')).toHaveCount(0);
    expect((await apiCall(request, 'GET', `/api/consults/${cid}`, { token: pt })).reportAskedAt).toBeTruthy();
    await page.reload();
    await expect(page.getByTestId('docreports-asked')).toBeVisible(); // survives refresh

    await uploadReport(request, cid, pt, 'Blood test report');
    const item = page.getByTestId('docreports-item-0');
    await expect(item).toContainText('Blood test report');
    await expect(item).toContainText('Photo · 1 page');
    await expect(item.locator('img')).toBeVisible();
    const [popup] = await Promise.all([context.waitForEvent('page'), item.click()]);
    await expect.poll(() => popup.url()).toContain('/api/files/');
    await popup.close();

    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}$`));
  });
});

test.describe('DocSuggest', () => {
  test('computed slots, pick one, send → patient gets the new time → DocRequests', async ({ page, request }) => {
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const { cid, pt } = await raviRequests(request);
    await page.goto(`/doctor/c/${cid}/suggest`);
    await expect(page.getByRole('heading', { name: 'Suggest another time' })).toBeVisible();
    await expect(page.getByText(/Ravi, 34 · waiting \d+ min/)).toBeVisible();
    // In opening hours the first choice is "In 30 minutes"; at night it is the first slot of the morning.
    await expect(page.getByTestId('docsuggest-slot-0')).toContainText(/In 30 minutes|First slot (this morning|tomorrow)/);
    await expect(page.getByTestId('docsuggest-slot-2')).toBeVisible();
    await expect(page.getByTestId('docsuggest-slot-1')).toHaveAttribute('aria-pressed', 'true'); // wireframe default
    await expect(page.getByText('Aarogya tells Ravi. He can accept, or ask for another doctor now.')).toBeVisible();

    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}$`));
    await page.getByTestId('doctor-suggest').click();

    await page.getByTestId('docsuggest-slot-0').click();
    await expect(page.getByTestId('docsuggest-slot-0')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('docsuggest-slot-1')).toHaveAttribute('aria-pressed', 'false');
    const slot0 = await page.getByTestId('docsuggest-slot-0').innerText();
    await page.getByTestId('docsuggest-send').click();
    await expect(page).toHaveURL(/\/doctor\/requests$/);
    const c = await apiCall(request, 'GET', `/api/consults/${cid}`, { token: pt });
    expect(c.status).toBe('suggested');
    // the first slot: 30-45 min from now in opening hours, else the first slot of the morning
    const off = Math.abs(new Date(c.suggestedTime) - nextSlot(30)) / 60000;
    expect(off).toBeLessThanOrEqual(15);
    expect(slot0).toMatch(/(Today|Tomorrow), \d+:\d\d (AM|PM)/);
    // queue row now says the suggested time
    await expect(page.locator(`[data-cid="${cid}"]`)).toContainText('Callback · you suggested');
  });
});

test.describe('DocReminders', () => {
  test('follow-ups + agreed callback times; Open and call; Move → DocSuggest → reminder moved', async ({ page, request }) => {
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const dt = await doctorToken(request);
    const { cid } = await raviRequests(request);
    // After the seeded follow-up with Lakshmi (next opening-hours slot + 60 min), whatever the clock says.
    const later = new Date(nextSlot(60).getTime() + 2 * 3600000);
    await apiCall(request, 'POST', `/api/doctor/consults/${cid}/suggest`, { token: dt, data: { at: later.toISOString() } });

    await page.goto('/doctor/reminders');
    await expect(page.getByRole('heading', { name: 'Reminders' })).toBeVisible();
    await expect(page.getByTestId('docreminders-item-0')).toContainText('Follow-up call with Lakshmi, 52');
    await expect(page.getByTestId('docreminders-item-0')).toContainText('Tired and weak · you asked to check again');
    await expect(page.getByTestId('docreminders-item-1')).toContainText('Call back Ravi, 34');
    await expect(page.getByTestId('docreminders-item-1')).toContainText('Fever and cold · you suggested this time');
    await expect(page.getByText('I ring you 5 minutes before each one.')).toBeVisible();
    await expect(page.getByText('Set a reminder from the prescription screen after any consultation.')).toBeVisible();

    await page.getByTestId('docreminders-open-0').click();
    await expect(page).toHaveURL(/\/doctor\/c\/c_lakshmi$/);
    await expect(page.getByRole('heading', { name: 'Lakshmi, 52' })).toBeVisible();
    await page.goBack();

    const before = (await apiCall(request, 'GET', '/api/doctor/agenda', { token: dt })).reminders.find((x) => x.id === 'dr_lakshmi').at;
    await page.getByTestId('docreminders-move-0').click();
    await expect(page).toHaveURL(/\/doctor\/c\/c_lakshmi\/suggest\?reminder=dr_lakshmi$/);
    await page.getByTestId('docsuggest-slot-0').click();
    await page.getByTestId('docsuggest-send').click();
    await expect(page).toHaveURL(/\/doctor\/reminders$/);
    const after = (await apiCall(request, 'GET', '/api/doctor/agenda', { token: dt })).reminders.find((x) => x.id === 'dr_lakshmi').at;
    expect(after).not.toBe(before);
    const lt = await apiCall(request, 'POST', '/api/auth/verify', { data: { phone: '9000000002', code: '123456', role: 'patient' } });
    const lc = await apiCall(request, 'GET', '/api/consults/c_lakshmi', { token: lt.token });
    expect(lc.status).toBe('suggested');
    expect(lc.suggestedTime).toBe(after);

    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(/\/doctor$/);
  });

  test('empty list for a doctor with no reminders', async ({ page, request }) => {
    await signIn(page, request, { role: 'doctor', phone: '9000000101' });
    await page.goto('/doctor/reminders');
    await expect(page.getByTestId('docreminders-empty')).toBeVisible();
    await expect(page.getByText('None for today')).toBeVisible();
  });
});

test.describe('DocEarnings', () => {
  test('today total, latest, payout day, PDF download, live update after a signed consult', async ({ page, request }) => {
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    await page.goto('/doctor/earnings');
    await expect(page.getByRole('heading', { name: 'Earnings' })).toBeVisible();
    await expect(page.getByTestId('docearnings-today')).toHaveText('₹4,200');
    await expect(page.getByTestId('docearnings-count')).toHaveText('9 consultations');
    await expect(page.getByTestId('docearnings-item-0')).toContainText('Farah, 29');
    await expect(page.getByTestId('docearnings-item-0')).toContainText(/Hospital visit · \d+:\d\d (AM|PM)/);
    await expect(page.getByTestId('docearnings-item-0')).toContainText('₹500');
    await expect(page.getByTestId('docearnings-item-1')).toContainText('₹300');
    await expect(page.getByText('Paid to your bank account every Monday.')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('[FEE]');

    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('docearnings-pdf').click()]);
    const file = await dl.path();
    expect(fs.readFileSync(file).subarray(0, 4).toString()).toBe('%PDF');
    expect(dl.suggestedFilename()).toMatch(/^earnings-\d{4}-\d\d\.pdf$/);

    // A consult signed now adds to today's total, live.
    const fx = await fixtures(request); // signs one call consult for Dr. Suresh (₹300)
    expect(fx.consults.call.sent).toBeTruthy();
    await page.reload();
    await expect(page.getByTestId('docearnings-today')).toHaveText('₹4,500');
    await expect(page.getByTestId('docearnings-count')).toHaveText('10 consultations');
    await expect(page.getByTestId('docearnings-item-0')).toContainText('Ravi, 34');
    await expect(page.getByTestId('docearnings-item-0')).toContainText('Call ·');

    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(/\/doctor$/);
    await expect(page.getByTestId('dochome-earnings-total')).toHaveText('₹4,500');
  });
});

test.describe('screenshots', () => {
  test('390x844 of every doctor-queue screen', async ({ page, request, browser }) => {
    const dir = `test-results/doctor-queue-shots`;
    fs.mkdirSync(dir, { recursive: true });
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const dt = await doctorToken(request);
    const { cid, pt } = await raviRequests(request);
    const shot = async (name, path, ready) => {
      await page.goto(path);
      await expect(ready()).toBeVisible();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${dir}/${name}.png` });
    };
    await shot('DocHome', '/doctor', () => page.getByTestId('dochome-waiting'));
    await page.getByTestId('dochome-online').click();
    await expect(page.getByTestId('dochome-online')).toHaveText('Online');
    await page.screenshot({ path: `${dir}/DocHome-online.png` });
    await shot('DocRequests', '/doctor/requests', () => page.getByTestId('docrequests-row-1'));
    await shot('Doctor', `/doctor/c/${cid}`, () => page.getByTestId('doctor-past'));
    await shot('DocPast', `/doctor/c/${cid}/past`, () => page.getByTestId('docpast-item-0'));
    await shot('DocReports', `/doctor/c/${cid}/reports`, () => page.getByTestId('docreports-empty'));
    await uploadReport(request, cid, pt);
    await shot('DocReports-with', `/doctor/c/${cid}/reports`, () => page.getByTestId('docreports-item-0'));
    await shot('DocSuggest', `/doctor/c/${cid}/suggest`, () => page.getByTestId('docsuggest-slot-0'));
    await apiCall(request, 'POST', `/api/doctor/consults/${cid}/suggest`, { token: dt, data: { at: new Date(Date.now() + 2 * 3600000).toISOString() } });
    await shot('DocReminders', '/doctor/reminders', () => page.getByTestId('docreminders-item-0'));
    await shot('DocEarnings', '/doctor/earnings', () => page.getByTestId('docearnings-today'));
    // A signed-in doctor is sent home from /doctor/login now, so the login shot uses a fresh, signed-out page.
    const out = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, baseURL: test.info().project.use.baseURL });
    const fresh = await out.newPage();
    await fresh.goto('/doctor/login');
    await expect(fresh.getByTestId('doclogin-phone')).toBeVisible();
    await fresh.waitForTimeout(300);
    await fresh.screenshot({ path: `${dir}/DocLogin.png` });
    await out.close();
  });
});

test.describe('DocLogin steps in the URL', () => {
  test('reload on the code step and during registration stays on that step; a finished doctor skips login', async ({ page }) => {
    const phone = `97${String(Date.now()).slice(-8)}`;
    await page.goto('/doctor/login');
    await page.getByTestId('doclogin-phone').fill(phone);
    await page.getByTestId('doclogin-send').click();
    await expect(page).toHaveURL(/\/doctor\/login\?step=code$/);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
    await expect(page.getByTestId('doclogin-demo')).toContainText('123456');
    await page.getByTestId('doclogin-code').fill('123456');
    await page.getByTestId('doclogin-check').click();
    await expect(page.getByRole('heading', { name: 'Your registration' })).toBeVisible();
    await expect(page).toHaveURL(/\/doctor\/login\?step=profile$/);

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Your registration' })).toBeVisible();
    // A signed-in doctor with no profile opening the plain login lands on registration, not phone entry.
    await page.goto('/doctor/login');
    await expect(page.getByRole('heading', { name: 'Your registration' })).toBeVisible();
    await page.goto('/doctor');
    await expect(page.getByRole('heading', { name: 'Your registration' })).toBeVisible();

    await page.getByTestId('doclogin-name').fill('Meena Rao');
    await page.getByTestId('doclogin-reg').fill('TSMC/FMR/08888');
    await page.getByTestId('doclogin-council').fill('Telangana');
    await page.getByTestId('doclogin-submit').click();
    await expect(page).toHaveURL(/\/doctor$/);
    await expect(page.getByRole('heading', { name: 'Dr. Meena Rao' })).toBeVisible();

    // Signed in and complete: /doctor/login goes home.
    await page.goto('/doctor/login');
    await expect(page).toHaveURL(/\/doctor$/);
  });

  test('DocHome says plainly when the doctor is offline', async ({ page, request }) => {
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const dt = await doctorToken(request);
    await apiCall(request, 'PUT', '/api/doctor/online', { token: dt, data: { online: false } });
    await page.goto('/doctor');
    await expect(page.getByTestId('dochome-online')).toHaveText('Offline');
    await expect(page.getByTestId('dochome-offline-note')).toHaveText('You are offline. Patients are not sent to you until you go online.');
    await page.getByTestId('dochome-online').click();
    await expect(page.getByTestId('dochome-online')).toHaveText('Online');
    await expect(page.getByTestId('dochome-offline-note')).toHaveCount(0);
  });
});
