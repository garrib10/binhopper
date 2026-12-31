import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../test/fixtures';
import { resize } from '../test/viewport';

const STORES = [
  { listing_id: 1, store_id: 1, store_name: 'Spin Cycle Records', area: 'Chelsea', distance_mi: 3.2,
    lat: 40.75, lng: -74, phone: '+1 212 555 0101', pressing_id: 1, pressing_note: '180g reissue', price: 26, condition: 'New', quantity: 2,
    freshness: 'current', last_updated_at: null, source: 'discogs', discogs_url: 'https://www.discogs.com/sell/item/123' },
  { listing_id: 2, store_id: 2, store_name: 'Second Pressing', area: 'Williamsburg', distance_mi: 8.7,
    lat: 40.8, lng: -74, phone: null, pressing_id: 2, pressing_note: 'Original press', price: 18, condition: 'VG+', quantity: 1,
    freshness: 'verified', last_updated_at: null },
  { listing_id: 3, store_id: 3, store_name: 'Dead Wax Exchange', area: 'White Plains', distance_mi: 44,
    lat: 41.3, lng: -74, phone: null,
    pressing_id: 2, pressing_note: 'Original press', price: 22, condition: 'NM', quantity: 1,
    freshness: 'current', last_updated_at: null },
];

/** Fake API: returns only the stores within the requested radius. */
async function mockStockApi(page: Page) {
  await page.route('**/api/albums/*/stock?*', async (route) => {
    const url = new URL(route.request().url());
    const radius = Number(url.searchParams.get('radius'));
    const stores = STORES.filter((s) => s.distance_mi <= radius);
    await route.fulfill({
      json: { album_id: 1, center_lat: 40.74, center_lng: -74, zip: url.searchParams.get('zip'), radius_mi: radius, stores,
              nearest_outside_mi: stores.length ? null : 3.2 },
    });
  });
}

test.beforeEach(async ({ page }) => {
  await mockStockApi(page);
  await page.route('**/api/albums/*/online', route => route.fulfill({ json: { album_id: 1, album_title: 'Rumours', artist_name: 'Fleetwood Mac', sellers: [{ name: 'Discogs marketplace', url: 'https://www.discogs.com/sell/list?q=Fleetwood+Mac+Rumours+vinyl' }] } }));
  await page.goto('/albums/1/stores');
});

