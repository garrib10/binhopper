import { ApiError, errorDetail } from './api';
import type { ScanMatch, ScanResult } from './api-types';
export type { ScanMatch, ScanResult } from './api-types';

/** Barcode scan rule 2: the pressings with this barcode. */
export async function lookupBarcode(code: string, signal?: AbortSignal): Promise<ScanResult> {
  const response = await fetch(`/api/barcode/${encodeURIComponent(code)}`, { credentials: 'same-origin', signal });
  if (!response.ok) throw new ApiError(response.status, errorDetail(await response.json().catch(() => ({}))) ?? "Can't reach Binhopper right now.");
  return response.json();
}

/** The browser's own barcode reader (Chrome, Edge, Android). Safari and Firefox don't have one yet. */
interface Detector { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> }
type DetectorClass = new (options: { formats: string[] }) => Detector;

export function barcodeDetector(): Detector | null {
  const Ctor = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (!Ctor || !navigator.mediaDevices?.getUserMedia) return null;
  return new Ctor({ formats: ['ean_13', 'upc_a', 'ean_8', 'upc_e'] });
}

/** "VG+ media, VG sleeve" (Scan.dc.html), or null when no grades were noted. */
export function grades(copy: ScanMatch['owned'][number]): string | null {
  const parts = [copy.media_grade && `${copy.media_grade} media`, copy.sleeve_grade && `${copy.sleeve_grade} sleeve`].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}
