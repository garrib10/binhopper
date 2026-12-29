import { expect, test } from '../test/fixtures';
import { signUp } from '../test/system-account';

// Alerts and notifications (#51) against the real API and the seeded sample shops.
test('AC-25 an alert on a wishlist record lands in the inbox, and reading it clears the count', async ({ page }, testInfo) => {
  await signUp(page, `alert-${testInfo.project.name}`);
  await page.goto('/you/settings');
  await page.getByRole('textbox', { name: 'Home ZIP' }).fill('10011');
  await page.getByRole('button', { name: 'Save ZIP' }).click();
  await expect(page.getByText('Home ZIP saved')).toBeVisible();

  await page.goto('/albums/1');
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/me/wishlist') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Add to wishlist' }).click();
  await saved;
  await page.goto('/wishlist');
  await page.getByRole('link', { name: 'Alert me: Rumours' }).click();
  await page.getByRole('button', { name: 'Save alert' }).click();
  await expect(page.getByText('Alert on for Rumours.')).toBeVisible();

  await page.getByRole('link', { name: /^Inbox, \d+ new$/ }).click();
  await expect(page.getByRole('link', { name: /Rumours is in stock nearby/ }).first()).toBeVisible();
  const read = page.waitForResponse((r) => r.url().endsWith('/api/me/notifications/read') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Mark all read' }).click();
  await read;  // the count clears at once; wait for the save before reloading
  await page.reload();
  await expect(page.getByText('All caught up')).toBeVisible();
});
