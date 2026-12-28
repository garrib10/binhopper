import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../test/fixtures';
import { dropDay, dropPlan, fakeApi } from '../test/fake-api';

// Record Store Day (SPEC › Record Store Day; #57), with made-up releases and shops.
const wide = (page: Page) => page.viewportSize()!.width >= 960;
const summary = (page: Page) => page.locator('.drop-summary');
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('AC-60 to AC-63 from Search to a list and a route for the day', async ({ page }) => {
  await fakeApi(page);
  await page.route('**/api/drop-day', (r) => r.fulfill({ json: { drop_day: dropDay() } }));
  let picks = [...dropPlan.picks];
  await page.route('**/api/drop-day/plan?*', (r) => r.fulfill({ json: { ...dropPlan, picks } }));
  await page.route('**/api/me/drop-day/picks/*', (r) => {
    const id = Number(r.request().url().split('/').pop());
    picks = r.request().method() === 'POST' ? [id, ...picks] : picks.filter((p) => p !== id);
    return r.fulfill({ status: 204 });
  });
  await page.goto('/search');
  await expect(page.getByRole('heading', { name: 'Record Store Day is in 12 days' })).toBeVisible();
  await page.getByRole('link', { name: 'Plan your day' }).click();
  await expect(summary(page)).toHaveText('12 days to go · 2 on your list · 3 shops near you');
  await page.getByLabel('Find a release').fill('porch');
  await expect(page.locator('.drop-release')).toHaveCount(1);
  const saved = page.waitForResponse((r) => r.url().endsWith('/picks/6'));
  await page.getByRole('button', { name: 'Add Porch Songs' }).click();
  await saved;
  await expect(summary(page)).toHaveText(/3 on your list/);
  await page.reload();
  await expect(summary(page)).toHaveText(/3 on your list/);
  if (!wide(page)) await page.getByRole('button', { name: 'Shops' }).click();
  await expect(page.locator('.drop-shop').first()).toContainText('Expects 2 of your picks');
  await page.getByRole('link', { name: 'Plan my drop-day route' }).click();
  await expect(page.locator('.route-stop')).toHaveCount(3);
  await expect(page.locator('.route-map .shop-marker')).toHaveCount(3);
  await expect(page.getByRole('link', { name: 'Start in Maps' })).toHaveAttribute('href', /google\.com\/maps\/dir/);
  await page.goBack();
  await expect(page.locator('.drop-shop').first()).toBeVisible();  // still on Shops
});

test('AC-60 no card and no page between drop days', async ({ page }) => {
  await fakeApi(page);
  await page.route('**/api/drop-day/plan?*', (r) => r.fulfill({ json: { ...dropPlan, drop_day: null, releases: [], shops: [], picks: [] } }));
  await page.goto('/search');
  await expect(page.getByRole('heading', { name: 'Popular in stock near you' }).or(page.locator('.search-count'))).toBeVisible();
  await expect(page.getByText(/Record Store Day/)).toHaveCount(0);
  await page.goto('/record-store-day');
  await expect(page.getByRole('heading', { name: 'No Record Store Day coming up' })).toBeVisible();
});

test('AC-60 on a return visit the card is there from the start, so Search does not move', async ({ page }) => {
  await fakeApi(page);
  await page.route('**/api/drop-day', (r) => r.fulfill({ json: { drop_day: dropDay() } }));
  await page.goto('/search');
  await expect(page.locator('.drop-card')).toBeVisible();
  await page.route('**/api/drop-day', () => {});  // never answers
  await page.reload();
  await expect(page.locator('.drop-card')).toBeVisible();
});

test('AC-62 signed out, adding goes to sign-in', async ({ page }) => {
  await fakeApi(page, { signedIn: false });
  await page.route('**/api/drop-day/plan?*', (r) => r.fulfill({ json: { ...dropPlan, picks: [] } }));
  await page.goto('/record-store-day');
  await page.getByRole('link', { name: 'Sign in to add Night Garden to your list' }).click();
  await expect(page).toHaveURL(/\/sign-in\?return_to=%2Frecord-store-day$/);
});

for (const theme of ['light', 'dark'] as const) {
  test(`AC-61 every state passes axe and fits the page, long names too (${theme})`, async ({ page }) => {
    test.setTimeout(120_000);  // 9 pages, each with an axe scan
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.route('**/api/drop-day', (r) => r.fulfill({ json: { drop_day: dropDay() } }));
    const long = 'Supercalifragilisticexpialidocious'.repeat(3);
    const states: [string, object, RegExp][] = [
      ['', dropPlan, /Night Garden/], ['?show=shops', dropPlan, /Spin Cycle/], ['?show=list', dropPlan, /Expected at/],
      ['', { ...dropPlan, releases: [], picks: [], drop_day: dropDay(38, 0) }, /isn't out yet/],
      ['?show=shops', { ...dropPlan, shops: [], nearest: { name: 'Far Out', distance_mi: 38, radius_mi: 50 } }, /The nearest we know of/],
      ['?show=list', { ...dropPlan, picks: [] }, /Nothing on your list yet/],
      ['?show=list', { ...dropPlan, releases: dropPlan.releases.map((r) => ({ ...r, title: long, artist: long })), shops: dropPlan.shops.map((s) => ({ ...s, name: long, doors: long })) }, /Supercali/],
      ['?show=shops', { ...dropPlan, shops: dropPlan.shops.map((s) => ({ ...s, name: long, doors: long })) }, /Supercali/]];
    let answer: object = dropPlan;
    await page.route('**/api/drop-day/plan?*', (r) => r.fulfill({ json: answer }));
    for (const [query, body, text] of states) {
      answer = body;
      await page.goto(`/record-store-day${query}`);
      await expect(page.getByText(text).first()).toBeVisible();
      expect(await sideways(page), `${query} ${text}`).toBeLessThanOrEqual(0);
      expect((await new AxeBuilder({ page }).analyze()).violations, `${query} ${text}`).toEqual([]);
    }
    await page.goto('/search');
    await expect(page.locator('.drop-card')).toBeVisible();
    expect((await new AxeBuilder({ page }).include('.drop-card').analyze()).violations).toEqual([]);
  });
}
