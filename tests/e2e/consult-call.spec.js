// consult-call flow: Incoming (route + global overlay), Missed, InCall, Preparing, AfterCall / VisitDone,
// Transcript, Prescription, Reminders, Schedule. Every button and link, happy path and branches.
import { test, expect } from '@playwright/test';
import { apiCall, signIn, fixtures, watchErrors } from './helpers.js';

let fx;
let T; // tokens

async function setup(page, request) {
  fx = await fixtures(request, true);
  T = fx.tokens;
  await apiCall(request, 'POST', '/api/demo/config', { data: { simSpeed: 50, autoDoctor: true } });
  await signIn(page, request);
  return watchErrors(page);
}
const C = () => fx.consults.call;
const V = () => fx.consults.visit;
const get = (request, id) => apiCall(request, 'GET', `/api/consults/${id}`, { token: T.patient });
const noErrors = (w) => expect(w.errors, w.errors.join('\n')).toEqual([]);

test.use({ timezoneId: 'Asia/Kolkata' });

// Each test leaves sim timers behind (auto-doctor retries ring Ravi again): reset the store between tests.
test.afterEach(async ({ request }) => {
  await apiCall(request, 'POST', '/api/demo/config', { data: { simSpeed: 50, autoDoctor: true } }).catch(() => {});
  await apiCall(request, 'POST', '/api/demo/reset').catch(() => {});
});

// ------------------------------------------------------------------ Incoming (route)
test('Incoming: shows the ringing doctor; Decline goes to Missed', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto(`/c/${C().ringing}/incoming`);
  const s = page.getByTestId('incoming-screen');
  await expect(s.getByRole('heading', { name: 'Dr. Suresh Rao', exact: true })).toBeVisible();
  await expect(s.getByText('General Physician')).toBeVisible();
  await expect(s.getByText('About your fever and cold')).toBeVisible();
  await expect(s.getByText('Aarogya joins and records this call, with your consent.')).toBeVisible();
  await page.getByTestId('incoming-decline').click();
  await expect(page).toHaveURL(new RegExp(`/c/${C().ringing}/missed$`));
  await expect(page.getByText('You missed the call')).toBeVisible();
  expect((await get(request, C().ringing)).status).toBe('missed');
  noErrors(w);
});

test('Incoming: Answer opens the call', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto(`/c/${C().ringing}/incoming`);
  await page.getByTestId('incoming-answer').click();
  await expect(page).toHaveURL(new RegExp(`/c/${C().ringing}/call$`));
  await expect(page.getByTestId('incall-screen')).toBeVisible();
  expect((await get(request, C().ringing)).status).toBe('in_call');
  noErrors(w);
});

test('Incoming: a call that is no longer ringing follows the consult', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto(`/c/${C().missed}/incoming`);
  await expect(page).toHaveURL(new RegExp(`/c/${C().missed}/missed$`));
  noErrors(w);
});

// ------------------------------------------------------------------ IncomingOverlay (global)
test('Overlay: doctor rings on any screen → Answer → InCall → End → Preparing → signed → AfterCall', async ({ page, request }) => {
  test.setTimeout(90_000);
  const w = await setup(page, request);
  await apiCall(request, 'POST', '/api/demo/config', { data: { simSpeed: 1 } }); // keep it ringing; sign after ~6 s
  const cid = C().requested;
  await page.goto('/history');
  await page.waitForTimeout(800); // live socket up
  // No doctor is online, so the stand-in rings ~10 s after the patient asks for the call, and later signs.
  // (A call placed by a real doctor is never signed by the stand-in.)
  await apiCall(request, 'POST', `/api/consults/${cid}/callnow`, { token: T.patient });
  const overlay = page.getByTestId('incoming-overlay');
  await expect(overlay).toBeVisible({ timeout: 25_000 });
  await expect(overlay.getByRole('heading', { name: 'Dr. Suresh Rao', exact: true })).toBeVisible();
  await overlay.getByTestId('incoming-answer').click();
  await expect(page).toHaveURL(new RegExp(`/c/${cid}/call$`));
  await expect(overlay).toHaveCount(0);
  await expect(page.getByTestId('incall-timer')).toHaveText(/^00:0\d$/);
  await page.getByTestId('incall-end').click();
  await expect(page).toHaveURL(new RegExp(`/c/${cid}/preparing$`));
  await expect(page.getByTestId('preparing-open')).toBeDisabled();
  await expect(page.getByTestId('preparing-step-summary')).toHaveAttribute('data-done', 'true');
  // the auto-doctor signs after ~6 s; the button turns on live
  await expect(page.getByTestId('preparing-open')).toBeEnabled({ timeout: 20_000 });
  await expect(page.getByTestId('preparing-step-signed')).toHaveAttribute('data-done', 'true');
  await page.getByTestId('preparing-open').click();
  await expect(page).toHaveURL(new RegExp(`/c/${cid}$`));
  await expect(page.getByTestId('aftercall-screen')).toBeVisible();
  await expect(page.getByTestId('result-summary')).toContainText('Rest and drink plenty of fluids');
  noErrors(w);
});

