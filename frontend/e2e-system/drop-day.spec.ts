import { expect, test } from '../test/fixtures';
import { signUp } from '../test/system-account';

// Record Store Day against the real API and scripts/seed_drop_day.py's made-up day (#57).
test('AC-60 to AC-63 a saved list survives a reload and shapes the route', async ({ page }, testInfo) => {
  await signUp(page, `rsd-${testInfo.project.name}`);
  await page.goto('/search');
  await page.getByRole('link', { name: 'Plan your day' }).click();
  await expect(page.locator('.drop-summary')).toHaveText(/ to go · 0 on your list · 3 shops near you$/);
  const saved = page.waitForResponse((r) => /\/api\/me\/drop-day\/picks\/\d+$/.test(r.url()));
  await page.getByRole('button', { name: 'Demos & Detours on my list' }).click();
  expect((await saved).status()).toBe(204);
  await page.reload();
  await expect(page.locator('.drop-summary')).toHaveText(/1 on your list/);
  await page.getByRole('button', { name: 'My list (1)' }).click();
  await expect(page.getByText('Expected at Spin Cycle Records')).toBeVisible();
  await page.goto('/record-store-day/route');
  await expect(page.locator('.route-stop')).toHaveCount(3);
  await expect(page.locator('.route-stop').first()).toContainText('Expects Demos & Detours');

  await page.goto('/record-store-day?show=list');
  const removed = page.waitForResponse((r) => r.request().method() === 'DELETE');
  await page.getByRole('button', { name: 'Remove Demos & Detours from my list' }).click();
  await removed;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Nothing on your list yet' })).toBeVisible();
});
