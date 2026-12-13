// consult-request flow: Talk, TypeChat, AddReport, Emergency, Handoff, MySummary, Consent, Waiting, CancelCallback, NewTime.
// Run: PORT=4120 npx playwright test tests/e2e/consult-request.spec.js
// Screenshots of every screen (390×844) go to $SHOTS_DIR when it is set.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { apiCall, signIn, resetDemo, watchErrors } from './helpers.js';

const SHOTS = process.env.SHOTS_DIR || '';
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

const INTAKE = { concern: 'Fever and cold', since: '2 days', fever: '101 °F, measured', also: 'Body pains, a little cough', bpSugar: 'None', language: 'te' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

let patient; // token
let doctor; // Dr. Suresh token

async function setup(page, request, { autoDoctor = false, simSpeed = 50 } = {}) {
  await resetDemo(request);
  await apiCall(request, 'POST', '/api/demo/config', { data: { autoDoctor, simSpeed } });
  const s = await signIn(page, request);
  patient = s.token;
  doctor = (await apiCall(request, 'POST', '/api/auth/verify', { data: { phone: '9000000100', code: '123456', role: 'doctor' } })).token;
  return watchErrors(page);
}

const newConsult = (request) => apiCall(request, 'POST', '/api/consults', { token: patient, data: { type: 'call', intake: INTAKE } });
const getConsult = (request, id) => apiCall(request, 'GET', `/api/consults/${id}`, { token: patient });
async function requested(request, record = true) {
  const c = await newConsult(request);
  return apiCall(request, 'POST', `/api/consults/${c.id}/consent`, { token: patient, data: { record } });
}

function noErrors(w) {
  expect(w.errors, w.errors.join('\n')).toEqual([]);
}

// ---------------------------------------------------------------- Talk
test('Talk: scripted conversation shows live, then creates the consult and opens Handoff', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto('/talk?speed=8');
  await expect(page.getByTestId('talk')).toBeVisible();
  await expect(page.getByTestId('talk-language')).toHaveText('Telugu · Change');
  await expect(page.getByText('Cheppandi Ravi garu, em ayyindi?')).toBeVisible();
  await expect(page.getByText('Rendu rojula nunchi fever, jalubu undi.')).toBeVisible();
  await shot(page, 'Talk');
  // The conversation finishes by itself and goes to the doctor.
  await page.waitForURL(/\/c\/c_[a-z0-9]+\/doctor$/, { timeout: 30_000 });
  const cid = page.url().match(/\/c\/(c_[a-z0-9]+)\//)[1];
  const c = await getConsult(request, cid);
  expect(c.type).toBe('call');
  expect(c.status).toBe('intake');
  expect(c.intake.concern).toBe('Fever and cold');
  expect(c.intake.transcript.length).toBe(9);
  await expect(page.getByTestId('handoff-doctor')).toHaveText('Dr. Suresh Rao');
  noErrors(w);
});

test('Talk: finish button ends the talk at once', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto('/talk');
  await expect(page.getByText('Cheppandi Ravi garu, em ayyindi?')).toBeVisible();
  await page.getByTestId('talk-finish').click();
  await page.waitForURL(/\/c\/c_[a-z0-9]+\/doctor$/);
  await expect(page.getByTestId('handoff')).toBeVisible();
  noErrors(w);
});

test('Talk: every link (back, language, add report, type, emergency)', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto('/talk');
  await page.getByTestId('talk-add-report').click();
  await expect(page).toHaveURL(/\/reports\/add\?fresh=1&back=\/talk$/);
  await page.getByTestId('addreport-done').click();
  await expect(page).toHaveURL(/\/talk$/);
  await page.getByTestId('talk-type').click();
  await expect(page).toHaveURL(/\/type$/);
  await page.goto('/talk');
  await page.getByTestId('talk-emergency').click();
  await expect(page).toHaveURL(/\/emergency$/);
  await page.getByTestId('emergency-back').click();
  await expect(page).toHaveURL(/\/talk$/);
  await page.getByTestId('talk-language').click();
  await expect(page).toHaveURL(/\/start$/);
  await page.goto('/talk');
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  noErrors(w);
});

