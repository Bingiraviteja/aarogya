// pharmacy-desk flow: Location, Address, Finding, StoreOptions, Pharmacy, Placed, CancelOrder, OrderTrack,
// Reception (/desk), Room and RoomLive (Dr. Anitha). Every button / link of the flow, happy path + branches.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { apiCall, signIn, fixtures, watchErrors } from './helpers.js';

const SHOTS = process.env.SHOTS_DIR || '';
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
}

const simSpeed = (request, v) => apiCall(request, 'POST', '/api/demo/config', { data: { simSpeed: v } });
const getOrder = (request, token, id) => apiCall(request, 'GET', `/api/orders/${id}`, { token });
const getConsult = (request, token, id) => apiCall(request, 'GET', `/api/consults/${id}`, { token });

let fx;
test.beforeEach(async ({ request }) => {
  await apiCall(request, 'POST', '/api/demo/reset');
  await simSpeed(request, 50);
  fx = await fixtures(request, true);
});

test.describe('buy medicines', () => {
  test('Location: allow → Finding live steps → Pharmacy → Placed → OrderTrack timeline', async ({ page, request }) => {
    test.setTimeout(90_000);
    const w = watchErrors(page);
    const { token } = await signIn(page, request);
    const cid = fx.consults.call.sent;
    await simSpeed(request, 1); // pharmacy quote ~3 s so the Finding steps are visible
    await page.goto(`/buy/location?cid=${cid}`);
    await expect(page.getByText('Where should we deliver?')).toBeVisible();
    await expect(page.getByText('Medicines nenu order chesthanu. Mee location kavali.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back', exact: true })).toHaveAttribute('href', `/c/${cid}`);
    await expect(page.getByTestId('location-type')).toHaveAttribute('href', /\/buy\/address\?cid=/);
    await shot(page, 'Location');
    await page.getByTestId('location-allow').click();

    await expect(page).toHaveURL(/\/o\/o_[a-z0-9]+\/finding$/);
    const oid = page.url().match(/\/o\/(o_[a-z0-9]+)\//)[1];
    await expect(page.getByText('Daggarlo medical store vethukuthunnanu.')).toBeVisible();
    await expect(page.getByTestId('finding-step-location')).toContainText('Location found');
    await expect(page.getByTestId('finding-step-store')).toContainText('Sri Sai Medicals · 600 m away');
    await expect(page.getByTestId('finding-step-call')).toHaveAttribute('data-state', 'now');
    await expect(page.getByTestId('finding-items')).toContainText('Paracetamol 650 mg · 9 tablets');
    await expect(page.getByTestId('finding-items')).toContainText('Cetirizine 10 mg · 3 tablets');
    await expect(page.getByTestId('finding-next')).toBeDisabled();
    await shot(page, 'Finding');
    // order.updated → quote → steps done → Pharmacy
    await expect(page.getByTestId('finding-step-order')).toHaveAttribute('data-state', 'done', { timeout: 10_000 });
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/confirm$`), { timeout: 10_000 });

    await expect(page.getByTestId('pharmacy-items')).toContainText('Paracetamol 650 mg · 9 tablets');
    await expect(page.getByTestId('pharmacy-items')).toContainText('₹45');
    await expect(page.getByTestId('pharmacy-items')).toContainText('₹16');
    await expect(page.getByTestId('pharmacy-items')).toContainText('₹20');
    await expect(page.getByTestId('pharmacy-total')).toHaveText('₹81');
    await expect(page.getByText('Both medicines are in stock')).toBeVisible();
    await expect(page.getByText('Arrives in 30 to 40 minutes')).toBeVisible();
    await expect(page.getByTestId('pharmacy-address')).toContainText(/Deliver to your location, \S/); // area from OpenStreetMap
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible(); // → Finding, replacing this entry
    await shot(page, 'Pharmacy');
    await simSpeed(request, 50);
    await page.getByTestId('pharmacy-place').click();

    await expect(page).toHaveURL(new RegExp(`/o/${oid}/placed$`));
    await expect(page.getByRole('heading', { name: 'Order placed' })).toBeVisible();
    await expect(page.getByText('Keep ₹81 in cash ready for delivery.')).toBeVisible();
    const facts = page.getByTestId('placed-facts');
    await expect(facts).toContainText('Sri Sai Medicals');
    await expect(facts).toContainText(/Your location, \S/);
    await expect(facts).toContainText('Paracetamol 650 mg · 9');
    await expect(facts).toContainText('Cash on delivery · ₹81');
    await expect(page.getByTestId('placed-call')).toHaveAttribute('href', 'tel:9000000201');
    await expect(page.getByTestId('placed-home')).toHaveAttribute('href', '/');
    await expect(page.getByTestId('placed-cancel')).toHaveAttribute('href', `/o/${oid}/cancel`);
    await shot(page, 'Placed');
    await page.getByTestId('placed-track').click();

    await expect(page).toHaveURL(new RegExp(`/o/${oid}$`));
    await expect(page.getByText('Sri Sai Medicals · cash on delivery ₹81')).toBeVisible();
    await expect(page.getByTestId('track-placed')).toHaveAttribute('data-state', 'done');
    await expect(page.getByTestId('track-checked')).toContainText('Signed by Dr. Suresh Rao');
    await expect(page.getByTestId('track-reminders')).toHaveAttribute('href', `/reminders?cid=${cid}`);
    await expect(page.getByTestId('track-call')).toHaveAttribute('href', 'tel:9000000201');
    await expect(page.getByTestId('track-home')).toHaveAttribute('href', '/');
    // Live: packed (≈6 s at speed 50) → cancel disappears; on the way shows dots + nurse "daarilo"
    await expect(page.getByTestId('track-packed')).toHaveAttribute('data-state', 'done', { timeout: 15_000 });
    await expect(page.getByTestId('track-cancel')).toHaveCount(0);
    await expect(page.getByTestId('track-cancel-off')).toBeDisabled();
    await expect(page.getByTestId('track-cancel-why')).toHaveText(/left the store, so it cannot be cancelled/);
    await expect(page.getByTestId('track-on_way')).toHaveAttribute('data-state', 'now', { timeout: 15_000 });
    await expect(page.getByText('Mee medicines daarilo unnayi.')).toBeVisible();
    await expect(page.getByTestId('track-on_way')).toContainText(/Arrives by \d{1,2}:\d{2} (AM|PM)/);
    await simSpeed(request, 2000);
    await expect(page.getByTestId('track-delivered')).toHaveAttribute('data-state', 'done', { timeout: 60_000 });
    await expect(page.getByText('Mee medicines vachesayi. Time ki vesukondi.')).toBeVisible();
    await page.getByTestId('track-home').click();
    await expect(page).toHaveURL(/\/$/);
    expect((await getOrder(request, token, oid)).status).toBe('delivered');
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Location: deny → Address (Kondapur) → StoreOptions → partial store → change address → place', async ({ page, request }) => {
    const w = watchErrors(page);
    const { token } = await signIn(page, request);
    const cid = fx.consults.call.sent;
    await page.goto(`/buy/location?cid=${cid}`);
    await page.getByTestId('location-deny').click();
    await expect(page).toHaveURL(/\/buy\/address\?cid=/);
    await expect(page.getByText('Mee address cheppandi. Intiki pampisthanu.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back', exact: true })).toHaveAttribute('href', `/buy/location?cid=${cid}`);
    await expect(page.getByTestId('address-area')).toHaveValue('Madhapur, Hyderabad');
    await shot(page, 'Address');
    // area is required
    await page.getByTestId('address-area').fill('');
    await page.getByTestId('address-submit').click();
    await expect(page.getByText('Tell me your area so I can find a store.')).toBeVisible();
    await page.getByTestId('address-house').fill('2-48, 1st floor');
    await page.getByTestId('address-landmark').fill('Near the water tank');
    await page.getByTestId('address-area').fill('Kondapur, Hyderabad');
    await page.getByTestId('address-submit').click();

    // Cetirizine missing at Sri Sai in Kondapur → StoreOptions
    await expect(page).toHaveURL(/\/o\/o_[a-z0-9]+\/stores$/, { timeout: 10_000 });
    const oid = page.url().match(/\/o\/(o_[a-z0-9]+)\//)[1];
    await expect(page.getByText('Sri Sai lo okate mandu undi. Inko store lo rendu unnayi.')).toBeVisible();
    await expect(page.getByTestId('stores-pick-s_apollo')).toContainText('Apollo Pharmacy');
    await expect(page.getByTestId('stores-pick-s_apollo')).toContainText('1.4 km away');
    await expect(page.getByTestId('stores-pick-s_apollo')).toContainText('₹81');
    await expect(page.getByTestId('stores-pick-s_apollo')).toContainText('Has both medicines');
    await expect(page.getByTestId('stores-pick-s_apollo')).toContainText('Arrives in 50 to 60 minutes');
    await expect(page.getByTestId('stores-pick-s_srisai')).toContainText('₹65');
    await expect(page.getByTestId('stores-pick-s_srisai')).toContainText('Paracetamol only · no Cetirizine today');
    await expect(page.getByText('I called both stores just now. Prices include ₹20 delivery.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible(); // → Finding, replacing this entry
    await shot(page, 'StoreOptions');
    // Profile saved the address
    const me = await apiCall(request, 'GET', '/api/me', { token });
    expect(me.user.address).toMatchObject({ house: '2-48, 1st floor', landmark: 'Near the water tank', area: 'Kondapur' });

    await page.getByTestId('stores-pick-s_srisai').click();
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/confirm$`));
    await expect(page.getByTestId('pharmacy-items')).toContainText('Paracetamol 650 mg · 9 tablets');
    await expect(page.getByTestId('pharmacy-items')).not.toContainText('Cetirizine');
    await expect(page.getByTestId('pharmacy-total')).toHaveText('₹65');
    await expect(page.getByText('Cetirizine is not in stock today')).toBeVisible();
    await expect(page.getByTestId('pharmacy-address')).toContainText('Deliver to 2-48, 1st floor, Near the water tank, Kondapur');
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible(); // → StoreOptions, replacing this entry

    // Change address → Address for this order → back to confirm
    await page.getByTestId('pharmacy-address').click();
    await expect(page).toHaveURL(new RegExp(`/buy/address\\?cid=${cid}&oid=${oid}`));
    await expect(page.getByTestId('address-house')).toHaveValue('2-48, 1st floor');
    await page.getByTestId('address-house').fill('Flat 5B');
    await page.getByTestId('address-submit').click();
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/confirm$`));
    await expect(page.getByTestId('pharmacy-address')).toContainText('Deliver to Flat 5B');
    await page.getByTestId('pharmacy-place').click();
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/placed$`));
    await expect(page.getByText('Keep ₹65 in cash ready for delivery.')).toBeVisible();
    const o = await getOrder(request, token, oid);
    expect(o.status).not.toBe('quoted');
    expect(o.address.house).toBe('Flat 5B');
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Location: "Type my address instead" → Address mic fills the fields → Finding', async ({ page, request }) => {
    const w = watchErrors(page);
    await signIn(page, request);
    const cid = fx.consults.call.sent;
    await page.goto(`/buy/location?cid=${cid}`);
    await page.getByTestId('location-type').click();
    await expect(page).toHaveURL(/\/buy\/address/);
    await page.getByTestId('address-mic').click(); // fake mic → listening
    await expect(page.getByText(/Listening/)).toBeVisible();
    await page.getByTestId('address-mic').click(); // stop → AI off → sample address
    await expect(page.getByTestId('address-house')).toHaveValue('Flat 302, Sai Residency', { timeout: 10_000 });
    await expect(page.getByTestId('address-landmark')).toHaveValue('Near Image Gardens');
    await expect(page.getByTestId('address-area')).toHaveValue('Madhapur');
    await expect(page.getByText(/I heard: Flat 302/)).toBeVisible();
    await page.getByTestId('address-submit').click();
    await expect(page).toHaveURL(/\/o\/o_[a-z0-9]+\/(finding|confirm)$/);
    await expect(page).toHaveURL(/\/confirm$/, { timeout: 10_000 });
    await expect(page.getByTestId('pharmacy-address')).toContainText('Flat 302, Sai Residency');
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Finding and StoreOptions: "Stop, I will buy them myself" cancels and goes back to the result', async ({ page, request }) => {
    const { token } = await signIn(page, request);
    const cid = fx.consults.call.sent;
    // Finding (fixture order stays in "finding")
    await page.goto(`/o/${fx.orders.finding}/finding`);
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible(); // → Location, replacing this entry
    await page.getByTestId('finding-stop').click();
    await expect(page).toHaveURL(new RegExp(`/c/${cid}$`));
    expect((await getOrder(request, token, fx.orders.finding)).status).toBe('cancelled');
    // StoreOptions
    await page.goto(`/o/${fx.orders.options}/stores`);
    await expect(page.getByTestId('stores-pick-s_apollo')).toBeVisible();
    await page.getByTestId('stores-stop').click();
    await expect(page).toHaveURL(new RegExp(`/c/${cid}$`));
    expect((await getOrder(request, token, fx.orders.options)).status).toBe('cancelled');
  });

  test('StoreOptions: pick the store with both → Pharmacy ₹81 from Apollo', async ({ page, request }) => {
    await signIn(page, request);
    const oid = fx.orders.options;
    await page.goto(`/o/${oid}/stores`);
    await page.getByTestId('stores-pick-s_apollo').click();
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/confirm$`));
    await expect(page.getByText('Apollo Pharmacy · 1.4 km away')).toBeVisible();
    await expect(page.getByText('Medical store', { exact: true })).toBeVisible();
    await expect(page.getByTestId('pharmacy-total')).toHaveText('₹81');
    await expect(page.getByText('Arrives in 50 to 60 minutes')).toBeVisible();
  });

  test('Placed → Cancel order: keep, then cancel → back to the result; cancelled order shows on tracking', async ({ page, request }) => {
    const w = watchErrors(page);
    await simSpeed(request, 0.01); // freeze the delivery steps
    const { token } = await signIn(page, request);
    const oid = fx.orders.placed;
    const cid = fx.consults.call.sent;
    await page.goto(`/o/${oid}/placed`);
    await page.getByTestId('placed-cancel').click();
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/cancel$`));
    await expect(page.getByRole('heading', { name: 'Cancel the medicines?' })).toBeVisible();
    await expect(page.getByText('I will call Sri Sai Medicals and stop the order. You can cancel until it leaves the store.')).toBeVisible();
    await shot(page, 'CancelOrder');
    await page.getByTestId('cancel-order-keep').click();
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/placed$`));
    expect((await getOrder(request, token, oid)).status).toBe('placed');
    await page.getByTestId('placed-cancel').click();
    await page.getByTestId('cancel-order-confirm').click();
    await expect(page).toHaveURL(new RegExp(`/c/${cid}$`));
    expect((await getOrder(request, token, oid)).status).toBe('cancelled');
    await page.goto(`/o/${oid}`);
    await expect(page.getByText('Ee order cancel ayyindi.')).toBeVisible();
    await expect(page.getByTestId('track-cancelled')).toBeVisible();
    await expect(page.getByTestId('track-cancel')).toHaveCount(0);
    await expect(page.getByTestId('track-reminders')).toHaveCount(0);
    await page.goto(`/o/${oid}/placed`);
    await expect(page.getByRole('heading', { name: 'Order cancelled' })).toBeVisible();
    await expect(page.getByTestId('placed-cancel')).toHaveCount(0);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('OrderTrack: cancel from tracking while the store checks; late cancel is refused', async ({ page, request }) => {
    await simSpeed(request, 0.01);
    const { token } = await signIn(page, request);
    const cid = fx.consults.call.sent;
    await page.goto(`/o/${fx.orders.checked}`);
    await expect(page.getByText('Store vaallu mee prescription check chesthunnaru.')).toBeVisible();
    await expect(page.getByTestId('track-checked')).toHaveAttribute('data-state', 'done');
    await expect(page.getByTestId('track-packed')).toHaveAttribute('data-state', 'now');
    await expect(page.getByRole('link', { name: 'Back', exact: true })).toHaveAttribute('href', `/o/${fx.orders.checked}/placed`);
    await page.getByTestId('track-cancel').click();
    await expect(page).toHaveURL(new RegExp(`/o/${fx.orders.checked}/cancel$`));
    await page.getByTestId('cancel-order-confirm').click();
    await expect(page).toHaveURL(new RegExp(`/c/${cid}$`));
    expect((await getOrder(request, token, fx.orders.checked)).status).toBe('cancelled');
    // on the way: no cancel button; the cancel screen explains it has left
    await page.goto(`/o/${fx.orders.on_way}`);
    await expect(page.getByTestId('track-on_way')).toHaveAttribute('data-state', 'now');
    await expect(page.getByTestId('track-cancel')).toHaveCount(0);
    await shot(page, 'OrderTrack');
    await page.goto(`/o/${fx.orders.on_way}/cancel`);
    await expect(page.getByText(/It can no longer be cancelled/)).toBeVisible();
    await page.getByTestId('cancel-order-keep').click();
    await expect(page).toHaveURL(new RegExp(`/o/${fx.orders.on_way}$`));
  });

  test('Status routing: confirm/track/stores pages follow the order status', async ({ page, request }) => {
    await signIn(page, request);
    await page.goto(`/o/${fx.orders.placed}/confirm`);
    await expect(page).toHaveURL(new RegExp(`/o/${fx.orders.placed}$`));
    await page.goto(`/o/${fx.orders.options}`);
    await expect(page).toHaveURL(new RegExp(`/o/${fx.orders.options}/stores$`));
    await page.goto(`/o/${fx.orders.quoted}/stores`);
    await expect(page).toHaveURL(new RegExp(`/o/${fx.orders.quoted}/confirm$`));
    await page.goto(`/o/${fx.orders.quoted}/finding`);
    await expect(page.getByTestId('finding-next')).toBeEnabled();
    await page.getByTestId('finding-next').click();
    await expect(page).toHaveURL(new RegExp(`/o/${fx.orders.quoted}/confirm$`));
  });

  // ---- history: an order is one history entry, Back leaves it

  /** Ravi's orders for this prescription that are still open (not cancelled / delivered). */
  async function openOrders(request, token, cid) {
    const { orders } = await apiCall(request, 'GET', '/api/orders', { token });
    return orders.filter((o) => o.consultId === cid && !['cancelled', 'delivered'].includes(o.status)).map((o) => o.id);
  }

  test('Back from Pharmacy and from Placed leaves the order; Finding reached by Back stays put', async ({ page, request }) => {
    const w = watchErrors(page);
    await signIn(page, request);
    const cid = fx.consults.call.sent;
    await page.goto(`/c/${cid}`);
    await page.goto(`/buy/location?cid=${cid}`);
    await page.getByTestId('location-allow').click();
    await expect(page).toHaveURL(/\/o\/o_[a-z0-9]+\/confirm$/, { timeout: 15_000 });
    const oid = page.url().match(/\/o\/(o_[a-z0-9]+)\//)[1];
    // The Back arrow on Pharmacy opens Finding, which shows the finished steps and does not jump back to /confirm.
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/finding$`));
    await page.waitForTimeout(2500);
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/finding$`));
    await expect(page.getByTestId('finding-next')).toBeEnabled();
    await page.getByTestId('finding-next').click();
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/confirm$`));
    await page.getByTestId('pharmacy-place').click();
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/placed$`));
    // Browser Back from Placed: out of the order (not OrderTrack via a stale /confirm, not the location step).
    await page.goBack();
    await expect(page).not.toHaveURL(/\/o\/|\/buy\//);
    await page.waitForTimeout(1000);
    await expect(page).toHaveURL(new RegExp(`/c/${cid}$`));
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Going back to the location / address step and on again leaves exactly one order', async ({ page, request }) => {
    const w = watchErrors(page);
    const { token } = await signIn(page, request);
    const cid = fx.consults.call.sent;
    const before = await openOrders(request, token, cid); // fixture orders on this prescription
    await simSpeed(request, 0.2); // the store's quote takes ~15 s
    await page.goto(`/buy/location?cid=${cid}`);
    await page.getByTestId('location-allow').click();
    await expect(page).toHaveURL(/\/o\/o_[a-z0-9]+\/finding$/);
    const oid = page.url().match(/\/o\/(o_[a-z0-9]+)\//)[1];
    // Finding's Back arrow → Location → allow again: the same order comes back.
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/buy\/location\?/);
    await page.getByTestId('location-allow').click();
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/finding$`));
    // Back again → type the address → Deliver here: still that one order, now with the typed address.
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByTestId('location-type').click();
    await expect(page).toHaveURL(/\/buy\/address\?/);
    await page.getByTestId('address-house').fill('2-48, 1st floor');
    await page.getByTestId('address-area').fill('Madhapur, Hyderabad');
    await page.getByTestId('address-submit').click();
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/(finding|confirm)$`));
    expect((await openOrders(request, token, cid)).filter((x) => !before.includes(x))).toEqual([oid]);
    expect((await getOrder(request, token, oid)).address.house).toBe('2-48, 1st floor');
    // The quote lands: one order, and Finding moves on by itself (it saw the store being called).
    await simSpeed(request, 50);
    await expect(page).toHaveURL(new RegExp(`/o/${oid}/confirm$`), { timeout: 20_000 });
    expect((await openOrders(request, token, cid)).filter((x) => !before.includes(x))).toEqual([oid]);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('GPS timeout is not a refusal: Location says so, offers Try again and stays', async ({ page, request }) => {
    const w = watchErrors(page);
    await page.addInitScript(() => {
      navigator.geolocation.getCurrentPosition = (ok, fail) => setTimeout(() => fail({ code: 3, message: 'Timeout expired' }), 200);
    });
    await signIn(page, request);
    const cid = fx.consults.call.sent;
    await page.goto(`/buy/location?cid=${cid}`);
    await page.getByTestId('location-allow').click();
    await expect(page.getByTestId('location-error')).toHaveText('Could not find your location.');
    await page.waitForTimeout(800);
    await expect(page).toHaveURL(new RegExp(`/buy/location\\?cid=${cid}$`));
    await page.getByTestId('location-retry').click();
    await expect(page.getByTestId('location-error')).toBeVisible();
    await expect(page).toHaveURL(/\/buy\/location\?/);
    await page.getByTestId('location-type').click();
    await expect(page).toHaveURL(/\/buy\/address\?cid=/);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });
});

test.describe('reception desk', () => {
  test('type code → patient card → check in → doctor and patient told live; today list updates', async ({ page, request, browser }) => {
    const w = watchErrors(page);
    const cid = fx.consults.visit.booked;
    const visit = await getConsult(request, fx.tokens.patient, cid);
    const code = visit.checkinCode;
    // Patient phone watching the visit (VisitBooked) in a second context
    const patientCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const patientPage = await patientCtx.newPage();
    await patientPage.addInitScript(([t]) => { localStorage.setItem('aarogya.token.patient', t); }, [fx.tokens.patient]);

    await page.goto('/desk');
    await expect(page.getByText('Reception desk · Yashoda Hospitals')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Today for Dr. Anitha Reddy' })).toBeVisible();
    await expect(page.getByTestId(`reception-row-${code}`)).toContainText('Not arrived');
    // wrong code
    await page.getByTestId('reception-code').fill('AR-0000');
    await page.getByTestId('reception-find').click();
    await expect(page.getByTestId('reception-error')).toContainText('No booking with that code');
    // right code
    await page.getByTestId('reception-code').fill(code.replace('AR-', ''));
    await page.getByTestId('reception-find').click();
    const card = page.getByTestId('reception-card');
    await expect(card).toContainText('Ravi, 34');
    await expect(card).toContainText('Booked through Aarogya');
    await expect(card).toContainText('Dr. Anitha Reddy');
    await expect(card).toContainText(/Today, \d{1,2}:\d{2} (AM|PM)|Tomorrow, /);
    await expect(card).toContainText('₹500, collect at the desk');
    await expect(card).toContainText('Fever and cold, 2 days');
    await expect(page.getByTestId('reception-scan-title')).toHaveText(`Code ${code}`);
    await shot(page, 'Reception');

    await simSpeed(request, 0.01); // keep "your turn" from firing
    await page.getByTestId('reception-checkin').click();
    await expect(page.getByTestId('reception-checked')).toHaveText('Checked in · send to Room 204');
    await expect(page.getByTestId(`reception-row-${code}`)).toContainText('Checked in · next');
    const after = await getConsult(request, fx.tokens.patient, cid);
    expect(after.status).toBe('checked_in');
    // The doctor sees it as waiting on Room
    const doc = await getConsult(request, fx.tokens.anitha, cid);
    expect(doc.status).toBe('checked_in');
    await patientCtx.close();
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('scan the QR with the camera (stubbed camera shows the patient QR); rows open the card; cancelled booking', async ({ page, request }) => {
    const cid = fx.consults.visit.booked;
    const code = (await getConsult(request, fx.tokens.patient, cid)).checkinCode;
    await page.addInitScript(([text]) => {
      // A fake rear camera that films the patient's QR (rendered by the server's /api/qr).
      delete window.BarcodeDetector;
      const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (c) => {
        if (!c || !c.video) return orig(c);
        const canvas = document.createElement('canvas');
        canvas.width = 480; canvas.height = 360;
        const ctx = canvas.getContext('2d');
        const img = new Image();
        img.src = `/api/qr?text=${encodeURIComponent(text)}`;
        await img.decode().catch(() => {});
        const draw = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 480, 360); if (!window.__noQr) ctx.drawImage(img, 120, 60, 240, 240); };
        draw();
        setInterval(draw, 100);
        return canvas.captureStream(10);
      };
    }, [code]);
    await page.goto('/desk');
    await page.getByTestId('reception-scan').click();
    await expect(page.getByTestId('reception-scanner')).toBeVisible();
    await expect(page.getByTestId('reception-scan-title')).toHaveText(`Scanned code ${code}`, { timeout: 15_000 });
    await expect(page.getByTestId('reception-scanner')).toHaveCount(0);
    await expect(page.getByTestId('reception-card')).toContainText('Ravi, 34');
    await expect(page.getByTestId('reception-checkin')).toBeVisible();
    // Close button on the scanner (camera now sees no QR)
    await page.evaluate(() => { window.__noQr = true; });
    await page.getByTestId('reception-scan').click();
    await expect(page.getByTestId('reception-scanner')).toBeVisible();
    await page.getByTestId('reception-scan-close').click();
    await expect(page.getByTestId('reception-scanner')).toHaveCount(0);
    // A row of today's list opens that patient (already with the doctor)
    const inRoom = await getConsult(request, fx.tokens.patient, fx.consults.visit.in_room);
    await page.getByTestId(`reception-row-${inRoom.checkinCode}`).click();
    await expect(page.getByTestId('reception-checked')).toBeVisible();
    // Cancelled booking
    const cancelled = await getConsult(request, fx.tokens.patient, fx.consults.visit.cancelled);
    await page.getByTestId('reception-code').fill(cancelled.checkinCode);
    await page.getByTestId('reception-find').click();
    await expect(page.getByTestId('reception-other')).toHaveText('This booking was cancelled');
  });

  test('desk list is live: check-in from another desk shows up without reload', async ({ page, request }) => {
    const cid = fx.consults.visit.booked;
    const code = (await getConsult(request, fx.tokens.patient, cid)).checkinCode;
    await simSpeed(request, 0.01);
    await page.goto('/desk');
    await expect(page.getByTestId(`reception-row-${code}`)).toContainText('Not arrived');
    await apiCall(request, 'POST', '/api/desk/checkin', { data: { code } });
    await expect(page.getByTestId(`reception-row-${code}`)).toContainText('Checked in · next');
  });
});

test.describe("doctor's room (Dr. Anitha)", () => {
  test('Room → Hear concern, past consultations, Start notes → RoomLive drafts live → Edit links → End visit → RoomPdf', async ({ page, request }) => {
    test.setTimeout(60_000);
    const w = watchErrors(page);
    const cid = fx.consults.visit.checked_in;
    await signIn(page, request, { role: 'doctor', phone: '9000000101' });
    await page.addInitScript(() => {
      window.__AAROGYA_ROOM_NOTES_MS = 2500;
      window.__spoken = [];
      window.speechSynthesis.speak = (u) => { window.__spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 300); };
    });
    await page.goto(`/doctor/room/${cid}`);
    await expect(page.getByTestId('room-header')).toHaveText("Doctor's app · Patient waiting");
    await expect(page.getByRole('heading', { name: 'Ravi, 34' })).toBeVisible();
    await expect(page.getByTestId('room-line')).toContainText(/Checked in at \d{1,2}:\d{2} (AM|PM) · slot \d{1,2}:\d{2} (AM|PM) · speaks Telugu/);
    // A brief is always made now (96e0413): the paragraph shows, the short facts sit in a fold.
    await expect(page.getByTestId('room-brief-text')).toContainText('Brief from Aarogya');
    await expect(page.getByTestId('room-brief-text')).toContainText('Fever and cold for 2 days');
    await page.getByText('Short facts', { exact: true }).click();
    await expect(page.getByText('Fever and cold', { exact: true })).toBeVisible();
    await expect(page.getByTestId('room-past')).toHaveText(/Past consultations \(\d+\)/);
    await expect(page.getByTestId('room-past')).toHaveAttribute('href', `/doctor/c/${cid}/past`);
    await shot(page, 'Room');
    await page.getByTestId('room-hear').click();
    await expect(page.getByTestId('room-hear')).toContainText('Hear his concern');
    expect((await page.evaluate(() => window.__spoken)).length).toBe(1);
    expect((await page.evaluate(() => window.__spoken[0]))).toContain('Ravi');

    await page.getByTestId('room-start-notes').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/room/${cid}/live$`));
    expect((await getConsult(request, fx.tokens.anitha, cid)).status).toBe('in_room');
    await expect(page.getByText("Doctor's app · Room 204")).toBeVisible();
    await expect(page.getByText('Recording', { exact: true })).toBeVisible();
    const t1 = await page.getByTestId('roomlive-time').innerText();
    await page.waitForTimeout(1300);
    expect(await page.getByTestId('roomlive-time').innerText()).not.toBe(t1);
    // First live draft (AI off → sample) arrives from the partial upload
    await expect(page.getByTestId('roomlive-notes')).toContainText('Fever and cold for 2 days, 101 °F', { timeout: 10_000 });
    await expect(page.getByTestId('roomlive-rx')).toContainText('Paracetamol 650 mg');
    await expect(page.getByTestId('roomlive-rx')).toContainText('3 times a day · 3 days');
    await expect(page.getByTestId('roomlive-rx')).toContainText('At night · 3 days');
    const back = encodeURIComponent(`/doctor/room/${cid}/live`);
    await expect(page.getByTestId('roomlive-edit-notes')).toHaveAttribute('href', `/doctor/c/${cid}/summary?back=${back}`);
    await expect(page.getByTestId('roomlive-edit-rx')).toHaveAttribute('href', `/doctor/c/${cid}/rx/0?back=${back}`);
    await shot(page, 'RoomLive');

    // Edit → DocSummaryEdit, then come back: recording keeps going, doctor's edit is kept by the next draft
    await page.getByTestId('roomlive-edit-notes').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/summary`));
    await apiCall(request, 'PUT', `/api/doctor/consults/${cid}/summary`, { token: fx.tokens.anitha, data: { text: 'Edited by the doctor. Second line.' } });
    await page.goto(`/doctor/room/${cid}/live`);
    await expect(page.getByTestId('roomlive-notes')).toContainText('Edited by the doctor');
    await page.waitForTimeout(3000); // another partial draft
    await expect(page.getByTestId('roomlive-notes')).toContainText('Edited by the doctor');
    await page.getByTestId('roomlive-edit-rx').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/rx/0`));
    await page.goto(`/doctor/room/${cid}/live`);

    await page.getByTestId('roomlive-end').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/room/${cid}/pdf$`));
    const done = await getConsult(request, fx.tokens.anitha, cid);
    expect(done.status).toBe('drafting');
    expect(done.call.recordingUrl).toMatch(/^\/api\/files\/recording-/);
    expect(done.summary.text).toContain('Edited by the doctor');
    expect(done.rx.items.length).toBe(2);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Room → See patient without notes → DocType; booked patient cannot start yet; finished visit → RoomPdf', async ({ page, request }) => {
    await signIn(page, request, { role: 'doctor', phone: '9000000101' });
    // not checked in yet
    await page.goto(`/doctor/room/${fx.consults.visit.booked}`);
    await expect(page.getByTestId('room-header')).toHaveText("Doctor's app · Patient booked · not here yet");
    await expect(page.getByTestId('room-start-notes')).toBeDisabled();
    await expect(page.getByTestId('room-no-notes')).toBeDisabled();
    // finished visit
    await page.goto(`/doctor/room/${fx.consults.visit.drafting}`);
    await expect(page.getByTestId('room-pdf')).toHaveAttribute('href', `/doctor/room/${fx.consults.visit.drafting}/pdf`);
    // without notes
    const cid = fx.consults.visit.checked_in;
    await page.goto(`/doctor/room/${cid}`);
    await page.getByTestId('room-no-notes').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/c/${cid}/type`));
    const c = await getConsult(request, fx.tokens.anitha, cid);
    expect(c.status).toBe('in_room');
    expect(c.notesOn).toBe(false);
  });

  test('RoomLive without a mic still drafts from the nurse summary', async ({ page, request }) => {
    const cid = fx.consults.visit.in_room;
    await signIn(page, request, { role: 'doctor', phone: '9000000101' });
    await page.addInitScript(() => {
      window.__AAROGYA_ROOM_NOTES_MS = 1500;
      navigator.mediaDevices.getUserMedia = async () => { const e = new Error('denied'); e.name = 'NotAllowedError'; throw e; };
    });
    await page.goto(`/doctor/room/${cid}/live`);
    await expect(page.getByText('Mic off')).toBeVisible();
    await expect(page.getByTestId('roomlive-notes-empty')).toBeVisible();
    await expect(page.getByTestId('roomlive-notes')).toContainText('Advised rest and plenty of fluids', { timeout: 10_000 });
    await page.getByTestId('roomlive-end').click();
    await expect(page).toHaveURL(new RegExp(`/doctor/room/${cid}/pdf$`));
    expect((await getConsult(request, fx.tokens.anitha, cid)).status).toBe('drafting');
  });
});

test('screenshots of fixture states (Finding steps, Pharmacy, Placed, OrderTrack on the way)', async ({ page, request }) => {
  test.skip(!SHOTS, 'set SHOTS_DIR to save screenshots');
  await simSpeed(request, 0.01);
  await signIn(page, request);
  await page.goto(`/o/${fx.orders.finding}/finding`);
  await expect(page.getByTestId('finding-steps')).toBeVisible();
  await shot(page, 'fx-Finding');
  await page.goto(`/o/${fx.orders.quoted}/confirm`);
  await expect(page.getByTestId('pharmacy-total')).toBeVisible();
  await shot(page, 'fx-Pharmacy');
  await page.goto(`/o/${fx.orders.placed}/placed`);
  await shot(page, 'fx-Placed');
  await page.goto(`/o/${fx.orders.on_way}`);
  await expect(page.getByTestId('ordertrack-steps')).toBeVisible();
  await shot(page, 'fx-OrderTrack');
  await page.goto(`/o/${fx.orders.options}/stores`);
  await shot(page, 'fx-StoreOptions');
});
