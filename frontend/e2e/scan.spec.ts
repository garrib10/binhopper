import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../test/fixtures';
import { fakeApi } from '../test/fake-api';

// Barcode scan (#50), at 390 and 1440 px (the two projects), light and dark. The camera path
// needs a real camera, so these use the typed barcode; the Vitest test covers the camera.
for (const theme of ['light', 'dark'] as const) {
  test(`AC-33 from Collection, a barcode finds the record you already own (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.goto('/collection');
    await page.getByRole('link', { name: 'Scan a barcode' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Scan a barcode' })).toBeVisible();
    await page.getByLabel(/barcode/i).fill('0 12345-67890 5');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page.getByText('Match found')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('You already own this pressing');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('link', { name: 'Add as 2nd copy' }).click();
    await expect(page).toHaveURL(/\/collection\/add\/1\?pressing=12$/);
    await expect(page.getByRole('button', { name: /180g reissue/ })).toHaveAttribute('aria-pressed', 'true');
  });

  test(`Back from Compare prices, the album and Add to collection keeps the scan (${theme})`, async ({ page }) => {  // #301
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.route('**/api/barcode/012345678905', (route) => route.fulfill({ json: { code: '012345678905', discogs: null, matches: [
      { album: { id: 1, title: 'Rumours', year: 1977, artist: 'Fleetwood Mac', cover_url: null },
        pressing: { id: 12, note: '180g reissue', label: 'Warner Bros.', format: 'LP', catalog_no: null }, owned: [], on_wishlist: false }] } }));
    await page.goto('/collection');
    await page.getByRole('link', { name: 'Scan a barcode' }).click();
    await page.getByLabel(/barcode/i).fill('012345678905');
    await page.getByRole('button', { name: 'Look up' }).click();
    const card = page.getByRole('article', { name: 'Rumours' });
    for (const [link, url] of [['Compare prices', /\/albums\/1\/stores$/], ['Rumours', /\/albums\/1$/], ['Add to collection', /\/collection\/add\/1\?pressing=12$/]] as const) {
      await card.getByRole('link', { name: link }).click();
      await expect(page).toHaveURL(url);
      await page.goBack();
      await expect(page).toHaveURL(/\/scan$/);
      await expect(card).toBeInViewport();
    }
    await page.getByRole('button', { name: 'Scan another' }).click();
    await expect(card).toHaveCount(0);
  });

  test(`AC-34 no match points to text search (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.goto('/scan');
    await page.getByLabel(/barcode/i).fill('000000000000');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page.getByRole('heading', { name: 'No match for that barcode' })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('link', { name: 'Search by text' }).click();
    await expect(page).toHaveURL(/\/search$/);
  });
}

// #247: the API asks Discogs when the catalog has no match. The API is faked here (as "Discogs
// just found it"); test_scan_api.py covers the lookup itself with Discogs mocked.
for (const theme of ['light', 'dark'] as const) {
  test(`AC-42 a barcode only Discogs knows: sign in, come back to it, and add it (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    let signedIn = false;
    const me = { id: 1, username: 'crate_digger', email: 'collector@example.com', email_verified: true, sign_in_methods: ['password'], photo: null };
    await page.route('**/api/auth/me', (route) => signedIn ? route.fulfill({ json: me }) : route.fulfill({ status: 401, json: {} }));
    await page.route('**/api/auth/sign-in', (route) => { signedIn = true; return route.fulfill({ json: me }); });
    await page.route('**/api/barcode/093624979357', (route) => route.fulfill({ json: signedIn
      ? { code: '093624979357', discogs: null, matches: [{ album: { id: 1, title: 'Rumours', year: 1977, artist: 'Fleetwood Mac', cover_url: null },
        pressing: { id: 12, note: 'LP, Album, Reissue', label: 'Warner Bros. Records', format: 'LP', catalog_no: '517787-1' }, owned: [], on_wishlist: false }] }
      : { code: '093624979357', discogs: 'sign_in', matches: [] } }));
    await page.goto('/scan');
    await page.getByLabel(/barcode/i).fill('0 93624 97935 7');
    await page.getByRole('button', { name: 'Look up' }).click();
    const signIn = page.getByRole('link', { name: 'Sign in to look it up on Discogs' });
    await expect(signIn).toBeVisible();
    expect((await signIn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await signIn.click();
    await page.getByLabel('Email').fill('collector@example.com');
    await page.getByLabel('Password', { exact: true }).fill('spin-the-b-side');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Match found')).toBeVisible();
    await expect(page).toHaveURL(/\/scan$/);
    await page.getByRole('link', { name: 'Add to collection' }).click();
    await expect(page).toHaveURL(/\/collection\/add\/1\?pressing=12$/);
    await expect(page.getByRole('button', { name: /180g reissue/ })).toHaveAttribute('aria-pressed', 'true');
  });

  test(`AC-44 Discogs can't be asked right now: says so, with Try again (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.route('**/api/barcode/093624979357', (route) => route.fulfill({ json: { code: '093624979357', discogs: 'unavailable', matches: [] } }));
    await page.goto('/scan');
    await page.getByLabel(/barcode/i).fill('093624979357');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page.getByText("Couldn't check Discogs right now.")).toBeVisible();
    expect((await page.getByRole('button', { name: 'Try again' }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