test('Overlay: Decline → Missed; 30 s with no answer → server marks it missed and the overlay goes', async ({ page, request }) => {
  const w = await setup(page, request);
  await apiCall(request, 'POST', '/api/demo/config', { data: { simSpeed: 1 } });
  await page.goto('/history');
  await page.waitForTimeout(800);
  await apiCall(request, 'POST', `/api/doctor/consults/${C().requested}/call`, { token: T.suresh });
  await page.getByTestId('incoming-overlay').getByTestId('incoming-decline').click();
  await expect(page).toHaveURL(new RegExp(`/c/${C().requested}/missed$`));
  expect((await get(request, C().requested)).call.declined).toBe(true);

  // Timeout branch: 30 s at speed 30 → 1 s.
  await apiCall(request, 'POST', '/api/demo/config', { data: { simSpeed: 30 } });
  await page.goto('/history');
  await page.waitForTimeout(800);
  await apiCall(request, 'POST', `/api/doctor/consults/${C().suggested}/call`, { token: T.suresh });
  await expect(page.getByTestId('incoming-overlay')).toBeVisible();
  await expect(page.getByTestId('incoming-overlay')).toHaveCount(0, { timeout: 8000 });
  expect((await get(request, C().suggested)).status).toBe('missed');
  noErrors(w);
});

// ------------------------------------------------------------------ Missed
test('Missed: copy + Ask the doctor to call now → Waiting', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto(`/c/${C().missed}/missed`);
  await expect(page.getByText('You missed the call')).toBeVisible();
  await expect(page.getByText(/Dr\. Suresh Rao called at \d{1,2}:\d{2} (AM|PM)/)).toBeVisible();
  await expect(page.getByText('Doctor call miss ayyindi. Malli call cheyamantara?')).toBeVisible();
  await expect(page.getByText('General Physician · has your summary')).toBeVisible();
  // The fixture's call came from the doctor, not the stand-in, so nothing retries by itself (the old copy promised a
  // retry for every missed call).
  await expect(page.getByText('The doctor will call you again when free. Or ask for a call now.')).toBeVisible();
  await page.getByTestId('missed-callnow').click();
  await expect(page).toHaveURL(new RegExp(`/c/${C().missed}/waiting$`));
  expect(['requested', 'ringing', 'missed']).toContain((await get(request, C().missed)).status);
  noErrors(w);
});

test('Missed: "I am busy" → NewTime and "Cancel request" → CancelCallback', async ({ page, request }) => {
  const w = await setup(page, request);
  await page.goto(`/c/${C().missed}/missed`);
  await page.getByTestId('missed-cancel').click();
  await expect(page).toHaveURL(new RegExp(`/c/${C().missed}/cancel$`));
  await page.goto(`/c/${C().missed}/missed`);
  await page.getByTestId('missed-later').click();
  // "Later" asks for the doctor's next free slot: NewTime shows it and Okay waits for it.
  await expect(page).toHaveURL(new RegExp(`/c/${C().missed}/new-time$`));
  await expect(page.getByTestId('newtime-time')).toHaveText(/^(Today|Tomorrow), \d{1,2}:\d{2} [AP]M$/);
  expect((await get(request, C().missed)).status).toBe('suggested');
  await page.getByTestId('newtime-ok').click();
  await expect(page).toHaveURL(new RegExp(`/c/${C().missed}/waiting$`));
  expect((await get(request, C().missed)).status).toBe('requested');
  noErrors(w);
});

