import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../test/fixtures';
import { fakeApi } from '../test/fake-api';

// Barcode scan (#50), at 390 and 1440 px (the two projects), light and dark. The camera path
// needs a real camera, so these use the typed barcode; the Vitest test covers the camera.
for (const theme of ['light', 'dark'] as const) {
  test(`AC-33 from Collection, a barcode finds the record you already own (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.goto('/collection');
    await page.getByRole('link', { name: 'Scan a barcode' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Scan a barcode' })).toBeVisible();
    await page.getByLabel(/barcode/i).fill('0 12345-67890 5');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page.getByText('Match found')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('You already own this pressing');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('link', { name: 'Add as 2nd copy' }).click();
    await expect(page).toHaveURL(/\/collection\/add\/1\?pressing=12$/);
    await expect(page.getByRole('button', { name: /180g reissue/ })).toHaveAttribute('aria-pressed', 'true');
  });

  test(`AC-34 no match points to text search (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.goto('/scan');
    await page.getByLabel(/barcode/i).fill('000000000000');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page.getByRole('heading', { name: 'No match for that barcode' })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('link', { name: 'Search by text' }).click();
    await expect(page).toHaveURL(/\/search$/);
  });
}
