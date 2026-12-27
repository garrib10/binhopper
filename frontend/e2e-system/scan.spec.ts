import { expect, test } from '../test/fixtures';
import { signUp } from '../test/system-account';

// Barcode scan (#50) against the real API: the sample seed gives the Rumours reissue a made-up barcode.
test('AC-33 a typed barcode finds the seeded pressing and adds it to the collection', async ({ page }, testInfo) => {
  await signUp(page, `scan-${testInfo.project.name}`);
  await page.goto('/scan');
  await page.getByLabel(/barcode/i).fill('0 12345-67890 5');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByRole('article', { name: 'Rumours' })).toContainText('180g reissue');
  await page.getByRole('link', { name: 'Add to collection' }).click();
  await expect(page.getByRole('button', { name: /180g reissue/ })).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/scan');
  await page.getByLabel(/barcode/i).fill('000000000000');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByRole('heading', { name: 'No match for that barcode' })).toBeVisible();
});
