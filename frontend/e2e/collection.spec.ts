import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../test/fixtures';
import { resize } from '../test/viewport';

const account = { id: 1, username: 'collector-1', email: 'collector@example.com', email_verified: true, sign_in_methods: ['password'] };
const album = { id: 1, title: 'Rumours', artist: { id: 1, name: 'Fleetwood Mac' }, year: 1977, cover_url: null, label: 'Warner Bros.',
  store_count: 4, lowest_price: 18, nearest_outside_mi: null, discogs_url: 'https://www.discogs.com/master/1', genres: ['Rock'],
  tracklist: [], release_type: 'master', pressings: [
    { id: 11, label: 'Warner Bros.', format: 'LP', variant_note: 'Original press', exclusive_kind: null, exclusive_to: null },
    { id: 12, label: 'Warner Bros.', format: 'LP', variant_note: '180g reissue', exclusive_kind: null, exclusive_to: null }] };

/** A signed-in fake collection API that enforces the duplicate rule like the real one. */
async function fakeApi(page: Page) {
  const copies: { id: number; pressing_id: number; media_grade: string | null; sleeve_grade: string | null }[] = [];
  const view = (c: (typeof copies)[number]) => ({ ...c, album: { ...album, artist: album.artist },
    pressing: { id: c.pressing_id, note: c.pressing_id === 11 ? 'Original press' : '180g reissue', label: 'Warner Bros.', format: 'LP' },
    copy_number: copies.filter((o) => o.pressing_id === c.pressing_id && o.id <= c.id).length,
    price_paid: null, bought_at: null, notes: null, added_at: '2026-10-28T12:00:00',
    pressings: album.pressings.map((p) => ({ id: p.id, note: p.variant_note, detail: 'Warner Bros. · LP' })) });
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: account }));
  await page.route('**/api/me/wishlist/albums', (route) => route.fulfill({ json: { album_ids: [] } }));
  await page.route('**/api/albums/1?*', (route) => route.fulfill({ json: album }));
  await page.route('**/api/albums/1', (route) => route.fulfill({ json: album }));
  await page.route('**/api/search?*', (route) => route.fulfill({ json: { albums: [{ ...album, format: 'LP', store_count: 0 }], artists: [], genres: [] } }));
  await page.route('**/api/me/collection**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/me/collection/owned') return route.fulfill({ json: { copies: {} } });
    if (request.method() === 'POST') {
      const body = request.postDataJSON();
      const owned = copies.filter((c) => c.pressing_id === body.pressing_id).length;
      if (owned && !body.another_copy) return route.fulfill({ status: 409, json: { detail: { message: 'You already own this pressing', copies: owned } } });
      const copy = { id: copies.length + 1, pressing_id: body.pressing_id, media_grade: body.media_grade, sleeve_grade: body.sleeve_grade };
      copies.push(copy);
      return route.fulfill({ status: 201, json: view(copy) });
    }
    const id = Number(path.split('/').pop());
    if (id) return route.fulfill({ json: view(copies.find((c) => c.id === id)!) });
    return route.fulfill({ json: { items: copies.map(view).reverse(),
      stats: { records: copies.length, artists: copies.length ? 1 : 0, duplicates: Math.max(0, copies.length - 1), wishlist: 0 } } });
  });
}

async function addOriginalPress(page: Page) {
  await page.goto('/albums/1');
  await page.getByRole('link', { name: 'Add to collection' }).click();
  await page.getByRole('button', { name: /Original press/ }).click();
  await page.getByRole('group', { name: 'Media condition (the vinyl)' }).getByRole('button', { name: /^VG\+/ }).click();
  await page.getByRole('button', { name: 'Add to collection' }).click();
}