// ------------------------------------------------------------------ InCall
test('InCall: timer, speaker, mute, video (disabled), report, minimise, end', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().in_call;
  await page.goto(`/c/${cid}/call`);
  await expect(page.getByRole('heading', { name: 'Dr. Suresh Rao', exact: true })).toBeVisible();
  await expect(page.getByText('Aarogya is listening')).toBeVisible();
  await expect(page.getByText('Recording', { exact: true })).toBeVisible();
  const timer = page.getByTestId('incall-timer');
  await expect(timer).toHaveText(/^\d\d:\d\d$/);
  const t1 = await timer.textContent();
  await page.waitForTimeout(1300);
  expect(await timer.textContent()).not.toBe(t1);

  const mute = page.getByTestId('incall-mute');
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Unmute')).toBeVisible();
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'false');

  const speaker = page.getByTestId('incall-speaker');
  await speaker.click();
  await expect(speaker).toHaveAttribute('aria-pressed', 'true');

  const video = page.getByTestId('incall-video');
  await expect(video).toHaveAttribute('aria-disabled', 'true');
  await video.click({ force: true }); // aria-disabled: looks off, still explains why
  await expect(page.getByText('Video calls are coming soon. Audio works now.')).toBeVisible();

  await page.getByTestId('incall-report').click();
  await expect(page).toHaveURL(new RegExp(`/reports/add\\?cid=${cid}&back=`));
  expect(decodeURIComponent(new URL(page.url()).searchParams.get('back'))).toBe(`/c/${cid}/call`);

  await page.goto(`/c/${cid}/call`);
  await page.getByTestId('incall-minimise').click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto(`/c/${cid}/call`);
  await page.getByTestId('incall-end').click();
  await expect(page).toHaveURL(new RegExp(`/c/${cid}/preparing$`));
  expect(['ended', 'drafting', 'sent']).toContain((await get(request, cid)).status);
  noErrors(w);
});

test('InCall: when the doctor ends the call the patient moves to Preparing', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().in_call;
  await page.goto(`/c/${cid}/call`);
  await expect(page.getByTestId('incall-screen')).toBeVisible();
  await page.waitForTimeout(500);
  await apiCall(request, 'POST', `/api/doctor/consults/${cid}/end`, { token: T.suresh });
  await expect(page).toHaveURL(new RegExp(`/c/${cid}/preparing$`));
  noErrors(w);
});

// ------------------------------------------------------------------ Preparing
test('Preparing: live steps, rating saved, opens once the doctor signs; recording plays on AfterCall', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().drafting;
  await page.goto(`/c/${cid}/preparing`);
  await expect(page.getByText('Call ended')).toBeVisible();
  await expect(page.getByText('8 min 12 sec with Dr. Suresh Rao')).toBeVisible();
  await expect(page.getByText('Call ayipoindi. Doctor mee prescription rasthunnaru.')).toBeVisible();
  await expect(page.getByTestId('preparing-step-summary')).toHaveAttribute('data-done', 'true');
  await expect(page.getByTestId('preparing-step-signed')).toHaveAttribute('data-done', 'false');
  await expect(page.getByTestId('preparing-open')).toBeDisabled();

  await page.getByTestId('preparing-rate-4').click();
  await expect(page.getByTestId('preparing-rated')).toHaveText('Thank you. The doctor does not see who rated.');
  await expect(page.getByTestId('preparing-rate-4')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => (await get(request, cid)).rating).toBe(4);

  // The doctor's phone uploads the call recording and signs.
  const res = await request.fetch(`http://localhost:${process.env.PORT || 4100}/api/doctor/consults/${cid}/recording`, {
    method: 'POST', headers: { Authorization: `Bearer ${T.suresh}` },
    multipart: { audio: { name: 'call.webm', mimeType: 'audio/webm', buffer: Buffer.from('fake-webm-audio-bytes') }, durationSec: '492' },
  });
  expect(res.ok()).toBeTruthy();
  await apiCall(request, 'POST', `/api/doctor/consults/${cid}/send`, { token: T.suresh, data: {} });
  await expect(page.getByTestId('preparing-open')).toBeEnabled();
  await page.getByTestId('preparing-open').click();
  await expect(page).toHaveURL(new RegExp(`/c/${cid}$`));
  const play = page.getByTestId('result-play');
  await expect(play).toBeEnabled();
  await expect(page.locator('audio')).toHaveAttribute('src', /\/api\/files\/.+\?t=/);
  noErrors(w);
});

