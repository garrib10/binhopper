import { useMemo } from 'react';
import type { RouteStop } from '../route';
import { PopupActions } from './StockMap';
import { ShopMap, type Chosen } from './ShopMap';

type MapStop = Pick<RouteStop, 'store_id' | 'lat' | 'lng' | 'name' | 'leg_mi'>;

/** The route on a map: the start, then the stops, numbered and joined by a dashed line. Choosing a
 *  stop shows its card, with `note` as its tag ("2 from your wishlist"). */
export function RouteMap<S extends MapStop>({ start, stops, zip, note, chosen, onChoose }: {
  start: [number, number]; stops: S[]; zip: string; note: (stop: S) => string | null;
  chosen: Chosen | null; onChoose: (chosen: Chosen | null) => void;  // by shop
}) {
  const pins = useMemo(() => stops.map((s) => ({ id: s.store_id, name: s.name, lat: s.lat, lng: s.lng })), [stops]);
  const card = (id: number) => {
    const at = stops.findIndex((s) => s.store_id === id);
    const stop = stops[at];
    const tag = note(stop);
    return <>
      <p className="shop-popup__meta">Stop {at + 1} · {stop.leg_mi} mi {at === 0 ? 'from the start' : 'from the last stop'}</p>
      {tag && <div className="shop-popup__stock"><span className="tag tag--ok">{tag}</span></div>}
      <PopupActions storeId={stop.store_id} name={stop.name} lat={stop.lat} lng={stop.lng} />
    </>;
  };
  return <section className="stock-map-panel route-map" aria-label="Map of the route">
    <ShopMap pins={pins} center={start} route chosen={chosen} onChoose={onChoose} card={card} unavailable="Map unavailable. Use the list of stops." />
    <p className="map-caption">Starts at the center of ZIP {zip}. Miles are straight lines between stops; Maps shows the real drive.</p>
  </section>;
}
