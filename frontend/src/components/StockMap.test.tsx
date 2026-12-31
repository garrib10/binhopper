import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMemo, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RouteMap } from './RouteMap';
import { hasPin, safeAttribution } from './mapTiles';
import type { Chosen } from './ShopMap';
import { StockMap } from './StockMap';

const data = { album_id: 1, zip: '06037', radius_mi: 25, center_lat: 41.6, center_lng: -72.8,
  stores: [], nearest_outside_mi: 38, nearest_outside_radius_mi: 50 };
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it('AC-03 production has no implicit public OSM tile requests and preserves the ZIP caption', () => {
  vi.stubEnv('DEV', false); vi.stubEnv('VITE_MAP_TILE_URL', ''); vi.stubEnv('VITE_MAP_ATTRIBUTION', '');
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  render(<StockMap data={data} chosen={null} onChoose={vi.fn()} />);
  expect(screen.getByText('Map unavailable. Use the shop list below.')).toBeInTheDocument();
  expect(screen.getByText(/Centered on ZIP 06037/)).toBeInTheDocument();
  expect(fetchSpy).not.toHaveBeenCalled();
});
it('AC-53 the route page does without a map when none is set up', () => {
  vi.stubEnv('DEV', false); vi.stubEnv('VITE_MAP_TILE_URL', ''); vi.stubEnv('VITE_MAP_ATTRIBUTION', '');
  render(<RouteMap start={[41, -72]} zip="06037" stops={[]} note={() => null} chosen={null} onChoose={vi.fn()} />);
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

it('#337 a shop has a pin only on a map that shows, at a real place', () => {
  vi.stubEnv('VITE_MAP_TILE_URL', 'https://tiles.binhopper.test/{z}/{x}/{y}.svg'); vi.stubEnv('VITE_MAP_ATTRIBUTION', 'Test');
  const shop = { lat: 41.6, lng: -72.8 };
  expect(hasPin([41, -72], shop)).toBe(true);
  expect(hasPin([41, -72], { ...shop, lat: NaN })).toBe(false);
  expect(hasPin([NaN, -72], shop)).toBe(false);
  vi.stubEnv('DEV', false); vi.stubEnv('VITE_MAP_TILE_URL', '');
  expect(hasPin([41, -72], shop)).toBe(false);
});

describe('Choosing a shop on the map (#291)', () => {
  const store = (id: number, extra = {}) => ({ listing_id: id, store_id: id, store_name: `Shop ${id}`, area: 'Chelsea', distance_mi: id, pressing_id: 1, pressing_note: null,
    price: 26, condition: 'VG+', quantity: 2, freshness: 'current' as const, last_updated_at: null, lat: 41.6, lng: -72.8, phone: null, ...extra });
  const withMap = () => { vi.stubEnv('VITE_MAP_TILE_URL', 'https://tiles.binhopper.test/{z}/{x}/{y}.svg'); vi.stubEnv('VITE_MAP_ATTRIBUTION', 'Test');
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    for (const side of ['clientWidth', 'clientHeight'] as const) vi.spyOn(HTMLElement.prototype, side, 'get').mockReturnValue(400); };
  function Page({ stores }: { stores: ReturnType<typeof store>[] }) {
    const [chosen, setChosen] = useState<Chosen | null>(null);
    const loaded = useMemo(() => ({ ...data, stores }), [stores]);
    return <MemoryRouter><StockMap data={loaded} chosen={chosen} onChoose={setChosen} /><p>chosen {String(chosen?.id)}</p></MemoryRouter>;
  }
  it('shows the card, then Close takes it away and returns to the pin', async () => {
    withMap();
    render(<Page stores={[store(1), store(2, { freshness: 'reported_missing', missing_reports: 2 })]} />);
    await userEvent.click(screen.getByTitle('2. Shop 2'));
    expect(screen.getByRole('dialog', { name: 'Shop 2' })).toHaveFocus();
    expect(screen.getByText("Reported missing today: 2 people didn't find it")).toHaveClass('shop-popup__warn');
    expect(screen.getByText('chosen 2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTitle('2. Shop 2')).toHaveFocus();
  });
  it('a shop without a place on the map has no pin, and the others keep their list numbers', () => {
    withMap();
    render(<Page stores={[store(1, { lat: NaN }), store(2)]} />);
    expect(screen.queryByTitle(/Shop 1/)).toBeNull();
    expect(screen.getByTitle('2. Shop 2')).toHaveTextContent('2');
  });
});
