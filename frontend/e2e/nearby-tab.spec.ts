import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../test/fixtures';
import { fakeApi } from '../test/fake-api';

// The Nearby tab (#258), at 390 and 1440 px (the two projects), light and dark.
for (const theme of ['light', 'dark'] as const) {
  test(`AC-46 a first visit shows shops near you; AC-45 then the last album opened (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page, { signedIn: false });
    const tab = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Nearby' });
    await page.goto('/search');
    await tab.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Record shops near you' })).toBeVisible();
    await expect(tab).toHaveAttribute('aria-current', 'page');
    const shop = page.getByRole('link', { name: /Side B Listening Room/ });
    await expect(shop).toBeVisible();
    for (const control of [shop, page.getByRole('searchbox', { name: 'Find a record near you' }), page.getByRole('main').getByRole('button', { name: 'Search' })]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.goto('/albums/1');
    await expect(page.getByRole('heading', { level: 1, name: 'Rumours' })).toBeVisible();
    await page.goto('/search');
    await tab.click();
    await expect(page).toHaveURL(/\/albums\/1\/stores$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Rumours' })).toBeVisible();
    await expect(tab).toHaveAttribute('aria-current', 'page');
    await page.goBack();
    await expect(page).toHaveURL(/\/search$/);
  });
}
