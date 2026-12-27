import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../test/fixtures';
import { fakeApi, hold } from '../test/fake-api';

// AC-41 (#248): a message about something that just happened shows once. Runs at 390 and 1440 px.
async function shownOnce(page: Page, message: Locator, ready: Locator) {
  await expect(message).toBeVisible();
  const close = page.getByRole('button', { name: 'Close message' });
  const box = (await close.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.reload();
  await expect(ready).toBeVisible();
  await expect(message).toHaveCount(0);
}

test('AC-41 Hold saved: shown once, not again after a reload', async ({ page }) => {
  await fakeApi(page);
  await page.route('**/api/me/holds', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 201, json: hold(1, 'held', 28) }) : route.fallback());
  await page.goto('/records/1');
  await page.getByRole('button', { name: 'I asked them to hold it' }).click();
  await page.getByRole('button', { name: 'Save hold' }).click();
  await shownOnce(page, page.getByText(/^Hold saved/), page.getByRole('article', { name: /Rumours/ }));
});

test('AC-41 Alert on: shown once, not again after a reload', async ({ page }) => {
  await fakeApi(page);
  await page.route('**/api/me/wishlist/7/alert', (route) => route.fulfill({ json: { on: true } }));
  await page.goto('/wishlist/7/alert');
  await page.getByRole('button', { name: 'Save alert' }).click();
  await shownOnce(page, page.getByText(/^Alert on for Rumours/), page.getByRole('heading', { name: 'Rumours' }));
});

test('AC-41 a record added: the message and "Just added" are gone after a reload', async ({ page }) => {
  await fakeApi(page);
  await page.route('**/api/me/collection', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 201, json: { id: 5, album: { id: 1, title: 'Rumours', year: 1977, cover_url: null, artist: { id: 1, name: 'Fleetwood Mac' } },
      copy_number: 1, pressing: { id: 12, note: '180g reissue', label: null, format: 'LP' }, media_grade: null, sleeve_grade: null, price_paid: null,
      bought_at: null, notes: null, added_at: '2026-12-15T12:00:00', removed_from_wishlist: true, album_on_wishlist: false } }) : route.fallback());
  await page.goto('/collection/add/1?from=collection&pressing=12');
  await page.getByRole('button', { name: 'Add to collection' }).click();
  await expect(page).toHaveURL(/\/collection$/);
  await expect(page.getByText('Just added')).toBeVisible();
  await shownOnce(page, page.getByText(/^Added Rumours to your collection/), page.locator('.collection-tile').first());
  await expect(page.getByText('Just added')).toHaveCount(0);
});

test('AC-41 a green message leaves by itself after 8 seconds, a failed tap at the next tap', async ({ page }) => {
  await fakeApi(page);
  let fail = false;
  await page.route('**/api/me/follows/1', (route) => fail ? route.abort() : route.fulfill({ status: 204 }));
  await page.clock.install();
  await page.goto('/stores/1');
  await page.getByRole('button', { name: 'Follow', exact: true }).click();
  const message = page.getByText(/^You'll get new arrivals from this shop/);
  await expect(message).toBeVisible();
  await page.mouse.move(5, 5);
  await page.clock.runFor(7_000);
  await expect(message).toBeVisible();
  await page.clock.runFor(1_500);
  await expect(message).toHaveCount(0);

  fail = true;
  await page.getByRole('button', { name: 'Following' }).click();
  const problem = page.getByText("Couldn't save. Try again.");
  await expect(problem).toBeVisible();
  await page.clock.runFor(10);
  await page.getByRole('heading', { level: 1 }).click();
  await expect(problem).toHaveCount(0);
});
