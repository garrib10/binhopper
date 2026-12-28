import { expect, test } from '../test/fixtures';
import { collectionRows } from '../test/collection-rows';
import { signUp } from '../test/system-account';

// Holds (#52) against the real API and the seeded sample shops.
test('AC-29 AC-31 note a hold, find it under Holds, then pick it up into the collection', async ({ page }, testInfo) => {
  await signUp(page, `hold-${testInfo.project.name}`);
  await page.goto('/albums/1/stores');
  await page.getByRole('link', { name: 'Hold or buy: Spin Cycle Records' }).click();
  await page.getByRole('button', { name: 'I asked them to hold it' }).click();
  await page.getByRole('button', { name: '1 day', exact: true }).click();
  await page.getByRole('button', { name: 'Save hold' }).click();
  await expect(page.getByText('Hold saved.', { exact: false })).toBeVisible();

  await page.goto('/collection');
  await page.getByRole('link', { name: '1 hold waiting for pickup' }).click();
  const card = page.getByRole('article', { name: /Rumours/ });
  await expect(card.getByText(/Held until .* left/)).toBeVisible();
  await card.getByRole('button', { name: 'Extend a day' }).click();
  await expect(card.getByText(/1 day( \d+ hr)? left/)).toBeVisible();

  await card.getByRole('button', { name: 'I picked it up' }).click();
  await expect(page.getByText(/Picked up · added to your collection/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link', { name: /Rumours · picked up/ })).toBeVisible();
  await page.goto('/collection?view=list');
  await expect(collectionRows(page, 'Rumours').filter({ hasText: 'Fleetwood Mac' })).toBeVisible();
});
