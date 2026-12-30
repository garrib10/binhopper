import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { fetchUnread, onUnread } from '../alerts';
import { useAuth } from '../AuthContext';

/** The header's bell with the unread count (Alerts rule 3). Signed in only. */
export function InboxLink() {
  const { state } = useAuth();
  const signedIn = state.status === 'signed-in';
  const { pathname } = useLocation();
  const [unread, setUnread] = useState(0);
  const asking = useRef<AbortController | null>(null);
  // Reading news also changes the page, which asks for the count again. That answer can be from just
  // before the news was read, so once a newer count is known it's dropped (#311).
  useEffect(() => onUnread((count) => { asking.current?.abort(); setUnread(count); }), []);
  useEffect(() => {
    if (!signedIn) return;
    const controller = asking.current = new AbortController();
    fetchUnread(controller.signal).then((r) => { if (!controller.signal.aborted) setUnread(r.unread); }).catch(() => {});
    return () => controller.abort();
  }, [signedIn, pathname]);
  if (!signedIn) return null;
  return <NavLink className="inbox-link" to="/inbox" aria-label={unread ? `Inbox, ${unread} new` : 'Inbox'}>
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>
    {unread > 0 && <span className="inbox-link__count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
  </NavLink>;
}
