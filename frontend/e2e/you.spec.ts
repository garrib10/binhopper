import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../test/fixtures';
import { openYou } from '../test/account';

const account = { id: 1, username: 'crate_digger', email: 'collector@example.com', email_verified: true, sign_in_methods: ['password'] };

async function fakeApi(page: Page) {
  let settings = { username: 'crate_digger', email: 'collector@example.com', sign_in_methods: ['password'], home_zip: '10011',
    default_radius_mi: 25, theme: 'system', use_current_location: false, privacy_profile: 'private', privacy_collection: 'private',
    privacy_wishlist: 'private', favorite_genres: ['Rock'], genres: ['Rock', 'Jazz', 'Soul & Funk', 'Hip-Hop', 'Electronic', 'Folk'] };
  const state = { deleted: false };
  await page.route('**/api/auth/me', (route) => route.fulfill(state.deleted ? { status: 401, json: {} } : { json: account }));
  await page.route('**/api/me/wishlist/albums', (route) => route.fulfill({ json: { album_ids: [] } }));
  await page.route('**/api/me', (route) => { state.deleted = true; return route.fulfill({ status: 204 }); });
  await page.route('**/api/me/settings', (route) => {
    if (route.request().method() === 'PATCH') settings = { ...settings, ...route.request().postDataJSON() };
    return route.fulfill({ json: settings });
  });
  return state;
}

const SECTIONS = ['Profile', 'Settings', 'Notifications', 'Privacy', 'Account'];