// ---------------------------------------------------------------- TypeChat
test('TypeChat: typed answers go through the nurse, then Handoff', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto('/type');
  await expect(page.getByText('Cheppandi Ravi garu, em ayyindi?')).toBeVisible();
  await expect(page.getByTestId('type-send')).toBeDisabled();
  const answers = ['Rendu rojula nunchi fever, jalubu undi.', 'Haa, 101 undi.', 'Body pains unnayi, konchem daggu kuda.'];
  const replies = ['Ayyo. Fever entha undi, chusara?', 'Inka emaina unda? Daggu, body pains?', 'BP, sugar lantivi emaina unnaya?'];
  for (let i = 0; i < answers.length; i++) {
    await page.getByTestId('type-input').fill(answers[i]);
    await page.getByTestId('type-input').press('Enter');
    await expect(page.getByText(replies[i])).toBeVisible();
  }
  await shot(page, 'TypeChat');
  await page.getByTestId('type-input').fill('Ledu, emi levu.');
  await page.getByTestId('type-send').click();
  await page.waitForURL(/\/c\/c_[a-z0-9]+\/doctor$/);
  const cid = page.url().match(/\/c\/(c_[a-z0-9]+)\//)[1];
  const c = await getConsult(request, cid);
  expect(c.intake.transcript.length).toBeGreaterThanOrEqual(8);
  noErrors(w);
});

test('TypeChat: a new patient\'s first typed line switches the app language (Ravi\'s is already learned)', async ({ page, request }) => {
  await resetDemo(request);
  await apiCall(request, 'POST', '/api/demo/config', { data: { autoDoctor: false, simSpeed: 50 } });
  const { token } = await signIn(page, request, { phone: '9000000555' });
  await apiCall(request, 'PUT', '/api/me', { token, data: { name: 'Kiran', age: 30, sex: 'Male' } });
  const w = watchErrors(page);
  await page.goto('/type');
  await expect(page.getByText('Hi Kiran, what happened?')).toBeVisible();
  await expect(page.getByTestId('type-language')).toHaveText('English · Change');
  await page.getByTestId('type-input').fill('Do din se fever aur cold hai');
  await page.getByTestId('type-send').click();
  await expect(page.getByTestId('type-language')).toHaveText('Hindi · Change');
  await expect(page.getByText('Oho. Fever kitna hai, check kiya?')).toBeVisible();
  await expect(page.getByText('Bataiye Kiran ji, kya hua?')).toBeVisible();
  const me = await apiCall(request, 'GET', '/api/me', { token });
  expect(me.user.language).toBe('hi');
  expect(me.user.langLearned).toBe(true);
  noErrors(w);
});

test('TypeChat: links (back, add report, speak instead, emergency, language)', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto('/type');
  await page.getByTestId('type-add-report').click();
  await expect(page).toHaveURL(/\/reports\/add\?fresh=1&back=\/type$/);
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/type$/);
  await page.getByTestId('type-speak').click();
  await expect(page).toHaveURL(/\/talk$/);
  await page.goto('/type');
  await page.getByTestId('type-emergency').click();
  await expect(page).toHaveURL(/\/emergency$/);
  await page.getByTestId('emergency-back').click();
  await expect(page).toHaveURL(/\/type$/);
  await page.getByTestId('type-language').click();
  await expect(page).toHaveURL(/\/start$/);
  await page.goto('/type');
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  noErrors(w);
});

