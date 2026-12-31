import AxeBuilder from '@axe-core/playwright';
import { dropRoute, fakeApi, route } from '../test/fake-api';
import { expect, test, type Page } from '../test/fixtures';

// The shop card on every map (SPEC.md › Nearby stock rule 11, #291), at 390 and 1440 px (the two projects).
const shop = (id: number, name: string, lat: number, lng: number, extra: object = {}) => ({ listing_id: id, store_id: id, store_name: name, area: 'Chelsea',
  distance_mi: 2.1, lat, lng, phone: null, pressing_id: 1, pressing_note: '180g reissue', price: 26, condition: 'VG+', quantity: 2, freshness: 'current', last_updated_at: null, ...extra });
const NEARBY = [shop(1, 'Waxwing Records', 40.741, -74.0001), shop(2, 'Needle & Groove', 40.742, -74.0, { freshness: 'out_of_date', price: 22, quantity: 1 }),
  shop(3, 'Third Side Vinyl', 40.65, -73.9, { source: 'discogs', discogs_url: 'https://www.discogs.com/sell/item/1' })];
const phone = (page: Page) => page.viewportSize()!.width < 960;
const pin = (page: Page, n: number) => page.locator('.shop-marker').filter({ hasText: new RegExp(`^${n}$`) });
const card = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });

async function open(page: Page, stores: object[] = NEARBY) {
  await fakeApi(page);
  await page.route('**/api/albums/*/stock?*', (r) => { const q = new URL(r.request().url()).searchParams;
    return r.fulfill({ json: { album_id: 1, zip: q.get('zip'), radius_mi: Number(q.get('radius')), center_lat: 40.74, center_lng: -74, stores, nearest_outside_mi: null } }); });
  await page.goto('/albums/1/stores');
  await expect(page.locator('.shop-marker')).toHaveCount(stores.length);
  await page.evaluate(() => document.fonts.ready);
}
const inside = async (page: Page, inner: string, outer: string) => page.evaluate(([i, o]) => {
  const box = document.querySelector(o)!.getBoundingClientRect();
  const all = [...document.querySelectorAll(i)];
  return all.length > 0 && all.every((el) => { const r = el.getBoundingClientRect(); return r.left >= box.left - 1 && r.right <= box.right + 1 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1; });
}, [inner, outer]);
/** Every word on the card is inside it, on nothing else, and inside its button. */
const jumbled = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  if (document.documentElement.scrollWidth > window.innerWidth) found.push('the page scrolls sideways');
  const card = document.querySelector('.shop-popup__card')!;
  const edge = card.getBoundingClientRect();
  const texts = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  const boxes: { el: Element; r: DOMRect }[] = [];
  while (texts.nextNode()) {
    const el = texts.currentNode.parentElement!;
    if (!texts.currentNode.textContent!.trim() || el.closest('.sr-only')) continue;
    const range = document.createRange(); range.selectNodeContents(texts.currentNode);
    boxes.push({ el, r: range.getBoundingClientRect() });
  }
  for (const { el, r } of boxes) {
    const box = el.closest('.button, .tag')?.getBoundingClientRect() ?? edge;
    if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) found.push(`spills out: ${el.textContent}`);
  }
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
    if (a.el === b.el) return;
    if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 3) found.push(`overlap: ${a.el.textContent} / ${b.el.textContent}`);
  }));
  return found;
});

