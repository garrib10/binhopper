import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../test/fixtures';
import { fakeApi, settings } from '../test/fake-api';

// Alerts and notifications (#51), at 390 and 1440 px (the two projects), light and dark.
for (const theme of ['light', 'dark'] as const) {
  test(`the header counts unread news; the inbox opens one and marks all read (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.route('**/api/me/notifications/read', (route) => route.fulfill({ json: { unread: 0 } }));
    await page.goto('/search');
    await page.getByRole('link', { name: 'Inbox, 2 new' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
    await expect(page.getByText('2 new', { exact: true })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'Mark all read' }).click();
    await expect(page.getByText('All caught up')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Inbox', exact: true })).toBeVisible();
    await page.getByRole('link', { name: /Spin Cycle Records: 3 new arrivals/ }).click();
    await expect(page).toHaveURL(/\/stores\/1$/);
  });

  test(`AC-25 Alert me from the wishlist: price, distance, condition (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    let saved: unknown;
    await page.route('**/api/me/wishlist/7/alert', (route) => { saved = route.request().postDataJSON(); return route.fulfill({ json: { on: true } }); });
    await page.goto('/wishlist');
    await page.getByRole('link', { name: 'Alert me: Rumours' }).click();
    await expect(page.getByText(/Tell me when/)).toContainText('within 25 mi of 10011 for under $35');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('group', { name: 'Distance' }).getByRole('button', { name: '50 mi' }).click();
    await page.getByRole('button', { name: 'Save alert' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Alert on for Rumours' })).toBeVisible();
    expect(saved).toEqual({ on: true, max_price: 35, radius_mi: 50, min_condition: 'VG+' });
  });
}

test('AC-28 You › Notifications: how often and which kinds', async ({ page }) => {
  await fakeApi(page);
  const patches: unknown[] = [];
  let current = { ...settings };
  await page.route('**/api/me/settings', (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    patches.push(route.request().postDataJSON());
    current = { ...current, ...route.request().postDataJSON() };
    return route.fulfill({ json: current });
  });
  await page.goto('/you/notifications');
  await page.getByRole('button', { name: /Weekly/ }).click();
  await page.getByRole('checkbox', { name: /Followed shops/ }).click();    // saved, then shown off
  await expect(page.getByRole('checkbox', { name: /Followed shops/ })).not.toBeChecked();
  await expect.poll(() => patches).toEqual([{ notify_frequency: 'weekly' }, { notify_stores: false }]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