// ---------------------------------------------------------------- AddReport
test('AddReport (with cid): camera photo + file upload, list, remove, say what it is, Done', async ({ page, request }) => {
  const w = await setup(page, request);
  const c = await requested(request);
  await page.goto(`/reports/add?cid=${c.id}&back=/c/${c.id}/waiting`);
  await expect(page.getByText('Mee reports ikkada pettandi. Doctor call ki mundu chustaru.')).toBeVisible();
  await expect(page.getByTestId('addreport-photo-input')).toHaveAttribute('capture', 'environment');
  await page.getByTestId('addreport-photo-input').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByTestId('addreport-count')).toHaveText('Added (1)');
  await expect(page.getByTestId('addreport-item').first()).toContainText('Report photo');
  await expect(page.getByTestId('addreport-item').first()).toContainText('Photo · 1 page · added just now');
  await page.getByTestId('addreport-file-input').setInputFiles({ name: 'blood_test.pdf', mimeType: 'application/pdf', buffer: PDF });
  await expect(page.getByTestId('addreport-count')).toHaveText('Added (2)');
  await expect(page.getByTestId('addreport-item').nth(1)).toContainText('Blood test');
  await expect(page.getByTestId('addreport-item').nth(1)).toContainText('File · 1 page');
  let srv = await getConsult(request, c.id);
  expect(srv.reports.length).toBe(2);
  // The uploaded file is really served.
  const f = await request.get(`http://localhost:${process.env.PORT || 4100}${srv.reports[0].url}?t=${patient}`);
  expect(f.ok()).toBeTruthy();
  // Say what it is about: renames the last report (AI off → sample "Blood test report").
  await page.getByTestId('addreport-say').click();
  await page.waitForTimeout(600);
  await page.getByTestId('addreport-say').click();
  await expect(page.getByTestId('addreport-item').nth(1)).toContainText('Blood test report');
  await shot(page, 'AddReport');
  // Remove
  await page.getByTestId('addreport-remove').first().click();
  await expect(page.getByTestId('addreport-count')).toHaveText('Added (1)');
  srv = await getConsult(request, c.id);
  expect(srv.reports.map((r) => r.name)).toEqual(['Blood test report']);
  await page.getByTestId('addreport-done').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/waiting$`));
  noErrors(w);
});

test('AddReport (no cid): reports wait as pending and join the consult the talk creates', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto('/reports/add?back=/talk');
  await expect(page.getByTestId('addreport-count')).toHaveCount(0);
  await page.getByTestId('addreport-photo-input').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByTestId('addreport-count')).toHaveText('Added (1)');
  const pending = await apiCall(request, 'GET', '/api/reports/pending', { token: patient });
  expect(pending.consultId).toBeNull();
  expect(pending.reports.length).toBe(1);
  await page.getByTestId('addreport-done').click();
  await expect(page).toHaveURL(/\/talk$/);
  await page.getByTestId('talk-finish').click();
  await page.waitForURL(/\/c\/c_[a-z0-9]+\/doctor$/);
  const cid = page.url().match(/\/c\/(c_[a-z0-9]+)\//)[1];
  expect((await getConsult(request, cid)).reports.length).toBe(1);
  await page.getByTestId('handoff-summary').click();
  await expect(page.getByTestId('summary-reports-count')).toHaveText('1 added · add more');
  // With an open consult, AddReport without cid adds to it.
  await page.goto('/reports/add');
  await expect(page.getByTestId('addreport-count')).toHaveText('Added (1)');
  await page.getByTestId('addreport-file-input').setInputFiles({ name: 'xray.pdf', mimeType: 'application/pdf', buffer: PDF });
  await expect(page.getByTestId('addreport-count')).toHaveText('Added (2)');
  expect((await getConsult(request, cid)).reports.length).toBe(2);
  noErrors(w);
});

// ---------------------------------------------------------------- Emergency
test('Emergency: 108, maps, family member (prompt then tel), summary sent to the hospital', async ({ page, request }) => {
  const w = await setup(page, request);
  await newConsult(request);
  const alertRes = page.waitForResponse((r) => r.url().includes('/api/emergency/alert') && r.request().method() === 'POST');
  await page.goto('/emergency');
  const ar = await alertRes;
  expect(ar.status()).toBe(201);
  const body = await ar.json();
  expect(body.sent).toBe(true);
  expect(body.alert.consultId).toMatch(/^c_/);
  expect(body.alert.briefText).toContain('Fever and cold');
  await expect(page.getByTestId('emergency-alert-sent')).toBeVisible();
  await expect(page.getByText('Kangaru padakandi Ravi garu. Ippude 108 ki call cheyandi.')).toBeVisible();
  await expect(page.getByTestId('emergency-108')).toHaveAttribute('href', 'tel:108');
  await expect(page.getByTestId('emergency-hospital')).toContainText('Yashoda Hospitals ·');
  const maps = await page.getByTestId('emergency-maps').getAttribute('href');
  expect(maps).toContain('https://www.google.com/maps/dir/?api=1');
  expect(maps).toContain('destination=17.4505');
  await shot(page, 'Emergency');
  // No family number yet → ask for it, then the button calls it.
  await page.getByTestId('emergency-family').click();
  await page.getByTestId('emergency-family-phone').fill('12345');
  await page.getByTestId('emergency-family-save').click();
  await expect(page.getByRole('alert')).toContainText('10 digit');
  await page.getByTestId('emergency-family-phone').fill('98765 43210');
  await page.getByTestId('emergency-family-save').click();
  await expect(page.getByTestId('emergency-family')).toHaveAttribute('href', 'tel:9876543210');
  // Remembered next time.
  await page.reload();
  await expect(page.getByTestId('emergency-family')).toHaveAttribute('href', 'tel:9876543210');
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/talk$/);
  // The only console error is the 400 from the short number we typed on purpose.
  noErrors({ errors: w.errors.filter((e) => !/status of 400/.test(e)) });
});

// ---------------------------------------------------------------- Handoff / MySummary
test('Handoff: doctor card from the seed and every link', async ({ page, request }) => {
  const w = await setup(page, request);
  const c = await newConsult(request);
  await page.goto(`/c/${c.id}/doctor`);
  await expect(page.getByText('Sare Ravi garu. Ee doctor tho matladandi.')).toBeVisible();
  await expect(page.getByTestId('handoff-doctor')).toHaveText('Dr. Suresh Rao');
  for (const t of ['General Physician', 'MBBS, MD (General Medicine)', '(1,240 ratings)', '14 years', '3,200+', '15 min', 'Speaks Telugu, Hindi and English']) {
    await expect(page.getByText(t, { exact: false }).first()).toBeVisible();
  }
  await expect(page.getByTestId('handoff-summary')).toContainText('The doctor gets your summary: fever and cold, 2 days');
  await shot(page, 'Handoff');
  await page.getByTestId('handoff-summary').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/summary$`));
  await page.goBack();
  await page.getByTestId('handoff-visit').click();
  await expect(page).toHaveURL(new RegExp(`/visit/location\\?cid=${c.id}$`));
  await page.goto(`/c/${c.id}/doctor`);
  await page.getByTestId('handoff-request').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/consent$`));
  await page.goto(`/c/${c.id}/doctor`);
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  noErrors(w);
});

test('MySummary: facts, hear it, reports link, yes / something is wrong', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.addInitScript(() => {
    // Record what is spoken (headless Chrome has no voices).
    window.__spoken = [];
    if (window.speechSynthesis) {
      window.speechSynthesis.speak = (u) => { window.__spoken.push({ text: u.text, lang: u.lang }); };
    }
  });
  const c = await newConsult(request);
  await page.goto(`/c/${c.id}/summary`);
  await expect(page.getByText('Doctor ki idi cheptanu. Sariga unda?')).toBeVisible();
  for (const t of ['Fever and cold', '2 days', '101 °F, measured', 'Body pains, a little cough']) await expect(page.getByText(t)).toBeVisible();
  await expect(page.getByTestId('summary-hear')).toContainText('Hear it in Telugu');
  await expect(page.getByTestId('summary-hear')).toContainText('seconds');
  await expect(page.getByTestId('summary-reports-count')).toHaveText('None added · add one');
  await shot(page, 'MySummary');
  await page.getByTestId('summary-hear').click();
  const spoken = await page.evaluate(() => window.__spoken);
  expect(spoken.length).toBe(1);
  expect(spoken[0].lang).toBe('te-IN');
  expect(spoken[0].text).toContain('Fever and cold');
  await expect(page.getByTestId('summary-hear')).toContainText('Tap to stop');
  await page.getByTestId('summary-hear').click();
  await expect(page.getByTestId('summary-hear')).toContainText('Hear it in Telugu');
  await page.getByTestId('summary-reports').click();
  await expect(page).toHaveURL(new RegExp(`/reports/add\\?cid=${c.id}&back=/c/${c.id}/summary$`));
  await page.getByTestId('addreport-done').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/summary$`));
  await page.getByTestId('summary-ok').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/doctor$`));
  await page.goto(`/c/${c.id}/summary`);
  await page.getByTestId('summary-wrong').click();
  await expect(page).toHaveURL(new RegExp(`/talk\\?cid=${c.id}$`));
  await page.goto(`/c/${c.id}/summary`);
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/doctor$`));
  noErrors(w);
});

