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

test("AC-45 scanning a record and adding it leaves Nearby alone, until Find in stores is tapped", async ({ page }) => {  // #332
  await fakeApi(page);
  await page.route('**/api/barcode/012345678905', (r) => r.fulfill({ json: { code: '012345678905', discogs: null, matches: [
    { album: { id: 1, title: 'Rumours', year: 1977, artist: 'Fleetwood Mac', cover_url: null },
      pressing: { id: 12, note: '180g reissue', label: 'Warner Bros.', format: 'LP', catalog_no: null }, owned: [], on_wishlist: false }] } }));
  await page.route('**/api/me/collection', (r) => r.request().method() === 'POST'
    ? r.fulfill({ status: 201, json: { id: 7, album_on_wishlist: false, removed_from_wishlist: false } }) : r.fallback());
  const tab = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Nearby' });
  const shopsNearYou = page.getByRole('heading', { level: 1, name: 'Record shops near you' });
  const scan = async () => {
    await page.goto('/scan');
    await page.getByLabel(/barcode/i).fill('012345678905');
    await page.getByRole('button', { name: 'Look up' }).click();
    return page.getByRole('article', { name: 'Rumours' });
  };

  await (await scan()).getByRole('link', { name: 'Add to collection' }).click();
  await page.getByRole('button', { name: 'Add to collection' }).click();
  await expect(page).toHaveURL(/\/albums\/1$/);  // the app goes here by itself
  await expect(page.getByText('Added Rumours to your collection.')).toBeVisible();
  await page.reload();  // still not a choice
  await expect(page.getByRole('heading', { level: 1, name: 'Rumours' })).toBeVisible();
  await tab.click();
  await expect(shopsNearYou).toBeVisible();

  await (await scan()).getByRole('link', { name: 'Compare prices' }).click();
  await expect(page.getByText('Looking for')).toBeVisible();  // the album page has the same heading, so wait for this page
  await expect(page.getByRole('heading', { level: 1, name: 'Rumours' })).toBeVisible();
  await page.goto('/search');
  await tab.click();
  await expect(shopsNearYou).toBeVisible();

  await (await scan()).getByRole('link', { name: 'Rumours', exact: true }).click();
  await page.getByRole('link', { name: /Find in stores/ }).click();  // now they are looking for it
  await expect(page.getByText('Looking for')).toBeVisible();  // the album page has the same heading, so wait for this page
  await expect(page.getByRole('heading', { level: 1, name: 'Rumours' })).toBeVisible();
  await page.goto('/search');
  await tab.click();
  await expect(page).toHaveURL(/\/albums\/1\/stores$/);
});
