import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../test/fixtures';
import { fakeApi } from '../test/fake-api';

// #74: every screen, signed in and out, at 390 and 1440 px (the two projects), light and dark:
// zero axe violations (including 4.5:1 contrast), 44 px touch targets and 16 px text boxes (#338).
const SIGNED_IN = ['/search?q=rumours', '/genres', '/search?genre=Rock&year_from=1970&year_to=1979', '/albums/1', '/artists/1',
  '/albums/1/stores', '/records/1', '/wishlist', '/wishlist/route', '/wishlist/route?stops=most', '/record-store-day', '/record-store-day?show=shops', '/record-store-day?show=list', '/record-store-day/route', '/collection', '/collection?view=list', '/collection/add', '/collection/add?record=Rumours', '/collection/add/1', '/collection/5',
  '/import', '/you/profile', '/you/settings', '/you/privacy', '/you/account', '/onboarding', '/stock/1/report',
  '/stores/9/report?album=1', '/stores/1', '/inbox', '/wishlist/7/alert', '/you/notifications', '/holds', '/holds/2', '/holds/1', '/scan', '/not-a-page'];
const SIGNED_OUT = ['/search', '/nearby', '/record-store-day', '/record-store-day/route', '/sign-in', '/create-account', '/forgot-password', '/reset-password#token=t', '/verify',
  '/privacy', '/terms', '/stores/1', '/scan'];

/** Interactive elements smaller than 44 px. Links inside running text are exempt (WCAG 2.5.8). */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const small: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('a[href], button, input:not([type=hidden]), select, textarea, [role="tab"]')) {
      const target = (el instanceof HTMLInputElement && ['checkbox', 'radio'].includes(el.type) && el.closest('label')) || el;
      const box = target.getBoundingClientRect();
      if (!box.width || !box.height || box.right < 0 || box.bottom < 0) continue;  // hidden or off screen (skip link)
      const style = getComputedStyle(el);
      const inText = el.tagName === 'A' && style.display === 'inline' && (el.parentElement?.textContent ?? '').trim() !== (el.textContent ?? '').trim();
      if (inText) continue;
      if (Math.min(box.width, box.height) < 43.5) {
        small.push(`${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}" ${Math.round(box.width)}×${Math.round(box.height)}`);
      }
    }
    return small;
  });
}

/** Text boxes and menus under 16 px: an iPhone zooms the page in when one is tapped (#338). */
async function smallText(page: Page): Promise<string[]> {
  return page.locator('input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=hidden]), select, textarea').evaluateAll((boxes) => boxes
    .map((el) => ({ id: el.id, size: parseFloat(getComputedStyle(el).fontSize) }))
    .filter(({ size }) => size < 16).map(({ id, size }) => `#${id} ${size}px`));
}

async function check(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Loading|^Searching/ })).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect.soft(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), `axe on ${path}`).toEqual([]);
  expect.soft(await smallTargets(page), `44 px targets on ${path}`).toEqual([]);
  expect.soft(await smallText(page), `16 px text boxes on ${path}`).toEqual([]);
}

for (const theme of ['light', 'dark'] as const) {
  test(`every signed-in screen passes axe, 44 px targets and 16 px text boxes (${theme})`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    for (const path of SIGNED_IN) await test.step(path, () => check(page, path));
  });

  test(`every signed-out screen passes axe, 44 px targets and 16 px text boxes (${theme})`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page, { signedIn: false });
    for (const path of SIGNED_OUT) await test.step(path, () => check(page, path));
  });
}

test('text boxes that open after a tap are 16 px too', async ({ page }) => {  // #338
  await fakeApi(page);
  const opens = [
    { path: '/search', open: [/^Show filters/, 'All genres and styles'], box: '#genre-add' },
    { path: '/wishlist', open: ['Change what you want'], box: '[id$="-price"]' },
    { path: '/stock/1/report', open: ['Different price'], box: 'input[inputmode="decimal"]' },
  ];
  for (const { path, open, box } of opens) {
    await page.goto(path);
    for (const name of open) await page.getByRole('button', { name }).click();
    await expect(page.locator(box)).toBeVisible();
    expect(await smallText(page), path).toEqual([]);
  }
});

// axe only judges this link before the map tiles load behind it, so the scans above rarely do (#215).
test("the map's credit link is underlined, not set apart by color alone", async ({ page }) => {
  await fakeApi(page);
  await page.goto('/albums/1/stores');
  await expect(page.getByRole('link', { name: 'Leaflet' })).toHaveCSS('text-decoration-line', 'underline');
});

/** Safari only tabs to links with Option+Tab (its default setting), so WebKit uses that. */
function tabKey(page: Page): string {
  return page.context().browser()?.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab';
}

/** Press Tab until `name` has focus; fail if it's never reached. Focus must always be visible. */
async function tabTo(page: Page, role: 'link' | 'button', name: string | RegExp) {
  const target = page.getByRole(role, { name }).first();
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press(tabKey(page));
    const outline = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return 'none-needed';
      const ring = (node: Element) => {
        const style = getComputedStyle(node);
        return (style.outlineStyle !== 'none' && style.outlineWidth !== '0px') || style.boxShadow !== 'none';
      };
      // A field inside a box that shows focus as a whole (the header search, the ZIP card) counts.
      const box = el.closest('.header-search, .zip-field');
      const shown = ring(el) || (box !== null && ring(box));
      return shown ? 'visible' : `missing on ${el.tagName.toLowerCase()}#${el.id}.${el.className} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`;
    });
    expect(outline, 'every focused control shows a focus outline').not.toMatch(/^missing/);
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error(`Tab never reached ${role} "${name}"`);
}

test('keyboard only: skip link, then search → album → nearby → hold or buy → got it', async ({ page }) => {
  test.setTimeout(120_000);
  await fakeApi(page);
  await page.route('**/api/me/collection/from-listing', (route) => route.fulfill({ status: 201, json: { id: 5, removed_from_wishlist: true } }));
  await page.goto('/search?q=rumours');
  await expect(page.getByRole('link', { name: /Rumours.*Fleetwood Mac/ })).toBeVisible();

  await page.keyboard.press(tabKey(page));
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press(tabKey(page));
  expect(await page.evaluate(() => !!document.activeElement?.closest('#content')), 'skip link jumps past the header').toBe(true);

  await tabTo(page, 'link', /Rumours.*Fleetwood Mac/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Rumours', level: 1 })).toBeVisible();
  await tabTo(page, 'link', /Find in stores/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: '2 stores have it' })).toBeVisible();
  await tabTo(page, 'link', 'Hold or buy: Spin Cycle Records');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Spin Cycle Records' })).toBeVisible();
  await tabTo(page, 'link', 'Call store');
  // Keep the browser from opening its phone-app dialog; the app's click handler still runs.
  await page.getByRole('link', { name: 'Call store' }).evaluate((a) => a.addEventListener('click', (e) => e.preventDefault(), { once: true }));
  await page.keyboard.press('Enter');
  await tabTo(page, 'button', "It's on my shelf, add to collection");
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Added to your collection' })).toBeVisible();
});

test('keyboard only: a jump link on You goes to its section, and the delete dialog can be cancelled', async ({ page }) => {
  await fakeApi(page);
  await page.goto('/you/profile');
  await tabTo(page, 'link', /^Account$/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Account' })).toBeFocused();
  await tabTo(page, 'button', 'Delete account…');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alertdialog', { name: 'Delete your account?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Keep account' })).toBeFocused();  // the safe choice first
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});