for (const theme of ['light', 'dark'] as const) {
  test(`#291 a pin opens its shop's card and outlines it in the list (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await open(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.store-card[aria-current]')).toHaveCount(0);
    const outline = (n: number) => pin(page, n).locator('span').evaluate((el) => getComputedStyle(el).boxShadow);
    expect(await outline(1)).toBe('none');
    const before = (await pin(page, 1).locator('span').boundingBox())!;
    await pin(page, 1).click();
    const first = card(page, 'Waxwing Records');
    for (const text of ['2.1 mi · Chelsea', '2 in stock', 'VG+ · 180g reissue', '$26.00', 'Current stock']) await expect(first.getByText(text)).toBeVisible();
    await expect(first.getByRole('link', { name: 'View shop: Waxwing Records' })).toHaveAttribute('href', '/stores/1');
    await expect(first.getByRole('link', { name: /Directions/ })).toHaveAttribute('href', /destination=40.741,-74.0001$/);
    expect(await outline(1)).toContain('255, 253, 248');  // a white outline, and only on the chosen one
    expect(await outline(2)).toBe('none');
    expect((await pin(page, 1).locator('span').boundingBox())!.width).toBeCloseTo(before.width, 0);  // no bigger than before
    await expect(page.locator('.store-card[aria-current]')).toHaveCount(1);
    await expect(page.locator('.store-card[aria-current]')).toContainText('Waxwing Records');
    for (const control of await first.locator('a, button').all()) expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await jumbled(page)).toEqual([]);
    const map = (await page.locator('.stock-map').boundingBox())!;
    const box = (await first.boundingBox())!;
    if (phone(page)) expect(box.y).toBeGreaterThanOrEqual(map.y + map.height - 1);  // under the map, never over it
    else await expect.poll(() => inside(page, '.shop-popup__card', '.stock-map')).toBe(true);

    await pin(page, 2).click();  // straight on to another
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(card(page, 'Needle & Groove').getByText(/^May be out of date/)).toBeVisible();
    await expect(card(page, 'Needle & Groove')).toContainText('$22.00?');
    await expect(page.locator('.store-card[aria-current]')).toContainText('Needle & Groove');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.store-card[aria-current], .shop-marker--chosen')).toHaveCount(0);
  });
}

test('#291 keyboard: Enter opens the card and moves to it, Escape closes it and returns to the pin', async ({ page }) => {
  await open(page);
  await pin(page, 3).focus();
  await page.keyboard.press('Enter');
  await expect(card(page, 'Third Side Vinyl')).toBeFocused();
  await expect(pin(page, 3)).toHaveAttribute('aria-expanded', 'true');
  await expect(card(page, 'Third Side Vinyl').getByRole('link', { name: 'Data provided by Discogs.' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(pin(page, 3)).toBeFocused();
});

const number = (page: Page, n: number, name: string) => page.getByRole('button', { name: `${n}. Show ${name} on the map` });
const onScreen = (page: Page, selector: string) => page.locator(selector).evaluate((el) => {
  const r = el.getBoundingClientRect(); return r.top >= -1 && r.bottom <= window.innerHeight + 1; });

for (const theme of ['light', 'dark'] as const) {
  test(`#337 a shop's number in the list chooses its pin, and the page goes to the map (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await open(page);
    const third = number(page, 3, 'Third Side Vinyl');
    await third.scrollIntoViewIfNeeded();
    if (phone(page)) await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));  // the map is off screen
    const size = (await third.boundingBox())!;
    expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(43.5);
    await third.click();
    await expect(card(page, 'Third Side Vinyl')).toBeFocused();
    await expect(pin(page, 3)).toHaveClass(/shop-marker--chosen/);
    await expect(third).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.store-card[aria-current]')).toContainText('Third Side Vinyl');
    await expect.poll(() => onScreen(page, '.stock-map')).toBe(true);
    await expect.poll(() => onScreen(page, '.shop-popup__card')).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await number(page, 1, 'Waxwing Records').click();  // straight on to another
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(card(page, 'Waxwing Records')).toBeFocused();
    await expect(page.locator('.shop-marker--chosen')).toHaveText('1');
    await expect(third).toHaveAttribute('aria-expanded', 'false');

    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('.store-card[aria-current], .shop-marker--chosen')).toHaveCount(0);
    await pin(page, 3).click();  // a pin still outlines its card
    await expect(page.locator('.store-card[aria-current]')).toContainText('Third Side Vinyl');
  });
}