// ------------------------------------------------------------------ AfterCall
test('AfterCall: content and every link', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().sent;
  await page.goto(`/c/${cid}`);
  const s = page.getByTestId('aftercall-screen');
  await expect(s.getByRole('heading', { name: 'Dr. Suresh Rao', exact: true })).toBeVisible();
  await expect(page.getByTestId('result-when')).toHaveText(/^Call · \d{1,2} \w{3} \d{4} · \d{1,2}:\d{2} (AM|PM) · 8 min 12 sec$/);
  await expect(page.getByText('Approved by doctor')).toBeVisible();
  await expect(page.getByTestId('result-summary')).toHaveText('Fever and cold for 2 days. Rest and drink plenty of fluids. Take the medicines for 3 days. Call back if the fever stays after that.');
  await expect(page.getByTestId('result-play')).toBeEnabled(); // fixtures carry a sample recording
  await expect(page.getByText(/2 medicines · 3 days · \d{1,2} \w{3} \d{4}/)).toBeVisible();
  await expect(page.getByText('Paracetamol 650 mg')).toBeVisible();
  await expect(page.getByText('3 times a day')).toBeVisible();
  await expect(page.getByText('At night')).toBeVisible();
  await expect(page.getByText('See Dr. Suresh Rao again')).toBeVisible();
  await expect(page.getByText('Tap the mic on top and just say what you need.')).toBeVisible();

  const go = async (testid, re) => {
    await page.goto(`/c/${cid}`);
    await page.getByTestId(testid).click();
    await expect(page).toHaveURL(re);
  };
  await go('result-transcript', new RegExp(`/c/${cid}/transcript$`));
  await go('result-rx', new RegExp(`/c/${cid}/rx$`));
  await go('result-buy', new RegExp(`/buy/location\\?cid=${cid}$`));
  await go('result-reminders', new RegExp(`/reminders\\?cid=${cid}$`));
  await go('result-appointment', new RegExp(`/c/${cid}/schedule$`));
  await go('result-hospital', new RegExp(`/visit/hospitals\\?cid=${cid}$`));
  await go('result-back', /\/$/);
  noErrors(w);
});

test('AfterCall: Set reminder → toast + Reminders set', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().sent;
  await apiCall(request, 'POST', `/api/consults/${cid}/reminders`, { token: T.patient, data: { on: false } });
  await page.goto(`/c/${cid}`);
  await page.getByTestId('result-set-reminder').click();
  await expect(page.getByRole('status').filter({ hasText: 'Reminders set' })).toContainText('8 AM, 2 PM and 9 PM · for 3 days');
  await expect(page.getByTestId('result-reminders')).toBeVisible();
  expect((await get(request, cid)).reminder.on).toBe(true);
  await page.reload(); // persists: no "Set reminder" button after a reload
  await expect(page.getByTestId('result-reminders')).toBeVisible();
  await expect(page.getByTestId('result-set-reminder')).toHaveCount(0);
  await page.getByTestId('result-reminders').click();
  await expect(page).toHaveURL(new RegExp(`/reminders\\?cid=${cid}$`));
  noErrors(w);
});

test('AfterCall: Call me back → new callback consult with the same intake → Consent', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().sent;
  await page.goto(`/c/${cid}`);
  await page.getByTestId('result-callback').click();
  await expect(page).toHaveURL(/\/c\/c_[a-z0-9]+\/consent$/);
  const newId = page.url().match(/\/c\/(c_[a-z0-9]+)\/consent/)[1];
  expect(newId).not.toBe(cid);
  const n = await get(request, newId);
  expect(n.followUpOf).toBe(cid);
  expect(n.doctorId).toBe('d_suresh');
  expect(n.status).toBe('intake');
  expect(n.intake.concern).toBe('Fever and cold');
  noErrors(w);
});

