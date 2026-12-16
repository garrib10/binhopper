import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { announceUnread, fetchInbox, markAllRead, markRead, when, type Inbox, type NotificationView } from '../alerts';
import { ListPlaceholder } from '../components/ListPlaceholder';

const TAG: Record<NotificationView['kind'], string> = { stock: 'IN', price: '$', store: 'NEW', hold: 'HOLD' };

/** Inbox (SPEC.md › Alerts and notifications rule 3; mockup Inbox.dc.html; #51). */
export function InboxPage() {
  const navigate = useNavigate();
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetchInbox(controller.signal).then((data) => { setInbox(data); announceUnread(data.unread); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);
  const readAll = async () => {
    if (!inbox) return;
    setInbox({ unread: 0, items: inbox.items.map((n) => ({ ...n, read: true })) });
    announceUnread(0);
    await markAllRead().catch(() => setAttempt((n) => n + 1));
  };
  const open = (n: NotificationView) => {
    if (!n.read) markRead(n.id).then((r) => announceUnread(r.unread)).catch(() => {});
    navigate(n.link);
  };
  return <main id="content" className="page inbox-page">
    <header className="inbox-header">
      <div><h1 className="display">Inbox</h1>
        {inbox && <p className="muted">{inbox.unread ? `${inbox.unread} new` : 'All caught up'}</p>}</div>
      {inbox && inbox.unread > 0 && <button type="button" className="button button--secondary" onClick={readAll}>Mark all read</button>}
    </header>
    {!inbox && !failed && <ListPlaceholder label="Loading your inbox…" layout="cards" />}
    {failed && <div className="error-state">
      <p role="alert" className="notice notice--danger">Can't reach Binhopper right now.</p>
      <button type="button" className="button button--primary" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
    </div>}
    {inbox && inbox.items.length === 0 && <div className="empty">
      <h2 className="section-title">Nothing yet</h2>
      <p>Turn on <strong>Alert me</strong> for a record on your <Link to="/wishlist">wishlist</Link>, or follow a shop, and news lands here.</p>
    </div>}
    {inbox && inbox.items.length > 0 && <ul className="inbox-list">{inbox.items.map((n) =>
      <li key={n.id}><a className={`inbox-item${n.read ? '' : ' inbox-item--unread'}`} href={n.link}
        onClick={(e) => { e.preventDefault(); open(n); }}>
        <span className="inbox-item__tag" aria-hidden="true">{TAG[n.kind]}</span>
        <span className="inbox-item__text"><strong>{n.title}</strong><span>{n.body}</span></span>
        <span className="inbox-item__when">{n.read ? '' : <span className="sr-only">New. </span>}{when(n.created_at)}</span>
      </a></li>)}</ul>}
  </main>;
}
