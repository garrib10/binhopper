import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../test/fixtures';
import { openYou } from '../test/account';

const account = { id: 1, username: 'crate_digger', email: 'collector@example.com', email_verified: true, sign_in_methods: ['password'] };

async function fakeApi(page: Page) {
  let settings = { username: 'crate_digger', email: 'collector@example.com', sign_in_methods: ['password'], home_zip: '10011',
    default_radius_mi: 25, theme: 'system', use_current_location: false, privacy_profile: 'private', privacy_collection: 'private',
    privacy_wishlist: 'private', favorite_genres: ['Rock'], genres: ['Rock', 'Jazz', 'Soul & Funk', 'Hip-Hop', 'Electronic', 'Folk'] };
  const state = { deleted: false };
  await page.route('**/api/auth/me', (route) => route.fulfill(state.deleted ? { status: 401, json: {} } : { json: account }));
  await page.route('**/api/me/wishlist/albums', (route) => route.fulfill({ json: { album_ids: [] } }));
  await page.route('**/api/me', (route) => { state.deleted = true; return route.fulfill({ status: 204 }); });
  await page.route('**/api/me/settings', (route) => {
    if (route.request().method() === 'PATCH') settings = { ...settings, ...route.request().postDataJSON() };
    return route.fulfill({ json: settings });
  });
  return state;
}

for (const theme of ['light', 'dark'] as const) {
  test(`You tabs pass axe and keep 44 px targets (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.goto('/search');
    await openYou(page);
    for (const tab of ['Profile', 'Settings', 'Privacy', 'Account']) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.getByRole('tabpanel', { name: tab })).toBeVisible();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      for (const control of await page.getByRole('tabpanel').getByRole('button').all()) {
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
      }
    }
  });
}

test('AC-14 "Match system" follows the device; Dark in You › Settings sticks', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await fakeApi(page);
  await page.goto('/you/settings');
  const appearance = page.getByRole('tabpanel').getByRole('group', { name: 'Appearance' });
  await expect(appearance.getByRole('button', { name: 'Match system' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./);
  await page.emulateMedia({ colorScheme: 'light' });
  await appearance.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('AC-15 deleting the account asks first, then signs you out', async ({ page }) => {
  const state = await fakeApi(page);
  await page.goto('/you/account');
  await page.getByRole('button', { name: 'Delete account…' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Delete your account?' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Delete forever' }).click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  expect(state.deleted).toBe(true);
});

test('choice controls in Settings and Privacy stay one touch target tall', async ({ page }) => {
  await fakeApi(page);
  for (const tab of ['settings', 'privacy']) {
    await page.goto(`/you/${tab}`);
    const groups = page.getByRole('main').locator('.segmented');
    await expect(groups.first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);  // measured in the real font, not the wider fallback
    for (const group of await groups.all()) {
      const box = (await group.boundingBox())!;
      expect(box.height, `${tab}: ${await group.getAttribute('aria-label') ?? await group.getAttribute('aria-labelledby')}`).toBeLessThan(64);
    }
  }
});

test('#238: each You tab is in full view when opened by its own link', async ({ page }) => {
  await fakeApi(page);
  for (const name of ['Profile', 'Settings', 'Notifications', 'Privacy', 'Account']) {
    await page.goto(`/you/${name.toLowerCase()}`);
    await expect(page.getByRole('tab', { name, selected: true })).toBeInViewport({ ratio: 0.99 });
  }
});

test('#268 signing out from You › Account: a failure says so and stays; success goes to Search, not Sign in', async ({ page }) => {
  await fakeApi(page);
  let fail = true;
  await page.route('**/api/auth/sign-out', (route) => (fail ? route.abort() : route.fulfill({ status: 204 })));
  const visited: string[] = [];
  page.on('framenavigated', (frame) => visited.push(new URL(frame.url()).pathname));
  await page.goto('/you/account');
  const signOut = page.getByRole('main').getByRole('button', { name: 'Sign out' });
  await signOut.click();
  await expect(page.getByRole('alert')).toHaveText("Couldn't sign out. Try again.");
  await expect(page).toHaveURL(/\/you\/account$/);
  fail = false;
  await signOut.click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  expect(visited).not.toContain('/sign-in');
});