test('AfterCall: mic → listening → proposal → Yes, book it → doctor sees it; close + Another time', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().sent;
  await page.goto(`/c/${cid}`);
  await page.getByTestId('result-mic').click();
  const sheet = page.getByTestId('voice-sheet');
  await expect(sheet.getByText('Aarogya · about Dr. Suresh Rao')).toBeVisible();
  await expect(sheet.getByText('Listening…')).toBeVisible();
  await page.getByTestId('voice-stop').click();
  await expect(page.getByTestId('voice-heard')).toHaveText('Repu udayam appointment book cheyyi.');
  await expect(page.getByTestId('voice-when')).toHaveText('Tomorrow, 9:00 AM');
  await expect(sheet.getByText('Book cheyyana?')).toBeVisible();
  await page.getByTestId('voice-confirm').click();
  await expect(page.getByTestId('voice-booked')).toContainText('Appointment booked');
  await expect(page.getByTestId('voice-booked')).toContainText('Tomorrow, 9:00 AM · I will ring you 5 minutes before');
  const dr = await apiCall(request, 'GET', '/api/doctor/reminders', { token: T.suresh });
  expect(JSON.stringify(dr)).toContain(cid);
  await page.getByTestId('voice-done').click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId('result-appointment-booked')).toContainText('Tomorrow, 9:00 AM');

  // Close (X) while listening, then "Another time" → Schedule
  await page.getByTestId('result-mic').click();
  await page.getByTestId('voice-close').click();
  await expect(sheet).toHaveCount(0);
  await page.getByTestId('result-mic').click();
  await page.getByTestId('voice-stop').click();
  await page.getByTestId('voice-another').click();
  await expect(page).toHaveURL(new RegExp(`/c/${cid}/schedule$`));
  noErrors(w);
});

// ------------------------------------------------------------------ VisitDone
test('VisitDone: visit wording, hospital, links', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = V().sent;
  await page.goto(`/c/${cid}`);
  const s = page.getByTestId('visitdone-screen');
  await expect(s.getByRole('heading', { name: 'Dr. Anitha Reddy', exact: true })).toBeVisible();
  await expect(s.getByText('General Physician · Yashoda Hospitals')).toBeVisible();
  await expect(page.getByTestId('result-when')).toHaveText(/^Hospital visit · (today|\d{1,2} \w{3} \d{4}) · \d{1,2}:\d{2} (AM|PM) · Room 204$/);
  await expect(s.getByText('Visit recording')).toBeVisible();
  await expect(page.getByTestId('result-play')).toBeEnabled(); // fixtures carry a sample recording
  await expect(s.getByText('See Dr. Anitha Reddy again')).toBeVisible();
  await page.getByTestId('result-set-reminder').click();
  await expect(page.getByTestId('result-reminders')).toBeVisible();
  await page.getByTestId('result-mic').click();
  await expect(page.getByText('Aarogya · about Dr. Anitha Reddy')).toBeVisible();
  await page.getByTestId('voice-close').click();
  await page.getByTestId('result-hospital').click();
  await expect(page).toHaveURL(new RegExp(`/visit/hospitals\\?cid=${cid}$`));
  noErrors(w);
});

