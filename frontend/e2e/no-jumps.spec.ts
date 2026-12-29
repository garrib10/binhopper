import { expect, test, type Page } from '../test/fixtures';
import { openYou } from '../test/account';
import { fakeApi } from '../test/fake-api';

// Owner's report on staging: Hold or buy, Report stock, a copy's page and Add to collection
// showed "Loading…" then jumped. Each page's data now arrives before you do (fetched on hover,
// focus or touch, in the background from Nearby, or handed over by the album page), so the page
// opens complete. Every check below runs with the API slowed down AFTER the early fetch, and
// looks the moment the page opens: no placeholder, no "Loading…", the real content already there.

async function slowFromNowOn(page: Page, pattern: RegExp) {
  await page.route(pattern, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    await route.fallback();
  });
}

async function opensComplete(page: Page, heading: RegExp | string) {
  expect(await page.locator('.page-placeholder, .list-placeholder').count()).toBe(0);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible({ timeout: 500 });
  expect(await page.getByText('Loading…', { exact: true }).count()).toBe(0);
}

test.beforeEach(async ({ page }) => { await fakeApi(page); });

test('Hold or buy opens complete from Nearby', async ({ page }) => {
  const early = page.waitForResponse(/\/api\/listings\/\d+$/);
  await page.goto('/albums/1/stores');
  await early;  // Nearby fetched the Hold or buy pages in the background
  await slowFromNowOn(page, /\/api\/listings\/\d+$/);
  await page.getByRole('link', { name: /^Hold or buy:/ }).first().click();
  await opensComplete(page, 'Rumours');
});

test('Report stock opens complete once you point at it', async ({ page }) => {
  await page.goto('/albums/1/stores');
  const link = page.getByRole('link', { name: /^(Report stock|I checked it):/ }).first();
  const early = page.waitForResponse(/\/api\/stock\/\d+$/);
  await link.hover();
  await early;
  await slowFromNowOn(page, /\/api\/stock\/\d+$/);
  await link.click();
  await opensComplete(page, "I'm at the shop");
});

test("a copy's page opens complete from Collection", async ({ page }) => {
  await page.goto('/collection');
  const tile = page.locator('.collection-tile').first();
  const early = page.waitForResponse(/\/api\/me\/collection\/\d+$/);
  await tile.hover();
  await early;
  await slowFromNowOn(page, /\/api\/me\/collection\/\d+$/);
  await tile.click();
  await opensComplete(page, 'Rumours');
});

test('Add to collection opens complete from the album page', async ({ page }) => {
  await page.goto('/albums/1');
  await expect(page.getByRole('heading', { level: 1, name: 'Rumours' })).toBeVisible();
  await slowFromNowOn(page, /\/api\/albums\/\d+(\?|$)/);
  await page.getByRole('link', { name: 'Add to collection' }).click();
  await opensComplete(page, 'Add to collection');
  await expect(page.getByText('Rumours · Fleetwood Mac')).toBeVisible({ timeout: 500 });
  await expect(page.getByRole('button', { name: /Original press/ })).toBeVisible({ timeout: 500 });
});

test("Nearby's first load holds the map's place, so nothing moves when it arrives", async ({ page }) => {
  await slowFromNowOn(page, /\/api\/albums\/\d+\/stock\?/);
  await page.goto('/albums/1/stores');
  const placeholder = (await page.locator('.stock-map--placeholder').boundingBox())!;
  await expect(page.locator('.stock-map').first()).not.toHaveClass(/placeholder/, { timeout: 5_000 });
  const map = (await page.locator('.stock-map').first().boundingBox())!;
  expect([Math.round(map.x), Math.round(map.y), Math.round(map.width), Math.round(map.height)])
    .toEqual([Math.round(placeholder.x), Math.round(placeholder.y), Math.round(placeholder.width), Math.round(placeholder.height)]);
});

