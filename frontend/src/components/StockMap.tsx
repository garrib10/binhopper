import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { NearbyStockResponse, NearbyStore } from '../api';
import { ShopMap, type Chosen } from './ShopMap';
import { freshnessLine, StockPrice } from './StoreCard';

/** Shops with the album, numbered like the list; choosing one shows its stock (Nearby stock rule 11). */
export function StockMap({ data, chosen, onChoose }: {
  data: NearbyStockResponse; chosen: Chosen | null; onChoose: (chosen: Chosen | null) => void;  // by listing
}) {
  const pins = useMemo(() => data.stores.map((s) => ({ id: s.listing_id, name: s.store_name, lat: s.lat, lng: s.lng })), [data.stores]);
  return <section className="stock-map-panel" aria-label={`Map of shops within ${data.radius_mi} miles of ZIP ${data.zip}`}>
    <ShopMap pins={pins} center={[data.center_lat ?? NaN, data.center_lng ?? NaN]} radiusMi={data.radius_mi} chosen={chosen} onChoose={onChoose}
      card={(id) => <StockCard store={data.stores.find((s) => s.listing_id === id)!} />} unavailable="Map unavailable. Use the shop list below." />
    <p className="map-caption">{data.radius_mi} mi radius · Centered on ZIP {data.zip}, not your precise location.</p>
  </section>;
}

function StockCard({ store }: { store: NearbyStore }) {
  const stale = store.freshness === 'out_of_date';
  const warn = stale || store.freshness === 'reported_missing';
  return <>
    <p className="shop-popup__meta">{store.distance_mi} mi{store.area ? ` · ${store.area}` : ''}</p>
    <div className="shop-popup__stock">
      <span className="tag tag--ok">{store.quantity} in stock</span>
      <span className="tag">{store.condition}{store.pressing_note ? ` · ${store.pressing_note}` : ''}</span>
      <strong className="shop-popup__price"><StockPrice value={store.price} stale={stale} /></strong>
    </div>
    <p className={warn ? 'shop-popup__warn' : 'shop-popup__meta'}>{freshnessLine(store)}</p>
    {store.source === 'discogs' && store.discogs_url && <a className="shop-popup__source" href={store.discogs_url}>Data provided by Discogs.</a>}
    <PopupActions storeId={store.store_id} name={store.store_name} lat={store.lat} lng={store.lng} />
  </>;
}

/** View shop and Directions, the same on every map. */
export function PopupActions({ storeId, name, lat, lng }: { storeId: number; name: string; lat: number; lng: number }) {
  return <div className="shop-popup__actions">
    <Link className="button button--primary" to={`/stores/${storeId}`} aria-label={`View shop: ${name}`}>View shop</Link>
    <a className="button button--secondary" href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`} aria-label={`Directions to ${name} from the map`}>Directions</a>
  </div>;
}
