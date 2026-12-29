import { ApiError, errorDetail } from './api';
import type { ScanMatch, ScanResult } from './api-types';
export type { ScanMatch, ScanResult } from './api-types';

/** Barcode scan rule 2: the pressings with this barcode. */
export async function lookupBarcode(code: string, signal?: AbortSignal): Promise<ScanResult> {
  const response = await fetch(`/api/barcode/${encodeURIComponent(code)}`, { credentials: 'same-origin', signal });
  if (!response.ok) throw new ApiError(response.status, errorDetail(await response.json().catch(() => ({}))) ?? "Can't reach Binhopper right now.");
  return response.json();
}

/** Reads barcodes from a video frame: the browser's own reader or the in-page one (#233). */
export interface Detector { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> }
type DetectorClass = (new (options: { formats: string[] }) => Detector) & { getSupportedFormats?: () => Promise<readonly string[]> };

export const FORMATS = ['ean_13', 'upc_a', 'ean_8', 'upc_e'];
/** How long to wait for the in-page reader to load before saying it can't. */
export const READER_TIMEOUT_MS = 20_000;

/** Whether this page can use a camera at all (needs HTTPS and a browser that offers one). */
export function cameraAvailable(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';
}

/** The browser's own reader (Chrome and Edge, Android), if it can read record barcodes. Some
 *  builds have one that reads no formats at all (Chrome on Linux, Android without Play services). */
export async function builtInReader(): Promise<Detector | null> {
  const Native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (!Native) return null;
  try {
    const supported = await Native.getSupportedFormats?.() ?? FORMATS;
    if (!FORMATS.some((f) => supported.includes(f))) return null;
    return new Native({ formats: FORMATS.filter((f) => supported.includes(f)) });
  } catch {
    return null;
  }
}

/** The in-page reader for Safari (iPhone, iPad, Mac) and Firefox: ZXing compiled to WebAssembly,
 *  loaded only when needed. Its .wasm file comes from Binhopper's own site, never a CDN, and it
 *  reads on the device: no picture is sent anywhere. */
export async function inPageReader(): Promise<Detector> {
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  const ready = prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    fireImmediately: true,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('reader timed out')), READER_TIMEOUT_MS); });
  try {
    await Promise.race([ready, late]);
  } finally {
    clearTimeout(timer);
  }
  return new BarcodeDetector({ formats: FORMATS as never[] });
}

/** The reader to use: the browser's own where it can, otherwise the in-page one. */
export async function chooseReader(): Promise<{ detector: Detector; kind: 'built-in' | 'in-page' }> {
  const own = await builtInReader();
  return own ? { detector: own, kind: 'built-in' } : { detector: await inPageReader(), kind: 'in-page' };
}

/** "VG+ media, VG sleeve" (Scan.dc.html), or null when no grades were noted. */
export function grades(copy: ScanMatch['owned'][number]): string | null {
  const parts = [copy.media_grade && `${copy.media_grade} media`, copy.sleeve_grade && `${copy.sleeve_grade} sleeve`].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

/** The back camera, sharp enough to read a barcode from where a phone can focus (6 to 8 inches).
    Phones give 640 x 480 unless asked. "ideal": a camera that can't still works. */
export const BACK_CAMERA: MediaStreamConstraints = {
  video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } };

/** Keep refocusing as the record moves, on phones that let a page ask (mostly Android). */
export async function keepFocusing(media: MediaStream): Promise<void> {
  try {
    const [track] = media.getVideoTracks();
    const can = track.getCapabilities() as { focusMode?: string[] };
    if (can.focusMode?.includes('continuous')) {
      await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] });
    }
  } catch { /* the phone focuses its own way */ }
}
