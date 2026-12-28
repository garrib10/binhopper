import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../api';
import { AlreadyOwned, ordinal } from '../collection';
import { Cover } from '../components/AlbumTile';
import { FlashNotice, useFlashState } from '../components/FlashNotice';
import { ListPlaceholder } from '../components/ListPlaceholder';
import {
  cancelHold, extendHold, fetchHolds, heldUntil, pickedUp, shortDate, timeLeft, type HoldList, type HoldView,
} from '../holds';
import { useWishlist } from '../WishlistContext';
import '../styles/holds.css';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const PAST: Record<string, string> = { picked_up: 'picked up', cancelled: 'cancelled', expired: 'hold expired' };

/** Holds (SPEC.md › Holds; mockup Holds.dc.html; #52). */
export function HoldsPage() {
  const saved = useFlashState((state) => state.saved as number | undefined);  // back from Save hold or Hold it again
  const [holds, setHolds] = useState<HoldList | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetchHolds(controller.signal).then(setHolds).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);
  const replace = (hold: HoldView) => setHolds((h) => h && { ...h, waiting: h.waiting.map((x) => x.id === hold.id ? hold : x) });

  return <main id="content" className="page holds-page">
    <Link className="back-link" to="/collection">← Collection</Link>
    <h1 className="display">Holds</h1>
    {saved && <FlashNotice key={saved} tone="ok">Hold saved. We'll remind you the day before it ends.</FlashNotice>}
    {!holds && !failed && <ListPlaceholder label="Loading your holds…" layout="cards" />}
    {failed && <div className="error-state">
      <p role="alert" className="notice notice--danger">Can't reach Binhopper right now.</p>
      <button type="button" className="button button--primary" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
    </div>}
    {holds && <>
      <section className="holds-section" aria-labelledby="h-waiting">
        <h2 id="h-waiting" className="holds-section__title">Waiting for pickup</h2>
        {holds.waiting.length === 0
          ? <p className="muted">No holds right now. When a shop agrees to hold a record for you, open that copy from
            Nearby stock and choose <strong>I asked them to hold it</strong>.</p>
          : holds.waiting.map((hold) => <HoldCard key={hold.id} hold={hold} onChange={replace} />)}
      </section>
      {holds.past.length > 0 && <section className="holds-section" aria-labelledby="h-past">
        <h2 id="h-past" className="holds-section__title">Past</h2>
        <ul className="holds-past">{holds.past.map((hold) => {
          const text = <><span>{hold.album.title} · {PAST[hold.state]}</span>
            <span className="muted">{shortDate(hold.closed_at ?? hold.held_until)}</span></>;
          return <li key={hold.id}>{hold.state === 'expired'
            ? <Link className="holds-past__row" to={`/holds/${hold.id}`}>{text}</Link>
            : hold.state === 'picked_up' && hold.copy_id
              ? <Link className="holds-past__row" to={`/collection/${hold.copy_id}`}>{text}</Link>
              : <div className="holds-past__row">{text}</div>}</li>;
        })}</ul>
      </section>}
    </>}
  </main>;
}

type Pickup = { kind: 'idle' } | { kind: 'duplicate'; copies: number } | { kind: 'done'; copyId: number; leftWishlist: boolean };

function HoldCard({ hold, onChange }: { hold: HoldView; onChange: (hold: HoldView) => void }) {
  const { forget } = useWishlist();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [pickup, setPickup] = useState<Pickup>({ kind: 'idle' });
  const titleId = `hold-${hold.id}`;

  async function act(run: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await run(); } catch (err) {
      if (err instanceof AlreadyOwned) setPickup({ kind: 'duplicate', copies: err.copies });
      else setError(err instanceof ApiError && err.status < 500 ? err.message : "Couldn't save. Try again.");
    } finally { setBusy(false); }
  }
  const pick = (another = false) => act(async () => {
    const { hold: closed, copy } = await pickedUp(hold.id, another);
    if (!copy.album_on_wishlist) forget(hold.album.id);
    setPickup({ kind: 'done', copyId: copy.id, leftWishlist: copy.removed_from_wishlist });
    onChange(closed);
  });

  if (pickup.kind === 'done') return <article className="hold-card hold-card--done" aria-labelledby={titleId}>
    <h3 id={titleId} className="hold-card__title">{hold.album.title}</h3>
    <p role="status">Picked up · added to your collection{pickup.leftWishlist ? ' and off your wishlist' : ''}.</p>
    <Link className="button button--primary button--block" to={`/collection/${pickup.copyId}`}>Add its condition</Link>
  </article>;
  if (hold.state === 'cancelled') return <article className="hold-card" aria-labelledby={titleId}>
    <h3 id={titleId} className="hold-card__title">{hold.album.title}</h3>
    <p role="status" className="muted">Hold cancelled. Let {hold.store.name} know if you haven't.</p>
  </article>;
  const phone = hold.store.phone?.replace(/[^+\d]/g, '');
  return <article className="hold-card" aria-labelledby={titleId}>
    <div className="hold-card__head">
      <div className="hold-card__cover"><Cover url={hold.album.cover_url} title={hold.album.title} /></div>
      <div><h3 id={titleId} className="hold-card__title">{hold.album.title}{hold.pressing_note ? ` · ${hold.pressing_note}` : ''}</h3>
        <p className="muted">{hold.store.name} · {money.format(hold.price)} at counter · {hold.condition}</p></div>
    </div>
    <p className="hold-card__time"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
      <span><strong>Held until {heldUntil(hold.held_until)}</strong> · {timeLeft(hold.held_until)}</span></p>
    {error && <FlashNotice tone="error" onClose={() => setError(null)}>{error}</FlashNotice>}
    {pickup.kind === 'duplicate' && <p role="alert" className="notice notice--warn">
      <strong>You already own this pressing</strong> ({pickup.copies} {pickup.copies === 1 ? 'copy' : 'copies'}).</p>}
    {confirmCancel
      ? <div className="hold-card__confirm" role="group" aria-label="Cancel this hold?">
        <span>Cancel this hold? Let the shop know too.</span>
        <button type="button" className="button button--danger-outline" disabled={busy}
          onClick={() => act(async () => onChange(await cancelHold(hold.id)))}>Cancel hold</button>
        <button type="button" className="button button--secondary" onClick={() => setConfirmCancel(false)}>Keep it</button>
      </div>
      : <div className="hold-card__actions">
        <a className="button button--secondary" href={`https://www.google.com/maps/dir/?api=1&destination=${hold.store.lat},${hold.store.lng}`}>Directions</a>
        {phone && <a className="button button--secondary" href={`tel:${phone}`}>Call</a>}
        {hold.extensions_left > 0 && <button type="button" className="button button--secondary" disabled={busy}
          onClick={() => act(async () => onChange(await extendHold(hold.id)))}>Extend a day ({hold.extensions_left} left)</button>}
        <button type="button" className="button button--secondary hold-card__cancel" onClick={() => setConfirmCancel(true)}>Cancel</button>
      </div>}
    <button type="button" className="button button--inverse button--block" disabled={busy}
      onClick={() => pick(pickup.kind === 'duplicate')}>
      {pickup.kind === 'duplicate' ? `I picked it up: add as ${ordinal(pickup.copies + 1)} copy` : 'I picked it up'}</button>
  </article>;
}
