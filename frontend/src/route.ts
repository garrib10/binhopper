import { ApiError, errorDetail, type Radius } from './api';
import type { CrateRoute, RouteLeftOut, RoutePlan, RouteStop } from './api-types';
export type { CrateRoute, RouteLeftOut, RoutePlan, RouteStop } from './api-types';

/** Crate-digging route (SPEC.md › Crate-digging route; #56). */
export async function fetchRoute(zip: string, radius: Radius, signal?: AbortSignal): Promise<CrateRoute> {
  const response = await fetch(`/api/me/wishlist/route?${new URLSearchParams({ zip, radius: String(radius) })}`,
    { credentials: 'same-origin', signal });
  if (!response.ok) throw new ApiError(response.status, errorDetail(await response.json().catch(() => ({}))) ?? 'Something went wrong');
  return response.json();
}

/** Google Maps with every stop in order, starting from where the phone is, like the Directions links. */
export function mapsUrl(stops: Pick<RouteStop, 'lat' | 'lng'>[]): string {
  const points = stops.map((s) => `${s.lat},${s.lng}`);
  const params = new URLSearchParams({ api: '1', travelmode: 'driving', destination: points[points.length - 1] });
  if (points.length > 1) params.set('waypoints', points.slice(0, -1).join('|'));
  return `https://www.google.com/maps/dir/?${params}`;
}

/** The two choices visit the same shops: there's nothing to choose. */
export const sameStops = (a: RoutePlan, b: RoutePlan) =>
  a.stops.length === b.stops.length && a.stops.every((s, i) => s.store_id === b.stops[i].store_id);

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function routeSummary(plan: RoutePlan, wishlistCount: number): string {
  const found = plan.stops.reduce((n, s) => n + s.finds.length, 0);
  return `${plural(plan.stops.length, 'shop')} · ${plan.total_mi} mi · ${found} of your ${plural(wishlistCount, 'wishlist record')}`;
}

const SHOWN = 5;
/** "Blue, Low and 3 more" */
export function titles(names: string[]): string {
  const more = names.length - SHOWN;
  if (more > 0) return `${names.slice(0, SHOWN).join(', ')} and ${more} more`;
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Why each other wishlist record isn't on the route, in as few lines as possible. */
export function leftOutLines(left: RouteLeftOut[], radius: number): string[] {
  const elsewhere = left.filter((l) => l.reason === 'elsewhere');
  const lines = elsewhere.slice(0, SHOWN).map((l) => `${l.title} is at ${l.store_name}, ${l.distance_mi} mi from your start.`);
  if (elsewhere.length > SHOWN) lines.push(`${elsewhere.length - SHOWN} more are at other shops within ${radius} mi.`);
  const missing = left.filter((l) => l.reason === 'missing').map((l) => l.title);
  if (missing.length) lines.push(`Reported missing from the shelf today: ${titles(missing)}.`);
  const out = left.filter((l) => l.reason === 'out_of_stock').map((l) => l.title);
  if (out.length) lines.push(`No copy that fits what you want within ${radius} mi: ${titles(out)}.`);
  return lines;
}
