import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../api';
import { Cover } from '../components/AlbumTile';
import { describeLoadError, LoadError, type LoadProblem } from '../components/LoadError';
import { FlashNotice } from '../components/FlashNotice';
import { PagePlaceholder } from '../components/PagePlaceholder';
import { fetchHold, heldUntil, holdAgain, type HoldView } from '../holds';
import '../styles/holds.css';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** One hold, mainly once it has ended (SPEC.md › Holds rule 5; mockup HoldExpired.dc.html). */
export function HoldPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [hold, setHold] = useState<HoldView | null>(null);
  const [problem, setProblem] = useState<LoadProblem | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setProblem(null);
    fetchHold(Number(id), controller.signal).then(setHold)
      .catch((err) => { if (!controller.signal.aborted) setProblem(describeLoadError(err, "That hold isn't one of yours.")); });
    return () => controller.abort();
  }, [id, attempt]);

  if (!hold) return <main id="content" className="page hold-page"><h1 className="display">Hold</h1>
    {problem ? <LoadError problem={problem} onRetry={() => setAttempt((n) => n + 1)} back={{ to: '/holds', label: 'Back to holds' }} />
      : <PagePlaceholder label="Loading this hold…" />}</main>;

  const again = async () => {
    setBusy(true); setError(null);
    try {
      const held = await holdAgain(hold.id);
      navigate('/holds', { state: { saved: held.id } });
    } catch (err) {
      setError(err instanceof ApiError && err.status < 500 ? err.message : "Couldn't save. Try again.");
      setAttempt((n) => n + 1);
    } finally { setBusy(false); }
  };
  const status = { held: 'Held', expired: 'Hold expired', picked_up: 'Picked up', cancelled: 'Hold cancelled' }[hold.state];
  const priceNow = hold.price_now ?? hold.price;
  return <main id="content" className="page hold-page">
    <Link className="back-link" to="/holds">← Holds</Link>
    <header className="hold-page__head">
      <div className={`hold-page__cover${hold.state === 'expired' ? ' hold-page__cover--faded' : ''}`}><Cover url={hold.album.cover_url} title={hold.album.title} /></div>
      <div><p className="hold-page__status">{status}</p>
        <h1 className="hold-page__title">{hold.album.title} · {hold.album.artist}</h1>
        <p className="muted">{hold.state === 'held' ? 'Held' : 'Was held'} at {hold.store.name} until {heldUntil(hold.held_until)}</p></div>
    </header>
    {hold.state === 'held' && <Link className="button button--primary button--block" to="/holds">See your holds</Link>}
    {hold.state === 'picked_up' && hold.copy_id && <Link className="button button--primary button--block" to={`/collection/${hold.copy_id}`}>See it in your collection</Link>}
    {hold.state === 'expired' && <>
      <p className="hold-page__lead">{hold.still_listed
        ? `Good news: ${hold.store.name} still lists it.`
        : `${hold.store.name} no longer lists it. It may have sold.`}</p>
      {error && <FlashNotice tone="error" onClose={() => setError(null)}>{error}</FlashNotice>}
      {hold.still_listed && <button type="button" className="button button--primary button--block hold-page__again" disabled={busy} onClick={again}>
        <span>Hold it again</span>
        <span className="hold-page__again-note">Another 48 hours · {priceNow === hold.price ? 'still' : 'now'} {money.format(priceNow)}. Call the shop to ask first.</span>
      </button>}
      <Link className="button button--secondary button--block" to={`/albums/${hold.album.id}/stores`}>See other shops with it</Link>
      {hold.wishlist_item_id && <Link className="text-link hold-page__later" to={`/wishlist/${hold.wishlist_item_id}/alert`}>Not now, just alert me later</Link>}
      <p className="hold-page__tip">Tip: <Link to="/you/notifications">hold reminders</Link> give you a heads-up the day before a hold ends.</p>
    </>}
  </main>;
}