// ---------------------------------------------------------------- Consent
test('Consent: "I agree" records consent and requests the callback', async ({ page, request }) => {
  const w = await setup(page, request);
  const c = await newConsult(request);
  await page.goto(`/c/${c.id}/consent`);
  await expect(page.getByText('Doctor call ni nenu record chesthanu. Meeku okay na?')).toBeVisible();
  await expect(page.getByText('Only you and Dr. Suresh Rao can open them.')).toBeVisible();
  await expect(page.getByTestId('consent-fee')).toContainText('Consultation fee: ₹300');
  await shot(page, 'Consent');
  await page.getByTestId('consent-agree').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/waiting$`));
  const s = await getConsult(request, c.id);
  expect(s.status).toBe('requested');
  expect(s.consent.record).toBe(true);
  noErrors(w);
});

test('Consent: "Call me without recording" requests the callback with record off; Back goes to Handoff', async ({ page, request }) => {
  const w = await setup(page, request);
  const c = await newConsult(request);
  await page.goto(`/c/${c.id}/consent`);
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/doctor$`));
  await page.goto(`/c/${c.id}/consent`);
  await page.getByTestId('consent-norecord').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/waiting$`));
  const s = await getConsult(request, c.id);
  expect(s.status).toBe('requested');
  expect(s.consent.record).toBe(false);
  noErrors(w);
});

// ---------------------------------------------------------------- Waiting
test('Waiting: auto-doctor → live countdown, then the doctor rings', async ({ page, request }) => {
  const w = await setup(page, request, { autoDoctor: true, simSpeed: 1 });
  const c = await newConsult(request);
  await page.goto(`/c/${c.id}/consent`);
  await page.getByTestId('consent-agree').click();
  await expect(page.getByTestId('waiting-countdown')).toBeVisible();
  const first = Number(await page.getByTestId('waiting-seconds').innerText());
  expect(first).toBeGreaterThan(5);
  expect(first).toBeLessThanOrEqual(10);
  await shot(page, 'Waiting');
  await expect.poll(async () => Number(await page.getByTestId('waiting-seconds').innerText())).toBeLessThan(first);
  await expect.poll(async () => (await getConsult(request, c.id)).status, { timeout: 15_000 }).toBe('ringing');
  // Stop the call from ringing on (no answer needed here).
  await apiCall(request, 'POST', `/api/consults/${c.id}/decline`, { token: patient }).catch(() => {});
  noErrors(w);
});

test('Waiting: real doctor drives → "Doctor calls soon"; report.asked highlights Add a report; time.suggested → NewTime', async ({ page, request }) => {
  const w = await setup(page, request);
  const c = await requested(request);
  await page.goto(`/c/${c.id}/waiting`);
  await expect(page.getByTestId('waiting-soon')).toBeVisible();
  await expect(page.getByTestId('waiting-countdown')).toHaveCount(0);
  await expect(page.getByText('General Physician · will call you here')).toBeVisible();
  await expect(page.getByText('Fever and cold')).toBeVisible();
  await expect(page.getByTestId('waiting-report-asked')).toHaveCount(0);
  await apiCall(request, 'POST', `/api/doctor/consults/${c.id}/ask-report`, { token: doctor });
  await expect(page.getByTestId('waiting-report-asked')).toHaveText('Dr. Suresh Rao asked for a report.');
  await expect(page.getByTestId('waiting-add-report')).toHaveAttribute('data-highlight', 'true');
  await apiCall(request, 'POST', `/api/doctor/consults/${c.id}/suggest`, { token: doctor });
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/new-time$`));
  noErrors(w);
});

