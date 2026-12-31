import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../App';
import { loadLastAlbum, saveLastAlbum } from '../lastAlbum';
import { forgetPageData } from '../pageData';

const album = (id: number, title: string) => ({ id, title, year: 1977, artist: { id: 1, name: 'Fleetwood Mac' }, cover_url: null, label: null,
  genres: [], tracklist: [], pressings: [], store_count: 0, lowest_price: null, discogs_url: 'https://www.discogs.com/' });
const shops = { zip: '10011', radius_mi: 25, total: 2, shops: [
  { store_id: 4, name: 'Corner Records', area: 'Chelsea', distance_mi: 0.4 }, { store_id: 9, name: 'Side B', area: null, distance_mi: 3 }] };

/** Albums 2 (Tusk) and 3 (Mirage) exist; any other is gone. */
function api(nearby: unknown = shops) {
  const titles: Record<string, string> = { 2: 'Tusk', 3: 'Mirage' };
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    const id = /\/api\/albums\/(\d+)/.exec(url)?.[1] ?? '';
    if (url.startsWith('/api/stores?')) return Response.json(nearby);
    if (id && !titles[id]) return Response.json({ detail: 'Album not found' }, { status: 404 });
    if (url.endsWith('/online')) return Response.json({ album_id: Number(id), album_title: titles[id], artist_name: 'Fleetwood Mac', sellers: [] });
    if (url.includes('/stock?')) return Response.json({ album_id: Number(id), zip: '10011', radius_mi: 25, center_lat: null, center_lng: null, stores: [], nearest_outside_mi: null, other_shops: [] });
    if (id) return Response.json(album(Number(id), titles[id]));
    if (url.startsWith('/api/search')) return Response.json({ albums: [], artists: [] });
    return Response.json({}, { status: 401 });
  });
}
const Where = () => { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; };
const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><AppShell /><Where /></MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
const nearbyTab = () => screen.getByRole('link', { name: 'Nearby' });

beforeEach(() => localStorage.clear());

describe('Nearby tab (#258)', () => {
  it('AC-45 opens the last album opened, by its real name, and shows as current', async () => {
    api();
    open('/albums/2');
    await screen.findByRole('heading', { level: 1, name: 'Tusk' });
    expect(nearbyTab()).not.toHaveAttribute('aria-current');
    await userEvent.click(nearbyTab());
    expect(await screen.findByRole('heading', { level: 1, name: 'Tusk' })).toBeVisible();
    expect(screen.getByText('Looking for')).toBeVisible();
    expect(where()).toBe('/albums/2/stores');
    expect(nearbyTab()).toHaveAttribute('aria-current', 'page');
  });

  it("AC-45 an album's nearby stock counts as opening it; a search doesn't", async () => {
    api();
    saveLastAlbum({ id: 2, title: 'Tusk', artist: 'Fleetwood Mac' });
    const { unmount } = open('/search?q=mirage');
    await screen.findAllByRole('heading');
    expect(loadLastAlbum()?.id).toBe(2);
    unmount();
    open('/albums/3/stores');
    await screen.findByRole('heading', { level: 1, name: 'Mirage' });
    expect(loadLastAlbum()).toEqual({ id: 3, title: 'Mirage', artist: 'Fleetwood Mac' });
  });

  it('AC-46 with no album yet: shops near you, each with its page, and a search box', async () => {
    api();
    open('/nearby');
    expect(await screen.findByRole('heading', { name: '2 shops within 25 mi' })).toBeVisible();
    expect(screen.getByRole('link', { name: /Corner Records/ })).toHaveAttribute('href', '/stores/4');
    expect(screen.queryByText(/Rumours/)).toBeNull();
    expect(nearbyTab()).toHaveAttribute('aria-current', 'page');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find a record near you' }), 'blue & green{Enter}');
    expect(where()).toBe('/search?q=blue%20%26%20green');
  });

  it('AC-46 none in the radius: offers the one that reaches a shop, and remembers it', async () => {
    const fetch = api({ zip: '10011', radius_mi: 25, total: 0, shops: [], nearest_outside_mi: 75.9, nearest_outside_radius_mi: 100 });
    open('/nearby');
    expect(await screen.findByRole('heading', { name: 'No record shops within 25 mi' })).toBeVisible();
    expect(screen.getByText('The nearest is 75.9 mi away.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Try 100 mi' }));
    await waitFor(() => expect(fetch.mock.calls.some(([url]) => url === '/api/stores?zip=10011&radius=100')).toBe(true));
    expect(JSON.parse(localStorage.getItem('binhopper.location')!)).toEqual({ zip: '10011', radius: 100 });
  });

  it('AC-46 no shop within 100 miles: offers no radius', async () => {
    api({ zip: '10011', radius_mi: 25, total: 0, shops: [], nearest_outside_mi: 130, nearest_outside_radius_mi: null });
    open('/nearby');
    expect(await screen.findByText('The nearest is 130 mi away.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Try / })).toBeNull();
  });

  it('AC-46 an album that is gone falls back to the shops, and is forgotten', async () => {
    api();
    saveLastAlbum({ id: 99, title: 'Deleted', artist: 'Nobody' });
    open('/nearby');
    expect(await screen.findByRole('heading', { level: 1, name: 'Record shops near you' })).toBeVisible();
    expect(where()).toBe('/nearby');
    expect(loadLastAlbum()).toBeNull();
  });

  it('ignores a damaged saved album, and forgets it on sign-out', () => {
    localStorage.setItem('binhopper.lastAlbum', '{"id":"x"}');
    expect(loadLastAlbum()).toBeNull();
    saveLastAlbum({ id: 2, title: 'Tusk', artist: 'Fleetwood Mac' });
    forgetPageData('album:');
    expect(loadLastAlbum()?.id).toBe(2);
    forgetPageData();  // what signing out calls
    expect(loadLastAlbum()).toBeNull();
  });
});
