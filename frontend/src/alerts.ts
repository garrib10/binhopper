import { ApiError } from './api';
import { sendJson } from './auth';
import type { AlertView, Inbox, Unread } from './api-types';
export type { AlertView, Inbox, NotificationView } from './api-types';

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api${path}`, { credentials: 'same-origin', signal });
  if (!response.ok) throw new ApiError(response.status, "Can't reach Binhopper right now.");
  return response.json();
}

export const fetchInbox = (signal?: AbortSignal) => getJson<Inbox>('/me/notifications', signal);
export const fetchUnread = (signal?: AbortSignal) => getJson<Unread>('/me/notifications/unread', signal);
export const markRead = (id: number) => sendJson<Unread>('POST', `/me/notifications/${id}/read`);
export const markAllRead = () => sendJson<Unread>('POST', '/me/notifications/read');

export interface AlertChange { on: boolean; max_price: number | null; radius_mi: 10 | 25 | 50 | 100 | null; min_condition: string | null }
export const saveAlert = (itemId: number, change: AlertChange) => sendJson<AlertView>('POST', `/me/wishlist/${itemId}/alert`, change);

/** The header's count follows reads made on the inbox page. */
const UNREAD = 'binhopper:unread';
export const announceUnread = (unread: number) => window.dispatchEvent(new CustomEvent(UNREAD, { detail: unread }));
export function onUnread(listener: (unread: number) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<number>).detail);
  window.addEventListener(UNREAD, handle);
  return () => window.removeEventListener(UNREAD, handle);
}

/** "12 min ago", "3 hr ago", "Yesterday", "Dec 3" (Inbox.dc.html); the API sends naive UTC. */
export function when(iso: string, now = Date.now()): string {
  const t = Date.parse(iso.endsWith('Z') ? iso : `${iso}Z`);
  const minutes = Math.max(0, Math.floor((now - t) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} hr ago`;
  if (minutes < 48 * 60) return 'Yesterday';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(t));
}
