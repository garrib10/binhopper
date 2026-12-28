import { ApiError, errorDetail } from './api';
import { CSRF_HEADER, sendJson } from './auth';
import { AlreadyOwned, changed, type Copy, type WishlistEffect } from './collection';
import type { HoldCount, HoldList, HoldView } from './api-types';
export type { HoldList, HoldView } from './api-types';

/** How long the shop agreed to hold it (Holds rule 1). */
export const HOLD_LENGTHS = [[24, '1 day'], [48, '2 days'], [72, '3 days'], [168, '1 week']] as const;
export type HoldHours = typeof HOLD_LENGTHS[number][0];

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api${path}`, { credentials: 'same-origin', signal });
  if (!response.ok) throw new ApiError(response.status, errorDetail(await response.json().catch(() => ({}))) ?? "Can't reach Binhopper right now.");
  return response.json();
}

export const fetchHolds = (signal?: AbortSignal) => getJson<HoldList>('/me/holds', signal);
export const fetchHold = (id: number, signal?: AbortSignal) => getJson<HoldView>(`/me/holds/${id}`, signal);
export const fetchHoldCount = (signal?: AbortSignal) => getJson<HoldCount>('/me/holds/count', signal);
export const createHold = (listingId: number, hours: HoldHours) => sendJson<HoldView>('POST', '/me/holds', { listing_id: listingId, hours });
export const extendHold = (id: number) => sendJson<HoldView>('POST', `/me/holds/${id}/extend`, { hours: 24 });
export const holdAgain = (id: number) => sendJson<HoldView>('POST', `/me/holds/${id}/again`);
export const cancelHold = (id: number) => sendJson<HoldView>('POST', `/me/holds/${id}/cancel`);

/** Picked up: the copy goes into the collection, like "Got it?" (Holds rule 6). */
export async function pickedUp(id: number, anotherCopy = false): Promise<{ hold: HoldView; copy: Copy & WishlistEffect }> {
  const response = await fetch(`/api/me/holds/${id}/picked-up`, {
    method: 'POST', credentials: 'same-origin', headers: { ...CSRF_HEADER, 'Content-Type': 'application/json' },
    body: JSON.stringify({ another_copy: anotherCopy }),
  });
  const body = await response.json().catch(() => ({}));
  if (response.status === 409 && body.detail?.copies) throw new AlreadyOwned(body.detail.copies);
  if (!response.ok) throw new ApiError(response.status, errorDetail(body) ?? 'Something went wrong. Try again.');
  return { hold: body.hold, copy: changed(body.copy) };
}

const utc = (iso: string) => Date.parse(iso.endsWith('Z') ? iso : `${iso}Z`);

/** "Fri, Dec 18, 6 pm" in the collector's own time zone. With the date, because a hold can last
    two weeks and past ones stay listed. */
export function heldUntil(iso: string): string {
  const d = new Date(utc(iso));
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(d);
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: d.getMinutes() ? '2-digit' : undefined })
    .format(d).replace(' AM', ' am').replace(' PM', ' pm');
  return `${day}, ${time}`;
}

/** "1 day 4 hr left", "3 hr left", "Under an hour left". */
export function timeLeft(iso: string, now = Date.now()): string {
  const hours = Math.floor((utc(iso) - now) / 3_600_000);
  if (hours < 1) return 'Under an hour left';
  const days = Math.floor(hours / 24), rest = hours % 24;
  if (!days) return `${hours} hr left`;
  return `${days} day${days === 1 ? '' : 's'}${rest ? ` ${rest} hr` : ''} left`;
}

/** "Mar 2" for the Past list. */
export const shortDate = (iso: string) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(utc(iso)));
