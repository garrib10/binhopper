import { expect, test } from '../test/fixtures';

for (const theme of ['light', 'dark'] as const) {
  test(`AC-12 search, words and filters use the real API in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const calls: string[] = [];
    page.on('request', (req) => { if (/\/api\/search\?.*\bq=/.test(req.url())) calls.push(req.url()); });  // typed searches; the opening view has no words
    await page.goto('/search');
    await page.getByLabel('Search records', { exact: true }).fill('R');
    await page.waitForTimeout(400);
    expect(calls).toEqual([]);
    await page.getByLabel('Search records', { exact: true }).fill('Rumours');
    await expect(page.getByRole('link', { name: /Rumours.*Fleetwood Mac/ })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`search-${theme}.png`), fullPage: true });
    await page.getByRole('link', { name: /Rumours.*Fleetwood Mac/ }).click();
    await expect(page).toHaveURL(/\/albums\/1$/);
    await page.goto('/search?q=Fleetwood');
    await expect(page.getByRole('link', { name: /Fleetwood Mac.*Artist page/ })).toHaveAttribute('href', '/artists/1');
    // AC-47 to AC-49: words and filters together, on the real catalog.
    await page.getByRole('button', { name: 'Show filters' }).click();
    await page.getByRole('button', { name: 'Rock', exact: true }).click();
    await page.getByLabel('From', { exact: true }).selectOption('1977');
    await page.getByLabel('To', { exact: true }).selectOption('1977');
    await page.getByLabel('Highest price').selectOption('100');
    await page.getByLabel('In stock nearby').check();
    await expect(page).toHaveURL(/q=Fleetwood&genre=Rock&year_from=1977&year_to=1977&in_stock_nearby=true&max_price=100$/);
    await expect(page.getByRole('link', { name: /Rumours.*Fleetwood Mac/ })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`search-filters-${theme}.png`), fullPage: true });
    await page.getByLabel('To', { exact: true }).selectOption('1978');
    await page.getByLabel('From', { exact: true }).selectOption('1978');
    await expect(page.getByRole('link', { name: /Rumours.*Fleetwood Mac/ })).toHaveCount(0);
  });
}

test('Search rules 1 and 3: a style from the search box and the filters, on the real catalog', async ({ page }) => {
  await page.goto('/search');
  await page.getByLabel('Search records', { exact: true }).fill('soft rock');
  await page.getByRole('link', { name: 'Browse Soft Rock →' }).click();
  await expect(page.getByRole('heading', { name: 'Soft Rock', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /Rumours.*Fleetwood Mac/ })).toBeVisible();
  await page.goto('/genres');                                              // the old Genre page opens the filters (AC-51)
  await page.getByRole('button', { name: 'All genres and styles' }).click();
  await page.getByLabel('Add a genre or style').fill('pop r');           // suggestions from the real catalog (#179)
  await page.getByRole('button', { name: 'Add Pop Rock', exact: true }).click();
  await expect(page).toHaveURL(/\/search\?genre=Pop\+Rock$/);
  await expect(page.getByRole('link', { name: /Rumours.*Fleetwood Mac/ })).toBeVisible();
});
