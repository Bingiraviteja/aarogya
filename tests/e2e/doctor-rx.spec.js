// doctor-rx flow: DocCall, DocNoAnswer, DocAfter, DocSummaryEdit, DocType, DocNoRx, DocRx, DocRxEdit, DocPdf, RoomPdf.
// Run: PORT=4170 npx playwright test tests/e2e/doctor-rx.spec.js
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { API, apiCall, signIn, resetDemo, fixtures, watchErrors } from './helpers.js';

const SUMMARY = 'Fever and cold for 2 days, 101 °F. Body pains and a mild cough. No BP or diabetes. Advised rest and plenty of fluids. Review if the fever stays after 3 days.';
const INTAKE = { concern: 'Fever and cold', since: '2 days', fever: '101 °F, measured', also: 'Body pains, a little cough', bpSugar: 'None', language: 'te' };
const SHOTS = process.env.SHOTS_DIR || '';

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

const token = async (request, role, phone) => (await apiCall(request, 'POST', '/api/auth/verify', { data: { phone, code: '123456', role } })).token;
const getConsult = (request, cid, tk) => apiCall(request, 'GET', `/api/consults/${cid}`, { token: tk });

/** Ravi asks Dr. Suresh for a callback; Suresh is online (a real doctor drives the call). */
async function liveCall(request) {
  await apiCall(request, 'POST', '/api/demo/config', { data: { autoDoctor: false, simSpeed: 1 } });
  const pt = await token(request, 'patient', '9000000001');
  const dt = await token(request, 'doctor', '9000000100');
  await apiCall(request, 'PUT', '/api/doctor/online', { token: dt, data: { online: true } });
  const c = await apiCall(request, 'POST', '/api/consults', { token: pt, data: { type: 'call', intake: INTAKE } });
  await apiCall(request, 'POST', `/api/consults/${c.id}/consent`, { token: pt, data: { record: true } });
  return { cid: c.id, pt, dt };
}

test.beforeEach(async ({ request }) => {
  await resetDemo(request);
  await apiCall(request, 'POST', '/api/demo/config', { data: { autoDoctor: true, simSpeed: 50 } });
});

