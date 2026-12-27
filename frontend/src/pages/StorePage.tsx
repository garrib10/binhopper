import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { Cover } from '../components/AlbumTile';
import { FlashNotice } from '../components/FlashNotice';
import { describeLoadError, LoadError, type LoadProblem } from '../components/LoadError';
import { PagePlaceholder } from '../components/PagePlaceholder';
import { age } from '../components/StoreCard';
import { loadLocation } from '../location';
import { share, usePageData } from '../pageData';
import { fetchStore, follow, todayLine, unfollow, weekRows, type StoreProfile, type StoreRecord } from '../stores';

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const SOURCE = { discogs: 'Stock synced from Discogs', reports: 'Stock from collector reports', none: null } as const;

/** Store profile (SPEC.md › Store profiles; mockup Store.dc.html; #53). */
export function StorePage() {
  const { id = '' } = useParams();
  const [zip] = useState(() => loadLocation().zip);
  const [attempt, setAttempt] = useState(0);
  const key = `store:${id}:${zip}`;
  const { data: store, error } = usePageData<StoreProfile>(key, () => fetchStore(Number(id), zip), attempt);
  const problem: LoadProblem | null = error ? describeLoadError(error, "That shop isn't in Binhopper.") : null;
  if (!store) return <main id="content" className="page"><h1 className="display">Record shop</h1>
    {problem ? <LoadError problem={problem} onRetry={() => setAttempt((n) => n + 1)} back={{ to: '/search', label: 'Back to search' }} />
      : <PagePlaceholder label="Loading this shop…" />}</main>;
  // Keep the remembered page in step, so coming back shows "Following" too.
  return <StoreView store={store} onFollow={(following) => share(key, { ...store, following })} />;
}

function StoreView({ store, onFollow }: { store: StoreProfile; onFollow: (following: boolean) => void }) {
  const { state } = useAuth();
  const signedIn = state.status === 'signed-in';
  const [tab, setTab] = useState<'new' | 'wishlist'>('new');
  const today = todayLine(store.hours_week);
  const meta = [store.distance_mi != null ? `${store.distance_mi} mi` : null, store.area, today].filter(Boolean).join(' · ');
  const stock = store.stock_source === 'none' ? 'No online inventory. Call to check.'
    : [`${store.in_stock} in stock`, store.top_genres.join(', ') || null, SOURCE[store.stock_source as keyof typeof SOURCE]].filter(Boolean).join(' · ');
  const digits = store.phone?.replace(/[^+\d]/g, '');
  const records = tab === 'new' ? store.new_arrivals : store.wishlist_matches;
  return <main id="content" className="page store-page">
    <header className="store-header">
      <h1 className="display">{store.name}</h1>
      {meta && <p className="store-header__meta">{meta}</p>}
      <p className="store-header__meta">{stock}</p>
    </header>
    {/* Follow, Directions, Call in one row (Store.dc.html); the follow note and errors go below it. */}
    <FollowButton store={store} signedIn={signedIn} onFollow={onFollow}>
      <a className="button button--secondary" href={`https://www.google.com/maps/dir/?api=1&destination=${store.lat},${store.lng}`}
        aria-label={`Directions to ${store.name}`}>Directions</a>
      {digits && <a className="button button--secondary" href={`tel:${digits}`}>Call</a>}
    </FollowButton>
    {store.stock_source !== 'none' && <section className="store-records" aria-labelledby="store-records-heading">
      <h2 className="sr-only" id="store-records-heading">Records</h2>
      {signedIn && <div className="segmented store-tabs" role="group" aria-label="Show">
        <button type="button" className="segmented__option" aria-pressed={tab === 'new'} onClick={() => setTab('new')}>New arrivals</button>
        <button type="button" className="segmented__option" aria-pressed={tab === 'wishlist'} onClick={() => setTab('wishlist')}>
          Wishlist matches ({store.wishlist_matches.length})</button>
      </div>}
      {!signedIn && <h3 className="section-title">New arrivals</h3>}
      {records.length ? <ul className="store-record-list">{records.map((r) => <StoreRecordRow key={r.listing_id} record={r} />)}</ul>
        : <p className="muted">{tab === 'new' ? 'Nothing new in the last two weeks.' : 'Nothing from your wishlist here right now.'}</p>}
    </section>}
    {(store.hours_week || store.hours_text || store.address || store.website) && <section aria-labelledby="store-hours-heading" className="store-hours">
      <h2 className="section-title" id="store-hours-heading">Hours and address</h2>
      {store.hours_week ? <dl>{weekRows(store.hours_week).map((row) => <div key={row.day}><dt>{row.day}</dt><dd>{row.hours}</dd></div>)}</dl>
        : store.hours_text && <p>{store.hours_text}</p>}
      {store.address && <p>{store.address}</p>}
      {store.website && <a className="button button--secondary store-website" href={store.website}>Website</a>}
    </section>}
  </main>;
}

function FollowButton({ store, signedIn, onFollow, children }: {
  store: StoreProfile; signedIn: boolean; onFollow: (following: boolean) => void; children: ReactNode;
}) {
  const { pathname } = useLocation();
  const [following, setFollowing] = useState(store.following);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justFollowed, setJustFollowed] = useState(false);
  useEffect(() => setFollowing(store.following), [store.following]);
  if (!signedIn) return <div className="store-actions">
    <Link className="button button--secondary store-follow" to={`/sign-in?return_to=${encodeURIComponent(pathname)}`}>Follow</Link>{children}</div>;
  async function toggle() {
    const next = !following;
    setBusy(true); setError(null); setJustFollowed(false); setFollowing(next);
    try { await (next ? follow(store.id) : unfollow(store.id)); onFollow(next); setJustFollowed(next); }
    catch { setFollowing(!next); setError("Couldn't save. Try again."); }
    finally { setBusy(false); }
  }
  return <>
    <div className="store-actions">
      <button type="button" className="button button--secondary store-follow" aria-pressed={following} disabled={busy} onClick={toggle}>
        {following ? 'Following' : 'Follow'}</button>{children}</div>
    {justFollowed && <FlashNotice tone="ok" onClose={() => setJustFollowed(false)}>You'll get new arrivals from this shop in your inbox.</FlashNotice>}
    {error && <FlashNotice tone="error" onClose={() => setError(null)}>{error}</FlashNotice>}
  </>;
}

function StoreRecordRow({ record }: { record: StoreRecord }) {
  const when = age(record.first_seen_at);
  return <li><Link className="store-record" to={`/records/${record.listing_id}`}>
    <span className="store-record__cover"><Cover url={record.cover_url} title={record.title} /></span>
    <span className="store-record__text"><strong>{record.title}</strong>
      <span className="muted">{record.artist} · {record.condition}{record.pressing_note ? ` · ${record.pressing_note}` : ''}</span>
      {record.on_wishlist && <span className="tag tag--ok">On your wishlist</span>}</span>
    <span className="store-record__price">{price.format(record.price)}{when && <span className="muted">{when}</span>}</span>
  </Link></li>;
}
