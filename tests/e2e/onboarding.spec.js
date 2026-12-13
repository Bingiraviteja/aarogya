// Onboarding flow: Language (/start), Login (/login), Home (Main / MainActive), Profile, History.
// Run: PORT=4110 npx playwright test tests/e2e/onboarding.spec.js
import { test, expect } from '@playwright/test';
import { apiCall, signIn, fixtures, resetDemo, watchErrors } from './helpers.js';

let seq = 0;
const newPhone = () => `8${String(Date.now() % 1e8).padStart(8, '0')}${(seq++) % 10}`;

/** Sign up a brand-new patient through the API (name set), returns {token, user, phone}. */
async function newPatient(request, { name = 'Meera', age = 29, sex = 'Female', language = 'en' } = {}) {
  const phone = newPhone();
  const { token, user } = await apiCall(request, 'POST', '/api/auth/verify', { data: { phone, code: '123456', role: 'patient', language } });
  const r = await apiCall(request, 'PUT', '/api/me', { token, data: { name, age, sex } });
  return { token, user: r.user || user, phone };
}

async function asPatient(page, token, user) {
  await page.addInitScript(([t, u]) => {
    localStorage.setItem('aarogya.token.patient', t);
    localStorage.setItem('aarogya.user.patient', JSON.stringify(u));
  }, [token, user]);
}

/** Fake a push-capable browser so enablePush() reaches POST /api/push/subscribe (no service worker in dev). */
async function fakePush(page) {
  await page.addInitScript(() => {
    window.PushManager = window.PushManager || function PushManager() {};
    // Headless Chromium reports "denied"; act like a phone that has not been asked yet and says yes.
    window.__notifAsked = 0;
    const N = function Notification() {};
    N.permission = 'default';
    N.requestPermission = async () => { window.__notifAsked += 1; N.permission = 'granted'; return 'granted'; };
    window.Notification = N;
    const sub = { toJSON: () => ({ endpoint: 'https://push.example.invalid/onboarding-test', keys: { p256dh: 'x', auth: 'y' } }) };
    const reg = { pushManager: { getSubscription: async () => null, subscribe: async () => sub } };
    try {
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve(reg), register: async () => reg, addEventListener() {}, controller: null } });
    } catch { /* ignore */ }
  });
}

