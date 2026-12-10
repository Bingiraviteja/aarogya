// Opens every route listed on /__screens (with real fixture data) and checks it renders without crashing.
import { test, expect } from '@playwright/test';
import { watchErrors } from './helpers.js';

test('every route renders without a crash', async ({ page }) => {
  test.setTimeout(240_000);
  const w = watchErrors(page);
  await page.goto('/__screens');
  await expect(page.getByTestId('screen-index')).toBeVisible();
  const links = await page.locator('[data-testid^="screen-link-"]').evaluateAll((as) => as.map((a) => ({ href: a.getAttribute('href'), path: a.dataset.path, name: a.dataset.testid })));
  expect(links.length).toBeGreaterThanOrEqual(65);
  const failures = [];
  for (const l of links) {
    if (l.path.startsWith('/doctor/room')) {
      // Room screens belong to Dr. Anitha.
      await page.goto('/__screens');
      await expect(page.getByTestId('screen-index')).toBeVisible();
      await page.getByRole('button', { name: /switch to Dr. Anitha/ }).click();
    }
    await page.goto(l.href);
    await page.waitForTimeout(250);
    const crashed = await page.getByText('This screen hit a problem').count();
    if (crashed) failures.push(`${l.path}: ${await page.locator('[role=alert]').innerText()}`);
    if (l.path.startsWith('/doctor/room')) {
      await page.goto('/__screens'); // reloading the index signs Dr. Suresh back in
      await expect(page.getByTestId('screen-index')).toBeVisible();
    }
  }
  expect(failures, failures.join('\n')).toEqual([]);
  expect(w.errors, w.errors.join('\n')).toEqual([]);
});