test.describe('DocCall', () => {
  test('rings → patient answers → live call controls → Summary and back → End uploads the recording → DocAfter draft', async ({ page, request }) => {
    const w = watchErrors(page);
    const { cid, pt, dt } = await liveCall(request);
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    await page.goto(`/doctor/c/${cid}`);
    await page.getByTestId('doctor-call').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/call$`));
    await expect(page.getByText("Aarogya call · Doctor's app")).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ravi, 34' })).toBeVisible();
    await expect(page.getByText('Fever and cold for 2 days')).toBeVisible();
    await expect(page.getByTestId('doccall-time')).toHaveText('Ringing…');
    await expect(page.getByTestId('doccall-ringing')).toContainText('Calling Ravi');
    await shot(page, 'DocCall-ringing');

    await apiCall(request, 'POST', `/api/consults/${cid}/answer`, { token: pt });
    await expect(page.getByTestId('doccall-notes')).toContainText('Aarogya is taking notes');
    await expect(page.getByTestId('doccall-notes')).toContainText('Recording');
    await expect(page.getByTestId('doccall-time')).toHaveText(/^00:0[0-9]$/);
    await page.waitForTimeout(1500);
    await expect(page.getByTestId('doccall-time')).not.toHaveText('00:00');

    // Mute / speaker / video toggles
    await page.getByTestId('doccall-mute').click();
    await expect(page.getByTestId('doccall-mute')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Muted')).toBeVisible();
    await page.getByTestId('doccall-mute').click();
    await expect(page.getByTestId('doccall-mute')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('doccall-speaker').click();
    await expect(page.getByTestId('doccall-speaker')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('doccall-speaker').click();
    await expect(page.getByTestId('doccall-speaker')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('doccall-video').click();
    await expect(page.getByTestId('doccall-video-note')).toBeVisible();
    await page.getByTestId('doccall-video').click();
    await expect(page.getByTestId('doccall-video-note')).toHaveCount(0);
    await shot(page, 'DocCall');

    // Summary → the patient's summary while the call keeps going → back to the call
    await page.getByTestId('doccall-summary').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}$`));
    expect((await getConsult(request, cid, dt)).status).toBe('in_call');
    await page.getByTestId('doctor-call').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/call$`));
    await expect(page.getByTestId('doccall-notes')).toBeVisible();

    await page.waitForTimeout(1200);
    await page.getByTestId('doccall-end').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/after$`));
    await expect(page.getByTestId('docafter-summary')).toHaveText(SUMMARY);
    const c = await getConsult(request, cid, dt);
    expect(c.status).toBe('drafting');
    expect(c.call.recordingUrl).toMatch(/^\/api\/files\//);
    expect(c.call.durationSec).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId('docafter-play')).toBeEnabled();
    expect(w.errors).toEqual([]);
  });

  test('the patient hangs up → doctor goes to DocAfter and the recording is uploaded', async ({ page, request }) => {
    const { cid, pt, dt } = await liveCall(request);
    await apiCall(request, 'POST', `/api/doctor/consults/${cid}/call`, { token: dt });
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    await page.goto(`/doctor/c/${cid}/call`);
    await expect(page.getByTestId('doccall-time')).toHaveText('Ringing…');
    await apiCall(request, 'POST', `/api/consults/${cid}/answer`, { token: pt });
    await expect(page.getByTestId('doccall-notes')).toBeVisible();
    await page.waitForTimeout(1200);
    await apiCall(request, 'POST', `/api/consults/${cid}/end`, { token: pt });
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/after$`));
    await expect(page.getByTestId('docafter-summary')).toHaveText(SUMMARY);
    await expect.poll(async () => (await getConsult(request, cid, dt)).call.recordingUrl).toMatch(/^\/api\/files\//);
  });

  test('End while ringing stops the call → DocNoAnswer', async ({ page, request }) => {
    const { cid, dt } = await liveCall(request);
    await apiCall(request, 'POST', `/api/doctor/consults/${cid}/call`, { token: dt });
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    await page.goto(`/doctor/c/${cid}/call`);
    await expect(page.getByTestId('doccall-time')).toHaveText('Ringing…');
    await page.getByTestId('doccall-end').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/no-answer$`));
    expect((await getConsult(request, cid, dt)).status).toBe('missed');
  });

  test('nobody answers in 30 seconds → no-answer', async ({ page, request }) => {
    const { cid, dt } = await liveCall(request);
    await apiCall(request, 'POST', `/api/doctor/consults/${cid}/call`, { token: dt });
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    await page.clock.install();
    await page.goto(`/doctor/c/${cid}/call`);
    await expect(page.getByTestId('doccall-time')).toHaveText('Ringing…');
    await page.clock.fastForward(31000);
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/no-answer$`));
    expect((await getConsult(request, cid, dt)).status).toBe('missed');
  });

  test('a call that is not going yet opens the request; a finished one opens DocAfter', async ({ page, request }) => {
    const f = await fixtures(request);
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    await page.goto(`/doctor/c/${f.consults.call.requested}/call`);
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${f.consults.call.requested}$`));
    await page.goto(`/doctor/c/${f.consults.call.drafting}/call`);
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${f.consults.call.drafting}/after$`));
  });
});

test.describe('DocNoAnswer', () => {
  test('missed: copy, Call again rings again, Suggest, Next patient', async ({ page, request }) => {
    const { cid, dt } = await liveCall(request);
    await apiCall(request, 'POST', `/api/doctor/consults/${cid}/call`, { token: dt });
    await apiCall(request, 'POST', `/api/doctor/consults/${cid}/no-answer`, { token: dt });
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const w = watchErrors(page);
    await page.goto(`/doctor/c/${cid}/no-answer`);
    await expect(page.getByRole('heading', { name: 'Ravi did not answer' })).toBeVisible();
    await expect(page.getByTestId('docnoanswer-line')).toContainText(/Rang for \d+ seconds? at \d{1,2}:\d\d [AP]M\. Aarogya is telling him he missed your call\./);
    await shot(page, 'DocNoAnswer');

    await page.getByTestId('docnoanswer-suggest').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/suggest$`));
    await page.goBack();
    await page.getByTestId('docnoanswer-next').click();
    await expect(page).toHaveURL(/\/doctor\/requests$/);
    await page.goBack();

    await page.getByTestId('docnoanswer-call').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/call$`));
    await expect(page.getByTestId('doccall-time')).toHaveText('Ringing…');
    expect((await getConsult(request, cid, dt)).status).toBe('ringing');
    expect(w.errors).toEqual([]);
  });

  test('declined by the patient while the doctor is on DocCall → DocNoAnswer with the declined line', async ({ page, request }) => {
    const { cid, pt, dt } = await liveCall(request);
    await apiCall(request, 'POST', `/api/doctor/consults/${cid}/call`, { token: dt });
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    await page.goto(`/doctor/c/${cid}/call`);
    await expect(page.getByTestId('doccall-time')).toHaveText('Ringing…');
    await apiCall(request, 'POST', `/api/consults/${cid}/decline`, { token: pt });
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/no-answer$`));
    await expect(page.getByTestId('docnoanswer-line')).toContainText('Ravi could not take the call');
  });
});

