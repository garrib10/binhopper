import { render, screen } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
import { RouteMap } from './RouteMap';
import { safeAttribution, StockMap } from './StockMap';

const data = { album_id: 1, zip: '06037', radius_mi: 25, center_lat: 41.6, center_lng: -72.8,
  stores: [], nearest_outside_mi: 38 };
afterEach(() => vi.unstubAllEnvs());
it('AC-03 production has no implicit public OSM tile requests and preserves the ZIP caption', () => {
  vi.stubEnv('DEV', false); vi.stubEnv('VITE_MAP_TILE_URL', ''); vi.stubEnv('VITE_MAP_ATTRIBUTION', '');
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  render(<StockMap data={data} />);
  expect(screen.getByText('Map unavailable. Use the shop list below.')).toBeInTheDocument();
  expect(screen.getByText(/Centered on ZIP 06037/)).toBeInTheDocument();
  expect(fetchSpy).not.toHaveBeenCalled();
});
it('AC-53 the route page does without a map when none is set up', () => {
  vi.stubEnv('DEV', false); vi.stubEnv('VITE_MAP_TILE_URL', ''); vi.stubEnv('VITE_MAP_ATTRIBUTION', '');
  render(<RouteMap start={[41, -72]} zip="06037" stops={[]} />);
  expect(screen.getByText('Map unavailable. Use the list of stops.')).toBeInTheDocument();
  expect(screen.getByText(/center of ZIP 06037/)).toBeInTheDocument();
});

const CREDIT = 'Powered by <a href="https://www.geoapify.com/">Geoapify</a> · <a href="https://openmaptiles.org/">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>';
it('#259 the Geoapify credit keeps all three links', () => {
  const box = document.createElement('div');
  box.innerHTML = safeAttribution(CREDIT);
  expect(box.textContent).toBe('Powered by Geoapify · © OpenMapTiles · © OpenStreetMap contributors');
  expect([...box.querySelectorAll('a')].map((a) => a.href)).toEqual(
    ['https://www.geoapify.com/', 'https://openmaptiles.org/', 'https://www.openstreetmap.org/copyright']);
});
it('#259 a credit link that is not HTTPS, or other markup, is kept as plain text only', () => {
  const box = document.createElement('div');
  box.innerHTML = safeAttribution('<a href="http://openmaptiles.org/">© OpenMapTiles</a> <img src="x" onerror="alert(1)"><b>Bold</b>');
  expect(box.textContent).toBe('© OpenMapTiles Bold');
  expect(box.querySelector('a, img, b')).toBeNull();
});
