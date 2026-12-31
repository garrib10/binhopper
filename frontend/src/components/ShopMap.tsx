import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { spreadPins } from '../spreadPins';
import { useMediaQuery } from '../useMediaQuery';
import { mapTiles, safeAttribution } from './mapTiles';
import '../styles/map.css';

export interface ShopPin { id: number; name: string; lat: number; lng: number }
/** The shop chosen on a map. `from` is its number's button in the list, when it was chosen there. */
export interface Chosen { id: number; from?: HTMLElement }

const TARGET = 44;  // px: a pin's touch target; its circle is smaller
const GAP = TARGET + 2;
const spot = (className: string, size: number) => L.divIcon({ className, iconSize: [size, size] });

/** A map with numbered shops, and a card for the chosen one: above its pin on computers, under the
 *  map on phones (SPEC.md › Nearby stock rule 11; mockups design/mockups/map/). */
export function ShopMap({ pins, center, radiusMi, route = false, chosen: choice, onChoose, card, unavailable }: {
  pins: ShopPin[]; center: [number, number]; radiusMi?: number; route?: boolean;
  chosen: Chosen | null; onChoose: (chosen: Chosen | null) => void; card: (id: number) => ReactNode; unavailable: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const markers = useRef(new Map<number, L.Marker>());
  const [map, setMap] = useState<L.Map | null>(null);
  const live = useRef<L.Map | null>(null);  // the map on screen now; for one render after a redraw, `map` is the removed one
  const [popup, setPopup] = useState<{ box: L.Popup; content: HTMLDivElement } | null>(null);
  const shownFor = useRef<Chosen | null | undefined>(choice);  // a new choice moves the focus to its card; redrawing the map doesn't
  const wide = useMediaQuery('(min-width: 960px)');  // the same width that puts the list beside the map
  const nameId = useId();
  const { tileUrl, attribution, configured } = mapTiles();
  const usable = configured && center.every(Number.isFinite);
  const choose = useRef(onChoose);
  choose.current = onChoose;
  const [lat, lng] = center;

  useEffect(() => {
    if (!container.current || !usable) return;
    const start: L.LatLngTuple = [lat, lng];
    const shops = pins.map((pin, i) => ({ ...pin, number: i + 1 })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    const made = L.map(container.current, { scrollWheelZoom: false, fadeAnimation: false, zoomAnimation: false });
    if (route) {
      const points = [start, ...shops.map((s): L.LatLngTuple => [s.lat, s.lng])];
      // Room for the pins, the zoom buttons at the top left and the credits at the bottom. A tall map (computers)
      // also has room for a card above the top stop: sliding to fit it would push the last stop out of reach.
      const top = made.getSize().y >= 480 ? 220 : 32;
      made.fitBounds(L.latLngBounds(points), { paddingTopLeft: [84, top], paddingBottomRight: [32, 48], maxZoom: 14, animate: false });
      L.polyline(points, { className: 'route-line', interactive: false }).addTo(made);
    } else {
      made.setView(start, 10);
      const circle = L.circle(start, { radius: (radiusMi ?? 0) * 1609.344, className: 'search-radius', interactive: false }).addTo(made);
      made.fitBounds(circle.getBounds(), { padding: [12, 12], animate: false });
    }
    // Load tiles while a finger is still dragging, and a wider ring of them, so no blank areas show.
    L.tileLayer(tileUrl, { attribution: safeAttribution(attribution), maxZoom: 18, updateWhenIdle: false, keepBuffer: 4 }).addTo(made);
    // Where a route starts, under the pins. The nearby map has only its shops and the circle.
    // A fixed-size dot, not a drawn circle: those grow while two fingers zoom.
    if (route) L.marker(start, { icon: spot('zip-center', 14), interactive: false, keyboard: false, zIndexOffset: -1000 }).addTo(made);
    const all = new Map(shops.map((shop) => {
      const marker = L.marker([shop.lat, shop.lng], {
        icon: L.divIcon({ className: 'shop-marker', html: `<span>${shop.number}</span>`, iconSize: [TARGET, TARGET] }),
        title: `${shop.number}. ${shop.name}`, alt: shop.name, riseOnHover: true,
      }).addTo(made);
      const pick = () => choose.current({ id: shop.id });
      marker.on('click', pick);
      marker.on('keydown', ({ originalEvent: key }) => { if (key.key === 'Enter' || key.key === ' ') { key.preventDefault(); pick(); } });
      return [shop.id, marker];
    }));
    markers.current = all;
    // Shops too close together are drawn apart. On a route, each has a line to where it really is.
    const lines = L.layerGroup().addTo(made);
    const spread = () => {
      lines.clearLayers();
      if (!Number.isFinite(made.getZoom())) return;  // no size yet, so nowhere to draw
      const spots = shops.map((s) => made.latLngToLayerPoint([s.lat, s.lng]));
      spreadPins(spots, GAP).forEach((at, i) => {
        const real: L.LatLngTuple = [shops[i].lat, shops[i].lng];
        const moved = Math.hypot(at.x - spots[i].x, at.y - spots[i].y);
        const shown = moved < 1 ? L.latLng(real) : made.layerPointToLatLng(L.point(at.x, at.y));
        all.get(shops[i].id)!.setLatLng(shown);
        if (!route || moved < 1) return;
        L.polyline([real, shown], { className: 'pin-line', interactive: false }).addTo(lines);
        L.marker(real, { icon: spot('pin-spot', 8), interactive: false, keyboard: false, zIndexOffset: -1000 }).addTo(lines);
      });
    };
    spread();
    const box = made.getContainer();
    made.on('zoomstart', () => box.classList.add('stock-map--zooming'));
    made.on('zoomend', () => { spread(); box.classList.remove('stock-map--zooming'); });
    const observer = new ResizeObserver(() => made.invalidateSize());
    observer.observe(box);
    live.current = made;
    setMap(made);
    return () => {
      const card = cardRef.current;  // redrawing takes the pop-up with it: its next one gets the focus back
      if (card && box.contains(card) && card.contains(document.activeElement)) shownFor.current = undefined;
      observer.disconnect(); made.remove(); live.current = null; markers.current = new Map(); setMap(null);
    };
  }, [pins, lat, lng, radiusMi, route, tileUrl, attribution, usable]);

  const picked = pins.find((p) => p.id === choice?.id)?.id ?? null;

  useEffect(() => {  // the chosen pin's outline
    if (!map) return;
    for (const [id, marker] of markers.current) {
      marker.getElement()?.classList.toggle('shop-marker--chosen', id === picked);
      marker.getElement()?.setAttribute('aria-expanded', String(id === picked));
      marker.setZIndexOffset(id === picked ? 1000 : 0);
    }
  }, [map, picked]);

  useEffect(() => {  // computers: the card sits above the pin and moves with the map
    const marker = picked === null ? undefined : markers.current.get(picked);
    if (!map || map !== live.current || !wide || !marker) return;
    const content = document.createElement('div');
    const opened = L.popup({ className: 'shop-popup', closeButton: false, closeOnClick: false, autoClose: false, closeOnEscapeKey: false,
      minWidth: 310, maxWidth: 310, offset: [0, -14], autoPanPadding: [12, 12] }).setLatLng(marker.getLatLng()).setContent(content);
    const follow = () => opened.setLatLng(marker.getLatLng());  // zooming can move a spread-out pin
    opened.openOn(map);
    map.on('zoomend', follow);
    setPopup({ box: opened, content });
    return () => { map.off('zoomend', follow); opened.remove(); setPopup(null); };
  }, [map, wide, picked]);

  const ready = map !== null && picked !== null && (!wide || popup !== null);
  useEffect(() => {
    if (!ready || map !== live.current || !cardRef.current?.isConnected) return;  // not connected: still in the last pin's pop-up
    const chosenNow = shownFor.current !== choice;
    shownFor.current = choice;
    const marker = markers.current.get(picked);
    // Clear of the zoom buttons at the top left and the credits at the bottom.
    if (chosenNow && choice?.from && marker) map.panInside(marker.getLatLng(), { paddingTopLeft: [84, 28], paddingBottomRight: [28, 48], animate: false });
    popup?.box.update();  // now that it has its content: place it, and move the map if it doesn't fit
    if (!chosenNow) return;
    cardRef.current.focus({ preventScroll: true });  // the keyboard and screen readers read it next
    if (choice?.from) container.current?.scrollIntoView?.({ block: 'nearest' });  // the map can be off screen, above the list
    if (!wide) cardRef.current.scrollIntoView?.({ block: 'nearest' });
    if (choice?.from) marker?.getElement()?.scrollIntoView?.({ block: 'nearest' });  // a low window can't fit both: the pin wins
  }, [ready, map, picked, choice, wide, popup]);

  const close = () => {
    const marker = picked === null ? undefined : markers.current.get(picked);
    const from = choice?.from?.isConnected ? choice.from : marker?.getElement();
    flushSync(() => onChoose(null));  // the card goes first, so focusing can scroll to where things end up
    from?.focus();
    from?.scrollIntoView?.({ block: 'nearest' });  // clear of the phone's bottom bar, which focusing alone doesn't mind
  };
  const shop = pins.find((p) => p.id === picked);
  const shown = ready && shop && <div ref={cardRef} className="shop-popup__card" role="dialog" aria-labelledby={nameId} tabIndex={-1}
    onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
    <div className="shop-popup__head"><h2 id={nameId}>{shop.name}</h2>
      <button type="button" className="shop-popup__close" aria-label="Close" onClick={close}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" /></svg></button></div>
    {card(shop.id)}</div>;

  if (!usable) return <div className="stock-map stock-map--unavailable"><p>{unavailable}</p></div>;
  return <>
    {/* The class never changes here: Leaflet adds its own to it, and React would wipe them. */}
    <div className="stock-map" data-card={shown && !wide ? 'below' : undefined} ref={container} />
    {shown && (popup ? createPortal(shown, popup.content) : <div className="shop-popup--below">{shown}</div>)}
  </>;
}