// ------------------------------------------------------------------ Transcript
test('Transcript: English / Telugu toggle, back', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().sent;
  await page.goto(`/c/${cid}/transcript`);
  await expect(page.getByRole('heading', { name: 'Call transcript' })).toBeVisible();
  await expect(page.getByText(/· Dr\. Suresh Rao · 8 min 12 sec$/)).toBeVisible();
  const lines = page.getByTestId('transcript-lines');
  await expect(lines).toContainText('Hello Ravi. I saw your summary. Fever for two days?');
  await expect(lines).toContainText('Ravi · 0:11');
  await expect(page.getByTestId('transcript-en')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('transcript-local').click();
  await expect(page.getByTestId('transcript-local')).toHaveText('Telugu');
  await expect(page.getByTestId('transcript-local')).toHaveAttribute('aria-pressed', 'true');
  await expect(lines).toContainText('Hello Ravi garu. Mee summary chusanu.');
  await page.getByTestId('transcript-en').click();
  await expect(lines).toContainText('Hello Ravi. I saw your summary.');
  await expect(page.getByText('Written by Aarogya from the recording. It can have mistakes; the recording is the record.')).toBeVisible();
  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${cid}$`));
  noErrors(w);
});

// ------------------------------------------------------------------ Prescription
test('Prescription: document, real PDF download, share, buy, back', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().sent;
  await page.addInitScript(() => {
    window.__shared = null;
    navigator.canShare = (d) => !!(d && d.files && d.files.length);
    navigator.share = async (d) => { window.__shared = { n: d.files.length, type: d.files[0].type, name: d.files[0].name, size: d.files[0].size }; };
  });
  await page.goto(`/c/${cid}/rx`);
  await expect(page.getByRole('heading', { name: 'Prescription.pdf' })).toBeVisible();
  await expect(page.getByText(/^From Dr\. Suresh Rao · \d{1,2} \w{3} \d{4}$/)).toBeVisible();
  const doc = page.getByTestId('prescription-doc');
  await expect(doc).toContainText('MBBS, MD (General Medicine)');
  await expect(doc).toContainText('Ravi, 34 years');
  await expect(doc).toContainText('online consultation');
  await expect(doc).toContainText('Fever and cold for 2 days');
  await expect(doc).toContainText('1. Paracetamol 650 mg');
  await expect(doc).toContainText('1 tablet, 3 times a day, after food · 3 days');
  await expect(doc).toContainText('1 tablet at night · 3 days');
  await expect(doc).toContainText('Signed digitally ·');

  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('prescription-download').click()]);
  expect(dl.suggestedFilename()).toMatch(/^Prescription-.*\.pdf$/);
  const path = await dl.path();
  const fs = await import('node:fs');
  expect(fs.readFileSync(path).subarray(0, 5).toString()).toBe('%PDF-');

  await page.getByTestId('prescription-share').click();
  await expect.poll(() => page.evaluate(() => window.__shared)).toMatchObject({ n: 1, type: 'application/pdf' });

  await page.getByTestId('prescription-buy').click();
  await expect(page).toHaveURL(new RegExp(`/buy/location\\?cid=${cid}$`));
  await page.goto(`/c/${cid}/rx`);
  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${cid}$`));
  noErrors(w);
});

test('Prescription: share falls back to copying the link', async ({ page, request, context }) => {
  const w = await setup(page, request);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => { navigator.canShare = undefined; navigator.share = undefined; });
  await page.goto(`/c/${C().sent}/rx`);
  await page.getByTestId('prescription-share').click();
  await expect(page.getByRole('status').filter({ hasText: 'Link copied' })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/\/api\/files\/.+\.pdf\?t=/);
  noErrors(w);
});

