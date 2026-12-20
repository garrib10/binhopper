import type { Page } from '@playwright/test';

/** The signed-in account control: the header's You link on phones, the sidebar's menu button on desktop (#239). */
export const accountControl = (page: Page) =>
  page.getByRole('link', { name: 'You: account and settings' }).or(page.getByRole('button', { name: /^Account menu: / }));

/** Goes to You the way a person would at this window size. */
export async function openYou(page: Page) {
  const control = accountControl(page);
  await control.click();
  if (await control.getAttribute('aria-haspopup')) await page.getByRole('menuitem', { name: 'You', exact: true }).click();
}
