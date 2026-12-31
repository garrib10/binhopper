import '../styles/drop-day.css';
import '../styles/route.css';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Radius } from '../api';
import { useAuth } from '../AuthContext';
import { ListPlaceholder } from '../components/ListPlaceholder';
import { LocationControls } from '../components/LocationControls';
import { RouteMap } from '../components/RouteMap';
import { hasPin } from '../components/mapTiles';
import type { Chosen } from '../components/ShopMap';
import { ShopNumber } from '../components/ShopNumber';
import { dayLabel, fetchDropRoute, isOn, type DropRoute, type DropStop } from '../dropDay';
import { loadLocation, saveLocation } from '../location';
import { peek, share } from '../pageData';
import { mapsUrl, titles } from '../route';
import { NoShops } from './DropDayPage';
import { describeStockError } from './NearbyStockPage';

/** The drop-day route: up to four shops taking part, the ones expecting your picks first (SPEC › Record Store Day rule 6). */
export function DropRoutePage() {
  const { state: auth } = useAuth();
  const account = auth.status === 'signed-in' ? auth.account.id : 0;
  const checking = auth.status === 'loading';
  const [{ zip, radius }, setLocation] = useState(loadLocation);
  const key = `drop-route:${account}:${zip}:${radius}`;
  const [data, setData] = useState<DropRoute | null>(() => peek<DropRoute>(key) ?? null);
  const [error, setError] = useState<{ message: string; canRetry: boolean } | null>(null);
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [chosen, setChosen] = useState<Chosen | null>(null);  // the stop picked on the map or by its number
  useEffect(() => {
    if (checking) return;
    const controller = new AbortController();
    setBusy(true); setError(null);
    fetchDropRoute(zip, radius, controller.signal).then((fresh) => {
      if (controller.signal.aborted) return;
      setData((old) => JSON.stringify(old) === JSON.stringify(fresh) ? old : fresh);  // the same route keeps its map
      share(key, fresh); setBusy(false);
    }).catch((err: unknown) => { if (!controller.signal.aborted) { setData(null); setError(describeStockError(err)); setBusy(false); } });
    return () => controller.abort();
  }, [checking, key, zip, radius, attempt]);
  useEffect(() => { saveLocation(zip, radius); }, [zip, radius]);

  const setRadius = (next: Radius) => setLocation((l) => ({ ...l, radius: next }));
  const day = data && isOn(data.drop_day) ? data.drop_day : null;
  const over = data && !day;
  const placed = data ? new Set(data.stops.flatMap((s) => s.picks)).size : 0;
  return <main id="content" className="page route-page">
    <Link className="text-button route-back" to="/record-store-day"><span aria-hidden="true">‹</span> Drop day plan</Link>
    <header><h1 className="display">Drop-day route</h1>
      {!over && <p className="route-summary" role="status">{day ? [dayLabel(day.day), ...(data!.stops.length ? [`${data!.stops.length} ${data!.stops.length === 1 ? 'shop' : 'shops'}`, `${data!.total_mi} mi`] : []),
        ...(placed ? [`${placed} of your picks expected`] : [])].join(' · ') : error ? '' : 'Planning your route…'}</p>}</header>
    {!over && <LocationControls zip={zip} radius={radius} zipLabel="Start ZIP" onZip={(next) => setLocation((l) => ({ ...l, zip: next }))} onRadius={setRadius} />}
    <div aria-busy={busy}>
      {!data && !error && <div className="route-layout"><div className="stock-map stock-map--placeholder route-map" />
        <div className="route-stops-panel"><ListPlaceholder label="Finding shops…" layout="cards" /></div></div>}
      {error && <div className="error-state"><p role="alert" className="notice notice--danger">{error.message}</p>
        {error.canRetry && <button type="button" className="button button--primary" onClick={() => setAttempt((n) => n + 1)}>Try again</button>}</div>}
      {over && <div className="empty"><h2 className="section-title">No Record Store Day coming up</h2><Link className="button button--primary" to="/search">Search records</Link></div>}
      {day && data!.stops.length === 0 && <NoShops data={data!} onRadius={setRadius} />}
      {day && data!.stops.length > 0 && <div className="route-layout">
        <RouteMap start={[data!.start_lat, data!.start_lng]} stops={data!.stops} zip={data!.zip} note={(s) => s.picks.length ? `Expects ${s.picks.length} of your picks` : null} chosen={chosen} onChoose={setChosen} />
        <div className="route-stops-panel">
          <p className="notice drop-warning">Nothing is guaranteed until the day. Expected stock is what a shop has told us, so call before you line up.</p>
          <h2 className="sr-only">Stops</h2>
          <ol className="route-stops">{data!.stops.map((stop, i) => <Stop key={stop.store_id} stop={stop} n={i + 1} chosen={stop.store_id === chosen?.id}
            onShow={hasPin([data!.start_lat, data!.start_lng], stop) ? (from) => setChosen({ id: stop.store_id, from }) : undefined} />)}</ol>
          {data!.unplaced.length > 0 && <section className="route-left-out" aria-labelledby="unplaced-heading"><h2 id="unplaced-heading">Not expected at these shops</h2>
            <p>{titles(data!.unplaced)}. Ask when you call.</p></section>}
          <a className="button button--primary route-go" href={mapsUrl(data!.stops)}>Start in Maps</a>
        </div></div>}
    </div>
  </main>;
}

function Stop({ stop, n, chosen, onShow }: { stop: DropStop; n: number; chosen: boolean; onShow?: (button: HTMLElement) => void }) {
  const digits = stop.phone?.replace(/[^+\d]/g, '');
  return <li className="route-stop" aria-current={chosen || undefined}><ShopNumber n={n} name={stop.name} chosen={chosen} onShow={onShow} />
    <div className="route-stop__info">
      <h3 className="store-card__name"><Link to={`/stores/${stop.store_id}`}>{stop.name}</Link></h3>
      <p className="muted">{stop.leg_mi} mi {n === 1 ? 'from your start' : 'from the last stop'}</p>
      <p>{stop.doors ?? 'Door time not shared yet'}</p>
      <p className={stop.picks.length ? 'drop-shop__yours' : undefined}>{stop.picks.length ? `Expects ${titles(stop.picks)}` : stop.stock_shared ? "Hasn't said it expects your picks" : 'Stock not shared yet'}</p>
      {digits && <a className="text-button" href={`tel:${digits}`} aria-label={`Call shop: ${stop.name}`}>Call shop</a>}
    </div></li>;
}