test('shows nearby stores and updates when the radius changes', async ({ page }) => {
  await expect(page.getByRole('heading', { name: '2 stores have it' })).toBeVisible();

  await page.getByRole('button', { name: '50 mi' }).click();
  await expect(page.getByRole('heading', { name: '3 stores have it' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dead Wax Exchange' })).toBeVisible();
});

test('empty radius offers the one that reaches the nearest copy', async ({ page }) => {  // AC-03
  await page.route('**/api/albums/*/stock?*', (route) => {
    const radius = Number(new URL(route.request().url()).searchParams.get('radius'));
    return route.fulfill({ json: { album_id: 1, zip: '10011', radius_mi: radius, stores: radius === 100 ? STORES : [],
      nearest_outside_mi: radius === 100 ? null : 75.9, nearest_outside_radius_mi: radius === 100 ? null : 100 } });
  });
  await page.getByRole('button', { name: '10 mi' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing within 10 mi' })).toBeVisible();
  await expect(page.getByText('Nearest copy is 75.9 mi away.')).toBeVisible();
  const wider = page.getByRole('button', { name: 'Try 100 mi' });
  expect((await wider.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await wider.click();
  await expect(page.getByRole('heading', { name: /stores have it/ })).toBeVisible();
});

test('has no automatically detectable accessibility problems', async ({ page }) => {
  await expect(page.getByRole('heading', { name: '2 stores have it' })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

for (const theme of ['Light', 'Dark']) {
  test(`server error offers Try again and passes axe in ${theme.toLowerCase()} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme === 'Dark' ? 'dark' : 'light' });  // "Match system", the default
    await page.route('**/api/albums/*/stock?*', (route) => route.fulfill({ status: 503, body: '' }));
    await page.getByRole('button', { name: '10 mi' }).click();
    await expect(page.getByRole('alert')).toHaveText("Can't reach Binhopper right now.");

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);

    await mockStockApi(page);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: '2 stores have it' })).toBeVisible();
  });
}

test('AC-01 map pins and list refresh together without geolocation', async ({ page }) => {
  await expect(page.locator('.shop-marker')).toHaveCount(2);
  await page.getByRole('button', { name: '50 mi' }).click();
  await expect(page.locator('.shop-marker')).toHaveCount(3);
  await expect(page.getByRole('link', { name: 'Directions to Spin Cycle Records' })).toHaveAttribute('href', /destination=40.75,-74/);
  await expect(page.getByRole('link', { name: 'Call shop' })).toHaveAttribute('href', 'tel:+12125550101');
  await page.getByTitle('1. Spin Cycle Records', { exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Spin Cycle Records' })).toBeVisible();
});

for (const theme of ['Light', 'Dark']) {
  test(`AC-03 AC-05 map, stale call and online fallback in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme === 'Dark' ? 'dark' : 'light' });  // "Match system", the default
    await page.route('**/api/albums/*/stock?*', route => route.fulfill({ json: {
      album_id: 1, zip: '10011', center_lat: 40.74, center_lng: -74, radius_mi: 10,
      stores: [{ ...STORES[0], source: 'manual', discogs_url: null, freshness: 'out_of_date' }], nearest_outside_mi: null,
    } }));
    await page.getByRole('button', { name: '10 mi' }).click();
    await expect(page.getByRole('link', { name: 'Call to confirm' })).toHaveAttribute('href', 'tel:+12125550101');
    await page.screenshot({ path: test.info().outputPath(`nearby-stale-${theme}.png`), fullPage: true });
    await page.route('**/api/albums/*/stock?*', route => route.fulfill({ json: {
      album_id: 1, zip: '10011', center_lat: 40.74, center_lng: -74, radius_mi: 25,
      stores: [], nearest_outside_mi: 38, nearest_outside_radius_mi: 50,
    } }));
    await page.getByRole('button', { name: '25 mi' }).click();
    await expect(page.getByRole('link', { name: 'See online sellers instead' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Discogs marketplace' })).toHaveAttribute('href', /Rumours/);
    await expect(page.getByRole('link', { name: /alert/i })).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath(`nearby-empty-${theme}.png`), fullPage: true });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}


test('AC-05 Discogs stock has a followed individual-listing attribution', async ({ page }) => {
  const link = page.getByRole('link', { name: 'Data provided by Discogs.' });
  await expect(link).toHaveAttribute('href', 'https://www.discogs.com/sell/item/123');
  await expect(link).not.toHaveAttribute('rel', /nofollow/);
});

for (const theme of ['Light', 'Dark']) {
  test(`AC-05 attribution is visible in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme === 'Dark' ? 'dark' : 'light' });  // "Match system", the default
    await expect(page.getByRole('link', { name: 'Data provided by Discogs.' })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`inventory-${theme}.png`), fullPage: true });
  });
}

for (const theme of ['light', 'dark'] as const) {
  // The grey call-to-check card had muted text and a link under 4.5:1 in light mode (sign-off #243).
  test(`AC-17 the call-to-check card passes axe, contrast included (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.route('**/api/albums/*/stock?*', (route) => route.fulfill({ json: {
      album_id: 1, center_lat: 40.74, center_lng: -74, zip: '10011', radius_mi: 25, stores: STORES.slice(0, 2),
      nearest_outside_mi: null,
      other_shops: [{ store_id: 9, name: 'Side B Listening Room', area: 'Hoboken, NJ', distance_mi: 1.5,
        phone: '(201) 555-0142', lat: 40.744, lng: -74.0324 }] } }));
    await page.reload();
    const others = page.getByRole('list', { name: 'Other record shops nearby' });
    await expect(others.getByRole('heading', { level: 3 })).toHaveText(['Side B Listening Room']);
    const results = await new AxeBuilder({ page }).include('.store-card--no-inventory').analyze();
    expect(results.violations).toEqual([]);
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`AC-17 shops without online inventory sit below the stock list (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.route('**/api/albums/*/stock?*', (route) => route.fulfill({ json: {
      album_id: 1, center_lat: 40.74, center_lng: -74, zip: '10011', radius_mi: 25, stores: STORES.slice(0, 2),
      nearest_outside_mi: null,
      other_shops: [{ store_id: 9, name: 'Side B Listening Room', area: 'Hoboken, NJ', distance_mi: 1.5,
        phone: '(201) 555-0142', lat: 40.744, lng: -74.0324 }] } }));
    await page.reload();
    await expect(page.getByRole('heading', { name: '2 stores have it' })).toBeVisible();
    const others = page.getByRole('list', { name: 'Other record shops nearby' });
    await expect(others.getByRole('heading', { level: 3 })).toHaveText(['Side B Listening Room']);
    await expect(page.getByText('No online inventory. Call to check.')).toBeVisible();
    await expect(others.getByRole('link', { name: 'Call to check' })).toHaveAttribute('href', 'tel:2015550142');
    await expect(others).not.toContainText('$');
    await expect(page.locator('.shop-marker')).toHaveCount(2); // not on the map
    for (const link of await others.getByRole('link').all()) {
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    }
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

// Phones from a 344 px fold cover to a 412 px Pixel: the ZIP box and the radius buttons share one row.
for (const width of [344, 360, 375, 393, 412]) {
  test(`ZIP and radius sit on one row at ${width} px`, async ({ page }) => {
    await resize(page, { width, height: 800 });
    const zip = (await page.getByLabel('ZIP code').boundingBox())!;
    const radius = (await page.getByRole('group', { name: 'Search radius' }).boundingBox())!;
    expect(Math.abs((zip.y + zip.height / 2) - (radius.y + radius.height / 2))).toBeLessThan(12);
    expect(radius.x + radius.width).toBeLessThanOrEqual(width);
    for (const option of await page.getByRole('group', { name: 'Search radius' }).getByRole('button').all()) {
      const box = (await option.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(43.5);
      expect(await option.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);  // "100 mi" fits
    }
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`#259 the map credits Geoapify, OpenMapTiles and OpenStreetMap, readable in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const credit = page.locator('.stock-map .leaflet-control-attribution');
    for (const [name, href] of [['Geoapify', 'https://www.geoapify.com/'], ['© OpenMapTiles', 'https://openmaptiles.org/'],
      ['© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright']]) {
      await expect(credit.getByRole('link', { name })).toHaveAttribute('href', href);
      await expect(credit.getByRole('link', { name })).toBeVisible();
    }
    // The longer credit wraps on a phone: it must stay inside the map and leave most of it clear.
    const map = (await page.locator('.stock-map').boundingBox())!;
    const box = (await credit.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(map.x);
    expect(box.height).toBeLessThan(map.height / 4);
    expect((await new AxeBuilder({ page }).include('.stock-map').analyze()).violations).toEqual([]);
    await page.locator('.stock-map').screenshot({ path: test.info().outputPath(`credit-${theme}.png`) });
  });
}

test('#259 when tiles are refused, the pins, credit and shop list still work', async ({ page }) => {
  let refused = 0;
  await page.route('https://tiles.binhopper.test/**', (route) => { refused += 1; return route.fulfill({ status: 429, body: '' }); });
  await page.reload();
  await expect(page.locator('.shop-marker')).toHaveCount(2);
  await expect.poll(() => refused).toBeGreaterThan(0);
  await expect(page.getByRole('heading', { name: '2 stores have it' })).toBeVisible();
  await expect(page.locator('.leaflet-control-attribution')).toContainText('Geoapify');
});
