import { expect, test } from '../test/fixtures';
import { signUp } from '../test/system-account';

// The crate-digging route against the real API and the seeded sample shops (#56).
test('AC-52 AC-55 a wishlist becomes a route, and an empty one says so', async ({ page }, testInfo) => {
  await signUp(page, `route-${testInfo.project.name}`);
  await page.goto('/wishlist/route');
  await expect(page.getByRole('heading', { name: 'Your wishlist is empty' })).toBeVisible();

  await page.goto('/albums/1');
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/me/wishlist') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Add to wishlist' }).click();
  await saved;
  await page.goto('/wishlist');
  await page.getByRole('link', { name: 'Plan a route' }).click();
  // One record: one shop is enough, the nearest with an up-to-date copy.
  await expect(page.locator('.route-summary')).toHaveText(/^1 shop · [\d.]+ mi · 1 of your 1 wishlist record$/);
  await expect(page.locator('.route-stop')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Rumours', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Start in Maps' })).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/dir\/\?.*destination=/);

  await page.getByLabel('Start ZIP').fill('99999');
  await page.getByLabel('Start ZIP').press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Start in Maps' })).toHaveCount(0);
});