// ------------------------------------------------------------------ Reminders
test('Reminders: real times, change a time, buy, turn off / on', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().sent;
  await page.goto(`/reminders?cid=${cid}`);
  await expect(page.getByRole('heading', { name: 'Medicine reminders' })).toBeVisible();
  await expect(page.getByText('Mandula time ki nenu gurthu chesthanu.')).toBeVisible();
  await expect(page.getByTestId('reminder-time-0')).toHaveText('8:00 AM');
  await expect(page.getByTestId('reminder-time-1')).toHaveText('2:00 PM');
  await expect(page.getByTestId('reminder-time-2')).toHaveText('9:00 PM');
  await expect(page.getByTestId('reminder-slot-2')).toContainText('Paracetamol 650 mg and Cetirizine 10 mg');
  await expect(page.getByTestId('reminders-until')).toHaveText(/^For 3 days, until \d{1,2} \w{3} \d{4}$/);
  await expect(page.getByText('I will ring your phone and say which medicine to take.')).toBeVisible();

  await page.getByTestId('reminder-change-0').click();
  await page.getByTestId('reminder-input-0').fill('07:30');
  await page.getByTestId('reminder-save-0').click();
  await expect(page.getByTestId('reminder-time-0')).toHaveText('7:30 AM');
  const r = await apiCall(request, 'GET', '/api/reminders', { token: T.patient });
  expect(r.reminders.find((x) => x.consultId === cid).times).toEqual(['07:30', '14:00', '21:00']);

  await page.getByTestId('reminders-buy').click();
  await expect(page).toHaveURL(new RegExp(`/buy/location\\?cid=${cid}$`));

  await page.goto(`/reminders?cid=${cid}`);
  await page.getByTestId('reminders-off-button').click();
  await expect(page).toHaveURL(new RegExp(`/c/${cid}$`));
  await expect(page.getByTestId('result-set-reminder')).toBeVisible();
  expect((await get(request, cid)).reminder.on).toBe(false);

  await page.goto(`/reminders?cid=${cid}`);
  await expect(page.getByTestId('reminders-off')).toBeVisible();
  await page.getByTestId('reminders-on-button').click();
  await expect(page.getByTestId('reminders-off-button')).toBeVisible();
  expect((await get(request, cid)).reminder.on).toBe(true);
  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${cid}$`));
  noErrors(w);
});

// ------------------------------------------------------------------ Schedule
test('Schedule: computed slots, default pick, book, back; doctor sees it', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().sent;
  await page.goto(`/c/${cid}/schedule`);
  await expect(page.getByRole('heading', { name: 'Book an appointment' })).toBeVisible();
  await expect(page.getByText('Call with Dr. Suresh Rao')).toBeVisible();
  const tomorrow = page.getByRole('button', { name: /Tomorrow, 9:00 AM/ });
  await expect(tomorrow).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /Tomorrow, 6:00 PM/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Another day/ })).toBeVisible();
  await page.getByRole('button', { name: /Tomorrow, 6:00 PM/ }).click();
  await expect(page.getByRole('button', { name: /Tomorrow, 6:00 PM/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('schedule-book').click();
  await expect(page.getByTestId('schedule-booked')).toHaveText('Appointment booked');
  const dr = await apiCall(request, 'GET', '/api/doctor/reminders', { token: T.suresh });
  expect(JSON.stringify(dr)).toContain(cid);
  expect((await get(request, cid)).appointment.label).toBe('Tomorrow, 6:00 PM');
  await page.getByTestId('schedule-back').click();
  await expect(page).toHaveURL(new RegExp(`/c/${cid}$`));
  await page.reload(); // the booking persists
  await expect(page.getByTestId('result-appointment-booked')).toContainText('Tomorrow, 6:00 PM');
  noErrors(w);
});

test('Schedule: Another day (date-time picker) and "Or say it"', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().sent;
  await page.goto(`/c/${cid}/schedule`);
  await page.getByRole('button', { name: /Another day/ }).click();
  const input = page.getByTestId('schedule-datetime');
  await expect(input).toBeVisible();
  const d = new Date(Date.now() + 3 * 86400000);
  const p = (n) => String(n).padStart(2, '0');
  await input.fill(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T11:15`);
  await expect(page.getByRole('button', { name: /Another day/ })).toContainText('11:15 AM');

  // Voice: tap to listen, tap again to stop → the said time fills "Another day".
  await page.getByTestId('schedule-say').click();
  await expect(page.getByText('Listening… tap when done')).toBeVisible();
  await page.getByTestId('schedule-say').click();
  await expect(page.getByTestId('schedule-say')).toContainText('“Day after tomorrow, evening”');
  await expect(page.getByRole('button', { name: /Another day/ })).toContainText('6:00 PM');

  await page.getByTestId('schedule-book').click();
  await expect(page.getByTestId('schedule-booked')).toBeVisible();
  const a = (await get(request, cid)).appointment;
  expect(new Date(a.at).getTime()).toBeGreaterThan(Date.now() + 86400000);
  noErrors(w);
});

test('Missed: only the stand-in promises to try again in 5 minutes', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().missed;
  await page.route(`**/api/consults/${cid}`, async (route) => {
    // A refetch can still be in flight when the page closes: that request has nobody left to answer.
    try {
      const res = await route.fetch();
      const body = await res.json();
      await route.fulfill({ status: res.status(), json: { ...body, standIn: true } });
    } catch { /* page closed */ }
  });
  await page.goto(`/c/${cid}/missed`);
  await expect(page.getByText('If you do nothing, the doctor tries once more in 5 minutes.')).toBeVisible();
  noErrors(w);
});

test('Schedule: after a reload the booking shows; it cannot be booked twice', async ({ page, request }) => {
  const w = await setup(page, request);
  const cid = C().sent;
  await page.goto(`/c/${cid}/schedule`);
  await page.getByRole('button', { name: /Tomorrow, 6:00 PM/ }).click();
  await page.getByTestId('schedule-book').click();
  await expect(page.getByTestId('schedule-booked')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('schedule-booked')).toHaveText('Appointment booked');
  await expect(page.getByText('Tomorrow, 6:00 PM').last()).toBeVisible();
  await expect(page.getByTestId('schedule-book')).toHaveCount(0);
  noErrors(w);
});