for (const theme of ['light', 'dark'] as const) {
  test(`AC-09 an owned pressing warns and "Add as 2nd copy" creates copy 2 (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await addOriginalPress(page);
    await expect(page).toHaveURL(/\/albums\/1$/);  // back on the album (Collection rule 1, #180 B2)
    await expect(page.getByText(/^Added Rumours to your collection/)).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await addOriginalPress(page);
    await expect(page.getByRole('alert')).toContainText('You already own this pressing');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'Add as 2nd copy' }).click();
    await expect(page.getByText(/^Added Rumours to your collection/)).toBeVisible();

    await page.goto('/collection');
    await expect(page.getByRole('link', { name: /Rumours.*copy 2/ })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'List' }).click();
    // Collection rule 4: a table on computers, one row per record on phones.
    if (page.viewportSize()!.width >= 600) await expect(page.getByRole('columnheader', { name: 'Media / Sleeve' })).toBeVisible();
    else await expect(page.getByRole('link', { name: /Rumours.*copy 2.*Added Oct 28, 2026/ })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test('Collection rule 4: nothing in the list is cut off, and a phone row opens the copy wherever you tap it', async ({ page }) => {
  await fakeApi(page);
  await addOriginalPress(page);
  await expect(page.getByText(/^Added Rumours to your collection/)).toBeVisible();
  const phone = page.viewportSize()!.width < 600;
  for (const width of phone ? [320, 390, 599, 600] : [600, 900, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/collection?view=list');
    const list = page.locator(width < 600 ? '.collection-list' : '.collection-table');
    await expect(list).toBeVisible();
    const box = (await list.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await list.evaluate((el) => el.parentElement!.scrollWidth - el.parentElement!.clientWidth)).toBeLessThanOrEqual(0);
  }
  if (!phone) return;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText('Added Oct 28, 2026').click();  // not the title
  await expect(page).toHaveURL(/\/collection\/1$/);
});

test('grade chips and pressing choices meet the 44 px touch target', async ({ page }) => {
  await fakeApi(page);
  await page.goto('/collection/add/1');
  for (const control of await page.getByRole('group', { name: 'Sleeve condition' }).getByRole('button').all()) {
    const box = (await control.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(43.5);
  }
});

test('Collection rule 1 (#187): Add a record → Which record? → pick → form; the pencil changes the record', async ({ page }) => {
  await fakeApi(page);
  await page.goto('/collection');
  await page.getByRole('main').getByRole('link', { name: 'Add a record' }).click();
  await expect(page).toHaveURL(/\/collection\/add(\?|$)/);
  const field = page.getByLabel('Which record?');
  await expect(field).toBeFocused();
  await field.fill('Rumours');
  await page.getByRole('link', { name: /Rumours.*Fleetwood Mac/ }).click();
  await expect(page.getByRole('heading', { name: 'Add to collection' })).toBeVisible();
  await expect(page.getByText('Rumours · Fleetwood Mac')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Which pressing?' })).toBeVisible();
  const pencil = page.getByRole('link', { name: 'Change record (now Rumours)' });
  const box = (await pencil.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(43.5);
  await pencil.click();
  await expect(page.getByLabel('Which record?')).toHaveValue('Rumours');
  await expect(page.getByRole('link', { name: /Rumours.*Fleetwood Mac/ })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test.describe('UI audit picks (#180)', () => {
  test('Q10: on phones "Add a record" is a round + by the title and Import is a banner; wider, both are header buttons', async ({ page }, testInfo) => {
    await fakeApi(page);
    await page.goto('/collection');
    const title = (await page.getByRole('heading', { level: 1, name: 'Collection' }).boundingBox())!;
    const add = (await page.getByRole('main').getByRole('link', { name: 'Add a record' }).boundingBox())!;
    const header = page.getByRole('navigation', { name: 'Collection actions' }).getByRole('link', { name: 'Import from Discogs' });
    const banner = page.locator('.import-banner');
    if (testInfo.project.name.startsWith('mobile')) {
      expect([Math.round(add.width), Math.round(add.height)]).toEqual([44, 44]);
      expect(add.y).toBeLessThan(title.y + title.height);           // same row as the title
      await expect(header).toBeHidden();
      await expect(banner).toBeVisible();
      await resize(page, { width: 344, height: 800 });
      expect((await page.getByRole('main').getByRole('link', { name: 'Add a record' }).boundingBox())!.y).toBeLessThan(title.y + title.height);
    } else {
      await expect(header).toBeVisible();
      await expect(banner).toBeHidden();
    }
  });

  test('Q11 + Q12: grades sit in one row of 7 (4 + 3 at 344 px), 44 px each, and nothing runs off the page', async ({ page }) => {
    await fakeApi(page);
    await page.goto('/collection/add/1');
    await expect(page.getByRole('group', { name: 'Media condition (the vinyl)' }).getByRole('button').first()).toBeVisible();
    const rows = async () => {
      const boxes = await page.getByRole('group', { name: 'Media condition (the vinyl)' }).getByRole('button').evaluateAll((els) =>
        els.map((e) => e.getBoundingClientRect()).map((r) => ({ top: Math.round(r.top), w: r.width, h: r.height })));
      expect(boxes.every((b) => b.w >= 43.5 && b.h >= 43.5)).toBe(true);
      return [...new Set(boxes.map((b) => b.top))].length;
    };
    expect(await rows()).toBe(1);
    await resize(page, { width: 344, height: 800 });
    expect(await rows()).toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(344);
  });


  test('B2: Add a record from Collection comes back to Collection with the new record marked', async ({ page }) => {
    await fakeApi(page);
    await page.goto('/collection/add/1?from=collection&record=Rumours');
    await page.getByRole('button', { name: /Original press/ }).click();
    await page.getByRole('button', { name: 'Add to collection' }).click();
    await expect(page).toHaveURL(/\/collection$/);
    await expect(page.getByText(/^Added Rumours to your collection/)).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });

  for (const grade of ['graded', 'no condition yet']) {
    test(`#238: "Just added" sits clear of the grade on the cover (${grade})`, async ({ page }) => {
      await fakeApi(page);
      await page.goto('/collection/add/1?from=collection&record=Rumours');
      await page.getByRole('button', { name: /Original press/ }).click();
      if (grade === 'graded') {
        await page.getByRole('button', { name: /^NM/ }).first().click();
        await page.getByRole('button', { name: /^VG\+/ }).last().click();
      }
      await page.getByRole('button', { name: 'Add to collection' }).click();
      const added = page.locator('.collection-tile__new');
      await expect(added).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const [a, g] = [(await added.boundingBox())!, (await page.locator('.collection-tile__grade').boundingBox())!];
      expect(a.y >= g.y + g.height || a.x >= g.x + g.width + 4).toBe(true);
    });
  }
});