test('Waiting: links (play summary, add a report, cancel request) and follows a missed call', async ({ page, request }) => {
  const w = await setup(page, request);
  const c = await requested(request);
  await page.goto(`/c/${c.id}/waiting`);
  await page.getByTestId('waiting-summary').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/summary$`));
  await page.goto(`/c/${c.id}/waiting`);
  await page.getByTestId('waiting-add-report').click();
  await expect(page).toHaveURL(new RegExp(`/reports/add\\?cid=${c.id}&back=/c/${c.id}/waiting$`));
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/waiting$`));
  await page.getByTestId('waiting-cancel').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/cancel$`));
  // A real doctor rings and nobody answers → Waiting follows to Missed.
  await page.goto(`/c/${c.id}/waiting`);
  await expect(page.getByTestId('waiting-soon')).toBeVisible();
  await apiCall(request, 'POST', `/api/doctor/consults/${c.id}/call`, { token: doctor });
  await apiCall(request, 'POST', `/api/doctor/consults/${c.id}/no-answer`, { token: doctor });
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/missed$`));
  noErrors(w);
});

// ---------------------------------------------------------------- CancelCallback
test('CancelCallback: keep waiting, then yes cancel', async ({ page, request }) => {
  const w = await setup(page, request);
  const c = await requested(request);
  await page.goto(`/c/${c.id}/cancel`);
  await expect(page.getByText('Cancel the callback?')).toBeVisible();
  await expect(page.getByText('Dr. Suresh Rao will not call. Your summary stays saved, so you need not say it again.')).toBeVisible();
  await shot(page, 'CancelCallback');
  await page.getByTestId('cancel-callback-keep').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/waiting$`));
  expect((await getConsult(request, c.id)).status).toBe('requested');
  await page.goto(`/c/${c.id}/cancel`);
  await page.getByTestId('cancel-callback-confirm').click();
  await expect(page).toHaveURL(/\/$/);
  expect((await getConsult(request, c.id)).status).toBe('cancelled');
  noErrors(w);
});

// ---------------------------------------------------------------- NewTime
test('NewTime: okay → accepted, waiting for the new time', async ({ page, request }) => {
  const w = await setup(page, request);
  const c = await requested(request);
  const s = await apiCall(request, 'POST', `/api/doctor/consults/${c.id}/suggest`, { token: doctor });
  await page.goto(`/c/${c.id}/new-time`);
  await expect(page.getByText('Doctor asked for another time')).toBeVisible();
  await expect(page.getByText('Your request is still open')).toBeVisible();
  await expect(page.getByText(/^Doctor ippudu busy ga unnaru\. \d{1,2}:\d{2} ki call chestharu\. Okay na\?$/)).toBeVisible();
  await expect(page.getByText('General Physician · cannot call in the next 15 minutes')).toBeVisible();
  await expect(page.getByTestId('newtime-time')).toHaveText(/^(Today|Tomorrow), \d{1,2}:\d{2} [AP]M$/);
  await expect(page.getByTestId('newtime-ok')).toHaveText(/^Okay, call me at \d{1,2}:\d{2} [AP]M$/);
  await shot(page, 'NewTime');
  await page.getByTestId('newtime-ok').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/waiting$`));
  const after = await getConsult(request, c.id);
  expect(after.status).toBe('requested');
  expect(after.slot).toBe(s.suggestedTime);
  await expect(page.getByTestId('waiting-slot')).toBeVisible();
  noErrors(w);
});

