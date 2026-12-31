import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fetchNearbyShops, RADII, type NearbyShops } from '../api';
import { ListPlaceholder } from '../components/ListPlaceholder';
import { LocationControls } from '../components/LocationControls';
import { loadLocation, saveLocation } from '../location';
import { peek, share } from '../pageData';
import { describeStockError } from './NearbyStockPage';

/** The Nearby tab before any album has been opened: record shops near you (SPEC.md › Nearby stock rule 10; #258). */
export function NearbyShopsPage() {
  const navigate = useNavigate();
  const [{ zip, radius }, setLocation] = useState(loadLocation);
  const key = `shops:${zip}:${radius}`;
  const [data, setData] = useState<NearbyShops | null>(() => peek<NearbyShops>(key) ?? null);
  const [error, setError] = useState<{ message: string; canRetry: boolean } | null>(null);
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true); setError(null);
    fetchNearbyShops(zip, radius, controller.signal)
      .then((fresh) => { if (!controller.signal.aborted) { setData(fresh); share(key, fresh); setBusy(false); } })
      .catch((err: unknown) => { if (!controller.signal.aborted) { setData(null); setError(describeStockError(err)); setBusy(false); } });
    return () => controller.abort();
  }, [key, zip, radius, attempt]);
  useEffect(() => { saveLocation(zip, radius); }, [zip, radius]);

  const wider = RADII.find((r) => r === data?.nearest_outside_radius_mi);  // the radius that really reaches a shop
  function search(event: FormEvent) {
    event.preventDefault();
    navigate(query.trim() ? `/search?q=${encodeURIComponent(query.trim())}` : '/search');
  }
  return <main id="content" className="page nearby-shops">
    <header className="page__header"><h1 className="display">Record shops near you</h1>
      <p className="muted">Open an album, and this tab shows which shops near you have it.</p></header>
    <form className="nearby-shops__search" role="search" aria-label="Find a record near you" onSubmit={search}>
      <label htmlFor="nearby-search">Find a record near you</label>
      <div className="nearby-shops__row">
        <input id="nearby-search" type="search" value={query} placeholder="Artist, album, label…" onChange={(e) => setQuery(e.target.value)} />
        <button type="submit" className="button button--primary">Search</button></div>
    </form>
    <LocationControls zip={zip} radius={radius} onZip={(next) => setLocation((l) => ({ ...l, zip: next }))}
      onRadius={(next) => setLocation((l) => ({ ...l, radius: next }))} />
    <section aria-live="polite" aria-busy={busy}>
      {!data && !error && <ListPlaceholder label="Finding shops…" layout="cards" />}
      {error && <div className="error-state"><p role="alert" className="notice notice--danger">{error.message}</p>
        {error.canRetry && <button type="button" className="button button--primary" onClick={() => setAttempt((n) => n + 1)}>Try again</button>}</div>}
      {data && data.shops.length > 0 && <>
        <h2 className="section-title" id="shops-heading">{data.total} {data.total === 1 ? 'shop' : 'shops'} within {data.radius_mi} mi</h2>
        <ul className="store-list" aria-labelledby="shops-heading">{data.shops.map((shop) => <li key={shop.store_id} className="nearby-shop">
          <Link to={`/stores/${shop.store_id}`}><strong>{shop.name}</strong>
            <span className="muted">{shop.distance_mi} mi{shop.area ? ` · ${shop.area}` : ''}</span></Link></li>)}</ul>
        {data.total > data.shops.length && <p className="muted store-list__note">Showing the {data.shops.length} closest.</p>}
      </>}
      {data && data.shops.length === 0 && <div className="empty">
        <h2 className="section-title">No record shops within {data.radius_mi} mi</h2>
        {data.nearest_outside_mi != null && <p className="muted">The nearest is {data.nearest_outside_mi} mi away.</p>}
        {wider && <button type="button" className="button button--primary" onClick={() => setLocation((l) => ({ ...l, radius: wider }))}
          disabled={data.zip !== zip || data.radius_mi !== radius /* the last search's offer, while the next one loads */}>Try {wider} mi</button>}
      </div>}
    </section>
  </main>;
}
