import { useEffect, useRef } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { RouteStop } from '../route';
import { mapTiles, safeAttribution } from './StockMap';

/** The route on a map: the start, then the stops, numbered and joined by a dashed line. */
export function RouteMap({ start, stops, zip }: { start: [number, number]; stops: Pick<RouteStop, 'lat' | 'lng' | 'name'>[]; zip: string }) {
  const container = useRef<HTMLDivElement>(null);
  const { tileUrl, attribution, configured } = mapTiles();
  const [lat, lng] = start;
  useEffect(() => {
    if (!container.current || !configured) return;
    const points: L.LatLngTuple[] = [[lat, lng], ...stops.map((s): L.LatLngTuple => [s.lat, s.lng])];
    const map = L.map(container.current, { scrollWheelZoom: false, fadeAnimation: false, zoomAnimation: false });
    // Room for the pins, and for the zoom buttons at the top left.
    map.fitBounds(L.latLngBounds(points), { paddingTopLeft: [84, 32], paddingBottomRight: [32, 32], maxZoom: 14, animate: false });
    L.tileLayer(tileUrl, { attribution: safeAttribution(attribution), maxZoom: 18 }).addTo(map);
    L.polyline(points, { className: 'route-line', interactive: false }).addTo(map);
    L.circleMarker(points[0], { radius: 6, className: 'zip-center', interactive: false }).addTo(map);
    stops.forEach((stop, index) => {
      const popup = document.createElement('span');
      popup.textContent = stop.name;
      L.marker([stop.lat, stop.lng], {
        icon: L.divIcon({ className: 'shop-marker', html: String(index + 1), iconSize: [44, 44] }),
        title: `${index + 1}. ${stop.name}`, alt: stop.name,
      }).addTo(map).bindPopup(popup);
    });
    const observer = new ResizeObserver(() => { map.invalidateSize(); });
    observer.observe(container.current);
    return () => { observer.disconnect(); map.remove(); };
  }, [lat, lng, stops, tileUrl, attribution, configured]);
  return <section className="stock-map-panel route-map" aria-label="Map of the route">
    {configured ? <div className="stock-map" ref={container} />
      : <div className="stock-map stock-map--unavailable"><p>Map unavailable. Use the list of stops.</p></div>}
    <p className="map-caption">Starts at the center of ZIP {zip}. Miles are straight lines between stops; Maps shows the real drive.</p>
  </section>;
}