test('#337 keyboard: Enter on a number opens the card, Escape goes back to the number', async ({ page }) => {
  await open(page);
  const third = number(page, 3, 'Third Side Vinyl');
  await third.focus();
  await page.keyboard.press('Enter');
  await expect(card(page, 'Third Side Vinyl')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(third).toBeFocused();
  await expect(third).toBeInViewport();
});

test('#337 a number brings a pin that was dragged out of sight back into the map', async ({ page }) => {
  await open(page);
  const map = (await page.locator('.stock-map').boundingBox())!;
  for (let i = 0; i < 3; i++) {
    await page.mouse.move(map.x + 80, map.y + 120);
    await page.mouse.down();
    await page.mouse.move(map.x + map.width - 10, map.y + 120, { steps: 5 });
    await page.mouse.up();
  }
  await expect.poll(() => inside(page, '.shop-marker', '.stock-map')).toBe(false);
  await number(page, 1, 'Waxwing Records').click();
  await expect(card(page, 'Waxwing Records')).toBeVisible();
  await expect.poll(() => inside(page, '.shop-marker--chosen', '.stock-map')).toBe(true);
});

/** Nothing is drawn over the middle of it. */
const uncovered = (target: ReturnType<Page['locator']>) => target.evaluate((el) => {
  const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });

test('#337 a number never brings its pin in under the zoom buttons', async ({ page }) => {
  await open(page);
  const map = (await page.locator('.stock-map').boundingBox())!;
  const at = (await pin(page, 1).boundingBox())!;
  await page.mouse.move(map.x + map.width - 20, map.y + 150);
  await page.mouse.down();
  await page.mouse.move(map.x + map.width - 20 - (at.x - map.x) + 10, map.y + 150 - (at.y - map.y) + 30, { steps: 5 });  // the pin goes to the top left corner
  await page.mouse.up();
  await expect.poll(() => uncovered(pin(page, 1))).toBe(false);
  await number(page, 1, 'Waxwing Records').click();
  await expect(card(page, 'Waxwing Records')).toBeFocused();
  await expect.poll(() => uncovered(pin(page, 1))).toBe(true);
});

test('#337 closing the card shows the number again, not hidden by the bottom bar', async ({ page }) => {
  test.skip(!phone(page), 'computers have no bottom bar');
  for (const height of [664, 690, 720]) {  // an iPhone's window with Safari's toolbars showing
    await page.setViewportSize({ width: 390, height });
    await open(page);
    const second = number(page, 2, 'Needle & Groove');
    await second.focus();
    await page.keyboard.press('Enter');
    await expect(card(page, 'Needle & Groove')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(second).toBeFocused();
    expect(await uncovered(second), `${height} px high`).toBe(true);
  }
});

test('#337 on a phone held sideways, a number still shows its pin', async ({ page }) => {
  test.skip(!phone(page), 'a phone case');
  await page.setViewportSize({ width: 844, height: 390 });
  await open(page);
  await number(page, 3, 'Third Side Vinyl').click();
  await expect(card(page, 'Third Side Vinyl')).toBeFocused();
  await expect.poll(() => onScreen(page, '.shop-marker--chosen')).toBe(true);
});

test('#337 a chosen shop that leaves the results and comes back is shown again', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await page.route('**/api/albums/*/stock?*', (r) => { const radius = Number(new URL(r.request().url()).searchParams.get('radius'));
    return r.fulfill({ json: { album_id: 1, zip: '10011', radius_mi: radius, center_lat: 40.74, center_lng: -74, stores: radius === 10 ? NEARBY.slice(0, 1) : NEARBY, nearest_outside_mi: null } }); });
  await pin(page, 3).click();
  await page.getByRole('button', { name: '10 mi' }).click();
  await expect(page.locator('.shop-marker')).toHaveCount(1);
  await page.getByRole('button', { name: '25 mi' }).click();
  await expect(page.locator('.shop-marker')).toHaveCount(3);
  await expect(card(page, 'Third Side Vinyl')).toBeVisible();
  expect(errors).toEqual([]);
});

test('#337 a chosen stop survives switching between the two routes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fakeApi(page);
  await page.goto('/wishlist/route?stops=most');
  const last = route.most.stops.length;
  await pin(page, last).click();
  await page.getByRole('button', { name: 'Fewest stops' }).click();
  await expect(page.locator('.shop-marker')).toHaveCount(route.fewest.stops.length);
  await page.getByRole('button', { name: 'Most wishlist finds' }).click();
  await expect(page.locator('.shop-marker')).toHaveCount(last);
  await expect(card(page, route.most.stops[last - 1].name)).toBeVisible();
  expect(errors).toEqual([]);
});

