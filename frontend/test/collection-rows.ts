import type { Page } from '@playwright/test';

/** Records in Collection's List view: table rows on computers, one-link rows on phones (Collection rule 4). */
export const collectionRows = (page: Page, text: string | RegExp) =>
  page.locator('.collection-table tbody tr, .collection-list > li').filter({ hasText: text });
