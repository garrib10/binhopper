import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../test/fixtures';
import { fakeApi } from '../test/fake-api';

const SECTIONS = ['Search', 'Wishlist', 'Nearby', 'Collection'];

// #174: one Main navigation, laid out as a bottom bar on phones and a sidebar on desktop.
test('#174 navigation: icons and labels, 44 px targets, the right layout for the screen', async ({ page }, info) => {
  await fakeApi(page);
  await page.goto('/wishlist');
  await expect(page.getByRole('heading', { name: 'Rumours' })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const name of SECTIONS) {
    const link = nav.getByRole('link', { name });
    await expect(link.locator('svg')).toBeVisible();
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  await expect(nav.getByRole('link', { name: 'Wishlist' })).toHaveAttribute('aria-current', 'page');
  const bar = (await nav.boundingBox())!;
  const viewport = page.viewportSize()!;
  if (info.project.name.startsWith('desktop')) {
    expect(bar.x).toBe(0);                       // sidebar on the left
    expect(bar.width).toBeLessThan(260);
    await expect(nav.getByText('Wishlist')).toBeVisible();
  } else {
    expect(Math.round(bar.y + bar.height)).toBe(viewport.height);   // bottom bar
    expect(bar.width).toBe(viewport.width);
    await expect(nav.getByRole('button', { name: /sidebar/ })).toBeHidden();
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('#174 desktop sidebar collapses to icons with tooltips, and remembers it', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('desktop'), 'sidebar is desktop only');
  await fakeApi(page);
  await page.goto('/search');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const before = (await nav.boundingBox())!.width;
  await nav.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(nav.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  expect((await nav.boundingBox())!.width).toBeLessThan(before);
  const wishlist = nav.getByRole('link', { name: 'Wishlist' });   // name kept for screen readers
  await expect(wishlist.locator('.main-nav__label')).toHaveCSS('clip-path', 'inset(50%)');
  await wishlist.hover();
  expect(await wishlist.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('"Wishlist"');
  await page.reload();
  await expect(nav.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  await nav.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(nav.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();
});

test('#174 tablet: search shares one header row with BINHOPPER and You', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await fakeApi(page);
  await page.goto('/search');
  const brand = (await page.getByRole('link', { name: 'Binhopper' }).boundingBox())!;
  const search = (await page.getByRole('search').boundingBox())!;
  const you = (await page.getByRole('link', { name: /^You/ }).boundingBox())!;
  for (const box of [search, you]) expect(Math.abs((box.y + box.height / 2) - (brand.y + brand.height / 2))).toBeLessThan(4);
});

test('#174 phone on its side: icon rail instead of a bottom bar', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await fakeApi(page);
  await page.goto('/search');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const box = (await nav.boundingBox())!;
  expect(box.x).toBe(0);
  expect(box.width).toBeLessThan(100);
  await expect(nav.getByRole('link', { name: 'Search' })).toBeVisible();
});
