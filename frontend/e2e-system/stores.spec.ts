import { expect, test } from '../test/fixtures';
import { signUp } from '../test/system-account';

// Store profiles (#53) against the real API and the seeded sample shops.
test('Store profiles: a shop from Nearby stock shows its new arrivals; following sticks (AC-22, AC-23)', async ({ page }, testInfo) => {
  await signUp(page, `follow-${testInfo.project.name}`);
  await page.goto('/albums/1/stores');
  await page.getByRole('link', { name: 'Spin Cycle Records' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Spin Cycle Records' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Rumours/ })).toBeVisible();   // seeded three hours ago: new
  const followed = page.waitForResponse((r) => /\/api\/me\/follows\/\d+$/.test(r.url()) && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Follow' }).click();
  await expect(page.getByRole('button', { name: 'Following' })).toBeVisible();
  await followed;  // the button changes at once; wait for the save before reloading
  await page.reload();
  await expect(page.getByRole('button', { name: 'Following' })).toHaveAttribute('aria-pressed', 'true');
  const unfollowed = page.waitForResponse((r) => /\/api\/me\/follows\/\d+$/.test(r.url()) && r.request().method() === 'DELETE');
  await page.getByRole('button', { name: 'Following' }).click();
  await unfollowed;
  await page.reload();
  await expect(page.getByRole('button', { name: 'Follow' })).toHaveAttribute('aria-pressed', 'false');
});
