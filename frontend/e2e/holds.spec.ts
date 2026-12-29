import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../test/fixtures';
import { fakeApi, hold } from '../test/fake-api';

// Holds (#52), at 390 and 1440 px (the two projects), light and dark.
for (const theme of ['light', 'dark'] as const) {
  test(`AC-29 note a hold from the record page, then find it under Collection › Holds (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    let sent: unknown;
    await page.route('**/api/me/holds', (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      sent = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: hold(1, 'held', 28) });
    });
    await page.goto('/records/1');
    await page.getByRole('button', { name: 'I asked them to hold it' }).click();
    await page.getByRole('group', { name: /How long will Spin Cycle Records hold it/ }).getByRole('button', { name: '1 week' }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'Save hold' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Hold saved' })).toBeVisible();
    expect(sent).toEqual({ listing_id: 1, hours: 168 });
    const card = page.getByRole('article', { name: /Rumours · 180g reissue/ });
    await expect(card.getByText(/Held until .* · 1 day \d+ hr left/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.goto('/collection');
    await page.getByRole('link', { name: '1 hold waiting for pickup' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Holds' })).toBeVisible();
  });

  test(`AC-30 Extend a day counts down, says why it's refused, and goes away at the limit (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.route('**/api/me/holds', (route) => route.fulfill({ json: { waiting: [hold(1, 'held', 28, { extensions_left: 12 })], past: [] } }));
    let reply: object = { json: hold(1, 'held', 52, { extensions_left: 1 }) };
    await page.route('**/api/me/holds/1/extend', (route) => route.fulfill(reply));
    await page.goto('/holds');
    await page.getByRole('button', { name: 'Extend a day (12 left)' }).click();
    const extend = page.getByRole('button', { name: 'Extend a day (1 left)' });
    await expect(extend).toBeVisible();
    expect((await extend.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    reply = { status: 422, json: { detail: 'A hold can last up to two weeks from when you made it. Ask the shop if you need longer.' } };
    await extend.click();
    await expect(page.getByRole('alert')).toContainText('two weeks from when you made it');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    reply = { json: hold(1, 'held', 76, { extensions_left: 0 }) };
    await extend.click();
    await expect(page.getByText(/3 days \d+ hr left/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Extend a day/ })).toHaveCount(0);
  });

  test(`AC-30 an expired hold: hold it again or look elsewhere (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.route('**/api/me/holds/2/again', (route) => route.fulfill({ json: hold(2, 'held', 48) }));
    await page.goto('/holds');
    await page.getByRole('link', { name: /Tusk · hold expired/ }).click();
    await expect(page.getByText('Hold expired')).toBeVisible();
    await expect(page.getByRole('link', { name: 'See other shops with it' })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: /Hold it again/ }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Hold saved' })).toBeVisible();
  });
}

test('AC-31 picked up: the copy goes into the collection', async ({ page }) => {
  await fakeApi(page);
  await page.route('**/api/me/holds/1/picked-up', (route) => route.fulfill({ json: {
    hold: hold(1, 'picked_up', 28, { copy_id: 5 }),
    copy: { id: 5, album: { id: 1, title: 'Rumours', year: 1977, cover_url: null, artist: { id: 1, name: 'Fleetwood Mac' } }, copy_number: 1,
      pressing: { id: 12, note: '180g reissue', label: null, format: 'LP' }, media_grade: null, sleeve_grade: null, price_paid: 26,
      bought_at: 'Spin Cycle Records', notes: null, added_at: '2026-12-15T12:00:00', removed_from_wishlist: true, album_on_wishlist: false } } }));
  await page.goto('/holds');
  const pickedUp = page.getByRole('button', { name: 'I picked it up' });
  await expect(pickedUp, 'a solid button, not plain text').toHaveCSS('background-color', 'rgb(27, 24, 20)');
  await pickedUp.click();
  await expect(page.getByText(/Picked up · added to your collection and off your wishlist/)).toBeVisible();
  await page.getByRole('link', { name: 'Add its condition' }).click();
  await expect(page).toHaveURL(/\/collection\/5$/);
});

test('AC-32 You › Notifications has hold reminders', async ({ page }) => {
  await fakeApi(page);
  await page.goto('/you/notifications');
  await expect(page.getByRole('checkbox', { name: /Holds/ })).toBeChecked();
});
