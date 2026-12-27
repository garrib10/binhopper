import { ApiError, errorDetail } from './api';
import { CSRF_HEADER } from './auth';

/** Profile photos (SPEC.md › Account settings rule 3; #145). The API re-checks all of this. */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MIN_PHOTO_SIDE = 64;

/** The square to keep: x, y are its top-left as fractions of the photo's width and height;
 *  size is its side as a fraction of the photo's shorter side. */
export interface Crop { x: number; y: number; size: number }

/** The photo's address; the version changes with every new photo, so browsers never show an old one. */
export const photoUrl = (version: number) => `/api/me/photo?v=${version}`;

/** Why a chosen file can't be used, before uploading it; null when it looks fine. */
export function photoProblem(file: File): string | null {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return 'Choose a JPEG, PNG or WebP photo.';
  if (file.size === 0) return 'That file is empty. Choose a JPEG, PNG or WebP photo.';
  if (file.size > MAX_PHOTO_BYTES) return 'That photo is over 10 MB. Choose a smaller one.';
  return null;
}

export async function uploadPhoto(file: File, crop: Crop): Promise<number> {
  const params = new URLSearchParams({ x: crop.x.toFixed(4), y: crop.y.toFixed(4), size: crop.size.toFixed(4) });
  const response = await fetch(`/api/me/photo?${params}`, {
    method: 'PUT', credentials: 'same-origin', headers: { ...CSRF_HEADER, 'Content-Type': file.type }, body: file,
  });
  if (!response.ok) {
    const detail = errorDetail(await response.json().catch(() => ({})));
    throw new ApiError(response.status, detail ?? "Couldn't save your photo. Try again.");
  }
  return (await response.json()).photo;
}

export async function removePhoto(): Promise<void> {
  const response = await fetch('/api/me/photo', { method: 'DELETE', credentials: 'same-origin', headers: { ...CSRF_HEADER } });
  if (!response.ok) throw new ApiError(response.status, "Couldn't remove your photo. Try again.");
}

/** The crop for a photo of `width` × `height` shown in a square `frame` px wide, zoomed by
 *  `zoom` (1 = the shorter side fills the frame) and moved so its top-left sits at
 *  (`left`, `top`) px from the frame's top-left (both ≤ 0). */
export function cropFor(width: number, height: number, frame: number, zoom: number, left: number, top: number): Crop {
  const scale = (frame / Math.min(width, height)) * zoom;
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return { x: clamp(-left / scale / width), y: clamp(-top / scale / height), size: clamp(1 / zoom) };
}

/** Keep the photo covering the whole frame: its top-left can't move right of or below the
 *  frame's, nor so far that an edge shows. */
export function keepCovering(width: number, height: number, frame: number, zoom: number, left: number, top: number) {
  const scale = (frame / Math.min(width, height)) * zoom;
  return {
    left: Math.min(0, Math.max(frame - width * scale, left)),
    top: Math.min(0, Math.max(frame - height * scale, top)),
  };
}