test.describe('DocAfter', () => {
  test('ended with no upload: spinner, then the fallback draft; every link', async ({ page, request }) => {
    const f = await fixtures(request);
    const cid = f.consults.call.ended;
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const w = watchErrors(page);
    await page.goto(`/doctor/c/${cid}/after`);
    await expect(page.getByRole('heading', { name: 'Ravi, 34' })).toBeVisible();
    await expect(page.getByTestId('docafter-sub')).toHaveText('Call ended · 8 min 12 sec');
    await expect(page.getByTestId('docafter-drafting')).toBeVisible();
    await expect(page.getByTestId('docafter-summary')).toHaveText(SUMMARY, { timeout: 15000 });
    await expect(page.getByText('Written by Aarogya from the call. The patient sees it after you send.')).toBeVisible();
    await expect(page.getByText('Now the prescription')).toBeVisible();
    await expect(page.getByText('Say the medicines and doses. I will write them and make the PDF.')).toBeVisible();
    await shot(page, 'DocAfter');

    await page.getByTestId('docafter-edit').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/summary$`));
    await page.goBack();
    await page.getByTestId('docafter-type').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/type$`));
    await page.goBack();
    await page.getByTestId('docafter-norx').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/no-rx$`));
    await page.goBack();
    await page.getByTestId('docafter-speak').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx`));
    expect(w.errors).toEqual([]);
  });
});

