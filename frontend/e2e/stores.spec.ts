import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../test/fixtures';
import { fakeApi } from '../test/fake-api';

// Store profiles (#53, SPEC.md › Store profiles), at 390 and 1440 px (the two projects), light and dark.
for (const theme of ['light', 'dark'] as const) {
  test(`a shop name in Nearby stock opens its profile: stock, new arrivals, follow (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.route('**/api/me/follows/1', (route) => route.fulfill({ status: 204 }));
    await page.goto('/albums/1/stores');
    await page.getByRole('link', { name: 'Spin Cycle Records' }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Spin Cycle Records' })).toBeVisible();
    await expect(page.getByText('42 in stock · Rock, Jazz, Soul · Stock synced from Discogs')).toBeVisible();
    await expect(page.getByRole('link', { name: /Rumours/ })).toContainText('On your wishlist');  // AC-22, rule 3
    await page.getByRole('button', { name: 'Follow' }).click();                                       // AC-23
    await expect(page.getByRole('button', { name: 'Following' })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'Wishlist matches (1)' }).click();
    await expect(page.getByRole('link', { name: /Tusk/ })).toHaveCount(0);
  });
}

test('signed out, Follow asks you to sign in and brings you back', async ({ page }) => {
  await fakeApi(page, { signedIn: false });
  await page.goto('/stores/1');
  await page.getByRole('link', { name: 'Follow' }).click();
  await expect(page).toHaveURL(/\/sign-in\?return_to=%2Fstores%2F1$/);
});
