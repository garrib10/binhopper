import { useEffect, useState } from 'react';
import { ApiError, fetchNearbyStock, RADII, type NearbyStockResponse, type Radius } from '../api';
import { LocationControls } from '../components/LocationControls';
import { OtherShopCard, StoreCard } from '../components/StoreCard';
import { StockMap } from '../components/StockMap';
import { hasPin } from '../components/mapTiles';
import type { Chosen } from '../components/ShopMap';
import { OnlineSellers, type OnlineResult } from '../components/OnlineSellers';
import { getCatalog } from '../catalog';
import { fetchListing } from '../handoff';
import { peek, prefetch, share } from '../pageData';
import { ListPlaceholder } from '../components/ListPlaceholder';

interface Props {
  albumId: number;
  albumTitle: string;
  artistName: string;
  initialZip?: string;
  initialRadius?: Radius;
  onLocationChange?: (zip: string, radius: Radius) => void;
  /** The album's real name arrived: remember it for the Nearby tab (rule 10). */
  onAlbum?: (title: string, artist: string) => void;
  /** The album isn't in Binhopper (any more). */
  onAlbumGone?: () => void;
}

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string; canRetry: boolean }
  | { kind: 'loaded'; data: NearbyStockResponse; refreshing?: boolean };

const UNKNOWN_ZIP = "We don't have that ZIP yet. Check it or try a nearby one.";
const UNREACHABLE = "Can't reach Binhopper right now.";

/** Turn a failed request into what the user sees. Network failures and 5xx can be retried. */
export function describeStockError(err: unknown): { message: string; canRetry: boolean } {
  if (!(err instanceof ApiError) || err.status >= 500) return { message: UNREACHABLE, canRetry: true };
  if (err.status === 404 && err.message === 'Unknown ZIP code') return { message: UNKNOWN_ZIP, canRetry: false };
  return { message: err.message, canRetry: false };
}