test('#337 a card keeps the focus when new results redraw the map under it', async ({ page }) => {
  await open(page);
  await page.route('**/api/albums/*/stock?*', async (r) => { await new Promise((done) => setTimeout(done, 1500));
    await r.fulfill({ json: { album_id: 1, zip: '10011', radius_mi: 50, center_lat: 40.74, center_lng: -74, stores: NEARBY, nearest_outside_mi: null } }); });
  await page.getByRole('button', { name: '50 mi' }).click();
  await number(page, 1, 'Waxwing Records').click();
  await expect(card(page, 'Waxwing Records')).toBeFocused();
  await expect(page.getByText(/^50 mi radius/)).toBeVisible();
  await expect(card(page, 'Waxwing Records')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('#337 a new radius after choosing by number leaves the focus on the radius', async ({ page }) => {
  await open(page);
  await number(page, 1, 'Waxwing Records').click();
  await expect(card(page, 'Waxwing Records')).toBeFocused();
  await page.getByRole('button', { name: '50 mi' }).click();
  await expect(page.getByText(/^50 mi radius/)).toBeVisible();
  await expect(card(page, 'Waxwing Records')).toBeVisible();
  await expect(page.getByRole('button', { name: '50 mi' })).toBeFocused();
});

test('#337 the route pages work the same way', async ({ page }) => {
  await fakeApi(page);
  for (const [path, name] of [['/wishlist/route', route.fewest.stops[1].name], ['/record-store-day/route', dropRoute.stops[1].name]] as const) {
    await page.goto(path);
    await number(page, 2, name).click();
    await expect(card(page, name)).toBeFocused();
    await expect(page.locator('.route-stop[aria-current]')).toContainText(name);
    await expect(page.locator('.shop-marker--chosen')).toHaveText('2');
    await expect.poll(() => onScreen(page, '.stock-map')).toBe(true);
    await page.keyboard.press('Escape');
    await expect(number(page, 2, name)).toBeFocused();
  }
});

test('#291 pins never cover each other, at any zoom, even at the same address', async ({ page }) => {
  await open(page, [...NEARBY, shop(4, 'Upstairs Records', 40.742, -74.0), shop(5, 'Basement Records', 40.742, -74.0)]);
  const apart = async () => {
    const at = await Promise.all((await page.locator('.shop-marker').all()).map(async (m) => (await m.boundingBox())!));
    at.forEach((a, i) => at.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(43)));
  };
  await apart();
  await expect(page.locator('.zip-center, .pin-spot, .pin-line')).toHaveCount(0);  // only shop pins and the circle
  await expect(page.locator('.search-radius')).toHaveCount(1);
  for (const name of ['Zoom in', 'Zoom in', 'Zoom out', 'Zoom out', 'Zoom out']) { await page.getByRole('button', { name }).click(); await apart(); }
  await pin(page, 5).click();
  await expect(card(page, 'Basement Records')).toBeVisible();
});

test('#291 a route shows its start: a fixed-size dot that never covers a pin', async ({ page }) => {
  await fakeApi(page);
  await page.goto('/wishlist/route');
  const start = page.locator('.zip-center');
  expect(await start.evaluate((el) => el.tagName)).toBe('DIV');  // drawn circles stretch while two fingers zoom
  expect((await start.boundingBox())!.width).toBeCloseTo(14, 0);
  const layer = (el: Element) => Number(getComputedStyle(el).zIndex);
  const dot = await start.evaluate(layer);
  for (const shop of await page.locator('.shop-marker').all()) expect(await shop.evaluate(layer)).toBeGreaterThan(dot);
});

test('#291 the map loads new parts while it is still being dragged', async ({ page }) => {
  await open(page);
  const map = (await page.locator('.stock-map').boundingBox())!;
  await page.waitForTimeout(300);
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('tiles.binhopper.test')) asked.push(r.url()); });
  await page.mouse.move(map.x + map.width - 60, map.y + 40);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) { await page.mouse.move(map.x + map.width - 60 - i * 25, map.y + 40); await page.waitForTimeout(40); }
  await expect.poll(() => asked.length).toBeGreaterThan(0);  // the button is still down
  await page.mouse.up();
});

