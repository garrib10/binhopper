import { describe, expect, it } from 'vitest';
import { cropFor, keepCovering, MAX_PHOTO_BYTES, photoProblem, photoUrl } from './photo';

// Profile photo helpers (#145; SPEC.md › Account settings rule 3).
const file = (type: string, bytes: number) => {
  const f = new File(['x'], 'photo', { type });
  Object.defineProperty(f, 'size', { value: bytes });
  return f;
};

describe('photoProblem', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp'])('AC-35 accepts %s', (type) => {
    expect(photoProblem(file(type, 500_000))).toBeNull();
  });

  it('AC-35 accepts exactly 10 MB', () => {
    expect(photoProblem(file('image/jpeg', MAX_PHOTO_BYTES))).toBeNull();
  });

  it.each(['image/gif', 'image/heic', 'image/svg+xml', 'application/pdf', ''])('AC-36 refuses %s', (type) => {
    expect(photoProblem(file(type, 500_000))).toBe('Choose a JPEG, PNG or WebP photo.');
  });

  it('AC-36 refuses over 10 MB and empty files', () => {
    expect(photoProblem(file('image/png', MAX_PHOTO_BYTES + 1))).toBe('That photo is over 10 MB. Choose a smaller one.');
    expect(photoProblem(file('image/png', 0))).toBe('That file is empty. Choose a JPEG, PNG or WebP photo.');
  });
});

describe('the crop', () => {
  it('AC-35 at zoom 1, centered, keeps the middle square of a wide photo', () => {
    // 600 × 400 in a 240 frame: scale 0.6, shown 360 × 240, centered at left -60.
    expect(cropFor(600, 400, 240, 1, -60, 0)).toEqual({ x: 1 / 6, y: 0, size: 1 });
  });

  it('AC-35 zooming keeps a smaller square', () => {
    const crop = cropFor(400, 400, 240, 2, -120, -120);
    expect(crop.size).toBe(0.5);
    expect(crop.x).toBeCloseTo(0.25);
    expect(crop.y).toBeCloseTo(0.25);
  });

  it('stays within 0–1 whatever it is given', () => {
    const crop = cropFor(400, 400, 240, 1, 50, -9999);
    expect(crop.x).toBe(0);
    expect(crop.y).toBe(1);
  });

  it('keeps the photo covering the frame: no gap at any edge', () => {
    // 600 × 400 at zoom 1 is 360 × 240: left can go from -120 to 0, top must stay 0.
    expect(keepCovering(600, 400, 240, 1, 30, 30)).toEqual({ left: 0, top: 0 });
    expect(keepCovering(600, 400, 240, 1, -500, -10)).toEqual({ left: -120, top: 0 });
    expect(keepCovering(600, 400, 240, 1, -40, 0)).toEqual({ left: -40, top: 0 });
  });
});

it('the photo URL changes with the version, so a new photo is never an old cached one', () => {
  expect(photoUrl(3)).toBe('/api/me/photo?v=3');
  expect(photoUrl(4)).not.toBe(photoUrl(3));
});