test.describe('DocSummaryEdit', () => {
  test('edit by typing, Say the change (voice → edited text), Save → DocAfter; back', async ({ page, request }) => {
    const f = await fixtures(request);
    const cid = f.consults.call.drafting;
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const w = watchErrors(page);
    await page.goto(`/doctor/c/${cid}/summary`);
    await expect(page.getByRole('heading', { name: 'Edit the summary' })).toBeVisible();
    await expect(page.getByText('Ravi, 34 · he sees this after you send')).toBeVisible();
    await expect(page.getByTestId('docsummaryedit-text')).toHaveValue(SUMMARY);
    await expect(page.getByText('For example: add that he has no allergies')).toBeVisible();
    await expect(page.getByText('The recording is never changed, only the written summary.')).toBeVisible();
    await shot(page, 'DocSummaryEdit');

    await page.getByTestId('docsummaryedit-say').click();
    await expect(page.getByText('Listening… tap when done')).toBeVisible();
    await page.waitForTimeout(600);
    await page.getByTestId('docsummaryedit-say').click();
    await expect(page.getByTestId('docsummaryedit-text')).toHaveValue(/No known allergies\.$/);
    await expect(page.getByText(/You said:/)).toBeVisible();

    await page.getByTestId('docsummaryedit-text').fill('Fever for 2 days. Rest and fluids. No known allergies.');
    await page.getByTestId('docsummaryedit-save').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/after$`));
    await expect(page.getByTestId('docafter-summary')).toHaveText('Fever for 2 days. Rest and fluids. No known allergies.');

    // Empty text is refused; back arrow returns without saving
    await page.goto(`/doctor/c/${cid}/summary`);
    await page.getByTestId('docsummaryedit-text').fill('');
    await page.getByTestId('docsummaryedit-save').click();
    await expect(page.getByRole('alert')).toContainText('Write the summary first');
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/after$`));
    expect(w.errors).toEqual([]);
  });

  test('opened from RoomLive with ?back= returns there', async ({ page, request }) => {
    const f = await fixtures(request);
    const cid = f.consults.visit.drafting;
    await signIn(page, request, { role: 'doctor', phone: '9000000101' });
    await page.goto(`/doctor/c/${cid}/summary?back=${encodeURIComponent(`/doctor/room/${cid}/pdf`)}`);
    await page.getByTestId('docsummaryedit-save').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/room/${cid}/pdf$`));
  });
});

test.describe('DocRx + DocRxEdit', () => {
  test('speak → items; edit chips (single/multi/custom days); add; remove; say it again; looks right → DocPdf', async ({ page, request }) => {
    const f = await fixtures(request);
    const cid = f.consults.call.drafting;
    const dt = f.tokens.suresh;
    await apiCall(request, 'PUT', `/api/doctor/consults/${cid}/rx`, { token: dt, data: { items: [], advice: '' } });
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const w = watchErrors(page);
    await page.goto(`/doctor/c/${cid}/after`);
    await page.getByTestId('docafter-speak').click();
    await expect(page.getByRole('heading', { name: 'Prescription for Ravi' })).toBeVisible();
    await expect(page.getByText('Fever and cold · 2 days')).toBeVisible();
    await expect(page.getByText('Listening…')).toBeVisible();
    await page.waitForTimeout(700);
    await page.getByTestId('docrx-done').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx$`));
    await expect(page.getByTestId('docrx-said')).toContainText('Paracetamol 650, three times a day after food');
    await expect(page.getByTestId('docrx-item-0')).toContainText('Paracetamol 650 mg');
    await expect(page.getByTestId('docrx-item-0')).toContainText('1 tablet · 3 times a day · after food · 3 days');
    await expect(page.getByTestId('docrx-item-1')).toContainText('Cetirizine 10 mg');
    await expect(page.getByTestId('docrx-item-1')).toContainText('1 tablet · at night · 3 days');
    await expect(page.getByTestId('docrx-advice')).toHaveText('Rest and plenty of fluids');
    await expect(page.getByText('Please check every dose. Nothing is sent until you approve.')).toBeVisible();
    await shot(page, 'DocRx');

    // Edit medicine 1
    await page.getByTestId('docrx-item-0-edit').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx/0`));
    await expect(page.getByRole('heading', { name: 'Medicine 1' })).toBeVisible();
    await expect(page.getByText('Prescription for Ravi')).toBeVisible();
    await expect(page.getByTestId('docrxedit-name')).toHaveValue('Paracetamol 650 mg');
    await expect(page.getByTestId('docrxedit-amount-1')).toHaveAttribute('aria-pressed', 'true');
    for (const i of [0, 1, 2]) await expect(page.getByTestId(`docrxedit-time-${i}`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('docrxedit-food-1')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('docrxedit-days-1')).toHaveAttribute('aria-pressed', 'true');
    await shot(page, 'DocRxEdit');
    // amount is single-select
    await page.getByTestId('docrxedit-amount-2').click();
    await expect(page.getByTestId('docrxedit-amount-2')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('docrxedit-amount-1')).toHaveAttribute('aria-pressed', 'false');
    // times are multi-select
    await page.getByTestId('docrxedit-time-1').click();
    await expect(page.getByTestId('docrxedit-time-1')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('docrxedit-time-0')).toHaveAttribute('aria-pressed', 'true');
    // food single
    await page.getByTestId('docrxedit-food-0').click();
    await expect(page.getByTestId('docrxedit-food-1')).toHaveAttribute('aria-pressed', 'false');
    // days single + custom
    await page.getByTestId('docrxedit-days-3').click();
    await expect(page.getByTestId('docrxedit-days-1')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('docrxedit-days-other').click();
    await page.getByTestId('docrxedit-days-custom').fill('10');
    await page.getByTestId('docrxedit-name').fill('Paracetamol 500 mg');
    await page.getByTestId('docrxedit-save').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx$`));
    await expect(page.getByTestId('docrx-item-0')).toContainText('Paracetamol 500 mg');
    await expect(page.getByTestId('docrx-item-0')).toContainText('2 tablets · twice a day · before food · 10 days');

    // Validation: no times
    await page.getByTestId('docrx-item-1-edit').click();
    await page.getByTestId('docrxedit-time-2').click();
    await page.getByTestId('docrxedit-save').click();
    await expect(page.getByRole('alert')).toContainText('Pick when to take it');
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx$`));

    // Add a medicine (idx=new)
    await page.getByTestId('docrx-add').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx/new`));
    await expect(page.getByRole('heading', { name: 'Medicine 3' })).toBeVisible();
    await expect(page.getByTestId('docrxedit-remove')).toHaveCount(0);
    await page.getByTestId('docrxedit-save').click();
    await expect(page.getByRole('alert')).toContainText('Write the medicine name');
    await page.getByTestId('docrxedit-name').fill('Amoxicillin 500mg');
    await page.getByTestId('docrxedit-amount-0').click();
    await page.getByTestId('docrxedit-days-2').click();
    await page.getByTestId('docrxedit-save').click();
    await expect(page.getByTestId('docrx-item-2')).toContainText('Amoxicillin 500 mg');
    await expect(page.getByTestId('docrx-item-2')).toContainText('Half tablet · 3 times a day · after food · 5 days');

    // Remove it again
    await page.getByTestId('docrx-item-2-edit').click();
    await page.getByTestId('docrxedit-remove').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx$`));
    await expect(page.getByTestId('docrx-item-2')).toHaveCount(0);
    const c = await getConsult(request, cid, dt);
    expect(c.rx.items.map((x) => x.name)).toEqual(['Paracetamol', 'Cetirizine']);
    expect(c.rx.items[0]).toMatchObject({ strength: '500 mg', amount: '2 tablets', times: ['morning', 'night'], food: 'before', days: 10 });

    // Say it again → listens again and rewrites
    await page.getByTestId('docrx-again').click();
    await expect(page.getByText('Listening…')).toBeVisible();
    await page.waitForTimeout(500);
    await page.getByTestId('docrx-done').click();
    await expect(page.getByTestId('docrx-item-0')).toContainText('Paracetamol 650 mg');

    await page.getByTestId('docrx-ok').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/pdf$`));
    await page.getByTestId('pdf-back').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx$`));
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/after$`));
    expect(w.errors).toEqual([]);
  });

  test('editing a medicine that is gone shows a way back', async ({ page, request }) => {
    const f = await fixtures(request);
    const cid = f.consults.call.drafting;
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    await page.goto(`/doctor/c/${cid}/rx/9`);
    await expect(page.getByRole('heading', { name: 'Medicine not found' })).toBeVisible();
    await page.getByTestId('docrxedit-back').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx$`));
  });
});

test.describe('DocType', () => {
  test('empty → add a medicine → advice → Make the PDF; Speak it instead', async ({ page, request }) => {
    const f = await fixtures(request);
    const cid = f.consults.call.drafting;
    const dt = f.tokens.suresh;
    await apiCall(request, 'PUT', `/api/doctor/consults/${cid}/rx`, { token: dt, data: { items: [], advice: '' } });
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const w = watchErrors(page);
    await page.goto(`/doctor/c/${cid}/type`);
    await expect(page.getByRole('heading', { name: 'Type the prescription' })).toBeVisible();
    await expect(page.getByText('Ravi, 34 · fever and cold, 2 days')).toBeVisible();
    await expect(page.getByTestId('doctype-empty')).toContainText('No medicines yet');
    await shot(page, 'DocType');
    await page.getByTestId('doctype-pdf').click();
    await expect(page.getByRole('alert')).toContainText('Add at least one medicine');

    await page.getByTestId('doctype-advice').fill('Rest and plenty of fluids. Review if the fever stays after 3 days.');
    await page.getByTestId('doctype-add').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx/new`));
    await page.getByTestId('docrxedit-name').fill('Paracetamol 650 mg');
    await page.getByTestId('docrxedit-save').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/type$`));
    await expect(page.getByTestId('doctype-item-0')).toContainText('Paracetamol 650 mg');
    await expect(page.getByTestId('doctype-advice')).toHaveValue('Rest and plenty of fluids. Review if the fever stays after 3 days.');

    await page.getByTestId('doctype-item-0-edit').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx/0`));
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/type$`));

    await page.getByTestId('doctype-advice').fill('Rest. Fluids.');
    await page.getByTestId('doctype-pdf').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/pdf$`));
    await expect(page.getByTestId('prescription-doc')).toContainText('Rest. Fluids.');
    expect((await getConsult(request, cid, dt)).rx.advice).toBe('Rest. Fluids.');

    await page.goto(`/doctor/c/${cid}/type`);
    await page.getByTestId('doctype-speak').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/after$`));
    await page.goto(`/doctor/c/${cid}/type`);
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/after$`));
    expect(w.errors).toEqual([]);
  });
});

