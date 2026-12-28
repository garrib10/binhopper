import { expect, test, type Page } from '../test/fixtures';
import { fakeApi, route } from '../test/fake-api';

// Crate-digging route (SPEC.md › Crate-digging route; #56).
const routeApi = '**/api/me/wishlist/route?*';
const summary = (page: Page) => page.locator('.route-summary');
const pins = (page: Page) => page.locator('.route-map .shop-marker');

test.beforeEach(async ({ page }) => { await fakeApi(page); });

test('AC-52 AC-53 from the wishlist to a route, its map, a shop and back', async ({ page }) => {
  await page.goto('/wishlist');
  await page.getByRole('link', { name: 'Plan a route' }).click();
  await expect(summary(page)).toHaveText('2 shops · 8.7 mi · 3 of your 6 wishlist records');
  await expect(pins(page)).toHaveText(['1', '2']);
  await expect(page.locator('.route-map path.route-line')).toHaveCount(1);
  await expect(page.getByText('Blonde is at Groove Merchant, 14.2 mi from your start.')).toBeVisible();
  await page.getByRole('button', { name: 'Most wishlist finds' }).click();
  await expect(summary(page)).toHaveText(/^3 shops · 21.7 mi/);
  await expect(pins(page)).toHaveText(['1', '2', '3']);
  // Every pin is inside the map, not cut off at its edge.
  const map = (await page.locator('.route-map .stock-map').boundingBox())!;
  for (const pin of await pins(page).all()) {
    const box = (await pin.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(map.x); expect(box.x + box.width).toBeLessThanOrEqual(map.x + map.width);
    expect(box.y).toBeGreaterThanOrEqual(map.y); expect(box.y + box.height).toBeLessThanOrEqual(map.y + map.height);
  }
  await page.getByRole('link', { name: 'Spin Cycle Records', exact: true }).click();
  await expect(page).toHaveURL(/\/stores\/1$/);
  await page.goBack();
  await expect(summary(page)).toHaveText(/^3 shops/);  // the choice is kept
  await page.goBack();
  await expect(page).toHaveURL(/\/wishlist$/);  // switching didn't add steps to Back
});

test('AC-53 nothing runs off the side of the page, even with long names', async ({ page }) => {
  const long = 'Supercalifragilisticexpialidocious'.repeat(3);
  await page.route(routeApi, (r) => r.fulfill({ json: { ...route, most: { ...route.most, left_out: [{ ...route.most.left_out[0], title: long }],
    stops: route.most.stops.map((s) => ({ ...s, name: `${s.name} ${long}`, finds: s.finds.map((f) => ({ ...f, title: long })) })) } } }));
  await page.goto('/wishlist/route?stops=most');
  await expect(summary(page)).toHaveText(/^3 shops/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('AC-55 nothing in range: widen the search and find it', async ({ page }) => {
  await page.route(routeApi, (r) => r.fulfill({ json: new URL(r.request().url()).searchParams.get('radius') === '50' ? { ...route, radius_mi: 50 }
    : { ...route, fewest: null, most: null, nearest: { title: 'Blue', store_name: 'Far Out', distance_mi: 38, radius_mi: 50 } } }));
  await page.goto('/wishlist/route');
  await expect(page.getByRole('heading', { name: 'Nothing to dig for within 25 mi' })).toBeVisible();
  await page.getByRole('button', { name: 'Search within 50 mi' }).click();
  await expect(summary(page)).toHaveText(/^2 shops/);
  await page.reload();
  await expect(page.getByRole('button', { name: '50 mi' })).toHaveAttribute('aria-pressed', 'true');  // remembered
});

test('AC-56 the server fails, then Try again works', async ({ page }) => {
  let down = true;
  await page.route(routeApi, (r) => down ? r.fulfill({ status: 500, body: 'oops' }) : r.fulfill({ json: route }));
  await page.goto('/wishlist/route');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Start in Maps' })).toHaveCount(0);
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(summary(page)).toHaveText(/^2 shops/);
});

test('AC-53 the route arrives without moving the page', async ({ page }) => {
  await page.route(routeApi, async (r) => { await new Promise((done) => setTimeout(done, 1_000)); await r.fulfill({ json: route }); });
  await page.goto('/wishlist/route');
  const placeholder = (await page.locator('.stock-map--placeholder').boundingBox())!;
  await expect(page.locator('.stock-map.leaflet-container')).toBeVisible();
  const map = (await page.locator('.stock-map').boundingBox())!;
  expect([map.x, map.y, map.width, map.height].map(Math.round)).toEqual([placeholder.x, placeholder.y, placeholder.width, placeholder.height].map(Math.round));
});

test('AC-56 signed out, it asks you to sign in first', async ({ page }) => {
  await page.route('**/api/auth/me', (r) => r.fulfill({ status: 401, json: { detail: 'Sign in to continue' } }));
  await page.goto('/wishlist/route');
  await expect(page).toHaveURL(/\/sign-in\?return_to=%2Fwishlist%2Froute/);
});
