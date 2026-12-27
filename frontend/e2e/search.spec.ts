import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../test/fixtures';

const album = { id: 1, title: 'Rumours', artist: { id: 1, name: 'Fleetwood Mac' }, year: 1977,
  format: 'LP', cover_url: null, label: 'Warner Bros.', store_count: 3, lowest_price: 26,
  nearest_outside_mi: null, discogs_url: 'https://www.discogs.com/master/1' };
for (const theme of ['light', 'dark'] as const) {
  test(`AC-12 search debounce, empty recovery and accessibility in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const calls: string[] = [];
    await page.route('**/api/search?*', (route) => {
      calls.push(route.request().url());
      return route.fulfill({ json: { albums: new URL(route.request().url()).searchParams.get('q') === 'zzzz' ? [] : [album], artists: [] } });
    });
    await page.goto('/search');
    await page.getByLabel('Search records', { exact: true }).fill('R');
    await page.waitForTimeout(400);
    expect(calls).toEqual([]);
    await page.getByLabel('Search records', { exact: true }).fill('Ru');
    await expect(page.getByRole('link', { name: /Rumours.*Fleetwood/ })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByLabel('Search records', { exact: true }).fill('zzzz');
    await expect(page.getByRole('heading', { name: 'No records found' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Browse by genre' })).toHaveAttribute('href', '/genres');
  });
}

test('switching Albums / Artists / Genre / Year doesn’t move the page', async ({ page }) => {
  await page.route('**/api/**', (route) => route.fulfill({ status: 401, json: {} }));
  const spots: string[] = [];
  for (const path of ['/search', '/search?type=artists', '/genres', '/years']) {
    await page.goto(path);
    // Measure with the real fonts: the wider fallback font wraps the header and title differently.
    await page.evaluate(() => document.fonts.ready);
    const title = (await page.locator('h1').first().boundingBox())!;
    const tabs = (await page.getByRole('navigation', { name: 'Search by' }).boundingBox())!;
    spots.push(`title x=${Math.round(title.x)} y=${Math.round(title.y)}; tabs x=${Math.round(tabs.x)} y=${Math.round(tabs.y)} w=${Math.round(tabs.width)}`);
  }
  expect(new Set(spots).size, spots.join('\n')).toBe(1);
  await expect(page.getByRole('link', { name: 'Search', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('#180: on desktop the title sits over the results, level with the tabs; filters stay one row on phones', async ({ page }, info) => {
  await page.route('**/api/**', (route) => route.fulfill({ status: 401, json: {} }));
  await page.goto('/search');
  await page.evaluate(() => document.fonts.ready);
  const title = (await page.locator('h1').first().boundingBox())!;
  const tabs = (await page.getByRole('navigation', { name: 'Search by' }).boundingBox())!;
  const results = (await page.getByRole('region', { name: 'Search results' }).boundingBox())!;
  if (info.project.name.startsWith('desktop')) {
    expect(Math.abs(title.y - tabs.y)).toBeLessThan(2);
    expect(Math.abs(title.x - results.x)).toBeLessThan(2);
  } else {
    expect(title.y).toBeLessThan(tabs.y);
    const chips = await page.locator('.search-filters label').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    expect(new Set(chips).size).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test('Search rules 1, 2 and 5: genres and styles from the search box and the picker', async ({ page }) => {
  await page.route('**/api/**', (route) => route.fulfill({ status: 401, json: {} }));
  await page.route('**/api/genres', (route) => route.fulfill({ json: { genres: [
    { name: 'Rock', albums: 9, styles: ['Shoegaze', 'Pop Rock'] }, { name: 'Brass & Military', albums: 1, styles: [] }] } }));
  await page.route('**/api/search?*', (route) => route.fulfill({ json: { albums: [album], artists: [], genres: [{ name: 'Shoegaze', genre: 'Rock' }] } }));
  await page.route('**/api/browse?*', (route) => route.fulfill({ json: { albums: [album], artists: [] } }));
  await page.goto('/search');
  await page.getByLabel('Search records', { exact: true }).fill('shoegaze');
  await page.getByRole('link', { name: 'Browse Shoegaze →' }).click();
  await expect(page.getByRole('heading', { name: 'Shoegaze', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Change genres' }).click();
  await expect(page.getByRole('button', { name: 'Remove Shoegaze' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Brass & Military' })).toBeVisible();
  await page.getByLabel('Add a genre or style').fill('pop');
  await page.getByRole('button', { name: 'Add Pop Rock' }).click();
  await expect(page.getByRole('button', { name: 'Remove Pop Rock' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Show Shoegaze + Pop Rock' })).toBeVisible();
  for (const target of await page.getByRole('main').getByRole('button').all()) {
    expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('Search rule 2: Albums · Artists · Genre · Year fit a 344 px phone', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 800 });
  await page.route('**/api/**', (route) => route.fulfill({ status: 401, json: {} }));
  await page.goto('/years');
  const tabs = page.getByRole('navigation', { name: 'Search by' });
  await expect(tabs.getByRole('link')).toHaveText(['Albums', 'Artists', 'Genre', 'Year']);
  expect(await tabs.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  for (const link of await tabs.getByRole('link').all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
