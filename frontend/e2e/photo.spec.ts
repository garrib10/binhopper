import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../test/fixtures';

// Profile photo upload (#145; SPEC.md › Account settings rule 3), at 390 and 1440 px, light and dark.
const photo = readFileSync(new URL('../test/photo.png', import.meta.url));
const saved = readFileSync(new URL('../test/photo-saved.webp', import.meta.url));

async function fakeApi(page: Page, { refuse }: { refuse?: string } = {}) {
  const state = { photo: null as number | null, uploads: [] as URL[] };
  const account = () => ({ id: 1, username: 'crate_digger', email: 'collector@example.com', email_verified: true,
    sign_in_methods: ['password'], photo: state.photo });
  const settings = () => ({ ...account(), home_zip: '10011', default_radius_mi: 25, theme: 'system', use_current_location: false,
    privacy_profile: 'private', privacy_collection: 'private', privacy_wishlist: 'private', favorite_genres: ['Rock'],
    genres: ['Rock', 'Jazz', 'Folk'], notify_frequency: 'instant', notify_stock: true, notify_price: true, notify_stores: true, notify_holds: true });
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: { detail: 'Not found' } }));
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: account() }));
  await page.route('**/api/me/settings', (route) => route.fulfill({ json: settings() }));
  await page.route('**/api/notifications/count', (route) => route.fulfill({ json: { unread: 0 } }));
  await page.route('**/api/me/photo**', async (route) => {
    const method = route.request().method();
    if (method === 'PUT') {
      if (refuse) return route.fulfill({ status: 422, json: { detail: refuse } });
      state.uploads.push(new URL(route.request().url()));
      state.photo = (state.photo ?? 0) + 1;
      return route.fulfill({ json: { photo: state.photo } });
    }
    if (method === 'DELETE') { state.photo = null; return route.fulfill({ status: 204 }); }
    return state.photo === null ? route.fulfill({ status: 404, json: { detail: 'No photo' } })
      : route.fulfill({ body: saved, contentType: 'image/webp' });
  });
  return state;
}

const choose = (page: Page, name = 'shop-day.png', mimeType = 'image/png', buffer = photo) =>
  page.getByLabel('Choose a photo').setInputFiles({ name, mimeType, buffer });

for (const theme of ['light', 'dark'] as const) {
  test(`AC-35 upload, position and save a profile photo; it shows on You and in the header (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const state = await fakeApi(page);
    await page.goto('/you/profile');
    const panel = page.getByRole('tabpanel', { name: 'Profile' });
    await expect(panel.getByRole('button', { name: 'Upload photo' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Remove photo' })).toHaveCount(0);

    await choose(page);
    const crop = page.getByRole('region', { name: 'Position your photo' });
    await expect(crop).toBeVisible();
    await expect(crop.getByRole('img', { name: 'Your new photo' })).toBeVisible();
    const frame = crop.getByRole('group', { name: 'Photo position' });
    await expect(frame).toBeFocused();  // ready for the arrow keys
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    for (const control of [...await crop.getByRole('button').all(), crop.getByLabel('Zoom')]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);

    await crop.getByLabel('Zoom').fill('2');
    await frame.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await crop.getByRole('button', { name: 'Save photo' }).click();

    await expect(page.getByText('Photo saved')).toBeVisible();
    await expect(crop).toHaveCount(0);
    const sent = state.uploads[0].searchParams;
    expect(Number(sent.get('size'))).toBeCloseTo(0.5, 2);  // zoom 2 keeps half the shorter side
    for (const key of ['x', 'y']) expect(Number(sent.get(key))).toBeGreaterThanOrEqual(0);
    await expect(panel.getByRole('button', { name: 'Change photo' })).toBeFocused();
    await expect(panel.getByRole('button', { name: 'Remove photo' })).toBeVisible();
    // The header's You button shows the photo now, and keeps its name.
    const you = page.getByRole('link', { name: 'You: account and settings' });
    await expect(you.locator('img')).toBeVisible();
    await expect(page.locator('.you-photo .avatar img')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test('AC-35 the photo stays after a reload and in the header on other pages', async ({ page }) => {
  const state = await fakeApi(page);
  state.photo = 7;
  await page.goto('/search');
  const you = page.getByRole('link', { name: 'You: account and settings' });
  await expect(you.locator('img')).toHaveAttribute('src', '/api/me/photo?v=7');
  expect(await you.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

test('AC-38 Remove photo brings the initials back, here and in the header', async ({ page }) => {
  const state = await fakeApi(page);
  state.photo = 3;
  await page.goto('/you/profile');
  await page.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByText('Photo removed. Your initials show instead.')).toBeVisible();
  await expect(page.locator('.you-photo .avatar')).toHaveText('CD');
  await expect(page.getByRole('link', { name: 'You: account and settings' })).toHaveText('You');
  await expect(page.getByRole('button', { name: 'Upload photo' })).toBeFocused();
  expect(state.photo).toBeNull();
});

test('AC-36 a file that is not a JPEG, PNG or WebP is refused before uploading', async ({ page }) => {
  const state = await fakeApi(page);
  await page.goto('/you/profile');
  await choose(page, 'animation.gif', 'image/gif', Buffer.from('GIF89a'));
  await expect(page.getByText('Choose a JPEG, PNG or WebP photo.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Position your photo' })).toHaveCount(0);
  expect(state.uploads).toHaveLength(0);
});

test('AC-36 a file that will not open as a picture says so and can not be saved', async ({ page }) => {
  const state = await fakeApi(page);
  await page.goto('/you/profile');
  await choose(page, 'broken.png', 'image/png', Buffer.from('not really a png'));
  const crop = page.getByRole('region', { name: 'Position your photo' });
  await expect(crop.getByText("We can't open that file. Choose a JPEG, PNG or WebP photo.")).toBeVisible();
  await expect(crop.getByRole('button', { name: 'Save photo' })).toBeDisabled();
  await crop.getByRole('button', { name: 'Cancel' }).click();
  await expect(crop).toHaveCount(0);
  expect(state.uploads).toHaveLength(0);
});

test('AC-36 when the server refuses the photo, its reason shows and nothing changes', async ({ page }) => {
  await fakeApi(page, { refuse: "That file isn't a photo we can use. Choose a JPEG, PNG or WebP." });
  await page.goto('/you/profile');
  await choose(page);
  const crop = page.getByRole('region', { name: 'Position your photo' });
  await crop.getByRole('button', { name: 'Save photo' }).click();
  await expect(crop.getByText("That file isn't a photo we can use. Choose a JPEG, PNG or WebP.")).toBeVisible();
  await expect(crop.getByRole('button', { name: 'Save photo' })).toBeEnabled();  // can try again
  await expect(page.getByRole('link', { name: 'You: account and settings' })).toHaveText('You');
});

test('Cancel closes the crop without uploading', async ({ page }) => {
  const state = await fakeApi(page);
  await page.goto('/you/profile');
  await choose(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('region', { name: 'Position your photo' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Upload photo' })).toBeFocused();
  expect(state.uploads).toHaveLength(0);
});
