import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../test/fixtures';
import { fakeApi } from '../test/fake-api';
import { accountControl } from '../test/account';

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
    expect(bar.x).toBeLessThan(20);              // sidebar on the left
    expect(bar.width).toBeLessThan(260);
    await expect(nav.getByText('Wishlist')).toBeVisible();
  } else {
    expect(Math.round(bar.y + bar.height)).toBe(viewport.height);   // bottom bar
    expect(bar.width).toBe(viewport.width);
    await expect(page.getByRole('button', { name: /sidebar/ })).toHaveCount(0);
    // #239 leaves phones alone: BINHOPPER and You stay in the header.
    await expect(page.getByRole('banner').getByRole('link', { name: 'Binhopper' })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('link', { name: 'You: account and settings' })).toBeVisible();
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('#174 desktop sidebar collapses to icons with tooltips, and remembers it', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('desktop'), 'sidebar is desktop only');
  await fakeApi(page);
  await page.goto('/search');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const before = (await nav.boundingBox())!.width;
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  expect((await nav.boundingBox())!.width).toBeLessThan(before);
  const wishlist = nav.getByRole('link', { name: 'Wishlist' });   // name kept for screen readers
  await expect(wishlist.locator('.main-nav__label')).toHaveCSS('clip-path', 'inset(50%)');
  await wishlist.hover();
  expect(await wishlist.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('"Wishlist"');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();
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
  expect(box.x).toBeLessThan(20);
  expect(box.width).toBeLessThan(100);
  // #239: everything in the rail fits the short screen, and there is no expand button.
  const account = (await accountControl(page).boundingBox())!;
  expect(account.y + account.height).toBeLessThanOrEqual(390);
  await expect(page.getByRole('button', { name: /sidebar/ })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Search' })).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  test(`#239 desktop: logo and collapse on top, account at the bottom (${theme})`, async ({ page }, info) => {
    test.skip(!info.project.name.startsWith('desktop'), 'sidebar is desktop only');
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.goto('/wishlist');
    await expect(page.getByRole('heading', { name: 'Rumours' })).toBeVisible();
    const sidebar = page.locator('.sidebar');
    const header = page.getByRole('banner');
    await expect(header.getByRole('search')).toBeVisible();
    await expect(header.getByRole('link', { name: 'Binhopper' })).toHaveCount(0);
    const [box, brand, toggle, account] = await Promise.all([sidebar, sidebar.getByRole('link', { name: 'Binhopper' }),
      sidebar.getByRole('button', { name: 'Collapse sidebar' }), accountControl(page)].map(async (l) => (await l.boundingBox())!));
    expect(brand.y).toBeLessThan(40);
    expect(brand.x + brand.width).toBeLessThanOrEqual(toggle.x);
    expect(toggle.x + toggle.width).toBeLessThanOrEqual(box.x + box.width);
    for (const target of [toggle, account]) expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
    expect(account.y + account.height).toBeLessThanOrEqual(page.viewportSize()!.height);

    const axe = async () => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await accountControl(page).click();
    await expect(page.getByRole('menu', { name: 'Account' })).toBeVisible();
    await axe();
    await page.keyboard.press('Escape');
    await expect(accountControl(page)).toBeFocused();

    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    const expand = page.getByRole('button', { name: 'Expand sidebar' });
    await page.mouse.move(700, 500);
    await expect(expand.locator('.brand-mark')).toBeVisible();   // at rest: the record
    await expect(expand.locator('.main-nav__icon')).toBeHidden();
    await axe();
    await expand.hover();                                        // pointed at: the expand button
    await expect(expand.locator('.main-nav__icon')).toBeVisible();
    await expect(expand.locator('.brand-mark')).toBeHidden();
    expect(await expand.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('"Expand sidebar"');
    await accountControl(page).click();                          // the menu isn't cut off by the narrow sidebar
    await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeInViewport({ ratio: 1 });
    await page.mouse.click(700, 500);
    await expect(page.getByRole('menu')).toHaveCount(0);
  });
}

test('#239 signing out from the sidebar: a failure says so, then it works', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('desktop'), 'sidebar is desktop only');
  await fakeApi(page);
  let fail = true;
  await page.route('**/api/auth/sign-out', (route) => (fail ? route.abort() : route.fulfill({ status: 204 })));
  await page.goto('/wishlist');
  await accountControl(page).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('alert')).toHaveText("Couldn't sign out. Try again.");
  await expect(accountControl(page)).toBeVisible();
  await expect(page).toHaveURL(/\/wishlist$/);  // #268: still where you were
  fail = false;
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
});

test('#239 touch screens always show the expand button', async ({ browser, browserName }, info) => {
  test.skip(!info.project.name.startsWith('desktop') || browserName !== 'chromium', 'touch emulation is Chromium only');
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, hasTouch: true, isMobile: true, baseURL: info.project.use.baseURL });
  const page = await context.newPage();
  await fakeApi(page);
  await page.goto('/search');
  await page.getByRole('button', { name: 'Collapse sidebar' }).tap();
  await expect(page.getByRole('button', { name: 'Expand sidebar' }).locator('.main-nav__icon')).toBeVisible();
  await context.close();
});