test.describe('onboarding', () => {
  test('Language: tiles go to Login and set the language; signed-out has no back button', async ({ page }) => {
    const w = watchErrors(page);
    await page.goto('/start');
    await expect(page.getByRole('heading', { name: 'Choose your language' })).toBeVisible();
    await expect(page.getByText('Aarogya speaks and writes in it. You can change it any time.')).toBeVisible();
    for (const code of ['en', 'hi', 'te', 'ta', 'kn', 'bn', 'mr']) await expect(page.getByTestId(`language-${code}`)).toBeVisible();
    await expect(page.getByTestId('language-back')).toHaveCount(0);
    await page.getByTestId('language-ta').click();
    await expect(page).toHaveURL(/\/login$/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('aarogya.lang')).lang)).toBe('ta');
    // Login back arrow returns to Language
    await page.getByTestId('login-back').click();
    await expect(page).toHaveURL(/\/start$/);
    await page.getByTestId('language-en').click();
    await expect(page).toHaveURL(/\/login$/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('aarogya.lang')).lang)).toBe('en');
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Language: "Or just say it" listens and picks the spoken language', async ({ page }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('aarogya.lang', JSON.stringify({ lang: 'en', script: 'latin', learned: false }));
        sessionStorage.setItem('seeded', '1');
      }
    });
    await page.goto('/start');
    const say = page.getByTestId('language-say');
    await expect(say).toContainText('Or just say it');
    await say.click();
    await expect(say).toContainText('Listening');
    await page.waitForTimeout(700);
    await say.click(); // stop → AI off → sample result "Telugu"
    await expect(page).toHaveURL(/\/login$/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('aarogya.lang')).lang)).toBe('te');
  });

  test('Login: new phone → code (demo code, wrong code, send again, change number) → About → Main', async ({ page, request }) => {
    const w = watchErrors(page);
    await fakePush(page);
    const phone = newPhone();
    await page.goto('/start');
    await page.getByTestId('language-te').click();
    await expect(page.getByRole('heading', { name: 'Your phone number' })).toBeVisible();
    await expect(page.getByText('The doctor calls you inside this app. Your number is only for signing in.')).toBeVisible();
    // invalid number
    await page.getByTestId('login-phone').fill('12345');
    await page.getByTestId('login-send').click();
    await expect(page.getByTestId('login-error')).toContainText('10-digit');
    // first number, then change it
    await page.getByTestId('login-phone').fill('9999999998');
    await page.getByTestId('login-send').click();
    await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
    await expect(page.getByTestId('login-demo-code')).toContainText('Demo code: 123456');
    await page.getByTestId('login-change-number').click();
    await expect(page.getByRole('heading', { name: 'Your phone number' })).toBeVisible();
    await page.getByTestId('login-phone').fill(phone);
    await page.getByTestId('login-send').click();
    await expect(page.getByTestId('login-demo-code')).toBeVisible();
    // send again
    await page.getByTestId('login-resend').click();
    await expect(page.getByTestId('login-demo-code')).toContainText('sent again');
    // wrong code
    await page.getByTestId('login-code').fill('000000');
    await page.getByTestId('login-check').click();
    await expect(page.getByTestId('login-error')).toContainText('not right');
    // right code → About
    const subscribed = page.waitForRequest((r) => r.url().includes('/api/push/subscribe') && r.method() === 'POST', { timeout: 15000 });
    await page.getByTestId('login-code').fill('123456');
    await page.getByTestId('login-check').click();
    await expect(page.getByRole('heading', { name: 'About you' })).toBeVisible();
    await expect(page.getByText('The doctor sees your name and age before the call.')).toBeVisible();
    // name is required
    await page.getByTestId('login-continue').click();
    await expect(page.getByTestId('login-error')).toContainText('name');
    await page.getByTestId('login-name').fill('Lakshmi Devi');
    await page.getByTestId('login-age').fill('41');
    await page.getByTestId('login-sex-male').click();
    await expect(page.getByTestId('login-sex-male')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('login-sex-female').click();
    await expect(page.getByTestId('login-sex-female')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('login-sex-male')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('login-continue').click();
    await expect(page.getByTestId('home-main')).toBeVisible();
    await expect(page.getByTestId('home-greeting')).toHaveText('Namaste, Lakshmi');
    await subscribed; // asked for notifications + registered push after sign-in
    expect(await page.evaluate(() => window.__notifAsked)).toBe(1);
    const token = await page.evaluate(() => localStorage.getItem('aarogya.token.patient'));
    const me = await apiCall(request, 'GET', '/api/me', { token });
    expect(me.user).toMatchObject({ name: 'Lakshmi Devi', age: 41, sex: 'Female', language: 'te', phone });
    const unexpected = w.errors.filter((e) => !/status of 400/.test(e)); // the wrong code answers 400 on purpose
    expect(unexpected, unexpected.join('\n')).toEqual([]);
  });

  test('Login: an existing phone skips About and keeps its saved language', async ({ page, request }) => {
    const { phone } = await newPatient(request, { name: 'Arjun', language: 'hi' });
    await page.goto('/login');
    await page.getByTestId('login-phone').fill(phone);
    await page.getByTestId('login-send').click();
    await page.getByTestId('login-code').fill('123456');
    await page.getByTestId('login-check').click();
    await expect(page.getByTestId('home-main')).toBeVisible();
    await expect(page.getByTestId('home-greeting')).toHaveText('Namaste, Arjun');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('aarogya.lang')).lang)).toBe('hi');
  });

  test('Login: a signed-in patient without a name is sent to About; signed out guard goes to /start', async ({ page, request }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/start$/);
    const phone = newPhone();
    const { token, user } = await apiCall(request, 'POST', '/api/auth/verify', { data: { phone, code: '123456', role: 'patient' } });
    await asPatient(page, token, user);
    await page.goto('/');
    await expect(page).toHaveURL(/\/login\?step=about/);
    await expect(page.getByRole('heading', { name: 'About you' })).toBeVisible();
  });

  test('Main: links to Profile, Talk, Type instead and History; empty history', async ({ page, request }) => {
    const w = watchErrors(page);
    const { token, user } = await newPatient(request, { name: 'Kiran' });
    await asPatient(page, token, user);
    await page.goto('/');
    await expect(page.getByTestId('home-main')).toBeVisible();
    await expect(page.getByText('How are you feeling today?')).toBeVisible();
    await expect(page.getByText('Talk to Aarogya', { exact: true })).toBeVisible();
    await expect(page.getByText("I'll guide you to the right doctor.")).toBeVisible();
    await expect(page.locator('.ob-ticker > div')).toHaveCount(8);
    await expect(page.getByTestId('home-history-sub')).toHaveText('Your consultations will show here');
    await page.getByTestId('home-talk').click();
    await expect(page).toHaveURL(/\/talk$/);
    await page.goto('/');
    await page.getByTestId('home-type').click();
    await expect(page).toHaveURL(/\/type$/);
    await page.goto('/');
    await page.getByTestId('home-profile').click();
    await expect(page).toHaveURL(/\/profile$/);
    await page.goto('/');
    await page.getByTestId('home-history').click();
    await expect(page).toHaveURL(/\/history$/);
    await expect(page.getByTestId('history-empty')).toBeVisible();
    await page.getByTestId('history-talk').click();
    await expect(page).toHaveURL(/\/talk$/);
    await page.goto('/history');
    await page.getByTestId('history-back').click();
    await expect(page).toHaveURL(/\/$/);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Main for a patient whose only result had no medicines (seed Ravi)', async ({ page, request }) => {
    await resetDemo(request);
    await signIn(page, request);
    await page.goto('/');
    await expect(page.getByTestId('home-main')).toBeVisible();
    await expect(page.getByTestId('home-greeting')).toHaveText('Namaste, Ravi');
    await expect(page.getByTestId('home-history-sub')).toHaveText('Last visit: General Physician · 14 Sep 2026');
  });

  test('MainActive: things to do from reminders + advice, tick off locally, links', async ({ page, request }) => {
    const w = watchErrors(page);
    await resetDemo(request);
    const fx = await fixtures(request);
    await asPatient(page, fx.tokens.patient, { id: 'p_ravi', name: 'Ravi' });
    await page.goto('/');
    await expect(page.getByTestId('home-active')).toBeVisible();
    // The chips drift as a marquee only when they overflow; the first touch stops it for good (no reduced motion here).
    const strip = page.getByTestId('home-todo-strip');
    await expect(strip).toBeVisible();
    await strip.dispatchEvent('pointerdown');
    await expect(strip).toHaveAttribute('data-moving', '0');
    for (const id of ['home-todo-tick-water', 'home-todo-link-water', 'home-todo-tick-medicine', 'home-todo-link-medicine']) {
      const b = await page.getByTestId(id).boundingBox();
      expect(b.height, id).toBeGreaterThanOrEqual(44);
      if (id.includes('tick')) expect(b.width, id).toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByText('Things to do today')).toBeVisible();
    await expect(page.getByTestId('home-todo-water')).toContainText('2 more litres of water');
    await expect(page.getByTestId('home-todo-medicine')).toContainText('Take medicines ·');
    await expect(page.getByTestId('home-todo-left')).toHaveText('2 left');
    await expect(page.getByTestId('home-history-sub')).toHaveText(/^Dr\. .+ · (call|visit) on \d+ \w+ \d{4}$/);
    // tick off water → 1 left, survives reload, untick → 2 left
    await page.getByTestId('home-todo-tick-water').click();
    await expect(page.getByTestId('home-todo-left')).toHaveText('1 left');
    await expect(page.getByTestId('home-todo-water')).toHaveAttribute('data-done', '1');
    await page.reload();
    await expect(page.getByTestId('home-todo-left')).toHaveText('1 left');
    await strip.dispatchEvent('pointerdown');
    await page.getByTestId('home-todo-tick-medicine').click();
    await expect(page.getByTestId('home-todo-left')).toHaveText('All done');
    await page.getByTestId('home-todo-tick-water').click();
    await page.getByTestId('home-todo-tick-medicine').click();
    await expect(page.getByTestId('home-todo-left')).toHaveText('2 left');
    // chip links
    await page.getByTestId('home-todo-link-medicine').click();
    await expect(page).toHaveURL(/\/reminders\?cid=c_/);
    await page.goto('/');
    await strip.dispatchEvent('pointerdown');
    await page.getByTestId('home-todo-link-water').click();
    await expect(page).toHaveURL(/\/c\/c_[a-z0-9]+$/);
    await page.goto('/');
    await page.getByTestId('home-talk').click();
    await expect(page).toHaveURL(/\/talk$/);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Profile → Delivery address works for a new patient with no prescription yet', async ({ page, request }) => {
    const w = watchErrors(page);
    await resetDemo(request);
    await signIn(page, request, { phone: '9876501234' });
    await page.goto('/profile');
    await page.getByTestId('profile-address').click();
    await expect(page).toHaveURL(/\/buy\/address\?back=\/profile$/);
    await page.waitForTimeout(500);
    await expect(page.getByText('Open this from your prescription.')).toHaveCount(0);
    await page.getByTestId('address-house').fill('12-3');
    await page.getByTestId('address-area').fill('Kondapur, Hyderabad');
    await page.getByTestId('address-submit').click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByTestId('profile-address')).toContainText('Kondapur');
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Profile: every row is live and links to the right place', async ({ page, request }) => {
    const w = watchErrors(page);
    await resetDemo(request);
    const fx = await fixtures(request);
    await asPatient(page, fx.tokens.patient, { id: 'p_ravi', name: 'Ravi' });
    await page.goto('/profile');
    await expect(page.getByRole('heading', { name: 'Your profile' })).toBeVisible();
    await expect(page.getByTestId('profile-name')).toHaveText('Ravi');
    await expect(page.getByTestId('profile-meta')).toHaveText('34 years · Male');
    await expect(page.getByTestId('profile-language-chip')).toHaveText('Telugu');
    await expect(page.locator('[data-testid^="profile-ongoing-"]')).toHaveCount(2);
    await expect(page.getByTestId('profile-next-medicine')).toContainText(/Next medicine at \d+:\d\d (AM|PM)/);
    await expect(page.getByTestId('profile-next-medicine')).toContainText(/Paracetamol|Cetirizine/);
    await expect(page.getByTestId('profile-doctors')).toContainText('2 consulted');
    await expect(page.getByTestId('profile-reports')).toContainText('Add one');
    await expect(page.getByTestId('profile-address')).toContainText('Madhapur');

    const clickAndBack = async (testid, url) => {
      await page.getByTestId(testid).first().click();
      await expect(page).toHaveURL(url);
      await page.goto('/profile');
      await expect(page.getByTestId('profile-name')).toBeVisible();
    };
    // ongoing cards open the item at its current step
    const firstHref = await page.locator('[data-testid^="profile-ongoing-"]').first().getAttribute('href');
    expect(firstHref).toMatch(/^\/(c|v|o)\//);
    await clickAndBack('profile-next-medicine', /\/reminders\?cid=c_/);
    await clickAndBack('profile-doctors', /\/history$/);
    await clickAndBack('profile-reports', /\/reports\/add\?cid=c_[a-z0-9]+&back=%2Fprofile$/);
    await clickAndBack('profile-address', /\/buy\/address\?back=\/profile$/);
    await clickAndBack('profile-phone', /\/login\?change=1$/);

    // language row → Language → choose Hindi → back on Profile, saved to the server
    await page.getByTestId('profile-language').click();
    await expect(page).toHaveURL(/\/start$/);
    await expect(page.getByTestId('language-te')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('language-hi').click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByTestId('profile-language-chip')).toHaveText('Hindi');
    await expect.poll(async () => (await apiCall(request, 'GET', '/api/me', { token: fx.tokens.patient })).user.language).toBe('hi');
    // language chip (44 px) → Language → script setting: native letters ↔ English letters, saved to the server
    const chip = await page.getByTestId('profile-language-chip').boundingBox();
    expect(chip.height).toBeGreaterThanOrEqual(44);
    await page.getByTestId('profile-language-chip').click();
    await expect(page).toHaveURL(/\/start$/);
    await expect(page.getByTestId('language-script-latin')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('language-script-native').click();
    await expect(page.getByTestId('language-script-native')).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/\/start$/);
    await expect.poll(async () => (await apiCall(request, 'GET', '/api/me', { token: fx.tokens.patient })).user.script).toBe('native');
    await page.getByTestId('language-script-latin').click();
    await expect.poll(async () => (await apiCall(request, 'GET', '/api/me', { token: fx.tokens.patient })).user.script).toBe('latin');
    await page.getByTestId('language-back').click();
    await expect(page).toHaveURL(/\/profile$/);
    // back arrow → Home
    await page.getByTestId('profile-back').click();
    await expect(page).toHaveURL(/\/$/);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Profile: a new patient with nothing going on', async ({ page, request }) => {
    const { token, user } = await newPatient(request, { name: 'Sana', age: 23, sex: 'Female' });
    await asPatient(page, token, user);
    await page.goto('/profile');
    await expect(page.getByTestId('profile-meta')).toHaveText('23 years · Female');
    await expect(page.getByTestId('profile-language-chip')).toHaveText('English');
    await expect(page.getByTestId('profile-nothing-ongoing')).toBeVisible();
    await expect(page.getByTestId('profile-doctors')).toContainText('0 consulted');
    await expect(page.getByTestId('profile-address')).toContainText('Add');
    await page.getByTestId('profile-reports').click();
    await expect(page).toHaveURL(/\/reports\/add\?back=%2Fprofile$/);
  });

  test('Profile: change phone number (success, taken number, back arrow)', async ({ page, request }) => {
    const { token, user } = await newPatient(request, { name: 'Vikram' });
    await asPatient(page, token, user);
    await page.goto('/profile');
    await page.getByTestId('profile-phone').click();
    await expect(page).toHaveURL(/\/login\?change=1$/);
    // back arrow returns to Profile
    await page.getByTestId('login-back').click();
    await expect(page).toHaveURL(/\/profile$/);
    await page.getByTestId('profile-phone').click();
    // a number that belongs to someone else
    await page.getByTestId('login-phone').fill('9000000001');
    await page.getByTestId('login-send').click();
    await page.getByTestId('login-code').fill('123456');
    await page.getByTestId('login-check').click();
    await expect(page.getByTestId('login-error')).toContainText('already used');
    await page.getByTestId('login-change-number').click();
    const fresh = newPhone();
    await page.getByTestId('login-phone').fill(fresh);
    await page.getByTestId('login-send').click();
    await page.getByTestId('login-code').fill('123456');
    await page.getByTestId('login-check').click();
    await expect(page).toHaveURL(/\/profile$/);
    const me = await apiCall(request, 'GET', '/api/me', { token });
    expect(me.user.phone).toBe(fresh);
  });

  test('Profile: sign out clears the token and goes to Language', async ({ page, request }) => {
    const { token, user } = await newPatient(request, { name: 'Ramesh' });
    await asPatient(page, token, user);
    await page.goto('/profile');
    await page.getByTestId('profile-signout').click();
    await expect(page).toHaveURL(/\/start$/);
    expect(await page.evaluate(() => localStorage.getItem('aarogya.token.patient'))).toBeNull();
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/start$/);
    // the old session is gone on the server too
    await expect.poll(async () => {
      try { await apiCall(request, 'GET', '/api/me', { token }); return 'ok'; } catch { return 'signed out'; }
    }).toBe('signed out');
  });

  test('History: ongoing + your doctors from real data, links to the right routes', async ({ page, request }) => {
    const w = watchErrors(page);
    await resetDemo(request);
    const fx = await fixtures(request);
    await asPatient(page, fx.tokens.patient, { id: 'p_ravi', name: 'Ravi' });
    await page.goto('/history');
    await expect(page.getByRole('heading', { name: 'Your history' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ongoing' })).toBeVisible();
    const booked = page.locator(`a[href="/v/${fx.consults.visit.booked}"]`);
    await expect(booked).toContainText(/Visit booked · (Today|Tomorrow), \d+:\d\d (AM|PM)/);
    await expect(booked).toContainText('Yashoda Hospitals · Dr. Anitha Reddy');
    const onWay = page.locator(`a[href="/o/${fx.orders.on_way}"]`);
    await expect(onWay).toContainText('Medicines on the way');
    await expect(onWay).toContainText(/Sri Sai Medicals · arrives by/);
    await expect(page.locator(`a[href="/c/${fx.consults.call.requested}/waiting"]`)).toBeVisible();
    await expect(page.locator(`a[href="/o/${fx.orders.finding}/finding"]`)).toBeVisible();

    // doctors: one card each, newest consult first
    await expect(page.locator('[data-testid^="history-doctor-"]')).toHaveCount(2);
    const suresh = page.locator('[data-testid^="history-doctor-"]', { hasText: 'Dr. Suresh Rao' });
    const anitha = page.locator('[data-testid^="history-doctor-"]', { hasText: 'Dr. Anitha Reddy' });
    await expect(suresh).toHaveAttribute('href', `/c/${fx.consults.call.sent}`);
    await expect(suresh).toContainText('Call today · fever and cold');
    await expect(suresh).toContainText('1 earlier consultation');
    await expect(suresh).toContainText('Summary, recording, prescription');
    await expect(anitha).toHaveAttribute('href', `/c/${fx.consults.visit.sent}`);
    await expect(anitha).toContainText('General Physician · Yashoda Hospitals');
    await expect(anitha).toContainText('Hospital visit today · fever and cold');
    await expect(page.getByText('Everything from a consultation stays with that doctor.')).toBeVisible();

    await booked.click();
    await expect(page).toHaveURL(new RegExp(`/v/${fx.consults.visit.booked}$`));
    await page.goto('/history');
    await onWay.click();
    await expect(page).toHaveURL(new RegExp(`/o/${fx.orders.on_way}$`));
    await page.goto('/history');
    await suresh.click();
    await expect(page).toHaveURL(new RegExp(`/c/${fx.consults.call.sent}$`));
    await page.goto('/history');
    await anitha.click();
    await expect(page).toHaveURL(new RegExp(`/c/${fx.consults.visit.sent}$`));
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('History: seed Ravi shows the past call without a prescription', async ({ page, request }) => {
    await resetDemo(request);
    await signIn(page, request);
    await page.goto('/history');
    const card = page.getByTestId('history-doctor-0');
    await expect(card).toContainText('Dr. Suresh Rao');
    await expect(card).toContainText('Call on 14 Sep 2026 · stomach upset');
    await expect(card).toContainText('Summary, recording');
    await expect(card).not.toContainText('prescription');
    await expect(card).toHaveAttribute('href', '/c/c_past_ravi');
    await expect(page.getByRole('heading', { name: 'Ongoing' })).toHaveCount(0);
  });

  test('Screenshots of every onboarding screen (390x844)', async ({ page, request }) => {
    await resetDemo(request);
    const fx = await fixtures(request);
    const dir = `test-results/onboarding-shots`;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/start');
    await expect(page.getByTestId('language-screen')).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/Language.png` });
    await page.goto('/login');
    await page.screenshot({ path: `${dir}/Login-phone.png` });
    await page.getByTestId('login-phone').fill(newPhone());
    await page.getByTestId('login-send').click();
    await expect(page.getByTestId('login-demo-code')).toBeVisible();
    await page.screenshot({ path: `${dir}/Login-code.png` });
    await page.getByTestId('login-code').fill('123456');
    await page.getByTestId('login-check').click();
    await expect(page.getByTestId('login-screen-about')).toBeVisible();
    await page.screenshot({ path: `${dir}/Login-about.png` });
    await page.getByTestId('login-name').fill('Ravi');
    await page.getByTestId('login-continue').click();
    await expect(page.getByTestId('home-main')).toBeVisible();
    await page.screenshot({ path: `${dir}/Main-new.png` });
    await page.evaluate(([t]) => { localStorage.setItem('aarogya.token.patient', t); }, [fx.tokens.patient]);
    await page.goto('/');
    await expect(page.getByTestId('home-active')).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/MainActive.png` });
    await page.goto('/profile');
    await expect(page.getByTestId('profile-screen')).toBeVisible();
    await page.screenshot({ path: `${dir}/Profile.png` });
    await page.goto('/history');
    await expect(page.getByTestId('history-screen')).toBeVisible();
    await page.screenshot({ path: `${dir}/History.png`, fullPage: true });
    await resetDemo(request);
    const t2 = await apiCall(request, 'POST', '/api/auth/verify', { data: { phone: '9000000001', code: '123456', role: 'patient' } });
    await page.evaluate(([t]) => { localStorage.setItem('aarogya.token.patient', t); }, [t2.token]);
    await page.goto('/');
    await expect(page.getByTestId('home-main')).toBeVisible();
    await page.screenshot({ path: `${dir}/Main.png` });
  });
  test('Back from Home after onboarding never shows the language screen; About survives a reload', async ({ page }) => {
    const w = watchErrors(page);
    await page.goto('/');
    await expect(page).toHaveURL(/\/start$/);
    await page.getByTestId('language-te').click();
    await page.getByTestId('login-phone').fill(newPhone());
    await page.getByTestId('login-send').click();
    await page.getByTestId('login-code').fill('123456');
    await page.getByTestId('login-check').click();
    await expect(page.getByTestId('login-screen-about')).toBeVisible();
    await page.getByTestId('login-name').fill('Kavya Rao');
    await page.getByTestId('login-age').fill('33');
    await page.getByTestId('login-sex-female').click();
    await page.reload();
    await expect(page.getByTestId('login-name')).toHaveValue('Kavya Rao');
    await expect(page.getByTestId('login-age')).toHaveValue('33');
    await expect(page.getByTestId('login-sex-female')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('login-continue').click();
    await expect(page.getByTestId('home-main')).toBeVisible();
    for (let i = 0; i < 4; i += 1) {
      await page.goBack().catch(() => {});
      await page.waitForTimeout(300);
      await expect(page.getByTestId('language-screen')).toHaveCount(0);
      await expect(page.locator('[data-testid^="login-screen-"]')).toHaveCount(0);
      if (!page.url().startsWith('http')) break; // left the app: nothing of onboarding was in the history
    }
    // Opening /start while signed in (not from Profile or Talk) goes Home.
    await page.goto('/start');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('home-main')).toBeVisible();
    // From Profile it is still the language screen.
    await page.goto('/profile');
    await page.getByTestId('profile-language').click();
    await expect(page.getByTestId('language-screen')).toBeVisible();
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('Home shows what is in progress: a requested callback, opening Waiting', async ({ page, request }) => {
    await apiCall(request, 'POST', '/api/demo/config', { data: { autoDoctor: false } });
    try {
      const w = watchErrors(page);
      const { token, user } = await newPatient(request, { name: 'Suma' });
      const c = await apiCall(request, 'POST', '/api/consults', { token, data: { type: 'call', intake: { concern: 'Headache', since: '1 day' } } });
      await apiCall(request, 'POST', `/api/consults/${c.id}/consent`, { token, data: { record: true } });
      await asPatient(page, token, user);
      await page.goto('/');
      const card = page.getByTestId('home-ongoing-call');
      await expect(card).toContainText('Callback requested');
      await expect(card).toContainText('Dr. Suresh Rao');
      await card.click();
      await expect(page).toHaveURL(new RegExp(`/c/${c.id}/waiting$`));
      expect(w.errors, w.errors.join('\n')).toEqual([]);
    } finally {
      await apiCall(request, 'POST', '/api/demo/config', { data: { autoDoctor: true } }).catch(() => {});
    }
  });
});