/** Nearby stock (SPEC.md › Nearby stock; mockups Stores.dc.html + Desktop.dc.html). */
export function NearbyStockPage({ albumId, albumTitle, artistName, initialZip = '10011', initialRadius = 25, onLocationChange, onAlbum, onAlbumGone }: Props) {
  const [zip, setZip] = useState(initialZip);
  const [radius, setRadius] = useState<Radius>(initialRadius);
  // Coming back (from Hold or buy, say) shows the last results for this album, ZIP and radius at once.
  const [state, setState] = useState<State>(() => {
    const seen = peek<NearbyStockResponse>(`nearby:${albumId}:${initialZip}:${initialRadius}`);
    return seen ? { kind: 'loaded', data: seen, refreshing: true } : { kind: 'loading' };
  });
  const [attempt, setAttempt] = useState(0);
  const [chosen, setChosen] = useState<Chosen | null>(null);  // the shop picked on the map or by its number, by listing
  const [online, setOnline] = useState<OnlineResult | null>(null);
  const [onlineError, setOnlineError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setOnline(null); setOnlineError(false);
    getCatalog<OnlineResult>(`/albums/${albumId}/online`, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setOnline(data);
        onAlbum?.(data.album_title, data.artist_name);
      })
      .catch(() => { if (!controller.signal.aborted) setOnlineError(true); });
    return () => controller.abort();
  }, [albumId, attempt]);

  useEffect(() => {
    const controller = new AbortController();
    // A new radius or ZIP for the same album keeps the map and shops on screen until the new
    // results arrive, instead of blanking the page; another album starts fresh.
    const seen = peek<NearbyStockResponse>(`nearby:${albumId}:${zip}:${radius}`);
    setState((prev) => seen ? { kind: 'loaded', data: seen, refreshing: true }
      : prev.kind === 'loaded' && prev.data.album_id === albumId ? { ...prev, refreshing: true } : { kind: 'loading' });
    fetchNearbyStock(albumId, zip, radius, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        // The same answer again keeps the same map on screen, and the shop chosen on it.
        setState((prev) => ({ kind: 'loaded', data: prev.kind === 'loaded' && JSON.stringify(prev.data) === JSON.stringify(data) ? prev.data : data }));
        share(`nearby:${albumId}:${zip}:${radius}`, data);
        // Most visits go on to Hold or buy: have those pages ready (a handful of small reads).
        for (const store of data.stores.slice(0, 6)) void prefetch(`listing:${store.listing_id}`, () => fetchListing(store.listing_id));
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 404 && err.message === 'Album not found') onAlbumGone?.();
        setState({ kind: 'error', ...describeStockError(err) });
      });
    return () => controller.abort();
  }, [albumId, zip, radius, attempt]);

  useEffect(() => { onLocationChange?.(zip, radius); }, [zip, radius, onLocationChange]);

  // The radius that really reaches the nearest copy; none when it's past 100 mi, or there isn't one.
  const wider = state.kind === 'loaded' ? RADII.find((r) => r === state.data.nearest_outside_radius_mi) : undefined;

  return (
    <main id="content" className="page nearby-page">
      <header className="page__header">
        <p className="eyebrow">Looking for</p>
        <h1 className="display">{online?.album_title ?? albumTitle}</h1>
        <p className="muted">{online?.artist_name ?? artistName}</p>
      </header>

      <LocationControls zip={zip} radius={radius} onZip={setZip} onRadius={setRadius} />

      <div className="nearby-layout">
      {state.kind === 'loaded' && <StockMap data={state.data} chosen={chosen} onChoose={setChosen} />}
      {/* First load: the map's and the shop cards' shapes, so nothing moves when they arrive. */}
      {state.kind === 'loading' && <div className="stock-map-panel" aria-hidden="true">
        <div className="stock-map stock-map--placeholder" /><p className="map-caption">&nbsp;</p></div>}
      <section aria-live="polite" aria-busy={state.kind === 'loading' || (state.kind === 'loaded' && !!state.refreshing)}>
        {state.kind === 'loading' && <ListPlaceholder label="Finding shops…" layout="cards" />}

        {state.kind === 'error' && (
          <div className="error-state">
            <p role="alert" className="notice notice--danger">
              {state.message}
            </p>
            {state.canRetry && (
              <button type="button" className="button button--primary" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </button>
            )}
          </div>
        )}

        {state.kind === 'loaded' && state.data.stores.length > 0 && (
          <>
            <h2 className="section-title" id="stock-heading">
              {state.data.stores.length} {state.data.stores.length === 1 ? 'store has it' : 'stores have it'}
            </h2>
            <ol className="store-list" aria-labelledby="stock-heading">
              {state.data.stores.map((s, i) => (
                <StoreCard key={s.listing_id} store={s} index={i} chosen={s.listing_id === chosen?.id}
                  onShow={hasPin([state.data.center_lat, state.data.center_lng], s) ? (from) => setChosen({ id: s.listing_id, from }) : undefined} />
              ))}
            </ol>
            <p className="muted store-list__note">Stores are ranked by how fresh their stock data is, then distance.</p>
          </>
        )}

        {state.kind === 'loaded' && state.data.stores.length === 0 && (
          <div className="empty">
            <h2 className="section-title">Nothing within {state.data.radius_mi} mi</h2>
            {state.data.nearest_outside_mi !== null && (
              <p className="muted">Nearest copy is {state.data.nearest_outside_mi} mi away.</p>
            )}
            <p>No shop near you has {online?.album_title ?? albumTitle} right now.</p>
            {wider && (
              <button type="button" className="button button--primary" onClick={() => setRadius(wider)}
                disabled={state.data.zip !== zip || state.data.radius_mi !== radius /* the last search's offer, while the next one loads */}>
                Try {wider} mi
              </button>
            )}
            {online?.sellers?.length ? <a href="#online-sellers">See online sellers instead</a> : null}
          </div>
        )}
        {state.kind === 'loaded' && state.data.other_shops?.length ? (
          <section className="other-shops" aria-labelledby="other-shops-heading">
            <h2 className="section-title" id="other-shops-heading">Other record shops nearby</h2>
            <p className="muted">No online inventory. Call to check.</p>
            <ul className="store-list" aria-labelledby="other-shops-heading">
              {state.data.other_shops.map((shop) => <OtherShopCard key={shop.store_id} shop={shop} albumId={albumId} />)}
            </ul>
          </section>
        ) : null}
        <OnlineSellers data={online} />
        {onlineError && <p className="muted">Online sellers are unavailable right now.</p>}
      </section>
      </div>
    </main>
  );
}
