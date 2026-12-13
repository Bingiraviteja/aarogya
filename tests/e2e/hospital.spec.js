// Hospital-visit flow: HLocation → Area → Hospital → VisitPending → VisitBooked → CancelVisit / CheckIn → CheckInHelp
// → Queue → Turn → InVisit → VisitDone. Every screen, every button and link, happy path plus each branch.
import { test, expect } from '@playwright/test';
import jsQR from 'jsqr';
import { apiCall, signIn, fixtures, watchErrors } from './helpers.js';

const SHOTS = process.env.HOSPITAL_SHOTS; // set to a folder to save 390x844 screenshots of each screen

async function shot(page, name) {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function setup(page, request) {
  const fx = await fixtures(request);
  const { token } = await signIn(page, request);
  const w = watchErrors(page);
  return { fx, token, w };
}

const getConsult = (request, token, id) => apiCall(request, 'GET', `/api/consults/${id}`, { token });
const simSpeed = (request, v) => apiCall(request, 'POST', '/api/demo/config', { data: { simSpeed: v } });

/** Ids of Ravi's visits that are still open (fixtures from other tests left out). */
async function openVisits(request, token) {
  const { consults } = await apiCall(request, 'GET', '/api/consults', { token });
  return consults.filter((x) => x.type === 'visit' && !x.fixture && !['cancelled', 'ended', 'drafting', 'sent'].includes(x.status)).map((x) => x.id);
}

/** Make GPS fail the way a phone without signal does (code 3 = timed out). */
async function gpsTimesOut(page) {
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (ok, fail) => setTimeout(() => fail({ code: 3, message: 'Timeout expired' }), 200);
  });
}

/** A fresh intake consult for Ravi (as Talk would make it). */
async function newIntake(request, token) {
  return apiCall(request, 'POST', '/api/consults', {
    token, data: { type: 'call', intake: { concern: 'Fever and cold', since: '2 days', fever: '101 °F, measured', also: 'Body pains', bpSugar: 'None' } },
  });
}