for (const theme of ['light', 'dark'] as const) {
  test(`#308 You: every section on one page passes axe and keeps 44 px targets (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await fakeApi(page);
    await page.goto('/search');
    await openYou(page);
    for (const name of SECTIONS) await expect(page.getByRole('region', { name })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    for (const control of await page.getByRole('main').locator('button, a').filter({ visible: true }).all()) {
      expect((await control.boundingBox())!.height, await control.textContent() ?? '').toBeGreaterThanOrEqual(43.5);
    }
  });
}

/** Words cut off, spilling out of their card, or sitting on top of each other. */
const jumbled = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  const main = document.querySelector('main')!;
  if (document.documentElement.scrollWidth > window.innerWidth) found.push('the page scrolls sideways');
  const words = [...main.querySelectorAll<HTMLElement>('*')].filter((el) => !el.closest('.sr-only, .you-jumps')
    && [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim()));
  const boxes = words.map((el) => { const r = document.createRange(); r.selectNodeContents(el); return { el, r: r.getBoundingClientRect() }; }).filter(({ r }) => r.width > 0);
  for (const { el, r } of boxes) {
    const card = el.closest('.you-section, .you-identity')?.getBoundingClientRect();
    if (card && (r.left < card.left - 1 || r.right > card.right + 1 || r.bottom > card.bottom + 1)) found.push(`outside its card: ${el.textContent}`);
    const button = el.closest('button, a.button')?.getBoundingClientRect();
    if (button && (r.left < button.left - 1 || r.right > button.right + 1 || r.top < button.top - 1 || r.bottom > button.bottom + 1)) found.push(`outside its button: ${el.textContent}`);
  }
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
    if (a.el.contains(b.el) || b.el.contains(a.el)) return;
    if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 3) found.push(`on top of each other: ${a.el.textContent} / ${b.el.textContent}`);
  }));
  return found;
});

test('#308 long names, addresses and messages stay inside their cards at every width', async ({ page }) => {
  await fakeApi(page);
  const long = { username: 'w'.repeat(30), email: `${'long-address-'.repeat(6)}@example-record-collectors.com` };
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { ...account, ...long } }));
  await page.route('**/api/me/settings', (route) => route.request().method() === 'PATCH' ? route.fulfill({ status: 500, json: {} })
    : route.fulfill({ json: { username: long.username, email: long.email, photo: null, sign_in_methods: ['password', 'google'], home_zip: '10011', default_radius_mi: 100,
      theme: 'system', use_current_location: false, privacy_profile: 'private', privacy_collection: 'private', privacy_wishlist: 'private', favorite_genres: [],
      genres: ['Folk, World, & Country', 'Funk / Soul', 'Stage & Screen', 'Hip Hop', 'Electronic', 'Rock'], notify_frequency: 'digest', notify_stock: true, notify_price: true, notify_stores: true, notify_holds: true } }));
  await page.route('**/api/auth/sign-out', (route) => route.abort());
  const phone = page.viewportSize()!.width < 900;
  for (const width of phone ? [320, 360, 390, 430, 600, 768] : [900, 1024, 1199, 1200, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/you');
    await expect(page.getByRole('region', { name: 'Account' })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await jumbled(page), `${width} px`).toEqual([]);
    // The delete question open, both form errors, and each one-tap error in turn (the next tap clears it).
    const main = page.getByRole('main');
    await main.getByRole('button', { name: 'Delete account…' }).click();
    await main.getByRole('button', { name: 'Save username' }).click();
    await main.getByRole('button', { name: 'Save ZIP' }).click();
    const group = (name: string) => main.getByRole('group', { name });
    for (const control of [group('Default radius').getByRole('button', { name: '50 mi' }), group('My collection').getByRole('button', { name: 'Everyone' }),
      main.getByRole('button', { name: 'Sign out' })]) {
      await control.click();
      await expect(main.getByRole('alert')).toHaveCount(3);
      expect(await jumbled(page), `${width} px, with messages`).toEqual([]);
    }
  }
});

test('#308 the jump links go to each section, and follow along as you scroll', async ({ page }) => {
  await fakeApi(page);
  await page.goto('/you');
  const jumps = page.getByRole('navigation', { name: 'On this page' });
  const current = jumps.locator('[aria-current]');
  await expect(current).toHaveText('Profile');
  for (const name of [...SECTIONS].reverse()) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await jumps.getByRole('link', { name }).click();
    await expect(page).toHaveURL(new RegExp(`/you/${name.toLowerCase()}$`));
    await expect(page.getByRole('heading', { name, exact: true })).toBeFocused();  // the jump is done, and the keyboard goes on from here
    await expect(page.getByRole('heading', { name, exact: true })).toBeInViewport();
    await expect(current).toHaveText(name);
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(current).toHaveText('Account');
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(current).toHaveText('Profile');
});

test('#308 coming Back to You keeps your place instead of jumping again', async ({ page }) => {
  await fakeApi(page);
  await page.goto('/you/settings');
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeInViewport();
  const terms = page.getByRole('main').getByRole('link', { name: /Terms of Use/ });
  await terms.scrollIntoViewIfNeeded();
  await terms.click();
  await expect(page).toHaveURL(/\/terms$/);
  await page.goBack();
  await expect(terms).toBeInViewport();
});

test('AC-14 "Match system" follows the device; Dark in You › Settings sticks', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await fakeApi(page);
  await page.goto('/you/settings');
  const appearance = page.getByRole('group', { name: 'Appearance' });
  await expect(appearance.getByRole('button', { name: 'Match system' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./);
  await page.emulateMedia({ colorScheme: 'light' });
  await appearance.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('AC-15 deleting the account asks first, then signs you out', async ({ page }) => {
  const state = await fakeApi(page);
  await page.goto('/you/account');
  await page.getByRole('button', { name: 'Delete account…' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Delete your account?' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Delete forever' }).click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  expect(state.deleted).toBe(true);
});

test('choice controls in Settings and Privacy stay one touch target tall', async ({ page }) => {
  await fakeApi(page);
  for (const tab of ['settings', 'privacy']) {
    await page.goto(`/you/${tab}`);
    const groups = page.getByRole('main').locator('.segmented');
    await expect(groups.first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);  // measured in the real font, not the wider fallback
    for (const group of await groups.all()) {
      const box = (await group.boundingBox())!;
      expect(box.height, `${tab}: ${await group.getAttribute('aria-label') ?? await group.getAttribute('aria-labelledby')}`).toBeLessThan(64);
    }
  }
});

test('#238, #308: each section has its own link, which opens it in view', async ({ page }) => {
  await fakeApi(page);
  for (const name of SECTIONS) {
    await page.goto(`/you/${name.toLowerCase()}`);
    await expect(page.getByRole('heading', { name, exact: true })).toBeInViewport();
    await expect(page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name })).toHaveAttribute('aria-current', 'location');
  }
});

test('#268 signing out from You › Account: a failure says so and stays; success goes to Search, not Sign in', async ({ page }) => {
  await fakeApi(page);
  let fail = true;
  await page.route('**/api/auth/sign-out', (route) => (fail ? route.abort() : route.fulfill({ status: 204 })));
  const visited: string[] = [];
  page.on('framenavigated', (frame) => visited.push(new URL(frame.url()).pathname));
  await page.goto('/you/account');
  const signOut = page.getByRole('main').getByRole('button', { name: 'Sign out' });
  await signOut.click();
  await expect(page.getByRole('alert')).toHaveText("Couldn't sign out. Try again.");
  await expect(page).toHaveURL(/\/you\/account$/);
  fail = false;
  await signOut.click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  expect(visited).not.toContain('/sign-in');
});