test('NewTime: find another doctor → Handoff; cancel request → CancelCallback → keep goes back to NewTime', async ({ page, request }) => {
  const w = await setup(page, request);
  const c = await requested(request);
  await apiCall(request, 'POST', `/api/doctor/consults/${c.id}/suggest`, { token: doctor });
  await page.goto(`/c/${c.id}/new-time`);
  await page.getByTestId('newtime-other').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/doctor$`));
  await page.goto(`/c/${c.id}/new-time`);
  await page.getByTestId('newtime-cancel').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/cancel$`));
  await page.getByTestId('cancel-callback-keep').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/new-time$`));
  await page.getByTestId('newtime-cancel').click();
  await page.getByTestId('cancel-callback-confirm').click();
  await expect(page).toHaveURL(/\/$/);
  expect((await getConsult(request, c.id)).status).toBe('cancelled');
  noErrors(w);
});

// ---------------------------------------------------------------- persistence
test('Waiting: survives a reload; once cancelled elsewhere the page leaves for home', async ({ page, request }) => {
  const w = await setup(page, request);
  const c = await requested(request);
  await page.goto(`/c/${c.id}/waiting`);
  await expect(page.getByText('Callback requested')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Callback requested')).toBeVisible();
  await expect(page.getByTestId('waiting-soon')).toBeVisible();
  await apiCall(request, 'POST', `/api/consults/${c.id}/cancel`, { token: patient });
  await expect(page).toHaveURL(/\/$/);
  await page.goto(`/c/${c.id}/waiting`);
  await expect(page).toHaveURL(/\/$/);
  noErrors(w);
});

// ---------------------------------------------------------------- Keeping the talk; no duplicate consults
const openCalls = async (request) => (await apiCall(request, 'GET', '/api/consults', { token: patient })).consults
  .filter((c) => c.type === 'call' && c.status !== 'cancelled' && !c.fixture);
const LINE1 = 'Cheppandi Ravi garu, em ayyindi?';
const LINE2 = 'Rendu rojula nunchi fever, jalubu undi.';

test('Talk → Add report → Done keeps the lines and carries on from there', async ({ page, request }) => {
  const w = await setup(page, request);
  const before = (await openCalls(request)).length;
  await page.goto('/talk?speed=2');
  await expect(page.getByText(LINE2)).toBeVisible();
  await page.getByTestId('talk-add-report').click();
  await expect(page.getByTestId('addreport-done')).toBeVisible();
  await page.getByTestId('addreport-done').click();
  await expect(page).toHaveURL(/\/talk\?speed=2$/);
  // Shown at once, not replayed from the start.
  await expect(page.getByText(LINE1)).toBeVisible({ timeout: 1000 });
  await expect(page.getByText(LINE2)).toBeVisible({ timeout: 1000 });
  await expect(page.getByText(LINE1)).toHaveCount(1);
  await page.waitForURL(/\/c\/c_[a-z0-9]+\/doctor$/, { timeout: 30_000 });
  const cid = page.url().match(/\/c\/(c_[a-z0-9]+)\//)[1];
  const c = await getConsult(request, cid);
  expect(c.intake.transcript.length).toBe(9);
  expect(c.intake.transcript[0].text).toBe(LINE1);
  expect((await openCalls(request)).length).toBe(before + 1);
  // Back on Add report's history entry is gone: Back from Handoff does not land on Add report.
  noErrors(w);
});

test('Talk: a reload keeps the lines; a new talk from Home starts empty', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto('/talk?speed=2');
  await expect(page.getByText(LINE2)).toBeVisible();
  await page.reload();
  await expect(page.getByText(LINE1)).toBeVisible({ timeout: 1000 });
  await expect(page.getByText(LINE2)).toBeVisible({ timeout: 1000 });
  await expect(page.getByText(LINE1)).toHaveCount(1);
  // Emergency → go back, and the language chip → pick, keep it too.
  await page.getByTestId('talk-emergency').click();
  await page.getByTestId('emergency-back').click();
  await expect(page.getByText(LINE2)).toBeVisible({ timeout: 1000 });
  // Leaving by Back clears it: Home → Talk begins again.
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByTestId('home-talk').click();
  await expect(page).toHaveURL(/\/talk$/);
  await expect(page.getByText(LINE2)).toHaveCount(0);
  await expect(page.getByText(LINE1)).toBeVisible();
  noErrors(w);
});

test('TypeChat: lines survive Add report and a reload', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto('/type');
  await page.getByTestId('type-input').fill('Rendu rojula nunchi fever');
  await page.getByTestId('type-send').click();
  await expect(page.getByTestId('type-thinking')).toHaveCount(0);
  await expect(page.getByText('Rendu rojula nunchi fever')).toBeVisible();
  await page.getByTestId('type-add-report').click();
  await page.getByTestId('addreport-done').click();
  await expect(page).toHaveURL(/\/type$/);
  await expect(page.getByText('Rendu rojula nunchi fever')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Rendu rojula nunchi fever')).toBeVisible();
  noErrors(w);
});

test('Handoff: Back goes Home and makes no second consultation; Request a callback on a requested one goes to Waiting', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto('/talk');
  await expect(page.getByText(LINE1)).toBeVisible();
  await page.getByTestId('talk-finish').click();
  await page.waitForURL(/\/c\/c_[a-z0-9]+\/doctor$/);
  const cid = page.url().match(/\/c\/(c_[a-z0-9]+)\//)[1];
  const count = (await openCalls(request)).length;
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('home-main').or(page.getByTestId('home-active'))).toBeVisible();
  await page.waitForTimeout(500);
  expect((await openCalls(request)).length).toBe(count);
  expect((await getConsult(request, cid)).status).toBe('intake');
  // Asked for the callback, then Back to Handoff: the button goes straight to Waiting, consent is not posted again.
  await apiCall(request, 'POST', `/api/consults/${cid}/consent`, { token: patient, data: { record: true } });
  let posted = 0;
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes(`/api/consults/${cid}/consent`)) posted += 1; });
  await page.goto(`/c/${cid}/doctor`);
  await page.getByTestId('handoff-request').click();
  await expect(page).toHaveURL(new RegExp(`/c/${cid}/waiting$`));
  expect(posted).toBe(0);
  noErrors(w);
});

test('MySummary "Something is wrong" (talk) adds to the same consultation', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto('/talk');
  await expect(page.getByText(LINE1)).toBeVisible();
  await page.getByTestId('talk-finish').click();
  await page.waitForURL(/\/c\/c_[a-z0-9]+\/doctor$/);
  const cid = page.url().match(/\/c\/(c_[a-z0-9]+)\//)[1];
  const count = (await openCalls(request)).length;
  await page.getByTestId('handoff-summary').click();
  await page.getByTestId('summary-wrong').click();
  await expect(page).toHaveURL(new RegExp(`/talk\\?cid=${cid}$`));
  await expect(page.getByText(LINE1)).toBeVisible(); // the saved transcript
  await expect(page.getByTestId('talk-type')).toHaveAttribute('href', `/type?cid=${cid}`);
  await page.getByTestId('talk-finish').click();
  await expect(page).toHaveURL(new RegExp(`/c/${cid}/summary$`));
  expect((await openCalls(request)).length).toBe(count);
  expect((await getConsult(request, cid)).status).toBe('intake');
  noErrors(w);
});

test('MySummary "Something is wrong" (typed) goes to Type and updates the same consultation', async ({ page, request }) => {
  const w = await setup(page, request);
  const transcript = [{ who: 'nurse', text: 'Cheppandi Ravi garu, em ayyindi?' }, { who: 'patient', text: 'Fever undi' }];
  const c = await apiCall(request, 'POST', '/api/consults', { token: patient, data: { type: 'call', intake: { ...INTAKE, via: 'type', transcript } } });
  const count = (await openCalls(request)).length;
  await page.goto(`/c/${c.id}/summary`);
  await page.getByTestId('summary-wrong').click();
  await expect(page).toHaveURL(new RegExp(`/type\\?cid=${c.id}$`));
  await expect(page.getByText('Fever undi')).toBeVisible();
  await page.getByTestId('type-input').fill('Also a headache since today');
  await page.getByTestId('type-send').click();
  await expect(page.getByTestId('type-thinking')).toHaveCount(0);
  await page.getByTestId('type-save').click();
  await expect(page).toHaveURL(new RegExp(`/c/${c.id}/summary$`));
  const after = await getConsult(request, c.id);
  expect(after.intake.transcript.map((l) => l.text)).toContain('Also a headache since today');
  expect(after.intake.concern).toBe('Fever and cold');
  expect((await openCalls(request)).length).toBe(count);
  noErrors(w);
});

test('Emergency: a reload does not send the alert again; "Send again" does', async ({ page, request }) => {
  const w = await setup(page, request);
  await newConsult(request);
  let sent = 0;
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/emergency/alert')) sent += 1; });
  await page.goto('/emergency');
  await expect(page.getByTestId('emergency-alert-sent')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('emergency-alert-sent')).toBeVisible();
  await page.waitForTimeout(800);
  expect(sent).toBe(1);
  await page.getByTestId('emergency-send-again').click();
  await expect(page.getByTestId('emergency-alert-sent')).toBeVisible();
  await expect.poll(() => sent).toBe(2);
  noErrors(w);
});
