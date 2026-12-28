import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Which barcode reader each kind of browser gets (#233; SPEC.md › Barcode scan rule 1).
const ponyfill = vi.hoisted(() => ({
  prepare: vi.fn(),
  constructed: [] as unknown[],
}));
vi.mock('barcode-detector/ponyfill', () => ({
  prepareZXingModule: ponyfill.prepare,
  BarcodeDetector: class {
    constructor(options: unknown) { ponyfill.constructed.push(options); }
    detect = vi.fn();
  },
}));
vi.mock('zxing-wasm/reader/zxing_reader.wasm?url', () => ({ default: '/assets/zxing_reader-abc123.wasm' }));

const { builtInReader, cameraAvailable, keepFocusing, chooseReader, inPageReader, READER_TIMEOUT_MS } = await import('./scan');

function nativeReader(formats: readonly string[] | (() => Promise<never>)) {
  const made: unknown[] = [];
  const Native = class {
    static getSupportedFormats = typeof formats === 'function' ? formats : async () => formats;
    constructor(options: unknown) { made.push(options); }
    detect = vi.fn();
  };
  vi.stubGlobal('BarcodeDetector', Native);
  return made;
}

beforeEach(() => {
  ponyfill.prepare.mockReset().mockResolvedValue({});
  ponyfill.constructed.length = 0;
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('the browser’s own reader', () => {
  it('AC-39 Chrome and Android: used when it reads record barcodes, asking only for formats it has', async () => {
    const made = nativeReader(['qr_code', 'ean_13', 'upc_a']);
    expect(await builtInReader()).not.toBeNull();
    expect(made).toEqual([{ formats: ['ean_13', 'upc_a'] }]);
  });

  it('AC-39 Safari and Firefox: there is none', async () => {
    expect(await builtInReader()).toBeNull();
  });

  it('AC-40 one that reads no record barcodes (Chrome on Linux, Android without Play services) is skipped', async () => {
    nativeReader(['qr_code']);
    expect(await builtInReader()).toBeNull();
    nativeReader([]);
    expect(await builtInReader()).toBeNull();
  });

  it('AC-40 one that fails when asked what it reads is skipped', async () => {
    nativeReader(() => Promise.reject(new Error('not supported')));
    expect(await builtInReader()).toBeNull();
  });
});

describe('the in-page reader', () => {
  it('AC-39 loads its .wasm from Binhopper’s own files, never a CDN', async () => {
    await inPageReader();
    const { overrides, fireImmediately } = ponyfill.prepare.mock.calls[0][0];
    expect(fireImmediately).toBe(true);
    expect(overrides.locateFile('zxing_reader.wasm', 'https://fastly.jsdelivr.net/npm/zxing-wasm/')).toBe('/assets/zxing_reader-abc123.wasm');
    expect(ponyfill.constructed).toEqual([{ formats: ['ean_13', 'upc_a', 'ean_8', 'upc_e'] }]);
  });

  it('AC-40 a reader that fails to load says so (the page then offers typing)', async () => {
    ponyfill.prepare.mockRejectedValue(new Error('failed to fetch wasm'));
    await expect(inPageReader()).rejects.toThrow('failed to fetch wasm');
  });

  it('AC-40 a reader that never finishes loading gives up instead of spinning forever', async () => {
    vi.useFakeTimers();
    ponyfill.prepare.mockReturnValue(new Promise(() => {}));
    const loading = inPageReader();
    const settled = expect(loading).rejects.toThrow('reader timed out');
    while (!ponyfill.prepare.mock.calls.length) await vi.advanceTimersByTimeAsync(0);  // the module has loaded
    await vi.advanceTimersByTimeAsync(READER_TIMEOUT_MS - 1);
    expect(ponyfill.prepare).toHaveBeenCalledTimes(1);  // still waiting just before the limit
    await vi.advanceTimersByTimeAsync(1);
    await settled;
  });
});

describe('choosing', () => {
  it('AC-39 prefers the browser’s own reader and doesn’t load the in-page one', async () => {
    nativeReader(['ean_13']);
    expect((await chooseReader()).kind).toBe('built-in');
    expect(ponyfill.prepare).not.toHaveBeenCalled();
  });

  it('AC-39 falls back to the in-page reader everywhere else', async () => {
    expect((await chooseReader()).kind).toBe('in-page');
    nativeReader([]);
    expect((await chooseReader()).kind).toBe('in-page');
  });
});

describe('the camera', () => {
  it('AC-40 is available only where the browser offers one (HTTPS, a camera API)', () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    expect(cameraAvailable()).toBe(false);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } });
    expect(cameraAvailable()).toBe(true);
    if (original) Object.defineProperty(navigator, 'mediaDevices', original);
    else Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
  });

  it('AC-39 keeps refocusing where the phone allows it, and carries on where it does not', async () => {
    const track = (focusMode?: string[]) => ({ getCapabilities: () => ({ focusMode }), applyConstraints: vi.fn().mockResolvedValue(undefined) });
    const media = (t: unknown) => ({ getVideoTracks: () => [t] }) as unknown as MediaStream;
    const [android, iphone] = [track(['manual', 'continuous']), track()];
    await keepFocusing(media(android));
    expect(android.applyConstraints).toHaveBeenCalledWith({ advanced: [{ focusMode: 'continuous' }] });
    await keepFocusing(media(iphone));
    expect(iphone.applyConstraints).not.toHaveBeenCalled();
    await expect(keepFocusing(media({}))).resolves.toBeUndefined();  // no getCapabilities at all
  });
});