test.describe('DocNoRx', () => {
  test('follow-up toggle (creates/removes the reminder), Add medicines after all, Send → Next patient', async ({ page, request }) => {
    const f = await fixtures(request);
    const cid = f.consults.call.drafting;
    const dt = f.tokens.suresh;
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const w = watchErrors(page);
    await page.goto(`/doctor/c/${cid}/no-rx`);
    await expect(page.getByRole('heading', { name: 'Send without medicines' })).toBeVisible();
    await expect(page.getByText(/^Ravi, 34 · call ended \d{1,2}:\d\d [AP]M$/)).toBeVisible();
    await expect(page.getByTestId('docnorx-summary')).toHaveText(SUMMARY);
    await expect(page.getByText('No medicines prescribed.')).toBeVisible();
    await expect(page.getByTestId('follow-toggle')).toHaveText('Remind me to call Ravi in 3 days');
    await shot(page, 'DocNoRx');

    await page.getByTestId('follow-toggle').click();
    await expect(page.getByTestId('follow-toggle')).toHaveText('Reminder set: call Ravi in 3 days');
    await expect(page.getByTestId('follow-toggle')).toHaveAttribute('aria-pressed', 'true');
    let rems = await apiCall(request, 'GET', '/api/doctor/reminders', { token: dt });
    expect(JSON.stringify(rems)).toContain(cid);
    await page.getByTestId('follow-toggle').click();
    await expect(page.getByTestId('follow-toggle')).toHaveText('Remind me to call Ravi in 3 days');
    rems = await apiCall(request, 'GET', '/api/doctor/reminders', { token: dt });
    expect(JSON.stringify(rems)).not.toContain(cid);
    await page.getByTestId('follow-toggle').click();
    await expect(page.getByTestId('follow-toggle')).toHaveAttribute('aria-pressed', 'true');

    await page.getByTestId('docnorx-add').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/after$`));
    await page.goBack();
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/after$`));
    await page.goBack();

    await page.getByTestId('docnorx-advice').fill('Rest and plenty of fluids. Call back if the fever stays after 3 days.');
    await page.getByTestId('docnorx-send').click();
    await expect(page.getByTestId('sent-status')).toHaveText('Sent to Ravi');
    await shot(page, 'DocNoRx-sent');
    const c = await getConsult(request, cid, dt);
    expect(c.status).toBe('sent');
    expect(c.rx.noMedicines).toBe(true);
    expect(c.rx.items).toEqual([]);
    expect(c.rx.advice).toBe('Rest and plenty of fluids. Call back if the fever stays after 3 days.');
    expect(c.rx.pdfUrl).toBeTruthy();
    expect(c.followUp).toBeTruthy();
    rems = await apiCall(request, 'GET', '/api/doctor/reminders', { token: dt });
    expect(JSON.stringify(rems).split(cid).length - 1).toBe(1);
    await page.getByTestId('docnorx-next').click();
    await expect(page).toHaveURL(/\/doctor\/requests$/);
    expect(w.errors).toEqual([]);
  });
});

