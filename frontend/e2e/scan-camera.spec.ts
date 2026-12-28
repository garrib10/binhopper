import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../test/fixtures';
import { fakeApi } from '../test/fake-api';

// Barcode camera in every browser (#233; SPEC.md › Barcode scan rule 1). Runs in Chromium, WebKit
// (Safari, iPhone) and Firefox. The camera is a canvas showing a real UPC-A barcode, so the real
// in-page reader (ZXing in WebAssembly) has to decode it; nothing about reading is mocked.
const barcode = `data:image/png;base64,${readFileSync(new URL('../test/barcode-012345678905.png', import.meta.url)).toString('base64')}`;

type Camera = 'barcode' | 'far' | 'blank' | 'denied' | 'none';
type Reader = 'none' | 'built-in';

async function setUp(page: Page, camera: Camera, reader: Reader = 'none') {
  await page.addInitScript(({ image, camera, reader }) => {
    const w = window as unknown as Record<string, unknown>;
    // Which reader the browser has: none (Safari, Firefox; Chromium's real one is removed too),
    // or a built-in one (as on Chrome for Android), faked so it behaves the same everywhere.
    if (reader === 'none') {
      Object.defineProperty(window, 'BarcodeDetector', { configurable: true, value: undefined });
    } else {
      w.BarcodeDetector = class {
        static async getSupportedFormats() { return ['ean_13', 'upc_a']; }
        async detect() { w.__builtInReads = ((w.__builtInReads as number) ?? 0) + 1; return [{ rawValue: '012345678905' }]; }
      };
    }
    if (camera === 'none') {
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
      return;
    }
    const devices = navigator.mediaDevices ?? {};
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: devices });
    (devices as MediaDevices).getUserMedia = async (asked?: MediaStreamConstraints) => {
      if (camera === 'denied') throw new DOMException('Permission denied', 'NotAllowedError');
      const canvas = document.createElement('canvas');
      // Like a phone: 640 x 480 unless the page asks for more.
      const video = (asked?.video ?? {}) as { width?: { ideal?: number }; height?: { ideal?: number } };
      const [width, height] = camera === 'far' ? [video.width?.ideal ?? 640, video.height?.ideal ?? 480] : [640, 480];
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d')!;
      const picture = new Image();
      picture.src = image;
      if (camera === 'barcode' || camera === 'far') await picture.decode();
      const draw = () => {  // a steady picture, like a phone held over the back sleeve
        context.fillStyle = '#f4efe6';
        context.fillRect(0, 0, width, height);
        if (camera === 'barcode') context.drawImage(picture, 42, 120);
        // Held about 8 inches away, a barcode fills only some 15% of the picture's width.
        const w = width * 0.15;
        if (camera === 'far') context.drawImage(picture, width * 0.4, height * 0.4, w, w * picture.height / picture.width);
      };
      draw();
      setInterval(draw, 100);
      return canvas.captureStream(10);
    };
  }, { image: barcode, camera, reader });
  await fakeApi(page);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  return requests;
}

/** Requests to other sites, apart from the app's web fonts (Google Fonts, on every page). */
const otherSites = (requests: string[], page: Page) => {
  const own = new URL(page.url()).origin;
  return requests.filter((u) => !u.startsWith(own) && !u.startsWith('data:') && !u.startsWith('blob:')
    && !/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u));
};

test('AC-39 no built-in reader (Safari, iPhone, Firefox): the camera reads a real barcode on the device', async ({ page }) => {
  const requests = await setUp(page, 'barcode');
  await page.goto('/scan');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByText('Match found')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('article', { name: 'Rumours' })).toContainText('180g reissue');
  // The reader's file came from Binhopper itself; nothing went to a CDN or anywhere else.
  expect(requests.some((u) => /\/zxing_reader[^/]*\.wasm/.test(u))).toBe(true);
  expect(otherSites(requests, page)).toEqual([]);
  // Only the digits were looked up, and the camera stopped once it had them.
  // ZXing reports a UPC-A in its 13-digit EAN form; the API counts both as the same (rule 2).
  expect(requests.filter((u) => u.includes('/api/barcode/')).map((u) => u.split('/').pop())).toEqual(['0012345678905']);
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('AC-39 the barcode reads from a distance the camera can focus at, without filling the box', async ({ page }) => {
  await setUp(page, 'far');
  await page.goto('/scan');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByText('Match found')).toBeVisible({ timeout: 20_000 });
});

test('AC-39 with a built-in reader (Chrome, Android): it is used, and the in-page reader never loads', async ({ page }) => {
  const requests = await setUp(page, 'barcode', 'built-in');
  await page.goto('/scan');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByText('Match found')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __builtInReads: number }).__builtInReads)).toBeGreaterThan(0);
  expect(requests.some((u) => u.includes('zxing_reader'))).toBe(false);
});

test('AC-40 nothing readable in view: it keeps looking, sends nothing, and Stop camera stops', async ({ page }) => {
  const requests = await setUp(page, 'blank');
  await page.goto('/scan');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const hint = page.getByText("Hold your phone 6 to 8 inches away. The barcode doesn't need to fill the box.");
  await expect(hint).toBeVisible({ timeout: 20_000 });
  const [box, text] = [await page.locator('.scan-frame').boundingBox(), await hint.boundingBox()];
  expect(text!.y).toBeGreaterThanOrEqual(box!.y + box!.height);  // below the box, not over it
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.waitForTimeout(1500);  // several frames
  expect(requests.some((u) => u.includes('/api/barcode/'))).toBe(false);
  await page.getByRole('button', { name: 'Stop camera' }).click();
  await expect(page.getByText('The camera is off')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeVisible();
});

test('AC-40 camera permission refused: says how to allow it, and typing still works', async ({ page }) => {
  await setUp(page, 'denied');
  await page.goto('/scan');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('alert')).toContainText("Binhopper can't use the camera. Allow it in your browser's settings");
  await page.getByLabel('Or type the barcode').fill('012345678905');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByText('Match found')).toBeVisible();
});

test("AC-40 the reader won't load (offline, blocked): says so, turns the camera off, typing still works", async ({ page }) => {
  await setUp(page, 'barcode');
  await page.route(/zxing_reader[^/]*\.wasm/, (route) => route.abort());
  await page.goto('/scan');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('alert')).toContainText("The barcode reader didn't load.", { timeout: 25_000 });
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeEnabled();
  await expect(page.getByText('The camera is off')).toBeVisible();
  await page.getByLabel('Or type the barcode').fill('012345678905');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByText('Match found')).toBeVisible();
});

test('AC-40 no camera at all (no camera API, or not HTTPS): typing only, and it says why', async ({ page }) => {
  await setUp(page, 'none');
  await page.goto('/scan');
  await expect(page.getByText("This browser can't use a camera here. Type the numbers under the bars instead.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start camera' })).toHaveCount(0);
  await page.getByLabel('Barcode').fill('012345678905');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByText('Match found')).toBeVisible();
});
