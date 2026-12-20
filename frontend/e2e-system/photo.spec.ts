import { readFileSync } from 'node:fs';
import { expect, test } from '../test/fixtures';
import { accountControl } from '../test/account';
import { signUp } from '../test/system-account';

// Profile photo (#145) against the real API and MySQL: upload, see it after a reload, remove it.
const photo = readFileSync(new URL('../test/photo.png', import.meta.url));

test('AC-35 AC-36 AC-38 upload a photo, see it after a reload, refuse a fake one, remove it', async ({ page }, testInfo) => {
  await signUp(page, `photo-${testInfo.project.name}`);
  await page.goto('/you/profile');
  const you = accountControl(page);

  await page.getByLabel('Choose a photo').setInputFiles({ name: 'shop-day.png', mimeType: 'image/png', buffer: photo });
  await page.getByLabel('Zoom').fill('1.5');
  await page.getByRole('button', { name: 'Save photo' }).click();
  await expect(page.getByText('Photo saved')).toBeVisible();
  await page.reload();
  const saved = you.locator('img');
  await expect(saved).toBeVisible();
  // The real API served a 512 × 512 picture (it loaded, it isn't the initials fallback).
  await expect.poll(() => saved.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(512);

  // Text dressed up as a PNG gets past the type check in the browser; the API refuses it and the photo stays.
  await page.getByLabel('Choose a photo').setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  await expect(page.getByText("We can't open that file. Choose a JPEG, PNG or WebP photo.")).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  const status = await page.evaluate(async () => (await fetch('/api/me/photo?x=0&y=0&size=1', {
    method: 'PUT', headers: { 'X-Binhopper-CSRF': '1', 'Content-Type': 'image/png' }, body: 'not a picture' })).status);
  expect(status).toBe(422);
  await expect(you.locator('img')).toBeVisible();

  await page.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByText('Photo removed. Your initials show instead.')).toBeVisible();
  await page.reload();
  await expect(you.locator('img')).toHaveCount(0);
  expect(await page.evaluate(async () => (await fetch('/api/me/photo')).status)).toBe(404);
});