test.describe('DocPdf', () => {
  test('preview of the real data, Change something, follow-up, Send → toast, sent, patient gets it, Next patient', async ({ page, request }) => {
    const f = await fixtures(request);
    const cid = f.consults.call.drafting;
    const dt = f.tokens.suresh;
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    const w = watchErrors(page);
    await page.goto(`/doctor/c/${cid}/pdf`);
    await expect(page.getByRole('heading', { name: 'Prescription.pdf' })).toBeVisible();
    await expect(page.getByText('1 page · ready to send')).toBeVisible();
    const doc = page.getByTestId('prescription-doc');
    await expect(doc).toContainText('Dr. Suresh Rao');
    await expect(doc).toContainText('MBBS, MD (General Medicine)');
    await expect(doc).toContainText('Ravi, 34 years');
    await expect(doc).toContainText('online consultation');
    await expect(doc).toContainText('Fever and cold for 2 days');
    await expect(doc).toContainText('1. Paracetamol 650 mg');
    await expect(doc).toContainText('1 tablet, 3 times a day, after food · 3 days');
    await expect(doc).toContainText('2. Cetirizine 10 mg');
    await expect(doc).toContainText('1 tablet at night · 3 days');
    await expect(doc).toContainText('Rest and plenty of fluids. Review if the fever stays after 3 days.');
    await expect(doc).toContainText(/Signed digitally · \d{1,2}:\d\d [AP]M/);
    await shot(page, 'DocPdf');

    await page.getByTestId('pdf-change').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx$`));
    await page.goBack();

    await page.getByTestId('follow-toggle').click();
    await expect(page.getByTestId('follow-toggle')).toHaveText('Reminder set: call Ravi in 3 days');

    await page.getByTestId('pdf-send').click();
    await expect(page.getByTestId('sent-toast')).toContainText('Sent to Ravi');
    await expect(page.getByTestId('sent-toast')).toContainText('Summary, recording and prescription'); // fixtures carry a sample recording
    await expect(page.getByTestId('sent-status')).toHaveText('Sent to Ravi');
    await expect(page.getByTestId('pdf-change')).toHaveCount(0);
    await expect(page.getByTestId('pdf-send')).toHaveCount(0);
    await shot(page, 'DocPdf-sent');

    const c = await getConsult(request, cid, f.tokens.patient);
    expect(c.status).toBe('sent');
    expect(c.rx.signedAt).toBeTruthy();
    const pdf = await request.get(`${API}${c.rx.pdfUrl}`, { headers: { Authorization: `Bearer ${f.tokens.patient}` } });
    expect(pdf.ok()).toBeTruthy();
    expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF');
    const rems = await apiCall(request, 'GET', '/api/doctor/reminders', { token: dt });
    expect(JSON.stringify(rems)).toContain(cid);

    // Refresh keeps the sent state
    await page.reload();
    await expect(page.getByTestId('sent-status')).toBeVisible();
    await expect(page.getByText('1 page · sent')).toBeVisible();
    await page.getByTestId('pdf-next').click();
    await expect(page).toHaveURL(/\/doctor\/requests$/);
    expect(w.errors).toEqual([]);
  });

  test('a visit consult on DocPdf opens RoomPdf', async ({ page, request }) => {
    const f = await fixtures(request);
    await signIn(page, request, { role: 'doctor', phone: '9000000101' });
    await page.goto(`/doctor/c/${f.consults.visit.drafting}/pdf`);
    await expect(page).toHaveURL(new RegExp(`/doctor/room/${f.consults.visit.drafting}/pdf$`));
  });
});

test.describe('RoomPdf', () => {
  test('visit wording, back + Change something → RoomLive, Send → sent', async ({ page, request }) => {
    const f = await fixtures(request);
    const cid = f.consults.visit.drafting;
    await signIn(page, request, { role: 'doctor', phone: '9000000101' });
    const w = watchErrors(page);
    await page.goto(`/doctor/room/${cid}/pdf`);
    const doc = page.getByTestId('prescription-doc');
    await expect(doc).toContainText('Dr. Anitha Reddy');
    await expect(doc).toContainText('visit at Yashoda Hospitals');
    await expect(page.getByTestId('follow-toggle')).toHaveText('Remind me to call Ravi in 3 days');
    await shot(page, 'RoomPdf');
    await expect(page.getByTestId('pdf-change')).toHaveAttribute('href', `/doctor/room/${cid}/live`);
    await expect(page.getByTestId('pdf-back')).toHaveAttribute('href', `/doctor/room/${cid}/live`);
    await page.getByTestId('pdf-send').click();
    await expect(page.getByTestId('sent-status')).toHaveText('Sent to Ravi');
    expect((await getConsult(request, cid, f.tokens.anitha)).status).toBe('sent');
    await page.getByTestId('pdf-next').click();
    await expect(page).toHaveURL(/\/doctor\/requests$/);
    expect(w.errors).toEqual([]);
  });

  test('visit ended with nothing drafted: spinner, then the draft appears', async ({ page, request }) => {
    const f = await fixtures(request);
    const cid = f.consults.visit.ended;
    await signIn(page, request, { role: 'doctor', phone: '9000000101' });
    await page.goto(`/doctor/room/${cid}/pdf`);
    await expect(page.getByTestId('pdf-drafting')).toBeVisible();
    await expect(page.getByTestId('prescription-doc')).toContainText('Paracetamol 650 mg', { timeout: 15000 });
    await expect(page.getByTestId('pdf-send')).toBeEnabled();
  });
});

test.describe('navigation fixes', () => {
  test('a phone clock 45 s ahead still rings normally; the call timer starts at zero', async ({ page, request }) => {
    const { cid, pt, dt } = await liveCall(request);
    await apiCall(request, 'POST', `/api/doctor/consults/${cid}/call`, { token: dt });
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    await page.clock.install({ time: new Date(Date.now() + 45_000) });
    await page.goto(`/doctor/c/${cid}/call`);
    await expect(page.getByTestId('doccall-time')).toHaveText('Ringing…');
    await page.waitForTimeout(3000);
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/call$`));
    await expect(page.getByTestId('doccall-time')).toHaveText('Ringing…');
    expect((await getConsult(request, cid, dt)).status).toBe('ringing');
    await apiCall(request, 'POST', `/api/consults/${cid}/answer`, { token: pt });
    await expect(page.getByTestId('doccall-notes')).toBeVisible();
    await expect(page.getByTestId('doccall-time')).toHaveText(/^00:0[0-9]$/);
    // and the ring still times out 30 s after this phone first saw it
    await page.getByTestId('doccall-end').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/after$`));
  });

  test('a phone clock 45 s ahead: the ring times out 30 s after this screen saw it, not at once', async ({ page, request }) => {
    const { cid, dt } = await liveCall(request);
    await apiCall(request, 'POST', `/api/doctor/consults/${cid}/call`, { token: dt });
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });
    await page.clock.install({ time: new Date(Date.now() + 45_000) });
    await page.goto(`/doctor/c/${cid}/call`);
    await expect(page.getByTestId('doccall-time')).toHaveText('Ringing…');
    await page.clock.fastForward(20_000);
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/call$`));
    await page.clock.fastForward(11_000);
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/no-answer$`));
  });

  test('after Send: no edit, add or voice controls; the edit routes open the PDF', async ({ page, request }) => {
    const f = await fixtures(request);
    const cid = f.consults.call.drafting;
    await apiCall(request, 'POST', `/api/doctor/consults/${cid}/send`, { token: f.tokens.suresh, data: {} });
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });

    await page.goto(`/doctor/c/${cid}/rx`);
    await expect(page.getByTestId('docrx-item-0')).toBeVisible();
    await expect(page.getByTestId('sent-line')).toHaveText('Already sent to the patient');
    await expect(page.getByTestId('docrx-item-0-edit')).toHaveCount(0);
    await expect(page.getByTestId('docrx-add')).toHaveCount(0);
    await expect(page.getByTestId('docrx-again')).toHaveCount(0);

    await page.goto(`/doctor/c/${cid}/type`);
    await expect(page.getByTestId('doctype-item-0')).toBeVisible();
    await expect(page.getByTestId('sent-line')).toBeVisible();
    await expect(page.getByTestId('doctype-item-0-edit')).toHaveCount(0);
    await expect(page.getByTestId('doctype-add')).toHaveCount(0);
    await expect(page.getByTestId('doctype-speak')).toHaveCount(0);
    await expect(page.getByTestId('doctype-advice')).toHaveAttribute('readonly', '');

    await page.goto(`/doctor/c/${cid}/after`);
    await expect(page.getByTestId('sent-line')).toBeVisible();
    await expect(page.getByTestId('docafter-speak')).toHaveCount(0);
    await expect(page.getByTestId('docafter-edit')).toHaveCount(0);

    for (const path of ['rx/0', 'rx/new', 'summary']) {
      await page.goto(`/doctor/c/${cid}/${path}`);
      await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/pdf$`));
      await expect(page.getByTestId('sent-status')).toBeVisible();
    }
    // the redirect replaced the form: Back does not land on it again
    await page.goBack();
    await expect(page).not.toHaveURL(/\/summary$/);
  });

  test('save in DocRxEdit, then Back, does not re-open the form (no duplicate medicine)', async ({ page, request }) => {
    const f = await fixtures(request);
    const cid = f.consults.call.drafting;
    const before = (await getConsult(request, cid, f.tokens.suresh)).rx.items.length;
    await signIn(page, request, { role: 'doctor', phone: '9000000100' });

    // From the list: Add → Save → back on the list; Back leaves the list, never to the form.
    await page.goto(`/doctor/c/${cid}/after`);
    await page.goto(`/doctor/c/${cid}/rx`);
    await page.getByTestId('docrx-add').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx/new`));
    await page.getByTestId('docrxedit-name').fill('Pantoprazole 40 mg');
    await page.getByTestId('docrxedit-save').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx$`));
    await expect(page.getByTestId(`docrx-item-${before}`)).toContainText('Pantoprazole');
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/after$`));

    // Opened directly (no list behind it): Save replaces the form.
    await page.goto(`/doctor/c/${cid}/rx/0?back=${encodeURIComponent(`/doctor/c/${cid}/rx`)}`);
    await page.getByTestId('docrxedit-days-2').click();
    await page.getByTestId('docrxedit-save').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx$`));
    await page.goBack();
    await expect(page).not.toHaveURL(/\/rx\/0/);

    // Cancel (Back on the form) does not leave the form in history either.
    await page.goto(`/doctor/c/${cid}/type`);
    await page.getByTestId('doctype-item-0-edit').click();
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/type$`));
    await page.goBack();
    await expect(page).not.toHaveURL(/\/rx\/0/);

    expect((await getConsult(request, cid, f.tokens.suresh)).rx.items.length).toBe(before + 1);
  });
});
