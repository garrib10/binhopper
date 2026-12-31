import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RADII, type Radius } from '../api';
import { LocationControls } from '../components/LocationControls';
import { ListPlaceholder } from '../components/ListPlaceholder';
import { RouteMap } from '../components/RouteMap';
import { hasPin } from '../components/mapTiles';
import type { Chosen } from '../components/ShopMap';
import { ShopNumber } from '../components/ShopNumber';
import { fetchListing } from '../handoff';
import { loadLocation, saveLocation } from '../location';
import { loadsOnIntent, peek, share } from '../pageData';
import { fetchRoute, leftOutLines, mapsUrl, routeSummary, sameStops, titles, type CrateRoute, type RouteStop } from '../route';
import { todayLine } from '../stores';
import { describeStockError } from './NearbyStockPage';
import '../styles/route.css';

const money = (value: number) => `$${value % 1 ? value.toFixed(2) : value}`;

/** Crate-digging route (SPEC.md › Crate-digging route; mockups design/mockups/route/; #56). */
export function RoutePage() {
  const [{ zip, radius }, setLocation] = useState(loadLocation);
  const [params, setParams] = useSearchParams();
  const most = params.get('stops') === 'most';  // in the address, so Back from a shop keeps the choice
  const key = `route:${zip}:${radius}`;
  const [data, setData] = useState<CrateRoute | null>(() => peek<CrateRoute>(key) ?? null);
  const [error, setError] = useState<{ message: string; canRetry: boolean } | null>(null);
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [chosen, setChosen] = useState<Chosen | null>(null);  // the stop picked on the map or by its number
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true); setError(null);
    fetchRoute(zip, radius, controller.signal)
      .then((fresh) => { if (!controller.signal.aborted) { 
        // The same route again keeps the same map on screen instead of drawing it anew.
        setData((old) => JSON.stringify(old) === JSON.stringify(fresh) ? old : fresh); share(key, fresh); setBusy(false); } })
      .catch((err: unknown) => { if (!controller.signal.aborted) { setData(null); setError(describeStockError(err)); setBusy(false); } });
    return () => controller.abort();
  }, [key, zip, radius, attempt]);
  useEffect(() => { saveLocation(zip, radius); }, [zip, radius]);

  const setRadius = (next: Radius) => setLocation((l) => ({ ...l, radius: next }));
  const choose = data?.fewest && data.most && !sameStops(data.fewest, data.most);
  const plan = data && (choose && most ? data.most : data.fewest);
  const emptyWishlist = data?.wishlist_count === 0;
  return <main id="content" className="page route-page">
    <Link className="text-button route-back" to="/wishlist"><span aria-hidden="true">‹</span> Wishlist</Link>
    <header><h1 className="display">Crate dig</h1>
      {/* Held open while loading, so the page doesn't move when the route arrives. */}
      {(plan || !data) && <p className="route-summary" role="status">{plan ? routeSummary(plan, data.wishlist_count) : error ? '' : 'Planning your route…'}</p>}</header>
    {!emptyWishlist && <LocationControls zip={zip} radius={radius} zipLabel="Start ZIP"
      onZip={(next) => setLocation((l) => ({ ...l, zip: next }))} onRadius={setRadius} />}
    <div aria-busy={busy}>
      {!data && !error && <div className="route-layout"><div className="route-choice route-choice--placeholder" />
        <div className="stock-map stock-map--placeholder route-map" />
        <div className="route-stops-panel"><ListPlaceholder label="Finding shops…" layout="cards" /></div></div>}
      {error && <div className="error-state"><p role="alert" className="notice notice--danger">{error.message}</p>
        {error.canRetry && <button type="button" className="button button--primary" onClick={() => setAttempt((n) => n + 1)}>Try again</button>}</div>}
      {plan && <div className="route-layout">
        {choose && <div role="group" aria-label="Route length" className="segmented route-choice">
          <button type="button" className="segmented__option" aria-pressed={!most} onClick={() => setParams({}, { replace: true })}>Fewest stops</button>
          <button type="button" className="segmented__option" aria-pressed={most} onClick={() => setParams({ stops: 'most' }, { replace: true })}>Most wishlist finds</button>
        </div>}
        <RouteMap start={[data.start_lat, data.start_lng]} stops={plan.stops} zip={data.zip} note={(s) => `${s.finds.length} from your wishlist`} chosen={chosen} onChoose={setChosen} />
        <div className="route-stops-panel">
          <h2 className="sr-only">Stops</h2>
          <ol className="route-stops">{plan.stops.map((stop, i) => <Stop key={stop.store_id} stop={stop} n={i + 1} chosen={stop.store_id === chosen?.id}
            onShow={hasPin([data.start_lat, data.start_lng], stop) ? (from) => setChosen({ id: stop.store_id, from }) : undefined} />)}</ol>
          {plan.left_out.length > 0 && <section className="route-left-out" aria-labelledby="left-out-heading">
            <h2 id="left-out-heading">Not on this route</h2>
            <ul>{leftOutLines(plan.left_out, data.radius_mi).map((line) => <li key={line}>{line}</li>)}</ul>
          </section>}
          <a className="button button--primary route-go" href={mapsUrl(plan.stops)}>Start in Maps</a>
        </div>
      </div>}
      {data && !plan && (emptyWishlist ? <EmptyWishlist /> : <NothingInRange data={data} onRadius={setRadius} />)}
    </div>
  </main>;
}

