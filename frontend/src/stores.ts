import { sendJson } from './auth';
import { getCatalog } from './catalog';
import type { StoreProfile } from './api-types';
export type { StoreProfile, StoreRecord } from './api-types';

export const fetchStore = (id: number, zip?: string, signal?: AbortSignal) =>
  getCatalog<StoreProfile>(`/stores/${id}${zip ? `?zip=${zip}` : ''}`, signal);
export const follow = (id: number) => sendJson<void>('POST', `/me/follows/${id}`);
export const unfollow = (id: number) => sendJson<void>('DELETE', `/me/follows/${id}`);

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** "9 pm", "10:30 am" from "21:00". */
export function clock(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const hour = h % 12 || 12;
  return `${hour}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h % 24 < 12 ? 'am' : 'pm'}`;
}

/** Today's line (Store profiles rule 1), in the visitor's own time: shops are local to them. */
export function todayLine(week: string[][][] | null | undefined, at = new Date()): string | null {
  if (!week) return null;
  const day = (at.getDay() + 6) % 7;  // Monday first, like the API
  const now = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const ranges = week[day];
  if (!ranges.length) return 'Closed today';
  const open = ranges.find(([from, to]) => from <= now && now < to);
  if (open) return `Open until ${clock(open[1])}`;
  const later = ranges.find(([from]) => now < from);
  return later ? `Opens at ${clock(later[0])}` : 'Closed now';
}

/** "Monday: 11 am–7 pm" rows for the week. */
export function weekRows(week: string[][][]): { day: string; hours: string }[] {
  return week.map((ranges, i) => ({ day: DAY_NAMES[i],
    hours: ranges.length ? ranges.map(([a, b]) => `${clock(a)}–${clock(b)}`).join(', ') : 'Closed' }));
}
