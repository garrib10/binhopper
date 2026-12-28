import { ApiError, errorDetail, type Radius } from './api';
import { sendJson } from './auth';
import type { DropDayAnswer, DropDayView, DropPlan, DropRoute, DropReleaseView, DropShopView } from './api-types';
export type { DropDayView, DropPlan, DropRoute, DropReleaseView, DropShopView, DropStop } from './api-types';

/** Record Store Day (SPEC.md › Record Store Day; #57). */
async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/drop-day${path}`, { credentials: 'same-origin', signal });
  if (!response.ok) throw new ApiError(response.status, errorDetail(await response.json().catch(() => ({}))) ?? 'Something went wrong');
  return response.json();
}
const place = (zip: string, radius: Radius) => new URLSearchParams({ zip, radius: String(radius) });
export const fetchDropDay = (signal?: AbortSignal) => get<DropDayAnswer>('', signal);
export const fetchDropPlan = (zip: string, radius: Radius, signal?: AbortSignal) => get<DropPlan>(`/plan?${place(zip, radius)}`, signal);
export const fetchDropRoute = (zip: string, radius: Radius, signal?: AbortSignal) => get<DropRoute>(`/route?${place(zip, radius)}`, signal);
export const savePick = (id: number, on: boolean) => sendJson<void>(on ? 'POST' : 'DELETE', `/me/drop-day/picks/${id}`);

/** The day in the visitor's own calendar, never shifted by a time zone. */
const local = (day: string) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); };
/** Whole days from today: 0 on the day, negative once it's over here. */
export function daysTo(day: string, now = new Date()): number {
  return Math.round((local(day).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
}
export const dayLabel = (day: string) => local(day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
export const countdown = (days: number) => days <= 0 ? 'Today' : days === 1 ? '1 day to go' : `${days} days to go`;
/** Still to come, or today, where the visitor is. */
export const isOn = (day: DropDayView | null | undefined): day is DropDayView => !!day && daysTo(day.day) >= 0;

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Every word somewhere in the artist or title, whatever the accents and capitals. */
export function findReleases(releases: DropReleaseView[], query: string): DropReleaseView[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return releases.filter((r) => { const text = plain(`${r.artist} ${r.title}`); return words.every((w) => text.includes(w)); });
}

/** What a shop has said about your picks, and never more than that. */
export function expectsLine(shop: Pick<DropShopView, 'expects'>, picks: number[]): string {
  if (shop.expects === null) return 'Stock not shared yet';
  const yours = shop.expects.filter((id) => picks.includes(id)).length;
  if (yours) return `Expects ${yours} of your picks`;
  if (picks.length) return "Hasn't said it expects your picks";
  return shop.expects.length ? `Expects ${shop.expects.length} ${shop.expects.length === 1 ? 'release' : 'releases'} on the list` : 'Expects none of the releases on the list';
}

const KEY = 'binhopper.dropDay';
/** The last answer on this device, so Search opens with the card in place instead of moving when it arrives. */
export function rememberedDropDay(): DropDayView | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return typeof saved?.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(saved.day) && typeof saved.name === 'string' && isOn(saved) ? saved : null;
  } catch { return null; }
}
export function rememberDropDay(day: DropDayView | null) {
  try { if (day) localStorage.setItem(KEY, JSON.stringify(day)); else localStorage.removeItem(KEY); } catch { /* Optional. */ }
}