test('coming back to Search shows its results at once', async ({ page }) => {
  await page.goto('/search?q=rumours');
  await page.getByRole('link', { name: /Rumours.*Fleetwood Mac/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rumours' })).toBeVisible();
  await slowFromNowOn(page, /\/api\/search\?/);
  await page.goBack();
  await opensComplete(page, 'Results for “rumours”');
  await expect(page.getByRole('link', { name: /Rumours.*Fleetwood Mac/ })).toBeVisible({ timeout: 500 });
  await expect(page.getByText('Searching records…')).toHaveCount(0);
});

// #300: the numbers load after the buttons show; the buttons must not move under someone's finger.
const EMPTY = { records: 0, artists: 0, duplicates: 0, wishlist: 0, paid_total: 0, paid_copies: 0 };
for (const theme of ['light', 'dark'] as const) for (const [name, stats, answer] of [
  ['with duplicates and prices', { records: 40, artists: 21, duplicates: 3, wishlist: 12, paid_total: 1312.5, paid_copies: 12 }, 200],
  ['with no prices', { ...EMPTY, records: 2, artists: 1 }, 200], ['when empty', EMPTY, 200], ["when it can't load", EMPTY, 500],
] as const) {
  test(`Collection's buttons stay put when a slow first load finishes, ${name} (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    let finish!: () => void;
    const slow = new Promise<void>((resolve) => { finish = resolve; });
    await page.route(/\/api\/me\/collection\?/, async (route) => { await slow; await route.fulfill({ status: answer, json: { items: [], stats } }); });
    await page.goto('/collection');
    const buttons = [page.getByRole('button', { name: 'Recently added' }), page.getByRole('button', { name: 'List', exact: true }),
      page.getByRole('link', { name: /^Import from Discogs/ }).filter({ visible: true })];
    await expect(page.getByText('Loading your collection…')).toBeAttached();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const places = async () => Promise.all(buttons.map(async (b) => Math.round((await b.boundingBox())!.y)));
    const before = await places();
    finish();
    await expect(answer === 500 ? page.getByRole('alert') : page.getByRole('heading', { name: 'No records yet' })).toBeVisible();
    expect(await places()).toEqual(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  });
}

test('You opens complete from the header', async ({ page }) => {
  const early = page.waitForResponse(/\/api\/me\/settings$/);
  await page.goto('/search');
  await early;  // signed in: the settings are fetched in the background
  await slowFromNowOn(page, /\/api\/me\/settings$/);
  await openYou(page);
  await opensComplete(page, 'You');
  await expect(page.getByRole('region', { name: 'Profile' })).toBeVisible({ timeout: 500 });
});

test('coming back to Nearby from Hold or buy shows its results at once', async ({ page }) => {
  await page.goto('/albums/1/stores');
  await expect(page.getByRole('heading', { name: /stores? ha(s|ve) it/ })).toBeVisible();
  await page.getByRole('link', { name: /^Hold or buy:/ }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rumours' })).toBeVisible();
  await slowFromNowOn(page, /\/api\/albums\/\d+\/stock\?/);
  await page.getByRole('link', { name: '← Nearby stock' }).click();
  expect(await page.locator('.list-placeholder, .stock-map--placeholder').count()).toBe(0);
  await expect(page.getByRole('heading', { name: /stores? ha(s|ve) it/ })).toBeVisible({ timeout: 500 });
});

// The owner saw a stray orange line at the edge of the search box and a rectangle inside the
// ZIP card: their own focus rings, clipped. The whole box shows focus now.
test('the search box and the ZIP card show focus as a whole', async ({ page }) => {
  await page.goto('/albums/1/stores');
  await page.getByLabel('Search records').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');  // keyboard focus, so :focus-visible applies
  const box = page.locator('.header-search');
  expect(await box.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none');
  expect(await page.getByLabel('Search records').evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');

  await page.getByLabel('ZIP code').focus();
  const card = page.locator('.zip-field');
  expect(await card.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');
  expect(await page.getByLabel('ZIP code').evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
});