for (const theme of ['light', 'dark'] as const) {
  test(`#239 the current section looks the same on phone and desktop: link color, bold, no fill (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.goto('/wishlist');
    const nav = page.getByRole('navigation', { name: 'Main' });
    const current = nav.getByRole('link', { name: 'Wishlist' });
    await expect(current).toHaveAttribute('aria-current', 'page');
    const look = (l: typeof current) => l.evaluate((el) => {
      const s = getComputedStyle(el);
      const link = getComputedStyle(document.body).getPropertyValue('--color-link').trim();
      const probe = document.createElement('i'); probe.style.color = link; document.body.append(probe);
      const linkRgb = getComputedStyle(probe).color; probe.remove();
      return { color: s.color === linkRgb, weight: Number(s.fontWeight), fill: s.backgroundColor, edge: s.boxShadow };
    });
    expect(await look(current)).toEqual({ color: true, weight: 800, fill: 'rgba(0, 0, 0, 0)', edge: 'none' });
    const other = await look(nav.getByRole('link', { name: 'Collection' }));
    expect(other.color).toBe(false);
    expect(other.weight).toBeLessThan(800);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);  // 4.5:1 in both themes
  });
}

test('#244 signed out, the sidebar has the same yellow Sign in as the phone header', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('desktop'), 'sidebar is desktop only');
  await fakeApi(page, { signedIn: false });
  await page.goto('/albums/1');
  const signIn = page.locator('.sidebar').getByRole('link', { name: 'Sign in' });
  await expect(signIn).toHaveAttribute('href', '/sign-in?return_to=%2Falbums%2F1');
  const fill = await signIn.evaluate((el) => getComputedStyle(el).backgroundColor);
  await page.setViewportSize({ width: 390, height: 844 });
  const phone = page.getByRole('banner').getByRole('link', { name: 'Sign in' });
  await expect(phone).toBeVisible();
  expect(await phone.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(fill);
  await page.setViewportSize({ width: 1000, height: 800 });  // icons only: a 44 px yellow circle
  const box = (await signIn.boundingBox())!;
  expect([Math.round(box.width), Math.round(box.height)]).toEqual([44, 44]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

const AUTH_SCREENS = ['/sign-in', '/create-account', '/check-email', '/verify', '/forgot-password', '/reset-password'];
for (const [layout, size] of [['bottom bar', { width: 390, height: 844 }], ['sidebar', { width: 1440, height: 900 }], ['icon rail', { width: 1000, height: 800 }]] as const) {
  test(`#250 signed out, the sign-in screens have no second Sign in button, and nothing jumps (${layout})`, async ({ page }, info) => {
    test.skip(info.project.name.startsWith('desktop') === (layout === 'bottom bar'), 'each window size runs once');
    await fakeApi(page, { signedIn: false });
    await page.setViewportSize(size);
    const signIn = page.locator('.sidebar__sign-in, .profile-link').filter({ hasText: 'Sign in' });
    // The frame around the page: the header's height, the section links and the sidebar's account space.
    const frame = () => page.locator('.app-header, .main-nav a, .sidebar__account').evaluateAll((all) => JSON.stringify(all.map((el) => {
      const { x, y, height } = el.getBoundingClientRect(); return [x, y, height].map(Math.round);
    })));
    for (const path of ['/albums/1', '/albums/1/stores', '/search']) {
      await page.goto(path);
      await expect(signIn).toBeVisible();
    }
    const before = await frame();
    for (const path of AUTH_SCREENS) {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      await expect(signIn).toHaveCount(0);
      expect(await frame(), path).toBe(before);
      if (layout !== 'bottom bar') await expect(page.locator('.sidebar__account'), 'no leftover line').toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
    }
  });
}

test('#250 signed out, Wishlist and Collection open Sign in with that section current', async ({ page }) => {
  await fakeApi(page, { signedIn: false });
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const name of ['Wishlist', 'Collection']) {
    await page.goto('/search');
    await nav.getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
    await expect(nav.locator('[aria-current]')).toHaveText([name]);
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('Navigation rule 5: a new page opens at the top, and Back returns to where you were', async ({ page }) => {
  await fakeApi(page);
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 420 });  // short, so every page scrolls
  const y = () => page.evaluate(() => Math.round(window.scrollY));
  await page.goto('/collection');
  const record = page.locator('a[href^="/collection/"]:not([href*="add"])').first();
  await expect(record).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 200));
  await expect.poll(y).toBe(200);
  await record.evaluate((a: HTMLElement) => a.click());  // no scrolling into view first
  await expect(page).toHaveURL(/\/collection\/\d+$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
  expect(await y()).toBe(0);
  await page.goBack();
  await expect(record).toBeAttached();
  await expect.poll(y).toBe(200);
});