function Stop({ stop, n, chosen, onShow }: { stop: RouteStop; n: number; chosen: boolean; onShow?: (button: HTMLElement) => void }) {
  const today = todayLine(stop.hours_week);
  const closed = today === 'Closed today' || today === 'Closed now';
  const digits = stop.phone?.replace(/[^+\d]/g, '');
  const old = stop.finds.some((f) => f.out_of_date);
  return <li className="route-stop" aria-current={chosen || undefined}>
    <ShopNumber n={n} name={stop.name} chosen={chosen} onShow={onShow} />
    <div className="route-stop__info">
      <h3 className="store-card__name"><Link to={`/stores/${stop.store_id}`}>{stop.name}</Link></h3>
      <p className="muted">{stop.leg_mi} mi {n === 1 ? 'from your start' : 'from the last stop'}{today && <> · <span className={closed ? 'route-stop__closed' : undefined}>{today}</span></>}</p>
      <ul className="route-finds">{stop.finds.map((find) => <li key={find.item_id}>
        <Link to={`/records/${find.listing_id}`} {...loadsOnIntent(`listing:${find.listing_id}`, () => fetchListing(find.listing_id))}>{find.title}</Link>
        <span className="muted">{money(find.price)} · {find.condition}</span>
        {find.out_of_date && <span className="route-finds__old">May be out of date. It may have sold.</span>}
        {find.discogs_url && <a className="route-finds__source" href={find.discogs_url} aria-label={`Data provided by Discogs. ${find.title}`}>Data provided by Discogs.</a>}
      </li>)}</ul>
      {digits && <a className="text-button" href={`tel:${digits}`} aria-label={`${old ? 'Call to confirm' : 'Call shop'}: ${stop.name}`}>{old ? 'Call to confirm' : 'Call shop'}</a>}
    </div>
  </li>;
}

function EmptyWishlist() {
  return <div className="empty">
    <h2 className="section-title">Your wishlist is empty</h2>
    <p>Add the records you want. When shops near you have them, we'll plan a trip to pick them up.</p>
    <Link className="button button--primary" to="/search">Find records</Link>
  </div>;
}

function NothingInRange({ data, onRadius }: { data: CrateRoute; onRadius: (radius: Radius) => void }) {
  const { nearest, missing } = data;
  const wider = RADII.find((r) => r === nearest?.radius_mi);  // the radius that really reaches it
  return <div className="empty">
    <h2 className="section-title">Nothing to dig for within {data.radius_mi} mi</h2>
    <p>No shop there has a copy that fits your wishlist.{nearest && ` The nearest is ${nearest.title} at ${nearest.store_name}, ${nearest.distance_mi} mi away.`}</p>
    {missing.length > 0 && <p>Reported missing from the shelf today: {titles(missing)}.</p>}
    {wider && <button type="button" className="button button--primary" onClick={() => onRadius(wider)}>Search within {wider} mi</button>}
    <Link className="button" to="/wishlist">Back to your wishlist</Link>
  </div>;
}