test('#291 a new radius keeps the chosen shop if it still has it, and lets go if not; the radius button keeps the focus', async ({ page }) => {
  await open(page);
  await pin(page, 1).click();
  await expect(card(page, 'Waxwing Records')).toBeVisible();
  await page.getByRole('button', { name: '50 mi' }).click();
  await expect(page.getByText(/^50 mi radius/)).toBeVisible();
  await expect(card(page, 'Waxwing Records')).toBeVisible();
  await expect(page.getByRole('button', { name: '50 mi' })).toBeFocused();
  await page.route('**/api/albums/*/stock?*', (r) => r.fulfill({ json: { album_id: 1, zip: '10011', radius_mi: 10, center_lat: 40.74, center_lng: -74, stores: [NEARBY[2]], nearest_outside_mi: null } }));
  await page.getByRole('button', { name: '10 mi' }).click();
  await expect(page.locator('.shop-marker')).toHaveCount(1);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('#291 long names, areas and warnings stay inside the card at every width', async ({ page }) => {
  const long = { area: 'Neighborhood-of-the-Extraordinarily-Long-Name', pressing_note: 'Limited anniversary 180g translucent orange reissue, hand-numbered', condition: 'New', price: 1234.5, quantity: 12 };
  await open(page, [shop(1, 'Supercalifragilisticexpialidocious Records & Tapes of Greater Manhattan', 40.77, -74.05, { ...long, freshness: 'out_of_date', last_updated_at: '2026-11-01T00:00:00' }),
    shop(2, 'W'.repeat(60), 40.7, -73.95, { ...long, freshness: 'reported_missing', missing_reports: 3, source: 'discogs', discogs_url: 'https://www.discogs.com/sell/item/1' })]);
  for (const width of phone(page) ? [320, 360, 390, 430, 768] : [960, 1100, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const n of [1, 2]) {
      await pin(page, n).click();
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await expect(pin(page, n)).toHaveAttribute('aria-expanded', 'true');
      expect(await jumbled(page), `${width} px, shop ${n}`).toEqual([]);
      if (!phone(page)) await expect.poll(() => inside(page, '.shop-popup__card', '.stock-map'), `${width} px, shop ${n} fits on the map`).toBe(true);  // once the map has slid to make room
      await page.getByRole('button', { name: 'Close' }).click();
    }
  }
});

test('#291 the route map has the same card, and outlines the stop', async ({ page }) => {
  await fakeApi(page);
  await page.goto('/wishlist/route');
  const stop = route.fewest.stops[0];
  await pin(page, 1).click();
  const shown = card(page, stop.name);
  await expect(shown).toContainText(`Stop 1 · ${stop.leg_mi} mi from the start`);
  await expect(shown).toContainText(`${stop.finds.length} from your wishlist`);
  await expect(shown.getByRole('link', { name: /View shop/ })).toHaveAttribute('href', `/stores/${stop.store_id}`);
  await expect(page.locator('.route-stop[aria-current]')).toContainText(stop.name);
  expect(await jumbled(page)).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // With the first card open and the map at rest, the next stop can still be reached.
  await page.waitForTimeout(400);  // longer than the map's slide
  await pin(page, 2).click({ timeout: 5000 });
  await expect(page.getByRole('dialog')).toContainText('from the last stop');
  // A card can cover a pin above it; closing it uncovers that pin.
  await page.getByRole('button', { name: 'Close' }).click();
  await pin(page, 1).click({ timeout: 5000 });
  await expect(page.getByRole('dialog')).toContainText('from the start');
});

for (const edge of ['top', 'left', 'right', 'bottom'] as const) {
  test('#291 on computers the map slides so the whole card shows, even for a pin at the ' + edge, async ({ page }) => {
    test.skip(phone(page), 'phones show the card under the map');
    await open(page);
    const map = (await page.locator('.stock-map').boundingBox())!;
    const at = (await pin(page, 3).boundingBox())!;
    const x = at.x + 22, y = at.y + 22;
    const to = { top: [map.x + map.width / 2, map.y + 26], left: [map.x + 26, map.y + map.height / 2],
      right: [map.x + map.width - 26, map.y + map.height / 2], bottom: [map.x + map.width / 2, map.y + map.height - 40] }[edge];
    // An empty spot to drag from, with room to go: Firefox loses the mouse once it leaves the window.
    const from = [map.x + map.width / 2 + 60, edge === 'bottom' ? map.y + 60 : map.y + map.height - 60];
    await page.mouse.move(from[0], from[1]);
    await page.mouse.down();
    await page.mouse.move(from[0] + to[0] - x, from[1] + to[1] - y, { steps: 5 });
    await page.waitForTimeout(150);  // hold still, so the map doesn't glide on when let go
    await page.mouse.up();
    await expect.poll(async () => Math.abs((await pin(page, 3).boundingBox())!.y + 22 - to[1]), `the pin is at the ${edge}`).toBeLessThan(6);
    await pin(page, 3).click();
    await expect.poll(() => inside(page, '.shop-popup__card', '.stock-map'), `the card for a pin at the ${edge}`).toBe(true);
    expect(await inside(page, '.shop-marker--chosen', '.stock-map'), `the pin at the ${edge}`).toBe(true);
  });
}

test('#291 the Record Store Day route has the same card, and outlines the stop', async ({ page }) => {
  await fakeApi(page);
  await page.goto('/record-store-day/route');
  const stop = dropRoute.stops[0];
  await pin(page, 1).click();
  const shown = card(page, stop.name);
  await expect(shown).toContainText(`Stop 1 · ${stop.leg_mi} mi from the start`);
  await expect(shown.getByRole('link', { name: /View shop/ })).toHaveAttribute('href', `/stores/${stop.store_id}`);
  await expect(page.locator('.route-stop[aria-current]')).toContainText(stop.name);
  expect(await jumbled(page)).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.route-stop[aria-current]')).toHaveCount(0);
});
