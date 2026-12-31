import AxeBuilder from '@axe-core/playwright';
import { fakeApi } from '../test/fake-api';
import { accountControl, openYou } from '../test/account';
import { expect, test, type Page } from '../test/fixtures';

// Dark mode switch (SPEC › Account settings rule 4, #309), at 390 and 1440 px (the two projects).
const phone = (page: Page) => page.viewportSize()!.width < 900;
const signedOut = (page: Page) => page.route('**/api/auth/me', (route) => route.fulfill({ status: 401, json: {} }));

/** The switch where a signed-in person finds it: at the top of You on phones, in the account menu beside the sidebar. */
async function findSwitch(page: Page) {
  if (phone(page)) await openYou(page); else await accountControl(page).click();
  return page.getByRole(phone(page) ? 'switch' : 'menuitemcheckbox', { name: 'Dark mode' });
}
const readable = async (page: Page) => {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
};

for (const device of ['light', 'dark'] as const) {
  const other = device === 'light' ? 'dark' : 'light';
  test(`signed in, on Match system: flips from what shows, both ways, saves, and stays after a reload (device ${device})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: device });
    await fakeApi(page);
    const saved: string[] = [];
    await page.route('**/api/me/settings', (route) => {
      if (route.request().method() === 'PATCH') saved.push(route.request().postDataJSON().theme);
      return route.fallback();
    });
    await page.goto('/search');
    const control = await findSwitch(page);
    await expect(control).toHaveAttribute('aria-checked', String(device === 'dark'));
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await readable(page);
    await control.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', other);
    await expect(control).toHaveAttribute('aria-checked', String(other === 'dark'));
    await readable(page);
    await control.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', device);
    await control.click();
    await expect.poll(() => saved).toEqual([other, device, other]);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', other);
    await page.goto('/you/settings');
    await expect(page.getByRole('group', { name: 'Appearance' }).getByRole('button', { name: other === 'dark' ? 'Dark' : 'Light' }))
      .toHaveAttribute('aria-pressed', 'true');
  });

  test(`signed out: a switch in the header or sidebar, kept on this device (device ${device})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: device });
    await fakeApi(page);
    await signedOut(page);
    const calls: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/me/')) calls.push(r.url()); });
    await page.goto('/search');
    const control = page.getByRole('switch', { name: 'Dark mode' });
    const box = (await control.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(43.5);
    await readable(page);
    await control.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', other);
    await readable(page);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', other);
    await expect(control).toHaveAttribute('aria-checked', String(other === 'dark'));
    await page.goto('/sign-in');  // there too, where the header has no Sign in button
    await expect(control).toBeVisible();
    await readable(page);
    expect(calls).toEqual([]);
  });

  test(`a failed save says so and keeps the look on this device (device ${device})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: device });
    await fakeApi(page);
    await page.route('**/api/me/settings', (route) => route.request().method() === 'PATCH' ? route.fulfill({ status: 500, json: {} }) : route.fallback());
    await page.goto('/search');
    const control = await findSwitch(page);
    await control.click();
    await expect(page.getByText("Changed on this device, but couldn't save it to your account.")).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', other);
    await readable(page);
  });
}

test('the smallest phones have room for it, signed out and on You', async ({ page }) => {
  test.skip(!phone(page), 'phone layout only');
  await page.setViewportSize({ width: 320, height: 640 });
  await fakeApi(page);
  await page.goto('/you/profile');
  await expect(page.getByRole('switch', { name: 'Dark mode' })).toBeVisible();
  await readable(page);
  await signedOut(page);
  await page.goto('/search');
  await expect(page.getByRole('switch', { name: 'Dark mode' })).toBeVisible();
  await readable(page);
});

test('the collapsed sidebar has it too, signed in and out', async ({ page }) => {
  test.skip(phone(page), 'sidebar only');
  await fakeApi(page);
  await page.goto('/search');
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await (await findSwitch(page)).press('Enter');  // by keyboard
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await signedOut(page);
  await page.reload();
  const control = page.getByRole('switch', { name: 'Dark mode' });
  await control.focus();
  await page.keyboard.press('Space');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await readable(page);
});