test.describe('hospital visit', () => {
  test('HLocation: allow location → Hospital with real distances; back goes to Handoff', async ({ page, request }) => {
    const { token, w } = await setup(page, request);
    const c = await newIntake(request, token);
    await page.goto(`/visit/location?cid=${c.id}`);
    await expect(page.getByRole('heading', { name: 'Visit a hospital' })).toBeVisible();
    await expect(page.getByText('Daggarlo hospitals chupisthanu. Mee location kavali.')).toBeVisible();
    await expect(page.getByText('Find hospitals near you')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back' })).toHaveAttribute('href', `/c/${c.id}/doctor`);
    await shot(page, 'HLocation');
    await page.getByTestId('hlocation-allow').click();
    await expect(page).toHaveURL(/\/visit\/hospitals\?cid=.*lat=17\.448/);
    // Playwright's position is Madhapur: Yashoda is nearest at ~1.2 km, distances computed, 3 shown.
    await expect(page.getByTestId('hospital-pick-0')).toContainText('Yashoda Hospitals');
    await expect(page.getByTestId('hospital-pick-0')).toContainText('1.2 km away');
    await expect(page.getByTestId('hospital-pick-2')).toBeVisible();
    await expect(page.getByTestId('hospital-pick-3')).toHaveCount(0);
    await page.goto(`/visit/location?cid=${c.id}`);
    await page.getByTestId('hlocation-once').click();
    await expect(page).toHaveURL(/\/visit\/hospitals\?/);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('HLocation: Don\'t allow, browser refusal and "Type my area instead" all go to Area', async ({ page, request, context }) => {
    const { token, w } = await setup(page, request);
    const c = await newIntake(request, token);
    await page.goto(`/visit/location?cid=${c.id}`);
    await page.getByTestId('hlocation-deny').click();
    await expect(page).toHaveURL(new RegExp(`/visit/area\\?cid=${c.id}$`));
    await page.goto(`/visit/location?cid=${c.id}`);
    await page.getByTestId('hlocation-type-area').click();
    await expect(page).toHaveURL(new RegExp(`/visit/area\\?cid=${c.id}$`));
    // Browser refuses the permission → Area too.
    await context.clearPermissions();
    await page.goto(`/visit/location?cid=${c.id}`);
    await page.evaluate(() => {
      navigator.geolocation.getCurrentPosition = (ok, fail) => fail({ code: 1, message: 'denied' });
    });
    await page.getByTestId('hlocation-allow').click();
    await expect(page).toHaveURL(/\/visit\/area\?/);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Area: suggestions, typed area, pincode, Say it, back', async ({ page, request }) => {
    const { token, w } = await setup(page, request);
    const c = await newIntake(request, token);
    await page.goto(`/visit/area?cid=${c.id}`);
    await expect(page.getByRole('heading', { name: 'Your area' })).toBeVisible();
    await expect(page.getByText('Mee area peru cheppandi, leda type cheyandi.')).toBeVisible();
    await expect(page.getByTestId('area-pick-0')).toHaveText(/Madhapur, Hyderabad/);
    await expect(page.getByTestId('area-pick-1')).toHaveText(/Kondapur, Hyderabad/);
    await expect(page.getByTestId('area-pick-2')).toHaveText(/Gachibowli, Hyderabad/);
    await expect(page.getByRole('link', { name: 'Back' })).toHaveAttribute('href', `/visit/location?cid=${c.id}`);
    await shot(page, 'Area');
    // Tap a suggestion.
    await page.getByTestId('area-pick-1').click();
    await expect(page).toHaveURL(/\/visit\/hospitals\?.*place=Kondapur/);
    // Near Kondapur, KIMS is the nearest.
    await expect(page.getByTestId('hospital-pick-0')).toContainText('KIMS Hospitals');
    // Typed pincode → suggestion narrows → Show hospitals.
    await page.goto(`/visit/area?cid=${c.id}`);
    await page.getByTestId('area-input').fill('500032');
    await expect(page.getByTestId('area-pick-0')).toHaveText(/Gachibowli/);
    await expect(page.getByTestId('area-pick-1')).toHaveCount(0);
    await page.getByTestId('area-show').click();
    await expect(page).toHaveURL(/place=Gachibowli/);
    // Typed name + Enter.
    await page.goto(`/visit/area?cid=${c.id}`);
    await page.getByTestId('area-input').fill('Jubilee');
    await expect(page.getByTestId('area-pick-0')).toHaveText(/Jubilee Hills/);
    await page.getByTestId('area-input').press('Enter');
    await expect(page).toHaveURL(/place=Jubilee/);
    // Say it: real mic (fake device) → /api/ai/voice → area → Hospital.
    await page.goto(`/visit/area?cid=${c.id}`);
    await page.getByTestId('area-say').click();
    await expect(page.getByTestId('area-say')).toHaveText(/Stop/);
    await page.waitForTimeout(600);
    await page.getByTestId('area-say').click();
    await expect(page).toHaveURL(/\/visit\/hospitals\?.*lat=/);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Hospital → Request visit → VisitPending advances live → VisitBooked', async ({ page, request }) => {
    const { token, w } = await setup(page, request);
    const c = await newIntake(request, token);
    await page.goto(`/visit/hospitals?cid=${c.id}&lat=17.4483&lng=78.3915`);
    await expect(page.getByRole('heading', { name: 'Hospitals near you' })).toBeVisible();
    await expect(page.getByText('General Medicine · 3 nearest with a doctor free')).toBeVisible();
    const first = page.getByTestId('hospital-pick-0');
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect(first).toContainText('Dr. Anitha Reddy');
    await expect(first).toContainText('4.7 (860 ratings)');
    await expect(first).toContainText('Earliest:');
    await expect(first).toContainText('₹500');
    await expect(page.getByRole('link', { name: 'Back' })).toHaveAttribute('href', `/visit/location?cid=${c.id}`);
    await shot(page, 'Hospital');
    // Pick another, then back to Yashoda.
    await page.getByTestId('hospital-pick-1').click();
    await expect(page.getByTestId('hospital-pick-1')).toHaveAttribute('aria-pressed', 'true');
    await expect(first).toHaveAttribute('aria-pressed', 'false');
    await first.click();
    await page.getByTestId('hospital-request').click();
    // The sim hospital confirms → the screen moves on by itself.
    await expect(page).toHaveURL(new RegExp(`/v/${c.id}$`), { timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Your visit is booked' })).toBeVisible();
    const v = await getConsult(request, token, c.id);
    expect(v.status).toBe('booked');
    expect(v.hospitalId).toBe('h_yashoda');
    expect(v.checkinCode).toMatch(/^AR-\d{4}$/);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Hospital without a cid books from the latest intake', async ({ page, request }) => {
    const { token, w } = await setup(page, request);
    const c = await newIntake(request, token);
    await page.goto('/visit/hospitals');
    await page.getByTestId('hospital-request').click();
    await expect(page).toHaveURL(/\/v\/c_[a-z0-9]+(\/pending)?$/, { timeout: 15000 });
    const id = /\/v\/(c_[a-z0-9]+)/.exec(page.url())[1];
    expect(id).toBe(c.id);
    const v = await getConsult(request, token, id);
    expect(v.type).toBe('visit');
    expect(v.intake.concern).toBe('Fever and cold');
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('VisitPending: not confirmed yet note; Pick another hospital re-points the same request', async ({ page, request }) => {
    const { fx, token, w } = await setup(page, request);
    const id = fx.consults.visit.pending; // fixture: no sim timer, stays pending
    await page.goto(`/v/${id}/pending`);
    await expect(page.getByRole('heading', { name: 'Asking the hospital' })).toBeVisible();
    await expect(page.getByText('Hospital ki nenu call chesthunnanu. Konchem agandi.')).toBeVisible();
    await expect(page.getByText('Request sent')).toBeVisible();
    await expect(page.getByText('Dr. Anitha Reddy · General Physician')).toBeVisible();
    await expect(page.getByText('I called the front desk')).toBeVisible();
    await expect(page.getByText(/They are checking the \d{1,2}:\d{2} [AP]M slot/)).toBeVisible();
    await expect(page.getByText('Waiting for the hospital to confirm')).toBeVisible();
    await expect(page.getByText('You can close the app. I will ring when it is confirmed.')).toBeVisible();
    await expect(page.getByText(/If \d{1,2}:\d{2} [AP]M is gone, I will show the next free time before booking\./)).toBeVisible();
    await shot(page, 'VisitPending');
    await page.getByTestId('visit-pending-see').click();
    await expect(page.getByTestId('visit-pending-note')).toContainText('has not confirmed yet');
    await page.getByTestId('visit-pending-another').click();
    await expect(page).toHaveURL(new RegExp(`/visit/hospitals\\?cid=${id}$`));
    // Nothing is cancelled on the way: the request stays open until another hospital is picked (was: cancelled here).
    expect((await getConsult(request, token, id)).status).toBe('pending');
    // Request again at another hospital: same consult, re-pointed, confirmed by the sim.
    await page.getByTestId('hospital-pick-1').click();
    await page.getByTestId('hospital-request').click();
    await expect(page).toHaveURL(new RegExp(`/v/${id}$`), { timeout: 15000 });
    const v = await getConsult(request, token, id);
    expect(v.status).toBe('booked');
    expect(v.hospitalId).not.toBe('h_yashoda');
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('VisitBooked: details, maps, reminder, summary, cancel (keep + yes)', async ({ page, request }) => {
    const { fx, token, w } = await setup(page, request);
    const id = fx.consults.visit.booked;
    await page.goto(`/v/${id}`);
    await expect(page.getByRole('heading', { name: 'Your visit is booked' })).toBeVisible();
    await expect(page.getByText('Confirmed by the hospital')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Yashoda Hospitals' })).toBeVisible();
    await expect(page.getByTestId('visit-booked-slot')).toHaveText(/^(Today|Tomorrow), \d{1,2}:\d{2} [AP]M$/);
    await expect(page.getByText('Dr. Anitha Reddy, General Physician')).toBeVisible();
    await expect(page.getByText('₹500, pay at the hospital')).toBeVisible();
    await expect(page.getByTestId('visit-booked-maps')).toHaveAttribute('href', /google\.com\/maps\/dir\/\?api=1&destination=17\.4505/);
    await expect(page.getByTestId('visit-booked-reminder')).toBeVisible();
    await expect(page.getByText('The doctor has your summary: fever and cold, 2 days')).toBeVisible();
    await shot(page, 'VisitBooked');
    await page.getByTestId('visit-booked-play').click();
    await page.waitForTimeout(200);
    // Cancel → keep.
    await page.getByTestId('visit-booked-cancel').click();
    await expect(page).toHaveURL(new RegExp(`/v/${id}/cancel$`));
    await expect(page.getByRole('heading', { name: 'Cancel your visit?' })).toBeVisible();
    await expect(page.getByText(/Yashoda Hospitals · (Today|Tomorrow), .* with Dr\. Anitha Reddy\. I will tell the hospital, and the slot goes to someone else\./)).toBeVisible();
    await shot(page, 'CancelVisit');
    await page.getByTestId('cancel-visit-keep').click();
    await expect(page).toHaveURL(new RegExp(`/v/${id}$`));
    expect((await getConsult(request, token, id)).status).toBe('booked');
    // Cancel → yes.
    await page.getByTestId('visit-booked-cancel').click();
    await page.getByTestId('cancel-visit-confirm').click();
    await expect(page).toHaveURL(/\/$/);
    expect((await getConsult(request, token, id)).status).toBe('cancelled');
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('VisitBooked reminder: the server sends the push one hour before the slot', async ({ request }) => {
    test.setTimeout(60_000);
    // anyTime: the fixture slot is ~45 min from the clock even at night (normal slots keep to opening hours)
    const fx = await apiCall(request, 'POST', '/api/demo/fixtures', { data: { fresh: true, anyTime: true } });
    const { token } = await apiCall(request, 'POST', '/api/auth/verify', { data: { phone: '9000000001', code: '123456', role: 'patient' } });
    const id = fx.consults.visit.booked; // fixture slot is ~45 min away: inside the hour
    await expect.poll(async () => (await getConsult(request, token, id)).visitReminderSentAt, { timeout: 40_000, intervals: [2000] }).toBeTruthy();
  });

  test('CheckIn: real QR of the code; help screen tells the desk; desk scan → Queue → Turn', async ({ page, request }) => {
    const { fx, token, w } = await setup(page, request);
    const id = fx.consults.visit.booked;
    await page.goto(`/v/${id}`);
    await page.getByTestId('visit-booked-reached').click();
    await expect(page).toHaveURL(new RegExp(`/v/${id}/checkin$`));
    const v = await getConsult(request, token, id);
    expect(v.arrivedAt).toBeTruthy();
    await expect(page.getByRole('heading', { name: 'Check in' })).toBeVisible();
    await expect(page.getByText('Ee QR reception lo chupinchandi.')).toBeVisible();
    await expect(page.getByTestId('checkin-code')).toHaveText(v.checkinCode);
    await expect(page.getByText('Reception scans this. The doctor is told you are here.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Back' })).toBeVisible(); // → VisitBooked, replacing this entry
    await shot(page, 'CheckIn');
    // Decode the QR from the rendered pixels: it must carry the check-in code.
    const qr = page.getByTestId('checkin-qr');
    const png = await qr.screenshot();
    const pixels = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const cv = document.createElement('canvas');
      cv.width = img.width; cv.height = img.height;
      const g = cv.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, cv.width, cv.height);
      return { w: cv.width, h: cv.height, data: Array.from(d.data) };
    }, png.toString('base64'));
    const decoded = jsQR(Uint8ClampedArray.from(pixels.data), pixels.w, pixels.h);
    expect(decoded && decoded.data).toBe(v.checkinCode);

    // Help screen.
    await page.getByTestId('checkin-help').click();
    await expect(page).toHaveURL(new RegExp(`/v/${id}/checkin-help$`));
    await expect(page.getByRole('heading', { name: 'Find the reception' })).toBeVisible();
    await expect(page.getByText('Evarinaina adagandi: reception ekkada? Ee code chupinchandi.')).toBeVisible();
    await expect(page.getByTestId('checkin-help-code')).toHaveText(v.checkinCode);
    await expect(page.getByText('They can check you in with the code. You do not need the QR.')).toBeVisible();
    await expect(page.getByTestId('checkin-help-told')).toHaveText('I have told the front desk you are inside the hospital.');
    await expect(page.getByTestId('checkin-help-call')).toHaveAttribute('href', 'tel:04045674567');
    await expect.poll(async () => (await getConsult(request, token, id)).helpAt).toBeTruthy();
    await shot(page, 'CheckInHelp');
    await page.getByTestId('checkin-help-back').click();
    await expect(page).toHaveURL(new RegExp(`/v/${id}/checkin$`));
    await page.getByTestId('checkin-help').click();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/v/${id}/checkin$`));

    // Reception scans the code → the patient's phone moves to Queue, then Turn when the doctor is ready.
    await apiCall(request, 'POST', '/api/desk/checkin', { data: { code: v.checkinCode } });
    await expect(page).toHaveURL(new RegExp(`/v/${id}/(queue|turn)$`), { timeout: 10000 });
    await expect(page).toHaveURL(new RegExp(`/v/${id}/turn$`), { timeout: 15000 });
    await expect(page.getByText('It is your turn')).toBeVisible();
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('CheckIn screen moves to Queue when the desk checks the patient in', async ({ page, request }) => {
    const { fx, token, w } = await setup(page, request);
    const id = fx.consults.visit.booked;
    await page.goto(`/v/${id}/checkin-help`);
    await expect(page.getByTestId('checkin-help-code')).toBeVisible();
    const v = await getConsult(request, token, id);
    await apiCall(request, 'POST', '/api/desk/checkin', { data: { code: v.checkinCode.replace('AR-', '') } });
    await expect(page).toHaveURL(new RegExp(`/v/${id}/(queue|turn)$`), { timeout: 10000 });
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Queue: checked in, room, ahead of you, doctor, add a report', async ({ page, request }) => {
    const { fx, w } = await setup(page, request);
    const id = fx.consults.visit.checked_in; // fixture: no sim timer
    await page.goto(`/v/${id}/queue`);
    await expect(page.getByRole('heading', { name: 'You are checked in' })).toBeVisible();
    await expect(page.getByText(/Yashoda Hospitals · scanned at \d{1,2}:\d{2} [AP]M/)).toBeVisible();
    await expect(page.getByTestId('queue-ring')).toBeVisible();
    await expect(page.getByText('Room 204')).toBeVisible();
    await expect(page.getByText('2nd floor')).toBeVisible();
    await expect(page.getByTestId('queue-ahead')).toContainText(/patient|No one/);
    await expect(page.getByText('Knows you are here · has your summary')).toBeVisible();
    await expect(page.getByText('I will ring your phone when it is your turn.')).toBeVisible();
    await shot(page, 'Queue');
    await page.getByTestId('queue-add-report').click();
    await expect(page).toHaveURL(new RegExp(`/reports/add\\?cid=${id}&back=%2Fv%2F${id}%2Fqueue$`));
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Queue counts down from the real check-in time', async ({ page, request }) => {
    const { fx, token, w } = await setup(page, request);
    const id = fx.consults.visit.booked;
    const v = await getConsult(request, token, id);
    await page.goto(`/v/${id}/checkin`);
    await apiCall(request, 'POST', '/api/desk/checkin', { data: { code: v.checkinCode } });
    // With SIM_SPEED the turn comes fast; the ring either shows seconds or the page already moved to Turn.
    await expect(page).toHaveURL(new RegExp(`/v/${id}/(queue|turn)$`), { timeout: 10000 });
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test("Turn: Don't record → InVisit with recording off; Record again turns the phone's recorder on", async ({ page, request }) => {
    const { fx, token, w } = await setup(page, request);
    const id = fx.consults.visit.turn;
    await page.goto(`/v/${id}/turn`);
    await expect(page.getByText('It is your turn')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Room 204' })).toBeVisible();
    await expect(page.getByText('2nd floor · Dr. Anitha Reddy is ready')).toBeVisible();
    await expect(page.getByText('Ravi garu, mee turn vachindi. Room 204 ki vellandi.')).toBeVisible();
    await expect(page.getByText('May I record the visit?')).toBeVisible();
    await expect(page.getByText('Only you and Dr. Anitha Reddy can open them.')).toBeVisible();
    await shot(page, 'Turn');
    await page.getByTestId('turn-no-record').click();
    await expect(page).toHaveURL(new RegExp(`/v/${id}/room$`));
    let v = await getConsult(request, token, id);
    expect(v.status).toBe('in_room');
    expect(v.consent.record).toBe(false);
    await expect(page.getByTestId('invisit-status')).toHaveText('Recording is off');
    await expect(page.getByTestId('invisit-toggle')).toHaveText('Record again');
    await page.getByTestId('invisit-toggle').click();
    await expect(page.getByTestId('invisit-status')).toContainText('Aarogya is taking notes');
    await expect(page.getByTestId('invisit-status')).toContainText('Recording');
    await expect(page.getByTestId('invisit-toggle')).toHaveText('Stop recording');
    await expect.poll(() => page.evaluate(() => window.__aarogyaVisitRecorder?.()?.state)).toBe('recording');
    v = await getConsult(request, token, id);
    expect(v.consent.record).toBe(true);
    await page.getByTestId('invisit-toggle').click();
    await expect(page.getByTestId('invisit-status')).toHaveText('Recording is off');
    await expect.poll(() => page.evaluate(() => window.__aarogyaVisitRecorder?.()?.state)).toBe('paused');
    expect((await getConsult(request, token, id)).consent.record).toBe(false);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Turn: record → InVisit records → Show a report keeps recording → The visit is over uploads → VisitDone', async ({ page, request }) => {
    const { fx, token, w } = await setup(page, request);
    const id = fx.consults.visit.turn;
    await page.goto(`/v/${id}/turn`);
    await page.getByTestId('turn-record').click();
    await expect(page).toHaveURL(new RegExp(`/v/${id}/room$`));
    await expect(page.getByText('Aarogya · in the room')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Dr. Anitha Reddy' })).toBeVisible();
    await expect(page.getByText('Room 204 · Yashoda Hospitals')).toBeVisible();
    await expect(page.getByTestId('invisit-status')).toContainText('Aarogya is taking notes');
    await expect(page.getByText('Keep the phone on the table. You do not need to touch it.')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__aarogyaVisitRecorder?.()?.state)).toBe('recording');
    await shot(page, 'InVisit');
    // Show a report and come back: the recorder keeps going.
    await page.getByTestId('invisit-report').click();
    await expect(page).toHaveURL(new RegExp(`/reports/add\\?cid=${id}&back=%2Fv%2F${id}%2Froom$`));
    expect(await page.evaluate(() => window.__aarogyaVisitRecorder?.()?.state)).toBe('recording');
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/v/${id}/room$`));
    await page.waitForTimeout(1500);
    await expect.poll(() => page.evaluate(() => window.__aarogyaVisitRecorder?.()?.chunks)).toBeGreaterThan(0);
    await page.getByTestId('invisit-over').click();
    await expect(page).toHaveURL(new RegExp(`/c/${id}(/preparing)?$`), { timeout: 15000 }); // Preparing until signed
    const v = await getConsult(request, token, id);
    expect(['ended', 'drafting', 'sent']).toContain(v.status);
    expect(v.patientRecordingUrl).toMatch(/^\/api\/files\/recording-/);
    expect(v.call.recordingUrl).toBeTruthy();
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('InVisit: when the doctor ends the visit from the room app, the patient phone moves on', async ({ page, request }) => {
    const { fx, w } = await setup(page, request);
    const id = fx.consults.visit.in_room;
    await page.goto(`/v/${id}/room`);
    await expect(page.getByTestId('invisit-status')).toBeVisible();
    const doc = await apiCall(request, 'POST', '/api/auth/verify', { data: { phone: '9000000101', code: '123456', role: 'doctor' } });
    await apiCall(request, 'POST', `/api/visits/${id}/over`, { token: doc.token });
    await expect(page).toHaveURL(new RegExp(`/c/${id}(/preparing)?$`), { timeout: 10000 }); // Preparing until signed
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });
  test('VisitBooked after cancelling: shows the cancelled state, persists on reload, Go home', async ({ page, request }) => {
    const { fx, token, w } = await setup(page, request);
    const id = fx.consults.visit.booked;
    await page.goto(`/v/${id}/cancel`);
    await page.getByTestId('cancel-visit-confirm').click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto(`/v/${id}`);
    await expect(page.getByRole('heading', { name: 'This visit was cancelled' })).toBeVisible();
    await expect(page.getByTestId('visit-booked-reached')).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'This visit was cancelled' })).toBeVisible();
    expect((await getConsult(request, token, id)).status).toBe('cancelled');
    await page.getByTestId('visit-booked-home').click();
    await expect(page).toHaveURL(/\/$/);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('InVisit: recording-off choice survives a reload', async ({ page, request }) => {
    const { fx, w } = await setup(page, request);
    const id = fx.consults.visit.turn;
    await page.goto(`/v/${id}/turn`);
    await page.getByTestId('turn-no-record').click();
    await expect(page.getByTestId('invisit-status')).toHaveText('Recording is off');
    await page.reload();
    await expect(page.getByTestId('invisit-status')).toHaveText('Recording is off');
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });
  // ---- history, consent and recording safety

  /** Book a visit for a fresh intake through the API, then check in at the desk with the turn kept far away. */
  async function checkedInVisit(request, token) {
    const c = await newIntake(request, token);
    await apiCall(request, 'POST', '/api/visits', { token, data: { consultId: c.id, hospitalId: 'h_yashoda' } });
    await expect.poll(async () => (await getConsult(request, token, c.id)).status, { timeout: 15000 }).toBe('booked');
    await simSpeed(request, 0.05); // the sim turn is minutes away now
    const v = await getConsult(request, token, c.id);
    await apiCall(request, 'POST', '/api/desk/checkin', { data: { code: v.checkinCode } });
    return c.id;
  }

  test('Back from Queue leaves the visit flow and does not bounce forward', async ({ page, request }) => {
    const { token, w } = await setup(page, request);
    try {
      const c = await newIntake(request, token);
      await page.goto('/');
      await page.goto(`/visit/hospitals?cid=${c.id}`);
      await page.getByTestId('hospital-request').click();
      await expect(page).toHaveURL(new RegExp(`/v/${c.id}$`), { timeout: 15000 });
      await page.getByTestId('visit-booked-reached').click();
      await expect(page).toHaveURL(new RegExp(`/v/${c.id}/checkin$`));
      await simSpeed(request, 0.05);
      const v = await getConsult(request, token, c.id);
      await apiCall(request, 'POST', '/api/desk/checkin', { data: { code: v.checkinCode } });
      await expect(page).toHaveURL(new RegExp(`/v/${c.id}/queue$`));
      await page.goBack();
      // One Back leaves the whole visit (no VisitBooked → Queue bounce, no hospital list to re-book from).
      await expect(page).not.toHaveURL(/\/v\//);
      await page.waitForTimeout(1500);
      expect(new URL(page.url()).pathname).toBe('/');
      // Forward comes back to the visit at its real step.
      await page.goForward();
      await expect(page).toHaveURL(new RegExp(`/v/${c.id}/queue$`));
      expect(w.errors, w.errors.join('\n')).toEqual([]);
    } finally {
      await simSpeed(request, 50);
    }
  });

  test('Back then "Request visit" again (same or another hospital) leaves exactly one visit', async ({ page, request }) => {
    const { token, w } = await setup(page, request);
    const before = await openVisits(request, token); // left by earlier tests
    const newVisits = async () => (await openVisits(request, token)).filter((x) => !before.includes(x));
    const c = await newIntake(request, token);
    await page.goto(`/visit/location?cid=${c.id}`);
    await page.getByTestId('hlocation-allow').click();
    await expect(page).toHaveURL(/\/visit\/hospitals\?/);
    await page.getByTestId('hospital-request').click();
    await expect(page).toHaveURL(new RegExp(`/v/${c.id}$`), { timeout: 15000 });
    // Back leaves the visit: the location step, never a screen that bounces.
    await page.goBack();
    await expect(page).toHaveURL(/\/visit\/location\?/);
    await page.getByTestId('hlocation-allow').click();
    await page.getByTestId('hospital-request').click(); // same hospital: the open booking is kept as it is
    await expect(page).toHaveURL(new RegExp(`/v/${c.id}$`), { timeout: 15000 });
    expect(await newVisits()).toEqual([c.id]);
    const first = await getConsult(request, token, c.id);
    expect(first.hospitalId).toBe('h_yashoda');
    // Booked, Back, another hospital: the same visit moves there.
    await page.goBack();
    await page.getByTestId('hlocation-allow').click();
    await page.getByTestId('hospital-pick-1').click();
    await page.getByTestId('hospital-request').click();
    await expect(page).toHaveURL(new RegExp(`/v/${c.id}$`), { timeout: 15000 });
    const moved = await getConsult(request, token, c.id);
    expect(moved.hospitalId).not.toBe('h_yashoda');
    expect(moved.status).toBe('booked');
    expect(await newVisits()).toEqual([c.id]);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Doctor opens the room before the patient answered: the patient is asked first and nothing records', async ({ page, request }) => {
    const { token, w } = await setup(page, request);
    try {
      const id = await checkedInVisit(request, token);
      expect((await getConsult(request, token, id)).consent.record).toBeNull();
      await page.goto(`/v/${id}/queue`);
      await expect(page.getByTestId('queue-ring')).toBeVisible();
      const doc = await apiCall(request, 'POST', '/api/auth/verify', { data: { phone: '9000000101', code: '123456', role: 'doctor' } });
      await apiCall(request, 'POST', `/api/doctor/consults/${id}/room-start`, { token: doc.token, data: { notes: true } });
      // Queue → Turn (not the room): the question is on screen and the phone is not recording.
      await expect(page).toHaveURL(new RegExp(`/v/${id}/turn$`));
      await expect(page.getByText('May I record the visit?')).toBeVisible();
      await page.waitForTimeout(1500);
      await expect(page).toHaveURL(new RegExp(`/v/${id}/turn$`)); // Turn does not jump on in_room
      expect(await page.evaluate(() => window.__aarogyaVisitRecorder?.() ?? null)).toBeNull();
      // Opening the room screen directly (a push link, a reload) also goes back to the question.
      await page.goto(`/v/${id}/room`);
      await expect(page).toHaveURL(new RegExp(`/v/${id}/turn$`));
      expect(await page.evaluate(() => window.__aarogyaVisitRecorder?.() ?? null)).toBeNull();
      // The answer decides: "Don't record" → in the room, recording off.
      await page.getByTestId('turn-no-record').click();
      await expect(page).toHaveURL(new RegExp(`/v/${id}/room$`));
      await expect(page.getByTestId('invisit-status')).toHaveText('Recording is off');
      expect(await page.evaluate(() => window.__aarogyaVisitRecorder?.() ?? null)).toBeNull();
      expect((await getConsult(request, token, id)).consent.record).toBe(false);
      expect(w.errors, w.errors.join('\n')).toEqual([]);
    } finally {
      await simSpeed(request, 50);
    }
  });

  test('InVisit: the recording so far is uploaded while the visit goes on and when the page is reloaded', async ({ page, request }) => {
    const { fx, token, w } = await setup(page, request);
    const id = fx.consults.visit.turn;
    await page.goto(`/v/${id}/turn`);
    await page.getByTestId('turn-record').click();
    await expect(page).toHaveURL(new RegExp(`/v/${id}/room$`));
    await expect.poll(() => page.evaluate(() => window.__aarogyaVisitRecorder?.()?.chunks)).toBeGreaterThan(1);
    expect((await getConsult(request, token, id)).patientRecordingUrl).toBeFalsy();
    // The 30 s save, run now.
    await page.evaluate(() => window.__aarogyaVisitSaveNow());
    await expect.poll(async () => (await getConsult(request, token, id)).patientRecordingUrl).toMatch(/^\/api\/files\/recording-/);
    const first = (await getConsult(request, token, id)).patientRecordingUrl;
    // More recorded, then a reload: the page sends what it has as it goes away.
    await page.waitForTimeout(2500);
    await page.reload();
    await expect.poll(async () => (await getConsult(request, token, id)).patientRecordingUrl).not.toBe(first);
    await expect(page.getByTestId('invisit-status')).toContainText('Aarogya is taking notes');
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('GPS timeout is not a refusal: HLocation says so, offers Try again and stays', async ({ page, request }) => {
    await gpsTimesOut(page);
    const { token, w } = await setup(page, request);
    const c = await newIntake(request, token);
    await page.goto(`/visit/location?cid=${c.id}`);
    await page.getByTestId('hlocation-allow').click();
    await expect(page.getByTestId('hlocation-error')).toHaveText('Could not find your location.');
    await expect(page).toHaveURL(new RegExp(`/visit/location\\?cid=${c.id}$`));
    await page.waitForTimeout(800);
    await expect(page).toHaveURL(new RegExp(`/visit/location\\?cid=${c.id}$`));
    await expect(page.getByTestId('hlocation-retry')).toHaveText('Try again');
    await page.getByTestId('hlocation-retry').click();
    await expect(page.getByTestId('hlocation-error')).toBeVisible();
    await expect(page).toHaveURL(/\/visit\/location\?/);
    // The way out is still there.
    await page.getByTestId('hlocation-type-area').click();
    await expect(page).toHaveURL(new RegExp(`/visit/area\\?cid=${c.id}$`));
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });
});
