import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { fakeApi } from '../test/fake-api';
import { expect, test } from '../test/fixtures';

const album = { id: 1, title: 'Rumours', artist: { id: 1, name: 'Fleetwood Mac' }, year: 1977,
  format: 'LP', cover_url: null, label: 'Warner Bros.', store_count: 3, lowest_price: 26,
  nearest_outside_mi: null, discogs_url: 'https://www.discogs.com/master/1' };
const catalog = { first_year: 1955, genres: [
  { name: 'Rock', albums: 9, styles: ['Shoegaze', 'Pop Rock'] }, { name: 'Brass & Military', albums: 1, styles: [] }] };

/** The fake API, plus the searches the page asked for. */
async function search(page: Page, answer: (q: URLSearchParams) => object = () => ({ albums: [album], artists: [] })) {
  const asked: URLSearchParams[] = [];
  await fakeApi(page);
  await page.route('**/api/genres', (route) => route.fulfill({ json: catalog }));
  await page.route('**/api/search?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    asked.push(params);
    return route.fulfill({ json: answer(params) });
  });
  return asked;
}
const words = (page: Page) => page.getByLabel('Search records', { exact: true });
const clean = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const theme of ['light', 'dark'] as const) {
  test(`AC-12 search debounce, empty recovery and accessibility in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const asked = await search(page, (q) => ({ albums: q.get('q') === 'zzzz' ? [] : [album], artists: [] }));
    await page.goto('/search');
    await expect(page.getByText('Popular and in stock near you')).toBeVisible();
    const before = asked.length;
    await words(page).fill('R');
    await page.waitForTimeout(400);
    expect(asked).toHaveLength(before);
    await words(page).fill('Ru');
    await expect(page.getByRole('heading', { level: 1, name: 'Results for “Ru”' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Rumours.*Fleetwood/ })).toBeVisible();
    await clean(page);
    await words(page).fill('zzzz');
    await expect(page.getByRole('heading', { name: 'No records found' })).toBeVisible();
    await page.getByRole('button', { name: 'Browse by genre' }).click();
    await expect(page.getByRole('group', { name: 'Genre' })).toBeVisible();
    await expect(page).toHaveURL(/\/search$/);
  });

  test(`AC-48, AC-49 search by words, add filters, hide them, take one off, clear them, go Back (${theme})`, async ({ page }, info) => {
    const phone = info.project.name.startsWith('mobile');
    await page.emulateMedia({ colorScheme: theme });
    const asked = await search(page, (q) => ({ albums: [album], artists: q.get('q') ? [{ id: 1, name: 'Fleetwood Mac', image_url: null }] : [] }));
    await page.goto('/search');
    const show = page.getByRole('button', { name: /^Show filters/ });
    await expect(show).toHaveAttribute('aria-expanded', 'false');
    await words(page).fill('love');
    await expect(page.getByText('1 artist, 1 album')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Genre' })).toHaveCount(0);  // still hidden

    await show.click();
    const filters = phone ? page.getByRole('dialog', { name: 'Filters' }) : page.getByRole('complementary', { name: 'Filters' });
    await filters.getByRole('button', { name: 'Rock', exact: true }).click();
    await filters.getByRole('button', { name: '1970s' }).click();
    await filters.getByLabel('Used condition').selectOption('VG+');
    await filters.getByLabel('Highest price').selectOption('30');
    await filters.getByLabel('In stock nearby').check();
    await expect(page).toHaveURL(/q=love&genre=Rock&year_from=1970&year_to=1979&in_stock_nearby=true&max_price=30&min_condition=VG%2B$/);
    for (const control of await filters.locator('button, select, label:has(input[type=checkbox])').all()) {
      expect((await control.boundingBox())!.height, await control.innerText()).toBeGreaterThanOrEqual(43.5);
    }
    await clean(page);

    if (phone) await filters.getByRole('button', { name: 'Show 1 album' }).click();
    else await page.getByRole('button', { name: 'Hide filters' }).click();
    await expect(filters).toHaveCount(0);
    await expect(show).toHaveText('Show filters (5)');
    await expect.poll(() => asked.at(-1)!.get('min_condition')).toBe('VG+');  // hidden, still on
    expect(await fits(page)).toBe(true);
    await clean(page);
    await page.getByRole('button', { name: 'Remove Rock' }).click();
    await expect(show).toHaveText('Show filters (4)');
    await expect(show).toBeFocused();
    await page.getByRole('button', { name: 'Clear all (4)' }).click();
    await expect(page).toHaveURL(/\/search\?q=love$/);
    await page.goBack();
    await expect(show).toHaveText('Show filters (4)');
    await page.reload();  // a shared link: same filters on, and hidden
    await expect(show).toHaveText('Show filters (4)');
  });
}

test('AC-48 showing and hiding filters never moves the title or the button, and the page is balanced', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('desktop'), 'phones open a sheet over the page');
  await search(page);
  const spots: string[] = [];
  const note = async () => {
    await page.evaluate(() => document.fonts.ready);
    const boxes = [page.locator('h1'), page.getByRole('button', { name: /^(Show|Hide) filters/ }), page.getByRole('main').getByRole('group', { name: 'Sort' })];
    const at = await Promise.all(boxes.map(async (b) => (await b.boundingBox())!));
    spots.push(`${at.map((b) => `${Math.round(b.x)},${Math.round(b.y)}`).join(' ')} ${Math.round(at[2].x + at[2].width)}`);
  };
  await page.goto('/search');
  await expect(page.getByRole('link', { name: /Rumours.*Fleetwood/ })).toBeVisible();
  await note();
  await page.getByRole('button', { name: 'Show filters' }).click();
  await expect(page.getByRole('complementary', { name: 'Filters' })).toBeVisible();
  await note();
  await page.getByRole('button', { name: 'Hide filters' }).click();
  await note();
  expect(new Set(spots).size, spots.join('\n')).toBe(1);
  // #246: the content fills the space beside the sidebar instead of leaning left.
  const main = (await page.getByRole('main').boundingBox())!;
  const title = (await page.locator('h1').boundingBox())!;
  const sort = (await page.getByRole('main').getByRole('group', { name: 'Sort' }).boundingBox())!;
  expect(Math.abs((title.x - main.x) - (main.x + main.width - sort.x - sort.width))).toBeLessThan(2);
});

test('AC-48 the phone sheet keeps focus inside, closes with Escape and gives focus back', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('mobile'), 'desktop has a panel, not a sheet');
  await search(page);
  await page.goto('/search');
  const show = page.getByRole('button', { name: 'Show filters' });
  await show.click();
  const sheet = page.getByRole('dialog', { name: 'Filters' });
  await expect(sheet).toBeVisible();
  expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  const done = (await sheet.getByRole('button', { name: /^Show \d+ album/ }).boundingBox())!;
  expect(done.y + done.height).toBeLessThanOrEqual(page.viewportSize()!.height);  // in reach without scrolling
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(show).toBeFocused();
  await show.click();
  await page.mouse.click(195, 20);  // the dimmed page above the sheet
  await expect(sheet).toHaveCount(0);
});

test('AC-50, Search rule 1: artists above albums; genres and styles from the search box and the filters', async ({ page }) => {
  const asked = await search(page, (q) => ({ albums: [album], artists: q.get('q') ? [{ id: 1, name: 'Fleetwood Mac', image_url: null }] : [],
    genres: q.get('q') ? [{ name: 'Shoegaze', genre: 'Rock' }] : [] }));
  await page.goto('/search?q=shoegaze');
  const artist = (await page.getByRole('link', { name: /Fleetwood Mac.*Artist page/ }).boundingBox())!;
  expect(artist.y).toBeLessThan((await page.getByRole('link', { name: /Rumours.*Fleetwood/ }).boundingBox())!.y);
  await page.getByRole('link', { name: 'Browse Shoegaze →' }).click();
  await expect(page.getByRole('heading', { name: 'Shoegaze', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Show filters (1)' }).click();
  await page.getByRole('button', { name: 'All genres and styles' }).click();
  await expect(page.getByRole('button', { name: 'Brass & Military' })).toBeVisible();
  await page.getByLabel('Add a genre or style').fill('pop');
  await page.getByRole('button', { name: 'Add Pop Rock' }).click();
  await expect.poll(() => asked.at(-1)!.getAll('genre')).toEqual(['Shoegaze', 'Pop Rock']);
  await clean(page);
});

test('AC-51 old Genre, Year, results and Artists links open the new page with the same picks, and Back works', async ({ page }) => {
  await search(page);
  await page.goto('/privacy');  // a page that needs no sign-in: WebKit skips the fake API after Back
  for (const [old, now, open] of [
    ['/genres', /\/search$/, true], ['/years?decade=1970', /\/search\?year_from=1970&year_to=1979$/, true],
    ['/browse?genre=Rock&decade=1970&year=1977', /\/search\?genre=Rock&year_from=1977&year_to=1977$/, false],
    ['/genres/Rock/years?style=Shoegaze&decade=1990', /\/search\?genre=Shoegaze&year_from=1990&year_to=1999$/, false],
    ['/search?q=fleet&type=artists', /\/search\?q=fleet$/, false],
  ] as const) {
    await page.goto(old);
    await expect(page, old).toHaveURL(now);
    await expect(page.getByRole('group', { name: 'Genre' }), old).toHaveCount(open ? 1 : 0);
    await page.goBack();
    await expect(page, `Back from ${old}`).toHaveURL(/\/privacy$/);
  }
});

test('Search fits a 344 px phone, filters open and closed', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 800 });
  await search(page);
  await page.goto('/search?genre=Rock&year_from=1970&year_to=1979&in_stock_nearby=true&min_condition=VG%2B');
  await expect(page.getByRole('link', { name: /Rumours.*Fleetwood/ })).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.getByRole('button', { name: 'Show filters (4)' }).click();
  const sheet = page.getByRole('dialog', { name: 'Filters' });
  await sheet.getByRole('button', { name: 'All genres and styles' }).click();
  expect(await sheet.evaluate((el) => [...el.querySelectorAll('*')].every((x) => x.getBoundingClientRect().right <= innerWidth + 0.5))).toBe(true);
});
