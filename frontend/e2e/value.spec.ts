import AxeBuilder from '@axe-core/playwright';
import { fakeApi } from '../test/fake-api';
import { expect, test } from '../test/fixtures';

// Estimated value and "you paid" (SPEC › Collection rule 5; #55).
const VALUE = '**/api/me/collection/5/value';
const card = 'section[aria-labelledby="copy-value-title"]';

test('AC-57, AC-59 from Collection to what a copy might sell for', async ({ page }) => {
  await fakeApi(page);
  await page.goto('/collection');
  await expect(page.getByText('You paid $26.00 for your record. Only you can see this.')).toBeVisible();
  await page.getByRole('link', { name: /Rumours/ }).first().click();
  await expect(page.locator(card)).toContainText('$32.50');
  await expect(page.locator(card)).toContainText('Suggested price for the 180g reissue in NM. You paid $26.00.');
  await expect(page.locator(card).getByRole('link', { name: 'Data provided by Discogs.' })).toHaveAttribute('href', 'https://www.discogs.com/release/12');
});

for (const theme of ['light', 'dark'] as const) {
  test(`AC-58 Discogs slow, then failing, then back: nothing moves and the rest of the page works (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    let healthy = false;
    await page.route(VALUE, async (route) => {
      if (healthy) return route.fallback();
      await held;
      return route.fulfill({ status: 500, json: {} });
    });
    await page.goto('/collection/5');
    await expect(page.locator(card)).toContainText('Checking Discogs…');
    const save = page.getByRole('button', { name: 'Save my copy' });
    await expect(save).toBeEnabled();
    const top = async () => Math.round((await page.locator('.copy-form').boundingBox())!.y);
    await page.evaluate(() => document.fonts.ready);
    const before = await top();
    release();
    await expect(page.locator(card)).toContainText("Couldn't get an estimate right now.");
    expect(await top()).toBe(before);
    expect((await new AxeBuilder({ page }).include(card).analyze()).violations).toEqual([]);
    healthy = true;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator(card)).toContainText('$32.50');
    expect(await top()).toBe(before);
    expect((await new AxeBuilder({ page }).include(card).analyze()).violations).toEqual([]);
  });
}

test('AC-58 a server without Discogs leaves the card out', async ({ page }) => {
  await fakeApi(page);
  let asked = 0;
  await page.route(VALUE, (route) => { asked += 1; return route.fallback(); });
  await page.route('**/api/me/collection/5', async (route) => route.fulfill({ json: { id: 5, album: { id: 1, title: 'Rumours', year: 1977, cover_url: null, artist: { id: 1, name: 'Fleetwood Mac' } },
    pressing: { id: 12, note: '180g reissue', label: null, format: 'LP' }, copy_number: 1, media_grade: 'NM', sleeve_grade: null, price_paid: null, bought_at: null, notes: null,
    added_at: '2026-10-22T12:00:00', estimates: false, pressings: [{ id: 12, note: '180g reissue', detail: 'LP' }] } }));
  await page.goto('/collection/5');
  await expect(page.getByRole('button', { name: 'Save my copy' })).toBeVisible();
  await expect(page.getByText('Estimated value')).toHaveCount(0);
  expect(asked).toBe(0);
});
