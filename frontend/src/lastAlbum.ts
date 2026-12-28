/** The last album opened on this device, so the Nearby tab opens its nearby stock (SPEC.md ›
 *  Nearby stock rule 10; #258). Only on the device, never sent; forgotten on sign-out. */
export interface LastAlbum { id: number; title: string; artist: string }
const KEY = 'binhopper.lastAlbum';

export function loadLastAlbum(): LastAlbum | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (saved && Number.isInteger(saved.id) && saved.id > 0 && typeof saved.title === 'string' && typeof saved.artist === 'string') {
      return { id: saved.id, title: saved.title, artist: saved.artist };
    }
  } catch { /* Storage can be unavailable in private browsers. */ }
  return null;
}

export function saveLastAlbum({ id, title, artist }: LastAlbum) {
  try { localStorage.setItem(KEY, JSON.stringify({ id, title, artist })); } catch { /* Optional persistence. */ }
}

export function forgetLastAlbum() {
  try { localStorage.removeItem(KEY); } catch { /* Nothing was saved. */ }
}
